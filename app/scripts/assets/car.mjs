// Builds app/public/models/car.glb from the Khronos CarConcept sample (CC-BY 4.0).
// - removes the Khronos logos (licence plate / emissive texture, tyre sidewall text)
// - decimates the heaviest meshes, caps textures at 1024 px
// - KTX2 textures (UASTC normals, ETC1S the rest) and meshopt geometry compression
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, simplifyPrimitive, dedup, prune, textureCompress, meshopt, getBounds } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';
import { ktx2 } from 'ktx2-encoder/gltf-transform';
import sharp from 'sharp';
import fs from 'fs';

const HERE = new URL('.', import.meta.url).pathname;
const src = HERE + 'src/car/CarConcept.glb', out = HERE + '../../public/models/car.glb';
const TEX = HERE + 'car-tex/';   // hand-made replacements (plate, cleaned tyre sidewalls), kept in git
await MeshoptSimplifier.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(src);
const root = doc.getRoot();
const texs = root.listTextures();
const logo = texs[3], side = texs[10], sideN = texs[11];

// --- logos
for (const m of root.listMaterials()) if (m.getEmissiveTexture() === logo) m.setEmissiveTexture(null);
const plate = doc.createTexture('plate').setMimeType('image/png').setImage(fs.readFileSync(TEX + 'plate.png'));
root.listMaterials().find(m => m.getName() === 'License').setBaseColorTexture(plate);
logo.dispose();
side.setImage(fs.readFileSync(TEX + 't10_clean.png'));
sideN.setImage(fs.readFileSync(TEX + 't11_clean.png'));

// --- geometry: weld, then simplify only the heavy parts
const tri = () => root.listMeshes().reduce((s, m) => s + m.listPrimitives().reduce((a, p) => a + (p.getIndices()?.getCount() ?? 0) / 3, 0), 0);
console.log('tris before', tri());
await doc.transform(weld());
// Only hidden or very dense parts are simplified; the body shell, lights and cockpit keep full detail
// (the car is seen from behind all race long, and from the driver's seat in the cockpit camera).
const heavy = [[/Wipers|BrakePad|SeatsFrame|InteriorCage|InteriorPillar|HoodInterior|InteriorRear|Interior.*Door|Axles|Engine/, 0.35],
               [/Rim/, 0.55]];
for (const n of root.listNodes()) {
  const mesh = n.getMesh(); if (!mesh) continue;
  const name = n.getName() + ' ' + mesh.getName();
  const rule = heavy.find(([re]) => re.test(name)); if (!rule) continue;
  for (const prim of mesh.listPrimitives()) simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio: rule[1], error: 0.0008, lockBorder: true });
}
console.log('tris after', tri());

// --- textures
await doc.transform(dedup(), prune(), textureCompress({ encoder: sharp, resize: [2048, 2048], targetFormat: 'png' }));
const imageDecoder = async buf => { const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { data: new Uint8Array(data), width: info.width, height: info.height }; };
await doc.transform(ktx2({ isUASTC: true, isNormalMap: true, needSupercompression: true, generateMipmap: true, slots: /normal/i, imageDecoder }));
await doc.transform(ktx2({ isUASTC: false, qualityLevel: 200, compressionLevel: 2, generateMipmap: true, isPerceptual: true, isSetKTX2SRGBTransferFunc: true, slots: /baseColor|emissive/i, imageDecoder }));
await doc.transform(ktx2({ isUASTC: false, qualityLevel: 200, compressionLevel: 2, generateMipmap: true, isPerceptual: false, isSetKTX2SRGBTransferFunc: false, imageDecoder }));

// --- geometry compression (the game converts dentable meshes back to float on load)
await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 16, quantizeNormal: 10, quantizeTexcoord: 14 }));
const b = getBounds(root.listScenes()[0]);
console.log('bounds', b.min.map(v => v.toFixed(3)), b.max.map(v => v.toFixed(3)));
for (const n of root.listNodes()) if (/^Wheel(Front|Rear)[LR]$/.test(n.getName())) console.log(n.getName(), n.getWorldTranslation().map(v => v.toFixed(3)));
await io.write(out, doc);
console.log('size', (fs.statSync(out).size / 1024 / 1024).toFixed(2), 'MB');
