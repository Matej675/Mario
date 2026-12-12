// Game loop and state: lobby -> drive <-> paused.
// Physics runs at a fixed 120 Hz; rendering runs at the display rate and interpolates between steps.
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { Renderer } from '../render/Renderer';
import { PlaceholderCar } from '../render/PlaceholderCar';
import { ChaseCamera } from '../camera/ChaseCamera';
import { Vehicle, type DriverInput } from '../physics/Vehicle';
import { buildTestPad, type Track } from '../track/TestPad';
import { HostLink, type LinkState } from '../net/HostLink';
import { Keyboard } from '../input/Keyboard';
import { Audio } from '../audio/Audio';
import { Ui } from '../ui/Ui';
import { goFullscreenLandscape, keepScreenAwake } from '../ui/fullscreen';
import { HANDLING, SURFACES } from '../../config/handling';
import type { HostMode, PhoneToHost } from '../../shared/protocol';

const STEP = 1 / 120;
type PauseReason = 'manual' | 'lost';

export class Game {
  private world!: RAPIER.World;
  private events!: RAPIER.EventQueue;
  private r!: Renderer;
  private track!: Track;
  private vehicle!: Vehicle;
  private car!: PlaceholderCar;
  private cam!: ChaseCamera;
  private link = new HostLink();
  private kb = new Keyboard();
  private audio = new Audio();
  private ui = new Ui();

  private mode: HostMode = 'lobby';
  private pauseReason: PauseReason = 'manual';
  private usedPhone = false;
  private input: DriverInput = { steer: 0, throttle: 0, brake: 0 };
  private gasArmed = false;
  private acc = 0;
  private last = performance.now();
  private orbit = 0;
  private hapticAt = 0; private rumbleAt = 0; private statusAt = 0;
  private readonly carPos = new THREE.Vector3(); private readonly carQuat = new THREE.Quaternion();
  private readonly vel = new THREE.Vector3();

  async start(canvas: HTMLCanvasElement): Promise<void> {
    await RAPIER.init();
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = STEP;
    this.events = new RAPIER.EventQueue(true);

    this.r = new Renderer(canvas);
    this.track = buildTestPad(this.world, this.r.scene);
    this.vehicle = new Vehicle(this.world, (x, z) => this.track.surfaceAt(x, z), this.track.spawn);
    this.car = new PlaceholderCar();
    this.r.scene.add(this.car.group);
    this.cam = new ChaseCamera(this.r.camera);

    this.link.onState = s => this.onLinkState(s);
    this.link.onMessage = m => this.onPhone(m);
    this.link.start();
    this.kb.onKey = code => this.onKey(code);
    this.bindDom();
    void this.ui.updatePairing(this.link);
    this.ui.showLobby(true);
    this.r.renderer.setAnimationLoop(() => this.frame());
    (window as unknown as { __game: Game }).__game = this;   // for debugging and automated tests
  }

  // ---------------------------------------------------------------- DOM + gestures
  private bindDom(): void {
    const firstTap = () => { void goFullscreenLandscape(); this.audio.unlock(); void keepScreenAwake(); };
    addEventListener('pointerdown', firstTap, { once: true });
    addEventListener('pointerdown', () => { this.audio.unlock(); void keepScreenAwake(); });
    document.getElementById('btnKeyboard')!.onclick = () => this.drive();
    document.getElementById('btnFs')!.onclick = () => void goFullscreenLandscape();
    document.getElementById('btnFps')!.onclick = () => this.ui.toggleFps();
    document.getElementById('btnTel')!.onclick = () => this.ui.toggleTelemetry();
  }

  private onKey(code: string): void {
    this.audio.unlock();
    if (code === 'KeyF') this.ui.toggleFps();
    else if (code === 'KeyT') this.ui.toggleTelemetry();
    else if (code === 'KeyC') this.cam.toggle();
    else if (code === 'KeyR') this.resetCar();
    else if (code === 'KeyM') this.audio.setMuted(!this.audio.muted);
    else if (code === 'KeyP' || code === 'Escape') this.togglePause();
    else if (this.mode === 'lobby' && (code === 'ArrowUp' || code === 'KeyW' || code === 'Enter')) this.drive();
  }

  // ---------------------------------------------------------------- state changes
  private drive(): void {
    this.mode = 'drive';
    this.ui.showLobby(false); this.ui.hidePause();
    this.cam.snap();
    this.audio.unlock();
  }

  private pause(reason: PauseReason): void {
    if (this.mode !== 'drive') return;
    this.mode = 'paused'; this.pauseReason = reason;
    if (reason === 'lost') this.ui.showPause('Controller disconnected', 'Waiting for your phone to reconnect…');
    else this.ui.showPause('Paused', 'Press Pause or GAS on your phone to continue.');
  }

  private resume(): void {
    if (this.mode !== 'paused') return;
    this.mode = 'drive'; this.ui.hidePause(); this.last = performance.now();
  }

  private togglePause(): void { if (this.mode === 'drive') this.pause('manual'); else if (this.mode === 'paused') this.resume(); }

  private resetCar(): void {
    const p = this.vehicle.currPos;
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.vehicle.currQuat);
    const yaw = Math.atan2(-fwd.x, -fwd.z);   // rotation about +Y that turns -Z into this heading
    this.vehicle.reset(this.track.resetPoint(p.x, p.z, yaw));
    this.cam.snap();
    this.ui.toast('Car reset');
  }

  private onLinkState(s: LinkState): void {
    void this.ui.updatePairing(this.link);
    if (s === 'lost' && this.usedPhone) this.pause('lost');
    if (s === 'connected') {
      this.usedPhone = true;
      if (this.mode === 'paused' && this.pauseReason === 'lost') this.ui.showPause('Controller reconnected', 'Press GAS on your phone to continue.');
      this.ui.toast('Phone connected');
    }
  }

  private onPhone(m: PhoneToHost): void {
    if (m.t === 'pause') { if (this.mode === 'lobby') this.drive(); else this.togglePause(); }
    else if (m.t === 'reset') this.resetCar();
    else if (m.t === 'cam') this.cam.toggle();
  }

  // ---------------------------------------------------------------- frame
  private frame(): void {
    const now = performance.now();
    const frameMs = now - this.last;
    const dt = Math.min(0.1, frameMs / 1000);
    this.last = now;
    this.link.tick(now);
    this.kb.update(dt);

    // input source: the phone while it is live, otherwise the keyboard
    const phone = this.link.live;
    if (phone) { this.input.steer = this.link.input.steer; this.input.throttle = this.link.input.throttle; this.input.brake = this.link.input.brake; }
    else { this.input.steer = this.kb.steer; this.input.throttle = this.kb.throttle; this.input.brake = this.kb.brake; }
    // a fresh press of the gas (released first, then pushed past halfway; the phone ramps the pedal)
    if (!phone || this.input.throttle < 0.2) this.gasArmed = phone;
    const gasEdge = phone && this.gasArmed && this.input.throttle > 0.5;
    if (gasEdge) this.gasArmed = false;
    if (gasEdge && this.mode === 'lobby') this.drive();
    else if (gasEdge && this.mode === 'paused') this.resume();

    // physics
    if (this.mode !== 'paused') {
      const drive = this.mode === 'drive';
      const inp: DriverInput = drive ? this.input : { steer: 0, throttle: 0, brake: 0.3 };
      this.acc += dt;
      let n = 0;
      while (this.acc >= STEP && n < 12) {
        this.vehicle.step(inp, STEP);
        this.world.step(this.events);
        this.vehicle.capture();
        this.drainCollisions();
        this.acc -= STEP; n++;
      }
      if (n === 12) this.acc = 0;
      if (this.vehicle.upsideDownTime > 2.5) this.resetCar();
      this.track.update();
      if (drive) this.haptics(now);
    }

    // render
    const alpha = this.mode === 'paused' ? 1 : this.acc / STEP;
    this.car.update(this.vehicle, alpha);
    this.carPos.copy(this.car.group.position); this.carQuat.copy(this.car.group.quaternion);
    const lv = this.vehicle.body.linvel(), av = this.vehicle.body.angvel();
    this.vel.set(lv.x, lv.y, lv.z);
    if (this.mode === 'lobby') {
      this.orbit += dt * 0.18;
      this.r.camera.position.set(this.carPos.x + Math.sin(this.orbit) * 7.5, this.carPos.y + 1.6, this.carPos.z + Math.cos(this.orbit) * 7.5);
      this.r.camera.up.set(0, 1, 0);
      this.r.camera.lookAt(this.carPos.x, this.carPos.y + 0.3, this.carPos.z);
    } else {
      const offroad = this.offroadAmount();
      const shake = Math.max(0, (this.vehicle.speed - 35) / 45) + offroad * Math.min(1, this.vehicle.speed / 15) * 0.8;
      this.cam.update(dt, this.carPos, this.carQuat, this.vel, av.y, this.mode === 'paused' ? 0 : shake);
    }
    this.r.followSun(this.carPos);
    this.r.render();
    this.r.adapt(frameMs, now);

    const slide = Math.max(...this.vehicle.wheels.map(w => w.contact ? w.slide : 0));
    const d = this.vehicle.drivetrain;
    this.audio.update({ rpm: d.rpm, throttle: this.vehicle.throttle, limiter: d.limiter, idleRpm: HANDLING.engine.idleRpm, redlineRpm: HANDLING.engine.redlineRpm,
      speed: this.vehicle.speed, slide, offroad: this.offroadAmount() }, this.mode === 'drive');
    this.ui.frame(now, this.vehicle, this.link, this.input.steer, this.r.pixelRatio);
    this.sendStatus(now);
  }

  private offroadAmount(): number {
    let n = 0;
    for (const w of this.vehicle.wheels) if (w.contact && (w.surface === 'grass' || w.surface === 'gravel')) n++;
    return n / 4;
  }

  // ---------------------------------------------------------------- feedback
  private drainCollisions(): void {
    const carBody = this.vehicle.body.handle;
    const isCar = (h: number) => this.world.getCollider(h)?.parent()?.handle === carBody;
    this.events.drainContactForceEvents(e => {
      if (!isCar(e.collider1()) && !isCar(e.collider2())) return;
      const strength = Math.min(1, e.totalForceMagnitude() / 90000);
      if (strength < 0.04) return;
      const now = performance.now();
      if (now - this.hapticAt < 120) return;
      this.audio.impact(strength);
      this.haptic(Math.round(25 + strength * 90), true);
    });
  }

  private haptic(p: number | number[], important = false): void {
    const now = performance.now();
    if (!important && now - this.hapticAt < 60) return;
    this.hapticAt = now;
    this.link.send({ t: 'bz', p });
  }

  private haptics(now: number): void {
    const speed = this.vehicle.speed;
    if (speed < 3) return;
    let rumble = 0;
    for (const w of this.vehicle.wheels) if (w.contact) rumble = Math.max(rumble, SURFACES[w.surface].rumble);
    if (rumble <= 0) return;
    const curb = rumble >= 1;
    const every = curb ? Math.max(70, 150 - speed * 2) : 240;
    if (now - this.rumbleAt < every) return;
    this.rumbleAt = now;
    this.haptic(curb ? 22 : Math.round(10 + rumble * 14));
  }

  private sendStatus(now: number): void {
    if (now - this.statusAt < 100 || !this.link.live && this.link.state !== 'lost') return;
    this.statusAt = now;
    let msg = '';
    if (this.mode === 'lobby') msg = 'Press GAS to drive';
    else if (this.mode === 'paused') msg = this.pauseReason === 'lost' ? 'Press GAS to continue' : 'Paused: press GAS or Pause';
    const d = this.vehicle.drivetrain;
    this.link.send({ t: 'st', mode: this.mode, kmh: Math.round(Math.abs(this.vehicle.forwardSpeed) * 3.6), gear: d.gearLabel,
      rpm: Math.min(1, d.rpm / HANDLING.engine.limiterRpm), msg, rtt: Math.round(this.link.rtt) });
  }
}
