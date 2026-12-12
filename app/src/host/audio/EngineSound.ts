// Engine sound sources. Both implement EngineSound, so the rest of the game doesn't care which is used.
import { AUDIO, type EngineLoop } from '../../config/audio';

export interface EngineState { rpm: number; throttle: number; limiter: boolean; idleRpm: number; redlineRpm: number; }

export interface EngineSound {
  readonly output: AudioNode;
  update(s: EngineState, t: number): void;
}

// ---------------------------------------------------------------- synthesized engine
// Layers: (1) a firing-order oscillator with a custom harmonic spectrum, (2) a sub-octave rumble,
// (3) band-passed noise for intake/exhaust roar, all through a load-dependent filter and a
// soft-clipper that adds grit under throttle.
export class SynthEngineSound implements EngineSound {
  readonly output: GainNode;
  private main: OscillatorNode; private sub: OscillatorNode; private noiseSrc: AudioBufferSourceNode;
  private mainGain: GainNode; private subGain: GainNode; private noiseGain: GainNode;
  private filter: BiquadFilterNode; private noiseFilter: BiquadFilterNode; private shaper: WaveShaperNode;
  private limiterPhase = 0;

  constructor(ctx: AudioContext) {
    this.output = ctx.createGain(); this.output.gain.value = 0;
    // harmonic recipe: strong firing harmonic (2), half-orders for the "lumpy" character
    const real = new Float32Array(14), imag = new Float32Array([0, 0.35, 1.0, 0.45, 0.55, 0.22, 0.32, 0.12, 0.18, 0.08, 0.1, 0.05, 0.06, 0.03]);
    const wave = ctx.createPeriodicWave(real, imag);
    this.main = ctx.createOscillator(); this.main.setPeriodicWave(wave);
    this.sub = ctx.createOscillator(); this.sub.type = 'triangle';
    const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseSrc = ctx.createBufferSource(); this.noiseSrc.buffer = buf; this.noiseSrc.loop = true;

    this.mainGain = ctx.createGain(); this.subGain = ctx.createGain(); this.noiseGain = ctx.createGain();
    this.filter = ctx.createBiquadFilter(); this.filter.type = 'lowpass'; this.filter.Q.value = 1.2;
    this.noiseFilter = ctx.createBiquadFilter(); this.noiseFilter.type = 'bandpass'; this.noiseFilter.Q.value = 1.5;
    this.shaper = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; curve[i] = Math.tanh(x * 2.2) / Math.tanh(2.2); }
    this.shaper.curve = curve; this.shaper.oversample = '2x';

    this.main.connect(this.mainGain).connect(this.filter);
    this.sub.connect(this.subGain).connect(this.filter);
    this.noiseSrc.connect(this.noiseFilter).connect(this.noiseGain).connect(this.filter);
    this.filter.connect(this.shaper).connect(this.output);
    this.main.start(); this.sub.start(); this.noiseSrc.start();
  }

  update(s: EngineState, t: number): void {
    const fire = s.rpm / 60 * (AUDIO.synthCylinders / 2);       // firing frequency
    const base = fire / 2;                                        // oscillator fundamental (harmonic 2 = firing)
    const r = Math.min(1, Math.max(0, (s.rpm - s.idleRpm) / (s.redlineRpm - s.idleRpm)));
    let load = s.throttle;
    if (s.limiter) { this.limiterPhase += 1; load *= (this.limiterPhase % 6 < 3) ? 1 : 0.15; }
    const k = 0.03;
    this.main.frequency.setTargetAtTime(base, t, k);
    this.sub.frequency.setTargetAtTime(base / 2, t, k);
    this.noiseFilter.frequency.setTargetAtTime(fire * 3.5, t, k);
    this.filter.frequency.setTargetAtTime(380 + fire * (3 + load * 5) + r * 900, t, 0.05);
    this.mainGain.gain.setTargetAtTime(0.55 + load * 0.35, t, 0.05);
    this.subGain.gain.setTargetAtTime(0.35 * (1 - r * 0.6), t, 0.05);
    this.noiseGain.gain.setTargetAtTime(0.05 + load * 0.25 * (0.4 + r), t, 0.05);
    this.output.gain.setTargetAtTime((0.35 + load * 0.45 + r * 0.25) * AUDIO.engineVolume, t, 0.06);
  }
}

// ---------------------------------------------------------------- recorded loops
export class SampleEngineSound implements EngineSound {
  readonly output: GainNode;
  private voices: { loop: EngineLoop; src: AudioBufferSourceNode; gain: GainNode }[] = [];

  private constructor(ctx: AudioContext) { this.output = ctx.createGain(); this.output.gain.value = AUDIO.engineVolume; }

  /** Loads every loop; rejects if any fails so the caller can fall back to the synth. */
  static async load(ctx: AudioContext, loops: EngineLoop[]): Promise<SampleEngineSound> {
    const eng = new SampleEngineSound(ctx);
    const bufs = await Promise.all(loops.map(async l => {
      const res = await fetch(l.url);
      if (!res.ok) throw new Error('missing ' + l.url);
      return ctx.decodeAudioData(await res.arrayBuffer());
    }));
    loops.forEach((loop, i) => {
      const src = ctx.createBufferSource(); src.buffer = bufs[i]; src.loop = true;
      const gain = ctx.createGain(); gain.gain.value = 0;
      src.connect(gain).connect(eng.output); src.start();
      eng.voices.push({ loop, src, gain });
    });
    return eng;
  }

  update(s: EngineState, t: number): void {
    const onAmt = s.limiter ? 0.6 : Math.min(1, s.throttle * 1.4);
    for (const load of ['on', 'off'] as const) {
      const set = this.voices.filter(v => v.loop.load === load).sort((a, b) => a.loop.rpm - b.loop.rpm);
      if (!set.length) continue;
      const layer = set.length && this.voices.some(v => v.loop.load === 'off') ? (load === 'on' ? onAmt : 1 - onAmt) : 1;
      // find the two loops around the current rpm and crossfade with equal power
      let lo = set[0], hi = set[set.length - 1];
      for (let i = 0; i < set.length - 1; i++) if (s.rpm >= set[i].loop.rpm && s.rpm <= set[i + 1].loop.rpm) { lo = set[i]; hi = set[i + 1]; }
      const span = hi.loop.rpm - lo.loop.rpm;
      const x = span > 0 ? Math.min(1, Math.max(0, (s.rpm - lo.loop.rpm) / span)) : 0;
      for (const v of set) {
        let g = 0;
        if (v === lo) g = Math.cos(x * Math.PI / 2); if (v === hi) g = lo === hi ? 1 : Math.sin(x * Math.PI / 2);
        v.gain.gain.setTargetAtTime(g * layer * (v.loop.gain ?? 1), t, 0.04);
        v.src.playbackRate.setTargetAtTime(Math.max(0.3, Math.min(3, s.rpm / v.loop.rpm)), t, 0.03);
      }
    }
  }
}
