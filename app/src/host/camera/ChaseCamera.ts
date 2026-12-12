// Chase camera (spring lag, speed-based FOV, look-ahead into corners, light shake) and a hood camera.
import * as THREE from 'three';

export type CamMode = 'chase' | 'hood';

const _fwd = new THREE.Vector3(), _right = new THREE.Vector3(), _vel = new THREE.Vector3(), _dir = new THREE.Vector3();
const _target = new THREE.Vector3(), _look = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);

export class ChaseCamera {
  mode: CamMode = 'chase';
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private fov = 60;
  private lookSide = 0;
  private initialised = false;
  private shakeT = 0;

  constructor(private cam: THREE.PerspectiveCamera) {}

  toggle(): void { this.mode = this.mode === 'chase' ? 'hood' : 'chase'; this.initialised = false; }

  /** Instant placement (after a reset or mode switch). */
  snap(): void { this.initialised = false; }

  update(dt: number, carPos: THREE.Vector3, carQuat: THREE.Quaternion, velocity: THREE.Vector3, yawRate: number, shakeAmount: number): void {
    const speed = velocity.length();
    _fwd.set(0, 0, -1).applyQuaternion(carQuat);
    _right.set(1, 0, 0).applyQuaternion(carQuat);

    if (this.mode === 'hood') {
      this.cam.position.set(0, 0.62, -0.25).applyQuaternion(carQuat).add(carPos);
      _look.copy(this.cam.position).addScaledVector(_fwd, 20);
      this.cam.up.set(0, 1, 0).applyQuaternion(carQuat).lerp(_up, 0.6);
      this.cam.lookAt(_look);
      this.setFov(dt, 72 + Math.min(1, speed / 70) * 8);
      return;
    }
    this.cam.up.copy(_up);

    // heading on the ground plane, leaning toward the direction of travel when sliding
    _dir.set(_fwd.x, 0, _fwd.z).normalize();
    if (speed > 4) {
      _vel.set(velocity.x, 0, velocity.z).normalize();
      if (_vel.dot(_dir) > 0) _dir.lerp(_vel, 0.35).normalize();
    }
    const dist = 5.8 + Math.min(1, speed / 70) * 1.2;
    _target.copy(carPos).addScaledVector(_dir, -dist);
    _target.y = carPos.y + 1.75;

    // look-ahead: aim slightly into the corner (yaw rate > 0 = turning left)
    this.lookSide += (-yawRate * Math.min(1, speed / 25) * 1.6 - this.lookSide) * Math.min(1, dt * 3);
    _look.copy(carPos).addScaledVector(_dir, 3.5);
    _look.addScaledVector(_right, this.lookSide);
    _look.y = carPos.y + 0.85;

    if (!this.initialised) { this.pos.copy(_target); this.look.copy(_look); this.initialised = true; }
    const kh = 1 - Math.exp(-dt * 9), kv = 1 - Math.exp(-dt * 6), kl = 1 - Math.exp(-dt * 14);
    this.pos.x += (_target.x - this.pos.x) * kh;
    this.pos.z += (_target.z - this.pos.z) * kh;
    this.pos.y += (_target.y - this.pos.y) * kv;
    this.look.lerp(_look, kl);

    this.cam.position.copy(this.pos);
    // subtle high-speed shake
    this.shakeT += dt;
    if (shakeAmount > 0) {
      const a = shakeAmount * 0.02;
      this.cam.position.x += Math.sin(this.shakeT * 37) * a + Math.sin(this.shakeT * 59) * a * 0.5;
      this.cam.position.y += Math.sin(this.shakeT * 43 + 1) * a;
    }
    this.cam.lookAt(this.look);
    this.setFov(dt, 58 + Math.min(1, speed / 75) * 16);
  }

  private setFov(dt: number, target: number): void {
    this.fov += (target - this.fov) * Math.min(1, dt * 3);
    if (Math.abs(this.cam.fov - this.fov) > 0.01) { this.cam.fov = this.fov; this.cam.updateProjectionMatrix(); }
  }
}
