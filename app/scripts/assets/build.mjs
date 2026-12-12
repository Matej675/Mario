// Asset pipeline: run after fetch_polyhaven.py (and with src/car/ prepared, see README.md).
//   node build.mjs [textures|props|env|car]...      (no argument = everything)
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, simplify, dedup, prune, textureCompress, meshopt, flatten, join } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';
import { encodeToKTX2 } from 'ktx2-encoder';
import { ktx2 } from 'ktx2-encoder/gltf-transform';
import sharp from 'sharp';
import fs from 'fs';

const HERE = new URL('.', import.meta.url).pathname;
const SRC = HERE + 'src/', PUB = HERE + '../../public/';
const want = process.argv.slice(2);
const doStep = s => !want.length || want.includes(s);
for (const d of ['textures', 'models', 'env']) fs.mkdirSync(PUB + d, { recursive: true });

const imageDecoder = async buf => { const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { data: new Uint8Array(data), width: info.width, height: info.height }; };
const kb = f => (fs.statSync(f).size / 1024).toFixed(0) + ' KB';

// ---------------------------------------------------------------- ground textures -> KTX2
// [source, output name, size of diff / nor / arm (0 = skip)]
const TEX = [
  ['clean_asphalt', 'asphalt', 2048, 1024, 1024],
  ['leafy_grass', 'grass', 1024, 1024, 0],
  ['rocky_terrain_02', 'meadow', 1024, 0, 0],
  ['gravel_floor_02', 'gravel', 1024, 1024, 0],
  ['aerial_rocks_02', 'rock', 1024, 1024, 0],
  ['concrete_floor_02', 'concrete', 0, 512, 512],
];
async function encodeTex(file, size, kind) {
  const png = await sharp(file).resize(size, size).png().toBuffer();
  const opts = kind === 'nor'
    ? { isUASTC: true, isNormalMap: true, enableRDO: true, rdoQualityLevel: 2, needSupercompression: true, generateMipmap: true, imageDecoder }
    : { isUASTC: false, qualityLevel: 230, compressionLevel: 3, generateMipmap: true, isPerceptual: kind === 'diff', isSetKTX2SRGBTransferFunc: kind === 'diff', imageDecoder };
  return encodeToKTX2(new Uint8Array(png), opts);
}
if (doStep('textures')) {
  await MeshoptEncoder.ready;
  for (const [src, name, ...sizes] of TEX) {
    for (const [i, kind] of ['diff', 'nor', 'arm'].entries()) {
      if (!sizes[i]) continue;
      const out = `${PUB}textures/${name}_${kind}.ktx2`;
      fs.writeFileSync(out, await encodeTex(`${SRC}${src}_${kind}.jpg`, sizes[i], kind));
      console.log('texture', out.split('/').pop(), kb(out));
    }
  }
}

// ---------------------------------------------------------------- environment
if (doStep('env')) {
  fs.copyFileSync(SRC + 'alps_field_1k.hdr', PUB + 'env/alps_field_1k.hdr');
  fs.copyFileSync(SRC + 'alps_field_bg.jpg', PUB + 'env/alps_field_bg.jpg');
  fs.copyFileSync(SRC + 'alps_field_meta.json', PUB + 'env/alps_field_meta.json');
  console.log('env', kb(PUB + 'env/alps_field_1k.hdr'), kb(PUB + 'env/alps_field_bg.jpg'));
}

// ---------------------------------------------------------------- props (Poly Haven models)
// [name, max texture size, simplify ratio, simplify error (fraction of the model size)]
const PROPS = [['old_tyre', 256, 0.075, 0.02], ['rock_07', 512, 0.05, 0.01], ['shrub_02', 512, 0.05, 0.03], ['flood_lights', 512, 0.12, 0.01]];
async function compressDoc(doc, maxTex, ratio, error) {
  await doc.transform(dedup(), flatten(), join(), weld());
  if (ratio < 1) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio, error }));
  await doc.transform(prune(), textureCompress({ encoder: sharp, resize: [maxTex, maxTex], targetFormat: 'png' }));
  await doc.transform(ktx2({ isUASTC: true, isNormalMap: true, enableRDO: true, rdoQualityLevel: 2, needSupercompression: true, generateMipmap: true, slots: /normal/i, imageDecoder }));
  await doc.transform(ktx2({ isUASTC: false, qualityLevel: 200, generateMipmap: true, isPerceptual: true, isSetKTX2SRGBTransferFunc: true, slots: /baseColor|emissive/i, imageDecoder }));
  await doc.transform(ktx2({ isUASTC: false, qualityLevel: 200, generateMipmap: true, isPerceptual: false, isSetKTX2SRGBTransferFunc: false, imageDecoder }));
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
}
if (doStep('props')) {
  await MeshoptSimplifier.ready; await MeshoptEncoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
  for (const [name, maxTex, ratio, error] of PROPS) {
    const doc = await io.read(`${SRC}${name}/${name}.gltf`);
    const tris = () => doc.getRoot().listMeshes().reduce((s, m) => s + m.listPrimitives().reduce((a, p) => a + (p.getIndices()?.getCount() ?? 0) / 3, 0), 0);
    const before = tris();
    await compressDoc(doc, maxTex, ratio, error);
    const out = `${PUB}models/${name}.glb`;
    await io.write(out, doc);
    console.log('prop', name, before, '->', tris(), 'tris', kb(out));
  }
}

if (doStep('car')) await import('./car.mjs');
