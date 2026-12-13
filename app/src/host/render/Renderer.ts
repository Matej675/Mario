// WebGL renderer, scene, camera, environment and post-processing, plus graphics presets and dynamic
// resolution (the pixel ratio is nudged down/up between the preset's limits to hold the frame rate).
import * as THREE from 'three';
import { Environment } from './Environment';
import { Post } from './Post';
import { PRESETS, type Preset, type PresetName } from '../../config/graphics';

export class Renderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.3, 3000);
  readonly env: Environment;
  readonly post: Post;
  preset!: Preset;
  presetName: PresetName = 'high';
  pixelRatio = 1;
  targetFps = 60;
  private frameTimes: number[] = [];
  private lastAdjust = 0;
  private resizePending = false;
  private presetListeners: ((p: Preset) => void)[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;   // tone mapping happens in the composite pass
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.env = new Environment(this.scene, this.renderer);
    this.post = new Post(this.renderer);
    let saved: PresetName = 'high';
    try { const s = localStorage.getItem('tr-gfx'); if (s === 'medium' || s === 'high') saved = s; } catch { /* ignore */ }
    this.setPreset(saved);
    addEventListener('resize', () => { this.resizePending = true; });
  }

  onPreset(fn: (p: Preset) => void): void { this.presetListeners.push(fn); }

  setPreset(name: PresetName): void {
    this.presetName = name;
    this.preset = PRESETS[name];
    try { localStorage.setItem('tr-gfx', name); } catch { /* ignore */ }
    this.pixelRatio = this.maxPixelRatio;
    this.env.setShadows(this.preset.shadowMap, this.preset.shadowRadius, this.preset.shadowDistance);
    this.post.setPreset(this.preset);
    this.resize();
    for (const fn of this.presetListeners) fn(this.preset);
  }

  get maxPixelRatio(): number { return Math.min(window.devicePixelRatio || 1, this.preset.maxPixelRatio); }

  resize(): void {
    this.resizePending = false;
    const w = innerWidth, h = innerHeight;
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(w, h, false);
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.post.setSize(size.x, size.y);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Dynamic resolution: drop the pixel ratio when frames run long, raise it again when there is headroom. */
  adapt(frameMs: number, now: number): void {
    this.frameTimes.push(frameMs);
    if (this.frameTimes.length > 90) this.frameTimes.shift();
    if (now - this.lastAdjust < 1500 || this.frameTimes.length < 60) return;
    const sorted = [...this.frameTimes].sort((a, b) => a - b);
    const p90 = sorted[Math.floor(sorted.length * 0.9)];
    const budget = 1000 / this.targetFps;
    let next = this.pixelRatio;
    const lo = Math.min(this.preset.minPixelRatio, this.maxPixelRatio);
    if (p90 > budget * 1.12) next = Math.max(lo, this.pixelRatio - 0.08);
    else if (p90 < budget * 0.82) next = Math.min(this.maxPixelRatio, this.pixelRatio + 0.04);
    // Resizing a WebGL canvas clears it. This runs after the frame was drawn, so resizing here would show a
    // black frame: apply the new size just before the next frame is drawn instead.
    if (Math.abs(next - this.pixelRatio) > 0.001) { this.pixelRatio = next; this.resizePending = true; this.frameTimes.length = 0; }
    this.lastAdjust = now;
  }

  render(dt: number, blur: number): void {
    if (this.resizePending) { this.resizePending = false; this.resize(); }
    this.post.sunDir.copy(this.env.sunDir);
    this.post.render(this.scene, this.camera, dt, blur);
  }
}
