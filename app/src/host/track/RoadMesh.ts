// Road surface, curbs and shoulders, generated along the spline. The same triangles are the physics
// surface, so curbs are real bumps the suspension feels.
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { TrackSpline } from './TrackSpline';
import { LAYOUT } from './layout';

const ROAD_COLS = [-1, -0.66, -0.33, 0, 0.33, 0.66, 1];   // fraction of half-width
const CROWN = 0.05;                                        // m the centre sits above the edges (drainage)

export function roadHeightOffset(lateral: number, half: number): number {
  const f = Math.min(1, Math.abs(lateral) / half);
  return CROWN * (1 - f * f);
}

/** Racing line estimate: toward the inside of corners, smoothed so it swings out before and after. */
function racingLine(t: TrackSpline): Float32Array {
  const n = t.n, raw = new Float32Array(n), out = new Float32Array(n);
  for (let i = 0; i < n; i++) raw[i] = Math.tanh(t.curvature[i] * 70) * (t.half - 1.6);
  for (let i = 0; i < n; i++) {
    let s = 0, w = 0;
    for (let k = -25; k <= 25; k++) { const g = Math.exp(-(k * k) / 300); s += raw[t.idx(i + k)] * g; w += g; }
    // the far-ahead/behind curvature pushes the line to the outside: subtract a wider average
    let s2 = 0, w2 = 0;
    for (let k = -60; k <= 60; k += 2) { const g = Math.exp(-(k * k) / 1800); s2 += raw[t.idx(i + k)] * g; w2 += g; }
    out[i] = THREE.MathUtils.clamp((s / w) * 1.6 - (s2 / w2) * 0.8, -(t.half - 1.4), t.half - 1.4);
  }
  return out;
}

export interface RoadGeometry { road: THREE.BufferGeometry; edges: THREE.BufferGeometry; }

export function buildRoad(t: TrackSpline): RoadGeometry {
  const n = t.n, rows = n + 1, half = t.half, line = racingLine(t), step = t.length / n;
  const C = LAYOUT.curbs;

  // ---------------------------------------------------------------- asphalt
  {
    var rp: number[] = [], ruv: number[] = [], rl: number[] = [], ri: number[] = [];
    const cols = ROAD_COLS.length;
    for (let r = 0; r < rows; r++) {
      const i = t.idx(r);
      for (const c of ROAD_COLS) {
        const lat = c * half;
        rp.push(t.px[i] + t.rx[i] * lat, t.py[i] + roadHeightOffset(lat, half), t.pz[i] + t.rz[i] * lat);
        ruv.push(lat, r * step); rl.push(line[i]);
      }
    }
    for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c, b = a + 1, d = a + cols, e = d + 1;
      ri.push(a, b, d, b, e, d);   // columns run left -> right: (right) x (forward) = up
    }
  }
  const road = new THREE.BufferGeometry();
  road.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3));
  road.setAttribute('uv', new THREE.Float32BufferAttribute(ruv, 2));
  road.setAttribute('aLine', new THREE.Float32BufferAttribute(rl, 1));
  road.setIndex(ri);
  road.computeVertexNormals();

  // ---------------------------------------------------------------- edges: curb or shoulder, then a bevel down to the grass
  // profile across (offset from the road edge, height for a curb, height for a plain shoulder)
  const prof: [number, number, number][] = [[0, 0, 0], [0.22, 0.03, -0.004], [C.width * 0.55, 0.05, -0.01], [C.width, 0.015, -0.02], [C.width + 0.5, -0.14, -0.14]];
  const ep: number[] = [], euv: number[] = [], ec: number[] = [], ei: number[] = [];
  for (const side of [-1, 1]) {
    const curb = side < 0 ? t.curbL : t.curbR;
    const base = ep.length / 3;
    // smooth the on/off so curbs ramp in over a few metres
    const k = new Float32Array(n);
    for (let i = 0; i < n; i++) { let s = 0; for (let d = -3; d <= 3; d++) s += curb[t.idx(i + d)]; k[i] = s / 7; }
    for (let r = 0; r < rows; r++) {
      const i = t.idx(r);
      for (const [off, hc, hs] of prof) {
        const lat = side * (half + off);
        const h = hs + (hc - hs) * k[i];
        ep.push(t.px[i] + t.rx[i] * lat, t.py[i] + h, t.pz[i] + t.rz[i] * lat);
        euv.push(lat, r * step); ec.push(k[i]);
      }
    }
    const cols = prof.length;
    for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
      const a = base + r * cols + c, b = a + 1, d = a + cols, e = d + 1;
      if (side > 0) ei.push(a, b, d, b, e, d); else ei.push(a, d, b, b, d, e);
    }
  }
  const edges = new THREE.BufferGeometry();
  edges.setAttribute('position', new THREE.Float32BufferAttribute(ep, 3));
  edges.setAttribute('uv', new THREE.Float32BufferAttribute(euv, 2));
  edges.setAttribute('aCurb', new THREE.Float32BufferAttribute(ec, 1));
  edges.setIndex(ei);
  edges.computeVertexNormals();
  return { road, edges };
}

export function addRoadPhysics(world: RAPIER.World, g: RoadGeometry): void {
  for (const geo of [g.road, g.edges]) {
    const pos = geo.getAttribute('position').array as Float32Array;
    const idx = new Uint32Array(geo.getIndex()!.array);
    world.createCollider(RAPIER.ColliderDesc.trimesh(new Float32Array(pos), idx).setFriction(0.9));
  }
}
