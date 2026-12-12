// Image-based lighting from a Poly Haven HDRI (CC0), the visible sky backdrop, the matching sun, fog.
import * as THREE from 'three';
import { ENVIRONMENT as E } from '../../config/graphics';
import type { Assets } from '../assets/Assets';

const _r = new THREE.Vector3(), _u = new THREE.Vector3(), _p = new THREE.Vector3();
interface Meta { exposure: number; sunDir: [number, number, number]; horizon: [number, number, number]; }

export class Environment {
  readonly sunDir = new THREE.Vector3();
  readonly sun: THREE.DirectionalLight;
  private shadowHalf = 45;

  constructor(private scene: THREE.Scene, private renderer: THREE.WebGLRenderer) {
    this.sun = new THREE.DirectionalLight(E.sunColor, E.sunIntensity);
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.00025; this.sun.shadow.normalBias = 0.035;
    scene.add(this.sun, this.sun.target);
  }

  async load(assets: Assets): Promise<void> {
    const [hdr, bg, meta] = await Promise.all([assets.hdr(E.hdr), assets.image(E.backdrop), assets.json<Meta>(E.meta)]);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    this.scene.environment = pmrem.fromEquirectangular(hdr).texture;
    this.scene.environmentIntensity = E.envIntensity;
    hdr.dispose(); pmrem.dispose();

    bg.mapping = THREE.EquirectangularReflectionMapping;
    bg.generateMipmaps = false; bg.minFilter = THREE.LinearFilter;
    this.scene.background = bg;
    // the backdrop was stored as clamp(hdr·exposure); undo the exposure so it sits at real sky brightness
    const bgIntensity = E.envIntensity / meta.exposure;
    this.scene.backgroundIntensity = bgIntensity;
    this.scene.backgroundRotation.y = E.rotation;
    this.scene.environmentRotation.y = E.rotation;

    this.sunDir.set(...meta.sunDir).applyAxisAngle(new THREE.Vector3(0, 1, 0), -E.rotation).normalize();
    const fc = E.fogColor ?? meta.horizon;
    const fog = new THREE.Color(fc[0], fc[1], fc[2]).multiplyScalar(bgIntensity);
    this.scene.fog = new THREE.Fog(fog, E.fogNear, E.fogFar);
  }

  setShadows(mapSize: number, radius: number, halfSize: number): void {
    const s = this.sun.shadow;
    if (s.mapSize.x !== mapSize) { s.mapSize.set(mapSize, mapSize); s.map?.dispose(); s.map = null; }
    s.radius = radius; this.shadowHalf = halfSize;
    const c = s.camera; c.left = -halfSize; c.right = halfSize; c.top = halfSize; c.bottom = -halfSize; c.near = 1; c.far = 400; c.updateProjectionMatrix();
  }

  /** Keeps the shadowed area centred on the car, snapped to whole shadow texels (in light space) so edges don't shimmer. */
  follow(target: THREE.Vector3): void {
    const texel = (this.shadowHalf * 2) / this.sun.shadow.mapSize.x;
    const f = this.sunDir, r = _r.set(0, 1, 0).cross(f).normalize(), u = _u.copy(f).cross(r);
    const a = Math.round(target.dot(r) / texel) * texel, b = Math.round(target.dot(u) / texel) * texel, c = target.dot(f);
    const p = _p.copy(r).multiplyScalar(a).addScaledVector(u, b).addScaledVector(f, c);
    this.sun.target.position.copy(p);
    this.sun.position.copy(p).addScaledVector(f, 200);
  }
}
