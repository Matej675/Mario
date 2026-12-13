// Custom raycast vehicle on a Rapier rigid body.
//
// Each physics step (120 Hz):
//  1. every wheel casts a ray down from its suspension mount -> compression -> spring + damper + anti-roll = wheel load (Fz)
//  2. the drivetrain turns throttle into axle torque (rear-wheel drive)
//  3. every wheel in contact makes a tyre force from its slip: longitudinal (drive/brake) + lateral (grip curve),
//     limited by a friction circle of radius mu·Fz. Weight transfer happens on its own because Fz changes.
//  4. forces are applied to the body as impulses; Rapier integrates and handles collisions.
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { HANDLING, SURFACES, type SurfaceId } from '../../config/handling';
import { gripCurve, loadFactor } from './Tires';
import { Drivetrain } from './Drivetrain';

const H = HANDLING, S = H.suspension, T = H.tires;
const DEG = Math.PI / 180;
const G = 9.81;

export interface DriverInput { steer: number; throttle: number; brake: number; }

export interface Wheel {
  name: string;
  front: boolean;
  left: boolean;
  driven: boolean;
  mount: THREE.Vector3;          // body-local suspension top (relative to the centre of mass)
  contact: boolean;
  compression: number;
  prevCompression: number;
  suspLen: number;
  load: number;                  // N
  steer: number;                 // rad (positive = right)
  spin: number;                  // accumulated wheel rotation (rad), for visuals
  omega: number;                 // rad/s
  slipAngle: number;             // rad
  spinning: boolean;
  locked: boolean;
  slide: number;                 // 0..1+ how much the tyre is sliding (for smoke / squeal)
  surface: SurfaceId;
  fx: number;                    // last longitudinal tyre force (N)
  fy: number;                    // last lateral tyre force (N)
  toe: number;                   // rad, from damage (adds to steering; makes the car pull)
  camber: number;                // rad, from damage (visual)
  contactPoint: THREE.Vector3;
  normal: THREE.Vector3;
}

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _f = new THREE.Vector3(), _r = new THREE.Vector3();
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _up = new THREE.Vector3(), _fwd = new THREE.Vector3(), _right = new THREE.Vector3();
const _lin = new THREE.Vector3(), _ang = new THREE.Vector3(), _com = new THREE.Vector3();

export class Vehicle {
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  readonly wheels: Wheel[];
  readonly drivetrain = new Drivetrain();
  steerAngle = 0;               // rad, front wheels
  throttle = 0;
  brake = 0;
  speed = 0;                    // m/s
  forwardSpeed = 0;
  bodySlip = 0;                 // rad, angle between heading and travel direction
  upsideDownTime = 0;
  /** 0..1: how far the driver is steering past the grip limit (drives the over-the-limit drift). */
  overSteer = 0;
  private overSigned = 0;          // same, signed toward the steering side, smoothed so a flick passes through zero
  private kReq = 0;                // curvature (1/m) the driver asks for
  private overRatio = 0;           // that curvature / what the tyres can hold
  /** Engine power multiplier (damage). */
  powerScale = 1;
  /** Interpolation states (render between the last two physics steps). */
  readonly prevPos = new THREE.Vector3(); readonly currPos = new THREE.Vector3();
  readonly prevQuat = new THREE.Quaternion(); readonly currQuat = new THREE.Quaternion();
  private driveTorque = 0;
  private ray: RAPIER.Ray;

  constructor(private world: RAPIER.World, private surfaceAt: (x: number, z: number) => SurfaceId, spawn: { pos: THREE.Vector3; yaw: number }) {
    const desc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(spawn.pos.x, spawn.pos.y, spawn.pos.z)
      .setAdditionalMassProperties(H.mass, { x: 0, y: 0, z: 0 }, { x: H.inertia[0], y: H.inertia[1], z: H.inertia[2] }, { x: 0, y: 0, z: 0, w: 1 })
      .setCanSleep(false).setCcdEnabled(true).setAngularDamping(0.05).setLinearDamping(0);
    this.body = world.createRigidBody(desc);
    this.collider = world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.97, 0.25, 2.17).setTranslation(0, -0.08, -0.09).setDensity(0).setFriction(0.25).setRestitution(0.15)
        .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(1500), this.body);
    world.createCollider(RAPIER.ColliderDesc.cuboid(0.78, 0.24, 1.25).setTranslation(0, 0.41, 0.15).setDensity(0).setFriction(0.25)
      .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(1500), this.body);

    const mountY = -(H.comHeight - H.wheelRadius) + 0.222; // static suspension length ≈ 0.22 m
    const mk = (name: string, front: boolean, left: boolean): Wheel => ({
      name, front, left, driven: !front,
      mount: new THREE.Vector3((left ? -1 : 1) * (front ? H.halfTrackFront : H.halfTrackRear), mountY, front ? -H.frontAxle : H.rearAxle),
      contact: false, compression: 0, prevCompression: 0, suspLen: S.restLength, load: 0, steer: 0, spin: 0, omega: 0,
      slipAngle: 0, spinning: false, locked: false, slide: 0, surface: 'asphalt', fx: 0, fy: 0, toe: 0, camber: 0, contactPoint: new THREE.Vector3(), normal: new THREE.Vector3(0, 1, 0),
    });
    this.wheels = [mk('FL', true, true), mk('FR', true, false), mk('RL', false, true), mk('RR', false, false)];
    this.ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    this.reset(spawn);
  }

  /**
   * Front-wheel angle (deg) at full steering input for a speed (m/s). Above walking pace it is the angle that
   * holds the car's tightest steady corner: the geometric angle for its top cornering force (wheelbase / radius)
   * plus a small margin for the front tyres' extra slip. More lock than that only scrubs the front or, with
   * tilt steering, swings the rear out; less and the car can't use its grip.
   */
  static gripLock(speed: number): number {
    const st = H.steering;
    const v = Math.max(1, speed);
    const mu = Math.min(H.tires.gripFront, H.tires.gripRear) * (1 + H.aero.downforce * v * v / (H.mass * G));   // downforce adds grip
    const geo = Math.atan((H.frontAxle + H.rearAxle) * mu * G * st.gripUse / (v * v)) / DEG;
    return Math.min(st.maxAngleLowSpeed, Math.max(st.maxAngleHighSpeed, geo + st.slipMargin));
  }

  /** Lock (deg) at full input: the grip-limit lock, blended by "Steering at speed" toward the drift radius lock. */
  static steerLock(speed: number): number {
    const D = H.drift, st = H.steering;
    const arc = Math.atan((H.frontAxle + H.rearAxle) / (D.radiusAt0 + D.radiusPerMs * Math.max(0, speed))) / DEG + st.slipMargin;
    const g = Vehicle.gripLock(speed);
    return Math.min(st.maxAngleLowSpeed, g + Math.max(0, arc - g) * Math.max(0, Math.min(1, H.driver.steerAtSpeed)));
  }

  /** Lateral acceleration (m/s²) the tyres hold steadily at a speed (downforce included). */
  static gripAccel(speed: number): number {
    const mu = Math.min(H.tires.gripFront, H.tires.gripRear) * (1 + H.aero.downforce * speed * speed / (H.mass * G));
    return 0.9 * mu * G;
  }

  reset(spawn: { pos: THREE.Vector3; yaw: number }): void {
    _q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), spawn.yaw);
    this.body.setTranslation({ x: spawn.pos.x, y: spawn.pos.y, z: spawn.pos.z }, true);
    this.body.setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.drivetrain.reset();
    this.steerAngle = 0; this.upsideDownTime = 0; this.overSteer = this.overSigned = 0;
    for (const w of this.wheels) { w.compression = w.prevCompression = 0; w.omega = 0; w.slide = 0; }
    this.capture(); this.prevPos.copy(this.currPos); this.prevQuat.copy(this.currQuat);
  }

  /** Call after every world.step() so rendering can interpolate. */
  capture(): void {
    this.prevPos.copy(this.currPos); this.prevQuat.copy(this.currQuat);
    const t = this.body.translation(), r = this.body.rotation();
    this.currPos.set(t.x, t.y, t.z); this.currQuat.set(r.x, r.y, r.z, r.w);
  }

  step(input: DriverInput, dt: number): void {
    const body = this.body;
    const t = body.translation(), r = body.rotation();
    _com.set(t.x, t.y, t.z);
    _q.set(r.x, r.y, r.z, r.w);
    _up.set(0, 1, 0).applyQuaternion(_q);
    _fwd.set(0, 0, -1).applyQuaternion(_q);
    _right.set(1, 0, 0).applyQuaternion(_q);
    const lv = body.linvel(), av = body.angvel();
    _lin.set(lv.x, lv.y, lv.z); _ang.set(av.x, av.y, av.z);

    this.speed = _lin.length();
    this.forwardSpeed = _lin.dot(_fwd);
    const lateral = _lin.dot(_right);
    this.bodySlip = this.speed > 2 ? Math.atan2(lateral, Math.abs(this.forwardSpeed)) : 0;

    // ---------------------------------------------------------------- pedals and drivetrain
    const ped = this.drivetrain.pedals(input.throttle, input.brake, this.forwardSpeed, dt);
    this.throttle = ped.throttle; this.brake = ped.brake;
    const rear = this.wheels.filter(w => w.driven);
    const wheelOmega = rear.reduce((s, w) => s + w.omega, 0) / rear.length;
    const groundOmega = this.forwardSpeed / H.wheelRadius;
    this.driveTorque = this.drivetrain.update(this.throttle, this.brake, rear.some(w => w.contact) ? groundOmega : wheelOmega,
      rear.some(w => w.spinning), dt) * this.powerScale * Math.max(0.3, Math.min(1, H.driver.power));

    // ---------------------------------------------------------------- steering (speed sensitive, assisted)
    const st = H.steering;
    const maxLock = Vehicle.steerLock(this.speed);
    // input curve: small tilt turns gently, more tilt turns much harder
    const shaped = Math.sign(input.steer) * Math.pow(Math.min(1, Math.abs(input.steer)), st.inputCurve);
    let target = shaped * maxLock;
    // the turn asked for vs the turn the tyres can hold; past it the arcade drift takes over (see the end of step)
    const O = H.drift;
    const vf = Math.max(1, this.forwardSpeed);
    this.kReq = Math.tan(Math.max(0, Math.abs(target) - st.slipMargin) * DEG) / (H.frontAxle + H.rearAxle);
    this.overRatio = this.kReq * vf * vf / Vehicle.gripAccel(vf);
    const speedIn = Math.min(1, Math.max(0, (this.forwardSpeed - O.minSpeed) / 6));
    const overGoal = Math.min(1, Math.max(0, (this.overRatio - 1) / (O.fullAt - 1))) * speedIn;
    this.overSigned += (overGoal * Math.sign(input.steer) - this.overSigned) * Math.min(1, O.rate * dt);
    this.overSteer = Math.abs(this.overSigned);
    if (this.forwardSpeed > 3 && Math.abs(this.bodySlip) > 2 * DEG) {
      // (eased off in an arcade slide: there the player's request sets the turn)
      target += H.assists.countersteer * (1 - this.overSteer) * (this.bodySlip / DEG) * 0.9;
      target = Math.max(-st.maxAngleLowSpeed, Math.min(st.maxAngleLowSpeed, target));
    }
    const cur = this.steerAngle / DEG;
    // the wheels take the same time to reach full lock at any speed, so small locks at speed are not twitchy
    const scale = Math.max(st.minRateScale, maxLock / st.maxAngleLowSpeed);
    const rate = (Math.abs(target) < Math.abs(cur) ? st.returnRate : st.rate) * scale * dt;
    this.steerAngle = (cur + Math.max(-rate, Math.min(rate, target - cur))) * DEG;

    // ---------------------------------------------------------------- suspension rays
    const maxDist = S.restLength + H.wheelRadius;
    for (const w of this.wheels) {
      _p.copy(w.mount).applyQuaternion(_q).add(_com);
      this.ray.origin = { x: _p.x, y: _p.y, z: _p.z };
      this.ray.dir = { x: -_up.x, y: -_up.y, z: -_up.z };
      const hit = this.world.castRayAndGetNormal(this.ray, maxDist, true, undefined, undefined, undefined, body);
      w.prevCompression = w.compression;
      if (hit) {
        const dist = hit.timeOfImpact;
        w.contact = true;
        w.suspLen = Math.max(0, dist - H.wheelRadius);
        w.compression = S.restLength - w.suspLen;
        w.contactPoint.copy(_p).addScaledVector(_up, -dist);
        w.normal.set(hit.normal.x, hit.normal.y, hit.normal.z);
        w.surface = this.surfaceAt(w.contactPoint.x, w.contactPoint.z);
      } else {
        w.contact = false; w.suspLen = S.restLength; w.compression = 0; w.load = 0;
      }
    }
    // spring + damper + bump stop
    for (const w of this.wheels) {
      if (!w.contact) continue;
      const k = w.front ? S.springFront : S.springRear;
      const vel = (w.compression - w.prevCompression) / dt;
      let f = k * w.compression + (vel > 0 ? S.damperBump : S.damperRebound) * vel;
      if (w.compression > S.travel) f += k * 12 * (w.compression - S.travel);
      w.load = f;
    }
    // anti-roll bars
    for (const [a, b, k] of [[0, 1, S.antiRollFront], [2, 3, S.antiRollRear]] as const) {
      const wa = this.wheels[a], wb = this.wheels[b];
      const d = (wa.contact ? wa.compression : 0) - (wb.contact ? wb.compression : 0);
      if (wa.contact) wa.load += k * d;
      if (wb.contact) wb.load -= k * d;
    }

    // ---------------------------------------------------------------- tyres
    // assists blend from their low-speed to their high-speed strength (loose for drifting, calm on fast straights)
    const hs = Math.min(1, Math.max(0, (this.speed - H.assists.blendFrom) / (H.assists.blendTo - H.assists.blendFrom)));
    const tc = H.assists.tractionControl + (H.assists.tractionControlHighSpeed - H.assists.tractionControl) * hs;
    const nominal = H.mass * G / 4;
    const massShare = H.mass / 4;
    for (const w of this.wheels) {
      w.steer = (w.front ? this.steerAngle : 0) + w.toe;
      if (!w.contact) {
        w.spinning = w.locked = false; w.slide = 0;
        const freeOmega = w.driven && this.throttle > 0.1 ? w.omega + this.throttle * 40 * dt : w.omega * (1 - 2 * dt);
        w.omega = this.brake > 0.2 ? 0 : freeOmega;
        w.spin += w.omega * dt;
        continue;
      }
      const fz = Math.max(0, w.load);
      const surf = SURFACES[w.surface];
      const mu = surf.grip * (w.front ? T.gripFront : T.gripRear * (1 - O.rearGripLoss * this.overSteer)) * loadFactor(fz, nominal, T.loadSensitivity);
      const fmax = mu * fz;

      // wheel heading (steered), flattened onto the ground
      _f.copy(_fwd).multiplyScalar(Math.cos(w.steer)).addScaledVector(_right, Math.sin(w.steer));
      _f.addScaledVector(w.normal, -_f.dot(w.normal)).normalize();
      _r.crossVectors(_f, w.normal).normalize();

      // velocity of the tyre contact point
      _w.copy(w.contactPoint).sub(_com);
      _v.crossVectors(_ang, _w).add(_lin);
      const vx = _v.dot(_f), vy = _v.dot(_r);

      // --- lateral demand (grip curve on slip angle; a low-speed version kills sideways creep)
      const alpha = Math.atan2(vy, Math.abs(vx));
      w.slipAngle = alpha;
      const peak = (w.front ? T.peakSlipFront : T.peakSlipRear) * DEG;
      const fyHigh = -Math.sign(vy) * fmax * gripCurve(Math.abs(alpha), peak, w.front ? T.slideGripFront : T.slideGripRear, w.front ? T.falloffFront : T.falloffRear);
      const fyLow = Math.max(-fmax, Math.min(fmax, -vy * massShare / dt * 0.5));
      const pv = Math.hypot(vx, vy);
      const blend = Math.min(1, Math.max(0, (pv - 0.5) / 3.5));
      let fy = fyLow + (fyHigh - fyLow) * blend;
      // grip left over once the corner is served: traction control and ABS stay inside it
      const spare = Math.sqrt(Math.max(0, fmax * fmax - fy * fy));

      // --- longitudinal
      const A = H.assists;
      let drive = w.driven ? this.driveTorque * 0.5 / H.wheelRadius : 0;
      let brakeF = this.brake * H.brakes.maxForce * (w.front ? H.brakes.frontBias : 1 - H.brakes.frontBias) * 0.5;
      if (drive > 0 && tc > 0) drive = Math.min(drive, fmax * 0.97 + (Math.max(0.3 * fmax, spare * 0.95) - fmax * 0.97) * tc);
      if (A.abs > 0) brakeF = Math.min(brakeF, fmax * 0.97 + (Math.max(0.2 * fmax, spare * 0.97) - fmax * 0.97) * A.abs);
      const resist = brakeF + T.rollingResistance * surf.rolling * fz + surf.drag * 0.1 * fz * Math.min(1, Math.abs(vx) / 15);
      let fx: number;
      if (Math.abs(vx) > 0.3) fx = drive - Math.sign(vx) * resist;
      else fx = drive + Math.max(-resist, Math.min(resist, -vx * massShare / dt));

      // --- friction circle: a spinning or locked wheel loses most of its sideways grip
      w.spinning = w.locked = false;
      let latCap: number;
      if (Math.abs(fx) > fmax) {
        if (drive !== 0 && Math.sign(fx) === Math.sign(drive)) w.spinning = true; else w.locked = this.brake > 0.05;
        fx = Math.sign(fx) * fmax * T.longSlideGrip;
        latCap = fmax * T.lateralWhileSpinning;
      } else latCap = Math.sqrt(Math.max(0, fmax * fmax - fx * fx));
      fy = Math.max(-latCap, Math.min(latCap, fy));

      // --- sliding amount (effects + audio)
      const latSlide = Math.max(0, Math.abs(alpha) / peak - 1) * Math.min(1, pv / 6);
      w.slide = Math.min(2, latSlide + (w.spinning || w.locked ? Math.min(1, pv / 8 + (w.spinning ? 0.6 : 0)) : 0));

      // --- wheel spin (visual + rpm feedback)
      const roll = vx / H.wheelRadius;
      if (w.locked) w.omega = 0;
      else if (w.spinning) w.omega += (roll + Math.sign(drive) * (8 + this.throttle * 30) - w.omega) * Math.min(1, dt * 12);
      else w.omega = roll;
      w.spin += w.omega * dt;

      w.fx = fx; w.fy = fy;
      // --- apply: suspension at the contact patch, tyre force raised toward the CoM (controls body roll)
      _p.copy(_up).multiplyScalar(fz * dt);
      body.applyImpulseAtPoint({ x: _p.x, y: _p.y, z: _p.z }, { x: w.contactPoint.x, y: w.contactPoint.y, z: w.contactPoint.z }, true);
      _p.copy(_f).multiplyScalar(fx * dt).addScaledVector(_r, fy * dt);
      _w.copy(w.contactPoint).addScaledVector(_up, S.forcePointHeight * H.comHeight);
      body.applyImpulseAtPoint({ x: _p.x, y: _p.y, z: _p.z }, { x: _w.x, y: _w.y, z: _w.z }, true);
    }

    // ---------------------------------------------------------------- aero
    const A = H.aero;
    _p.copy(_lin).multiplyScalar(-A.drag * this.speed * dt);
    body.applyImpulse({ x: _p.x, y: _p.y, z: _p.z }, true);
    const df = A.downforce * this.forwardSpeed * this.forwardSpeed * dt;
    for (const [share, z] of [[A.downforceFrontShare, -H.frontAxle], [1 - A.downforceFrontShare, H.rearAxle]] as const) {
      _w.set(0, 0, z).applyQuaternion(_q).add(_com);
      _p.copy(_up).multiplyScalar(-df * share);
      body.applyImpulseAtPoint({ x: _p.x, y: _p.y, z: _p.z }, { x: _w.x, y: _w.y, z: _w.z }, true);
    }

    const grounded = this.wheels.filter(w => w.contact).length >= 3;

    // ---------------------------------------------------------------- stability assist (gently resists spins)
    const stab = (H.assists.stability + (H.assists.stabilityHighSpeed - H.assists.stability) * hs) * (1 - this.overSteer);
    if (grounded && this.forwardSpeed > 5 && stab > 0) {
      const yaw = _ang.dot(_up);
      const expected = -this.forwardSpeed * Math.tan(this.steerAngle) / (H.frontAxle + H.rearAxle);
      const excess = yaw - expected;
      if (Math.abs(yaw) > Math.abs(expected) || Math.sign(yaw) !== Math.sign(expected)) {
        const torque = -stab * 4 * H.inertia[1] * excess;
        _p.copy(_up).multiplyScalar(torque * dt);
        body.applyTorqueImpulse({ x: _p.x, y: _p.y, z: _p.z }, true);
      }
    }

    // ---------------------------------------------------------------- arcade drift: steer where you point
    // When the turn asked for is tighter than the tyres can hold, the nose and the path still follow it: the nose
    // swings to the requested yaw rate, the path trails it by the slide angle, and every bit of turning the tyres
    // did not provide costs speed (scrub). Applied after all forces, on the velocities, so it wins over the tyres
    // by its authority (0..1); a flick to the other side passes through zero authority (physics only).
    if (grounded && this.overSteer > 0.01 && this.forwardSpeed > O.minSpeed && Math.sign(input.steer) === Math.sign(this.overSigned)) {
      const lv2 = body.linvel(), av2 = body.angvel();          // include this step's tyre impulses
      _p.set(lv2.x, lv2.y, lv2.z); _ang.set(av2.x, av2.y, av2.z);
      const vUp = _p.dot(_up);
      _v.copy(_p).addScaledVector(_up, -vUp);                   // velocity in the ground plane
      const sp = _v.length();
      if (sp > 1) {
        const a = this.overSteer, side = Math.sign(this.overSigned);   // side +1 = turning right
        // nose: yaw rate toward the requested curvature (positive yaw about up = left)
        const yaw = _ang.dot(_up), yawD = -side * sp * this.kReq;
        _ang.addScaledVector(_up, (yawD - yaw) * Math.min(1, O.yawResponse * dt) * a);
        // path: aim the velocity at the nose turned out by the slide angle
        const beta = side * O.maxAngle * DEG * Math.min(1, Math.max(0, (this.overRatio - 1) / (O.angleFullAt - 1)));
        _f.copy(_fwd).addScaledVector(_up, -_fwd.dot(_up)).normalize().applyAxisAngle(_up, beta);
        _w.copy(_v).divideScalar(sp);
        const err = Math.atan2(_r.crossVectors(_w, _f).dot(_up), _w.dot(_f));
        // what the tyres turned the path this step
        _w.copy(_lin).addScaledVector(_up, -_lin.dot(_up));
        const tyreRot = _w.lengthSq() > 1 ? Math.atan2(_r.crossVectors(_w, _v).dot(_up), _w.dot(_v)) : 0;
        const wantRot = (yawD + O.pathResponse * err) * dt;
        let extra = (wantRot - tyreRot) * a;
        extra = Math.max(-0.05, Math.min(0.05, extra));
        _v.applyAxisAngle(_up, extra);
        // scrub: turning the tyres didn't provide costs speed
        _v.multiplyScalar(Math.max(0, 1 - O.scrub * Math.abs(extra)));
        _p.copy(_v).addScaledVector(_up, vUp);
        body.setLinvel({ x: _p.x, y: _p.y, z: _p.z }, true);
        body.setAngvel({ x: _ang.x, y: _ang.y, z: _ang.z }, true);
      }
    }

    // flipped?
    if (_up.y < 0.25 && this.speed < 3) this.upsideDownTime += dt; else this.upsideDownTime = 0;
  }
}
