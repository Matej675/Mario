// Audio manager: engine (synth or samples), tyre squeal, gravel/grass rumble, wind, impacts.
// The AudioContext can only start after a tap, so unlock() is called from the first user gesture.
import { AUDIO } from '../../config/audio';
import { SampleEngineSound, SynthEngineSound, type EngineSound, type EngineState } from './EngineSound';

export interface CarAudioState extends EngineState { speed: number; slide: number; offroad: number; }

export class Audio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private engine: EngineSound | null = null;
  private squealGain!: GainNode; private squealFilter!: BiquadFilterNode;
  private roughGain!: GainNode;
  private windGain!: GainNode; private windFilter!: BiquadFilterNode;
  private noise!: AudioBuffer;
  muted = false;

  unlock(): void {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    try { this.ctx = new AudioContext({ latencyHint: 'interactive' }); } catch { return; }
    const ctx = this.ctx;
    this.master = ctx.createGain(); this.master.gain.value = AUDIO.masterVolume;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -12; comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);

    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const loopNoise = () => { const s = ctx.createBufferSource(); s.buffer = this.noise; s.loop = true; s.start(0, Math.random() * 2); return s; };

    // tyre squeal: resonant band-pass noise with a wobble
    this.squealFilter = ctx.createBiquadFilter(); this.squealFilter.type = 'bandpass'; this.squealFilter.Q.value = 9; this.squealFilter.frequency.value = 1100;
    this.squealGain = ctx.createGain(); this.squealGain.gain.value = 0;
    loopNoise().connect(this.squealFilter).connect(this.squealGain).connect(this.master);
    // off-road rumble: low-passed noise
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
    this.roughGain = ctx.createGain(); this.roughGain.gain.value = 0;
    loopNoise().connect(lp).connect(this.roughGain).connect(this.master);
    // wind
    this.windFilter = ctx.createBiquadFilter(); this.windFilter.type = 'bandpass'; this.windFilter.Q.value = 0.6;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0;
    loopNoise().connect(this.windFilter).connect(this.windGain).connect(this.master);

    // engine: recorded loops if configured, otherwise the synth
    const useSynth = () => { this.engine = new SynthEngineSound(ctx); this.engine.output.connect(this.master); };
    if (AUDIO.engineLoops.length) {
      SampleEngineSound.load(ctx, AUDIO.engineLoops).then(e => { this.engine = e; e.output.connect(this.master); })
        .catch(err => { console.warn('Engine samples failed, using synth:', err); useSynth(); });
    } else useSynth();
  }

  setMuted(m: boolean): void { this.muted = m; if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : AUDIO.masterVolume, this.ctx.currentTime, 0.05); }

  update(s: CarAudioState, active: boolean): void {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime;
    this.engine?.update(active ? s : { ...s, throttle: 0 }, t);
    const sq = active ? Math.min(1, Math.max(0, s.slide - 0.15) * 1.2) * (1 - s.offroad) : 0;
    this.squealGain.gain.setTargetAtTime(sq * 0.5 * AUDIO.tireVolume, t, 0.05);
    this.squealFilter.frequency.setTargetAtTime(900 + sq * 500 + Math.sin(t * 23) * 60, t, 0.05);
    const v = Math.min(1, s.speed / 60);
    this.roughGain.gain.setTargetAtTime(active ? s.offroad * Math.min(1, s.speed / 12) * 0.6 * AUDIO.tireVolume : 0, t, 0.08);
    this.windGain.gain.setTargetAtTime(active ? v * v * 0.5 * AUDIO.windVolume : 0, t, 0.2);
    this.windFilter.frequency.setTargetAtTime(400 + v * 900, t, 0.2);
  }

  impact(strength: number): void {
    const ctx = this.ctx; if (!ctx || this.muted) return;
    const t = ctx.currentTime, s = Math.min(1, strength);
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500 + s * 1800;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.9 * s * AUDIO.impactVolume, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    src.connect(f).connect(g).connect(this.master); src.start(t, Math.random()); src.stop(t + 0.4);
    const o = ctx.createOscillator(); o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.2);
    const og = ctx.createGain(); og.gain.setValueAtTime(0.6 * s * AUDIO.impactVolume, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    o.connect(og).connect(this.master); o.start(t); o.stop(t + 0.3);
  }
}
