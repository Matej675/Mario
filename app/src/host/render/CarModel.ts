// The player's car: Khronos "CarConcept" glTF (CC-BY 4.0, see CREDITS.md) with tuned PBR materials.
//
// Hierarchy:  group (follows the physics body, interpolated)
//               ├─ body   (soft-body offsets: extra lean/dip/jolt on top of the real physics motion)
//               │    └─ model (the glTF minus its wheels; dents are applied to its meshes)
//               └─ 4 × pivot (steering, at the wheel centre from the suspension) ─ spinner (wheel rotation)
import * as THREE from 'three';
import { HANDLING } from '../../config/handling';
import type { Vehicle } from '../physics/Vehicle';
import type { Assets } from '../assets/Assets';
import { Deformer } from './Deformer';

const WHEEL_NODES = ['WheelFrontL', 'WheelFrontR', 'WheelRearL', 'WheelRearR']; // same order as Vehicle.wheels
const MODEL_COM_Z = 1.486 - HANDLING.frontAxle;   // model space: front axle at z = 1.486, front is +Z

/** Fine random normals: metallic flakes under the clear coat. */
function flakeTexture(): THREE.DataTexture {
  const n = 256, d = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const x = (Math.random() * 2 - 1) * 0.6, y = (Math.random() * 2 - 1) * 0.6, z = Math.sqrt(Math.max(0, 1 - x * x - y * y));
    d[i * 4] = (x * 0.5 + 0.5) * 255; d[i * 4 + 1] = (y * 0.5 + 0.5) * 255; d[i * 4 + 2] = z * 255; d[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(d, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(30, 30); t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

export interface SoftBodyState { roll: number; pitch: number; rollV: number; pitchV: number; jolt: THREE.Vector3; joltV: THREE.Vector3; }

export class CarModel {
  readonly group = new THREE.Group();
  readonly body = new THREE.Group();
  readonly model: THREE.Object3D;
  readonly deformer: Deformer;
  private wheels: { pivot: THREE.Group; spinner: THREE.Group }[] = [];
  private brakeMat?: THREE.MeshStandardMaterial;
  private headMat?: THREE.MeshStandardMaterial;
  readonly paint: THREE.MeshPhysicalMaterial[] = [];
  private soft: SoftBodyState = { roll: 0, pitch: 0, rollV: 0, pitchV: 0, jolt: new THREE.Vector3(), joltV: new THREE.Vector3() };
  private prevVel = new THREE.Vector3();
  private accel = new THREE.Vector3();
  private qInv = new THREE.Quaternion();

  static async load(assets: Assets): Promise<CarModel> {
    const gltf = await assets.model('models/car.glb');
    return new CarModel(gltf.scene);
  }

  private constructor(scene: THREE.Object3D) {
    this.model = scene;
    // model -> car space: turn around (model front is +Z, ours is -Z), centre of mass at the origin
    this.model.rotation.y = Math.PI;
    this.model.position.set(0, -HANDLING.comHeight, MODEL_COM_Z);
    this.body.add(this.model);
    this.group.add(this.body);
    this.group.updateMatrixWorld(true);

    this.setupMaterials();

    // detach the wheels: each goes under a steering pivot + spinner placed by the suspension
    const groupInv = this.group.matrixWorld.clone().invert();
    const rel = new THREE.Matrix4(), pos = new THREE.Vector3(), quat = new THREE.Quaternion(), scl = new THREE.Vector3();
    for (const name of WHEEL_NODES) {
      const node = this.model.getObjectByName(name)!;
      rel.multiplyMatrices(groupInv, node.matrixWorld).decompose(pos, quat, scl);
      const pivot = new THREE.Group(), spinner = new THREE.Group();
      pivot.add(spinner); this.group.add(pivot);
      node.removeFromParent();
      node.position.set(0, 0, 0); node.quaternion.copy(quat); node.scale.copy(scl);
      spinner.add(node);
      // brake callipers steer with the wheel but do not spin
      const pad = node.children.find(c => /BrakePad/.test(c.name));
      if (pad) { node.updateMatrixWorld(true); const m = new THREE.Matrix4().multiplyMatrices(new THREE.Matrix4().copy(spinner.matrixWorld).invert(), pad.matrixWorld); pad.removeFromParent(); m.decompose(pad.position, pad.quaternion, pad.scale); pivot.add(pad); }
      this.wheels.push({ pivot, spinner });
    }
    this.group.traverse(o => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.deformer = new Deformer(this.model, m => /^Body(?!Underside)|^License/.test(m.name) || /^Body/.test(m.parent?.name ?? ''));
  }

  private setupMaterials(): void {
    const flakes = flakeTexture();
    const done = new Set<THREE.Material>();
    this.model.traverse(o => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      mats.forEach((m, i) => {
        if (done.has(m)) return; done.add(m);
        const name = m.name;
        // the source's emissive logo texture was stripped; its factor must go too or the part glows white
        const sm = m as THREE.MeshStandardMaterial;
        if (sm.emissive && !sm.emissiveMap) sm.emissive.set(0x000000);
        if (/^Paint 1/.test(name)) {
          const p = m as THREE.MeshPhysicalMaterial;
          p.metalness = 0.55; p.roughness = 0.38; p.clearcoat = 1; p.clearcoatRoughness = 0.04;
          p.normalMap = flakes; p.normalScale.set(0.12, 0.12); p.envMapIntensity = 1.2;
          this.paint.push(p);
        } else if (/^Paint 2/.test(name)) {
          const p = m as THREE.MeshPhysicalMaterial;
          // gloss black accents: keep them reading black from above (a mirror-like black just shows the sky)
          p.color.setScalar(0.02); p.metalness = 0.3; p.roughness = 0.42; p.clearcoat = 0.6; p.clearcoatRoughness = 0.12;
          p.iridescence = 0; p.envMapIntensity = 0.7;
        } else if (name === 'Glass') {
          // transmission needs an extra scene pass; a tinted, reflective transparent surface reads the same in motion
          const g = new THREE.MeshPhysicalMaterial({ name, color: '#0c1116', metalness: 0, roughness: 0.05, transparent: true, opacity: 0.6,
            envMapIntensity: 0.9, specularIntensity: 1, ior: 1.5, depthWrite: false });
          if (Array.isArray(mesh.material)) mesh.material[i] = g; else mesh.material = g;
          mesh.renderOrder = 2;
        } else if (name === 'Mechanical') {
          const k = m as THREE.MeshStandardMaterial; k.metalnessMap = null; k.roughnessMap = null; k.metalness = 0.6; k.roughness = 0.65; k.needsUpdate = true;
        } else if (name === 'Rim2') {
          const r = m as THREE.MeshStandardMaterial; r.color.setScalar(0.42); r.metalness = 1; r.roughness = 0.22;   // graphite alloy
        } else if (/^Tire/.test(name)) {
          (m as THREE.MeshStandardMaterial).roughness = 0.88;
        } else if (name === 'Brakelight') {
          const b = m as THREE.MeshStandardMaterial;
          b.color.set('#2a0303'); b.emissive.set('#ff1408'); b.emissiveIntensity = 0.7; this.brakeMat = b;
        } else if (name === 'Headlight') {
          const h = m as THREE.MeshStandardMaterial;
          h.color.set('#dddddd'); h.emissive.set('#fff4e0'); h.emissiveIntensity = 1.2; this.headMat = h;
        } else if (name === 'Signallight') {
          const s = m as THREE.MeshStandardMaterial; s.color.set('#3a2200'); s.emissive.set('#000000');
        }
      });
    });
  }

  /** Paint colour (base layer under the clear coat). */
  setPaint(color: THREE.ColorRepresentation): void { for (const p of this.paint) p.color.set(color); }

  update(v: Vehicle, alpha: number, dt: number): void {
    this.group.position.lerpVectors(v.prevPos, v.currPos, alpha);
    this.group.quaternion.slerpQuaternions(v.prevQuat, v.currQuat, alpha);
    v.wheels.forEach((w, i) => {
      const { pivot, spinner } = this.wheels[i];
      pivot.position.set(w.mount.x, w.mount.y - w.suspLen, w.mount.z);
      pivot.rotation.set(0, -w.steer, w.camber ?? 0);
      spinner.rotation.x = -w.spin;
    });
    if (this.brakeMat) this.brakeMat.emissiveIntensity = v.brake > 0.05 ? 7 + v.brake * 5 : 0.7;
    if (this.headMat) this.headMat.emissiveIntensity = 1.2;
    this.softBody(v, dt);
  }

  /** Visual-only secondary motion: the shell lags and overshoots a little, which reads as weight and flex. */
  private softBody(v: Vehicle, dt: number): void {
    if (dt <= 0) return;
    const lv = v.body.linvel();
    const vel = new THREE.Vector3(lv.x, lv.y, lv.z);
    this.accel.subVectors(vel, this.prevVel).divideScalar(Math.max(dt, 1 / 240));
    this.prevVel.copy(vel);
    // acceleration in car space
    this.qInv.copy(this.group.quaternion).invert();
    const a = this.accel.applyQuaternion(this.qInv);
    const s = this.soft, k = 160, c = 15;
    const rollTarget = THREE.MathUtils.clamp(a.x * 0.0035, -0.035, 0.035);   // lean away from the turn
    const pitchTarget = THREE.MathUtils.clamp(a.z * -0.0028, -0.03, 0.03);  // dive under braking, squat on throttle
    s.rollV += ((rollTarget - s.roll) * k - s.rollV * c) * dt; s.roll += s.rollV * dt;
    s.pitchV += ((pitchTarget - s.pitch) * k - s.pitchV * c) * dt; s.pitch += s.pitchV * dt;
    s.joltV.addScaledVector(s.jolt, -260 * dt).multiplyScalar(Math.exp(-11 * dt)); s.jolt.addScaledVector(s.joltV, dt);
    this.body.rotation.set(s.pitch, 0, -s.roll);
    this.body.position.copy(s.jolt);
  }

  /** Kick the soft body (car-space direction, metres per second). */
  jolt(localDir: THREE.Vector3, strength: number): void {
    this.soft.joltV.addScaledVector(localDir, strength);
    this.soft.rollV += localDir.x * strength * 2;
    this.soft.pitchV -= localDir.z * strength * 1.5;
  }

  repair(): void {
    this.deformer.reset();
    const s = this.soft; s.roll = s.pitch = s.rollV = s.pitchV = 0; s.jolt.set(0, 0, 0); s.joltV.set(0, 0, 0);
  }
}
