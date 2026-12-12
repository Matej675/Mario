// Tablet DOM overlays: lobby (QR pairing), HUD, telemetry, pause overlay, FPS counter.
import QRCode from 'qrcode';
import type { Vehicle } from '../physics/Vehicle';
import type { HostLink } from '../net/HostLink';
import { HANDLING, SURFACES } from '../../config/handling';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const DEG = 180 / Math.PI;

export class Ui {
  private lastQr = '';
  private hudT = 0;
  private fpsFrames = 0; private fpsT = performance.now(); fps = 0;
  showFps = false;
  showTelemetry = false;

  constructor() {
    try { this.showFps = localStorage.getItem('tr-fps') === '1'; this.showTelemetry = localStorage.getItem('tr-tel') === '1'; } catch { /* ignore */ }
    $('fps').hidden = !this.showFps; $('tel').hidden = !this.showTelemetry;
  }

  toggleFps(): void { this.showFps = !this.showFps; $('fps').hidden = !this.showFps; try { localStorage.setItem('tr-fps', this.showFps ? '1' : '0'); } catch { /* ignore */ } }
  toggleTelemetry(): void { this.showTelemetry = !this.showTelemetry; $('tel').hidden = !this.showTelemetry; try { localStorage.setItem('tr-tel', this.showTelemetry ? '1' : '0'); } catch { /* ignore */ } }

  // ---------------------------------------------------------------- lobby
  showLobby(on: boolean): void { $('lobby').hidden = !on; $('hud').hidden = on; }

  async updatePairing(link: HostLink): Promise<void> {
    const codeEl = $('code');
    if (link.code && codeEl.dataset.code !== link.code) {
      codeEl.dataset.code = link.code;
      codeEl.replaceChildren(...link.code.split('').map(ch => { const i = document.createElement('i'); i.textContent = ch; return i; }));
    }
    const ready = link.state !== 'starting' && link.state !== 'offline';
    if (ready && this.lastQr !== link.controllerUrl) {
      this.lastQr = link.controllerUrl;
      $('qr').innerHTML = await QRCode.toString(link.controllerUrl, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0e1620', light: '#ffffff' } });
      const u = new URL('controller.html', location.href);
      $('ctlUrl').textContent = u.host + u.pathname;
    }
    const msg = $('pairMsg');
    const text: Record<string, string> = {
      starting: 'Connecting to the pairing service…',
      offline: link.error || 'Pairing service unreachable. Retrying…',
      waiting: 'Waiting for your phone…',
      connected: 'Phone connected. Press GAS on the phone to drive.',
      lost: 'Phone disconnected. It will reconnect automatically, or scan again.',
    };
    msg.textContent = text[link.state];
    msg.dataset.state = link.state;
  }

  // ---------------------------------------------------------------- pause overlay
  showPause(title: string, detail: string): void {
    $('pause').hidden = false; $('pauseTitle').textContent = title; $('pauseDetail').textContent = detail;
  }
  hidePause(): void { $('pause').hidden = true; }

  // ---------------------------------------------------------------- loading + settings + damage
  loading(fraction: number, text?: string): void {
    const f = document.getElementById('ldFill'); if (f) f.style.transform = `scaleX(${Math.max(0, Math.min(1, fraction))})`;
    const t = document.getElementById('ldTxt'); if (t && text) t.textContent = text;
  }

  /** Wire the settings panel. `get` returns the current value of a segmented control, `set` applies a choice. */
  bindSettings(get: (key: string) => string, set: (key: string, value: string) => void): void {
    const panel = $('settings');
    const refresh = () => panel.querySelectorAll<HTMLElement>('.seg').forEach(seg => {
      const cur = get(seg.dataset.key!);
      seg.querySelectorAll<HTMLButtonElement>('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === cur)));
    });
    panel.querySelectorAll<HTMLElement>('.seg').forEach(seg => seg.querySelectorAll<HTMLButtonElement>('button').forEach(b => {
      b.onclick = () => { set(seg.dataset.key!, b.dataset.v!); refresh(); };
    }));
    const open = () => { refresh(); panel.hidden = false; };
    $('btnSet').onclick = open; $('btnSet2').onclick = open;
    $('btnSetClose').onclick = () => { panel.hidden = true; };
  }
  get settingsOpen(): boolean { return !$('settings').hidden; }

  damage(front: number, rear: number, left: number, right: number, enabled: boolean): void {
    const box = $('dmgBox');
    box.classList.toggle('on', enabled && front + rear + left + right > 0.02);
    const set = (id: string, v: number) => { const el = $(id); el.style.opacity = String(Math.min(1, v * 1.4)); el.style.background = v > 0.6 ? '#e2503c' : '#e8c547'; };
    set('dF', front); set('dR', rear); set('dL', left); set('dRt', right);
  }

  toast(text: string): void {
    const el = $('toast'); el.textContent = text; el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  }

  // ---------------------------------------------------------------- per-frame
  frame(now: number, v: Vehicle, link: HostLink, inputSteer: number, renderScale: number): void {
    this.fpsFrames++;
    if (now - this.fpsT >= 500) {
      this.fps = this.fpsFrames * 1000 / (now - this.fpsT); this.fpsFrames = 0; this.fpsT = now;
      if (this.showFps) $('fps').textContent = `${Math.round(this.fps)} fps · ${renderScale.toFixed(2)}×`;
    }
    if (now - this.hudT < 50) return;
    this.hudT = now;
    const kmh = Math.round(Math.abs(v.forwardSpeed) * 3.6);
    $('spd').textContent = String(kmh);
    $('gear').textContent = v.drivetrain.gearLabel;
    const dt = v.drivetrain;
    const r = Math.min(1, dt.rpm / HANDLING.engine.limiterRpm);
    const bar = $('rpmFill'); bar.style.transform = `scaleX(${r})`;
    bar.dataset.red = dt.rpm > HANDLING.gearbox.shiftUpRpm - 300 ? '1' : '0';
    $('rpmTxt').textContent = Math.round(dt.rpm / 100) * 100 + ' rpm';
    $('link').textContent = link.live ? `Phone ${Math.round(link.rtt)} ms · ${Math.round(link.inputHz)} Hz` : link.state === 'lost' ? 'Phone lost' : 'Keyboard';

    if (this.showTelemetry) {
      const rows = v.wheels.map(w =>
        `<tr><td>${w.name}</td><td>${(w.load / 1000).toFixed(1)}</td><td>${(w.slipAngle * DEG).toFixed(1)}°</td><td>${w.slide.toFixed(2)}</td><td>${(w.compression * 100).toFixed(0)}</td><td>${SURFACES[w.surface].name}${w.spinning ? ' spin' : ''}${w.locked ? ' lock' : ''}</td></tr>`).join('');
      $('tel').innerHTML =
        `<div>steer in ${inputSteer.toFixed(2)} · wheel angle ${(v.steerAngle * DEG).toFixed(1)}° · body slip ${(v.bodySlip * DEG).toFixed(1)}°</div>` +
        `<div>throttle ${v.throttle.toFixed(2)} · brake ${v.brake.toFixed(2)} · ${Math.round(dt.rpm)} rpm · gear ${dt.gearLabel}${dt.shiftTimer > 0 ? ' (shifting)' : ''}</div>` +
        `<div>rtt ${Math.round(link.rtt)} ms · input ${Math.round(link.inputHz)} Hz · age ${Math.round(now - link.lastInputAt)} ms</div>` +
        `<table><tr><th></th><th>kN</th><th>slip</th><th>slide</th><th>cm</th><th>surface</th></tr>${rows}</table>`;
    }
  }
}
