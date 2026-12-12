// Engine (torque curve, rpm) + automatic gearbox with shift times and reverse.
import { HANDLING } from '../../config/handling';

const E = HANDLING.engine, G = HANDLING.gearbox;
const TAU = Math.PI * 2;

function torqueAt(rpm: number): number {
  const c = E.torqueCurve;
  if (rpm <= c[0][0]) return c[0][1];
  for (let i = 1; i < c.length; i++) {
    if (rpm <= c[i][0]) {
      const [r0, t0] = c[i - 1], [r1, t1] = c[i];
      return t0 + (t1 - t0) * (rpm - r0) / (r1 - r0);
    }
  }
  return c[c.length - 1][1];
}

export class Drivetrain {
  rpm = E.idleRpm;
  /** 1..n forward, -1 reverse. */
  gear = 1;
  shiftTimer = 0;
  limiter = false;
  private reverseHold = 0;
  private forwardHold = 0;

  get gearLabel(): string { return this.gear === -1 ? 'R' : String(this.gear); }

  private ratio(g = this.gear): number { return g === -1 ? -G.reverse : G.ratios[g - 1]; }

  reset(): void { this.rpm = E.idleRpm; this.gear = 1; this.shiftTimer = 0; this.reverseHold = this.forwardHold = 0; }

  /**
   * Maps the driver's pedals to what the car does, handling reverse like most racing games:
   * hold the brake while stopped to engage reverse, then the brake pedal drives backwards.
   * Returns the effective throttle and brake.
   */
  pedals(throttleIn: number, brakeIn: number, forwardSpeed: number, dt: number): { throttle: number; brake: number } {
    if (this.gear !== -1) {
      if (forwardSpeed < 0.8 && brakeIn > 0.3 && throttleIn < 0.05) this.reverseHold += dt; else this.reverseHold = 0;
      if (this.reverseHold > 0.35) { this.gear = -1; this.reverseHold = 0; }
      return { throttle: throttleIn, brake: brakeIn };
    }
    if (forwardSpeed > -0.8 && throttleIn > 0.3) this.forwardHold += dt; else this.forwardHold = 0;
    if (this.forwardHold > 0.15) { this.gear = 1; this.forwardHold = 0; return { throttle: throttleIn, brake: brakeIn }; }
    // in reverse: brake pedal = go backwards, gas pedal = brake
    return { throttle: brakeIn, brake: throttleIn };
  }

  /**
   * Advances engine and gearbox. `wheelOmega` is the average driven-wheel angular speed (rad/s),
   * `spinning` says the driven tyres are slipping (lets the revs flare).
   * Returns total drive torque at the driven axle (Nm, signed along the car's forward axis).
   */
  update(throttle: number, brake: number, wheelOmega: number, spinning: boolean, dt: number): number {
    const ratio = this.ratio(), total = ratio * G.finalDrive;
    const wheelRpm = Math.abs(wheelOmega * total) * 60 / TAU;

    // --- automatic gearbox
    if (this.shiftTimer > 0) this.shiftTimer -= dt;
    else if (this.gear >= 1) {
      const downAt = brake > 0.2 ? G.shiftDownRpmBraking : G.shiftDownRpm;
      if (wheelRpm > G.shiftUpRpm && this.gear < G.ratios.length && throttle > 0.05 && !spinning) {
        this.gear++; this.shiftTimer = G.shiftTime;
      } else if (wheelRpm < downAt && this.gear > 1) {
        // only change down if the lower gear won't over-rev
        const next = wheelRpm * this.ratio(this.gear - 1) / ratio;
        if (next < G.shiftUpRpm - 400) { this.gear--; this.shiftTimer = G.shiftTime * 0.7; }
      }
    }

    // --- engine speed: follows the wheels, but can flare during launch (clutch slip) or wheelspin
    let target = Math.max(E.idleRpm, wheelRpm);
    if (this.gear === 1 || this.gear === -1) target = Math.max(target, E.idleRpm + throttle * (G.launchRpm - E.idleRpm) * Math.max(0, 1 - wheelRpm / G.launchRpm));
    if (spinning) target = Math.max(target, wheelRpm + throttle * 1800);
    if (this.shiftTimer > 0) target = Math.max(E.idleRpm, target);
    const rate = target > this.rpm ? E.revUpRate : E.revDownRate;
    this.rpm += Math.max(-rate * dt, Math.min(rate * dt, target - this.rpm));
    this.rpm = Math.min(this.rpm, E.limiterRpm + 50);

    // --- torque
    this.limiter = this.rpm >= E.limiterRpm;
    let t = this.limiter ? 0 : torqueAt(this.rpm) * throttle;
    if (this.shiftTimer > 0) t = 0;
    let wheelT = t * total * G.efficiency;
    // engine braking always opposes the wheels' rotation (and vanishes when they stop)
    const turning = wheelOmega * Math.sign(total);          // > 0 when rolling the way this gear drives
    if (turning > 0.5) wheelT -= E.engineBraking * (1 - throttle) * Math.min(1, this.rpm / E.redlineRpm) * total * G.efficiency;
    // reverse is slow
    if (this.gear === -1 && Math.abs(wheelOmega) * HANDLING.wheelRadius * 3.6 > G.reverseMaxKmh) wheelT = 0;
    return wheelT;
  }
}
