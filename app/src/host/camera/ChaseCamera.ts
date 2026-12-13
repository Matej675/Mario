// Race cameras: chase, far chase, cockpit and hood.
//
// The chase cameras keep a fixed offset from the car that is smoothed in the car's own frame, so they stay
// close at any speed (a camera that simply lags behind the car's position drifts metres back as the car
// speeds up, which makes it feel slow). Speed reads through a wider field of view, a slight pull-in, a
// kick back under acceleration and a fine shake.
import * as THREE from 'three';

export type CamMode = 'chase' | 'far' | 'cockpit' | 'hood';
export const CAM_ORDER: CamMode[] = ['chase', 'far', 'cockpit', 'hood'];
export const CAM_NAMES: Record<CamMode, string> = { chase: 'Chase camera', far: 'Far chase camera', cockpit: 'Cockpit camera', hood: 'Hood camera' };

interface Rig { dist: number; height: number; lookAhead: number; lookHeight: number; fov: number; fovKick: number; pullIn: number; }
const RIGS: Record<'chase' | 'far', Rig> = {
  chase: { dist: 5.3, height: 1.5, lookAhead: 3.2, lookHeight: 0.8, fov: 60, fovKick: 20, pullIn: 0.1 },
  far:   { dist: 9.0, height: 2.7, lookAhead: 5.0, lookHeight: 0.7, fov: 55, fovKick: 15, pullIn: 0.08 },
};
const NEAR = { chase: 0.3, far: 0.3, cockpit: 0.04, hood: 0.1 } as const;
/** Speed (m/s) at which the speed effects are at full strength. */
const FULL_SPEED = 62;

const _fwd = new THREE.Vector3(), _right = new THREE.Vector3(), _vel = new THREE.Vector3(), _want = new THREE.Vector3();
const _look = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _q = new THREE.Quaternion(), _e = new THREE.Euler();

export class ChaseCamera {
  mode: CamMode = 'chase';
  /** Called when the camera changes between outside and inside views (the car shows its interior). */
  onInside: (inside: boolean) => void = () => {};
  private heading = new THREE.Vector3(0, 0, -1);
  private offset = new THREE.Vector3();
  private carY = 0;
  private fov = 60;
  private lookSide = 0;
  private accel = 0;
  private prevSpeed = 0;
  private initialised = false;
  private shakeT = 0;

  /** `mount` places the camera at the driver's eye or on the bonnet (the car model knows where those are). */
  constructor(private cam: THREE.PerspectiveCamera, private mount: (cam: THREE.PerspectiveCamera, at: 'cockpit' | 'hood') => void) {}

  /** Next camera in the cycle; returns its name. */
  next(): string { this.set(CAM_ORDER[(CAM_ORDER.indexOf(this.mode) + 1) % CAM_ORDER.length]); return CAM_NAMES[this.mode]; }

  set(mode: CamMode): void {
    this.mode = mode; this.initialised = false;
    this.cam.near = NEAR[mode]; this.cam.updateProjectionMatrix();
    this.onInside(mode === 'cockpit');
  }

  /** Instant placement (after a reset or mode switch). */
  snap(): void { this.initialised = false; }

  update(dt: number, carPos: THREE.Vector3, carQuat: THREE.Quaternion, velocity: THREE.Vector3, yawRate: number, shakeAmount: number): void {
    const speed = velocity.length();
    const sp = Math.min(1, speed / FULL_SPEED);
    _fwd.set(0, 0, -1).applyQuaternion(carQuat);
    _right.set(1, 0, 0).applyQuaternion(carQuat);
    // smoothed longitudinal acceleration (for the kick back when accelerating)
    if (dt > 0) {
      const a = (speed - this.prevSpeed) / dt;
      this.accel += (THREE.MathUtils.clamp(a, -15, 15) - this.accel) * Math.min(1, dt * 4);
    }
    this.prevSpeed = speed;
    this.shakeT += dt;
    const shake = Math.max(0, shakeAmount);

    if (this.mode === 'cockpit' || this.mode === 'hood') {
      this.mount(this.cam, this.mode);
      this.applyShake(shake * 0.0035, shake * 0.004);
      this.setFov(dt, (this.mode === 'cockpit' ? 64 : 70) + Math.pow(sp, 0.8) * 14);
      this.initialised = false;
      return;
    }

    const rig = RIGS[this.mode];
    this.cam.up.copy(_up);
    // heading on the ground plane, leaning toward the direction of travel when sliding
    _want.set(_fwd.x, 0, _fwd.z).normalize();
    if (speed > 4) {
      _vel.set(velocity.x, 0, velocity.z).normalize();
      if (_vel.dot(_want) > 0) _want.lerp(_vel, 0.35).normalize();
    }
    if (!this.initialised) this.heading.copy(_want);
    this.heading.lerp(_want, 1 - Math.exp(-dt * 7)).normalize();

    const dist = rig.dist * (1 - rig.pullIn * sp) + THREE.MathUtils.clamp(this.accel * 0.035, -0.35, 0.5);
    _want.copy(this.heading).multiplyScalar(-dist);
    _want.y = rig.height;
    if (!this.initialised) { this.offset.copy(_want); this.carY = carPos.y; }
    this.offset.lerp(_want, 1 - Math.exp(-dt * 10));
    this.carY += (carPos.y - this.carY) * (1 - Math.exp(-dt * 7));   // soften bumps and jumps

    // look-ahead: aim slightly into the corner (yaw rate > 0 = turning left)
    this.lookSide += (-yawRate * Math.min(1, speed / 25) * 1.4 - this.lookSide) * Math.min(1, dt * 3);
    _look.copy(carPos).addScaledVector(this.heading, rig.lookAhead);
    _look.addScaledVector(_right, this.lookSide);
    _look.y = this.carY + rig.lookHeight;

    this.cam.position.set(carPos.x + this.offset.x, this.carY + this.offset.y, carPos.z + this.offset.z);
    this.cam.lookAt(_look);
    this.applyShake(shake * 0.0045, shake * 0.006);
    this.setFov(dt, rig.fov + Math.pow(sp, 0.8) * rig.fovKick);
    this.initialised = true;
  }

  /** Fine high-frequency shake as a small rotation (pitch, yaw) in radians: reads as speed, not as wobble. */
  private applyShake(pitch: number, yaw: number): void {
    if (pitch <= 0 && yaw <= 0) return;
    const t = this.shakeT;
    _e.set(
      (Math.sin(t * 41) + Math.sin(t * 67 + 1.3) * 0.6) * pitch,
      (Math.sin(t * 37 + 0.4) + Math.sin(t * 59 + 2.1) * 0.5) * yaw,
      0, 'YXZ');
    this.cam.quaternion.multiply(_q.setFromEuler(_e));
  }

  private setFov(dt: number, target: number): void {
    this.fov += (target - this.fov) * Math.min(1, dt * 3);
    if (Math.abs(this.cam.fov - this.fov) > 0.01) { this.cam.fov = this.fov; this.cam.updateProjectionMatrix(); }
  }
}
