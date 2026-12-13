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
import { buildCarKit } from './CarKit';

const WHEEL_NODES = ['WheelFrontL', 'WheelFrontR', 'WheelRearL', 'WheelRearR']; // same order as Vehicle.wheels
const MODEL_COM_Z = 1.486 - HANDLING.frontAxle;   // model space: front axle at z = 1.486, front is +Z

export interface SoftBodyState { roll: number; pitch: number; rollV: number; pitchV: number; jolt: THREE.Vector3; joltV: THREE.Vector3; }

export class CarModel {
  readonly group = new THREE.Group();
  readonly body = new THREE.Group();
  readonly model: THREE.Object3D;
  readonly deformer: Deformer;
  private wheels: { pivot: THREE.Group; spinner: THREE.Group }[] = [];
  private brakeMat?: THREE.MeshStandardMaterial;
  private headMat?: THREE.MeshStandardMaterial;
  private rearLights?: THREE.MeshStandardMaterial;
  private converted = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  readonly paint: THREE.MeshPhysicalMaterial[] = [];
  private soft: SoftBodyState = { roll: 0, pitch: 0, rollV: 0, pitchV: 0, jolt: new THREE.Vector3(), joltV: new THREE.Vector3() };
  private prevVel = new THREE.Vector3();
  private accel = new THREE.Vector3();
  private qInv = new THREE.Quaternion();
  // steering wheel: the column node, its rest rotation and the column axis in its parent's space
  private wheelNode?: THREE.Object3D;
  private wheelRest = new THREE.Quaternion();
  private wheelAxis = new THREE.Vector3();
  private wheelTurn = 0;
  private readonly _q = new THREE.Quaternion();
  /** Steering input -1..1 shown on the cockpit wheel (set by the game; falls back to the front-wheel angle). */
  steerInput: number | null = null;
  private readonly glass: THREE.MeshStandardMaterial[] = [];
  private interiorMats?: Map<THREE.MeshStandardMaterial, number>;

  static async load(assets: Assets, url = 'models/car.glb'): Promise<CarModel> {
    const gltf = await assets.model(url);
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
    const kit = buildCarKit(this.paint[0]);
    this.model.add(kit.group);
    this.rearLights = kit.lights;
    this.model.updateMatrixWorld(true);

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
      // The source model is posed with its front wheels steered ~30°; straighten each wheel (and its calliper)
      // so the steering pivot turns it equally both ways.
      const yaw = CarModel.wheelYaw(node);
      if (Math.abs(yaw) > THREE.MathUtils.degToRad(0.5)) {
        const fix = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
        node.quaternion.premultiply(fix); node.position.applyQuaternion(fix);
        if (pad) { pad.quaternion.premultiply(fix); pad.position.applyQuaternion(fix); }
      }
      this.wheels.push({ pivot, spinner });
    }
    this.group.traverse(o => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.setupSteeringWheel();
    this.deformer = new Deformer(this.model, m => /^Body(?!Underside)|^License/.test(m.name) || /^Body/.test(m.parent?.name ?? ''));
  }

  /**
   * How far a wheel (at its pivot, parent frame) is turned about the vertical: the axle is the horizontal
   * direction along which the wheel's vertices spread least. Returns the yaw that turns the axle onto ±x.
   */
  private static wheelYaw(node: THREE.Object3D): number {
    const parent = node.parent!;
    parent.updateMatrixWorld(true);
    const inv = parent.matrixWorld.clone().invert(), m = new THREE.Matrix4(), p = new THREE.Vector3();
    let n = 0, sx = 0, sz = 0, sxx = 0, szz = 0, sxz = 0;
    node.traverse(o => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      m.multiplyMatrices(inv, mesh.matrixWorld);
      const pos = mesh.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        p.fromBufferAttribute(pos, i).applyMatrix4(m);
        n++; sx += p.x; sz += p.z; sxx += p.x * p.x; szz += p.z * p.z; sxz += p.x * p.z;
      }
    });
    if (!n) return 0;
    const cxx = sxx / n - (sx / n) ** 2, czz = szz / n - (sz / n) ** 2, cxz = sxz / n - (sx / n) * (sz / n);
    // direction of least spread in the x-z plane (minor axis of the 2x2 covariance)
    let phi = 0.5 * Math.atan2(2 * cxz, cxx - czz) + Math.PI / 2;
    while (phi > Math.PI / 2) phi -= Math.PI;
    while (phi <= -Math.PI / 2) phi += Math.PI;
    // axle along (cos phi, 0, sin phi); a turn of phi about +y brings it onto x
    return phi;
  }

  private setupMaterials(): void {
    const done = new Set<THREE.Material>();
    this.model.traverse(o => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      mats.forEach((m0, i) => {
        let m = m0;
        // Only the main paint keeps the (costlier) physical shader; everything else becomes standard.
        if ((m as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial && !/^Paint 1/.test(m.name) && m.name !== 'Glass') {
          const cached = this.converted.get(m);
          if (cached) m = cached;
          else {
            const p = m as THREE.MeshPhysicalMaterial;
            const st = new THREE.MeshStandardMaterial({ name: p.name, color: p.color, map: p.map, normalMap: p.normalMap, normalScale: p.normalScale,
              roughness: p.roughness, roughnessMap: p.roughnessMap, metalness: p.metalness, metalnessMap: p.metalnessMap, aoMap: p.aoMap,
              emissive: p.emissive, emissiveMap: p.emissiveMap, emissiveIntensity: p.emissiveIntensity, side: p.side,
              transparent: p.transparent, opacity: p.opacity, alphaTest: p.alphaTest });
            this.converted.set(m, st); m = st;
          }
          if (Array.isArray(mesh.material)) mesh.material[i] = m; else mesh.material = m;
        }
        if (m.name === 'Glass') {
          // transmission needs an extra scene pass; a tinted, reflective transparent surface reads the same in
          // motion. Every mesh that shares the source glass gets the same replacement.
          let g = this.converted.get(m) as THREE.MeshStandardMaterial | undefined;
          if (!g && (m as THREE.MeshStandardMaterial).isMeshStandardMaterial && this.glass.includes(m as THREE.MeshStandardMaterial)) g = m as THREE.MeshStandardMaterial;
          if (!g) {
            g = new THREE.MeshStandardMaterial({ name: 'Glass', color: '#0c1116', metalness: 0.1, roughness: 0.08, transparent: true, opacity: 0.62,
              envMapIntensity: 0.75, depthWrite: false });
            this.converted.set(m, g); this.glass.push(g);
          }
          if (Array.isArray(mesh.material)) mesh.material[i] = g; else mesh.material = g;
          mesh.renderOrder = 2;
          return;
        }
        if (done.has(m)) return; done.add(m);
        const name = m.name;
        // the source's emissive logo texture was stripped; its factor must go too or the part glows white
        const sm = m as THREE.MeshStandardMaterial;
        if (sm.emissive && !sm.emissiveMap) sm.emissive.set(0x000000);
        if (/^Paint 1/.test(name)) {
          const p = m as THREE.MeshPhysicalMaterial;
          // calm clear coat: a mirror-sharp coat made the reflections flicker as the scenery streamed past
          p.metalness = 0.35; p.roughness = 0.42; p.clearcoat = 0.7; p.clearcoatRoughness = 0.14;
          p.normalMap = null; p.iridescence = 0; p.envMapIntensity = 0.85;
          this.paint.push(p);
        } else if (/^Paint 2/.test(name)) {
          const p = m as THREE.MeshStandardMaterial;
          // gloss black accents: keep them reading black from above (a mirror-like black just shows the sky)
          p.color.setScalar(0.02); p.metalness = 0.3; p.roughness = 0.4; p.envMapIntensity = 0.7;
        } else if (name === 'Mechanical') {
          const k = m as THREE.MeshStandardMaterial; k.metalnessMap = null; k.roughnessMap = null; k.metalness = 0.6; k.roughness = 0.65; k.needsUpdate = true;
        } else if (name === 'Mirror') {
          const k = m as THREE.MeshStandardMaterial; k.roughness = 0.12; k.envMapIntensity = 0.8;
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

  /** The wheel, its spokes and the emblem hang under one column node; it turns about the column axis. */
  private setupSteeringWheel(): void {
    const node = this.model.getObjectByName('InteriorSteeringCylinder');
    if (!node || !node.parent) return;
    this.wheelNode = node;
    this.wheelRest.copy(node.quaternion);
    // column axis measured from the wheel rim (model space, pointing from the driver to the dash)
    const axisModel = new THREE.Vector3(-0.009, -0.339, 0.941).normalize();
    this.model.updateMatrixWorld(true);
    const qModel = this.model.getWorldQuaternion(new THREE.Quaternion());
    const qParent = node.parent.getWorldQuaternion(new THREE.Quaternion());
    // model space -> parent space
    this.wheelAxis.copy(axisModel).applyQuaternion(qModel).applyQuaternion(qParent.invert()).normalize();
    // the source model poses the wheel turned 15° to the right (measured: that is where its spokes are
    // mirror-symmetric); make the centred position the rest position
    this.wheelRest.premultiply(new THREE.Quaternion().setFromAxisAngle(this.wheelAxis, THREE.MathUtils.degToRad(-15)));
  }

  /** Driver's eye in model space (central seat, behind the wheel). */
  static readonly EYE = new THREE.Vector3(0, 0.99, 0.60);
  /** Hood camera in model space: just ahead of the windscreen, above the bonnet. */
  static readonly HOOD = new THREE.Vector3(0, 0.95, 1.78);
  private readonly _eye = new THREE.Vector3();
  /** First-person camera: at the driver's eye, moving with the shell (soft body included). */
  placeCockpitCamera(cam: THREE.PerspectiveCamera, pitchDeg = -6): void { this.placeOnBody(cam, CarModel.EYE, pitchDeg); }
  /** Bonnet camera, moving with the shell. */
  placeHoodCamera(cam: THREE.PerspectiveCamera, pitchDeg = -3): void { this.placeOnBody(cam, CarModel.HOOD, pitchDeg); }

  private placeOnBody(cam: THREE.PerspectiveCamera, point: THREE.Vector3, pitchDeg: number): void {
    this.model.updateWorldMatrix(true, false);
    this._eye.copy(point).applyMatrix4(this.model.matrixWorld);
    cam.position.copy(this._eye);
    this.body.getWorldQuaternion(cam.quaternion);
    cam.quaternion.multiply(this._q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), pitchDeg * Math.PI / 180));
    cam.up.set(0, 1, 0).applyQuaternion(cam.quaternion);
  }

  /**
   * Inside view: the windscreen is seen from behind at a grazing angle, where the tinted glass would darken
   * the whole road, so it is made nearly clear.
   */
  setInterior(inside: boolean): void {
    for (const g of this.glass) { g.opacity = inside ? 0.12 : 0.62; }
    // the cabin sits in the body's shadow; from inside, lift its ambient light so the wheel and dash read
    if (!this.interiorMats) {
      const set = new Map<THREE.MeshStandardMaterial, number>();
      this.model.traverse(o => {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (!(o as THREE.Mesh).isMesh || !m?.isMeshStandardMaterial || this.glass.includes(m) || set.has(m)) return;
        let inCabin = false;
        for (let a: THREE.Object3D | null = o; a && a !== this.model; a = a.parent) if (/^Interior/.test(a.name)) { inCabin = true; break; }
        if (inCabin) set.set(m, m.envMapIntensity);
      });
      this.interiorMats = set;
    }
    for (const [m, base] of this.interiorMats) m.envMapIntensity = inside ? base * 3 : base;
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
    const braking = v.brake > 0.05;
    if (this.brakeMat) this.brakeMat.emissiveIntensity = braking ? 7 + v.brake * 5 : 0.7;
    if (this.rearLights) this.rearLights.emissiveIntensity = braking ? 9 + v.brake * 5 : 2.2;
    if (this.headMat) this.headMat.emissiveIntensity = 1.2;
    if (this.wheelNode) {
      // ±135° at full input, eased a little so it doesn't twitch with every tremor of the phone
      const lock = THREE.MathUtils.degToRad(HANDLING.steering.maxAngleLowSpeed);
      const target = (this.steerInput ?? THREE.MathUtils.clamp(v.steerAngle / lock, -1, 1)) * THREE.MathUtils.degToRad(135);
      this.wheelTurn += (target - this.wheelTurn) * Math.min(1, dt * 18);
      this.wheelNode.quaternion.copy(this._q.setFromAxisAngle(this.wheelAxis, this.wheelTurn)).multiply(this.wheelRest);
    }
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
