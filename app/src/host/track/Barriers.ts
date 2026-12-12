// Concrete barriers (Jersey profile, extruded along the wall line) and tyre walls in front of them at the
// tight corners. Walls are skipped on the inside of corners where the offset line would fold over itself.
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { TrackSpline } from './TrackSpline';

// cross-section, outward from the wall line: [offset, height]
const PROFILE: [number, number][] = [[0, -0.3], [0, 0.07], [0.16, 0.32], [0.23, 0.82], [0.4, 0.82], [0.62, 0.07], [0.62, -0.3]];
/** Collision shape: a plain vertical face, taller than the barrier. The Jersey slope launched cars into rolls. */
const PHYS_PROFILE: [number, number][] = [[0.04, -0.4], [0.04, 1.5], [0.6, 1.5]];

export interface WallRun { side: -1 | 1; from: number; to: number; }   // sample range [from, to)

export function wallRuns(t: TrackSpline): WallRun[] {
  const runs: WallRun[] = [];
  for (const side of [-1, 1] as const) {
    const off = side < 0 ? t.wallL : t.wallR;
    const ok = new Uint8Array(t.n);
    for (let i = 0; i < t.n; i++) {
      const k = t.curvature[i];
      const inside = side > 0 ? k > 0 : k < 0;
      // inner offset curve radius = R - offset; keep a healthy margin
      ok[i] = !inside || Math.abs(k) * off[i] < 0.6 ? 1 : 0;
    }
    // grow the gaps a little so wall ends don't poke into the fold
    const ok2 = ok.slice();
    for (let i = 0; i < t.n; i++) if (!ok[i]) for (let d = -6; d <= 6; d++) ok2[t.idx(i + d)] = 0;
    // find runs (handle wrap-around by starting at a gap if there is one)
    let start = ok2.indexOf(0);
    if (start < 0) { runs.push({ side, from: 0, to: t.n }); continue; }
    let i = start, inRun = false, from = 0;
    for (let c = 0; c <= t.n; c++, i++) {
      const v = ok2[t.idx(i)];
      if (v && !inRun) { inRun = true; from = i; }
      if ((!v || c === t.n) && inRun) { inRun = false; if (i - from > 8) runs.push({ side, from, to: i }); }
    }
  }
  return runs;
}

export function buildWalls(t: TrackSpline, runs: WallRun[], profile: [number, number][] = PROFILE): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const step = t.length / t.n;
  for (const run of runs) {
    const off = run.side < 0 ? t.wallL : t.wallR;
    const base = pos.length / 3, cols = profile.length;
    let along = 0;
    for (let r = run.from; r <= run.to; r++) {
      const i = t.idx(r);
      for (let c = 0; c < cols; c++) {
        const [o, h] = profile[c];
        const lat = run.side * (off[i] + o);
        pos.push(t.px[i] + t.rx[i] * lat, t.py[i] - 0.2 + h, t.pz[i] + t.rz[i] * lat);
        // v = distance around the profile, so the texture wraps the shape
        uv.push(along, c === 0 ? 0 : c / (cols - 1) * 1.9);
      }
      along += step;
    }
    for (let r = 0; r < run.to - run.from; r++) for (let c = 0; c < cols - 1; c++) {
      const a = base + r * cols + c, b = a + 1, d = a + cols, e = d + 1;
      // forward x up = right, so for the right-hand wall (road on its left) wind the other way
      if (run.side > 0) idx.push(a, b, d, b, e, d); else idx.push(a, d, b, b, d, e);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function addWallPhysics(world: RAPIER.World, t: TrackSpline, runs: WallRun[]): void {
  const g = buildWalls(t, runs, PHYS_PROFILE);
  const p = new Float32Array(g.getAttribute('position').array as Float32Array);
  world.createCollider(RAPIER.ColliderDesc.trimesh(p, new Uint32Array(g.getIndex()!.array)).setFriction(0.25).setRestitution(0.15));
  g.dispose();
}

/** Tyre-wall placements in front of the barrier on the outside of the tightest corners. */
export function tyreWallSpots(t: TrackSpline, runs: WallRun[]): { pos: THREE.Vector3; yaw: number; i: number; side: number }[] {
  const out: { pos: THREE.Vector3; yaw: number; i: number; side: number }[] = [];
  for (const run of runs) {
    const off = run.side < 0 ? t.wallL : t.wallR;
    for (let r = run.from; r < run.to; r++) {
      const i = t.idx(r);
      const k = t.curvature[i];
      const outside = run.side > 0 ? k < 0 : k > 0;
      if (!outside || Math.abs(k) < 1 / 42) continue;
      // one stack every 0.6 m: place several per sample (1 m)
      for (let s = 0; s < 2; s++) {
        const f = s * 0.6;
        const lat = run.side * (off[i] - 0.35);
        const x = t.px[i] + t.rx[i] * lat + t.fx[i] * f, z = t.pz[i] + t.rz[i] * lat + t.fz[i] * f;
        out.push({ pos: new THREE.Vector3(x, t.py[i] - 0.2, z), yaw: Math.atan2(t.fx[i], t.fz[i]), i, side: run.side });
      }
    }
  }
  return out;
}
