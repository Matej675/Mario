// Shared loaders. Models use meshopt geometry + KTX2 textures; ground textures are KTX2 too.
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

export class Assets {
  readonly ktx2: KTX2Loader;
  readonly gltf: GLTFLoader;
  private texCache = new Map<string, Promise<THREE.Texture>>();
  private progress = new Map<string, number>();
  onProgress?: (fraction: number) => void;

  /** @param base prefix for every asset path (the car preview page lives one folder down) */
  constructor(renderer: THREE.WebGLRenderer, readonly base = '') {
    this.ktx2 = new KTX2Loader().setTranscoderPath(base + 'libs/basis/').detectSupport(renderer);
    this.gltf = new GLTFLoader().setKTX2Loader(this.ktx2).setMeshoptDecoder(MeshoptDecoder);
  }

  private track(url: string, f: number): void {
    this.progress.set(url, f);
    let s = 0; for (const v of this.progress.values()) s += v;
    this.onProgress?.(s / this.progress.size);
  }

  model(url: string): Promise<GLTF> {
    this.track(url, 0);
    return this.gltf.loadAsync(this.base + url, e => e.total && this.track(url, e.loaded / e.total)).then(g => { this.track(url, 1); return g; });
  }

  /** KTX2 texture, repeat-wrapped, cached. `color` = sRGB data. */
  texture(url: string, color: boolean, anisotropy = 4): Promise<THREE.Texture> {
    let p = this.texCache.get(url);
    if (!p) {
      this.track(url, 0);
      p = this.ktx2.loadAsync(this.base + url).then(t => {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        t.anisotropy = anisotropy;
        this.track(url, 1);
        return t;
      });
      this.texCache.set(url, p);
    }
    return p;
  }

  image(url: string, color = true): Promise<THREE.Texture> {
    this.track(url, 0);
    return new THREE.TextureLoader().loadAsync(this.base + url).then(t => { t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace; this.track(url, 1); return t; });
  }

  hdr(url: string): Promise<THREE.DataTexture> {
    this.track(url, 0);
    return new HDRLoader().loadAsync(this.base + url).then(t => { this.track(url, 1); return t; });
  }

  async json<T>(url: string): Promise<T> { return (await fetch(this.base + url)).json() as Promise<T>; }
}
