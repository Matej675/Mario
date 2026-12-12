// WebGL renderer, scene, sky and sun. Pixel ratio is capped and nudged down/up to hold the frame rate.
import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';

export class Renderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.3, 2500);
  readonly sun: THREE.DirectionalLight;
  readonly sunDir = new THREE.Vector3(-0.45, 0.62, 0.38).normalize();
  /** Upper limit for the pixel ratio; the dynamic scaler works below it. */
  maxPixelRatio = 1.5;
  minPixelRatio = 0.75;
  pixelRatio = 1.5;
  private frameTimes: number[] = [];
  private lastAdjust = 0;
  targetFps = 60;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.maxPixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
    this.pixelRatio = this.maxPixelRatio;

    const sky = new Sky();
    sky.scale.setScalar(2000);
    const u = sky.material.uniforms;
    u.turbidity.value = 4; u.rayleigh.value = 1.4; u.mieCoefficient.value = 0.004; u.mieDirectionalG.value = 0.85;
    u.sunPosition.value.copy(this.sunDir).multiplyScalar(1000);
    this.scene.add(sky);
    this.scene.fog = new THREE.Fog('#bfd3e2', 250, 1100);

    this.scene.add(new THREE.HemisphereLight('#cfe3ff', '#5d6b45', 0.9));
    this.sun = new THREE.DirectionalLight('#fff3e0', 3.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -30; sc.right = 30; sc.top = 30; sc.bottom = -30; sc.near = 1; sc.far = 200;
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sun, this.sun.target);

    addEventListener('resize', () => this.resize());
    this.resize();
  }

  /** Keeps the tight shadow frustum centred on the car. */
  followSun(target: THREE.Vector3): void {
    this.sun.target.position.copy(target);
    this.sun.position.copy(target).addScaledVector(this.sunDir, 80);
  }

  resize(): void {
    const w = innerWidth, h = innerHeight;
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(w, h, false);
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
    if (p90 > budget * 1.12) next = Math.max(this.minPixelRatio, this.pixelRatio - 0.1);
    else if (p90 < budget * 0.8) next = Math.min(this.maxPixelRatio, this.pixelRatio + 0.05);
    if (Math.abs(next - this.pixelRatio) > 0.001) { this.pixelRatio = next; this.resize(); this.frameTimes.length = 0; }
    this.lastAdjust = now;
  }

  render(): void { this.renderer.render(this.scene, this.camera); }
}
