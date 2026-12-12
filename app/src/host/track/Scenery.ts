// Everything around the circuit that you look at but don't drive on: forests, grandstand and crowd, pit
// building, start gantry, advertising boards, floodlights, rocks, shrubs and tyre walls.
// Repeated things are instanced and split into spatial chunks so off-screen ones are culled.
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Assets } from '../assets/Assets';
import type { TrackSpline, TrackQuery } from './TrackSpline';
import type { Terrain } from './Terrain';
import { LAYOUT } from './layout';
import { mulberry32, fbm } from '../util/noise';
import type { WallRun } from './Barriers';
import { tyreWallSpots } from './Barriers';

const rand = mulberry32(20261212);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);

// ------------------------------------------------------------------------------------------- trees
function pineGeometry(detail: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const colour = (g: THREE.BufferGeometry, c: THREE.Color, jitter: number) => {
    const n = g.getAttribute('position').count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const k = 1 + (rand() - 0.5) * jitter; col[i * 3] = c.r * k; col[i * 3 + 1] = c.g * k; col[i * 3 + 2] = c.b * k; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  };
  const trunk = new THREE.CylinderGeometry(0.09, 0.2, detail ? 3 : 2, detail ? 6 : 4, 1, true).translate(0, detail ? 1.5 : 1, 0);
  parts.push(colour(trunk.toNonIndexed(), new THREE.Color(0.09, 0.06, 0.04), 0.2));
  const layers = detail ? 6 : 2;
  for (let l = 0; l < layers; l++) {
    const f = l / layers;
    const r = (1 - f) * 2.3 + 0.35, h = detail ? 3.0 - f * 1.2 : 6.5 - l * 2;
    const y = detail ? 1.6 + f * 8.0 : 1.5 + l * 4.2;
    const cone = new THREE.ConeGeometry(r, h, detail ? 9 : 6, 1, true).translate(0, y + h / 2, 0);
    // ragged silhouette
    const p = cone.getAttribute('position');
    for (let i = 0; i < p.count; i++) if (p.getY(i) < y + h * 0.5) { const k = 0.8 + rand() * 0.45; p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); p.setY(i, p.getY(i) - rand() * 0.35); }
    cone.computeVertexNormals();
    // tilt normals outward/up so the foliage reads as a soft volume rather than a hard cone
    const nr = cone.getAttribute('normal');
    for (let i = 0; i < nr.count; i++) { _p.set(nr.getX(i), nr.getY(i) + 0.6, nr.getZ(i)).normalize(); nr.setXYZ(i, _p.x, _p.y, _p.z); }
    parts.push(colour(cone.toNonIndexed(), new THREE.Color(0.026, 0.05, 0.024).multiplyScalar(0.85 + f * 0.4), 0.35));
  }
  return mergeGeometries(parts)!;
}

class Forest {
  readonly group = new THREE.Group();
  private chunks: { near: THREE.InstancedMesh; far: THREE.InstancedMesh; centre: THREE.Vector3 }[] = [];
  constructor(positions: { p: THREE.Vector3; s: number; yaw: number }[], scene: THREE.Scene) {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
    const nearG = pineGeometry(true), farG = pineGeometry(false);
    const CH = 120;
    const byChunk = new Map<string, typeof positions>();
    for (const t of positions) { const k = `${Math.floor(t.p.x / CH)},${Math.floor(t.p.z / CH)}`; let l = byChunk.get(k); if (!l) byChunk.set(k, l = []); l.push(t); }
    for (const list of byChunk.values()) {
      const near = new THREE.InstancedMesh(nearG, mat, list.length), far = new THREE.InstancedMesh(farG, mat, list.length);
      const centre = new THREE.Vector3();
      list.forEach((t, i) => {
        _q.setFromAxisAngle(_up, t.yaw); _s.set(t.s * (0.85 + rand() * 0.3), t.s, t.s * (0.85 + rand() * 0.3));
        _m.compose(t.p, _q, _s); near.setMatrixAt(i, _m); far.setMatrixAt(i, _m);
        const c = new THREE.Color().setHSL(0.27 + rand() * 0.06, 0.4, 0.75 + rand() * 0.35);
        near.setColorAt(i, c); far.setColorAt(i, c);
        centre.add(t.p);
      });
      centre.divideScalar(list.length);
      for (const m of [near, far]) { m.computeBoundingSphere(); m.castShadow = true; m.receiveShadow = true; this.group.add(m); }
      far.castShadow = false; far.visible = false;
      this.chunks.push({ near, far, centre });
    }
    scene.add(this.group);
  }
  update(cam: THREE.Vector3): void {
    for (const c of this.chunks) { const far = c.centre.distanceTo(cam) > 230; c.near.visible = !far; c.far.visible = far; }
  }
}

// ------------------------------------------------------------------------------------------- canvas textures
function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
// fictional sponsors only
const ADS: [string, string, string][] = [
  ['ALPENGLOW', '#0d3b66', '#f4d35e'], ['VELOX TYRES', '#111111', '#ffcc00'], ['NORDKAMM', '#ffffff', '#c1121f'],
  ['APEX OIL', '#e63946', '#ffffff'], ['GLETSCHER', '#2a9d8f', '#ffffff'], ['TILT RALLY', '#1d1d1d', '#4be078'],
];
function adAtlas(): THREE.CanvasTexture {
  return canvasTexture(1024, 1536, g => {
    ADS.forEach(([text, bg, fg], i) => {
      const y = i * 256;
      g.fillStyle = bg; g.fillRect(0, y, 1024, 256);
      g.fillStyle = fg; g.font = 'bold 150px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(text, 512, y + 132, 960);
    });
  });
}

// ------------------------------------------------------------------------------------------- the build
export interface SceneryOptions { treeDensity: number; }

export class Scenery {
  private forest?: Forest;
  constructor(private t: TrackSpline, private terrain: Terrain, private scene: THREE.Scene) {}

  private frame(s: number, side: number, lateral: number, along = 0): { pos: THREE.Vector3; yaw: number; i: number } {
    const t = this.t, i = t.idx(Math.round(s));
    const x = t.px[i] + t.rx[i] * side * lateral + t.fx[i] * along, z = t.pz[i] + t.rz[i] * side * lateral + t.fz[i] * along;
    // yaw so that local -Z faces the track (for side = +1, the track is toward -right)
    const yaw = Math.atan2(t.rx[i] * side, t.rz[i] * side);
    return { pos: new THREE.Vector3(x, this.terrain.sample(x, z), z), yaw, i };
  }

  async build(assets: Assets, world: RAPIER.World, runs: WallRun[], opts: SceneryOptions): Promise<void> {
    this.grandstand();
    this.pits();
    this.gantry();
    this.adBoards();
    this.trees(opts.treeDensity);     // after the buildings, which reserve their ground
    await Promise.all([this.models(assets, world, runs)]);
  }

  setTreeDensity(d: number): void { this.forest?.group.removeFromParent(); this.trees(d); }

  update(camPos: THREE.Vector3): void { this.forest?.update(camPos); }

  // ---------------------------------------------------------------- forests
  private trees(density: number): void {
    const t = this.t, ter = this.terrain, q: TrackQuery = { i: 0, s: 0, lateral: 0, dist: 0, y: 0 };
    const out: { p: THREE.Vector3; s: number; yaw: number }[] = [];
    const target = Math.round(4200 * density);
    let tries = 0;
    while (out.length < target && tries++ < target * 12) {
      // more trees further out, in clusters
      const a = rand() * Math.PI * 2, r = 120 + Math.pow(rand(), 0.7) * 950;
      const x = ter.cx + Math.cos(a) * r * 1.1, z = ter.cz + Math.sin(a) * r * 0.9;
      const cluster = fbm(x / 140, z / 140, 3);
      if (cluster < (r > 450 ? -0.25 : 0.1)) continue;
      t.query(x, z, q);
      if (q.dist !== Infinity) { const wall = q.lateral < 0 ? t.wallL[q.i] : t.wallR[q.i]; if (q.dist < wall + 14) continue; }
      if (this.reserved(x, z)) continue;
      const y = ter.sample(x, z);
      if (y > 300) continue;                                   // tree line
      out.push({ p: new THREE.Vector3(x, y - 0.2, z), s: 0.75 + rand() * 0.75, yaw: rand() * 6.28 });
    }
    this.forest = new Forest(out, this.scene);
  }

  /** Keep the paddock, grandstand and pit areas clear. */
  private zones: THREE.Box2[] = [];
  private reserved(x: number, z: number): boolean { _p.set(x, 0, z); for (const b of this.zones) if (b.containsPoint(new THREE.Vector2(x, z))) return true; return false; }
  private reserve(c: THREE.Vector3, hx: number, hz: number): void { this.zones.push(new THREE.Box2(new THREE.Vector2(c.x - hx, c.z - hz), new THREE.Vector2(c.x + hx, c.z + hz))); }

  // ---------------------------------------------------------------- grandstand + crowd (left of the main straight)
  private grandstand(): void {
    const t = this.t, s0 = 140, side = -1, len = 84, rows = 12;
    const f = this.frame(s0, side, t.wallL[t.idx(s0)] + 5);
    const g = new THREE.Group(); g.position.copy(f.pos); g.position.y = t.py[f.i] - 0.2; g.rotation.y = f.yaw;
    const concrete = new THREE.MeshStandardMaterial({ color: '#8d8a84', roughness: 0.9 });
    const steel = new THREE.MeshStandardMaterial({ color: '#c8ccd2', roughness: 0.35, metalness: 0.9 });
    const roofMat = new THREE.MeshStandardMaterial({ color: '#e9ecef', roughness: 0.6, metalness: 0.2, side: THREE.DoubleSide });
    // stepped tiers: local -Z faces the track, rows go back (+Z) and up
    const tiers: THREE.BufferGeometry[] = [];
    for (let r = 0; r < rows; r++) tiers.push(new THREE.BoxGeometry(len, 0.45 * (r + 1) + 1.2, 0.85).translate(0, (0.45 * (r + 1) + 1.2) / 2, r * 0.85));
    const tierMesh = new THREE.Mesh(mergeGeometries(tiers)!, concrete); tierMesh.castShadow = tierMesh.receiveShadow = true; g.add(tierMesh);
    // seats + people
    const seatG = new THREE.BoxGeometry(0.46, 0.35, 0.4), personG = new THREE.CapsuleGeometry(0.2, 0.55, 2, 6);
    const seats = Math.floor(len / 0.55) * rows;
    const seatMesh = new THREE.InstancedMesh(seatG, new THREE.MeshStandardMaterial({ roughness: 0.6 }), seats);
    const crowd = new THREE.InstancedMesh(personG, new THREE.MeshStandardMaterial({ roughness: 0.85 }), seats);
    let sn = 0, pn = 0;
    const shirt = ['#d62828', '#f77f00', '#fcbf49', '#eae2b7', '#003049', '#2a9d8f', '#ffffff', '#222222', '#4361ee', '#80b918'];
    for (let r = 0; r < rows; r++) for (let k = 0; k < Math.floor(len / 0.55); k++) {
      const x = -len / 2 + 0.3 + k * 0.55, y = 0.45 * (r + 1) + 1.2, z = r * 0.85 - 0.1;
      _m.makeTranslation(x, y + 0.17, z); seatMesh.setMatrixAt(sn, _m);
      seatMesh.setColorAt(sn++, new THREE.Color(((k >> 3) + r) % 5 === 0 ? '#e8e8e8' : '#1f4e9a'));
      if (rand() < 0.7) {
        _q.setFromAxisAngle(_up, (rand() - 0.5) * 0.6); _s.setScalar(0.9 + rand() * 0.25);
        _m.compose(_p.set(x, y + 0.62, z - 0.05), _q, _s); crowd.setMatrixAt(pn, _m);
        crowd.setColorAt(pn++, new THREE.Color(shirt[Math.floor(rand() * shirt.length)]));
      }
    }
    crowd.count = pn;
    seatMesh.computeBoundingSphere(); crowd.computeBoundingSphere();
    g.add(seatMesh, crowd);
    // roof on columns
    const depth = rows * 0.85;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(len + 4, 0.25, depth + 3).translate(0, 0.45 * rows + 6.5, depth / 2 - 1.2).rotateX(0), roofMat);
    roof.rotation.x = -0.06; roof.castShadow = true; g.add(roof);
    for (let k = 0; k <= 6; k++) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.45 * rows + 6.5, 8).translate(0, (0.45 * rows + 6.5) / 2, 0), steel);
      col.position.set(-len / 2 + k * len / 6, 0, depth + 0.4); col.castShadow = true; g.add(col);
    }
    // back wall
    const back = new THREE.Mesh(new THREE.BoxGeometry(len, 0.45 * rows + 1.6, 0.3).translate(0, (0.45 * rows + 1.6) / 2, depth + 0.1), concrete);
    back.castShadow = true; g.add(back);
    this.scene.add(g);
    this.reserve(f.pos, len / 2 + 20, len / 2 + 20);
  }

  // ---------------------------------------------------------------- pit building (right of the main straight)
  private pits(): void {
    const t = this.t, s0 = 150, side = 1, len = 96;
    const f = this.frame(s0, side, t.wallR[t.idx(s0)] + 10);
    const g = new THREE.Group(); g.position.copy(f.pos); g.position.y = t.py[f.i] - 0.2; g.rotation.y = f.yaw;
    const facade = canvasTexture(2048, 256, c => {
      c.fillStyle = '#f1f1ee'; c.fillRect(0, 0, 2048, 256);
      for (let k = 0; k < 16; k++) {
        const x = 12 + k * 127;
        c.fillStyle = '#2b2f36'; c.fillRect(x, 70, 110, 186);            // garage door
        c.fillStyle = '#3d434c'; for (let y = 80; y < 256; y += 14) c.fillRect(x, y, 110, 3);
        c.fillStyle = ['#c1121f', '#003049', '#2a9d8f', '#f77f00'][k % 4]; c.fillRect(x, 30, 110, 26);
      }
    });
    const box = new THREE.Mesh(new THREE.BoxGeometry(len, 7, 14).translate(0, 3.5, 7), [
      new THREE.MeshStandardMaterial({ color: '#d9d9d4', roughness: 0.7 }), new THREE.MeshStandardMaterial({ color: '#d9d9d4', roughness: 0.7 }),
      new THREE.MeshStandardMaterial({ color: '#cfcfca', roughness: 0.8 }), new THREE.MeshStandardMaterial({ color: '#cfcfca', roughness: 0.8 }),
      new THREE.MeshStandardMaterial({ color: '#d9d9d4', roughness: 0.7 }), new THREE.MeshStandardMaterial({ map: facade, roughness: 0.6 }),
    ]);
    // BoxGeometry material order: +x, -x, +y, -y, +z, -z: the facade is -Z (toward the track)
    box.castShadow = box.receiveShadow = true; g.add(box);
    // control tower with glass
    const glass = new THREE.MeshPhysicalMaterial({ color: '#0e1a24', roughness: 0.05, metalness: 0.2, envMapIntensity: 1.5 });
    const tower = new THREE.Mesh(new THREE.BoxGeometry(22, 4, 10).translate(0, 9, 5), glass); tower.castShadow = true; g.add(tower);
    const towerRoof = new THREE.Mesh(new THREE.BoxGeometry(24, 0.5, 12).translate(0, 11.25, 5), new THREE.MeshStandardMaterial({ color: '#30343a', roughness: 0.5 })); g.add(towerRoof);
    // pit wall with a fence on top, between the pit building and the track
    const wallLat = -(10 - 3);
    const pw = new THREE.Mesh(new THREE.BoxGeometry(len, 1.1, 0.4).translate(0, 0.55, wallLat), new THREE.MeshStandardMaterial({ color: '#e8e8e8', roughness: 0.8 })); g.add(pw);
    this.scene.add(g);
    this.reserve(f.pos, len / 2 + 20, len / 2 + 20);
  }

  // ---------------------------------------------------------------- start / finish gantry with start lights
  startLights: THREE.MeshStandardMaterial[] = [];
  private gantry(): void {
    const t = this.t, s0 = LAYOUT.startLine, i = t.idx(s0);
    const g = new THREE.Group(); g.position.set(t.px[i], t.py[i], t.pz[i]); g.rotation.y = Math.atan2(t.fx[i], t.fz[i]);
    const steel = new THREE.MeshStandardMaterial({ color: '#2d3239', roughness: 0.45, metalness: 0.8 });
    const spanL = t.wallL[i] + 1, spanR = t.wallR[i] + 1, H = 7.5;
    // local: +X = left of the driving direction (yaw maps +Z to forward), so right side is -X
    for (const x of [spanL, -spanR]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.6, H, 0.6).translate(x, H / 2, 0), steel); p.castShadow = true; g.add(p); }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(spanL + spanR + 0.6, 1.4, 0.8).translate((spanL - spanR) / 2, H, 0), steel); beam.castShadow = true; g.add(beam);
    const banner = canvasTexture(2048, 256, c => { c.fillStyle = '#111'; c.fillRect(0, 0, 2048, 256); c.fillStyle = '#fff'; c.font = 'bold 170px Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('ALPENRING', 1024, 136); });
    for (const zs of [-1, 1]) {
      const b = new THREE.Mesh(new THREE.PlaneGeometry(14, 1.2), new THREE.MeshStandardMaterial({ map: banner, roughness: 0.5 }));
      b.position.set((spanL - spanR) / 2, H, zs * 0.41); if (zs < 0) b.rotation.y = Math.PI; g.add(b);
    }
    // five start lights facing the grid (toward -forward)
    for (let k = 0; k < 5; k++) {
      const m = new THREE.MeshStandardMaterial({ color: '#200303', emissive: '#ff1a0a', emissiveIntensity: 0, roughness: 0.3 });
      const l = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.12, 16).rotateX(Math.PI / 2), m);
      l.position.set((k - 2) * 0.6, H - 1.05, -0.45); g.add(l); this.startLights.push(m);
    }
    const housing = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.7, 0.3).translate(0, H - 1.05, -0.32), steel); g.add(housing);
    this.scene.add(g);
  }

  // ---------------------------------------------------------------- advertising boards behind the barriers on the straights
  private adBoards(): void {
    const t = this.t, atlas = adAtlas();
    const geos: THREE.BufferGeometry[] = [];
    const place = (s: number, side: number) => {
      const i = t.idx(Math.round(s)), wall = side < 0 ? t.wallL[i] : t.wallR[i];
      const f = this.frame(s, side, wall + 1.4);
      const k = Math.floor(rand() * ADS.length);
      const g = new THREE.PlaneGeometry(6, 1.1);
      const uv = g.getAttribute('uv');
      for (let v = 0; v < uv.count; v++) uv.setY(v, 1 - (k + (1 - uv.getY(v))) / ADS.length);
      g.rotateY(f.yaw + Math.PI).translate(f.pos.x, t.py[i] + 0.95, f.pos.z);
      geos.push(g);
    };
    for (let s = 20; s < 280; s += 7) { place(s, 1); if (s < 90 || s > 195) place(s, -1); }
    for (let s = 900; s < 1000; s += 7) place(s, -1);
    const mesh = new THREE.Mesh(mergeGeometries(geos)!, new THREE.MeshStandardMaterial({ map: atlas, roughness: 0.55, side: THREE.DoubleSide }));
    mesh.receiveShadow = true;
    this.scene.add(mesh);
  }

  // ---------------------------------------------------------------- Poly Haven props
  private async models(assets: Assets, world: RAPIER.World, runs: WallRun[]): Promise<void> {
    const [tyre, rock, shrub, lights] = await Promise.all(['old_tyre', 'rock_07', 'shrub_02', 'flood_lights'].map(n => assets.model(`models/${n}.glb`)));
    const firstMesh = (o: THREE.Object3D) => { let m: THREE.Mesh | null = null; o.traverse(c => { if (!m && (c as THREE.Mesh).isMesh) m = c as THREE.Mesh; }); return m! as THREE.Mesh; };
    const instanced = (src: THREE.Object3D, mats: THREE.Matrix4[], shadow = true) => {
      const m = firstMesh(src);
      m.updateWorldMatrix(true, false);
      const geo = m.geometry.clone().applyMatrix4(m.matrixWorld);
      const im = new THREE.InstancedMesh(geo, m.material, mats.length);
      mats.forEach((x, i) => im.setMatrixAt(i, x));
      im.computeBoundingSphere(); im.castShadow = shadow; im.receiveShadow = true;
      this.scene.add(im);
      return im;
    };
    // tyre walls: stacks of 3 in front of the concrete, with a soft collider
    const spots = tyreWallSpots(this.t, runs);
    const tm: THREE.Matrix4[] = [];
    for (const s of spots) for (let k = 0; k < 3; k++) {
      _q.setFromAxisAngle(_up, rand() * 6.28); _m.compose(_p.set(s.pos.x, s.pos.y + 0.2 + k * 0.165, s.pos.z), _q, _s.setScalar(1)); tm.push(_m.clone());
    }
    if (tm.length) instanced(tyre.scene, tm);
    // physics: one cuboid per few stacks
    for (let k = 0; k < spots.length; k += 4) {
      const s = spots[k];
      world.createCollider(RAPIER.ColliderDesc.cuboid(0.35, 0.4, 1.3).setTranslation(s.pos.x, s.pos.y + 0.45, s.pos.z)
        .setRotation(_q.setFromAxisAngle(_up, s.yaw)).setRestitution(0.35).setFriction(0.6));
    }
    // rocks on the valley sides, shrubs behind the walls
    const ter = this.terrain, q: TrackQuery = { i: 0, s: 0, lateral: 0, dist: 0, y: 0 };
    const rocks: THREE.Matrix4[] = [], shrubs: THREE.Matrix4[] = [];
    for (let n = 0; n < 2000 && (rocks.length < 90 || shrubs.length < 70); n++) {
      const a = rand() * 6.28, r = 60 + rand() * 520;
      const x = ter.cx + Math.cos(a) * r, z = ter.cz + Math.sin(a) * r * 0.85;
      this.t.query(x, z, q);
      if (q.dist !== Infinity) { const wall = q.lateral < 0 ? this.t.wallL[q.i] : this.t.wallR[q.i]; if (q.dist < wall + 4) continue; }
      if (this.reserved(x, z)) continue;
      const y = ter.sample(x, z);
      _q.setFromEuler(new THREE.Euler((rand() - 0.5) * 0.4, rand() * 6.28, (rand() - 0.5) * 0.4));
      if (rocks.length < 90 && (r > 200 || rand() < 0.3)) { _m.compose(_p.set(x, y - 0.3, z), _q, _s.setScalar(1.2 + rand() * 3.5)); rocks.push(_m.clone()); }
      else if (shrubs.length < 70 && r < 300) { _q.setFromAxisAngle(_up, rand() * 6.28); _m.compose(_p.set(x, y - 0.05, z), _q, _s.setScalar(0.5 + rand() * 0.5)); shrubs.push(_m.clone()); }
    }
    instanced(rock.scene, rocks);
    instanced(shrub.scene, shrubs);
    // floodlight towers around the paddock
    const lm = firstMesh(lights.scene);
    for (const [s, side] of [[60, -1], [230, -1], [110, 1], [250, 1], [380, 1], [700, -1]] as [number, number][]) {
      const i = this.t.idx(s), wall = side < 0 ? this.t.wallL[i] : this.t.wallR[i];
      const f = this.frame(s, side, wall + 6);
      const o = lights.scene.clone(true);
      o.position.copy(f.pos); o.rotation.y = f.yaw + Math.PI; o.scale.setScalar(1.6);
      o.traverse(c => { if ((c as THREE.Mesh).isMesh) { c.castShadow = true; c.receiveShadow = true; } });
      this.scene.add(o);
    }
    void lm;
  }
}
