// Ground materials: MeshStandardMaterial (so lights, shadows, fog and the HDRI work as usual) with their
// surface shading replaced by blends of the Poly Haven photo-scanned textures.
//
// Anti-repetition ("no-tile"): each texture is read twice with offsets chosen by a low-frequency noise
// and blended, so the eye can't find the repeat (High preset). Detail textures also fade into a large
// aerial texture with distance, which hides tiling and shimmer far away.
import * as THREE from 'three';
import type { Assets } from '../assets/Assets';
import { SPLAT_HALF } from '../track/Terrain';

const COMMON = /* glsl */`
varying vec3 vWorld;
varying vec3 vWN;
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), u.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), u.x), u.y); }
// iq's texture-repetition breaking (variant 3), one noise per call site. Gradients are passed in so the
// calls may sit inside branches (whole layers are skipped where their weight is zero).
#ifdef NO_TILE
vec4 tex(sampler2D s, vec2 uv, float k, vec2 dx, vec2 dy) {
  float l = k * 8.0, f = fract(l), ia = floor(l), ib = ia + 1.0;
  vec2 oa = sin(vec2(3.0, 7.0) * ia), ob = sin(vec2(3.0, 7.0) * ib);
  vec4 a = textureGrad(s, uv + oa, dx, dy), b = textureGrad(s, uv + ob, dx, dy);
  return mix(a, b, smoothstep(0.2, 0.8, f - 0.1 * dot(a - b, vec4(1.0))));
}
#else
vec4 tex(sampler2D s, vec2 uv, float k, vec2 dx, vec2 dy) { return textureGrad(s, uv, dx, dy); }
#endif
vec4 tex(sampler2D s, vec2 uv, float k) { return tex(s, uv, k, dFdx(uv), dFdy(uv)); }
vec3 unpackN(vec4 t) { return t.xyz * 2.0 - 1.0; }
// cotangent frame from screen derivatives (Schüler)
mat3 cotangentFrame(vec3 N, vec3 p, vec2 uv) {
  vec3 dp1 = dFdx(p), dp2 = dFdy(p); vec2 duv1 = dFdx(uv), duv2 = dFdy(uv);
  vec3 dp2perp = cross(dp2, N), dp1perp = cross(N, dp1);
  vec3 T = dp2perp * duv1.x + dp1perp * duv2.x, B = dp2perp * duv1.y + dp1perp * duv2.y;
  float invmax = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-12));
  return mat3(T * invmax, B * invmax, N);
}
`;

const VERT_DECL = /* glsl */`varying vec3 vWorld; varying vec3 vWN;`;
const VERT_BODY = /* glsl */`vWorld = (modelMatrix * vec4(transformed, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * objectNormal);`;

interface Patch {
  uniforms: Record<string, THREE.IUniform>;
  vertDecl?: string; vertBody?: string;
  fragDecl: string;
  /** Must set: vec3 gAlbedo; vec3 gNormalW (world); float gRough; float gAO; */
  fragSurface: string;
}

function patched(name: string, patch: Patch, noTile: boolean, extra: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, metalness: 0, ...extra });
  m.name = name;
  m.defines = noTile ? { NO_TILE: '' } : {};
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, patch.uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_DECL}\n${patch.vertDecl ?? ''}`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>\n${VERT_BODY}\n${patch.vertBody ?? ''}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${COMMON}\n${patch.fragDecl}`)
      .replace('#include <map_fragment>', `vec3 gAlbedo = vec3(0.5); vec3 gNormalW = normalize(vWN); float gRough = 0.9; float gAO = 1.0;\n{\n${patch.fragSurface}\n}\ndiffuseColor.rgb *= gAlbedo;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gNormalW, 0.0)).xyz);')
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= gAO; reflectedLight.indirectSpecular *= gAO;');
  };
  m.customProgramCacheKey = () => name + (noTile ? '+nt' : '');
  return m;
}

export interface GroundTextures {
  asphaltD: THREE.Texture; asphaltN: THREE.Texture; asphaltA: THREE.Texture;
  grassD: THREE.Texture; grassN: THREE.Texture; meadowD: THREE.Texture;
  gravelD: THREE.Texture; gravelN: THREE.Texture;
  rockD: THREE.Texture; rockN: THREE.Texture;
  concreteN: THREE.Texture; concreteA: THREE.Texture;
}

export async function loadGroundTextures(a: Assets, anisotropy: number): Promise<GroundTextures> {
  const t = (n: string, c: boolean) => a.texture(`textures/${n}.ktx2`, c, anisotropy);
  const [asphaltD, asphaltN, asphaltA, grassD, grassN, meadowD, gravelD, gravelN, rockD, rockN, concreteN, concreteA] = await Promise.all([
    t('asphalt_diff', true), t('asphalt_nor', false), t('asphalt_arm', false), t('grass_diff', true), t('grass_nor', false), t('meadow_diff', true),
    t('gravel_diff', true), t('gravel_nor', false), t('rock_diff', true), t('rock_nor', false), t('concrete_nor', false), t('concrete_arm', false)]);
  return { asphaltD, asphaltN, asphaltA, grassD, grassN, meadowD, gravelD, gravelN, rockD, rockN, concreteN, concreteA };
}

// ------------------------------------------------------------------------------------------- terrain
export function terrainMaterial(T: GroundTextures, splat: THREE.Texture, centre: THREE.Vector2, noTile: boolean): THREE.MeshStandardMaterial {
  return patched('terrain', {
    uniforms: {
      tGrassD: { value: T.grassD }, tGrassN: { value: T.grassN }, tMeadow: { value: T.meadowD },
      tGravelD: { value: T.gravelD }, tGravelN: { value: T.gravelN }, tRockD: { value: T.rockD }, tRockN: { value: T.rockN },
      tSplat: { value: splat }, uSplatRect: { value: new THREE.Vector4(centre.x - SPLAT_HALF, centre.y - SPLAT_HALF, 1 / (SPLAT_HALF * 2), 0) },
    },
    fragDecl: /* glsl */`uniform sampler2D tGrassD, tGrassN, tMeadow, tGravelD, tGravelN, tRockD, tRockN, tSplat; uniform vec4 uSplatRect;`,
    fragSurface: /* glsl */`
      vec2 xz = vWorld.xz;
      float dist = length(vWorld - cameraPosition);
      float detail = 1.0 - smoothstep(70.0, 260.0, dist);
      vec2 suv = (xz - uSplatRect.xy) * uSplatRect.z;
      vec4 sp = (suv.x > 0.0 && suv.x < 1.0 && suv.y > 0.0 && suv.y < 1.0) ? texture2D(tSplat, suv) : vec4(0.0);
      float k1 = vnoise(xz * 0.045), k2 = vnoise(xz * 0.06 + 17.0);
      vec2 gx = dFdx(xz), gy = dFdy(xz);
      // grass: colour from the aerial meadow texture, structure from the close-up grass
      vec3 macro = texture2D(tMeadow, xz / 90.0).rgb / vec3(0.0796, 0.0752, 0.0092);
      macro = mix(vec3(1.0), clamp(macro, 0.0, 3.0), 0.7);
      vec3 grassTarget = vec3(0.075, 0.12, 0.032);
      vec3 grass = grassTarget * macro;
      vec3 grassN = vec3(0, 0, 1);
      if (detail > 0.0) {
        vec3 gd = tex(tGrassD, xz / 2.6, k1, gx / 2.6, gy / 2.6).rgb / vec3(0.3208, 0.2357, 0.1017);
        grass *= mix(vec3(1.0), gd, detail * 0.85);
        grassN = mix(grassN, unpackN(tex(tGrassN, xz / 2.6, k1, gx / 2.6, gy / 2.6)), detail);
      }
      // mown stripes near the track
      grass *= 1.0 + sp.b * 0.07 * sign(sin(xz.x * 0.45 + xz.y * 0.12));
      vec3 alb = grass; vec3 n = grassN; float rough = 0.96;
      // gravel trap + worn dirt at the edge
      float wGravel = sp.r, wDirt = sp.g * (1.0 - sp.r);
      if (wGravel + wDirt > 0.002) {
        vec3 gvD = tex(tGravelD, xz / 2.2, k2, gx / 2.2, gy / 2.2).rgb * 0.62;
        vec3 gvN = mix(vec3(0, 0, 1), unpackN(tex(tGravelN, xz / 2.2, k2, gx / 2.2, gy / 2.2)), detail);
        vec3 dirt = gvD * vec3(0.62, 0.5, 0.36) * 0.75;
        alb = mix(alb, dirt, wDirt); n = mix(n, gvN, wDirt); rough = mix(rough, 0.95, wDirt);
        alb = mix(alb, gvD, wGravel); n = mix(n, gvN, wGravel); rough = mix(rough, 0.9, wGravel);
      }
      // rock on steep or high ground
      vec3 Ng = normalize(vWN);
      float slope = 1.0 - Ng.y;
      float rockW = smoothstep(0.24, 0.42, slope + (vnoise(xz * 0.02) - 0.5) * 0.18) + smoothstep(140.0, 260.0, vWorld.y) * 0.6;
      rockW = clamp(rockW, 0.0, 1.0);
      if (rockW > 0.002) {
        vec3 rkD = tex(tRockD, xz / 11.0, k2, gx / 11.0, gy / 11.0).rgb * 0.9;
        vec3 rkN = unpackN(tex(tRockN, xz / 11.0, k2, gx / 11.0, gy / 11.0));
        alb = mix(alb, rkD, rockW); n = mix(n, rkN, rockW); rough = mix(rough, 0.85, rockW);
      }
      // large-scale brightness variation so the valley floor isn't uniform
      alb *= 0.88 + 0.24 * vnoise(xz * 0.008);
      gAlbedo = alb; gRough = rough;
      mat3 tbn = cotangentFrame(Ng, vWorld, xz);
      gNormalW = normalize(tbn * normalize(n));
    `,
  }, noTile);
}

// ------------------------------------------------------------------------------------------- road
// uv = (lateral m, distance along the lap m); aLine = racing line offset (m)
export function roadMaterial(T: GroundTextures, opts: { half: number; length: number; startLine: number; gridSlots: number }, noTile: boolean): THREE.MeshStandardMaterial {
  const tiles = Math.round(opts.length / 3.2);
  return patched('road', {
    uniforms: {
      tAD: { value: T.asphaltD }, tAN: { value: T.asphaltN }, tAA: { value: T.asphaltA },
      uRoad: { value: new THREE.Vector4(opts.half, opts.length / tiles, opts.startLine, opts.gridSlots) },
    },
    vertDecl: 'attribute float aLine; varying vec2 vRUv; varying float vLine;',
    vertBody: 'vRUv = uv; vLine = aLine;',
    fragDecl: /* glsl */`uniform sampler2D tAD, tAN, tAA; uniform vec4 uRoad; varying vec2 vRUv; varying float vLine;`,
    fragSurface: /* glsl */`
      float half_ = uRoad.x, tile = uRoad.y, start = uRoad.z;
      float u = vRUv.x, v = vRUv.y;
      vec2 tuv = vec2(u / tile, v / tile);
      float k = vnoise(tuv * 0.35);
      vec3 ad = tex(tAD, tuv, k).rgb * 0.8;
      vec3 an = unpackN(tex(tAN, tuv, k));
      vec3 aa = tex(tAA, tuv, k).rgb;
      float rough = aa.g;
      // patches of newer / older asphalt
      float patchN = vnoise(vec2(u * 0.05, v * 0.02));
      ad *= 0.9 + 0.2 * patchN;
      // rubbered-in racing line: darker, a little smoother
      float rubber = exp(-pow((u - vLine) / 1.6, 2.0)) * 0.42;
      ad *= 1.0 - rubber; rough = mix(rough, rough * 0.82, rubber);
      // white edge lines
      float au = abs(u);
      float paint = step(half_ - 0.55, au) * step(au, half_ - 0.22);
      // start / finish: a white line with a checkered band behind it
      float dv = v - start;
      paint = max(paint, step(-0.25, dv) * step(dv, 0.25));
      if (dv > 0.25 && dv < 1.25) { vec2 c = floor(vec2(u, dv - 0.25) / 0.5); paint = max(paint, mod(c.x + c.y, 2.0)); }
      // grid boxes: staggered, every 8 m behind the line
      float slot = floor(-(dv + 6.0) / 8.0);
      if (slot >= 0.0 && slot < uRoad.w) {
        float side = mod(slot, 2.0) < 0.5 ? -1.0 : 1.0;
        float lv = -(dv + 6.0) - slot * 8.0 - side * 2.0;    // stagger
        float lu = u * side - 2.8;
        float bar = step(abs(lu), 1.25) * step(0.0, lv) * step(lv, 0.15);
        float leg = step(abs(abs(lu) - 1.25), 0.075) * step(0.0, lv) * step(lv, 1.2);
        paint = max(paint, max(bar, leg));
      }
      vec3 alb = mix(ad, vec3(0.62), paint * (0.85 + 0.15 * aa.r));
      rough = mix(rough, 0.55, paint);
      gAlbedo = alb; gRough = rough; gAO = mix(aa.r, 1.0, 0.5);
      vec3 Ng = normalize(vWN);
      mat3 tbn = cotangentFrame(Ng, vWorld, vRUv);
      gNormalW = normalize(tbn * normalize(mix(an, vec3(0, 0, 1), paint * 0.6)));
    `,
  }, noTile, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
}

// ------------------------------------------------------------------------------------------- curbs / shoulder
// uv = (lateral m from centre, along m); aCurb = 0 shoulder .. 1 curb
export function edgeMaterial(T: GroundTextures, length: number, noTile: boolean): THREE.MeshStandardMaterial {
  const tiles = Math.round(length / 3.2);
  return patched('edge', {
    uniforms: { tAD: { value: T.asphaltD }, tAN: { value: T.asphaltN }, tCN: { value: T.concreteN }, tCA: { value: T.concreteA }, uTile: { value: length / tiles } },
    vertDecl: 'attribute float aCurb; varying vec2 vRUv; varying float vCurb;',
    vertBody: 'vRUv = uv; vCurb = aCurb;',
    fragDecl: /* glsl */`uniform sampler2D tAD, tAN, tCN, tCA; uniform float uTile; varying vec2 vRUv; varying float vCurb;`,
    fragSurface: /* glsl */`
      float u = vRUv.x, v = vRUv.y;
      vec2 tuv = vec2(u, v) / uTile;
      float k = vnoise(tuv * 0.35);
      vec3 shoulder = tex(tAD, tuv, k).rgb * 1.6;
      vec3 sn = unpackN(tex(tAN, tuv, k));
      float stripe = step(0.5, fract(v / 3.0));
      vec3 curbCol = mix(vec3(0.6, 0.035, 0.025), vec3(0.72), stripe);
      vec3 ca = texture2D(tCA, vec2(u, v) / 1.6).rgb;
      curbCol *= 0.8 + 0.25 * ca.r;
      // dirt and rubber smears on curbs
      curbCol *= 1.0 - 0.35 * smoothstep(0.55, 0.9, vnoise(vec2(u * 2.0, v * 0.3)));
      vec3 cn = unpackN(texture2D(tCN, vec2(u, v) / 1.6));
      float c = vCurb;
      gAlbedo = mix(shoulder, curbCol, c);
      gRough = mix(0.88, 0.5 + 0.3 * ca.g, c);
      vec3 Ng = normalize(vWN);
      mat3 tbn = cotangentFrame(Ng, vWorld, vRUv);
      gNormalW = normalize(tbn * normalize(mix(sn, cn, c)));
    `,
  }, noTile, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
}

// ------------------------------------------------------------------------------------------- concrete walls
// uv = (along m, height m)
export function wallMaterial(T: GroundTextures): THREE.MeshStandardMaterial {
  return patched('wall', {
    uniforms: { tCN: { value: T.concreteN }, tCA: { value: T.concreteA } },
    vertDecl: 'varying vec2 vWUv;', vertBody: 'vWUv = uv;',
    fragDecl: 'uniform sampler2D tCN, tCA; varying vec2 vWUv;',
    fragSurface: /* glsl */`
      vec2 uv = vWUv / 1.8;
      vec3 a = texture2D(tCA, uv).rgb;
      float n = vnoise(vWUv * vec2(0.3, 2.0));
      vec3 alb = vec3(0.52, 0.51, 0.48) * (0.85 + 0.2 * a.r) * (0.92 + 0.12 * n);
      // grime near the ground and tyre marks low on the face
      alb *= mix(0.6, 1.0, smoothstep(0.0, 0.45, vWUv.y));
      alb *= 1.0 - 0.4 * smoothstep(0.7, 0.95, vnoise(vec2(vWUv.x * 0.4, 1.0))) * step(vWUv.y, 0.5);
      gAlbedo = alb; gRough = 0.8 + 0.15 * a.g; gAO = mix(a.r, 1.0, 0.4);
      vec3 Ng = normalize(vWN);
      mat3 tbn = cotangentFrame(Ng, vWorld, vWUv);
      gNormalW = normalize(tbn * normalize(unpackN(texture2D(tCN, uv))));
    `,
  }, false);
}
