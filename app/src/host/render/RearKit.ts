// Extra detail for the back of the car, which is what the player looks at all race. The source model's
// rear is a plain painted panel (its tail lights sit on top of the deck, invisible from behind), so this
// adds, fitted to the measured shape of that panel:
//   LED light bar with C-shaped ends in a gloss-black band, a badge, a carbon diffuser with fins and an
//   F1-style rain light, twin titanium exhausts, and a carbon wing with a third brake light.
// Everything is in the glTF's model space: +Y up, front of the car +Z, so the rear face is at z ≈ -1.94.
import * as THREE from 'three';

// Rear face depth (model z) measured by raycasting the body on a 4 cm × 2 cm grid: rows are heights
// 0.4..0.92 m, columns |x| 0..1.08 m.
const Y0 = 0.4, DY = 0.02, NY = 27, DX = 0.04, NX = 28;
const ZS: number[][] = [
  [-1.9324, -1.9324, -1.9322, -1.9318, -1.9311, -1.9306, -1.9296, -1.9283, -1.9266, -1.9246, -1.9223, -1.9198, -1.9170, -1.9136, -1.9098, -1.9053, -1.9002, -1.8945, -1.8884, -1.8820, -1.8753, -1.8676, -1.8588, -1.8501, -1.8425, -1.8361, -1.8246, -1.7624],
  [-1.9351, -1.9350, -1.9348, -1.9345, -1.9339, -1.9331, -1.9320, -1.9307, -1.9290, -1.9271, -1.9248, -1.9223, -1.9195, -1.9160, -1.9122, -1.9077, -1.9025, -1.8966, -1.8904, -1.8840, -1.8771, -1.8692, -1.8603, -1.8515, -1.8438, -1.8375, -1.8277, -1.7646],
  [-1.9371, -1.9370, -1.9369, -1.9366, -1.9360, -1.9352, -1.9341, -1.9327, -1.9311, -1.9292, -1.9269, -1.9243, -1.9215, -1.9180, -1.9141, -1.9096, -1.9042, -1.8983, -1.8920, -1.8854, -1.8784, -1.8703, -1.8613, -1.8521, -1.8442, -1.8377, -1.8291, -1.7662],
  [-1.9387, -1.9386, -1.9382, -1.9380, -1.9376, -1.9368, -1.9357, -1.9343, -1.9327, -1.9308, -1.9284, -1.9258, -1.9229, -1.9194, -1.9154, -1.9108, -1.9054, -1.8993, -1.8929, -1.8864, -1.8790, -1.8710, -1.8614, -1.8525, -1.8445, -1.8377, -1.8299, -1.7670],
  [-1.9396, -1.9396, -1.9394, -1.9390, -1.9385, -1.9377, -1.9365, -1.9352, -1.9335, -1.9315, -1.9292, -1.9265, -1.9236, -1.9200, -1.9160, -1.9113, -1.9059, -1.8998, -1.8933, -1.8866, -1.8795, -1.8709, -1.8611, -1.8518, -1.8435, -1.8365, -1.8290, -1.7672],
  [-1.9401, -1.9400, -1.9396, -1.9395, -1.9390, -1.9381, -1.9370, -1.9356, -1.9339, -1.9320, -1.9296, -1.9269, -1.9239, -1.9203, -1.9162, -1.9114, -1.9060, -1.8998, -1.8934, -1.8865, -1.8790, -1.8705, -1.8609, -1.8512, -1.8425, -1.8353, -1.8277, -1.7668],
  [-1.9402, -1.9401, -1.9399, -1.9395, -1.9390, -1.9382, -1.9371, -1.9357, -1.9339, -1.9320, -1.9296, -1.9268, -1.9239, -1.9202, -1.9161, -1.9112, -1.9056, -1.8994, -1.8928, -1.8860, -1.8786, -1.8697, -1.8596, -1.8495, -1.8405, -1.8326, -1.8249, -1.7654],
  [-1.9397, -1.9397, -1.9394, -1.9392, -1.9387, -1.9378, -1.9366, -1.9352, -1.9334, -1.9314, -1.9290, -1.9263, -1.9232, -1.9196, -1.9154, -1.9106, -1.9050, -1.8987, -1.8920, -1.8849, -1.8771, -1.8682, -1.8579, -1.8475, -1.8380, -1.8299, -1.8222, -1.7640],
  [-1.9389, -1.9389, -1.9386, -1.9382, -1.9377, -1.9368, -1.9357, -1.9342, -1.9325, -1.9304, -1.9280, -1.9252, -1.9222, -1.9185, -1.9142, -1.9093, -1.9035, -1.8971, -1.8904, -1.8834, -1.8757, -1.8667, -1.8562, -1.8455, -1.8354, -1.8265, -1.8182, -1.7609],
  [-1.9377, -1.9376, -1.9374, -1.9370, -1.9365, -1.9356, -1.9345, -1.9330, -1.9313, -1.9292, -1.9268, -1.9240, -1.9209, -1.9172, -1.9128, -1.9078, -1.9020, -1.8955, -1.8887, -1.8815, -1.8734, -1.8641, -1.8532, -1.8421, -1.8314, -1.8220, -1.8133, -1.7579],
  [-1.9358, -1.9358, -1.9355, -1.9351, -1.9345, -1.9336, -1.9325, -1.9310, -1.9292, -1.9271, -1.9247, -1.9218, -1.9187, -1.9150, -1.9106, -1.9055, -1.8996, -1.8931, -1.8862, -1.8790, -1.8708, -1.8612, -1.8501, -1.8387, -1.8274, -1.8177, -1.8085, -1.7536],
  [-1.9339, -1.9338, -1.9336, -1.9332, -1.9325, -1.9316, -1.9304, -1.9289, -1.9271, -1.9250, -1.9225, -1.9197, -1.9165, -1.9128, -1.9083, -1.9032, -1.8973, -1.8907, -1.8838, -1.8764, -1.8679, -1.8579, -1.8465, -1.8344, -1.8227, -1.8120, -1.8021, -1.7484],
  [-1.9309, -1.9308, -1.9306, -1.9302, -1.9295, -1.9286, -1.9274, -1.9259, -1.9240, -1.9219, -1.9194, -1.9165, -1.9133, -1.9096, -1.9050, -1.8998, -1.8937, -1.8871, -1.8801, -1.8726, -1.8636, -1.8535, -1.8416, -1.8292, -1.8168, -1.8058, -1.7954, -1.7437],
  [-1.9279, -1.9278, -1.9275, -1.9271, -1.9264, -1.9255, -1.9242, -1.9227, -1.9208, -1.9187, -1.9162, -1.9133, -1.9100, -1.9062, -1.9016, -1.8963, -1.8902, -1.8835, -1.8764, -1.8687, -1.8595, -1.8488, -1.8367, -1.8239, -1.8113, -1.7997, -1.7886, -1.7363],
  [-1.9240, -1.9239, -1.9237, -1.9232, -1.9226, -1.9216, -1.9204, -1.9188, -1.9168, -1.9146, -1.9120, -1.9091, -1.9058, -1.9020, -1.8973, -1.8919, -1.8857, -1.8790, -1.8718, -1.8636, -1.8538, -1.8428, -1.8301, -1.8167, -1.8035, -1.7912, -1.7797, -1.7294],
  [-1.9195, -1.9194, -1.9191, -1.9187, -1.9180, -1.9170, -1.9157, -1.9140, -1.9121, -1.9099, -1.9073, -1.9043, -1.9010, -1.8972, -1.8924, -1.8868, -1.8806, -1.8738, -1.8665, -1.8579, -1.8474, -1.8359, -1.8228, -1.8091, -1.7954, -1.7828, -1.7708, -1.7211],
  [-1.9149, -1.9148, -1.9146, -1.9141, -1.9134, -1.9124, -1.9110, -1.9093, -1.9073, -1.9049, -1.9021, -1.8990, -1.8955, -1.8916, -1.8868, -1.8812, -1.8749, -1.8681, -1.8608, -1.8521, -1.8411, -1.8287, -1.8147, -1.8003, -1.7862, -1.7731, -1.7608, -1.7110],
  [-1.9080, -1.9079, -1.9076, -1.9072, -1.9065, -1.9056, -1.9043, -1.9025, -1.9000, -1.8979, -1.8952, -1.8921, -1.8886, -1.8847, -1.8797, -1.8740, -1.8676, -1.8607, -1.8528, -1.8431, -1.8308, -1.8181, -1.8040, -1.7893, -1.7749, -1.7615, -1.7489, -1.7010],
  [-1.9010, -1.9009, -1.9006, -1.9002, -1.8996, -1.8987, -1.8973, -1.8951, -1.8929, -1.8910, -1.8882, -1.8848, -1.8812, -1.8772, -1.8722, -1.8665, -1.8602, -1.8532, -1.8449, -1.8344, -1.8209, -1.8073, -1.7932, -1.7776, -1.7629, -1.7494, -1.7371, -1.6866],
  [-1.8921, -1.8920, -1.8917, -1.8913, -1.8906, -1.8899, -1.8890, -1.8878, -1.8848, -1.8815, -1.8783, -1.8749, -1.8714, -1.8673, -1.8623, -1.8563, -1.8499, -1.8426, -1.8344, -1.8245, -1.8111, -1.7955, -1.7784, -1.7624, -1.7473, -1.7334, -1.7209, -1.6725],
  [-1.8802, -1.8801, -1.8798, -1.8793, -1.8787, -1.8779, -1.8768, -1.8751, -1.8738, -1.8713, -1.8677, -1.8641, -1.8605, -1.8564, -1.8515, -1.8457, -1.8394, -1.8317, -1.8221, -1.8112, -1.7967, -1.7791, -1.7626, -1.7457, -1.7299, -1.7163, -1.7047, -1.6536],
  [-1.8683, -1.8682, -1.8679, -1.8675, -1.8669, -1.8660, -1.8646, -1.8614, -1.8611, -1.8579, -1.8546, -1.8513, -1.8479, -1.8438, -1.8387, -1.8326, -1.8263, -1.8184, -1.8100, -1.7972, -1.7804, -1.7614, -1.7433, -1.7256, -1.7094, -1.6948, -1.6829, -1.6338],
  [-1.8514, -1.8513, -1.8509, -1.8504, -1.8498, -1.8491, -1.8483, -1.8473, -1.8446, -1.8423, -1.8393, -1.8363, -1.8328, -1.8288, -1.8240, -1.8185, -1.8117, -1.8037, -1.7932, -1.7796, -1.7622, -1.7415, -1.7218, -1.7021, -1.6840, -1.6693, -1.6590, -1.6062],
  [-1.8343, -1.8342, -1.8338, -1.8333, -1.8326, -1.8318, -1.8306, -1.8292, -1.8272, -1.8248, -1.8218, -1.8187, -1.8153, -1.8116, -1.8074, -1.8025, -1.7957, -1.7870, -1.7756, -1.7603, -1.7400, -1.7189, -1.6964, -1.6760, -1.6553, -1.6396, -1.6294, -1.5737],
  [-1.8154, -1.8152, -1.8149, -1.8144, -1.8137, -1.8129, -1.8119, -1.8107, -1.8086, -1.8019, -1.7941, -1.7919, -1.7900, -1.7879, -1.7860, -1.7831, -1.7781, -1.7689, -1.7559, -1.7390, -1.7178, -1.6939, -1.6696, -1.6448, -1.6218, -1.6029, -1.5915, -1.5308],
  [-1.7959, -1.7957, -1.7954, -1.7949, -1.7943, -1.7935, -1.7925, -1.7906, -1.7892, -1.7704, -1.7570, -1.7534, -1.7503, -1.7477, -1.7456, -1.7443, -1.7590, -1.7494, -1.7351, -1.7152, -1.6899, -1.6648, -1.6372, -1.6093, -1.5806, -1.5558, -1.5435, -1.4655],
  [-1.7728, -1.7726, -1.7723, -1.7718, -1.7712, -1.7703, -1.7693, -1.7680, -1.7666, -1.7257, -1.7091, -1.7051, -1.7014, -1.6983, -1.6955, -1.6992, -1.7357, -1.7289, -1.7115, -1.6878, -1.6612, -1.6314, -1.6008, -1.5679, -1.5308, -1.4961, -1.4777, -1.4593],
];

function seg(v: number, n: number): [number, number] {
  const f = THREE.MathUtils.clamp(v, 0, n - 1.0001), i = Math.floor(f);
  return [i, f - i];
}
/** Depth of the rear panel at (x, y), model space. */
export function rearZ(x: number, y: number): number {
  const [i, ty] = seg((y - Y0) / DY, NY), [j, tx] = seg(Math.abs(x) / DX, NX);
  const a = ZS[i][j] + (ZS[i][j + 1] - ZS[i][j]) * tx;
  const b = ZS[i + 1][j] + (ZS[i + 1][j + 1] - ZS[i + 1][j]) * tx;
  return a + (b - a) * ty;
}

/**
 * A strip lying on the rear panel: x from x0 to x1 (or a vertical one, see `vertical`), between heights
 * y0 and y1, lifted `lift` metres off the surface.
 */
function panelStrip(x0: number, x1: number, y0: number, y1: number, lift: number, segs = 48, vertical = false): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const rows = vertical ? segs : 2, cols = vertical ? 2 : segs;
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) {
    const u = c / cols, v = r / rows;
    const x = x0 + (x1 - x0) * u, y = y0 + (y1 - y0) * v;
    pos.push(x, y, rearZ(x, y) - lift); uv.push(u, v);
  }
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const a = r * (cols + 1) + c, b = a + 1, d = a + cols + 1, e = d + 1;
    idx.push(a, d, b, b, d, e);   // facing -z (out of the back of the car)
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** Closed prism from a 2D profile in the (z, y) plane, extruded along x from x0 to x1. */
function extrudeX(profile: [number, number][], x0: number, x1: number): THREE.BufferGeometry {
  const shape = new THREE.Shape(profile.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: x1 - x0, bevelEnabled: false });
  // shape is in (x=z, y=y), extruded along +z: rotate so the extrusion runs along +x
  g.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0)));
  g.translate(x0, 0, 0);
  g.computeVertexNormals();
  return g;
}

/** Thin plate in the (z, y) plane at x (fins, end plates, wing stalks). */
function plateX(profile: [number, number][], x: number, thick: number): THREE.BufferGeometry {
  return extrudeX(profile, x - thick / 2, x + thick / 2);
}

function carbonTexture(): THREE.CanvasTexture {
  const n = 128, c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d')!;
  g.fillStyle = '#121416'; g.fillRect(0, 0, n, n);
  const s = 16;   // 2x2 twill
  for (let y = 0; y < n / s; y++) for (let x = 0; x < n / s; x++) {
    const horiz = ((x + y) >> 1) % 2 === 0;
    const grd = horiz ? g.createLinearGradient(x * s, y * s, x * s, y * s + s) : g.createLinearGradient(x * s, y * s, x * s + s, y * s);
    grd.addColorStop(0, '#1b1e22'); grd.addColorStop(0.5, '#2c3036'); grd.addColorStop(1, '#16181b');
    g.fillStyle = grd; g.fillRect(x * s + 0.5, y * s + 0.5, s - 1, s - 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

function badgeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 512; c.height = 96;
  const g = c.getContext('2d')!;
  g.font = '800 70px system-ui, "Segoe UI", Roboto, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#fff';
  g.translate(512, 0); g.scale(-1, 1);   // the strip's u runs along model +x, which is right-to-left seen from behind
  (g as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = '18px';
  g.fillText('TILT RALLY', 256, 50);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 4;
  return t;
}

export interface RearKit {
  group: THREE.Group;
  /** Tail/brake LEDs (light bar, C-hooks, third brake light, rain light). */
  lights: THREE.MeshStandardMaterial;
}

export function buildRearKit(): RearKit {
  const group = new THREE.Group();
  group.name = 'RearKit';
  const carbon = carbonTexture();
  const carbonMat = new THREE.MeshStandardMaterial({ name: 'Carbon', map: carbon, color: '#ffffff', roughness: 0.38, metalness: 0.2, side: THREE.DoubleSide });
  const gloss = new THREE.MeshStandardMaterial({ name: 'GlossBlack', color: '#050607', roughness: 0.22, metalness: 0.1, envMapIntensity: 0.6 });
  const lights = new THREE.MeshStandardMaterial({ name: 'RearLED', color: '#3a0504', emissive: '#ff0c04', emissiveIntensity: 2.2, roughness: 0.3,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
  // decals on the panel are pulled toward the camera in depth too, so they never flicker against it
  const housing = gloss.clone(); housing.polygonOffset = true; housing.polygonOffsetFactor = -2; housing.polygonOffsetUnits = -4;
  const ti = new THREE.MeshStandardMaterial({ name: 'Titanium', color: '#9a948c', roughness: 0.32, metalness: 1, side: THREE.DoubleSide });
  const soot = new THREE.MeshStandardMaterial({ name: 'Soot', color: '#050505', roughness: 0.9, side: THREE.DoubleSide });
  const add = (g: THREE.BufferGeometry, m: THREE.Material, name: string) => { const mesh = new THREE.Mesh(g, m); mesh.name = name; group.add(mesh); return mesh; };

  // --- light band: gloss-black housing, full-width LED bar, C-shaped ends, thin secondary line
  add(panelStrip(-1.0, 1.0, 0.765, 0.895, 0.007), housing, 'LightHousing');
  add(panelStrip(-0.97, 0.97, 0.818, 0.846, 0.013), lights, 'LightBar');
  add(panelStrip(-0.8, 0.8, 0.787, 0.795, 0.013), lights, 'LightLine');
  for (const s of [-1, 1]) {
    const x0 = s * 0.935, x1 = s * 0.965;
    add(panelStrip(Math.min(x0, x1), Math.max(x0, x1), 0.64, 0.846, 0.013, 16, true), lights, 'LightHook');
    add(panelStrip(Math.min(s * 0.80, s * 0.965), Math.max(s * 0.80, s * 0.965), 0.64, 0.656, 0.013, 16), lights, 'LightHookBase');
  }

  // --- badge
  const badge = add(panelStrip(-0.2, 0.2, 0.655, 0.69, 0.006, 8),
    new THREE.MeshStandardMaterial({ name: 'Badge', color: '#d6d9dc', metalness: 1, roughness: 0.25, alphaMap: badgeTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }), 'Badge');
  badge.renderOrder = 1;

  // --- diffuser: sloped carbon floor, vertical fins, rain light
  const floorY = (z: number) => THREE.MathUtils.mapLinear(z, -1.45, -1.93, 0.1, 0.165);
  const floorProfile: [number, number][] = [[-1.45, floorY(-1.45)], [-1.93, floorY(-1.93)], [-1.93, floorY(-1.93) + 0.012], [-1.45, floorY(-1.45) + 0.012]];
  add(extrudeX(floorProfile, -0.95, 0.95), carbonMat, 'DiffuserFloor');
  for (const x of [-0.82, -0.56, -0.15, 0.15, 0.56, 0.82]) {
    add(plateX([[-1.5, 0.098], [-1.96, 0.085], [-1.96, floorY(-1.93) + 0.03], [-1.5, floorY(-1.5)]], x, 0.012), carbonMat, 'DiffuserFin');
  }
  add(extrudeX([[-1.925, 0.17], [-1.945, 0.17], [-1.945, 0.21], [-1.925, 0.21]], -0.05, 0.05), lights, 'RainLight');

  // --- exhausts: titanium tubes with sooty insides
  for (const x of [-0.36, 0.36]) {
    const tube = new THREE.CylinderGeometry(0.052, 0.05, 0.2, 28, 1, true).rotateX(Math.PI / 2);
    add(tube.clone().translate(x, 0.215, -1.85), ti, 'Exhaust');
    add(new THREE.CylinderGeometry(0.044, 0.044, 0.18, 28, 1, true).rotateX(Math.PI / 2).translate(x, 0.215, -1.85), soot, 'ExhaustInner');
    add(new THREE.CircleGeometry(0.045, 28).translate(x, 0.215, -1.8), soot, 'ExhaustBack');
    add(new THREE.RingGeometry(0.044, 0.052, 28).rotateY(Math.PI).translate(x, 0.215, -1.95), ti, 'ExhaustLip');
  }

  // --- rear wing: cambered carbon blade on two stalks, end plates, Gurney flap, third brake light
  const aoa = THREE.MathUtils.degToRad(9);
  const chord = 0.32, lead = -1.6, top = 1.2;
  const prof: [number, number][] = [];
  for (let i = 0; i <= 12; i++) {   // upper surface, leading -> trailing
    const t = i / 12, z = lead - t * chord;
    prof.push([z, top + Math.sin(Math.PI * t) * 0.018 + t * chord * Math.tan(aoa)]);
  }
  for (let i = 12; i >= 0; i--) {   // lower surface back to the leading edge
    const t = i / 12, z = lead - t * chord;
    prof.push([z, top - 0.016 * Math.sin(Math.PI * Math.min(1, t * 1.4)) + t * chord * Math.tan(aoa) - 0.004]);
  }
  add(extrudeX(prof, -0.86, 0.86), carbonMat, 'Wing');
  const te = top + chord * Math.tan(aoa);
  add(extrudeX([[lead - chord, te], [lead - chord - 0.006, te], [lead - chord - 0.006, te + 0.03], [lead - chord, te + 0.03]], -0.86, 0.86), gloss, 'GurneyFlap');
  add(extrudeX([[lead - chord - 0.007, te + 0.004], [lead - chord - 0.011, te + 0.004], [lead - chord - 0.011, te + 0.022], [lead - chord - 0.007, te + 0.022]], -0.3, 0.3), lights, 'ThirdBrakeLight');
  for (const s of [-1, 1]) {
    add(plateX([[-1.56, top - 0.07], [-1.98, te - 0.06], [-1.98, te + 0.08], [-1.62, top + 0.06]], s * 0.866, 0.012), carbonMat, 'WingEndplate');
    // stalk: from the deck (~0.95 m at z -1.72) up to the blade
    add(plateX([[-1.66, 0.93], [-1.8, 0.89], [-1.84, top + 0.02], [-1.7, top - 0.005]], s * 0.42, 0.016), gloss, 'WingStalk');
  }

  group.traverse(o => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { group, lights };
}
