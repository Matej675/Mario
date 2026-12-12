import '../styles/controller.css';
import { CONTROLLER } from '../config/controller';
import { normaliseCode } from '../shared/protocol';
import { PhoneLink, type PhoneLinkState } from './link';
import { Tilt } from './tilt';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------------------------------------------------------------- settings (saved on the phone)
interface Settings { maxTilt: number; deadzone: number; smoothing: 'low' | 'medium' | 'high'; curve: number; haptics: boolean; }
const defaults: Settings = { maxTilt: CONTROLLER.maxTiltDeg, deadzone: CONTROLLER.deadzoneDeg, smoothing: CONTROLLER.smoothing, curve: CONTROLLER.curve, haptics: CONTROLLER.haptics };
let settings: Settings = { ...defaults };
try { settings = { ...defaults, ...JSON.parse(localStorage.getItem('tr-ctl') || '{}') }; } catch { /* ignore */ }
const save = () => { try { localStorage.setItem('tr-ctl', JSON.stringify(settings)); } catch { /* ignore */ } };

const tilt = new Tilt(...CONTROLLER.smoothingPresets[settings.smoothing]);
const link = new PhoneLink();
let motionListening = false;

// ---------------------------------------------------------------- motion permission (iOS needs a tap)
type IOSOrientation = typeof DeviceOrientationEvent & { requestPermission?: () => Promise<'granted' | 'denied'> };
const needsPermission = typeof DeviceOrientationEvent !== 'undefined' && typeof (DeviceOrientationEvent as IOSOrientation).requestPermission === 'function';

async function enableMotion(): Promise<boolean> {
  if (needsPermission) {
    try {
      const r = await (DeviceOrientationEvent as IOSOrientation).requestPermission!();
      if (r !== 'granted') { showMotionHelp('Motion access was refused. Close and reopen this page, then tap Allow.'); return false; }
    } catch { showMotionHelp('Couldn’t ask for motion access. Reload the page and try again.'); return false; }
  }
  if (!motionListening) { tilt.listen(); motionListening = true; }
  return true;
}
function showMotionHelp(text: string): void { $('motionMsg').textContent = text; }
function updateMotionButtons(): void {
  const waiting = tilt.events === 0;
  $('motionJoin').hidden = !(needsPermission && waiting);
  $('motionDrive').hidden = !(waiting && link.state === 'connected' && (needsPermission || motionListening));
}
for (const id of ['motionJoin', 'motionDrive']) $(id).onclick = () => { void enableMotion().then(updateMotionButtons); };

// ---------------------------------------------------------------- join
const codeIn = $<HTMLInputElement>('codeIn'), go = $<HTMLButtonElement>('go');
codeIn.value = normaliseCode(location.hash.slice(1));
function syncGo(): void {
  const v = normaliseCode(codeIn.value);
  if (v !== codeIn.value) codeIn.value = v;
  go.disabled = v.length !== 4 || link.state === 'connecting';
  go.textContent = v.length === 4 ? `Connect to ${v}` : 'Connect';
}
codeIn.addEventListener('input', syncGo);
codeIn.addEventListener('keydown', e => { if (e.key === 'Enter' && !go.disabled) go.click(); });
syncGo();

go.onclick = async () => {
  const code = normaliseCode(codeIn.value);
  $('joinMsg').textContent = `Connecting to ${code}…`; $('joinMsg').className = 'msg';
  await enableMotion();                       // must run inside the tap on iOS
  void fullscreenLandscape();
  void keepAwake();
  try { history.replaceState(null, '', location.pathname + location.search + '#' + code); } catch { /* ignore */ }
  link.connect(code);
  syncGo();
};

async function fullscreenLandscape(): Promise<void> {
  try { if (!document.fullscreenElement && document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); } catch { /* iPhone: not supported */ }
  try { const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }; if (o?.lock) await o.lock('landscape'); } catch { /* ignore */ }
}
let wake: WakeLockSentinel | null = null;
async function keepAwake(): Promise<void> {
  try { if ('wakeLock' in navigator && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } } catch { /* ignore */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && link.state !== 'idle') void keepAwake(); });

link.onState = (s: PhoneLinkState) => {
  if (s === 'connected') { $('join').hidden = true; $('drive').hidden = false; vibrate(40); }
  if (s === 'failed') { $('joinMsg').textContent = link.error; $('joinMsg').className = 'msg bad'; $('join').hidden = false; $('drive').hidden = true; }
  $('reconnect').hidden = s !== 'reconnecting';
  $('dot').dataset.s = s;
  syncGo(); updateMotionButtons();
};
link.onMessage = m => {
  if (m.t === 'bz') vibrate(m.p);
  else if (m.t === 'st') {
    $('kmh').textContent = String(m.kmh);
    $('gear').textContent = m.gear;
    $('rtt').textContent = `${m.rtt} ms`;
    $('hostMsg').textContent = m.msg;
    $('pauseBtn').textContent = m.mode === 'paused' ? 'Resume' : m.mode === 'lobby' ? 'Start' : 'Pause';
  }
};
function vibrate(p: number | number[]): void { if (settings.haptics) { try { navigator.vibrate?.(p); } catch { /* iOS has no vibration API */ } } }

// ---------------------------------------------------------------- analog pedals: higher touch = more
function pedal(el: HTMLElement, onChange: (v: number) => void): void {
  const touches = new Map<number, number>();
  const fill = el.querySelector<HTMLElement>('.fill')!, pct = el.querySelector<HTMLElement>('.pct')!;
  const valueAt = (y: number) => {
    const r = el.getBoundingClientRect();
    const h = Math.min(1, Math.max(0, (r.bottom - y) / r.height));
    return Math.min(1, CONTROLLER.pedalMin + (1 - CONTROLLER.pedalMin) * h / CONTROLLER.pedalFullAt);
  };
  const apply = () => {
    const v = touches.size ? Math.max(...touches.values()) : 0;
    fill.style.transform = `scaleY(${v})`;
    pct.textContent = v ? Math.round(v * 100) + '%' : '';
    el.classList.toggle('on', v > 0);
    onChange(v);
  };
  el.addEventListener('pointerdown', e => { e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ } touches.set(e.pointerId, valueAt(e.clientY)); apply(); });
  el.addEventListener('pointermove', e => { if (touches.has(e.pointerId)) { touches.set(e.pointerId, valueAt(e.clientY)); apply(); } });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(ev, e => { if (touches.delete(e.pointerId)) apply(); });
  el.addEventListener('contextmenu', e => e.preventDefault());
}
pedal($('gas'), v => { link.input.throttle = v; });
pedal($('brake'), v => { link.input.brake = v; });

// ---------------------------------------------------------------- buttons
$('pauseBtn').onclick = () => link.send({ t: 'pause' });
$('resetBtn').onclick = () => link.send({ t: 'reset' });
$('camBtn').onclick = () => link.send({ t: 'cam' });
$('centerBtn').onclick = () => { tilt.recalibrate(); vibrate(25); };
$('setBtn').onclick = () => { $('sheet').hidden = false; };
$('sheetClose').onclick = () => { $('sheet').hidden = true; };

// settings sheet
const maxIn = $<HTMLInputElement>('setMax'), dzIn = $<HTMLInputElement>('setDz'), curveIn = $<HTMLInputElement>('setCurve'), hapIn = $<HTMLInputElement>('setHap');
function renderSettings(): void {
  maxIn.value = String(settings.maxTilt); $('setMaxV').textContent = settings.maxTilt + '°';
  dzIn.value = String(settings.deadzone); $('setDzV').textContent = settings.deadzone.toFixed(1) + '°';
  curveIn.value = String(settings.curve); $('setCurveV').textContent = settings.curve <= 1.02 ? 'linear' : settings.curve.toFixed(2);
  hapIn.checked = settings.haptics;
  document.querySelectorAll<HTMLButtonElement>('[data-smooth]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.smooth === settings.smoothing)));
}
maxIn.oninput = () => { settings.maxTilt = Number(maxIn.value); save(); renderSettings(); };
dzIn.oninput = () => { settings.deadzone = Number(dzIn.value); save(); renderSettings(); };
curveIn.oninput = () => { settings.curve = Number(curveIn.value); save(); renderSettings(); };
hapIn.onchange = () => { settings.haptics = hapIn.checked; save(); };
document.querySelectorAll<HTMLButtonElement>('[data-smooth]').forEach(b => b.onclick = () => {
  settings.smoothing = b.dataset.smooth as Settings['smoothing'];
  tilt.setSmoothing(...CONTROLLER.smoothingPresets[settings.smoothing]); save(); renderSettings();
});
$('setReset').onclick = () => { settings = { ...defaults }; tilt.setSmoothing(...CONTROLLER.smoothingPresets[settings.smoothing]); save(); renderSettings(); };
renderSettings();

// ---------------------------------------------------------------- steering indicator + input loop
const wheel = $('wheel'), arc = $('arcFill') as unknown as SVGPathElement, angleTxt = $('angle');
const ARC_LEN = 251.3; // half circle, r = 80
function frame(): void {
  const s = tilt.steer(settings.maxTilt, settings.deadzone, settings.curve);
  link.input.steer = s;
  wheel.style.transform = `rotate(${Math.max(-180, Math.min(180, tilt.angle)).toFixed(1)}deg)`;
  // arc grows from the top centre toward the steering side
  const len = Math.abs(s) * ARC_LEN / 2;
  arc.style.strokeDasharray = `${len} ${ARC_LEN}`;
  arc.style.strokeDashoffset = String(s >= 0 ? -ARC_LEN / 2 : -ARC_LEN / 2 + len);
  angleTxt.textContent = `${tilt.angle >= 0 ? '' : '−'}${Math.abs(tilt.angle).toFixed(0)}°`;
  $('flat').hidden = !tilt.flat;
  $('portrait').hidden = $('drive').hidden || !matchMedia('(orientation: portrait)').matches;
  updateMotionButtons();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
updateMotionButtons();
