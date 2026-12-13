// Graphics presets and the colour grade. The tablet's settings menu switches presets; "high" targets the
// Galaxy Tab S10+ at 60 FPS, "medium" is for weaker devices (or a cooler, longer-lasting tablet).
export type PresetName = 'high' | 'medium';

export interface Preset {
  maxPixelRatio: number;    // cap; dynamic resolution works below it
  minPixelRatio: number;
  msaa: number;             // samples on the scene buffer
  shadowMap: number;
  shadowRadius: number;     // softness (texels)
  ssao: boolean;
  bloom: boolean;
  motionBlurSamples: number; // 0 = off
  lensFlare: boolean;
  anisotropy: number;
  antiTiling: boolean;      // breaks up visible texture repeats on the ground (two samples per layer)
  treeDensity: number;      // 0..1
  shadowDistance: number;   // half-size (m) of the shadowed area around the car
}

export const PRESETS: Record<PresetName, Preset> = {
  high:   { maxPixelRatio: 1.5,  minPixelRatio: 0.85, msaa: 4, shadowMap: 2048, shadowRadius: 3, ssao: true,  bloom: true, motionBlurSamples: 10, lensFlare: true, anisotropy: 8, antiTiling: true,  treeDensity: 1,   shadowDistance: 45 },
  medium: { maxPixelRatio: 1.15, minPixelRatio: 0.7,  msaa: 2, shadowMap: 1024, shadowRadius: 2, ssao: false, bloom: true, motionBlurSamples: 6,  lensFlare: true, anisotropy: 4, antiTiling: false, treeDensity: 0.6, shadowDistance: 35 },
};

export const GRADE = {
  exposure: 1.0,
  contrast: 1.12,
  saturation: 1.12,
  /** Warm/cool white balance: >0 warmer. */
  warmth: 0.04,
  /** Lift (shadows), gamma (mids), gain (highlights) per channel. */
  lift: [0.0, 0.004, 0.012] as [number, number, number],
  gamma: [1.0, 1.0, 1.0] as [number, number, number],
  gain: [1.02, 1.0, 0.97] as [number, number, number],
  vignette: 0.32,
  bloomStrength: 0.32,
  bloomRadius: 0.55,
  bloomThreshold: 1.6,
  /** Brightest value that can feed the bloom (stops specular glints from flashing). */
  bloomClamp: 4,
  ssaoIntensity: 1.25,
  ssaoRadius: 0.9,          // metres
  /** Motion blur: fraction of a frame the "shutter" is open (0.5 = 180° shutter). */
  shutter: 0.55,
  /** Things closer than this (m) are never blurred (keeps the car sharp in the chase view). */
  motionBlurNear: 7,
  flareIntensity: 0.35,
};

export const ENVIRONMENT = {
  hdr: 'env/alps_field_1k.hdr',
  backdrop: 'env/alps_field_bg.jpg',
  meta: 'env/alps_field_meta.json',
  /** Turns the sky, lighting and sun together (radians) to place the sun relative to the track. */
  rotation: 0,
  envIntensity: 0.85,
  sunIntensity: 3.0,
  sunColor: '#fff2df',
  fogNear: 220,
  fogFar: 1500,
  /** Linear colour of distant terrain: the backdrop photo's mountain band (3-8° above the horizon). */
  fogColor: [0.193, 0.2, 0.185] as [number, number, number],
};
