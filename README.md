# Tilt Rally

**Play:** https://matej675.github.io/Mario/ (open it on the tablet, then scan the QR code with your phone)

A racing game for a tablet, with your **phone as the steering wheel**. Tilt the phone like a wheel to steer; the level landscape position is always straight ahead. Brake is on the left, gas on the right: press anywhere on a pedal.

Status: **Phase 2 (visuals and performance)**. Free practice on the Alpenring, a 1.05 km mountain circuit, in a detailed glTF car with dents and suspension damage. Laps, countdown, ghost car and menus come in Phase 3.

## Graphics

- Lighting comes from a Poly Haven HDRI, with a matching sun and soft shadows. The HDRI's photo is the sky and mountain backdrop.
- The ground uses photo-scanned textures with anti-tiling: texture repetition is broken up by noise (High preset).
- The car has clear-coat paint with metallic flakes, glass, graphite rims and brake lights.
- Post-processing is a custom pipeline: SSAO, bloom, motion blur at speed, AgX tone mapping, colour grading, lens flare, vignette.
- Effects: tyre smoke, persistent skid marks, dust off-track, camera shake.
- Performance:
  - KTX2 textures and Meshopt geometry.
  - Instanced trees and props, with near and far tree models.
  - Dynamic resolution keeps the frame rate up.
- **Settings** (lobby or HUD):
  - Graphics **High** or **Medium**.
  - Damage **Off**, **Visual** (dents only) or **Full** (dents plus bent suspension and power loss).
  - Reset car (`R` or the phone's button) repairs everything.
- Add `?pad` to the URL for the old Phase 1 test pad.

## How it works

- `index.html` is the game (tablet). `controller.html` is the wheel (phone).
- The devices talk directly over WebRTC data channels ([PeerJS](https://peerjs.com)). The public PeerJS service only introduces them.
- Input is sent 60 times a second as 8-byte packets on an unordered channel, so a late packet never holds up newer ones.
- If no input arrives for 0.45 s, the game pauses and waits for the phone to come back.

## Repository layout

The site is served by GitHub Pages straight from this branch's root (no Actions workflow). The source lives in `app/`. Building writes the finished site into the repo root.

```
app/                     source (Vite + TypeScript + three.js + Rapier)
  index.html             tablet page
  controller.html        phone page
  public/                copied as-is (manifest, icons, models/, textures/, env/, libs/basis/)
  scripts/assets/        offline asset pipeline: Poly Haven download, KTX2/Meshopt conversion, car clean-up
  scripts/clean-assets.mjs   empties ONLY <repo>/assets/ before a build
  src/config/            ← all the tweakable numbers
    handling.ts          car physics: grip, suspension, engine, gears, assists, surfaces
    graphics.ts          High/Medium presets, colour grade, HDRI, sun and fog
    damage.ts            how hard hits must be, dent size, suspension and power damage
    controller.ts        tilt range, deadzone, smoothing, pedal response
    audio.ts             volumes; add CC0 engine loops here to replace the synth
  src/host/              tablet: physics/, render/, camera/, audio/, net/, track/, ui/, game/
  src/controller/        phone: tilt filter, link, UI
  src/shared/protocol.ts message format shared by both sides
index.html, controller.html, assets/, icons/, manifest.webmanifest, models/, textures/, env/, libs/   ← build output (committed)
```

## Building

```
cd app
npm install
npm run build      # typecheck, clean assets/, build into the repo root
```

Then commit the changes in `app/` together with the rebuilt files in the root, and push. Pages redeploys on its own.

Vite never empties the output folder (`emptyOutDir: false`). `clean-assets.mjs` checks that it is in this repo, that `assets/` is a real folder (not a link) inside the repo root, and then deletes only what is inside `assets/`.

For local development, run `npm run dev`. It serves on your LAN, but phones only allow tilt sensors on HTTPS pages, so test the phone side on the Pages URL. Add `?peer=host:port` to the tablet URL to use your own [PeerJS server](https://github.com/peers/peerjs-server).

## Tablet controls

- First tap: goes fullscreen, locks to landscape and keeps the screen awake. Add it to the home screen for a full app experience.
- **FPS** / **Telemetry** buttons (or the `F` / `T` keys) show the frame rate and per-wheel tire data.
- Keyboard fallback: arrows or WASD, `C` switches camera, `R` resets the car, `P` or Esc pauses, `M` mutes.

## Phone controls

- Straight ahead is always the level landscape position. **Recalibrate** sets a different hold as straight; *Defaults* in settings returns to level.
- **⚙** opens settings for max tilt angle (default ±45°), deadzone, response curve, smoothing and vibration.
- **Pause**, **Reset car**, **Camera** (chase or hood).
- Reverse: stop, then keep holding brake.
- iPhone: tap **Tap to enable motion** when asked. Vibration only works on Android.
