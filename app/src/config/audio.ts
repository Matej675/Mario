// Audio config. The engine is synthesized by default. To use recorded engine loops instead, drop
// CC0 files into app/public/audio/ and list them here: the game switches to the sample engine
// automatically (and falls back to the synth if a file fails to load). List them in CREDITS.md too.
//
// Each loop is a steady recording at one rpm. The game picks the two nearest loops, crossfades them
// and pitches them to the current rpm. Provide 'on' (throttle) loops, and optionally 'off' loops
// (throttle closed, for deceleration). 3–6 loops spread across the rev range sound best.

export interface EngineLoop { url: string; rpm: number; load: 'on' | 'off'; gain?: number; }

export const AUDIO = {
  masterVolume: 0.9,
  engineVolume: 0.55,
  tireVolume: 0.5,
  windVolume: 0.35,
  impactVolume: 0.8,
  engineLoops: [
    // { url: 'audio/engine_on_1500.ogg', rpm: 1500, load: 'on' },
    // { url: 'audio/engine_on_4000.ogg', rpm: 4000, load: 'on' },
    // { url: 'audio/engine_off_3000.ogg', rpm: 3000, load: 'off' },
  ] as EngineLoop[],
  /** Synth: cylinder count sets the firing frequency (rpm/60 · cylinders/2). */
  synthCylinders: 6,
};
