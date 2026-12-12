#!/usr/bin/env python3
"""Downloads the Poly Haven (CC0) sources into ./src and prepares the HDRI backdrop.
Needs: numpy, opencv-python-headless.  Run from anywhere:  python3 app/scripts/assets/fetch_polyhaven.py"""
import json, os, urllib.request
import numpy as np, cv2

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, 'src'); os.makedirs(SRC, exist_ok=True)
UA = {'User-Agent': 'tilt-rally-asset-script/1.0'}
def fetch(url): return urllib.request.urlopen(urllib.request.Request(url, headers=UA))
def files(a): return json.load(fetch(f'https://api.polyhaven.com/files/{a}'))
def get(url, path):
    if not os.path.exists(path):
        with fetch(url) as r, open(path, 'wb') as f: f.write(r.read())

TEXTURES = {'clean_asphalt': '2k', 'leafy_grass': '1k', 'rocky_terrain_02': '2k', 'gravel_floor_02': '1k',
            'aerial_rocks_02': '2k', 'concrete_floor_02': '1k'}
MODELS = ['concrete_road_barrier', 'old_tyre', 'rock_07', 'shrub_02', 'flood_lights']
HDRI = 'alps_field'

for a, res in TEXTURES.items():
    f = files(a)
    for key, name in [('Diffuse', 'diff'), ('nor_gl', 'nor'), ('arm', 'arm')]:
        get(f[key][res]['jpg']['url'], f'{SRC}/{a}_{name}.jpg')
h = files(HDRI)['hdri']
for r in ['1k', '4k']: get(h[r]['hdr']['url'], f'{SRC}/{HDRI}_{r}.hdr')
for m in MODELS:
    g = files(m)['gltf']['1k']['gltf']
    os.makedirs(f'{SRC}/{m}', exist_ok=True)
    get(g['url'], f'{SRC}/{m}/{m}.gltf')
    for rel, inc in g['include'].items():
        os.makedirs(os.path.dirname(f'{SRC}/{m}/{rel}'), exist_ok=True); get(inc['url'], f'{SRC}/{m}/{rel}')

# --- HDRI: sun direction (three.js equirect convention) + an LDR 4k backdrop for the visible sky
lumw = np.array([0.2126, 0.7152, 0.0722])
h1 = cv2.imread(f'{SRC}/{HDRI}_1k.hdr', cv2.IMREAD_UNCHANGED)[:, :, ::-1]
H, W, _ = h1.shape
y, x = np.unravel_index(np.argmax(h1 @ lumw), (H, W))
u, v = (x + .5) / W, 1 - (y + .5) / H
phi, theta = (u - .5) * 2 * np.pi, (v - .5) * np.pi
sun = [float(np.cos(theta) * np.cos(phi)), float(np.sin(theta)), float(np.cos(theta) * np.sin(phi))]
h4 = cv2.imread(f'{SRC}/{HDRI}_4k.hdr', cv2.IMREAD_UNCHANGED)[:, :, ::-1]
exposure = 0.42 / float(np.median(h4[:h4.shape[0] // 2] @ lumw))
ldr = (np.clip(h4 * exposure, 0, 1) ** (1 / 2.2) * 255 + .5).astype(np.uint8)
cv2.imwrite(f'{SRC}/{HDRI}_bg.jpg', ldr[:, :, ::-1], [cv2.IMWRITE_JPEG_QUALITY, 88])
# average colour just above the horizon (linear, backdrop units): distant fog fades to this
band = (ldr[int(ldr.shape[0] * .48):int(ldr.shape[0] * .495)].astype(np.float32) / 255) ** 2.2
horizon = [float(c) for c in band.reshape(-1, 3).mean(0)]
json.dump({'exposure': exposure, 'sunDir': sun, 'horizon': horizon}, open(f'{SRC}/{HDRI}_meta.json', 'w'), indent=1)
print('sun', sun, 'exposure', exposure)
