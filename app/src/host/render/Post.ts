// Post-processing, kept to a few full-screen passes for a mobile GPU:
//   scene -> HDR buffer (MSAA + depth)
//   [SSAO at half resolution from depth only, + depth-aware blur]       (High preset)
//   bloom (three's UnrealBloomPass, added into the HDR buffer)
//   one composite pass: motion blur (camera reprojection), AO, lens flare, exposure, AgX tone mapping,
//                       colour grade, vignette, dithering, sRGB output
import * as THREE from 'three';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { GRADE, type Preset } from '../../config/graphics';

const VERT = /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const SSAO_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tDepth;
uniform mat4 uProj, uInvProj;
uniform vec2 uTexel;          // 1 / ao buffer size
uniform float uRadius, uIntensity;
vec3 viewPos(vec2 uv) {
  float d = texture2D(tDepth, uv).r;
  vec4 p = uInvProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}
void main() {
  float d = texture2D(tDepth, vUv).r;
  if (d >= 1.0) { gl_FragColor = vec4(1.0); return; }
  vec3 P = viewPos(vUv);
  vec3 N = normalize(cross(dFdx(P), dFdy(P)));
  // interleaved gradient noise rotates the sample spiral per pixel; the blur removes the pattern
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float screenR = uRadius * uProj[1][1] / -P.z * 0.5;
  screenR = min(screenR, 0.12);
  float ao = 0.0;
  const int S = 12;
  for (int i = 0; i < S; i++) {
    float fi = (float(i) + ign) / float(S);
    float ang = fi * 37.699 + ign * 6.283;                 // ~6 turns
    vec2 off = vec2(cos(ang), sin(ang)) * screenR * (0.15 + 0.85 * fi);
    vec3 V = viewPos(vUv + off) - P;
    float vv = dot(V, V);
    float falloff = max(0.0, 1.0 - vv / (uRadius * uRadius));
    ao += max(0.0, dot(V, N) - 0.02 * -P.z) / (vv + 0.01) * falloff;
  }
  ao = clamp(1.0 - uIntensity * ao / float(S), 0.0, 1.0);
  gl_FragColor = vec4(ao, 0.0, 0.0, 1.0);
}`;

const BLUR_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tAO, tDepth;
uniform vec2 uDir;            // texel step
uniform mat4 uInvProj;
float lin(vec2 uv) { float d = texture2D(tDepth, uv).r; vec4 p = uInvProj * vec4(0.0, 0.0, d * 2.0 - 1.0, 1.0); return -p.z / p.w; }
void main() {
  float z0 = lin(vUv);
  float sum = 0.0, wsum = 0.0;
  for (int i = -3; i <= 3; i++) {
    vec2 uv = vUv + uDir * float(i);
    float w = exp(-float(i * i) * 0.18) * exp(-abs(lin(uv) - z0) / (0.03 * z0 + 0.05));
    sum += texture2D(tAO, uv).r * w; wsum += w;
  }
  gl_FragColor = vec4(sum / wsum, 0.0, 0.0, 1.0);
}`;

const COMPOSITE_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tColor, tDepth, tAO;
uniform mat4 uInvViewProj, uPrevViewProj, uInvProj;
uniform float uBlur, uBlurNear, uAOAmount;
uniform vec2 uSunUv; uniform float uSunOn, uFlare, uAspect;
uniform float uExposure, uContrast, uSaturation, uWarmth, uVignette;
uniform vec3 uLift, uGamma, uGain;
uniform float uTime;

// AgX (Troy Sobotka), same fit three.js uses
mat3 AgXIn = mat3(0.856627153315983, 0.137318972929847, 0.11189821299995, 0.0951212405381588, 0.761241990602591, 0.0767994186031903, 0.0482516061458583, 0.101439036467562, 0.811302368396859);
mat3 AgXOut = mat3(1.1271005818144368, -0.1413297634984383, -0.14132976349843826, -0.11060664309660323, 1.157823702216272, -0.11060664309660294, -0.016493938717834573, -0.016493938717834257, 1.2519364065950405);
vec3 agxContrast(vec3 x) {
  vec3 x2 = x * x, x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}
vec3 agx(vec3 c) {
  const mat3 Rec709ToRec2020 = mat3(0.6274, 0.0691, 0.0164, 0.3293, 0.9195, 0.0880, 0.0433, 0.0113, 0.8956);
  const mat3 Rec2020ToRec709 = mat3(1.6605, -0.1246, -0.0182, -0.5876, 1.1329, -0.1006, -0.0728, -0.0083, 1.1187);
  c = Rec709ToRec2020 * c;
  c = AgXIn * c;
  c = max(c, 1e-10);
  c = clamp((log2(c) + 12.47393) / 16.5, 0.0, 1.0);
  c = agxContrast(c);
  c = AgXOut * c;
  c = pow(max(vec3(0.0), c), vec3(2.2));
  c = Rec2020ToRec709 * c;
  return clamp(c, 0.0, 1.0);
}
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float linDepth(float d) { vec4 p = uInvProj * vec4(0.0, 0.0, d * 2.0 - 1.0, 1.0); return -p.z / p.w; }

void main() {
  float d = texture2D(tDepth, vUv).r;
  vec3 col = texture2D(tColor, vUv).rgb;

  #if BLUR_SAMPLES > 0
  {
    vec4 wp = uInvViewProj * vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); wp /= wp.w;
    vec4 pp = uPrevViewProj * wp;
    vec2 vel = (vUv - (pp.xy / pp.w * 0.5 + 0.5)) * uBlur;
    vel *= smoothstep(uBlurNear, uBlurNear * 2.2, linDepth(d));
    float len = length(vel);
    if (len > 0.04) vel *= 0.04 / len;
    if (len > 0.0008) {
      vec3 acc = col; float n = 1.0;
      for (int i = 1; i < BLUR_SAMPLES; i++) {
        vec2 uv = vUv + vel * (float(i) / float(BLUR_SAMPLES - 1) - 0.5);
        // don't smear the sharp foreground (car) into the background
        float ds = texture2D(tDepth, uv).r;
        float w = step(uBlurNear, linDepth(ds));
        acc += texture2D(tColor, uv).rgb * w; n += w;
      }
      col = acc / n;
    }
  }
  #endif

  #ifdef USE_AO
  if (d < 1.0) col *= mix(1.0, texture2D(tAO, vUv).r, uAOAmount);
  #endif

  #ifdef USE_FLARE
  if (uSunOn > 0.0) {
    // visibility: is the sun's pixel (and around it) sky?
    float vis = 0.0;
    for (int i = 0; i < 5; i++) {
      vec2 o = vec2(float(i % 3 - 1), float(i / 3) - 0.5) * 0.006;
      vis += step(0.99999, texture2D(tDepth, uSunUv + o).r);
    }
    vis = vis / 5.0 * uSunOn;
    if (vis > 0.0) {
      vec2 p = vUv - 0.5, s = uSunUv - 0.5;
      p.x *= uAspect; s.x *= uAspect;
      float dist = length(p - s);
      vec3 flare = vec3(1.0, 0.86, 0.66) * (exp(-dist * 9.0) * 0.6 + exp(-dist * 40.0) * 1.2);     // glow
      // ghosts along the line through the centre
      for (int i = 0; i < 5; i++) {
        float k = -0.35 - float(i) * 0.38;
        vec2 g = s * k;
        float r = 0.025 + 0.02 * float(i);
        float gd = length(p - g);
        vec3 tint = mix(vec3(0.45, 0.7, 1.0), vec3(1.0, 0.55, 0.3), float(i) / 4.0);
        flare += tint * smoothstep(r, r * 0.6, gd) * 0.07;
      }
      float halo = abs(length(p - s * -0.55) - 0.32);
      flare += vec3(0.5, 0.65, 1.0) * smoothstep(0.03, 0.0, halo) * 0.05;
      col += flare * vis * uFlare;
    }
  }
  #endif

  col *= uExposure;
  // white balance (warm/cool) before the curve
  col *= vec3(1.0 + uWarmth, 1.0, 1.0 - uWarmth);
  col = agx(col);
  // grade in display-ish space
  col = pow(max(col, 0.0), 1.0 / uGamma) * uGain + uLift * (1.0 - col);
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(l), col, uSaturation);
  col = (col - 0.5) * uContrast + 0.5;
  vec2 v = vUv - 0.5; v.x *= uAspect * 0.8;
  col *= 1.0 - uVignette * smoothstep(0.25, 0.95, dot(v, v) * 2.2);
  col = srgb(clamp(col, 0.0, 1.0));
  // dither to avoid banding in the sky
  col += (fract(sin(dot(gl_FragCoord.xy + uTime, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}`;

export class Post {
  private sceneRT!: THREE.WebGLRenderTarget;
  private aoRT!: THREE.WebGLRenderTarget; private aoRT2!: THREE.WebGLRenderTarget;
  private bloom?: UnrealBloomPass;
  private ssaoQuad: FullScreenQuad; private blurQuad: FullScreenQuad; private compQuad: FullScreenQuad;
  private ssaoMat: THREE.ShaderMaterial; private blurMat: THREE.ShaderMaterial; private compMat: THREE.ShaderMaterial;
  private prevViewProj = new THREE.Matrix4(); private viewProj = new THREE.Matrix4();
  private hasPrev = false;
  private preset!: Preset;
  private w = 1; private h = 1;
  private sunWorld = new THREE.Vector3();
  /** Set by the game: world-space direction toward the sun. */
  sunDir = new THREE.Vector3(0, 1, 0);

  constructor(private renderer: THREE.WebGLRenderer) {
    this.ssaoMat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: SSAO_FRAG, depthTest: false, depthWrite: false,
      uniforms: { tDepth: { value: null }, uProj: { value: new THREE.Matrix4() }, uInvProj: { value: new THREE.Matrix4() }, uTexel: { value: new THREE.Vector2() },
        uRadius: { value: GRADE.ssaoRadius }, uIntensity: { value: GRADE.ssaoIntensity } } });
    this.blurMat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: BLUR_FRAG, depthTest: false, depthWrite: false,
      uniforms: { tAO: { value: null }, tDepth: { value: null }, uDir: { value: new THREE.Vector2() }, uInvProj: { value: new THREE.Matrix4() } } });
    this.compMat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: COMPOSITE_FRAG, depthTest: false, depthWrite: false,
      uniforms: {
        tColor: { value: null }, tDepth: { value: null }, tAO: { value: null },
        uInvViewProj: { value: new THREE.Matrix4() }, uPrevViewProj: { value: new THREE.Matrix4() }, uInvProj: { value: new THREE.Matrix4() },
        uBlur: { value: 0 }, uBlurNear: { value: GRADE.motionBlurNear }, uAOAmount: { value: 1 },
        uSunUv: { value: new THREE.Vector2() }, uSunOn: { value: 0 }, uFlare: { value: GRADE.flareIntensity }, uAspect: { value: 1 },
        uExposure: { value: GRADE.exposure }, uContrast: { value: GRADE.contrast }, uSaturation: { value: GRADE.saturation }, uWarmth: { value: GRADE.warmth },
        uVignette: { value: GRADE.vignette }, uLift: { value: new THREE.Vector3(...GRADE.lift) }, uGamma: { value: new THREE.Vector3(...GRADE.gamma) },
        uGain: { value: new THREE.Vector3(...GRADE.gain) }, uTime: { value: 0 },
      } });
    this.ssaoQuad = new FullScreenQuad(this.ssaoMat);
    this.blurQuad = new FullScreenQuad(this.blurMat);
    this.compQuad = new FullScreenQuad(this.compMat);
  }

  setPreset(p: Preset): void {
    this.preset = p;
    const defs: Record<string, string | number> = { BLUR_SAMPLES: p.motionBlurSamples };
    if (p.ssao) defs.USE_AO = '';
    if (p.lensFlare) defs.USE_FLARE = '';
    this.compMat.defines = defs; this.compMat.needsUpdate = true;
    this.allocate(true);
  }

  setSize(w: number, h: number): void {
    if (w === this.w && h === this.h && this.sceneRT) return;
    this.w = w; this.h = h;
    this.allocate(false);
  }

  private allocate(force: boolean): void {
    if (!this.preset) return;
    const { w, h } = this;
    if (force || !this.sceneRT || this.sceneRT.samples !== this.preset.msaa) {
      this.sceneRT?.dispose();
      this.sceneRT = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.preset.msaa, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) });
    } else this.sceneRT.setSize(w, h);
    const aw = Math.max(1, w >> 1), ah = Math.max(1, h >> 1);
    if (!this.aoRT) {
      const o = { type: THREE.UnsignedByteType, format: THREE.RedFormat, depthBuffer: false } as const;
      this.aoRT = new THREE.WebGLRenderTarget(aw, ah, o); this.aoRT2 = new THREE.WebGLRenderTarget(aw, ah, o);
    } else { this.aoRT.setSize(aw, ah); this.aoRT2.setSize(aw, ah); }
    if (this.preset.bloom) {
      if (!this.bloom) {
        this.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), GRADE.bloomStrength, GRADE.bloomRadius, GRADE.bloomThreshold);
        // Cap what can bloom: a sun glint on the clear coat is thousands of times brighter than the scene and,
        // being one or two pixels wide, popped on and off from frame to frame as a big flashing glow.
        const hp = this.bloom.materialHighPassFilter;
        hp.fragmentShader = hp.fragmentShader.replace(/}\s*$/, '  gl_FragColor.rgb = min(gl_FragColor.rgb, vec3(' + GRADE.bloomClamp.toFixed(2) + '));\n}');
        hp.needsUpdate = true;
      }
      this.bloom.setSize(w, h);
    }
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, dt: number, blurAmount: number): void {
    const r = this.renderer;
    camera.updateMatrixWorld();
    this.viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (!this.hasPrev) { this.prevViewProj.copy(this.viewProj); this.hasPrev = true; }

    r.setRenderTarget(this.sceneRT);
    r.render(scene, camera);

    const depth = this.sceneRT.depthTexture!;
    if (this.preset.ssao) {
      const s = this.ssaoMat.uniforms;
      s.tDepth.value = depth; s.uProj.value.copy(camera.projectionMatrix); s.uInvProj.value.copy(camera.projectionMatrixInverse);
      r.setRenderTarget(this.aoRT); this.ssaoQuad.render(r);
      const b = this.blurMat.uniforms;
      b.tDepth.value = depth; b.uInvProj.value.copy(camera.projectionMatrixInverse);
      b.tAO.value = this.aoRT.texture; b.uDir.value.set(1 / this.aoRT.width, 0); r.setRenderTarget(this.aoRT2); this.blurQuad.render(r);
      b.tAO.value = this.aoRT2.texture; b.uDir.value.set(0, 1 / this.aoRT.height); r.setRenderTarget(this.aoRT); this.blurQuad.render(r);
    }
    if (this.preset.bloom && this.bloom) this.bloom.render(r, null as unknown as THREE.WebGLRenderTarget, this.sceneRT, dt, false);

    const c = this.compMat.uniforms;
    c.tColor.value = this.sceneRT.texture; c.tDepth.value = depth; c.tAO.value = this.aoRT.texture;
    c.uInvViewProj.value.copy(this.viewProj).invert();
    c.uPrevViewProj.value.copy(this.prevViewProj);
    c.uInvProj.value.copy(camera.projectionMatrixInverse);
    // blur length is "shutter open for a fraction of a frame", independent of the frame rate
    c.uBlur.value = this.preset.motionBlurSamples > 0 ? GRADE.shutter * blurAmount : 0;
    c.uAspect.value = this.w / this.h;
    c.uTime.value = (c.uTime.value + 1) % 1000;
    // sun on screen?
    this.sunWorld.copy(camera.position).addScaledVector(this.sunDir, 1000).project(camera);
    const onScreen = this.sunWorld.z < 1 && Math.abs(this.sunWorld.x) < 1.15 && Math.abs(this.sunWorld.y) < 1.15;
    c.uSunOn.value = onScreen ? 1 - THREE.MathUtils.smoothstep(Math.max(Math.abs(this.sunWorld.x), Math.abs(this.sunWorld.y)), 0.8, 1.15) : 0;
    c.uSunUv.value.set(this.sunWorld.x * 0.5 + 0.5, this.sunWorld.y * 0.5 + 0.5);

    r.setRenderTarget(null);
    this.compQuad.render(r);
    this.prevViewProj.copy(this.viewProj);
  }

  /** Call after a camera cut so the first frame isn't smeared. */
  cut(): void { this.hasPrev = false; }
}
