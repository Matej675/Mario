// Phone controller defaults. The player can change these in the controller's settings sheet
// (saved on the phone); these are the starting values.
export const CONTROLLER = {
  /** Phone rotation (deg) that gives full steering lock. */
  maxTiltDeg: 45,
  /** No steering within this many degrees of centre. */
  deadzoneDeg: 1.5,
  /** Smoothing preset: higher = smoother but slightly more lag. */
  smoothing: 'medium' as 'low' | 'medium' | 'high',
  /** One-Euro filter settings per preset: min cutoff (Hz) and speed coefficient. */
  smoothingPresets: { low: [3.6, 0.04], medium: [2.4, 0.03], high: [1.4, 0.015] } as Record<string, [number, number]>,
  /** Steering response curve: 1 = linear, >1 = gentler near centre, finer control. */
  curve: 1.0,
  haptics: true,
  /** Pedals work like real pedals: touch anywhere = pressed. Time (ms) to go from released to floored and back.
   *  A short ramp feels like pushing a pedal rather than flipping a switch, and is kinder to the tyres. */
  gasPressMs: 110,
  brakePressMs: 70,
  pedalReleaseMs: 60,
};
