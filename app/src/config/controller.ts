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
  smoothingPresets: { low: [2.6, 0.03], medium: [1.6, 0.02], high: [0.9, 0.012] } as Record<string, [number, number]>,
  /** Steering response curve: 1 = linear, >1 = gentler near centre, finer control. */
  curve: 1.25,
  haptics: true,
  /** Pedal: a touch at the very bottom gives this much; the top third of the pedal is full. */
  pedalMin: 0.12,
  pedalFullAt: 0.7,
};
