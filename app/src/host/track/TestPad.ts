// Phase 1 test surface: a big asphalt pad with a slalom, a skidpad island with curbs,
// a gravel trap, speed bumps, walls to bump into and loose cones. Replaced by the real circuit in phase 2.
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SurfaceId } from '../../config/handling';

const PAD = 130;                                   // asphalt half-size
const ISLAND = { x: 40, z: -10, r: 22, curb: 1.6 };
const GRAVEL = { x0: 80, x1: 125, z0: -125, z1: -60 };
const BUMPS_Z = [30, 44];                          // speed bumps across x 10..70

export interface Track {
  surfaceAt(x: number, z: number): SurfaceId;
  spawn: { pos: THREE.Vector3; yaw: number };
  /** Safe place to put the car back near (x, z). */
  resetPoint(x: number, z: number, yaw: number): { pos: THREE.Vector3; yaw: number };
  update(camPos?: THREE.Vector3): void;
  group: THREE.Group;
}

function canvasTex(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void, repeat: number): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
function noise(g: CanvasRenderingContext2D, s: number, base: [number, number, number], amp: number, n: number): void {
  g.fillStyle = `rgb(${base.join(',')})`; g.fillRect(0, 0, s, s);
  for (let i = 0; i < n; i++) {
    const v = (Math.random() - 0.5) * amp, r = Math.random() * 2.2 + 0.4;
    g.fillStyle = `rgba(${base.map(c => Math.max(0, Math.min(255, c + v))).join(',')},0.9)`;
    g.fillRect(Math.random() * s, Math.random() * s, r, r);
  }
}

export function buildTestPad(world: RAPIER.World, scene: THREE.Scene): Track {
  const group = new THREE.Group(); scene.add(group);

  // ---------------------------------------------------------------- physics
  world.createCollider(RAPIER.ColliderDesc.cuboid(600, 1, 600).setTranslation(0, -1, 0).setFriction(0.9));
  for (const z of BUMPS_Z) {
    world.createCollider(RAPIER.ColliderDesc.cylinder(30, 1.3).setTranslation(40, -1.18, z)
      .setRotation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2)).setFriction(0.9));
  }
  const walls: [number, number, number, number, number][] = [ // x, z, halfLen, yaw, height
    [112, 40, 40, Math.PI / 2, 0.9], [-112, -60, 30, Math.PI / 2, 0.9], [0, -122, 50, 0, 0.9],
  ];
  for (const [x, z, hl, yaw, h] of walls) {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    world.createCollider(RAPIER.ColliderDesc.cuboid(hl, h / 2, 0.3).setTranslation(x, h / 2, z).setRotation(q).setFriction(0.3).setRestitution(0.2));
  }

  // ---------------------------------------------------------------- visuals
  const grassTex = canvasTex(512, (g, s) => noise(g, s, [74, 120, 58], 40, 26000), 140);
  const asphaltTex = canvasTex(512, (g, s) => noise(g, s, [70, 72, 76], 34, 30000), 60);
  const gravelTex = canvasTex(512, (g, s) => noise(g, s, [176, 160, 132], 70, 30000), 16);
  const overlay = (m: THREE.MeshStandardMaterial, layer: number) => { m.polygonOffset = true; m.polygonOffsetFactor = -layer; m.polygonOffsetUnits = -layer * 4; return m; };
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.95 }));
  ground.receiveShadow = true; group.add(ground);
  const pad = new THREE.Mesh(new THREE.PlaneGeometry(PAD * 2, PAD * 2).rotateX(-Math.PI / 2), overlay(new THREE.MeshStandardMaterial({ map: asphaltTex, roughness: 0.85 }), 1));
  pad.position.y = 0.004; pad.receiveShadow = true; group.add(pad);
  const gravel = new THREE.Mesh(new THREE.PlaneGeometry(GRAVEL.x1 - GRAVEL.x0, GRAVEL.z1 - GRAVEL.z0).rotateX(-Math.PI / 2), overlay(new THREE.MeshStandardMaterial({ map: gravelTex, roughness: 1 }), 2));
  gravel.position.set((GRAVEL.x0 + GRAVEL.x1) / 2, 0.008, (GRAVEL.z0 + GRAVEL.z1) / 2); gravel.receiveShadow = true; group.add(gravel);
  const island = new THREE.Mesh(new THREE.CircleGeometry(ISLAND.r, 64).rotateX(-Math.PI / 2), overlay(new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.95 }), 2));
  island.position.set(ISLAND.x, 0.008, ISLAND.z); island.receiveShadow = true; group.add(island);

  // curbs around the island: alternating red / white ring segments
  const segs = 48, reds: THREE.BufferGeometry[] = [], whites: THREE.BufferGeometry[] = [];
  for (let i = 0; i < segs; i++) {
    const geo = new THREE.RingGeometry(ISLAND.r, ISLAND.r + ISLAND.curb, 2, 1, (i / segs) * Math.PI * 2, Math.PI * 2 / segs).rotateX(-Math.PI / 2);
    (i % 2 ? reds : whites).push(geo);
  }
  for (const [geos, color] of [[reds, '#c8352a'], [whites, '#eeeeea']] as const) {
    const m = new THREE.Mesh(mergeGeometries(geos), overlay(new THREE.MeshStandardMaterial({ color, roughness: 0.6 }), 3));
    m.position.set(ISLAND.x, 0.012, ISLAND.z); m.receiveShadow = true; group.add(m);
  }

  // painted lines: pad edge, a grid every 20 m for a sense of speed, and a start box
  const lineMat = overlay(new THREE.MeshStandardMaterial({ color: '#e8e8e2', roughness: 0.7 }), 3);
  const faint = overlay(new THREE.MeshStandardMaterial({ color: '#8a8c90', roughness: 0.8 }), 2);
  const lines: THREE.BufferGeometry[] = [], grid: THREE.BufferGeometry[] = [];
  const strip = (x: number, z: number, w: number, l: number, out: THREE.BufferGeometry[]) => out.push(new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2).translate(x, 0, z));
  for (const s of [-1, 1]) { strip(s * (PAD - 1), 0, 0.3, PAD * 2, lines); strip(0, s * (PAD - 1), PAD * 2, 0.3, lines); }
  for (let v = -PAD + 20; v < PAD; v += 20) { strip(v, 0, 0.12, PAD * 2, grid); strip(0, v, PAD * 2, 0.12, grid); }
  strip(-3, 100, 0.2, 8, lines); strip(3, 100, 0.2, 8, lines); strip(0, 96, 6.2, 0.2, lines);
  const lm = new THREE.Mesh(mergeGeometries(lines), lineMat); lm.position.y = 0.01; group.add(lm);
  const gm = new THREE.Mesh(mergeGeometries(grid), faint); gm.position.y = 0.009; group.add(gm);

  // speed bumps (yellow/black)
  for (const z of BUMPS_Z) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 60, 96).rotateZ(Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: '#d9b42c', roughness: 0.6 }));
    b.position.set(40, -1.18, z); b.receiveShadow = true; group.add(b);
  }
  // walls
  const wallMat = new THREE.MeshStandardMaterial({ color: '#b9bbb6', roughness: 0.9 });
  for (const [x, z, hl, yaw, h] of walls) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(hl * 2, h, 0.6), wallMat);
    m.position.set(x, h / 2, z); m.rotation.y = yaw; m.castShadow = m.receiveShadow = true; group.add(m);
  }

  // ---------------------------------------------------------------- cones (dynamic, instanced)
  const conePos: [number, number][] = [];
  for (let z = 80; z >= -80; z -= 14) conePos.push([-60, z]);                    // slalom
  for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; conePos.push([-20 + Math.cos(a) * 9, -90 + Math.sin(a) * 9]); } // tight circle
  for (let z = 70; z >= 10; z -= 6) { conePos.push([92, z]); conePos.push([102, z]); }      // lane along the wall
  const coneBodies = conePos.map(([x, z]) => {
    const b = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x, 0.36, z).setLinearDamping(0.4).setAngularDamping(0.6));
    world.createCollider(RAPIER.ColliderDesc.cone(0.35, 0.2).setDensity(80).setFriction(0.7).setRestitution(0.3), b);
    return b;
  });
  const coneGeo = mergeGeometries([new THREE.ConeGeometry(0.2, 0.7, 20), new THREE.BoxGeometry(0.42, 0.04, 0.42).translate(0, -0.33, 0)]);
  const cones = new THREE.InstancedMesh(coneGeo, new THREE.MeshStandardMaterial({ color: '#ff6a13', roughness: 0.5 }), coneBodies.length);
  cones.castShadow = true; group.add(cones);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);

  return {
    group,
    spawn: { pos: new THREE.Vector3(0, 0.75, 100), yaw: 0 },
    surfaceAt(x, z) {
      if (x > GRAVEL.x0 && x < GRAVEL.x1 && z > GRAVEL.z0 && z < GRAVEL.z1) return 'gravel';
      const d = Math.hypot(x - ISLAND.x, z - ISLAND.z);
      if (d < ISLAND.r) return 'grass';
      if (d < ISLAND.r + ISLAND.curb) return 'curb';
      if (Math.abs(x) > PAD || Math.abs(z) > PAD) return 'grass';
      return 'asphalt';
    },
    resetPoint(x, z, yaw) {
      const inside = Math.abs(x) < PAD - 5 && Math.abs(z) < PAD - 5 && Math.hypot(x - ISLAND.x, z - ISLAND.z) > ISLAND.r + 4;
      return inside ? { pos: new THREE.Vector3(x, 0.9, z), yaw } : { pos: new THREE.Vector3(0, 0.75, 100), yaw: 0 };
    },
    update() {
      coneBodies.forEach((b, i) => {
        const t = b.translation(), r = b.rotation();
        m4.compose(p.set(t.x, t.y, t.z), q.set(r.x, r.y, r.z, r.w), one);
        cones.setMatrixAt(i, m4);
      });
      cones.instanceMatrix.needsUpdate = true;
    },
  };
}
