// Keyboard driving for testing on a computer (arrows / WASD). Steering ramps so it feels analog.
export class Keyboard {
  steer = 0; throttle = 0; brake = 0;
  private keys = new Set<string>();
  usedAt = 0;
  onKey: (code: string) => void = () => {};

  constructor() {
    addEventListener('keydown', e => {
      if (e.repeat) return;
      this.keys.add(e.code); this.usedAt = performance.now();
      this.onKey(e.code);
    });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
  }

  update(dt: number): void {
    const k = this.keys;
    const target = (k.has('ArrowRight') || k.has('KeyD') ? 1 : 0) - (k.has('ArrowLeft') || k.has('KeyA') ? 1 : 0);
    const rate = target === 0 ? 5 : 2.6;
    this.steer += Math.max(-rate * dt, Math.min(rate * dt, target - this.steer));
    this.throttle = k.has('ArrowUp') || k.has('KeyW') ? 1 : 0;
    this.brake = k.has('ArrowDown') || k.has('KeyS') ? 1 : 0;
  }

  get active(): boolean { return performance.now() - this.usedAt < 5000 || this.keys.size > 0; }
}
