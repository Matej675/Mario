// The circuit's centre line: a closed spline sampled every metre, with per-sample frames, curvature,
// curb and gravel-trap flags, and a spatial grid for fast "where am I relative to the track" queries.
import * as THREE from 'three';
import { LAYOUT } from './layout';

export interface TrackQuery {
  i: number;          // nearest sample index
  s: number;          // distance along the lap (m)
  lateral: number;    // signed distance from the centre line (+ = right of the driving direction)
  dist: number;       // |lateral|, or Infinity if far from the track
  y: number;          // road height at the nearest point
}

const CELL = 16, REACH = 72;

export class TrackSpline {
  readonly n: number;
  readonly length: number;
  readonly px: Float32Array; readonly py: Float32Array; readonly pz: Float32Array;
  readonly fx: Float32Array; readonly fz: Float32Array;       // forward (unit, flat)
  readonly rx: Float32Array; readonly rz: Float32Array;       // right (unit, flat)
  readonly curvature: Float32Array;                           // signed 1/m, + = turning right
  readonly curbL: Uint8Array; readonly curbR: Uint8Array;
  readonly gravelL: Float32Array; readonly gravelR: Float32Array;  // gravel width beyond the curbs (0 = grass)
  readonly half = LAYOUT.width / 2;
  /** Distance from the centre line to the barrier face, per side (smoothed). */
  readonly wallL: Float32Array; readonly wallR: Float32Array;
  private grid = new Map<number, number[]>();
  readonly bounds = new THREE.Box2();

  constructor() {
    const pts = LAYOUT.points.map(([x, z, y]) => new THREE.Vector3(x, y, z));
    const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal');
    const len = curve.getLength();
    const n = Math.round(len);
    this.n = n; this.length = len;
    const P = curve.getSpacedPoints(n);   // n + 1 points; last == first
    this.px = new Float32Array(n); this.py = new Float32Array(n); this.pz = new Float32Array(n);
    this.fx = new Float32Array(n); this.fz = new Float32Array(n); this.rx = new Float32Array(n); this.rz = new Float32Array(n);
    this.curvature = new Float32Array(n);
    for (let i = 0; i < n; i++) { this.px[i] = P[i].x; this.py[i] = P[i].y; this.pz[i] = P[i].z; this.bounds.expandByPoint(new THREE.Vector2(P[i].x, P[i].z)); }
    for (let i = 0; i < n; i++) {
      const a = this.idx(i - 1), b = this.idx(i + 1);
      let dx = this.px[b] - this.px[a], dz = this.pz[b] - this.pz[a];
      const l = Math.hypot(dx, dz); dx /= l; dz /= l;
      this.fx[i] = dx; this.fz[i] = dz; this.rx[i] = -dz; this.rz[i] = dx;
    }
    // curvature from heading change over ±6 m, then smoothed
    const raw = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = this.idx(i - 6), b = this.idx(i + 6);
      const ha = Math.atan2(this.fz[a], this.fx[a]), hb = Math.atan2(this.fz[b], this.fx[b]);
      let d = hb - ha; d = Math.atan2(Math.sin(d), Math.cos(d));
      raw[i] = d / 12;   // + = heading angle increasing = turning toward +right (right = (-fz, fx))
    }
    for (let i = 0; i < n; i++) { let s = 0; for (let k = -8; k <= 8; k++) s += raw[this.idx(i + k)]; this.curvature[i] = s / 17; }

    // curbs: on the inside of corners around the apex and on the outside at the exit
    this.curbL = new Uint8Array(n); this.curbR = new Uint8Array(n);
    this.gravelL = new Float32Array(n); this.gravelR = new Float32Array(n);
    const C = LAYOUT.curbs, G = LAYOUT.gravel;
    for (let i = 0; i < n; i++) {
      const k = this.curvature[i], ak = Math.abs(k);
      if (ak > 1 / C.insideRadius) { (k > 0 ? this.curbR : this.curbL)[i] = 1; }
      if (ak > 1 / C.outsideRadius) {
        const arr = k > 0 ? this.curbL : this.curbR;
        for (let e = 0; e < C.exitLength; e++) arr[this.idx(i + e)] = 1;
      }
      if (ak > 1 / G.radius) {
        // outside of tight corners, from a little before to well after (cars run wide on exit)
        const arr = k > 0 ? this.gravelL : this.gravelR;
        for (let e = -G.before; e < G.after; e++) arr[this.idx(i + e)] = G.width;
      }
    }
    // no gravel next to the start/finish straight and pits
    for (const [a, b] of LAYOUT.noGravel) for (let i = a; i < b; i++) { this.gravelL[this.idx(i)] = 0; this.gravelR[this.idx(i)] = 0; }
    // close tiny gaps in curbs (looks better, avoids flicker of the rumble)
    for (const arr of [this.curbL, this.curbR]) {
      for (let i = 0; i < n; i++) if (!arr[i]) { let a = 0, b = 0; for (let k = 1; k < 10; k++) { if (arr[this.idx(i - k)]) a = 1; if (arr[this.idx(i + k)]) b = 1; } if (a && b) arr[i] = 2; }
      for (let i = 0; i < n; i++) if (arr[i] === 2) arr[i] = 1;
    }

    // barrier line: beyond the curb, the run-off or gravel; smoothed so the wall flows
    this.wallL = new Float32Array(n); this.wallR = new Float32Array(n);
    for (const [g, w] of [[this.gravelL, this.wallL], [this.gravelR, this.wallR]] as const) {
      const raw = new Float32Array(n);
      for (let i = 0; i < n; i++) raw[i] = this.half + C.width + Math.max(LAYOUT.runoff, g[i] + 2);
      for (let i = 0; i < n; i++) { let m = 0; for (let k = -20; k <= 20; k++) m = Math.max(m, raw[this.idx(i + k)] * (1 - Math.abs(k) / 60)); w[i] = m; }
    }

    // spatial grid: each cell lists samples within REACH of it
    for (let i = 0; i < n; i++) {
      const cx0 = Math.floor((this.px[i] - REACH) / CELL), cx1 = Math.floor((this.px[i] + REACH) / CELL);
      const cz0 = Math.floor((this.pz[i] - REACH) / CELL), cz1 = Math.floor((this.pz[i] + REACH) / CELL);
      for (let cx = cx0; cx <= cx1; cx++) for (let cz = cz0; cz <= cz1; cz++) {
        const key = cx * 73856093 ^ cz * 19349663;
        let l = this.grid.get(key); if (!l) this.grid.set(key, l = []);
        l.push(i);
      }
    }
  }

  idx(i: number): number { return ((i % this.n) + this.n) % this.n; }

  /** Nearest point on the centre line (within ~70 m; beyond that dist = Infinity). */
  query(x: number, z: number, out: TrackQuery): TrackQuery {
    const key = Math.floor(x / CELL) * 73856093 ^ Math.floor(z / CELL) * 19349663;
    const list = this.grid.get(key);
    out.dist = Infinity; out.lateral = 0; out.i = 0; out.s = 0; out.y = 0;
    if (!list) return out;
    let best = Infinity, bi = 0;
    for (const i of list) { const dx = x - this.px[i], dz = z - this.pz[i], d = dx * dx + dz * dz; if (d < best) { best = d; bi = i; } }
    // refine on the segment toward the nearer neighbour
    const j = this.idx(bi + 1), h = this.idx(bi - 1);
    let a = bi, b = j;
    const dj = (x - this.px[j]) ** 2 + (z - this.pz[j]) ** 2, dh = (x - this.px[h]) ** 2 + (z - this.pz[h]) ** 2;
    if (dh < dj) { a = h; b = bi; }
    const ex = this.px[b] - this.px[a], ez = this.pz[b] - this.pz[a];
    const t = Math.max(0, Math.min(1, ((x - this.px[a]) * ex + (z - this.pz[a]) * ez) / (ex * ex + ez * ez)));
    const cx = this.px[a] + ex * t, cz = this.pz[a] + ez * t;
    const lat = (x - cx) * this.rx[a] + (z - cz) * this.rz[a];
    out.i = t < 0.5 ? a : b;
    out.s = a + t;
    out.lateral = lat; out.dist = Math.abs(lat);
    out.y = this.py[a] + (this.py[b] - this.py[a]) * t;
    return out;
  }
}
