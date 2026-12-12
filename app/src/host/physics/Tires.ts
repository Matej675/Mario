// Lateral grip curve: force builds up with slip angle, peaks, then drops off toward a sliding level.
//
//   x = slip / peakSlip
//   x < 1 : f = x·(2 - x)              (smooth rise, slope 2 at the origin, flat at the peak)
//   x >= 1: f = slide + (1-slide)·e^(-falloff·(x-1)²·4)   (gentle drop to the sliding grip)
//
// The output is a fraction of the available grip (0..1).

export function gripCurve(slipAbs: number, peakSlip: number, slide: number, falloff: number): number {
  const x = slipAbs / peakSlip;
  if (x < 1) return x * (2 - x);
  const d = x - 1;
  return slide + (1 - slide) * Math.exp(-falloff * d * d * 4);
}

/** Load sensitivity: grip coefficient falls slightly as the wheel load rises above nominal. */
export function loadFactor(fz: number, nominal: number, sensitivity: number): number {
  const r = fz / Math.max(1, nominal);
  return Math.max(0.6, 1 - sensitivity * (r - 1));
}
