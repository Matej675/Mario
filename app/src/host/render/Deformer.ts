// Soft-body dents: pushes the vertices of the body panels inward around an impact point, with a smooth
// falloff and a little noise so it reads as crumpled metal. Normals are rebuilt only where something moved,
// so hard edges and seams stay as authored. reset() restores the factory shape.
import * as THREE from 'three';

interface Dentable {
  mesh: THREE.Mesh;
  pos: Float32Array;          // live positions (local)
  orig: Float32Array;         // factory positions
  nrm: Float32Array;          // live normals
  origN: Float32Array;
  index: ArrayLike<number> | null;
  adjStart?: Uint32Array;     // vertex -> triangles (CSR), built on first dent
  adjTris?: Uint32Array;
  radius: number;             // local bounding radius
  centre: THREE.Vector3;
  scale: number;              // world units per local unit
}

const _inv = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Vector3(), _c = new THREE.Vector3();
const hash = (i: number) => { const x = Math.sin(i * 12.9898) * 43758.5453; return x - Math.floor(x); };

function toFloat(attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): Float32Array {
  const out = new Float32Array(attr.count * 3);
  for (let i = 0; i < attr.count; i++) { out[i * 3] = attr.getX(i); out[i * 3 + 1] = attr.getY(i); out[i * 3 + 2] = attr.getZ(i); }
  return out;
}

export class Deformer {
  private items: Dentable[] = [];
  /** Largest dent depth allowed at any vertex (metres). */
  maxDepth = 0.22;
  dented = false;

  constructor(root: THREE.Object3D, filter: (m: THREE.Mesh) => boolean) {
    root.updateMatrixWorld(true);
    root.traverse(o => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !filter(mesh)) return;
      const g = mesh.geometry.clone();          // meshes may share geometry; dents must not
      const pa = g.getAttribute('position'), na = g.getAttribute('normal');
      if (!pa || !na) return;
      const pos = toFloat(pa), nrm = toFloat(na);
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3).setUsage(THREE.DynamicDrawUsage));
      g.computeBoundingSphere();
      mesh.geometry = g;
      const s = new THREE.Vector3(); mesh.matrixWorld.decompose(new THREE.Vector3(), new THREE.Quaternion(), s);
      this.items.push({ mesh, pos, orig: pos.slice(), nrm, origN: nrm.slice(), index: g.index ? g.index.array : null,
        radius: g.boundingSphere!.radius, centre: g.boundingSphere!.center.clone(), scale: (Math.abs(s.x) + Math.abs(s.y) + Math.abs(s.z)) / 3 });
    });
  }

  /**
   * @param point  world-space impact point
   * @param dir    world-space unit direction to push the metal (into the car)
   * @param depth  metres at the centre of the dent
   * @param radius metres
   */
  dent(point: THREE.Vector3, dir: THREE.Vector3, depth: number, radius: number): void {
    if (depth <= 0) return;
    this.dented = true;
    for (const it of this.items) {
      const m = it.mesh;
      m.updateWorldMatrix(true, false);
      _c.copy(it.centre).applyMatrix4(m.matrixWorld);
      if (_c.distanceTo(point) > radius + it.radius * it.scale) continue;
      _inv.copy(m.matrixWorld).invert();
      _p.copy(point).applyMatrix4(_inv);                                        // local impact point
      _q.copy(point).addScaledVector(dir, depth).applyMatrix4(_inv).sub(_p);    // local push vector (depth)
      const rL = radius / it.scale, r2 = rL * rL, maxL = this.maxDepth / it.scale;
      const pos = it.pos, orig = it.orig;
      const moved: number[] = [];
      for (let i = 0, n = pos.length / 3; i < n; i++) {
        const dx = pos[i * 3] - _p.x, dy = pos[i * 3 + 1] - _p.y, dz = pos[i * 3 + 2] - _p.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= r2) continue;
        const f = 1 - Math.sqrt(d2) / rL;
        const w = f * f * (3 - 2 * f) * (0.75 + 0.5 * hash(i + n));            // smooth bowl, crumpled a bit
        let x = pos[i * 3] + _q.x * w, y = pos[i * 3 + 1] + _q.y * w, z = pos[i * 3 + 2] + _q.z * w;
        // never push a vertex further than maxDepth from where it started
        const ox = x - orig[i * 3], oy = y - orig[i * 3 + 1], oz = z - orig[i * 3 + 2];
        const ol = Math.sqrt(ox * ox + oy * oy + oz * oz);
        if (ol > maxL) { const k = maxL / ol; x = orig[i * 3] + ox * k; y = orig[i * 3 + 1] + oy * k; z = orig[i * 3 + 2] + oz * k; }
        pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
        moved.push(i);
      }
      if (!moved.length) continue;
      this.renormal(it, moved);
      const g = m.geometry;
      g.getAttribute('position').needsUpdate = true;
      g.getAttribute('normal').needsUpdate = true;
    }
  }

  private renormal(it: Dentable, verts: number[]): void {
    const idx = it.index; if (!idx) return;
    if (!it.adjStart) {
      const nv = it.pos.length / 3, nt = idx.length / 3;
      const count = new Uint32Array(nv + 1);
      for (let t = 0; t < nt * 3; t++) count[idx[t] + 1]++;
      for (let i = 0; i < nv; i++) count[i + 1] += count[i];
      const fill = count.slice(0, nv), tris = new Uint32Array(nt * 3);
      for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) tris[fill[idx[t * 3 + k]]++] = t;
      it.adjStart = count; it.adjTris = tris;
    }
    const P = it.pos, N = it.nrm, S = it.adjStart!, T = it.adjTris!;
    for (const v of verts) {
      let nx = 0, ny = 0, nz = 0;
      for (let k = S[v]; k < S[v + 1]; k++) {
        const t = T[k], a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3;
        const e1x = P[b] - P[a], e1y = P[b + 1] - P[a + 1], e1z = P[b + 2] - P[a + 2];
        const e2x = P[c] - P[a], e2y = P[c + 1] - P[a + 1], e2z = P[c + 2] - P[a + 2];
        nx += e1y * e2z - e1z * e2y; ny += e1z * e2x - e1x * e2z; nz += e1x * e2y - e1y * e2x;   // area-weighted
      }
      const l = Math.hypot(nx, ny, nz);
      if (l < 1e-12) continue;
      // keep the authored normal's side (some panels are wound inconsistently)
      const o = it.origN, s = (nx * o[v * 3] + ny * o[v * 3 + 1] + nz * o[v * 3 + 2]) < 0 ? -1 : 1;
      N[v * 3] = s * nx / l; N[v * 3 + 1] = s * ny / l; N[v * 3 + 2] = s * nz / l;
    }
  }

  reset(): void {
    if (!this.dented) return;
    this.dented = false;
    for (const it of this.items) {
      it.pos.set(it.orig); it.nrm.set(it.origN);
      it.mesh.geometry.getAttribute('position').needsUpdate = true;
      it.mesh.geometry.getAttribute('normal').needsUpdate = true;
    }
  }
}
