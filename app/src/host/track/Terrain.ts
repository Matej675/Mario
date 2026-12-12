// Valley terrain around the circuit: flat and just under the road near the track, gentle meadows, then
// forested slopes rising into mountains that meet the HDRI backdrop. One grid with fine spacing near the
// track and coarse spacing far away, split into tiles so the GPU only draws what's in view.
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { TrackSpline, TrackQuery } from './TrackSpline';
import { LAYOUT } from './layout';
import { fbm, ridged } from '../util/noise';

const FINE = 2.5;          // m between vertices near the track
const FINE_HALF = 340;     // half-size of the fine area
const OUTER_HALF = 1700;   // terrain edge
const PHYS_HALF = 420;     // physics covers this much
export const SPLAT_HALF = 400; // surface map covers this much
const SPLAT_RES = 1024;

function axis(): number[] {
  const out = [0]; let x = 0, step = FINE;
  while (x < OUTER_HALF) { if (x >= FINE_HALF) step *= 1.07; x += step; out.push(Math.min(x, OUTER_HALF)); }
  return [...out.slice(1).reverse().map(v => -v), ...out];
}

export class Terrain {
  readonly cx: number; readonly cz: number;      // centre of the terrain (track centre)
  readonly group = new THREE.Group();
  readonly splat: THREE.DataTexture;
  private xs: number[]; private zs: number[];
  private heights: Float32Array;
  private q: TrackQuery = { i: 0, s: 0, lateral: 0, dist: 0, y: 0 };

  constructor(private track: TrackSpline) {
    const b = track.bounds;
    this.cx = (b.min.x + b.max.x) / 2; this.cz = (b.min.y + b.max.y) / 2;
    const a = axis();
    this.xs = a.map(v => v + this.cx); this.zs = a.map(v => v + this.cz);
    const nx = this.xs.length, nz = this.zs.length;
    this.heights = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) this.heights[j * nx + i] = this.heightAt(this.xs[i], this.zs[j]);
    this.splat = this.buildSplat();
  }

  /** Natural ground height before the track flattens it. */
  private natural(x: number, z: number): number {
    const dx = x - this.cx, dz = z - this.cz;
    const r = Math.hypot(dx * 0.9, dz * 1.15);
    let h = fbm(x / 110, z / 110, 4) * 3.2 + fbm(x / 33, z / 33, 2) * 0.7;
    // valley sides: forested foothills beyond the circuit. They stay below ~5° seen from the track so the
    // real mountains in the HDRI backdrop rise behind them instead of being hidden.
    const m = THREE.MathUtils.smoothstep(r, 380, 1600);
    h += Math.pow(m, 1.3) * 95 * (0.7 + 0.6 * ridged(x / 420, z / 420, 4));
    h += THREE.MathUtils.smoothstep(r, 300, 700) * fbm(x / 70, z / 70, 3) * 9;
    return h;
  }

  private heightAt(x: number, z: number): number {
    const nat = this.natural(x, z);
    const q = this.track.query(x, z, this.q);
    if (q.dist === Infinity) return nat;
    const t = this.track, i = q.i;
    const wall = q.lateral < 0 ? t.wallL[i] : t.wallR[i];
    const flat = q.dist <= t.half + LAYOUT.curbs.width + 0.8 ? q.y - 0.14 : q.y - 0.2;   // just under the road, a bit lower beyond
    // flat out to a few metres behind the wall, then blend into the natural ground. Everything reaches the
    // pure natural height before the track lookup runs out of range (72 m), so there is no seam.
    const w = THREE.MathUtils.smoothstep(q.dist, Math.min(wall + 4, 44), Math.min(wall + 40, 68));
    const lift = q.y * (1 - THREE.MathUtils.smoothstep(q.dist, 30, 68));   // near the road, ground follows its height
    return flat + (nat + lift - flat) * w;
  }

  /** Smooth sampled height (bilinear on the grid), for placing scenery. */
  sample(x: number, z: number): number {
    const xs = this.xs, zs = this.zs, nx = xs.length;
    const bi = (arr: number[], v: number) => { let lo = 0, hi = arr.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (arr[m] > v) hi = m; else lo = m; } return lo; };
    const i = Math.max(0, Math.min(nx - 2, bi(xs, x))), j = Math.max(0, Math.min(zs.length - 2, bi(zs, z)));
    const u = THREE.MathUtils.clamp((x - xs[i]) / (xs[i + 1] - xs[i]), 0, 1), v = THREE.MathUtils.clamp((z - zs[j]) / (zs[j + 1] - zs[j]), 0, 1);
    const h = this.heights;
    const a = h[j * nx + i], b = h[j * nx + i + 1], c = h[(j + 1) * nx + i], d = h[(j + 1) * nx + i + 1];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }

  /** Surface map: R = gravel, G = worn dirt at the track edge, B = mown stripes mask (near track). */
  private buildSplat(): THREE.DataTexture {
    const N = SPLAT_RES, data = new Uint8Array(N * N * 4), t = this.track, q = this.q, C = LAYOUT.curbs;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = this.cx - SPLAT_HALF + (i + 0.5) / N * SPLAT_HALF * 2, z = this.cz - SPLAT_HALF + (j + 0.5) / N * SPLAT_HALF * 2;
      t.query(x, z, q);
      let gr = 0, dirt = 0, mown = 0;
      if (q.dist !== Infinity) {
        const g = q.lateral < 0 ? t.gravelL[q.i] : t.gravelR[q.i];
        const edge = t.half + C.width;
        if (g > 0) gr = THREE.MathUtils.smoothstep(q.dist, edge - 0.5, edge + 0.6) * (1 - THREE.MathUtils.smoothstep(q.dist, edge + g - 1.5, edge + g + 1.0));
        dirt = (1 - THREE.MathUtils.smoothstep(q.dist, edge + 0.3, edge + 2.6)) * (0.55 + 0.45 * fbm(x / 6, z / 6, 2));
        const wall = q.lateral < 0 ? t.wallL[q.i] : t.wallR[q.i];
        mown = 1 - THREE.MathUtils.smoothstep(q.dist, wall + 2, wall + 12);
      }
      const o = (j * N + i) * 4;
      data[o] = gr * 255; data[o + 1] = Math.max(0, dirt) * 255; data[o + 2] = mown * 255; data[o + 3] = 255;
    }
    const tex = new THREE.DataTexture(data, N, N);
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true;
    tex.needsUpdate = true;
    return tex;
  }

  build(material: THREE.Material, scene: THREE.Scene): void {
    const xs = this.xs, zs = this.zs, nx = xs.length, nz = zs.length, h = this.heights;
    const TILE = 48;
    for (let tj = 0; tj < nz - 1; tj += TILE) for (let ti = 0; ti < nx - 1; ti += TILE) {
      const i1 = Math.min(nx - 1, ti + TILE), j1 = Math.min(nz - 1, tj + TILE);
      const w = i1 - ti + 1, d = j1 - tj + 1;
      const pos = new Float32Array(w * d * 3), nrm = new Float32Array(w * d * 3);
      for (let j = tj; j <= j1; j++) for (let i = ti; i <= i1; i++) {
        const o = ((j - tj) * w + (i - ti)) * 3;
        pos[o] = xs[i]; pos[o + 1] = h[j * nx + i]; pos[o + 2] = zs[j];
        const il = Math.max(0, i - 1), ir = Math.min(nx - 1, i + 1), jl = Math.max(0, j - 1), jr = Math.min(nz - 1, j + 1);
        const dx = (h[j * nx + ir] - h[j * nx + il]) / (xs[ir] - xs[il]), dz = (h[jr * nx + i] - h[jl * nx + i]) / (zs[jr] - zs[jl]);
        const l = Math.hypot(dx, 1, dz); nrm[o] = -dx / l; nrm[o + 1] = 1 / l; nrm[o + 2] = -dz / l;
      }
      const idx: number[] = [];
      for (let j = 0; j < d - 1; j++) for (let i = 0; i < w - 1; i++) {
        const a = j * w + i, b = a + 1, c = a + w, e = c + 1;
        idx.push(a, c, b, b, c, e);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
      g.setIndex(w * d > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
      g.computeBoundingSphere(); g.computeBoundingBox();
      const m = new THREE.Mesh(g, material);
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      this.group.add(m);
    }
    scene.add(this.group);
  }

  /** Static collider for the part of the terrain the car can reach. */
  addPhysics(world: RAPIER.World): void {
    const xs = this.xs, zs = this.zs, nx = xs.length, h = this.heights;
    const inI = xs.map((x, i) => [x, i] as const).filter(([x]) => Math.abs(x - this.cx) <= PHYS_HALF).map(([, i]) => i);
    const inJ = zs.map((z, j) => [z, j] as const).filter(([z]) => Math.abs(z - this.cz) <= PHYS_HALF).map(([, j]) => j);
    const w = inI.length, d = inJ.length;
    const verts = new Float32Array(w * d * 3);
    inJ.forEach((j, jj) => inI.forEach((i, ii) => { const o = (jj * w + ii) * 3; verts[o] = xs[i]; verts[o + 1] = h[j * nx + i]; verts[o + 2] = zs[j]; }));
    const idx = new Uint32Array((w - 1) * (d - 1) * 6);
    let k = 0;
    for (let j = 0; j < d - 1; j++) for (let i = 0; i < w - 1; i++) { const a = j * w + i, b = a + 1, c = a + w, e = c + 1; idx[k++] = a; idx[k++] = c; idx[k++] = b; idx[k++] = b; idx[k++] = c; idx[k++] = e; }
    world.createCollider(RAPIER.ColliderDesc.trimesh(verts, idx).setFriction(0.8));
  }
}
