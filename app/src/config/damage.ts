// Damage tuning. Speeds are the car's speed change in one hit (m/s); 10 m/s = 36 km/h.
export const DAMAGE = {
  /** 'off' = indestructible, 'visual' = dents only, 'full' = dents + bent suspension + power loss. */
  defaultMode: 'full' as 'off' | 'visual' | 'full',
  /** Hits gentler than this leave no mark. */
  minImpactSpeed: 1.6,
  /** A hit this hard (above the minimum) counts as fully wrecking that side. */
  wreckImpactSpeed: 16,
  /** Dent depth (m) of a full-strength hit, and the deepest any dent can get. */
  dentDepthPerHit: 0.2,
  maxDentDepth: 0.2,
  /** Dent radius (m): base + per metre of depth. */
  dentRadius: 0.32,
  dentRadiusPerDepth: 2.4,
  /** How close (m) to a wheel a hit must be to bend that corner. */
  wheelHitRadius: 1.0,
  maxToeDeg: 2.5,
  maxCamberDeg: 6,
  /** Engine power lost with a fully smashed front. */
  maxPowerLoss: 0.35,
};
