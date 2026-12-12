// Turns device orientation into a steering-wheel angle.
//
// We project the world "up" direction onto the phone's screen plane. Its angle on the screen is how far
// the phone is rotated like a wheel, whichever way it is held (portrait, landscape, tilted back) and on
// both Android and iOS. Euler-angle wrap-around near ±90° doesn't matter, because the up vector is a
// physical quantity.

const D = Math.PI / 180;
const wrap = (a: number) => ((a + 180) % 360 + 360) % 360 - 180;

/** One-Euro filter: strong smoothing when still, little lag when turning fast. */
export class OneEuro {
  private x = 0; private dx = 0; private t = 0; private init = false;
  constructor(public minCutoff: number, public beta: number, public dCutoff = 1.0) {}
  private static a(cutoff: number, dt: number) { const r = 2 * Math.PI * cutoff * dt; return r / (r + 1); }
  filter(value: number, tSec: number): number {
    if (!this.init) { this.init = true; this.x = value; this.t = tSec; return value; }
    const dt = Math.max(1e-3, Math.min(0.1, tSec - this.t)); this.t = tSec;
    const dv = (value - this.x) / dt;
    this.dx += OneEuro.a(this.dCutoff, dt) * (dv - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += OneEuro.a(cutoff, dt) * (value - this.x);
    return this.x;
  }
  reset(): void { this.init = false; }
}

/** Screen rotation (deg) of the current landscape hold: 90 or -90, or null in portrait / unknown. */
function landscapeAngle(): number | null {
  const a = screen.orientation?.angle ?? (window as { orientation?: number }).orientation;
  if (a == null) return null;
  const w = wrap(a);
  return Math.abs(Math.abs(w) - 90) < 1 ? w : null;
}

export class Tilt {
  /** Raw wheel angle of the phone (deg), null until the first sensor event. */
  raw: number | null = null;
  /** The landscape hold that counts as straight (raw angle, deg). */
  private base: number | null = null;
  /** Player's recalibration, relative to the landscape hold. */
  private offset = 0;
  /** Filtered angle relative to straight (deg, positive = turned clockwise = steer right). */
  angle = 0;
  flat = false;
  events = 0;
  private filter: OneEuro;

  constructor(minCutoff: number, beta: number) { this.filter = new OneEuro(minCutoff, beta); }

  setSmoothing(minCutoff: number, beta: number): void { this.filter.minCutoff = minCutoff; this.filter.beta = beta; }

  listen(): void {
    addEventListener('deviceorientation', e => this.onOrientation(e));
    // the player flipped the phone to the other landscape side: follow it, keep their recalibration
    const follow = () => { const a = landscapeAngle(); if (a !== null && a !== this.base) { this.base = a; this.filter.reset(); } };
    screen.orientation?.addEventListener?.('change', follow);
    addEventListener('orientationchange', follow);
  }

  get neutral(): number | null { return this.base === null ? null : this.base + this.offset; }

  onOrientation(e: DeviceOrientationEvent): void {
    if (e.beta == null || e.gamma == null) return;
    this.events++;
    const b = e.beta * D, g = e.gamma * D;
    const ux = -Math.cos(b) * Math.sin(g), uy = Math.sin(b);
    this.flat = Math.hypot(ux, uy) < 0.3;      // lying flat: the wheel angle is meaningless
    if (this.flat) return;
    this.raw = Math.atan2(ux, uy) / D;
    // "Straight" is always the level landscape position (the screen's landscape rotation). It is never
    // re-guessed while steering, so any angle, even past 90°, is just a big steering input.
    if (this.base === null) this.base = landscapeAngle() ?? (this.raw >= 0 ? 90 : -90);
    // clockwise rotation (as the player sees it) makes the raw angle go down, so negate for "right = positive"
    const rel = -wrap(this.raw - (this.base + this.offset));
    this.angle = this.filter.filter(rel, performance.now() / 1000);
  }

  /** Make the current hold count as straight. */
  recalibrate(): void { if (this.raw !== null && this.base !== null) { this.offset = wrap(this.raw - this.base); this.filter.reset(); this.angle = 0; } }
  /** Back to the level landscape position. */
  resetCenter(): void { this.offset = 0; this.filter.reset(); }

  /** Steering in -1..1 from the filtered angle. */
  steer(maxDeg: number, deadzone: number, curve: number): number {
    const a = Math.abs(this.angle);
    if (a <= deadzone) return 0;
    const x = Math.min(1, (a - deadzone) / Math.max(1, maxDeg - deadzone));
    return Math.sign(this.angle) * Math.pow(x, curve);
  }
}
