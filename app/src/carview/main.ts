// Stand-alone 3D viewer for the player's car: same renderer, lighting, post-processing and car code
// as the game, on a small asphalt pad. Used to review the car model.
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Renderer } from '../host/render/Renderer';
import { Assets } from '../host/assets/Assets';
import { CarModel } from '../host/render/CarModel';
import { Vehicle } from '../host/physics/Vehicle';

const VIEWS: Record<string, [number, number, number, number, number, number]> = {
  // camera position, target (car space: +x right, -z forward)
  rear34: [3.6, 1.5, 5.2, 0, 0.35, 0],
  rear: [0, 1.1, 5.6, 0, 0.45, 0],
  side: [6.2, 0.9, 0, 0, 0.35, 0],
  front34: [-3.8, 1.3, -5.0, 0, 0.35, 0],
  chase: [0, 1.75, 5.9, 0, 0.75, -2],
};

async function main(): Promise<void> {
  await RAPIER.init();
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const r = new Renderer(canvas);
  // the review copy at /preview/ shares the site's lighting and decoder files but has its own car
  const preview = /\/preview\/?/.test(location.pathname);
  const assets = new Assets(r.renderer, preview ? '../' : '');
  await r.env.load(assets);
  r.scene.fog = null;

  // physics only to let the suspension settle, so wheels sit exactly as in the game
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = 1 / 120;
  world.createCollider(RAPIER.ColliderDesc.cuboid(50, 0.5, 50).setTranslation(0, -0.5, 0));
  const v = new Vehicle(world, () => 'asphalt', { pos: new THREE.Vector3(0, 0.6, 0), yaw: 0 });
  for (let i = 0; i < 240; i++) { v.step({ steer: 0, throttle: 0, brake: 0 }, 1 / 120); world.step(); v.capture(); }

  const car = await CarModel.load(assets, preview ? 'preview/car.glb' : 'models/car.glb');
  r.scene.add(car.group);

  // ground: dark asphalt disc that fades out
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(128, 128, 20, 128, 128, 128);
  grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.6, 'rgba(255,255,255,0.9)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 256, 256);
  const fade = new THREE.CanvasTexture(c);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(14, 64).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: '#3a3c3e', roughness: 0.92, alphaMap: fade, transparent: true }));
  ground.receiveShadow = true; r.scene.add(ground);

  const cam = r.camera; cam.fov = 45; cam.updateProjectionMatrix();
  const controls = new OrbitControls(cam, canvas);
  controls.enableDamping = true; controls.minDistance = 2.2; controls.maxDistance = 14; controls.maxPolarAngle = Math.PI * 0.49;
  const tween = { t: 1, fromP: new THREE.Vector3(), toP: new THREE.Vector3(), fromT: new THREE.Vector3(), toT: new THREE.Vector3() };
  let cockpit = false;
  const setView = (name: string) => {
    document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === name)));
    cockpit = name === 'cockpit';
    controls.enabled = !cockpit;
    if (cockpit) return;
    const [px, py, pz, tx, ty, tz] = VIEWS[name];
    tween.fromP.copy(cam.position); tween.fromT.copy(controls.target);
    tween.toP.set(px, py, pz); tween.toT.set(tx, ty, tz); tween.t = 0;
  };
  document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach(b => b.onclick = () => setView(b.dataset.view!));
  let brake = false;
  const bb = document.getElementById('brake')!;
  bb.onclick = () => { brake = !brake; bb.setAttribute('aria-pressed', String(brake)); };
  const steerEl = document.getElementById('steer') as HTMLInputElement;
  document.querySelectorAll<HTMLButtonElement>('[data-paint]').forEach(b => b.onclick = () => car.setPaint(b.dataset.paint!));
  cam.position.set(...VIEWS.rear34.slice(0, 3) as [number, number, number]); controls.target.set(0, 0.35, 0);

  let last = performance.now();
  r.renderer.setAnimationLoop(() => {
    const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
    const s = Number(steerEl.value);
    // brake input at a standstill would select reverse, so the lights are driven directly
    v.step({ steer: s, throttle: 0, brake: 0 }, 1 / 120); world.step(); v.capture();
    (v as unknown as { brake: number }).brake = brake ? 1 : 0;
    car.steerInput = s;
    car.update(v, 1, dt);
    if (tween.t < 1) {
      tween.t = Math.min(1, tween.t + dt * 1.6);
      const k = tween.t * tween.t * (3 - 2 * tween.t);
      cam.position.lerpVectors(tween.fromP, tween.toP, k); controls.target.lerpVectors(tween.fromT, tween.toT, k);
    }
    if (cockpit) car.placeCockpitCamera(cam);
    else controls.update();
    r.env.follow(new THREE.Vector3());
    r.render(dt, 0);
  });
  document.getElementById('loading')?.remove();
  (window as unknown as { __view: unknown }).__view = { r, car, v, setView, THREE, world };
}
main().catch(e => { const l = document.getElementById('loading'); if (l) l.textContent = 'Could not load: ' + (e?.message || e); console.error(e); });
