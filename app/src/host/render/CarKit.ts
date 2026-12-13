// Extra 3D detail for the car's front and back, fitted to the measured shape of the body (CarSurfaces).
// The source model's nose and tail are plain painted panels, so this adds relief that catches light and
// casts shadow, in the spirit of modern mid-engine cars:
//   rear:  a light band recessed under a body-colour brow, LED bar and C-shaped hooks, mesh vents with
//          slats in the corners, a carbon bumper shelf, exhaust surrounds, diffuser with fins and a rain
//          light, a carbon wing with a third brake light;
//   front: two large side intakes and a centre grille (honeycomb, fins, frames standing proud of the
//          bumper), LED running lights, and a carbon splitter with end fences.
// Every part is plain geometry with a handful of shared materials, and all parts that share a material are
// merged into one mesh, so the whole kit costs about ten draw calls.
// Everything is in the glTF's model space: +Y up, front of the car +Z.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FRONT, REAR, type FaceGrid } from './CarSurfaces';

type V3 = THREE.Vector3;
const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** One end face of the body (front or rear), as a height field z(x, y). */
class Face {
  private readonly ny: number; private readonly nx: number;
  constructor(private readonly g: FaceGrid) { this.ny = g.z.length; this.nx = g.z[0].length; }
  get dir(): number { return this.g.dir; }
  z(x: number, y: number): number {
    const g = this.g;
    const fy = THREE.MathUtils.clamp((y - g.y0) / g.dy, 0, this.ny - 1.0001), i = Math.floor(fy), ty = fy - i;
    const fx = THREE.MathUtils.clamp(Math.abs(x) / g.dx, 0, this.nx - 1.0001), j = Math.floor(fx), tx = fx - j;
    const a = g.z[i][j] + (g.z[i][j + 1] - g.z[i][j]) * tx;
    const b = g.z[i + 1][j] + (g.z[i + 1][j + 1] - g.z[i + 1][j]) * tx;
    return a + (b - a) * ty;
  }
  /**
   * The point on the face at (x, y), pushed `off` metres outward. Outward is the face normal with its
   * vertical part removed, so ledges stand straight out of the panel and wrap round the corners.
   */
  at(x: number, y: number, off = 0): V3 {
    const e = 0.01, fx = (this.z(x + e, y) - this.z(x - e, y)) / (2 * e);
    const n = v3(-fx * this.dir, 0, this.dir).normalize();
    return v3(x, y, this.z(x, y)).addScaledVector(n, off);
  }
}

/**
 * Sweeps a closed, convex cross-section along a path: `section(t)` gives the section's corners for t in
 * [0, 1]. Each side of the section is its own strip (crisp edges, smooth along the sweep); both ends are
 * capped. Faces are wound outward from the section's centre.
 */
function sweep(n: number, section: (t: number) => V3[], uvScale = 5): THREE.BufferGeometry {
  const rings = Array.from({ length: n + 1 }, (_, i) => section(i / n));
  const k = rings[0].length;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const centre = (r: V3[]) => r.reduce((a, p) => a.add(p), v3()).multiplyScalar(1 / r.length);
  const cs = rings.map(centre);
  const along: number[] = [0];
  for (let i = 1; i <= n; i++) along.push(along[i - 1] + cs[i].distanceTo(cs[i - 1]));
  const tri = (a: number, b: number, c: number, outward: V3) => {
    const pa = v3().fromArray(pos, a * 3), pb = v3().fromArray(pos, b * 3), pc = v3().fromArray(pos, c * 3);
    const nrm = pb.sub(pa).cross(pc.sub(pa));
    if (nrm.dot(outward) >= 0) idx.push(a, b, c); else idx.push(a, c, b);
  };
  let around = 0;
  for (let e = 0; e < k; e++) {
    const base = pos.length / 3, e2 = (e + 1) % k;
    const len = rings[0][e].distanceTo(rings[0][e2]);
    for (let i = 0; i <= n; i++) {
      for (const [c, v] of [[e, around], [e2, around + len]] as const) {
        pos.push(rings[i][c].x, rings[i][c].y, rings[i][c].z); uv.push(along[i] * uvScale, v * uvScale);
      }
    }
    for (let i = 0; i < n; i++) {
      const a = base + i * 2, b = a + 1, c = a + 2, d = a + 3;
      const out = rings[i][e].clone().add(rings[i][e2]).multiplyScalar(0.5).sub(cs[i]);
      tri(a, b, c, out); tri(b, d, c, out);
    }
    around += len;
  }
  for (const [i, j] of [[0, 1], [n, n - 1]]) {   // end caps (fans), facing away from the sweep
    const base = pos.length / 3;
    for (const p of rings[i]) { pos.push(p.x, p.y, p.z); uv.push(p.x * uvScale, p.y * uvScale); }
    const out = cs[i].clone().sub(cs[j]);
    for (let c = 1; c < k - 1; c++) tri(base, base + c, base + c + 1, out);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** A thin patch lying on the face, `off` metres out (decals: LEDs, mesh backings, light housings). */
function patch(f: Face, x0: number, x1: number, y0: number, y1: number, off: number, segs = 32, uvScale = 0): THREE.BufferGeometry {
  const vertical = Math.abs(y1 - y0) > Math.abs(x1 - x0);
  const rows = vertical ? segs : 2, cols = vertical ? 2 : segs;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) {
    const u = c / cols, v = r / rows, x = x0 + (x1 - x0) * u, y = y0 + (y1 - y0) * v;
    const p = f.at(x, y, off); pos.push(p.x, p.y, p.z);
    uv.push(uvScale ? x * uvScale : u, uvScale ? y * uvScale : v);
  }
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const a = r * (cols + 1) + c, b = a + 1, d = a + cols + 1, e = d + 1;
    // wound to face out of the car: -z at the back, +z at the front (u runs along +x, v along +y)
    if (f.dir < 0) idx.push(a, d, b, b, d, e); else idx.push(a, b, d, b, e, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** A bar running along x on the face; `section` lists its corners as (y, offset out of the panel). */
function barX(f: Face, x0: number, x1: number, section: [number, number][], segs = 24): THREE.BufferGeometry {
  return sweep(segs, t => { const x = x0 + (x1 - x0) * t; return section.map(([y, o]) => f.at(x, y, o)); });
}
/** A post running up the face; `section` lists its corners as (x, offset out of the panel). */
function barY(f: Face, y0: number, y1: number, section: [number, number][], segs = 8): THREE.BufferGeometry {
  return sweep(segs, t => { const y = y0 + (y1 - y0) * t; return section.map(([x, o]) => f.at(x, y, o)); });
}
/** Rectangular box section standing `depth` out of the face. */
const box = (a0: number, a1: number, depth: number, base = 0.002): [number, number][] => [[a0, base], [a0, depth], [a1, depth], [a1, base]];

/** Closed prism from a profile in the (z, y) plane, extruded along x from x0 to x1. */
function extrudeX(profile: [number, number][], x0: number, x1: number): THREE.BufferGeometry {
  return sweep(1, t => profile.map(([z, y]) => v3(x0 + (x1 - x0) * t, y, z)));
}
const plateX = (profile: [number, number][], x: number, thick: number) => extrudeX(profile, x - thick / 2, x + thick / 2);

/** Frame round a rectangular opening: four bars standing `depth` proud, `w` wide. */
function frame(f: Face, x0: number, x1: number, y0: number, y1: number, w: number, depth: number, out: THREE.BufferGeometry[]): void {
  out.push(barX(f, x0, x1, box(y1 - w, y1, depth)), barX(f, x0, x1, box(y0, y0 + w, depth)));
  out.push(barY(f, y0 + w, y1 - w, box(x0, x0 + w, depth)), barY(f, y0 + w, y1 - w, box(x1 - w, x1, depth)));
}

function canvasTexture(size: number, draw: (g: CanvasRenderingContext2D, n: number) => void, srgb = true): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const carbonTexture = () => canvasTexture(128, (g, n) => {
  g.fillStyle = '#121416'; g.fillRect(0, 0, n, n);
  const s = 16;   // 2x2 twill
  for (let y = 0; y < n / s; y++) for (let x = 0; x < n / s; x++) {
    const horiz = ((x + y) >> 1) % 2 === 0;
    const grd = horiz ? g.createLinearGradient(x * s, y * s, x * s, y * s + s) : g.createLinearGradient(x * s, y * s, x * s + s, y * s);
    grd.addColorStop(0, '#1b1e22'); grd.addColorStop(0.5, '#2c3036'); grd.addColorStop(1, '#16181b');
    g.fillStyle = grd; g.fillRect(x * s + 0.5, y * s + 0.5, s - 1, s - 1);
  }
});

/** Hexagonal mesh: dark cells in a lighter web. The square tile holds 2 x 2 cells, so it repeats seamlessly. */
function honeycombTexture(): THREE.CanvasTexture {
  const N = 64, w = N / 2, rx = w / Math.sqrt(3), ry = N / 3;   // pointy-top hexes, rows N/2 apart
  return canvasTexture(N, g => {
    g.fillStyle = '#41464d'; g.fillRect(0, 0, N, N);
    g.fillStyle = '#030303';
    for (let row = -1; row <= 2; row++) for (let col = -1; col <= 2; col++) {
      const cx = col * w + (row & 1 ? w / 2 : 0), cy = row * N / 2;
      g.beginPath();
      for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3; g.lineTo(cx + Math.cos(a) * rx * 0.8, cy + Math.sin(a) * ry * 0.8); }
      g.closePath(); g.fill();
    }
  });
}

function badgeTexture(): THREE.CanvasTexture {
  const t = canvasTexture(512, (g) => {
    g.canvas.height = 96;
    g.font = '800 70px system-ui, "Segoe UI", Roboto, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#fff';
    g.translate(512, 0); g.scale(-1, 1);   // the patch's u runs along model +x, which is right-to-left seen from behind
    (g as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = '18px';
    g.fillText('TILT RALLY', 256, 50);
  }, false);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

export interface CarKit {
  group: THREE.Group;
  /** Tail/brake LEDs (light bar, C-hooks, third brake light, rain light). */
  lights: THREE.MeshStandardMaterial;
}

/** `paint` is the car's body-colour material, used for the sculpted frames so they follow the paint colour. */
export function buildCarKit(paint: THREE.Material): CarKit {
  const group = new THREE.Group();
  group.name = 'CarKit';
  const rear = new Face(REAR), front = new Face(FRONT);

  const carbonMat = new THREE.MeshStandardMaterial({ name: 'Carbon', map: carbonTexture(), roughness: 0.38, metalness: 0.2 });
  const gloss = new THREE.MeshStandardMaterial({ name: 'GlossBlack', color: '#050607', roughness: 0.22, metalness: 0.1, envMapIntensity: 0.6 });
  const satin = new THREE.MeshStandardMaterial({ name: 'SatinBlack', color: '#0b0c0d', roughness: 0.55, metalness: 0.2, envMapIntensity: 0.5 });
  const mesh = new THREE.MeshStandardMaterial({ name: 'Honeycomb', map: honeycombTexture(), roughness: 0.6, metalness: 0.3, envMapIntensity: 0.4,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  const lights = new THREE.MeshStandardMaterial({ name: 'RearLED', color: '#3a0504', emissive: '#ff0c04', emissiveIntensity: 2.2, roughness: 0.3 });
  const drl = new THREE.MeshStandardMaterial({ name: 'DRL', color: '#d8dde2', emissive: '#e8f2ff', emissiveIntensity: 2.4, roughness: 0.3 });
  // panels laid flat on the body are pulled toward the camera in depth too, so they never flicker against it
  const housing = gloss.clone(); housing.name = 'LightHousing'; housing.polygonOffset = true; housing.polygonOffsetFactor = -2; housing.polygonOffsetUnits = -4;
  const ti = new THREE.MeshStandardMaterial({ name: 'Titanium', color: '#9a948c', roughness: 0.32, metalness: 1, side: THREE.DoubleSide });
  const soot = new THREE.MeshStandardMaterial({ name: 'Soot', color: '#050505', roughness: 0.9, side: THREE.DoubleSide });

  const parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const add = (m: THREE.Material, ...gs: THREE.BufferGeometry[]) => { const l = parts.get(m) ?? []; l.push(...gs); parts.set(m, l); };
  const both = (fn: (s: 1 | -1) => void) => { fn(-1); fn(1); };
  const span = (s: number, a: number, b: number): [number, number] => [Math.min(s * a, s * b), Math.max(s * a, s * b)];

  // ================= REAR =================
  // --- light band: a recessed gloss-black channel under a body-colour brow, with the LED bar set back in it
  add(housing, patch(rear, -1.0, 1.0, 0.765, 0.9, 0.004, 48));
  add(paint, barX(rear, -1.0, 1.0, [[0.852, 0.002], [0.852, 0.04], [0.866, 0.05], [0.904, 0.002]], 48));   // brow
  add(gloss, barX(rear, -1.0, 1.0, [[0.76, 0.002], [0.76, 0.03], [0.774, 0.034], [0.782, 0.002]], 48));     // lower lip
  add(lights, barX(rear, -0.97, 0.97, box(0.818, 0.844, 0.02, 0.004), 48));                               // LED bar
  add(lights, barX(rear, -0.8, 0.8, box(0.788, 0.795, 0.014, 0.004), 32));                                // secondary line
  both(s => {   // C-shaped hooks dropping from the band, on a black backing
    add(housing, patch(rear, ...span(s, 0.91, 0.985), 0.625, 0.766, 0.004, 8));
    add(lights, barY(rear, 0.64, 0.762, box(...span(s, 0.935, 0.962), 0.02, 0.004)));
    add(lights, barX(rear, ...span(s, 0.8, 0.962), box(0.64, 0.654, 0.02, 0.004), 8));
  });

  // --- badge
  const badge = new THREE.Mesh(patch(rear, -0.2, 0.2, 0.655, 0.69, 0.006, 8),
    new THREE.MeshStandardMaterial({ name: 'Badge', color: '#d6d9dc', metalness: 1, roughness: 0.25, alphaMap: badgeTexture(), transparent: true,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
  badge.name = 'Badge'; badge.renderOrder = 1;
  group.add(badge);

  // --- corner vents: honeycomb behind angled slats, in a body-colour frame standing proud of the panel
  both(s => {
    const [x0, x1] = span(s, 0.52, 0.86), y0 = 0.44, y1 = 0.6;
    add(mesh, patch(rear, x0, x1, y0, y1, 0.003, 16, 24));
    const f: THREE.BufferGeometry[] = [];
    frame(rear, x0, x1, y0, y1, 0.016, 0.038, f);
    add(paint, ...f);
    for (const y of [0.478, 0.51, 0.542, 0.574]) add(gloss, barX(rear, x0 + 0.01, x1 - 0.01, [[y - 0.006, 0.004], [y + 0.004, 0.03], [y + 0.01, 0.03], [y, 0.004]], 12));
  });

  // --- bumper shelf where the paint meets the black lower bodywork
  add(carbonMat, barX(rear, -0.96, 0.96, [[0.396, 0.002], [0.396, 0.058], [0.405, 0.064], [0.422, 0.002]], 48));

  // --- diffuser: sloped carbon floor, vertical fins, rain light
  const floorY = (z: number) => THREE.MathUtils.mapLinear(z, -1.45, -1.93, 0.1, 0.165);
  add(carbonMat, extrudeX([[-1.45, floorY(-1.45)], [-1.93, floorY(-1.93)], [-1.93, floorY(-1.93) + 0.012], [-1.45, floorY(-1.45) + 0.012]], -0.95, 0.95));
  for (const x of [-0.82, -0.56, -0.15, 0.15, 0.56, 0.82]) {
    add(carbonMat, plateX([[-1.5, 0.098], [-1.96, 0.085], [-1.96, floorY(-1.93) + 0.03], [-1.5, floorY(-1.5)]], x, 0.012));
  }
  add(lights, extrudeX([[-1.925, 0.17], [-1.945, 0.17], [-1.945, 0.21], [-1.925, 0.21]], -0.05, 0.05));

  // --- exhausts: titanium tubes with sooty insides, set in gloss-black surrounds
  for (const x of [-0.36, 0.36]) {
    const y = 0.215;
    add(ti, new THREE.CylinderGeometry(0.052, 0.05, 0.2, 28, 1, true).rotateX(Math.PI / 2).translate(x, y, -1.85));
    add(soot, new THREE.CylinderGeometry(0.044, 0.044, 0.18, 28, 1, true).rotateX(Math.PI / 2).translate(x, y, -1.85));
    add(soot, new THREE.CircleGeometry(0.045, 28).translate(x, y, -1.8));
    add(ti, new THREE.RingGeometry(0.044, 0.052, 28).rotateY(Math.PI).translate(x, y, -1.95));
    const sh = new THREE.Shape(), w = 0.1, h = 0.068, r = 0.03;
    sh.moveTo(-w + r, -h); sh.lineTo(w - r, -h); sh.quadraticCurveTo(w, -h, w, -h + r); sh.lineTo(w, h - r); sh.quadraticCurveTo(w, h, w - r, h);
    sh.lineTo(-w + r, h); sh.quadraticCurveTo(-w, h, -w, h - r); sh.lineTo(-w, -h + r); sh.quadraticCurveTo(-w, -h, -w + r, -h);
    sh.holes.push(new THREE.Path().absarc(0, 0, 0.056, 0, Math.PI * 2, true));
    const zBack = rear.z(x, y) + 0.01, zFront = -1.944;
    const surround = new THREE.ExtrudeGeometry(sh, { depth: zBack - zFront, bevelEnabled: false, curveSegments: 8 });
    add(gloss, surround.translate(x, y, zFront));
  }

  // --- rear wing: cambered carbon blade on two stalks, end plates, Gurney flap, third brake light
  const aoa = THREE.MathUtils.degToRad(9);
  const chord = 0.32, lead = -1.6, top = 1.2;
  const prof: [number, number][] = [];
  for (let i = 0; i <= 12; i++) { const t = i / 12; prof.push([lead - t * chord, top + Math.sin(Math.PI * t) * 0.018 + t * chord * Math.tan(aoa)]); }
  for (let i = 11; i >= 1; i--) { const t = i / 12; prof.push([lead - t * chord, top - 0.016 * Math.sin(Math.PI * Math.min(1, t * 1.4)) + t * chord * Math.tan(aoa) - 0.004]); }
  // the airfoil is not convex: build it as an extrusion (triangulated caps) rather than a swept section
  const wingShape = new THREE.Shape(prof.map(([z, y]) => new THREE.Vector2(z, y)));
  const wing = new THREE.ExtrudeGeometry(wingShape, { depth: 1.72, bevelEnabled: false });
  wing.applyMatrix4(new THREE.Matrix4().makeBasis(v3(0, 0, 1), v3(0, 1, 0), v3(1, 0, 0))).translate(-0.86, 0, 0);
  const wuv = wing.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < wuv.count; i++) wuv.setXY(i, wuv.getX(i) * 5, wuv.getY(i) * 5);
  add(carbonMat, wing);
  const te = top + chord * Math.tan(aoa);
  add(gloss, extrudeX([[lead - chord, te], [lead - chord - 0.006, te], [lead - chord - 0.006, te + 0.03], [lead - chord, te + 0.03]], -0.86, 0.86));
  add(lights, extrudeX([[lead - chord - 0.007, te + 0.004], [lead - chord - 0.011, te + 0.004], [lead - chord - 0.011, te + 0.022], [lead - chord - 0.007, te + 0.022]], -0.3, 0.3));
  both(s => {
    add(carbonMat, plateX([[-1.56, top - 0.07], [-1.98, te - 0.06], [-1.98, te + 0.08], [-1.62, top + 0.06]], s * 0.866, 0.012));
    add(gloss, plateX([[-1.66, 0.93], [-1.8, 0.89], [-1.84, top + 0.02], [-1.7, top - 0.005]], s * 0.42, 0.016));   // stalk from the deck
  });

  // ================= FRONT =================
  // --- side intakes: honeycomb, two blades, a running light under a body-colour brow
  both(s => {
    const [x0, x1] = span(s, 0.4, 0.84), y0 = 0.19, y1 = 0.405;
    add(mesh, patch(front, x0, x1, y0, y1, 0.003, 16, 24));
    add(paint, barX(front, x0, x1, [[y1 - 0.02, 0.002], [y1 - 0.02, 0.042], [y1 - 0.008, 0.05], [y1 + 0.01, 0.002]], 16));   // brow
    add(paint, barX(front, x0, x1, box(y0, y0 + 0.014, 0.03), 16));
    add(paint, barY(front, y0 + 0.014, y1 - 0.02, box(...span(s, 0.4, 0.418), 0.036)));
    add(paint, barY(front, y0 + 0.014, y1 - 0.02, box(...span(s, 0.822, 0.84), 0.036)));
    add(drl, barX(front, ...span(s, 0.43, 0.81), box(0.371, 0.379, 0.03, 0.004), 12));
    for (const y of [0.255, 0.315]) add(satin, barX(front, x0 + 0.018, x1 - 0.018, [[y - 0.008, 0.004], [y + 0.002, 0.032], [y + 0.008, 0.032], [y, 0.004]], 12));
  });

  // --- air curtains: slim vertical slots at the bumper corners, each behind a body-colour fin
  both(s => {
    add(satin, patch(front, ...span(s, 0.875, 0.935), 0.2, 0.42, 0.003, 8));
    add(paint, barY(front, 0.2, 0.42, box(...span(s, 0.875, 0.887), 0.026)));
    add(paint, barX(front, ...span(s, 0.875, 0.935), [[0.41, 0.002], [0.41, 0.022], [0.425, 0.002]], 4));
  });

  // --- centre grille
  add(mesh, patch(front, -0.31, 0.31, 0.19, 0.33, 0.003, 16, 24));
  { const f: THREE.BufferGeometry[] = []; frame(front, -0.31, 0.31, 0.19, 0.33, 0.012, 0.026, f); add(gloss, ...f); }
  for (const y of [0.235, 0.28]) add(satin, barX(front, -0.296, 0.296, [[y - 0.006, 0.004], [y + 0.002, 0.022], [y + 0.007, 0.022], [y, 0.004]], 12));

  // --- splitter: carbon blade under the nose, with end fences
  const splitterZ = (x: number) => front.z(x, 0.16);
  add(carbonMat, sweep(48, t => {
    const x = -0.9 + 1.8 * t, z = splitterZ(x);
    return [v3(x, 0.104, z - 0.26), v3(x, 0.104, z + 0.07), v3(x, 0.112, z + 0.078), v3(x, 0.122, z + 0.07), v3(x, 0.122, z - 0.26)];
  }));
  both(s => {
    const x = s * 0.89, z = splitterZ(x);
    add(carbonMat, plateX([[z - 0.12, 0.12], [z + 0.07, 0.12], [z + 0.02, 0.2], [z - 0.12, 0.2]], x, 0.01));
  });

  // one mesh per material
  for (const [mat, gs] of parts) {
    const merged = mergeGeometries(gs.map(g => {
      const ng = g.index ? g.toNonIndexed() : g;
      for (const k of Object.keys(ng.attributes)) if (!['position', 'normal', 'uv'].includes(k)) ng.deleteAttribute(k);
      if (!ng.getAttribute('normal')) ng.computeVertexNormals();
      return ng;
    }));
    const m = new THREE.Mesh(merged, mat);
    m.name = 'Kit' + (mat.name || 'Paint');
    group.add(m);
  }
  group.traverse(o => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { group, lights };
}
