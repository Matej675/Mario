// Tyre smoke and dust (instanced, camera-facing soft particles) and persistent skid marks
// (a ring buffer of quads laid on the ground behind sliding wheels).
import * as THREE from 'three';
import type { Vehicle } from '../physics/Vehicle';

const MAX_P = 700;
const MAX_SKID = 6000;

const P_VERT = /* glsl */`
#include <common>
#include <fog_pars_vertex>
attribute vec3 iPos; attribute vec4 iData; attribute vec3 iColor;
uniform vec3 uRight, uUp;
varying vec2 vUv; varying float vAlpha; varying vec3 vColor; varying float vSeed;
void main() {
  vUv = uv; vAlpha = iData.y; vColor = iColor; vSeed = iData.w;
  float s = iData.x, r = iData.z;
  vec2 p = position.xy;
  p = vec2(p.x * cos(r) - p.y * sin(r), p.x * sin(r) + p.y * cos(r)) * s;
  vec3 wp = iPos + uRight * p.x + uUp * p.y;
  vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const P_FRAG = /* glsl */`
#include <common>
#include <fog_pars_fragment>
varying vec2 vUv; varying float vAlpha; varying vec3 vColor; varying float vSeed;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main() {
  vec2 c = vUv - 0.5;
  float d = length(c) * 2.0;
  float puff = n(vUv * 4.0 + vSeed * 13.0) * 0.6 + n(vUv * 9.0 - vSeed * 7.0) * 0.4;
  float a = smoothstep(1.0, 0.25, d + (puff - 0.5) * 0.5) * vAlpha;
  if (a < 0.004) discard;
  // cheap lighting: brighter on top, as if lit from the sky
  vec3 col = vColor * (0.75 + 0.35 * (0.5 - c.y));
  gl_FragColor = vec4(col, a);
  #include <fog_fragment>
}`;

interface Particle { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; size: number; grow: number; alpha: number; rot: number; vr: number; r: number; g: number; b: number; seed: number; }

export class Effects {
  private parts: Particle[] = [];
  private mesh: THREE.InstancedMesh;
  private iPos: THREE.InstancedBufferAttribute; private iData: THREE.InstancedBufferAttribute; private iColor: THREE.InstancedBufferAttribute;
  private mat: THREE.ShaderMaterial;
  // skid marks
  private skid: THREE.Mesh; private skidPos: Float32Array; private skidCol: Float32Array; private skidNext = 0;
  private last: (THREE.Vector3 | null)[] = [null, null, null, null];
  private lastSide: THREE.Vector3[] = [0, 1, 2, 3].map(() => new THREE.Vector3());
  private spawnAcc = [0, 0, 0, 0];
  private _r = new THREE.Vector3(); private _u = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    const quad = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = quad.index; geo.setAttribute('position', quad.getAttribute('position')); geo.setAttribute('uv', quad.getAttribute('uv'));
    this.iPos = new THREE.InstancedBufferAttribute(new Float32Array(MAX_P * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.iData = new THREE.InstancedBufferAttribute(new Float32Array(MAX_P * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.iColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_P * 3), 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iPos', this.iPos); geo.setAttribute('iData', this.iData); geo.setAttribute('iColor', this.iColor);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: P_VERT, fragmentShader: P_FRAG, transparent: true, depthWrite: false, fog: true,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uRight: { value: new THREE.Vector3() }, uUp: { value: new THREE.Vector3() } }]),
    });
    this.mesh = new THREE.InstancedMesh(geo, this.mat, MAX_P);
    this.mesh.frustumCulled = false; this.mesh.count = 0; this.mesh.renderOrder = 5;
    scene.add(this.mesh);

    // skid marks: 4 vertices per quad, vertex colour alpha
    this.skidPos = new Float32Array(MAX_SKID * 4 * 3);
    this.skidCol = new Float32Array(MAX_SKID * 4 * 4);
    const idx = new Uint32Array(MAX_SKID * 6);
    for (let q = 0; q < MAX_SKID; q++) { const v = q * 4, o = q * 6; idx[o] = v; idx[o + 1] = v + 1; idx[o + 2] = v + 2; idx[o + 3] = v + 1; idx[o + 4] = v + 3; idx[o + 5] = v + 2; }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(this.skidPos, 3).setUsage(THREE.DynamicDrawUsage));
    sg.setAttribute('color', new THREE.BufferAttribute(this.skidCol, 4).setUsage(THREE.DynamicDrawUsage));
    sg.setIndex(new THREE.BufferAttribute(idx, 1));
    sg.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(MAX_SKID * 4 * 3).fill(0).map((_, i) => i % 3 === 1 ? 1 : 0), 3));
    this.skid = new THREE.Mesh(sg, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.75, vertexColors: true, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    this.skid.frustumCulled = false; this.skid.receiveShadow = true; this.skid.renderOrder = 1;
    scene.add(this.skid);
  }

  private emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, alpha: number, col: [number, number, number], grow: number): void {
    let p: Particle;
    if (this.parts.length < MAX_P) { p = {} as Particle; this.parts.push(p); }
    else { p = this.parts[0]; for (const q of this.parts) if (q.age / q.life > p.age / p.life) p = q; }   // recycle the oldest
    Object.assign(p, { x, y, z, vx, vy, vz, age: 0, life, size, grow, alpha, rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.8, r: col[0], g: col[1], b: col[2], seed: Math.random() });
  }

  /** Per frame: spawn from the car's wheels, move particles, lay skid marks. */
  update(v: Vehicle, carQuat: THREE.Quaternion, camera: THREE.Camera, dt: number, active: boolean): void {
    if (active && dt > 0) {
      const lv = v.body.linvel();
      v.wheels.forEach((w, i) => {
        if (!w.contact) { this.last[i] = null; return; }
        const paved = w.surface === 'asphalt' || w.surface === 'curb';
        const sliding = w.slide > 0.45 && v.speed > 2;
        // --- smoke (paved) / dust (grass, gravel)
        let rate = 0, col: [number, number, number] = [0.75, 0.75, 0.76], size = 0.9, life = 2.6, alpha = 0.32;
        if (paved && sliding) rate = (w.slide - 0.4) * 55;
        else if (!paved && v.speed > 4) { rate = Math.min(1, v.speed / 25) * (w.surface === 'gravel' ? 30 : 12) + w.slide * 15; col = w.surface === 'gravel' ? [0.52, 0.47, 0.4] : [0.42, 0.36, 0.25]; size = 0.7; life = 1.8; alpha = w.surface === 'gravel' ? 0.38 : 0.22; }
        this.spawnAcc[i] += rate * dt;
        while (this.spawnAcc[i] >= 1) {
          this.spawnAcc[i] -= 1;
          const cp = w.contactPoint;
          this.emit(cp.x + (Math.random() - 0.5) * 0.3, cp.y + 0.15, cp.z + (Math.random() - 0.5) * 0.3,
            lv.x * 0.25 + (Math.random() - 0.5) * 1.2, 0.5 + Math.random() * 0.7, lv.z * 0.25 + (Math.random() - 0.5) * 1.2, size, life * (0.7 + Math.random() * 0.6), alpha, col, 2.2);
        }
        // --- skid marks
        const mark = paved ? (sliding ? Math.min(0.85, (w.slide - 0.35) * 1.1) : 0) : (v.speed > 3 ? 0.18 : 0);
        const p = w.contactPoint;
        if (mark <= 0) { this.last[i] = null; return; }
        const side = this._r.set(1, 0, 0).applyQuaternion(carQuat);
        const prev = this.last[i];
        if (prev && prev.distanceToSquared(p) > 0.09 && prev.distanceToSquared(p) < 9) {
          this.addSkid(prev, this.lastSide[i], p, side, mark, paved);
          prev.copy(p); this.lastSide[i].copy(side);
        } else if (!prev) { this.last[i] = p.clone(); this.lastSide[i].copy(side); }
        else if (prev.distanceToSquared(p) >= 9) { prev.copy(p); }
      });
    }

    // move + upload particles
    const right = this._r.setFromMatrixColumn(camera.matrixWorld, 0), up = this._u.setFromMatrixColumn(camera.matrixWorld, 1);
    this.mat.uniforms.uRight.value.copy(right); this.mat.uniforms.uUp.value.copy(up);
    let n = 0;
    for (let k = this.parts.length - 1; k >= 0; k--) {
      const p = this.parts[k];
      p.age += dt;
      if (p.age >= p.life) { this.parts[k] = this.parts[this.parts.length - 1]; this.parts.pop(); continue; }
      const drag = Math.exp(-1.6 * dt);
      p.vx *= drag; p.vz *= drag; p.vy = p.vy * drag + 0.25 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += p.vr * dt;
      const f = p.age / p.life;
      this.iPos.setXYZ(n, p.x, p.y, p.z);
      this.iData.setXYZW(n, p.size * (1 + p.grow * f), p.alpha * Math.min(1, p.age * 6) * (1 - f) * (1 - f), p.rot, p.seed);
      this.iColor.setXYZ(n, p.r, p.g, p.b);
      n++;
    }
    this.mesh.count = n;
    this.iPos.needsUpdate = this.iData.needsUpdate = this.iColor.needsUpdate = true;
  }

  private addSkid(a: THREE.Vector3, sa: THREE.Vector3, b: THREE.Vector3, sb: THREE.Vector3, alpha: number, paved: boolean): void {
    const q = this.skidNext, P = this.skidPos, C = this.skidCol, w = 0.13;
    const put = (v: number, p: THREE.Vector3, s: THREE.Vector3, k: number) => { P[v * 3] = p.x + s.x * w * k; P[v * 3 + 1] = p.y + 0.012; P[v * 3 + 2] = p.z + s.z * w * k; };
    put(q * 4, a, sa, -1); put(q * 4 + 1, a, sa, 1); put(q * 4 + 2, b, sb, -1); put(q * 4 + 3, b, sb, 1);
    const [r, g, bl] = paved ? [0.012, 0.012, 0.012] : [0.05, 0.04, 0.025];
    for (let k = 0; k < 4; k++) { const o = (q * 4 + k) * 4; C[o] = r; C[o + 1] = g; C[o + 2] = bl; C[o + 3] = alpha; }
    this.skidNext = (q + 1) % MAX_SKID;
    const geo = this.skid.geometry;
    const pa = geo.getAttribute('position') as THREE.BufferAttribute, ca = geo.getAttribute('color') as THREE.BufferAttribute;
    pa.addUpdateRange(q * 12, 12); ca.addUpdateRange(q * 16, 16);
    pa.needsUpdate = true; ca.needsUpdate = true;
  }

  clearSkids(): void { this.skidCol.fill(0); (this.skid.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true; }
}
