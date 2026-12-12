// Mechanical damage from impacts. Hits are sorted into zones (front, rear, left, right) and, when close
// to a wheel, bend that corner's suspension: toe (the car pulls) and camber (the wheel leans visibly).
// A smashed front costs engine power. Everything is undone by repair() (Reset car).
import * as THREE from 'three';
import { DAMAGE } from '../../config/damage';
import type { Vehicle } from './Vehicle';

export type DamageMode = 'off' | 'visual' | 'full';

export class Damage {
  mode: DamageMode = DAMAGE.defaultMode;
  front = 0; rear = 0; left = 0; right = 0;      // 0..1
  /** Total 0..1 for the HUD. */
  get total(): number { return Math.min(1, (this.front + this.rear + this.left + this.right) / 2.2); }

  constructor(private vehicle: Vehicle) {}

  /**
   * @param localPoint impact point in car space (metres from the centre of mass)
   * @param dv         speed change of the car caused by this hit (m/s)
   * @returns dent depth (m) for the visual deformer, 0 = no visible damage
   */
  hit(localPoint: THREE.Vector3, dv: number): number {
    if (this.mode === 'off' || dv < DAMAGE.minImpactSpeed) return 0;
    const amount = Math.min(1, (dv - DAMAGE.minImpactSpeed) / DAMAGE.wreckImpactSpeed);
    const v = this.vehicle;
    // zone: which face of the car took it
    const ax = Math.abs(localPoint.x) / 0.95, az = Math.abs(localPoint.z) / 2.2;
    if (az >= ax) { if (localPoint.z < 0) this.front = Math.min(1, this.front + amount); else this.rear = Math.min(1, this.rear + amount); }
    else if (localPoint.x < 0) this.left = Math.min(1, this.left + amount); else this.right = Math.min(1, this.right + amount);
    if (this.mode === 'full') {
      for (const w of v.wheels) {
        const d = Math.hypot(w.mount.x - localPoint.x, w.mount.z - localPoint.z);
        if (d > DAMAGE.wheelHitRadius) continue;
        const k = amount * (1 - d / DAMAGE.wheelHitRadius);
        const sign = Math.random() < 0.5 ? -1 : 1;
        w.toe = THREE.MathUtils.clamp(w.toe + sign * k * DAMAGE.maxToeDeg * Math.PI / 180, -DAMAGE.maxToeDeg * Math.PI / 180, DAMAGE.maxToeDeg * Math.PI / 180);
        w.camber = THREE.MathUtils.clamp(w.camber + (w.left ? -1 : 1) * k * DAMAGE.maxCamberDeg * Math.PI / 180, -0.2, 0.2);
      }
      v.powerScale = 1 - DAMAGE.maxPowerLoss * this.front;
    }
    return Math.min(DAMAGE.maxDentDepth, amount * DAMAGE.dentDepthPerHit);
  }

  repair(): void {
    this.front = this.rear = this.left = this.right = 0;
    for (const w of this.vehicle.wheels) { w.toe = 0; w.camber = 0; }
    this.vehicle.powerScale = 1;
  }
}
