// Tilt Rally — tablet / host side.
// Pseudo-3D road renderer + race logic + WebRTC link to the phone controller.
(() => {
'use strict';
const $ = s => document.querySelector(s);
const cv = $('#game'), ctx = cv.getContext('2d', { alpha: false });

// ---------------------------------------------------------------- constants
const SEG = 200, RUMBLE = 3, ROAD_W = 2000, LANES = 3, CAM_H = 1000, FOV = 100, DRAW = 260, FOG = 5;
const CAM_D = 1 / Math.tan(FOV / 2 * Math.PI / 180);
const PLAYER_Z = CAM_H * CAM_D;
const STEP = 1 / 60;
const MAX = SEG / STEP;                 // top speed in world units / second
const ACCEL = MAX / 5, BRAKE = -MAX, DECEL = -MAX / 5, OFF_DECEL = -MAX / 2, OFF_LIMIT = MAX / 4;
const CENTRIF = 0.3, STEER_POWER = 1.3;
const LAPS = 3, CAR_W = 560, KMH = 260 / MAX;
const NAMES = ['Vera', 'Kofi', 'Mina', 'Rafa', 'Ines', 'Taro', 'Lena'];
const CAR_COLS = [['#2d6fd6', '#fff'], ['#f2c230', '#222'], ['#27a35a', '#fff'], ['#8a49c9', '#fff'],
                  ['#ff7a1f', '#222'], ['#22b5c9', '#fff'], ['#e94b8a', '#fff']];

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeIn = (a, b, t) => a + (b - a) * t * t;
const easeInOut = (a, b, t) => a + (b - a) * (-Math.cos(t * Math.PI) / 2 + 0.5);
const mod = (a, n) => ((a % n) + n) % n;
const overlap = (x1, w1, x2, w2) => Math.abs(x1 - x2) < (w1 + w2) / 2;
let seed = 11;
const srand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const fmt = t => { if (!isFinite(t)) return '–'; const m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(2); };
const ord = n => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };

// ---------------------------------------------------------------- sprite art (drawn once, procedurally)
function mk(w, h, fn) { const c = document.createElement('canvas'); c.width = w; c.height = h; fn(c.getContext('2d'), w, h); return c; }
function tri(g, ax, ay, bx, by, cx, cy) { g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.lineTo(cx, cy); g.closePath(); g.fill(); }
function rrect(g, x, y, w, h, r) { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); g.fill(); }
function shadow(g, w, h, rx) { g.fillStyle = 'rgba(0,0,0,.2)'; g.beginPath(); g.ellipse(w / 2, h - 12, rx, 11, 0, 0, 7); g.fill(); }

const PINE = mk(220, 440, (g, w, h) => {
  shadow(g, w, h, 92);
  g.fillStyle = '#6b4428'; g.fillRect(w / 2 - 12, h - 84, 24, 74);
  for (const [y, hw, th] of [[h - 62, 106, 150], [h - 150, 88, 140], [h - 236, 68, 128], [h - 314, 46, 112]]) {
    g.fillStyle = '#1d5a32'; tri(g, w / 2 - hw, y, w / 2 + hw, y, w / 2, y - th);
    g.fillStyle = '#2b7a44'; tri(g, w / 2 - hw, y, w / 2 + 4, y, w / 2, y - th);
  }
});
function oak(leaf, dark, hi) {
  return mk(280, 360, (g, w, h) => {
    shadow(g, w, h, 100);
    g.fillStyle = '#7a5232'; g.fillRect(w / 2 - 14, h - 140, 28, 130);
    const blobs = [[140, 120, 92], [80, 160, 62], [200, 160, 62], [110, 90, 60], [175, 95, 58], [140, 190, 70]];
    g.fillStyle = dark; for (const [x, y, r] of blobs) { g.beginPath(); g.arc(x, y + 6, r, 0, 7); g.fill(); }
    g.fillStyle = leaf; for (const [x, y, r] of blobs) { g.beginPath(); g.arc(x - 4, y, r - 6, 0, 7); g.fill(); }
    g.fillStyle = hi; for (const [x, y, r] of blobs.slice(0, 4)) { g.beginPath(); g.arc(x - 16, y - 16, r * 0.42, 0, 7); g.fill(); }
  });
}
const OAK = oak('#3f9440', '#2c6f31', '#64b552');
const GOLD = oak('#e0a52a', '#b97a1c', '#f3cb5a');
const BUSH = mk(220, 120, (g, w, h) => {
  shadow(g, w, h, 96);
  g.fillStyle = '#2f7a35'; for (const [x, y, r] of [[60, 80, 42], [110, 64, 54], [165, 82, 42]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
  g.fillStyle = '#4ea24a'; for (const [x, y, r] of [[54, 72, 26], [100, 52, 32], [158, 74, 24]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
});
const ROCK = mk(240, 150, (g, w, h) => {
  shadow(g, w, h, 108);
  g.fillStyle = '#7d8288'; g.beginPath(); g.moveTo(14, 138); g.lineTo(40, 60); g.lineTo(110, 18); g.lineTo(190, 40); g.lineTo(228, 138); g.closePath(); g.fill();
  g.fillStyle = '#a3a8ad'; g.beginPath(); g.moveTo(40, 60); g.lineTo(110, 18); g.lineTo(128, 70); g.lineTo(70, 96); g.closePath(); g.fill();
  g.fillStyle = '#62676d'; g.beginPath(); g.moveTo(128, 70); g.lineTo(190, 40); g.lineTo(228, 138); g.lineTo(140, 138); g.closePath(); g.fill();
});
function board(text, bg, fg) {
  return mk(560, 320, (g, w, h) => {
    shadow(g, w, h, 240);
    g.fillStyle = '#4a4f55'; g.fillRect(90, 150, 18, 160); g.fillRect(452, 150, 18, 160);
    g.fillStyle = '#ffffff'; rrect(g, 14, 14, w - 28, 170, 14);
    g.fillStyle = bg; rrect(g, 24, 24, w - 48, 150, 10);
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '64px "Russo One", Impact, sans-serif'; g.fillText(text, w / 2, 102, w - 80);
  });
}
const BOARDS = [board('TILT RALLY', '#d6402f', '#fff'), board('STEER BY TILT', '#13202b', '#fff'), board('GAS ▶', '#2f8a3e', '#fff'), board('◀ BRAKE', '#f2c230', '#13202b')];
function chevron(dir) {
  return mk(180, 230, (g, w, h) => {
    shadow(g, w, h, 40);
    g.fillStyle = '#555'; g.fillRect(w / 2 - 7, 110, 14, 110);
    g.fillStyle = '#fff'; rrect(g, 6, 8, w - 12, 112, 10);
    g.fillStyle = '#d6402f';
    for (let i = 0; i < 2; i++) {
      const x = 46 + i * 58; g.beginPath();
      if (dir > 0) { g.moveTo(x - 20, 22); g.lineTo(x + 6, 22); g.lineTo(x + 38, 64); g.lineTo(x + 6, 106); g.lineTo(x - 20, 106); g.lineTo(x + 12, 64); }
      else { g.moveTo(x + 38, 22); g.lineTo(x + 12, 22); g.lineTo(x - 20, 64); g.lineTo(x + 12, 106); g.lineTo(x + 38, 106); g.lineTo(x + 6, 64); }
      g.closePath(); g.fill();
    }
  });
}
const CHEV_R = chevron(1), CHEV_L = chevron(-1);
const makeGantry = () => mk(1040, 420, (g, w, h) => {
  g.fillStyle = '#3c4249'; g.fillRect(0, 60, 34, h - 60); g.fillRect(w - 34, 60, 34, h - 60);
  g.fillStyle = '#13202b'; g.fillRect(0, 40, w, 110);
  const cs = 20; for (let r = 0; r < 2; r++) for (let c = 0; c < w / cs; c++) { g.fillStyle = (r + c) % 2 ? '#fff' : '#13202b'; g.fillRect(c * cs, 150 + r * cs, cs, cs); }
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '72px "Russo One", Impact, sans-serif';
  g.fillText('TILT RALLY  ·  START / FINISH', w / 2, 98, w - 80);
});
const GANTRY = makeGantry();
function makeCar(body, stripe, isPlayer) {
  return mk(260, 176, (g, w, h) => {
    g.fillStyle = 'rgba(0,0,0,.3)'; g.beginPath(); g.ellipse(w / 2, h - 10, 124, 12, 0, 0, 7); g.fill();
    g.fillStyle = '#1c1c1e'; rrect(g, 16, 112, 50, 58, 10); rrect(g, w - 66, 112, 50, 58, 10);
    g.fillStyle = '#3a3a3e'; g.fillRect(24, 150, 34, 4); g.fillRect(w - 58, 150, 34, 4);
    g.fillStyle = body; g.beginPath(); g.moveTo(10, 146); g.lineTo(w - 10, 146); g.lineTo(w - 18, 82); g.lineTo(18, 82); g.closePath(); g.fill();
    const shade = g.createLinearGradient(0, 82, 0, 146); shade.addColorStop(0, 'rgba(255,255,255,.25)'); shade.addColorStop(1, 'rgba(0,0,0,.25)');
    g.fillStyle = shade; g.fill();
    g.fillStyle = body; g.beginPath(); g.moveTo(54, 84); g.lineTo(w - 54, 84); g.lineTo(w - 76, 30); g.lineTo(76, 30); g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,0,0,.18)'; g.fill();
    const glass = g.createLinearGradient(0, 36, 0, 78); glass.addColorStop(0, '#9cc6e8'); glass.addColorStop(1, '#2c4a66');
    g.fillStyle = glass; g.beginPath(); g.moveTo(66, 78); g.lineTo(w - 66, 78); g.lineTo(w - 82, 38); g.lineTo(82, 38); g.closePath(); g.fill();
    g.fillStyle = stripe; g.fillRect(w / 2 - 12, 82, 24, 64); if (isPlayer) { g.fillRect(w / 2 - 12, 30, 24, 8); }
    g.fillStyle = '#222'; g.fillRect(14, 70, w - 28, 9); g.fillRect(40, 79, 8, 8); g.fillRect(w - 48, 79, 8, 8);
    g.fillStyle = '#ff3b2f'; rrect(g, 22, 94, 46, 16, 4); rrect(g, w - 68, 94, 46, 16, 4);
    g.fillStyle = '#ffd2cc'; g.fillRect(26, 98, 14, 5); g.fillRect(w - 64, 98, 14, 5);
    g.fillStyle = '#1e1e20'; g.fillRect(26, 128, w - 52, 12);
    g.fillStyle = '#f4f4f0'; g.fillRect(w / 2 - 26, 113, 52, 14);
  });
}
const PLAYER_CAR = makeCar('#d6402f', '#ffffff', true);
const OPP_CARS = CAR_COLS.map(([b, s]) => makeCar(b, s, false));

const SPR = {
  pine:  { img: PINE,  w: 1000, hit: 0.25 },
  oak:   { img: OAK,   w: 1300, hit: 0.3 },
  gold:  { img: GOLD,  w: 1300, hit: 0.3 },
  bush:  { img: BUSH,  w: 850,  hit: 0.8 },
  rock:  { img: ROCK,  w: 950,  hit: 0.75 },
  chevR: { img: CHEV_R, w: 520, hit: 0.3 },
  chevL: { img: CHEV_L, w: 520, hit: 0.3 },
  gantry:{ img: GANTRY, w: ROAD_W * 2.6, hit: 0, center: true },
};
BOARDS.forEach((img, i) => { SPR['board' + i] = { img, w: 2600, hit: 0.85 }; });
// signs carry lettering: redraw them once the web font has arrived
if (document.fonts && document.fonts.load) document.fonts.load('64px "Russo One"').then(() => {
  [['TILT RALLY', '#d6402f', '#fff'], ['STEER BY TILT', '#13202b', '#fff'], ['GAS ▶', '#2f8a3e', '#fff'], ['◀ BRAKE', '#f2c230', '#13202b']]
    .forEach((a, i) => { SPR['board' + i].img = board(...a); });
  SPR.gantry.img = makeGantry();
}).catch(() => {});

// ---------------------------------------------------------------- track
const COL = {
  light:  { road: '#717479', grass: '#6ab44d', rumble: '#f1f1ee', lane: '#f6f6f2' },
  dark:   { road: '#6a6d72', grass: '#5fa845', rumble: '#d6402f', lane: null },
  finish: { road: '#f2f2ee', grass: '#6ab44d', rumble: '#f1f1ee', lane: null },
};
const FOG_COL = '#d8e7ef';
const segs = [];
function lastY() { return segs.length ? segs[segs.length - 1].p2.y : 0; }
function addSeg(curve, y) {
  const n = segs.length;
  segs.push({ i: n, curve, sprites: [], cars: [], col: Math.floor(n / RUMBLE) % 2 ? COL.dark : COL.light,
    p1: { y: lastY(), z: n * SEG }, p2: { y, z: (n + 1) * SEG }, clip: 0, vis: false });
}
function addRoad(enter, hold, leave, curve, hill) {
  const sy = lastY(), ey = sy + hill * SEG, tot = enter + hold + leave;
  let k = 0;
  for (let i = 0; i < enter; i++) addSeg(easeIn(0, curve, i / enter), easeInOut(sy, ey, ++k / tot));
  for (let i = 0; i < hold; i++) addSeg(curve, easeInOut(sy, ey, ++k / tot));
  for (let i = 0; i < leave; i++) addSeg(easeInOut(curve, 0, i / leave), easeInOut(sy, ey, ++k / tot));
}
function buildTrack() {
  addRoad(50, 50, 50, 0, 0);          // start straight with the grid
  addRoad(25, 25, 25, 0, 20);
  addRoad(50, 50, 50, -2, 0);
  addRoad(50, 50, 50, 4, 40);
  addRoad(25, 25, 25, 0, -20);
  addRoad(25, 25, 25, -4, 0);          // esses
  addRoad(25, 25, 25, 4, 0);
  addRoad(25, 25, 25, -3, 10);
  addRoad(25, 25, 25, 3, -10);
  addRoad(50, 60, 50, 0, -50);         // long drop into the valley
  addRoad(50, 50, 50, 6, 0);           // hairpin right
  for (let i = 0; i < 4; i++) addRoad(15, 10, 15, 0, i % 2 ? -12 : 12); // whoops
  addRoad(50, 50, 50, -5, 30);         // climbing left
  addRoad(25, 25, 25, 0, 0);
  addRoad(80, 50, 80, 3, -30);         // sweeper
  addRoad(50, 40, 50, -4, 0);
  addRoad(25, 50, 25, 0, 25);
  addRoad(50, 50, 50, 0, -lastY() / SEG); // back down to the line
}
buildTrack();
const N = segs.length, TRACK = N * SEG;
const LINE_SEG = 40, LINE_Z = LINE_SEG * SEG;
segs[LINE_SEG].col = COL.finish; segs[LINE_SEG].finish = true;
const findSeg = z => segs[Math.floor(mod(z, TRACK) / SEG) % N];

function addSprite(n, s, offset) { segs[mod(n, N)].sprites.push({ s: SPR[s], offset }); }
(function scenery() {
  addSprite(LINE_SEG, 'gantry', 0);
  for (let n = 60; n < N - 10; n += 120) { addSprite(n, 'board' + ((n / 120 | 0) % 4), -1.3); }
  for (let n = 120; n < N - 10; n += 150) { addSprite(n, 'board' + ((n / 150 + 1 | 0) % 4), 1.3); }
  for (let n = 8; n < N; n++) {
    const c = segs[n].curve;
    if (Math.abs(c) >= 3.5 && n % 6 === 0) addSprite(n, c > 0 ? 'chevR' : 'chevL', c > 0 ? -1.15 : 1.15);
  }
  for (let n = 10; n < N; n += 2 + Math.floor(srand() * 4)) {
    if (segs[n].sprites.length) continue;
    const side = srand() < 0.5 ? -1 : 1, r = srand();
    const type = r < 0.42 ? 'pine' : r < 0.72 ? 'oak' : r < 0.8 ? 'gold' : r < 0.92 ? 'bush' : 'rock';
    const near = type === 'bush' || type === 'rock' ? 1.15 + srand() * 0.6 : 1.25 + srand() * 2.2;
    addSprite(n, type, side * near);
    if (srand() < 0.5) addSprite(n, srand() < 0.6 ? 'pine' : 'oak', -side * (2.2 + srand() * 3));
  }
})();

// ---------------------------------------------------------------- background layers
let W = 0, H = 0, bgMount, bgHill, skyGrad, sunGrad;
function buildBg() {
  const tw = Math.ceil(W * 1.5);
  bgMount = mk(tw, Math.ceil(H * 0.36), (g, w, h) => {
    const f = x => { const t = x / w * Math.PI * 2; return h * (0.42 + 0.22 * Math.sin(t * 2 + 1) + 0.14 * Math.sin(t * 5 + 2) + 0.08 * Math.sin(t * 11) + 0.03 * Math.sin(t * 29)); };
    g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w; x += 4) g.lineTo(x, h - f(x)); g.lineTo(w, h); g.closePath();
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#6f80b4'); gr.addColorStop(1, '#a9bcd6');
    g.fillStyle = gr; g.fill(); g.save(); g.clip();
    g.fillStyle = '#f3f6fb'; g.beginPath(); g.moveTo(0, 0);
    for (let x = 0; x <= w; x += 8) g.lineTo(x, h * 0.36 + Math.sin(x * 0.09) * 5 + Math.sin(x * 0.023) * 9); g.lineTo(w, 0); g.closePath(); g.fill();
    g.restore();
  });
  bgHill = mk(tw, Math.ceil(H * 0.16), (g, w, h) => {
    const f = x => { const t = x / w * Math.PI * 2; return h * (0.5 + 0.2 * Math.sin(t * 3) + 0.12 * Math.sin(t * 7 + 1) + 0.05 * Math.sin(t * 19)); };
    g.fillStyle = '#4f9157'; g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w; x += 4) g.lineTo(x, h - f(x)); g.lineTo(w, h); g.closePath(); g.fill();
    g.fillStyle = '#3b7748';
    const s = Math.max(4, h * 0.07);
    for (let x = 3; x < w; x += s * 1.3) { const y = h - f(x) + s * 0.3; tri(g, x - s * 0.6, y + s, x + s * 0.6, y + s, x, y - s * 1.2); }
  });
  skyGrad = ctx.createLinearGradient(0, 0, 0, H / 2);
  skyGrad.addColorStop(0, '#2f6fc0'); skyGrad.addColorStop(0.65, '#86b8e3'); skyGrad.addColorStop(1, FOG_COL);
  sunGrad = ctx.createRadialGradient(W * 0.74, H * 0.14, 0, W * 0.74, H * 0.14, H * 0.22);
  sunGrad.addColorStop(0, 'rgba(255,253,235,1)'); sunGrad.addColorStop(0.18, 'rgba(255,248,210,.95)'); sunGrad.addColorStop(1, 'rgba(255,248,210,0)');
}
function layer(img, off, y) {
  const w = img.width, x = -mod(off * w, w);
  ctx.drawImage(img, x, y); if (x + w < W) ctx.drawImage(img, x + w, y);
}

// ---------------------------------------------------------------- state
const S = {
  mode: 'lobby', pos: 0, x: 0, speed: 0, steerVis: 0, time: 0, lapStart: 0, laps: [], lapsDone: 0,
  skyOff: 0, hillOff: 0, countT: 0, finishT: 0, offroadBuzz: 0, results: null, solo: false,
};
const cars = OPP_CARS.map((img, i) => ({ img, name: NAMES[i], dist: 0, offset: 0, speed: 0, top: 0, seg: null, fin: null }));
const input = { steer: 0, gas: 0, brake: 0 };
const keys = {};
const touch = { l: false, r: false, g: false, b: false };
const phone = { s: 0, g: 0, b: 0, at: 0, lastG: 0 };

function placeGrid() {
  cars.forEach((c, i) => {
    c.dist = LINE_Z - 500 - i * 650; c.offset = i % 2 ? 0.45 : -0.45; c.speed = 0; c.fin = null;
    c.top = MAX * (0.8 + 0.022 * (cars.length - i) + Math.random() * 0.03);
  });
  S.pos = LINE_Z - 500 - cars.length * 650 - PLAYER_Z; S.x = cars.length % 2 ? 0.45 : -0.45; S.speed = 0;
}
function toLobby() {
  placeGrid(); S.mode = 'lobby'; S.speed = MAX * 0.4;
  cars.forEach(c => { c.speed = c.top * 0.7; });
  $('#lobby').hidden = false; $('#results').hidden = true; $('#hud').hidden = true; $('#touch').hidden = true; S.solo = false;
}
function startRace() {
  audioOn();
  placeGrid(); S.mode = 'countdown'; S.countT = 3.999; S.time = 0; S.lapStart = 0; S.laps = []; S.lapsDone = 0; S.results = null;
  $('#lobby').hidden = true; $('#results').hidden = true; $('#hud').hidden = false; $('#touch').hidden = !S.solo;
  $('#hBest').innerHTML = '&nbsp;';
  showCount('3'); beep(440, 0.15);
}
let lastCount = '';
function showCount(t) {
  const el = $('#count'); if (t === lastCount) return; lastCount = t;
  el.textContent = t; el.classList.remove('pop'); void el.offsetWidth; if (t) el.classList.add('pop');
}

// ---------------------------------------------------------------- input
addEventListener('keydown', e => { keys[e.code] = true; if (e.code === 'Space' && S.mode !== 'race' && S.mode !== 'countdown') startRace(); if (e.code === 'KeyM') toggleSound(); });
addEventListener('keyup', e => { keys[e.code] = false; });
for (const [id, k] of [['#tL', 'l'], ['#tR', 'r'], ['#tG', 'g'], ['#tB', 'b']]) {
  const b = $(id);
  const on = v => e => { e.preventDefault(); touch[k] = v; b.classList.toggle('on', v); };
  b.addEventListener('pointerdown', on(true)); b.addEventListener('pointerup', on(false));
  b.addEventListener('pointercancel', on(false)); b.addEventListener('pointerleave', on(false));
}
function phoneLive() { return conn && performance.now() - phone.at < 1000; }
function readInput(dt) {
  if (phoneLive()) { input.steer = phone.s; input.gas = phone.g; input.brake = phone.b; return; }
  const kl = keys.ArrowLeft || keys.KeyA || touch.l, kr = keys.ArrowRight || keys.KeyD || touch.r;
  const target = (kr ? 1 : 0) - (kl ? 1 : 0);
  input.steer += clamp(target - input.steer, -dt * 6, dt * 6);
  input.gas = keys.ArrowUp || keys.KeyW || touch.g ? 1 : 0;
  input.brake = keys.ArrowDown || keys.KeyS || touch.b ? 1 : 0;
}
function autopilot(seg, sp, targetSpeed) {
  input.steer = clamp(sp * seg.curve * CENTRIF / STEER_POWER + (0 - S.x) * 1.5, -1, 1);
  input.gas = S.speed < targetSpeed ? 1 : 0; input.brake = 0;
}

// ---------------------------------------------------------------- update
function update(dt) {
  const before = S.pos;
  const pSeg = findSeg(S.pos + PLAYER_Z);
  const sp = S.speed / MAX;
  const dx = dt * 2 * sp;

  if (S.mode === 'race') readInput(dt);
  else if (S.mode === 'lobby') autopilot(pSeg, sp, MAX * 0.45);
  else if (S.mode === 'finished') autopilot(pSeg, sp, MAX * 0.35);
  else { readInput(dt); input.steer = 0; }

  if (S.mode === 'countdown') {
    S.countT -= dt;
    const n = Math.ceil(S.countT);
    if (n !== Math.ceil(S.countT + dt)) { if (n > 0) beep(440, 0.15); else { beep(880, 0.35); buzz(150); } }
    if (S.countT <= 0) { S.mode = 'race'; showCount('GO!'); setTimeout(() => showCount(''), 700); }
    else showCount(String(n));
    engine(0, input.gas);
    updateCars(dt, false);
    S.steerVis = lerp(S.steerVis, 0, 0.2);
    return;
  }

  S.pos += S.speed * dt;
  S.x += dx * input.steer * STEER_POWER;
  S.x -= dx * sp * pSeg.curve * CENTRIF;
  S.steerVis = lerp(S.steerVis, input.steer, 0.25);

  if (input.gas && !input.brake) S.speed += ACCEL * dt;
  else if (input.brake) S.speed += BRAKE * dt;
  else S.speed += DECEL * dt;

  const offroad = S.x < -1 || S.x > 1;
  if (offroad) {
    if (S.speed > OFF_LIMIT) S.speed += OFF_DECEL * dt;
    if (S.mode === 'race' && S.speed > 500) { S.offroadBuzz -= dt; if (S.offroadBuzz <= 0) { buzz(35); S.offroadBuzz = 0.25; } }
    for (const sp2 of pSeg.sprites) {
      const s = sp2.s; if (!s.hit) continue;
      const wOff = s.w / ROAD_W, cx = sp2.offset < 0 ? sp2.offset - wOff / 2 : sp2.offset + wOff / 2;
      if (overlap(S.x, CAR_W / ROAD_W, cx, wOff * s.hit)) {
        if (S.speed > MAX / 4) { crash(); buzz([90, 40, 90]); }
        S.speed = Math.min(S.speed, MAX / 8);
        const carZ = S.pos + PLAYER_Z;
        S.pos = carZ - mod(carZ, TRACK) + pSeg.p1.z - 60 - PLAYER_Z; // nudge back behind the obstacle
        break;
      }
    }
  }
  if (S.mode === 'race') {
    for (const c of cars) {
      const d = mod(c.dist - (S.pos + PLAYER_Z) + TRACK / 2, TRACK) - TRACK / 2;
      if (d > 0 && d < SEG * 1.4 && S.speed > c.speed && overlap(S.x, CAR_W / ROAD_W, c.offset, CAR_W / ROAD_W * 0.9)) {
        S.speed = c.speed * 0.8; S.pos += d - SEG * 1.4;
        c.offset = clamp(c.offset + (c.offset > S.x ? 0.15 : -0.15), -0.9, 0.9);
        crash(0.5); buzz(120); break;
      }
    }
  }
  S.x = clamp(S.x, -3, 3);
  S.speed = clamp(S.speed, 0, MAX);

  const moved = S.pos - before;
  S.skyOff += 0.001 * pSeg.curve * moved / SEG;
  S.hillOff += 0.002 * pSeg.curve * moved / SEG;

  updateCars(dt, true);
  engine(S.speed / MAX, input.gas);

  if (S.mode === 'race') {
    S.time += dt;
    const pd = S.pos + PLAYER_Z;
    const done = pd < LINE_Z ? 0 : Math.floor((pd - LINE_Z) / TRACK);
    if (done > S.lapsDone) {
      S.laps.push(S.time - S.lapStart); S.lapStart = S.time; S.lapsDone = done;
      $('#hBest').textContent = 'Last ' + fmt(S.laps[S.laps.length - 1]) + '  ·  Best ' + fmt(Math.min(...S.laps));
      if (done >= LAPS) finish(); else { beep(660, 0.12); beep(990, 0.18, 0.12); buzz(60); }
    }
  }
}
function updateCars(dt, move) {
  const pd = S.pos + PLAYER_Z;
  for (const c of cars) {
    if (move) {
      const seg = findSeg(c.dist);
      let tgt = c.top * (1 - 0.035 * Math.abs(seg.curve));
      if (S.mode === 'race') {
        const lead = c.dist - pd;
        if (lead > TRACK * 0.25) tgt *= 0.93; else if (lead < -TRACK * 0.15) tgt *= 1.07;
      }
      // look ahead for slower traffic (other cars and the player) and steer round it
      let lane = c.offset, block = null, bd = 1e9;
      const others = [...cars.filter(o => o !== c), { dist: pd, offset: S.x, speed: S.speed }];
      for (const o of others) {
        const d = mod(o.dist - c.dist + TRACK / 2, TRACK) - TRACK / 2;
        if (d > 0 && d < SEG * 18 && Math.abs(o.offset - c.offset) < 0.6 && d < bd) { bd = d; block = o; }
      }
      if (block && c.speed > block.speed * 0.97) {
        lane = block.offset > 0 ? block.offset - 0.75 : block.offset + 0.75;
        if (lane < -0.85) lane = block.offset + 0.75; if (lane > 0.85) lane = block.offset - 0.75;
        if (bd < SEG * 2.5) tgt = Math.min(tgt, block.speed);
      }
      c.offset = clamp(c.offset + clamp(lane - c.offset, -1, 1) * dt * 1.6, -0.85, 0.85);
      c.speed += clamp(tgt - c.speed, -MAX * dt, ACCEL * 0.9 * dt);
      c.dist += c.speed * dt;
      if (!c.fin && S.mode === 'race' && c.dist >= LINE_Z + LAPS * TRACK) c.fin = S.time;
    }
    const seg = findSeg(c.dist);
    if (seg !== c.seg) { if (c.seg) c.seg.cars.splice(c.seg.cars.indexOf(c), 1); seg.cars.push(c); c.seg = seg; }
  }
}
function racePosition() { const pd = S.pos + PLAYER_Z; return 1 + cars.filter(c => c.dist > pd).length; }
function finish() {
  S.mode = 'finished'; S.finishT = performance.now() / 1000;
  const total = S.time;
  const list = [{ name: 'You', t: total, me: true }];
  for (const c of cars) {
    const left = LINE_Z + LAPS * TRACK - c.dist;
    list.push({ name: c.name, t: c.fin != null ? c.fin : total + left / Math.max(c.speed, MAX * 0.5) });
  }
  list.sort((a, b) => a.t - b.t);
  S.results = null; S.final = { list, place: list.findIndex(r => r.me) + 1, total, best: Math.min(...S.laps) };
  showCount(S.final.place === 1 ? 'WIN!' : ord(S.final.place));
  beep(660, 0.15); setTimeout(() => beep(880, 0.15), 160); setTimeout(() => beep(1320, 0.4), 320);
  buzz([100, 60, 100, 60, 300]);
  setTimeout(showResults, 1800);
}
function showResults() {
  if (S.mode !== 'finished' || S.results) return;
  S.results = S.final; const f = S.final;
  showCount('');
  $('#rTitle').textContent = f.place === 1 ? 'You won!' : 'You finished ' + ord(f.place);
  $('#rSub').textContent = 'Race time ' + fmt(f.total) + '  ·  best lap ' + fmt(f.best);
  $('#rList').innerHTML = f.list.map(r => {
    const li = document.createElement('li'); if (r.me) li.className = 'me';
    const n = document.createElement('span'); n.textContent = r.name; const t = document.createElement('span'); t.className = 't'; t.textContent = fmt(r.t);
    li.append(n, t); return li.outerHTML;
  }).join('');
  $('#rHint').textContent = phoneLive() ? 'Press GAS on your phone to race again.' : 'Tap Race again, or press Space.';
  $('#results').hidden = false; $('#hud').hidden = true; $('#touch').hidden = true;
}

// ---------------------------------------------------------------- render
function project(p, camX, camY, camZ) {
  const cx = -camX, cy = p.y - camY, cz = p.z - camZ;
  p.cz = cz; p.scale = CAM_D / cz;
  p.sx = Math.round(W / 2 + p.scale * cx * W / 2);
  p.sy = Math.round(H / 2 - p.scale * cy * H / 2);
  p.sw = Math.round(p.scale * ROAD_W * W / 2);
}
function poly(x1, y1, x2, y2, x3, y3, x4, y4, c) {
  ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4); ctx.closePath(); ctx.fill();
}
function drawSeg(seg, fog) {
  const { sx: x1, sy: y1, sw: w1 } = seg.p1, { sx: x2, sy: y2, sw: w2 } = seg.p2, c = seg.col;
  ctx.fillStyle = c.grass; ctx.fillRect(0, y2, W, y1 - y2 + 1);
  const r1 = w1 / 6, r2 = w2 / 6;
  poly(x1 - w1 - r1, y1 + 1, x1 - w1, y1 + 1, x2 - w2, y2, x2 - w2 - r2, y2, c.rumble);
  poly(x1 + w1 + r1, y1 + 1, x1 + w1, y1 + 1, x2 + w2, y2, x2 + w2 + r2, y2, c.rumble);
  poly(x1 - w1, y1 + 1, x1 + w1, y1 + 1, x2 + w2, y2, x2 - w2, y2, c.road);
  if (c.lane) {
    const l1 = w1 / 32, l2 = w2 / 32, s1 = w1 * 2 / LANES, s2 = w2 * 2 / LANES;
    for (let i = 1; i < LANES; i++) { const a = x1 - w1 + s1 * i, b = x2 - w2 + s2 * i; poly(a - l1 / 2, y1 + 1, a + l1 / 2, y1 + 1, b + l2 / 2, y2, b - l2 / 2, y2, c.lane); }
  }
  if (seg.finish) {
    for (let r = 0; r < 2; r++) {
      const ya = lerp(y1, y2, r / 2), yb = lerp(y1, y2, (r + 1) / 2), xa = lerp(x1, x2, r / 2), xb = lerp(x1, x2, (r + 1) / 2), wa = lerp(w1, w2, r / 2), wb = lerp(w1, w2, (r + 1) / 2);
      for (let i = r % 2; i < 10; i += 2) { const a0 = -1 + i * 0.2, a1 = a0 + 0.2; poly(xa + wa * a0, ya, xa + wa * a1, ya, xb + wb * a1, yb, xb + wb * a0, yb, '#14181c'); }
    }
  }
  if (fog < 1) { ctx.globalAlpha = 1 - fog; ctx.fillStyle = FOG_COL; ctx.fillRect(0, y2, W, y1 - y2 + 1); ctx.globalAlpha = 1; }
}
function drawSprite(img, worldW, scale, x, y, ox, oy, clipY) {
  const dw = worldW * scale * W / 2, dh = dw * img.height / img.width;
  x += dw * ox; y += dh * oy;
  if (dw < 1 || x > W || x + dw < 0) return;
  const clipH = clipY ? Math.max(0, y + dh - clipY) : 0;
  if (clipH < dh) ctx.drawImage(img, 0, 0, img.width, img.height - img.height * clipH / dh, x, y, dw, dh - clipH);
}
function render() {
  const base = findSeg(S.pos), bp = mod(S.pos, SEG) / SEG;
  const pz = S.pos + PLAYER_Z, pSeg = findSeg(pz), pp = mod(pz, SEG) / SEG;
  const playerY = lerp(pSeg.p1.y, pSeg.p2.y, pp);
  const camZ = mod(S.pos, TRACK);

  ctx.fillStyle = skyGrad; ctx.fillRect(0, 0, W, H / 2 + 2);
  ctx.fillStyle = sunGrad; ctx.fillRect(0, 0, W, H / 2);
  layer(bgMount, S.skyOff, Math.round(H / 2 - bgMount.height + 2));
  layer(bgHill, S.hillOff, Math.round(H / 2 - bgHill.height + 2));
  ctx.fillStyle = '#4f9157'; ctx.fillRect(0, Math.round(H / 2), W, H / 2);

  let maxy = H, x = 0, dx = -(base.curve * bp);
  for (let n = 0; n < DRAW; n++) {
    const seg = segs[(base.i + n) % N];
    const looped = seg.i < base.i;
    const fog = 1 / Math.pow(Math.E, (n / DRAW) * (n / DRAW) * FOG);
    seg.clip = maxy; seg.vis = false;
    project(seg.p1, S.x * ROAD_W - x, playerY + CAM_H, camZ - (looped ? TRACK : 0));
    project(seg.p2, S.x * ROAD_W - x - dx, playerY + CAM_H, camZ - (looped ? TRACK : 0));
    x += dx; dx += seg.curve;
    if (seg.p1.cz <= CAM_D || seg.p2.sy >= seg.p1.sy || seg.p2.sy >= maxy) continue;
    drawSeg(seg, fog); seg.vis = true; maxy = seg.p2.sy;
  }
  for (let n = DRAW - 1; n > 0; n--) {
    const seg = segs[(base.i + n) % N];
    if (seg.p1.cz <= CAM_D) continue;
    for (const c of seg.cars) {
      const t = mod(c.dist, SEG) / SEG, sc = lerp(seg.p1.scale, seg.p2.scale, t);
      const cx = lerp(seg.p1.sx, seg.p2.sx, t) + sc * c.offset * ROAD_W * W / 2, cy = lerp(seg.p1.sy, seg.p2.sy, t);
      drawSprite(c.img, CAR_W, sc, cx, cy, -0.5, -1, seg.clip);
    }
    for (const sp of seg.sprites) {
      const sc = seg.p1.scale, sx = seg.p1.sx + sc * sp.offset * ROAD_W * W / 2;
      drawSprite(sp.s.img, sp.s.w, sc, sx, seg.p1.sy, sp.s.center ? -0.5 : sp.offset < 0 ? -1 : 0, -1, seg.clip);
    }
  }
  // player car
  const sc = CAM_D / PLAYER_Z, dw = CAR_W * sc * W / 2 * 0.9, dh = dw * PLAYER_CAR.height / PLAYER_CAR.width;
  const off = S.x < -1 || S.x > 1;
  const bounce = S.speed > 0 ? (off ? Math.random() * 6 : Math.random() * 1.5 * S.speed / MAX) * (W / 1000) : 0;
  ctx.save(); ctx.translate(W / 2, H - H * 0.02 - bounce); ctx.rotate(S.steerVis * 0.05);
  if (off && S.speed > 800) {
    ctx.fillStyle = 'rgba(150,120,80,.35)';
    for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.arc((Math.random() - 0.5) * dw, -Math.random() * dh * 0.3, dw * (0.05 + Math.random() * 0.08), 0, 7); ctx.fill(); }
  }
  ctx.drawImage(PLAYER_CAR, -dw / 2, -dh, dw, dh);
  ctx.restore();
}

// ---------------------------------------------------------------- HUD
let hudT = 0;
function hud(now) {
  if (now - hudT < 80) return; hudT = now;
  if (S.mode === 'race' || S.mode === 'countdown') {
    $('#hPos').innerHTML = racePosition() + '<small>/' + (cars.length + 1) + '</small>';
    $('#hLap').textContent = 'Lap ' + Math.min(LAPS, S.lapsDone + 1) + ' / ' + LAPS;
    $('#hTime').textContent = fmt(S.time);
    $('#hSpd').textContent = Math.round(S.speed * KMH);
    $('#wheelInd i').style.left = (50 + input.steer * 50) + '%';
    $('#hNet').textContent = phoneLive() ? 'Phone wheel connected' : S.solo ? 'Touch controls' : conn ? 'Phone connected, waiting for input…' : 'No phone: arrow keys work too';
  }
  sendState();
}

// ---------------------------------------------------------------- sound
let ac = null, osc1, osc2, filt, eg, muted = false;
function audioOn() {
  if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
  try {
    ac = new (window.AudioContext || window.webkitAudioContext)();
    osc1 = ac.createOscillator(); osc1.type = 'sawtooth';
    osc2 = ac.createOscillator(); osc2.type = 'square';
    filt = ac.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 700;
    eg = ac.createGain(); eg.gain.value = 0;
    const g2 = ac.createGain(); g2.gain.value = 0.4;
    osc1.connect(filt); osc2.connect(g2).connect(filt); filt.connect(eg).connect(ac.destination);
    osc1.start(); osc2.start();
  } catch (e) { ac = null; }
}
function engine(sp, gas) {
  if (!ac) return;
  const t = ac.currentTime, f = 48 + sp * 160 + (gas ? 8 : 0);
  osc1.frequency.setTargetAtTime(f, t, 0.06); osc2.frequency.setTargetAtTime(f * 0.5, t, 0.06);
  filt.frequency.setTargetAtTime(500 + sp * 1400, t, 0.1);
  const v = muted || S.mode === 'lobby' ? 0 : 0.035 + sp * 0.05 + (gas ? 0.01 : 0);
  eg.gain.setTargetAtTime(v, t, 0.12);
}
function beep(freq, dur, vol = 0.14) {
  if (!ac || muted) return;
  const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
  o.type = 'square'; o.frequency.value = freq; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ac.destination); o.start(t); o.stop(t + dur + 0.02);
}
function crash(vol = 1) {
  if (!ac || muted) return;
  const len = ac.sampleRate * 0.35, buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
  const src = ac.createBufferSource(), lp = ac.createBiquadFilter(), g = ac.createGain();
  src.buffer = buf; lp.type = 'lowpass'; lp.frequency.value = 900; g.gain.value = 0.5 * vol;
  src.connect(lp).connect(g).connect(ac.destination); src.start();
}
function toggleSound() { muted = !muted; $('#btnSnd').textContent = 'Sound: ' + (muted ? 'off' : 'on'); audioOn(); }

// ---------------------------------------------------------------- phone link (PeerJS / WebRTC)
let peer = null, conn = null, code = '';
const ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 4 }, () => ALPH[Math.floor(Math.random() * ALPH.length)]).join('');
function peerOpts() {
  const q = new URLSearchParams(location.search).get('peer');      // ?peer=host:port to use your own PeerJS server
  if (!q) return { debug: 0 };
  const [host, port] = q.split(':');
  return { host, port: +port || 9000, path: '/', secure: location.protocol === 'https:' && host !== 'localhost', debug: 0 };
}
function netMsg(text, cls) { const el = $('#netMsg'); el.textContent = text; el.className = 'netmsg ' + (cls || ''); }
function controllerUrl() {
  const u = new URL('controller.html', location.href); u.search = location.search; u.hash = code; return u.href;
}
function showCode() {
  $('#code').innerHTML = code.split('').map(ch => '<i>' + ch + '</i>').join('');
  const url = controllerUrl();
  const shown = new URL('controller.html', location.href);
  $('#ctlUrl').textContent = shown.host + shown.pathname;
  if (typeof qrcode === 'function') {
    const q = qrcode(0, 'M'); q.addData(url); q.make();
    $('#qr').innerHTML = q.createSvgTag({ cellSize: 4, margin: 2 });
  } else $('#qr').textContent = 'QR library missing';
}
function startPeer(attempt = 0) {
  if (typeof Peer !== 'function') { netMsg('Pairing library failed to load. Check the internet connection and reload.', 'bad'); return; }
  let saved = ''; try { saved = localStorage.getItem('tiltrally-code') || ''; } catch (e) {}
  code = attempt === 0 && /^[A-Z0-9]{4}$/.test(saved) ? saved : newCode();
  peer = new Peer('tiltrally-' + code.toLowerCase(), peerOpts());
  peer.on('open', () => {
    try { localStorage.setItem('tiltrally-code', code); } catch (e) {}
    showCode(); netMsg('Waiting for your phone…');
  });
  peer.on('connection', c => {
    c.on('open', () => {
      if (conn && conn !== c) { try { conn.close(); } catch (e) {} }
      conn = c; phone.at = performance.now(); netMsg('Phone connected! Press GAS on the phone to start.', 'ok');
      sendState(true);
    });
    c.on('data', d => onPhone(c, d));
    c.on('close', () => { if (conn === c) { conn = null; netMsg('Phone disconnected. Scan again or reload the phone page.', 'bad'); } });
    c.on('error', () => {});
  });
  peer.on('disconnected', () => { setTimeout(() => { if (peer && !peer.destroyed) peer.reconnect(); }, 2000); });
  peer.on('error', e => {
    if (e.type === 'unavailable-id' && attempt < 5) { peer.destroy(); startPeer(attempt + 1); }
    else if (e.type === 'peer-unavailable') { /* ignore */ }
    else if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)) {
      netMsg('Can’t reach the pairing service. Retrying…', 'bad');
      setTimeout(() => { if (peer && !peer.destroyed && peer.disconnected) peer.reconnect(); }, 3000);
    } else if (e.type === 'browser-incompatible') netMsg('This browser can’t do WebRTC. Try Chrome or Safari.', 'bad');
  });
}
function onPhone(c, d) {
  if (c !== conn || !d || typeof d !== 'object') return;
  if (d.t === 'in') {
    phone.s = clamp(+d.s || 0, -1, 1); phone.g = d.g ? 1 : 0; phone.b = d.b ? 1 : 0; phone.at = performance.now();
    const rising = phone.g && !phone.lastG; phone.lastG = phone.g;
    if (rising) {
      if (S.mode === 'lobby') { S.solo = false; startRace(); }
      else if (S.mode === 'finished' && S.results && performance.now() / 1000 - S.finishT > 3) { S.solo = false; startRace(); }
    }
  }
}
let sentT = 0;
function sendState(force) {
  if (!conn || !conn.open) return;
  const now = performance.now(); if (!force && now - sentT < 100) return; sentT = now;
  let hint = '';
  if (S.mode === 'lobby') hint = 'Press GAS to start';
  else if (S.mode === 'countdown') hint = 'Get ready…';
  else if (S.mode === 'finished') hint = S.results ? (S.results.place === 1 ? 'You won! ' : ord(S.results.place) + ' place. ') + 'GAS to race again' : 'Finish!';
  try {
    conn.send({ t: 'st', m: S.mode, sp: Math.round(S.speed * KMH), lap: Math.min(LAPS, S.lapsDone + 1), laps: LAPS,
      pos: racePosition(), n: cars.length + 1, hint, off: S.x < -1 || S.x > 1 });
  } catch (e) {}
}
function buzz(p) { if (conn && conn.open) { try { conn.send({ t: 'bz', p }); } catch (e) {} } }

// ---------------------------------------------------------------- buttons
$('#btnStart').onclick = () => { S.solo = false; startRace(); };
$('#btnSolo').onclick = () => { S.solo = true; startRace(); };
$('#btnAgain').onclick = () => { startRace(); };
$('#btnMenu').onclick = () => { toLobby(); };
$('#btnSnd').onclick = toggleSound;
$('#btnFs').onclick = () => { audioOn(); const d = document.documentElement; const f = d.requestFullscreen || d.webkitRequestFullscreen; if (f) Promise.resolve(f.call(d)).catch(() => {}); };
addEventListener('pointerdown', () => audioOn(), { once: true });
let wake = null;
async function keepAwake() { try { if ('wakeLock' in navigator && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } } catch (e) {} }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') keepAwake(); });
addEventListener('pointerdown', keepAwake);

// ---------------------------------------------------------------- loop
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  W = Math.round(innerWidth * dpr); H = Math.round(innerHeight * dpr);
  cv.width = W; cv.height = H; buildBg();
}
addEventListener('resize', resize);
resize();
toLobby();
startPeer();
keepAwake();
let last = performance.now(), acc = 0;
function frame(now) {
  acc += Math.min(0.25, (now - last) / 1000); last = now;
  while (acc >= STEP) { update(STEP); acc -= STEP; }
  render(); hud(now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.__tilt = { S, cars, startRace, toLobby, TRACK, findSeg };   // handy for debugging
})();
