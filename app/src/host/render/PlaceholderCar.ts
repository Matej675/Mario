// Phase 1 stand-in car: simple shapes, but the wheels are separate objects that spin, steer and
// follow the suspension, and the brake lights work. Replaced by the glTF model in phase 2.
import * as THREE from 'three';
import { HANDLING } from '../../config/handling';
import type { Vehicle } from '../physics/Vehicle';

export class PlaceholderCar {
  readonly group = new THREE.Group();
  private wheels: { pivot: THREE.Group; spinner: THREE.Group }[] = [];
  private brakeMat: THREE.MeshStandardMaterial;
  private reverseMat: THREE.MeshStandardMaterial;

  constructor() {
    const paint = new THREE.MeshPhysicalMaterial({ color: '#c3271c', metalness: 0.5, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.08 });
    const dark = new THREE.MeshStandardMaterial({ color: '#16181b', roughness: 0.6 });
    const glass = new THREE.MeshPhysicalMaterial({ color: '#203040', metalness: 0.1, roughness: 0.05, clearcoat: 1 });
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; this.group.add(m); return m;
    };
    add(new THREE.BoxGeometry(1.86, 0.46, 4.4), paint, 0, -0.02, 0);
    add(new THREE.BoxGeometry(1.84, 0.12, 4.2), dark, 0, -0.27, 0);
    add(new THREE.BoxGeometry(1.5, 0.42, 2.0), glass, 0, 0.42, 0.25);
    add(new THREE.BoxGeometry(1.52, 0.06, 1.7), paint, 0, 0.64, 0.3);
    add(new THREE.BoxGeometry(1.7, 0.06, 0.3), dark, 0, 0.3, 2.05);            // spoiler
    this.brakeMat = new THREE.MeshStandardMaterial({ color: '#3a0606', emissive: '#ff1a10', emissiveIntensity: 0.15 });
    this.reverseMat = new THREE.MeshStandardMaterial({ color: '#888', emissive: '#ffffff', emissiveIntensity: 0 });
    for (const s of [-1, 1]) {
      add(new THREE.BoxGeometry(0.42, 0.12, 0.04), this.brakeMat, s * 0.62, 0.08, 2.21);
      add(new THREE.BoxGeometry(0.12, 0.08, 0.04), this.reverseMat, s * 0.3, 0.08, 2.21);
      add(new THREE.BoxGeometry(0.38, 0.1, 0.04), new THREE.MeshStandardMaterial({ color: '#ddd', emissive: '#fff8e0', emissiveIntensity: 0.6 }), s * 0.62, 0.06, -2.21);
    }

    const tire = new THREE.MeshStandardMaterial({ color: '#1b1b1d', roughness: 0.9 });
    const rim = new THREE.MeshStandardMaterial({ color: '#c9ccd0', metalness: 1, roughness: 0.3 });
    const r = HANDLING.wheelRadius;
    for (let i = 0; i < 4; i++) {
      const pivot = new THREE.Group(), spinner = new THREE.Group();
      const t = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.26, 32).rotateZ(Math.PI / 2), tire);
      t.castShadow = true; spinner.add(t);
      const left = i % 2 === 0;
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.66, r * 0.66, 0.02, 24).rotateZ(Math.PI / 2), rim);
      disc.position.x = left ? -0.135 : 0.135; spinner.add(disc);
      for (let k = 0; k < 5; k++) {            // spokes make the rotation readable
        const sp = new THREE.Mesh(new THREE.BoxGeometry(0.03, r * 1.25, 0.06), rim);
        sp.position.x = left ? -0.15 : 0.15; sp.rotation.x = k / 5 * Math.PI; spinner.add(sp);
      }
      pivot.add(spinner); this.group.add(pivot);
      this.wheels.push({ pivot, spinner });
    }
  }

  update(v: Vehicle, alpha: number): void {
    this.group.position.lerpVectors(v.prevPos, v.currPos, alpha);
    this.group.quaternion.slerpQuaternions(v.prevQuat, v.currQuat, alpha);
    v.wheels.forEach((w, i) => {
      const { pivot, spinner } = this.wheels[i];
      pivot.position.set(w.mount.x, w.mount.y - w.suspLen, w.mount.z);
      pivot.rotation.y = -w.steer;
      spinner.rotation.x = -w.spin;
    });
    this.brakeMat.emissiveIntensity = v.brake > 0.05 ? 2.5 + v.brake * 2 : 0.15;
    this.reverseMat.emissiveIntensity = v.drivetrain.gear === -1 ? 2 : 0;
  }
}
