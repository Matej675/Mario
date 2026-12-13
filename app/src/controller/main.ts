import '../styles/controller.css';
import { CONTROLLER } from '../config/controller';
import { HANDLING } from '../config/handling';
import { normaliseCode } from '../shared/protocol';
import { PhoneLink, type PhoneLinkState } from './link';
import { Tilt } from './tilt';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------------------------------------------------------------- settings (saved on the phone)
interface Settings {
  maxTilt: number; deadzone: number; smoothing: 'low' | 'medium' | 'high'; curve: number; haptics: boolean;
  turnAtSpeed: number; power: number;   // car preferences (%), sent to the tablet
}
const defaults: Settings = {
  maxTilt: CONTROLLER.maxTiltDeg, deadzone: CONTROLLER.deadzoneDeg, smoothing: CONTROLLER.smoothing, curve: CONTROLLER.curve, haptics: CONTROLLER.haptics,
  turnAtSpeed: Math.round(HANDLING.driver.steerAtSpeed * 100), power: Math.round(HANDLING.driver.power * 100),
};
let settings: Settings = { ...defaults };
try { settings = { ...defaults, ...JSON.parse(localStorage.getItem('tr-ctl') || '{}') }; } catch { /* ignore */ }
delete (settings as Partial<Settings> & { steerAtSpeed?: number }).steerAtSpeed;   // older version's setting (different meaning)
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
  if (s === 'connected') { $('join').hidden = true; $('drive').hidden = false; vibrate(40); sendCfg(); }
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

// ---------------------------------------------------------------- pedals: press anywhere, like a real pedal
// A pedal counts as held from pointerdown until that finger's pointerup / pointercancel, nothing else.
// The tilting pad inside never receives touches (pointer-events: none), so the browser's implicit capture
// stays on the pedal itself: moving capture between elements fires a bubbling "lostpointercapture" that
// used to release the pedal while the thumb was still on it.
interface Pedal { el: HTMLElement; pointers: Set<number>; value: number; pressMs: number; onChange: (v: number) => void; }
const pedals: Pedal[] = [];
function pedal(el: HTMLElement, pressMs: number, onChange: (v: number) => void): void {
  const p: Pedal = { el, pointers: new Set(), value: 0, pressMs, onChange };
  pedals.push(p);
  el.addEventListener('pointerdown', e => {
    e.preventDefault();
    try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    if (!p.pointers.size) vibrate(8);
    p.pointers.add(e.pointerId); el.classList.add('on');
  });
  const release = (e: PointerEvent) => { if (p.pointers.delete(e.pointerId) && !p.pointers.size) el.classList.remove('on'); };
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
  // only the pedal's own capture ending counts (not a child's), and only if the finger is really gone
  el.addEventListener('lostpointercapture', e => { if (e.target === el && !(e.buttons & 1)) release(e); });
  el.addEventListener('contextmenu', e => e.preventDefault());
}
// safety net: a finger lifted anywhere releases whatever pedal it was holding
for (const ev of ['pointerup', 'pointercancel'] as const) addEventListener(ev, e => {
  for (const p of pedals) if (p.pointers.delete(e.pointerId) && !p.pointers.size) p.el.classList.remove('on');
}, true);
let lastPedalT = performance.now();
function updatePedals(now: number): void {
  const dt = Math.min(100, now - lastPedalT); lastPedalT = now;
  for (const p of pedals) {
    const target = p.pointers.size ? 1 : 0;
    // ramp toward the target and stop there (a held pedal must stay exactly at 1, not dip and recover)
    const v = target > p.value ? Math.min(target, p.value + dt / p.pressMs)
      : target < p.value ? Math.max(target, p.value - dt / CONTROLLER.pedalReleaseMs) : p.value;
    if (v !== p.value) { p.value = v; p.el.style.setProperty('--p', v.toFixed(3)); }
    p.onChange(p.value);
  }
}
pedal($('gas'), CONTROLLER.gasPressMs, v => { link.input.throttle = v; });
pedal($('brake'), CONTROLLER.brakePressMs, v => { link.input.brake = v; });
// a pedal must not stay stuck down if the page loses focus mid-press
addEventListener('blur', () => { for (const p of pedals) { p.pointers.clear(); p.el.classList.remove('on'); } });

// ---------------------------------------------------------------- buttons
$('pauseBtn').onclick = () => link.send({ t: 'pause' });
$('resetBtn').onclick = () => link.send({ t: 'reset' });
$('camBtn').onclick = () => link.send({ t: 'cam' });
$('centerBtn').onclick = () => { tilt.recalibrate(); vibrate(25); };
$('setBtn').onclick = () => { $('sheet').hidden = false; };
$('sheetClose').onclick = () => { $('sheet').hidden = true; };

// settings sheet
/** Measured 0-100 km/h times (s) at each engine power share, for the Acceleration label. */
const ZERO_TO_100: [number, number][] = [[40, 8.7], [55, 6.2], [70, 4.9], [85, 4.1], [100, 3.5]];
function zeroTo100(pct: number): number {
  for (let i = 1; i < ZERO_TO_100.length; i++) {
    const [a, ta] = ZERO_TO_100[i - 1], [b, tb] = ZERO_TO_100[i];
    if (pct <= b) return ta + (tb - ta) * Math.max(0, (pct - a) / (b - a));
  }
  return ZERO_TO_100[ZERO_TO_100.length - 1][1];
}
function sendCfg(): void { link.send({ t: 'cfg', steerAtSpeed: settings.turnAtSpeed / 100, power: settings.power / 100 }); }
const spdIn = $<HTMLInputElement>('setSpd'), powIn = $<HTMLInputElement>('setPow');
const maxIn = $<HTMLInputElement>('setMax'), dzIn = $<HTMLInputElement>('setDz'), curveIn = $<HTMLInputElement>('setCurve'), hapIn = $<HTMLInputElement>('setHap');
function renderSettings(): void {
  maxIn.value = String(settings.maxTilt); $('setMaxV').textContent = settings.maxTilt + '°';
  dzIn.value = String(settings.deadzone); $('setDzV').textContent = settings.deadzone.toFixed(1) + '°';
  curveIn.value = String(settings.curve); $('setCurveV').textContent = settings.curve <= 1.02 ? 'linear' : settings.curve.toFixed(2);
  hapIn.checked = settings.haptics;
  spdIn.value = String(settings.turnAtSpeed); $('setSpdV').textContent = settings.turnAtSpeed + '%';
  powIn.value = String(settings.power); $('setPowV').textContent = `${settings.power}% · 0–100 in ${zeroTo100(settings.power).toFixed(1)} s`;
  document.querySelectorAll<HTMLButtonElement>('[data-smooth]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.smooth === settings.smoothing)));
}
maxIn.oninput = () => { settings.maxTilt = Number(maxIn.value); save(); renderSettings(); };
dzIn.oninput = () => { settings.deadzone = Number(dzIn.value); save(); renderSettings(); };
curveIn.oninput = () => { settings.curve = Number(curveIn.value); save(); renderSettings(); };
hapIn.onchange = () => { settings.haptics = hapIn.checked; save(); };
spdIn.oninput = () => { settings.turnAtSpeed = Number(spdIn.value); save(); renderSettings(); sendCfg(); };
powIn.oninput = () => { settings.power = Number(powIn.value); save(); renderSettings(); sendCfg(); };
document.querySelectorAll<HTMLButtonElement>('[data-smooth]').forEach(b => b.onclick = () => {
  settings.smoothing = b.dataset.smooth as Settings['smoothing'];
  tilt.setSmoothing(...CONTROLLER.smoothingPresets[settings.smoothing]); save(); renderSettings();
});
$('setReset').onclick = () => { settings = { ...defaults }; tilt.resetCenter(); tilt.setSmoothing(...CONTROLLER.smoothingPresets[settings.smoothing]); save(); renderSettings(); sendCfg(); };
renderSettings();

// ---------------------------------------------------------------- steering indicator + input loop
const wheel = $('wheel'), arc = $('arcFill') as unknown as SVGPathElement, angleTxt = $('angle');
const ARC_LEN = 251.3; // half circle, r = 80
function frame(now: number): void {
  updatePedals(now);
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
