{
/* ============================================================
   CORE (reusable for the next one-tap game): random numbers,
   storage, synth sounds, screen fit, fixed-step loop.
   ============================================================ */
const rngFrom = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const hash = s => { let h = 2166136261; for (const ch of s) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const store = {
  get(k, d) { try { const v = localStorage.getItem('voltdash.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('voltdash.' + k, JSON.stringify(v)); } catch (e) {} },
  num(k) { const v = +this.get(k, 0); return isFinite(v) ? clamp(Math.round(v), 0, 1e7) : 0; } // saved data is never trusted
};
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;

const sfx = {
  ctx: null, muted: store.get('muted', false) === true,
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); return; }
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      const b = this.ctx.createBuffer(1, 1, 22050), s = this.ctx.createBufferSource(); s.buffer = b; s.connect(this.ctx.destination); s.start(0);
    } catch (e) { this.ctx = null; }
  },
  tone(f0, f1, dur, type = 'square', vol = .06, delay = 0) {
    const c = this.ctx; if (!c || this.muted) return;
    const t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + .02);
  },
  noise(dur, vol = .22, from = 5000) {
    const c = this.ctx; if (!c || this.muted) return;
    const n = Math.floor(c.sampleRate * dur), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2;
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = b; f.type = 'lowpass'; f.frequency.setValueAtTime(from, c.currentTime); f.frequency.exponentialRampToValueAtTime(150, c.currentTime + dur);
    g.gain.value = vol; s.connect(f).connect(g).connect(c.destination); s.start();
  }
};

/* ============================================================
   GAME
   ============================================================ */
let W = 360, H = 640, GROUND = H - 36;
const PX = 100, R = 7, HR = 5.8, STEP = 1 / 120, GRAV = 1450, PULSE = -410; // HR: the hitbox is a little smaller than the spark you see
const COL = { board: '#0d171d', pour: '#10232a', pourLine: '#2a4b57', trace: '#173039', silk: 'rgba(147,162,177,.55)',
  copper: '#c98a4a', cyan: '#6dbcd6', hot: '#d9f6ff', warn: '#ddb45f', danger: '#f08a72', good: '#77c9a3', ink: '#e8eef4', lead: '#8d99a3' };
const BAND = ['#1b1b1b', '#7a4a2a', '#c0392b', '#e67e22', '#f1c40f', '#27ae60', '#2e86de', '#8e44ad', '#95a5a6', '#ecf0f1'];
const E12 = [10, 12, 15, 18, 22, 27, 33, 39, 47, 56, 68, 82];
const VALS = {
  C: ['100 nF', '1 µF', '10 µF', '47 µF', '100 µF', '220 µF', '470 µF'], L: ['10 µH', '22 µH', '47 µH', '100 µH', '1 mH', '4.7 mH'],
  U: ['NE555', 'LM358', '74HC595', 'ATtiny85', 'CD4017', '74HC00'], D: ['1N4148', '1N4007', '1N5819'],
  Q: ['2N3904', 'BC547', '2N2222'], E: ['90 V GDT', '230 V GDT', '350 V GDT']
};
const PLAIN = ['R', 'C', 'L', 'U'];
const LPARTS = { // parts that belong to particular circuits: designator prefix and values
  B: ['BT', ['AA 1.5 V', 'AAA 1.5 V', '18650 3.7 V']], A: ['LED', ['red', 'green', 'white', 'blue', 'amber']],
  S: ['SW', ['tact switch', 'push button']], Z: ['BZ', ['piezo 4 kHz', 'buzzer 5 V']], P: ['LDR', ['LDR 10 kΩ', 'LDR 1 MΩ']],
  K: ['RV', ['10 kΩ pot', '100 kΩ pot', '500 kΩ pot']], J: ['J', ['1/4" jack', '3.5 mm jack']], X: ['Y', ['16 MHz', '8 MHz', '12 MHz']],
  H: ['P', ['1×8 header', '1×6 header', '2×3 ICSP']], T: ['L', ['toroid 22 µH', 'toroid 100 µH', 'toroid 4.7 µH']],
  M: ['M', ['2204 motor', '2306 motor', '1407 motor']], F: ['C', ['film 10 µF', 'film 470 nF', 'film 2.2 µF']],
  W: ['HS', ['heatsink', 'fin stack']], G: ['Q', ['IGBT 600 V', 'IGBT 1200 V']]
};
const LEDRGB = { red: '255,70,60', green: '90,230,120', white: '235,240,255', blue: '90,150,255', amber: '255,180,60' };
const UNLOCK = { diode: 5, ac: 8, arc: 11, fet: 22 };
const INTRO = { diode: ['DIODE', 'Cross its middle line going up'], ac: ['LC GATE', 'The gap swings: time it'], arc: ['SPARK GAP', 'One half arcs: fly the quiet half'],
  fet: ['TRANSISTOR', 'Touch its B pad to switch it on'], L: ['INDUCTOR ZONE', 'The current lags behind your taps'], coil: ['COIL', 'Its magnetic field pulls you in'] };
/* Levels: every level is a real circuit. Its class sets how hard it plays; add a level with one line. */
const CLASSES = {
  easy:    { name: 'Easy',    col: '#77c9a3', d0: 0.00, d1: 0.28, sp0: 0.12, sp1: 0.28, q: [0, 0], answers: 2 },
  normal:  { name: 'Normal',  col: '#6dbcd6', d0: 0.22, d1: 0.55, sp0: 0.25, sp1: 0.42, q: [1, 2], answers: 3 },
  hard:    { name: 'Hard',    col: '#ddb45f', d0: 0.50, d1: 0.85, sp0: 0.38, sp1: 0.55, q: [2, 3], answers: 3 },
  extreme: { name: 'Extreme', col: '#f08a72', d0: 0.72, d1: 1.10, sp0: 0.50, sp1: 0.65, q: [3, 4], answers: 3 }
};
const THEMES = { // solder-mask colours real boards come in
  teal:   { board: '#0d171d', trace: '#173039', pad: '#1d3d48', glow: '109,188,214' },
  green:  { board: '#0b1b12', trace: '#17351f', pad: '#20492b', glow: '140,220,150' },
  blue:   { board: '#0a1424', trace: '#152c4a', pad: '#1d3a60', glow: '120,170,255' },
  purple: { board: '#150c22', trace: '#2a1a44', pad: '#3a2560', glow: '190,140,255' },
  red:    { board: '#1e0b0e', trace: '#3a171c', pad: '#4d2028', glow: '255,120,110' },
  black:  { board: '#0a0b0d', trace: '#1c1f24', pad: '#2b2f36', glow: '200,210,220' },
  amber:  { board: '#1b1406', trace: '#3a2b0d', pad: '#4d3a12', glow: '255,190,90' },
  arduino:{ board: '#062430', trace: '#0d4152', pad: '#14566b', glow: '120,230,240' },
  navy:   { board: '#070f1e', trace: '#13233f', pad: '#1b3157', glow: '150,190,255' },
  copper: { board: '#120c0a', trace: '#3b2416', pad: '#5a361f', glow: '255,160,90' },
  storm:  { board: '#0c0a1a', trace: '#1e1a3c', pad: '#2b2556', glow: '200,180,255' }
};
const LEVELS = [
  { name: 'Flashlight',    circuit: 'Battery, switch and an LED',            cls: 'easy',    theme: 'green',   motif: 'battery', target: 40,  types: [],                             zones: false, quiz: 0,  parts: 'BBASRC', props: ['cells', 'ledbeam', 'switch'], amb: null, clocks: 0, leds: 3 },
  { name: 'Blinky',        circuit: 'A 555 timer flashing an LED',           cls: 'easy',    theme: 'blue',    motif: 'chip555', target: 60,  types: ['diode'],                      zones: false, quiz: 12, parts: 'UUAARC', props: ['chip555', 'ledbar'], amb: null, clocks: 2, leds: 4 },
  { name: 'Night light',   circuit: 'Light sensor switching a transistor',   cls: 'easy',    theme: 'purple',  motif: 'ldr',     target: 80,  types: ['diode', 'fet'],               zones: false, quiz: 12, parts: 'PPQRAC', props: ['moon', 'ledbeam'], amb: 'fireflies', clocks: 1, leds: 2 },
  { name: 'Doorbell',      circuit: 'A buzzer singing through an LC tank',   cls: 'easy',    theme: 'red',     motif: 'speaker', target: 100, types: ['diode', 'ac'],                zones: false, quiz: 11, parts: 'ZZSRCL', props: ['bell', 'speaker'], amb: null, clocks: 2, leds: 2 },
  { name: 'AM radio',      circuit: 'A tuned coil pulling in a station',     cls: 'normal',  theme: 'teal',    motif: 'antenna', target: 120, types: ['ac', 'diode'],                zones: true,  quiz: 11, parts: 'LLCKJR', props: ['tuner', 'waves', 'speaker'], amb: null, clocks: 2, leds: 2 },
  { name: 'Phone charger', circuit: 'A buck converter, 5 V at 3 A',          cls: 'normal',  theme: 'black',   motif: 'usb',     target: 140, types: ['diode', 'ac', 'fet'],         zones: true,  quiz: 10, parts: 'TTCFQU', props: ['usbc', 'toroidbig'], amb: null, clocks: 3, leds: 2 },
  { name: 'Guitar pedal',  circuit: 'Op-amp fuzz with clipping diodes',      cls: 'normal',  theme: 'amber',   motif: 'jack',    target: 160, types: ['diode', 'ac', 'arc'],         zones: true,  quiz: 10, parts: 'KKJDUR', props: ['knobs', 'scope'], amb: null, clocks: 2, leds: 3 },
  { name: 'Arduino',       circuit: 'A microcontroller on a 16 MHz clock',   cls: 'normal',  theme: 'arduino', motif: 'mcu',     target: 180, types: ['diode', 'fet', 'ac', 'arc'],  zones: true,  quiz: 9,  parts: 'UUXHRC', props: ['header', 'atmega'], amb: 'bits', clocks: 5, leds: 4 },
  { name: 'Drone',         circuit: 'Flight controller and motor drivers',   cls: 'hard',    theme: 'navy',    motif: 'motors',  target: 220, types: ['diode', 'fet', 'ac', 'arc'],  zones: true,  quiz: 9,  parts: 'MMUQCT', props: ['prop', 'imu', 'prop'], amb: null, clocks: 4, leds: 4 },
  { name: 'Electric car',  circuit: 'The inverter driving a 400 V motor',    cls: 'hard',    theme: 'copper',  motif: 'igbt',    target: 260, types: ['fet', 'arc', 'ac', 'diode'],  zones: true,  quiz: 8,  parts: 'GGFWQC', props: ['busbar', 'heatsinkbig'], amb: 'heat', clocks: 3, leds: 2 },
  { name: 'Tesla coil',    circuit: 'Half a million volts, singing',         cls: 'extreme', theme: 'storm',   motif: 'tesla',   target: 300, types: ['arc', 'ac', 'fet', 'diode'],  zones: true,  quiz: 8,  parts: 'TTEFCL', props: ['primary', 'toroidtop'], amb: 'lightning', clocks: 3, leds: 2 }
];
LEVELS.forEach((L, i) => { L.i = i; L.gates = Math.round(L.target / 2.2); });
const ENDLESS_LOOK = LEVELS.map(L => [L.theme, L.motif, L.clocks, L.leds]); // endless and daily travel through every circuit

/* how a gate is made at gate number n: from the level's class, or the endless ramp */
function prof(n) {
  const L = G.level;
  if (!L) { const d = Math.min(1, n / 45); return { d, sp: 0.3 + 0.3 * d, types: Object.keys(UNLOCK), firstAt: UNLOCK, zone: k => k >= 16 && k % 16 < 4, quizEvery: 11, parts: LEVELS[Math.floor(n / 20) % LEVELS.length].parts, qlvl: null, answers: null }; }
  const C = CLASSES[L.cls], p = Math.min(1, n / L.gates), firstAt = {};
  L.types.forEach((t, i) => firstAt[t] = 4 + i * 5);
  return { d: lerp(C.d0, C.d1, p), sp: lerp(C.sp0, C.sp1, p), types: L.types, firstAt, zone: k => L.zones && k >= 8 && (k - 8) % 14 < 3,
    quizEvery: L.quiz, parts: L.parts, qlvl: q => Math.min(C.q[1], C.q[0] + (q >> 1)), answers: C.answers };
}
const progress = () => { const p = store.get('progress', null), out = { unlocked: 1, best: {} }; if (p && typeof p === 'object' && !Array.isArray(p)) { out.unlocked = clamp(Math.floor(+p.unlocked) || 1, 1, LEVELS.length); if (p.best && typeof p.best === 'object') for (const k of Object.keys(p.best)) { const v = +p.best[k]; if (/^\d+$/.test(k) && +k < LEVELS.length && isFinite(v)) out.best[k] = clamp(Math.round(v), 0, 1e7); } } return out; };

const RANKS = [[0, 'Floating pin'], [10, 'Pull-up resistor'], [25, 'Diode'], [45, 'Transistor'], [75, 'Op-amp'], [120, 'Microcontroller'], [180, 'FPGA'], [260, 'Superconductor']];
const rankOf = s => { let r = RANKS[0][1]; for (const [n, name] of RANKS) if (s >= n) r = name; return r; };
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const fmtOhm = v => v >= 1e6 ? +(v / 1e6).toFixed(1) + ' MΩ' : v >= 1e3 ? +(v / 1e3).toFixed(1) + ' kΩ' : v + ' Ω';
const multOf = v => v >= 10 ? 4 : v >= 7 ? 3 : v >= 4 ? 2 : 1;

const cv = document.getElementById('c'), ctx = cv.getContext('2d');
const $ = id => document.getElementById(id);
let dpr = 1, S = 1, OX = 0, OY = 0, tile = null;
const seen = (o => o && typeof o === 'object' && !Array.isArray(o) ? o : {})(store.get('seen', {}));

const G = { state: 'menu', mode: 'endless', clock: 0 };
function reset(mode) {
  Object.assign(G, {
    mode, state: 'ready', t: 0, pt: 0, cam: 0, pcam: 0, y: H * 0.42, py: H * 0.42, vy: 0, drive: 0, driveT: 0,
    score: 0, passed: 0, tights: 0, peakV: 0, volts: 0, gates: [], zones: [], pickups: [], trail: [], parts: [], pops: [],
    charge: 0, shield: false, inv: 0, banner: null, introduced: {}, boost: 0, smashT: 0, quiz: null, quizN: 0, quizRight: 0, quizTried: 0, nextQuiz: 14,
    n: 0, lastX: 0, lastC: H * 0.45, shake: 0, flash: 0, deadT: 0, overShown: false, cause: null, why: '', inL: false,
    ids: { R: 0, C: 0, L: 0, U: 0, D: 0, Q: 0, E: 0 },
    rng: rngFrom(mode === 'daily' ? hash('voltdash:' + today()) : (Math.random() * 4294967296) >>> 0),
    level: null, dNow: 0, look: -1
  });
}
reset('endless'); G.state = 'menu';

const speed = () => (145 + 80 * G.dNow) * (G.boost > 0 ? 1.6 : 1);
const gateC = (g, t) => g.c + (g.type === 'ac' ? g.amp * Math.sin(g.phase + t * g.freq * 6.2832) : 0);
function arcAt(g, t) { const P = g.half * 2, u = ((t + g.phase) % P + P) % P, local = u % g.half; return { up: u < g.half, on: local > 0.14, soon: local > g.half - 0.25 }; }

function makePart(kind) {
  const r = G.rng;
  if (LPARTS[kind]) {
    const [pre, list] = LPARTS[kind], val = list[r() * list.length | 0];
    G.ids[pre] = (G.ids[pre] || 0) + 1;
    return { kind, id: pre + G.ids[pre], val: kind === 'A' ? val + ' LED' : val, rgb: kind === 'A' ? LEDRGB[val] : null, fx: 0, ang: r() * 6 };
  }
  const id = kind + (G.ids[kind] = (G.ids[kind] || 0) + 1);
  if (kind === 'R') {
    const v = E12[r() * 12 | 0], m = 1 + (r() * 4 | 0);
    return { kind, id, val: fmtOhm(v * 10 ** m), bands: [BAND[v / 10 | 0], BAND[v % 10], BAND[m], '#c9a227'], fx: 0 };
  }
  const list = VALS[kind];
  return { kind, id, val: list[r() * list.length | 0], fx: 0 };
}

/* ---------- circuit quiz: fly through the right answer ---------- */
const num = v => +v.toFixed(2) + '';
function makeQuiz(q, P) {
  const r = G.rng, pick = a => a[r() * a.length | 0];
  let lvl = Math.min(4, q >> 1); if (q >= 10) lvl = 1 + (r() * 4 | 0);
  if (P && P.qlvl) lvl = P.qlvl(q);
  let kind, ask, ans, unit, wrong, lab = {}, given;
  if (lvl === 0) { // Ohm's law
    const Rk = pick([1, 2, 3, 4, 6]), I = pick([1, 2, 3]), V = Rk * I; kind = 'ohm'; lab = { r1: Rk + 'k' };
    if (r() < .5) { ask = 'I'; unit = 'mA'; ans = I; wrong = [V * Rk, I + 1, I * 2, Rk]; lab.bat = V + 'V'; given = V + ' V across ' + Rk + ' kΩ'; }
    else { ask = 'V'; unit = 'V'; ans = V; wrong = [V + Rk, Rk + I + 1, V * 2, V + 3]; lab.bat = '?'; lab.i = I + 'mA'; given = I + ' mA through ' + Rk + ' kΩ'; }
  } else if (lvl === 1) { // series
    const a = pick([1, 2, 3, 4, 5]), b = pick([1, 2, 3, 6]); kind = 'series'; lab = { r1: a + 'k', r2: b + 'k' };
    if (r() < .5) { ask = 'R'; unit = 'kΩ'; ans = a + b; wrong = [a * b, Math.abs(a - b) || a + b + 2, a + b + 1, a * b / (a + b)]; lab.bat = '·'; given = 'In series: total resistance'; }
    else { const I = pick([1, 2]), V = I * (a + b); ask = 'I'; unit = 'mA'; ans = I; wrong = [V / a, V / b, I * 2, I + 3]; lab.bat = V + 'V'; given = V + ' V, ' + a + ' kΩ + ' + b + ' kΩ'; }
  } else if (lvl === 2) { // parallel
    const [a, b, t] = pick([[6, 3, 2], [4, 4, 2], [12, 6, 4], [6, 6, 3], [10, 10, 5], [12, 4, 3], [20, 5, 4], [8, 8, 4]]); kind = 'par'; lab = { r1: a + 'k', r2: b + 'k' };
    if (r() < .5) { ask = 'R'; unit = 'kΩ'; ans = t; wrong = [a + b, (a + b) / 2, Math.min(a, b), t * 2]; lab.bat = '·'; given = 'In parallel: total resistance'; }
    else { const I = pick([1, 2, 3]), V = t * I; ask = 'I'; unit = 'mA'; ans = I; wrong = [V / (a + b), V / a, I * 2, I + 2]; lab.bat = V + 'V'; given = V + ' V across ' + a + ' kΩ ∥ ' + b + ' kΩ'; }
  } else if (lvl === 3) { // voltage divider
    const V = pick([6, 9, 12]), [ra, rb] = pick([[1, 1], [1, 2], [2, 1], [1, 3], [3, 1], [1, 5], [2, 4]]), k = pick([1, 2, 10]);
    kind = 'div'; ask = 'Vout'; unit = 'V'; ans = V * rb / (ra + rb); wrong = [V * ra / (ra + rb), V / 2, V, ans * 2];
    lab = { bat: V + 'V', r1: ra * k + 'k', r2: rb * k + 'k' }; given = 'Divider: ' + V + ' V, ' + ra * k + 'k over ' + rb * k + 'k';
  } else { // power
    kind = 'ohm';
    if (r() < .5) { const V = pick([3, 5, 6, 12]), I = pick([0.5, 1, 2]); ask = 'P'; unit = 'W'; ans = V * I; wrong = [V / I, V + I, V * I * 2, V * I / 2]; lab = { bat: V + 'V', i: I + 'A', r1: '?' }; given = V + ' V, ' + I + ' A: power'; }
    else { const [V, Ro] = pick([[12, 12], [6, 4], [10, 4], [12, 6], [6, 12], [12, 4], [9, 3]]); ask = 'P'; unit = 'W'; ans = V * V / Ro; wrong = [V / Ro, V * Ro, V * V, ans / 2]; lab = { bat: V + 'V', r1: Ro + 'Ω' }; given = V + ' V across ' + Ro + ' Ω: power'; }
  }
  const k = P && P.answers ? P.answers : q < 2 ? 2 : 3, opts = [num(ans)];
  for (const w of wrong) { const v = num(w); if (opts.length < k && w > 0 && !opts.includes(v)) opts.push(v); }
  while (opts.length < k) opts.push(num(ans + opts.length * 2));
  const order = opts.map((v, i) => [r(), v, i === 0]).sort((x, y) => x[0] - y[0]);
  return { kind, ask, unit, given, lab, answers: order.map(o => o[1] + ' ' + unit), correct: order.findIndex(o => o[2]), ansText: num(ans) + ' ' + unit };
}
const OPEN_H = 92, BAR_H = 30;
function quizOpens(g, c) { const k = g.quiz.answers.length, tot = k * OPEN_H + (k - 1) * BAR_H, y0 = c - tot / 2; return g.quiz.answers.map((_, i) => ({ y0: y0 + i * (OPEN_H + BAR_H), y1: y0 + i * (OPEN_H + BAR_H) + OPEN_H })); }

function spawnGate() {
  const r = G.rng, n = G.n++, P = prof(n), d = P.d, w = 52;
  const inL = P.zone(n);
  let type = inL ? 'L' : 'plain';
  const firsts = Object.values(P.firstAt);
  if (!inL && P.quizEvery && n >= G.nextQuiz && !firsts.includes(n) && !P.zone(n - 1)) { type = 'quiz'; G.nextQuiz = n + P.quizEvery; }
  else if (!inL) {
    const first = Object.keys(P.firstAt).find(k => P.firstAt[k] === n && P.types.includes(k));
    if (first) type = first;
    else if (n >= 5 && P.types.length && r() < P.sp) {
      const afterL = P.zone(n - 1), opts = P.types.filter(k => n >= P.firstAt[k] && !(k === 'fet' && afterL));
      if (opts.length) type = opts[r() * opts.length | 0];
    }
  }
  const spacing = 216 - 36 * d;
  const gap = 178 - 50 * d + (inL ? 14 : 0) + (type === 'arc' ? 38 : 0) + (type === 'fet' ? 8 : 0) + (type === 'diode' ? 12 : 0);
  const x = n === 0 ? G.cam + W + 60 : G.lastX + spacing + (type === 'quiz' ? 190 : 0);
  let lo = 34 + gap / 2, hi = GROUND - 28 - gap / 2;
  let quiz = null;
  if (type === 'quiz') { quiz = makeQuiz(G.quizN++, P); const k = quiz.answers.length, tot = k * OPEN_H + (k - 1) * BAR_H; lo = 34 + tot / 2; hi = GROUND - 28 - tot / 2; }
  const maxD = inL || type === 'fet' ? 0.35 * gap + 40 : 0.55 * gap + 72;
  let c = n === 0 ? H * 0.45 : clamp(G.lastC + (r() * 2 - 1) * maxD, lo, hi);
  if (type === 'quiz') c = clamp(c, lo, hi);
  const vr = rngFrom(n * 977 + (G.mode === 'daily' ? 1 : 7)), plainish = type === 'plain' || type === 'L';
  const gw = type === 'quiz' ? 60 : plainish && n >= 4 ? 46 + (r() * 20 | 0) : w, stag = type === 'plain' && n >= 6 && r() < 0.4 ? (r() * 2 - 1) * 14 : 0;
  const g = { x, w: gw, ot: -stag / 2, ob: stag / 2, style: plainish ? vr() * 3 | 0 : 0, c, gap, type, inL, quiz, picked: -1, passed: false, minClear: 1e9, crossed: false, amp: 0, freq: 0, phase: 0, half: 0, open: 0, opening: false };
  if (type === 'ac') { g.amp = Math.min(26 + 38 * d, (hi - lo) / 2); g.c = c = clamp(c, lo + g.amp, hi - g.amp); g.freq = 0.5 + 0.45 * d; g.phase = r() * 6.2832; }
  if (type === 'arc') { g.half = 0.75 - 0.12 * d; g.phase = r() * 3; }
  const kinds = { L: ['L', 'L'], ac: ['L', 'C'], diode: ['D', 'D'], arc: ['E', 'E'], fet: ['Q', 'Q'], quiz: ['U', 'U'] }[type] || [P.parts[r() * P.parts.length | 0], P.parts[r() * P.parts.length | 0]];
  g.top = makePart(kinds[0]); g.bot = makePart(kinds[1]);
  if (plainish) { g.top2 = makePart(P.parts[vr() * P.parts.length | 0]); g.bot2 = makePart(P.parts[vr() * P.parts.length | 0]); }
  if (type === 'plain' && n < 4) { if (g.top.kind === 'L') g.top = makePart('R'); if (g.bot.kind === 'L') g.bot = makePart('C'); } // coils pull: none in the first gates
  G.gates.push(g);
  if (inL) G.zones.push({ x0: x - spacing + w, x1: x + w });
  if (type === 'quiz') G.quiz = g;
  if (type === 'quiz' || type === 'arc') { /* no pickups: keep the gap readable */ }
  else if (type === 'fet') G.pickups.push({ kind: 'B', g, x: x - (spacing - w) / 2, off: (r() * 2 - 1) * gap * 0.22, taken: false });
  else {
    const roll = r();
    if (n >= 2 && roll < 0.38) G.pickups.push({ kind: 'C', g, x: x + w / 2, off: (r() * 2 - 1) * gap * 0.3, taken: false });
    else if (n >= 3 && roll < 0.52) G.pickups.push({ kind: 'V', g, x: x + w / 2, off: (r() * 2 - 1) * gap * 0.32, taken: false });
  }
  G.lastX = x; G.lastC = c;
  if (type === 'quiz') G.lastX = x + 40;
}

/* ---------- effects ---------- */
function burst(x, y, n, col, sp = 160, life = .6, grav = 300) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.2832, v = sp * (0.3 + Math.random());
    G.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life, max: life, col, s: 1 + Math.random() * 2, grav });
  }
}
function stream(x, y, tx, ty, n, col) { // particles that fly into the spark
  for (let i = 0; i < n; i++) {
    const k = 0.35 + Math.random() * 0.3;
    G.parts.push({ x: x + (Math.random() - .5) * 20, y, vx: (tx - x) / k + 150, vy: (ty - y) / k, life: k, max: k, col, s: 1.6, grav: 0 });
  }
}
const pop = (x, y, text, col) => G.pops.push({ x, y, text, col, life: .9 });
function addVolts(v, x, y) {
  G.volts = clamp(G.volts + v, 0, 12); G.peakV = Math.max(G.peakV, G.volts);
  if (x !== undefined) pop(x, y, (v > 0 ? '+' : '−') + Math.abs(v).toFixed(1) + ' V', v > 0 ? COL.warn : COL.danger);
}
function intro(key) {
  if (G.introduced[key]) return; G.introduced[key] = true;
  if ((seen[key] || 0) >= 4) return;
  seen[key] = (seen[key] || 0) + 1; store.set('seen', seen);
  G.banner = { title: INTRO[key][0], sub: INTRO[key][1], life: 2.4 };
}

/* ---------- actions ---------- */
function pulse() {
  if (G.state === 'ready') { G.state = 'play'; $('pauseBtn').hidden = false; }
  if (G.state !== 'play') return;
  if (G.inL) { G.drive = PULSE; G.driveT = 0.22; } else { G.vy = PULSE; G.driveT = 0; }
  G.squash = 1;
  sfx.tone(480 + (GROUND - G.y) * 0.4, 900 + (GROUND - G.y) * 0.6, .07, 'square', .04);
  const wx = G.cam + PX;
  for (let i = 0; i < 5; i++) G.parts.push({ x: wx - 4, y: G.y + 4, vx: -60 - Math.random() * 80, vy: 40 + Math.random() * 90, life: .3, max: .3, col: COL.hot, s: 1.2, grav: 300 });
}

function hit(cause, why) {
  if (G.state !== 'play') return;
  const wx = G.cam + PX;
  if (G.boost > 0) { // overdrive: smash through parts, bounce off ground
    if (cause === 'gnd') { G.y = GROUND - R - 1; G.vy = -460; return; }
    if (cause && cause.kind) cause.fx = 1;
    if (G.smashT <= 0) { G.smashT = 0.06; burst(wx + 6, G.y, 6, COL.warn, 180, .35); sfx.noise(.05, .05, 3000); G.shake = Math.max(G.shake, 2); }
    return;
  }
  if (G.inv > 0) return;
  if (G.shield) {
    G.shield = false; G.charge = 0; G.inv = 1.0; G.shake = 5; G.volts *= 0.5;
    burst(wx, G.y, 22, COL.warn, 200, .5); pop(wx, G.y - 20, 'ABSORBED!', COL.warn);
    sfx.tone(1300, 220, .25, 'sawtooth', .05);
    if (cause === 'gnd') G.vy = -470;
    return;
  }
  G.state = 'dead'; G.deadT = 0; G.cause = cause; G.why = why || ''; G.shake = 11; G.flash = 1;
  for (let i = Math.max(1, G.trail.length - 40); i < G.trail.length; i++) { const a = G.trail[i - 1], b = G.trail[i]; G.parts.push({ x: b.x, y: b.y, vx: (Math.random() - .5) * 120, vy: -40 - Math.random() * 120, life: 1.2, max: 1.2, col: COL.copper, s: 2.5, grav: 420 }); }
  G.trail = [];
  burst(wx, G.y, 46, COL.hot, 260, .8); burst(wx, G.y, 18, COL.danger, 140, 1);
  sfx.noise(.55); sfx.tone(320, 50, .45, 'sawtooth', .07);
  $('pauseBtn').hidden = true;
}

function win() {
  G.state = 'won'; G.deadT = 0; G.flash = .4; $('pauseBtn').hidden = true;
  const wx = G.cam + PX; burst(wx, G.y, 60, COL.warn, 280, 1); burst(wx, G.y, 30, COL.good, 200, 1);
  [523, 659, 784, 1047].forEach((f, i) => sfx.tone(f, f, .18, 'triangle', .07, i * .11));
  const pr = progress(), L = G.level;
  pr.unlocked = Math.max(pr.unlocked, Math.min(LEVELS.length, L.i + 2));
  G.prevBest = pr.best[L.i] || 0; pr.best[L.i] = Math.max(G.prevBest, G.score); store.set('progress', pr);
}

/* passing a gate: the parts react */
function passQuiz(g, wx) {
  g.passed = true; G.passed++; G.dNow = prof(G.passed).d;
  const ops = quizOpens(g, g.c); let idx = ops.findIndex(o => G.y >= o.y0 && G.y <= o.y1);
  if (idx < 0) idx = ops.reduce((b, o, i) => Math.abs((o.y0 + o.y1) / 2 - G.y) < Math.abs((ops[b].y0 + ops[b].y1) / 2 - G.y) ? i : b, 0);
  g.picked = idx;
  const ok = idx === g.quiz.correct; G.quizTried++;
  G.quizDone = { ok, text: g.quiz.ask + ' = ' + g.quiz.ansText, life: 1.6 };
  if (ok) {
    G.quizRight++; addVolts(4); const pts = 5 * multOf(G.volts); G.score += pts; G.boost = 2.4;
    pop(wx, G.y - 24, 'CORRECT +' + pts, COL.good); burst(wx, G.y, 30, COL.warn, 220, .6);
    sfx.tone(300, 1800, .4, 'sawtooth', .05); [660, 880, 1320].forEach((f, i) => sfx.tone(f, f, .09, 'triangle', .06, .05 + i * .08));
  } else {
    G.volts = 0; pop(wx, G.y - 24, 'WRONG · 0 V', COL.danger); sfx.tone(220, 110, .3, 'square', .05);
  }
  G.score += 1;
  if (G.quiz === g) G.quiz = null;
}

function passGate(g, wx) {
  if (g.type === 'quiz') return passQuiz(g, wx);
  g.passed = true; G.passed++; G.dNow = prof(G.passed).d;
  const tight = g.minClear < 6 && g.minClear > -R;
  if (tight) { G.tights++; addVolts(1.6); }
  else addVolts(0.3);
  for (const [p, py] of [[g.top, gateC(g, G.t) - g.gap / 2], [g.bot, gateC(g, G.t) + g.gap / 2]]) {
    p.fx = 1;
    if (p.kind === 'R' && !tight) { addVolts(-0.4); burst(g.x + g.w / 2, py, 8, '#ff8a4a', 70, .7, -60); }
    if (p.kind === 'C') { addVolts(0.8); stream(g.x + g.w / 2, py, wx + 30, G.y, 8, '#9fd3f0'); }
    if (p.kind === 'B') { addVolts(0.6); stream(g.x + g.w / 2, py, wx + 30, G.y, 8, '#ffd27a'); }
    if (p.kind === 'F') { addVolts(0.5); stream(g.x + g.w / 2, py, wx + 30, G.y, 6, '#ffe08a'); }
    if (p.kind === 'A') burst(g.x + g.w / 2, py, 10, `rgb(${p.rgb})`, 90, .5, 0);
    if (p.kind === 'Z') sfx.tone(2400, 2400, .07, 'square', .025);
    if (p.kind === 'S') sfx.tone(180, 120, .03, 'square', .05);
    if (p.kind === 'M') sfx.tone(160, 420, .25, 'sawtooth', .02);
    if (p.kind === 'G' || p.kind === 'W') burst(g.x + g.w / 2, py, 8, p.kind === 'G' ? '#bfe6ff' : '#ff9a5a', 70, .6, -80);
  }
  const m = multOf(G.volts), pts = m * (tight ? 2 : 1);
  G.score += pts;
  G.scorePop = 1;
  if (tight) { G.slowmo = 0.16; G.ring = 1; pop(wx, G.y - 24, 'TIGHT +' + pts, COL.warn); sfx.tone(900, 1900, .12, 'triangle', .06); }
  else { if (m > 1) pop(wx, G.y - 24, '+' + pts, COL.ink); sfx.tone(1500, 1500, .035, 'sine', .04); }
}

/* ---------- simulation ---------- */
function step(dt) {
  G.pcam = G.cam; G.py = G.y; G.pt = G.t;
  if (G.state === 'menu' || G.state === 'ready') {
    G.cam += 150 * dt; G.t += dt;
    G.y = H * 0.42 + Math.sin(G.t * 3) * 9; G.vy = 0;
  } else if (G.state === 'play') {
    G.t += dt;
    const wxPrev = G.cam + PX;
    G.cam += speed() * dt;
    const wx = G.cam + PX;
    G.inL = G.zones.some(z => wx >= z.x0 && wx <= z.x1);
    if (G.inL) intro('L');
    if (G.driveT > 0) { G.driveT -= dt; G.vy += (G.drive - G.vy) * (1 - Math.exp(-dt / 0.06)); }
    G.vy += GRAV * (G.inL ? 0.85 : 1) * dt;
    // coils in ordinary gates pull the spark towards them
    for (const g of G.gates) {
      if (g.type !== 'plain' || wx < g.x - 60 || wx > g.x + g.w + 10 || (g.top.kind === 'L' && g.bot.kind === 'L')) continue; // two coils facing: fields cancel
      const c = gateC(g, G.t);
      if (g.top.kind === 'L') { const dd = G.y - (c - g.gap / 2); if (dd < 75) { G.vy -= 440 * (1 - Math.max(0, dd) / 75) * dt; g.top.fx = Math.max(g.top.fx, 0.6); intro('coil'); } }
      if (g.bot.kind === 'L') { const dd = (c + g.gap / 2) - G.y; if (dd < 75) { G.vy += 440 * (1 - Math.max(0, dd) / 75) * dt; g.bot.fx = Math.max(g.bot.fx, 0.6); intro('coil'); } }
    }
    G.vy = Math.min(G.vy, 640);
    G.y += G.vy * dt;
    if (G.y < R + 3) { G.y = R + 3; if (G.vy < 0) G.vy = 0; }
    if (G.inv > 0) G.inv -= dt;
    if (G.boost > 0) G.boost -= dt;
    if (G.smashT > 0) G.smashT -= dt;
    G.volts = Math.max(0, G.volts - 0.3 * dt);
    while (G.n === 0 || G.lastX < G.cam + W + 140) spawnGate();
    for (const g of G.gates) {
      const c = gateC(g, G.t), top = c - g.gap / 2, bot = c + g.gap / 2, cx = g.x + g.w / 2;
      if (g.x - G.cam < W - 40 && INTRO[g.type]) intro(g.type);
      if (g.type === 'quiz' && wx + R > g.x && wx - R < g.x + g.w) {
        const nx = clamp(wx, g.x, g.x + g.w), ops = quizOpens(g, c);
        let prev = -50; const solids = [];
        for (const o of ops) { solids.push([prev, o.y0]); prev = o.y1; } solids.push([prev, GROUND + 50]);
        for (const [s0, s1] of solids) {
          const dd = Math.hypot(wx - nx, G.y - clamp(G.y, s0, s1));
          if (dd < HR) { hit(s0 < 0 ? g.top : s1 > GROUND ? g.bot : g.top, 'Hit the board between the answers'); if (G.state !== 'play') return; }
        }
      } else if (wx + R > g.x + Math.min(g.ot, g.ob) && wx - R < g.x + g.w + Math.max(g.ot, g.ob)) {
        const xT = g.x + g.ot, xB = g.x + g.ob, nx = clamp(wx, g.x, g.x + g.w);
        const dTop = Math.hypot(wx - clamp(wx, xT, xT + g.w), G.y - clamp(G.y, -50, top)), dBot = Math.hypot(wx - clamp(wx, xB, xB + g.w), G.y - clamp(G.y, bot, GROUND + 50));
        g.minClear = Math.min(g.minClear, dTop - R, dBot - R);
        if (dTop < HR) { hit(g.top); if (G.state !== 'play') return; }
        if (dBot < HR) { hit(g.bot); if (G.state !== 'play') return; }
        if (g.type === 'arc') {
          if (Math.hypot(wx - cx, G.y - c) < R + 5) { hit(g.top, 'Hit the middle electrode of ' + g.top.id); if (G.state !== 'play') return; }
          const s = arcAt(g, G.t);
          if (s.on && Math.abs(wx - cx) < R + 5 && (s.up ? G.y - R < c && G.y + R > top : G.y + R > c && G.y - R < bot)) { hit(g.top, 'Zapped by the arc in ' + g.top.id); if (G.state !== 'play') return; }
        }
        if (g.type === 'fet' && g.open < 1) {
          const barEnd = top + (1 - g.open) * (bot - top);
          if (Math.abs(wx - cx) < R + 4 && G.y - R < barEnd) { hit(g.top, g.top.id + ' was off: touch its B pad first'); if (G.state !== 'play') return; }
        }
      }
      if (g.type === 'diode' && !g.crossed && wxPrev < cx && wx >= cx) {
        g.crossed = true;
        if (G.y > top && G.y < bot) {
          if (G.vy >= 0) { hit(g.top, g.top.id + ' blocked you: diodes only let current go up'); if (G.state !== 'play') return; }
          else { g.top.fx = g.bot.fx = 1; burst(cx, G.y, 8, COL.good, 90, .4); }
        }
      }
      if (g.type === 'arc') {
        const s = arcAt(g, G.t), ps = arcAt(g, G.t - dt);
        if (s.on && (!ps.on || ps.up !== s.up) && g.x - G.cam > -60 && g.x - G.cam < W) { sfx.noise(.16, .05, 7000); }
      }
      if (g.opening) g.open = Math.min(1, g.open + dt / 0.2);
      if (!g.passed && wx - R > g.x + g.w + Math.max(g.ot, g.ob)) passGate(g, wx);
    }
    if (G.y + HR >= GROUND) { hit('gnd'); if (G.state !== 'play') return; }
    for (const p of G.pickups) {
      if (p.taken) continue;
      const py = gateC(p.g, G.t) + p.off;
      if (Math.hypot(p.x - wx, py - G.y) < R + (p.kind === 'B' ? 16 : 12)) {
        p.taken = true;
        if (p.kind === 'B') {
          p.g.opening = true; p.g.top.fx = p.g.bot.fx = 1; burst(p.x, py, 10, COL.cyan, 110, .4);
          pop(wx, G.y - 22, 'SWITCHED ON', COL.cyan); sfx.tone(220, 220, .03, 'square', .06); sfx.tone(1400, 1800, .08, 'square', .04, .03);
        } else if (p.kind === 'V') {
          addVolts(3, wx, G.y - 22); burst(p.x, py, 12, COL.warn, 120, .4);
          sfx.tone(400, 1200, .15, 'sawtooth', .04);
        } else {
          burst(p.x, py, 12, '#8fc3e0', 120, .4);
          if (!G.shield) {
            G.charge++;
            if (G.charge >= 5) { G.shield = true; pop(wx, G.y - 22, 'CHARGED', COL.warn); [600, 900, 1350].forEach((f, i) => sfx.tone(f, f, .08, 'triangle', .06, i * .07)); }
            else sfx.tone(760, 1140, .08, 'triangle', .06);
          } else sfx.tone(1140, 1140, .05, 'triangle', .04);
        }
      }
    }
    if (G.level && G.score >= G.level.target) { win(); return; }
    if (!G.level) { const lk = Math.floor(G.passed / 20) % ENDLESS_LOOK.length; if (lk !== G.look) setLook(lk); }
    G.gates = G.gates.filter(g => g.x + g.w > G.cam - 40);
    G.pickups = G.pickups.filter(p => p.x > G.cam - 40);
    G.zones = G.zones.filter(z => z.x1 > G.cam - 40);
    if (window.__bot) bot(wx);
  } else if (G.state === 'dead' || G.state === 'won') {
    G.deadT += dt;
    if (G.state === 'won') { G.cam += 60 * dt; G.y += (H * 0.42 - G.y) * dt * 2; if (Math.random() < dt * 14) burst(G.cam + 40 + Math.random() * (W - 80), 60 + Math.random() * 300, 18, ['#77c9a3', '#ddb45f', '#6dbcd6', '#f08a72'][Math.random() * 4 | 0], 150, .9, 120); }
    if (G.deadT > (G.state === 'won' ? 1.1 : 0.65) && !G.overShown) { G.overShown = true; G.state === 'won' ? showWin() : showOver(); }
  }
  const wx = G.cam + PX;
  if (G.state !== 'dead') {
    const last = G.trail[G.trail.length - 1];
    if (!last || wx - last.x >= 3) G.trail.push({ x: wx, y: G.y });
    while (G.trail.length && G.trail[0].x < G.cam - 10) G.trail.shift();
  }
  for (const g of G.gates) { g.top.fx = Math.max(0, g.top.fx - dt * 0.9); g.bot.fx = Math.max(0, g.bot.fx - dt * 0.9); }
  for (const p of G.parts) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.grav * dt; p.vx *= 0.985; p.life -= dt; }
  G.parts = G.parts.filter(p => p.life > 0);
  for (const p of G.pops) { p.y -= 30 * dt; p.life -= dt; }
  G.pops = G.pops.filter(p => p.life > 0);
  if (G.banner) { G.banner.life -= dt; if (G.banner.life <= 0) G.banner = null; }
  if (G.quizDone) { G.quizDone.life -= dt; if (G.quizDone.life <= 0) G.quizDone = null; }
  G.shake = Math.max(0, G.shake - 28 * dt); G.flash = Math.max(0, G.flash - 2.5 * dt);
  G.squash = Math.max(0, (G.squash || 0) - dt * 6); G.scorePop = Math.max(0, (G.scorePop || 0) - dt * 4); G.ring = Math.max(0, (G.ring || 0) - dt * 3);
  if (G.bgFade > 0) G.bgFade = Math.max(0, G.bgFade - dt / 1.4);
}

function bot(wx) { // test pilot, only when window.__bot is set (tools/bot-check.js)
  const b = G.pickups.find(p => p.kind === 'B' && !p.taken && p.x > wx);
  const g = G.gates.find(g => g.x + g.w > wx - R - 4);
  if (!g) return;
  const lead = Math.max(0, (g.x + g.w / 2 - wx) / speed());
  let target = gateC(g, G.t + lead);
  if (b && b.x < g.x) target = gateC(b.g, G.t) + b.off;
  else if (g.type === 'quiz') { const o = quizOpens(g, g.c)[g.quiz.correct]; target = (o.y0 + o.y1) / 2; }
  else if (g.type === 'arc') { const s = arcAt(g, G.t + lead); target += (s.up ? 1 : -1) * g.gap * 0.27; }
  else if (g.type === 'diode') target += g.gap * 0.28;
  if (g.type === 'diode' && g.x + g.w / 2 - wx < 30 && g.x + g.w / 2 - wx > 0 && G.vy > -120) { pulse(); return; }
  if (G.y > target + 28 && G.vy > -60) pulse();
}

/* ---------- drawing ---------- */
function rr(x, y, w, h, r) { r = Math.min(r, w / 2, h / 2); ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
function glow(x, y, rad, rgb, a) { const g = ctx.createRadialGradient(x, y, 0, x, y, rad); g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rad, 0, 6.2832); ctx.fill(); }

const tiles = {};
function buildTile(lookIdx) {
  const key = lookIdx + ':' + W; if (tiles[key]) return tiles[key];
  const [themeName, motif, nClocks, nLeds] = lookIdx < 0 ? ['teal', null, 2, 2] : ENDLESS_LOOK[lookIdx];
  const th = THEMES[themeName], k = S * dpr, c = document.createElement('canvas');
  c.width = Math.ceil(W * k); c.height = Math.ceil(H * k);
  const t = c.getContext('2d'); t.scale(k, k);
  const r = rngFrom(7 + Math.max(0, lookIdx) * 131);
  t.fillStyle = th.board; t.fillRect(0, 0, W, H);
  t.fillStyle = `rgba(${th.glow},.05)`;
  for (let x = 10; x < W; x += 20) for (let y = 10; y < H; y += 20) t.fillRect(x - .6, y - .6, 1.2, 1.2);
  const silk = 'rgba(200,210,220,.13)';
  // big silkscreen artwork of the level's circuit
  if (motif) { t.save(); t.strokeStyle = 'rgba(220,228,236,.09)'; t.fillStyle = 'rgba(220,228,236,.09)'; t.lineWidth = 3; t.lineJoin = 'round'; t.lineCap = 'round'; MOTIFS[motif](t, W / 2, H * 0.46); t.restore(); }
  const paths = [];
  for (let i = 0; i < 16; i++) {
    let x = r() * W, y = 20 + r() * (H - 80); const pts = [[x, y]];
    for (let s2 = 0; s2 < 4; s2++) {
      if (s2 % 2 === 0) x += 30 + r() * 90; else { const dy = (r() < .5 ? -1 : 1) * (15 + r() * 50); x += Math.abs(dy); y += dy; }
      pts.push([x, y]);
    }
    paths.push(pts);
  }
  for (const off of [-W, 0, W]) for (const pts of paths) {
    t.strokeStyle = th.trace; t.lineWidth = 4; t.lineJoin = 'round'; t.lineCap = 'round';
    t.beginPath(); pts.forEach(([x, y], i) => i ? t.lineTo(x + off, y) : t.moveTo(x + off, y)); t.stroke();
    for (const [x, y] of [pts[0], pts[pts.length - 1]]) {
      t.fillStyle = th.pad; t.beginPath(); t.arc(x + off, y, 5, 0, 6.2832); t.fill();
      t.fillStyle = th.board; t.beginPath(); t.arc(x + off, y, 2, 0, 6.2832); t.fill();
    }
  }
  // small parts scattered over the board (drawn on the tile and its wrap-around copies)
  const parts = [];
  for (let i = 0; i < 26; i++) parts.push([r() * W, 16 + r() * (H - 70), r() * 6 | 0, r()]);
  for (const off of [-W, 0, W]) for (const [x0, y, kind, v] of parts) {
    const x = x0 + off;
    if (kind === 0) { t.fillStyle = 'rgba(201,138,74,.28)'; t.fillRect(x, y, 4, 5); t.fillRect(x + 10, y, 4, 5); t.fillStyle = 'rgba(30,30,30,.55)'; t.fillRect(x + 3, y + .5, 8, 4); } // SMD resistor
    else if (kind === 1) { t.fillStyle = 'rgba(201,138,74,.28)'; t.fillRect(x, y, 4, 5); t.fillRect(x + 10, y, 4, 5); t.fillStyle = 'rgba(150,120,80,.45)'; t.fillRect(x + 3, y + .5, 8, 4); } // SMD capacitor
    else if (kind === 2) { const n = 4; t.fillStyle = 'rgba(170,180,189,.25)'; for (let j = 0; j < n; j++) { t.fillRect(x - 3, y + 3 + j * 5, 3, 2); t.fillRect(x + 16, y + 3 + j * 5, 3, 2); } t.fillStyle = 'rgba(20,22,26,.75)'; t.fillRect(x, y, 16, n * 5 + 3); t.fillStyle = 'rgba(200,210,220,.25)'; t.beginPath(); t.arc(x + 3, y + 3, 1.2, 0, 6.2832); t.fill(); } // SOIC chip
    else if (kind === 3) { t.fillStyle = 'rgba(190,198,206,.22)'; t.beginPath(); t.ellipse(x + 10, y + 4, 11, 5, 0, 0, 6.2832); t.fill(); t.font = '600 5px "Chakra Petch", system-ui'; t.fillStyle = 'rgba(20,22,26,.6)'; t.fillText('16.000', x + 2, y + 6); } // crystal
    else if (kind === 4) { t.strokeStyle = silk; t.lineWidth = 1; for (let j = 0; j < 5; j++) { t.strokeRect(x + j * 7, y, 6, 6); t.fillStyle = 'rgba(201,138,74,.25)'; t.beginPath(); t.arc(x + j * 7 + 3, y + 3, 1.6, 0, 6.2832); t.fill(); } } // pin header
    else { t.fillStyle = 'rgba(190,198,206,.18)'; t.beginPath(); t.arc(x + 7, y + 7, 7, 0, 6.2832); t.fill(); t.fillStyle = 'rgba(20,22,26,.45)'; t.beginPath(); t.arc(x + 7, y + 7, 7, 2.3, 4.0); t.lineTo(x + 7, y + 7); t.fill(); } // electrolytic seen from above
  }
  t.font = '600 9px "Chakra Petch", system-ui'; t.fillStyle = 'rgba(200,210,220,.14)';
  ['R12', 'C4', 'U3', 'TP1', 'L2', 'J1', 'D5', 'Q2', 'C17', 'R31', 'SW1', 'Y1'].forEach((s2, i) => t.fillText(s2, 14 + (i * 97) % (W - 40), 30 + i * 49));
  // live parts: clock signals running along traces, status LEDs
  const clocks = paths.slice(0, nClocks).map((pts, i) => {
    const segs = []; let len = 0;
    for (let j = 1; j < pts.length; j++) { const l = Math.hypot(pts[j][0] - pts[j - 1][0], pts[j][1] - pts[j - 1][1]); segs.push([pts[j - 1], pts[j], len, l]); len += l; }
    return { segs, len, speed: 90 + i * 35, phase: i * 47 };
  });
  const LEDC = ['255,80,70', '120,255,140', '255,200,80', '110,180,255'];
  const leds = Array.from({ length: nLeds }, (_, i) => ({ x: 20 + r() * (W - 40), y: 30 + r() * (H - 110), col: LEDC[(r() * 4) | 0], rate: 1 + r() * 3, ph: r() * 6 }));
  return tiles[key] = { canvas: c, clocks, leds, glow: th.glow };
}
const MOTIFS = { // big faint silkscreen pictures, one per circuit
  battery(t, x, y) { t.strokeRect(x - 50, y - 90, 100, 180); t.fillRect(x - 18, y - 104, 36, 14); t.font = '700 46px "Chakra Petch", system-ui'; t.textAlign = 'center'; t.fillText('+', x, y - 30); t.fillText('−', x, y + 62); },
  chip555(t, x, y) { t.strokeRect(x - 55, y - 95, 110, 190); for (let i = 0; i < 4; i++) { t.strokeRect(x - 75, y - 70 + i * 45, 20, 14); t.strokeRect(x + 55, y - 70 + i * 45, 20, 14); } t.beginPath(); t.arc(x, y - 95, 14, 0, Math.PI); t.stroke(); t.font = '700 26px "Chakra Petch", system-ui'; t.textAlign = 'center'; t.save(); t.translate(x, y); t.rotate(-Math.PI / 2); t.fillText('NE555', 0, 9); t.restore(); },
  ldr(t, x, y) { t.beginPath(); t.arc(x, y, 70, 0, 6.2832); t.stroke(); t.beginPath(); t.moveTo(x - 45, y); for (let i = 0; i < 8; i++) t.lineTo(x - 45 + i * 12 + 6, y + (i % 2 ? -14 : 14)); t.lineTo(x + 45, y); t.stroke(); for (const o of [-30, 0]) { t.beginPath(); t.moveTo(x - 110 + o, y - 110); t.lineTo(x - 60 + o, y - 60); t.moveTo(x - 60 + o, y - 60); t.lineTo(x - 78 + o, y - 62); t.moveTo(x - 60 + o, y - 60); t.lineTo(x - 62 + o, y - 78); t.stroke(); } },
  speaker(t, x, y) { t.beginPath(); t.moveTo(x - 60, y - 30); t.lineTo(x - 30, y - 30); t.lineTo(x + 20, y - 80); t.lineTo(x + 20, y + 80); t.lineTo(x - 30, y + 30); t.lineTo(x - 60, y + 30); t.closePath(); t.stroke(); for (const rr2 of [50, 80, 110]) { t.beginPath(); t.arc(x + 20, y, rr2, -0.6, 0.6); t.stroke(); } },
  antenna(t, x, y) { t.beginPath(); t.moveTo(x, y + 110); t.lineTo(x, y - 60); t.moveTo(x - 40, y + 110); t.lineTo(x, y - 10); t.lineTo(x + 40, y + 110); t.stroke(); for (const rr2 of [30, 55, 80]) { t.beginPath(); t.arc(x, y - 60, rr2, -2.5, -0.64); t.stroke(); } },
  usb(t, x, y) { t.beginPath(); t.roundRect ? t.roundRect(x - 80, y - 32, 160, 64, 32) : t.rect(x - 80, y - 32, 160, 64); t.stroke(); t.fillRect(x - 50, y - 6, 100, 12); t.font = '700 30px "Chakra Petch", system-ui'; t.textAlign = 'center'; t.fillText('5V 3A', x, y + 90); },
  jack(t, x, y) { t.beginPath(); t.arc(x, y - 30, 45, 0, 6.2832); t.stroke(); t.beginPath(); t.arc(x, y - 30, 16, 0, 6.2832); t.stroke(); t.beginPath(); for (let i = 0; i <= 60; i++) { const xx = x - 110 + i * 3.7, v = Math.max(-1, Math.min(1, Math.sin(i / 5) * 2.2)); i ? t.lineTo(xx, y + 80 - v * 22) : t.moveTo(xx, y + 80 - v * 22); } t.stroke(); },
  mcu(t, x, y) { t.save(); t.translate(x, y); t.rotate(Math.PI / 4); t.strokeRect(-60, -60, 120, 120); for (let i = 0; i < 8; i++) { const o = -49 + i * 14; t.fillRect(o, -72, 6, 10); t.fillRect(o, 62, 6, 10); t.fillRect(-72, o, 10, 6); t.fillRect(62, o, 10, 6); } t.restore(); t.font = '700 15px "Chakra Petch", system-ui'; t.textAlign = 'center'; t.fillText('ATmega328P', x, y + 6); t.fillText('16 MHz', x, y + 128); },
  motors(t, x, y) { for (const [dx, dy] of [[-80, -110], [80, -110], [-80, 110], [80, 110]]) { t.beginPath(); t.arc(x + dx, y + dy, 34, 0, 6.2832); t.stroke(); t.beginPath(); t.arc(x + dx, y + dy, 8, 0, 6.2832); t.fill(); } t.beginPath(); t.moveTo(x - 80, y - 110); t.lineTo(x + 80, y + 110); t.moveTo(x + 80, y - 110); t.lineTo(x - 80, y + 110); t.stroke(); t.strokeRect(x - 28, y - 28, 56, 56); },
  igbt(t, x, y) { for (const dy of [-90, 0, 90]) { t.strokeRect(x - 70, y + dy - 34, 140, 68); t.beginPath(); t.arc(x - 45, y + dy, 9, 0, 6.2832); t.arc(x + 45, y + dy, 9, 0, 6.2832); t.stroke(); } t.font = '700 22px "Chakra Petch", system-ui'; t.textAlign = 'center'; t.fillText('400 V', x, y + 165); },
  tesla(t, x, y) { for (let i = 0; i < 12; i++) { t.beginPath(); t.ellipse(x, y + 100 - i * 14, 26, 6, 0, 0, 6.2832); t.stroke(); } t.beginPath(); t.ellipse(x, y - 80, 60, 22, 0, 0, 6.2832); t.stroke(); t.lineWidth = 4; t.beginPath(); t.moveTo(x + 55, y - 90); t.lineTo(x + 100, y - 140); t.lineTo(x + 85, y - 150); t.lineTo(x + 130, y - 200); t.stroke(); t.beginPath(); t.moveTo(x - 55, y - 90); t.lineTo(x - 95, y - 120); t.lineTo(x - 82, y - 135); t.lineTo(x - 125, y - 170); t.stroke(); }
};
function setLook(idx) {
  if (G.look === idx) return;
  G.bgPrev = G.look === -2 ? null : buildTile(G.look); G.bgFade = G.bgPrev ? 1 : 0; G.look = idx; G.bg = buildTile(idx);
}
function font(w, size) { ctx.font = w + ' ' + size + 'px "Chakra Petch", system-ui'; }
const PROPS = { // big animated set pieces behind the play area, one style per circuit
  cells(x, y) { ctx.fillStyle = '#16181b'; rr(x - 70, y - 30, 140, 60, 6); ctx.fill(); for (const dy of [-14, 14]) { const g = ctx.createLinearGradient(0, y + dy - 11, 0, y + dy + 11); g.addColorStop(0, '#3a5ba8'); g.addColorStop(1, '#16244a'); ctx.fillStyle = g; rr(x - 60, y + dy - 11, 116, 22, 8); ctx.fill(); ctx.fillStyle = '#c4ced6'; ctx.fillRect(x + 56, y + dy - 5, 6, 10); ctx.fillStyle = '#c9a227'; ctx.fillRect(x - 10, y + dy - 11, 5, 22); } },
  ledbeam(x, y) { const g = ctx.createLinearGradient(x, y, x + 150, y); g.addColorStop(0, 'rgba(255,245,220,.35)'); g.addColorStop(1, 'rgba(255,245,220,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(x + 10, y - 8); ctx.lineTo(x + 160, y - 60); ctx.lineTo(x + 160, y + 60); ctx.lineTo(x + 10, y + 8); ctx.fill(); ctx.fillStyle = 'rgba(255,245,220,.8)'; ctx.beginPath(); ctx.arc(x, y, 12, 0, 6.28); ctx.fill(); ctx.fillStyle = '#8d99a3'; ctx.fillRect(x - 30, y - 6, 18, 3); ctx.fillRect(x - 30, y + 3, 18, 3); },
  switch(x, y) { ctx.fillStyle = '#1b1d20'; rr(x - 40, y - 18, 80, 36, 4); ctx.fill(); ctx.fillStyle = '#c4ced6'; ctx.fillRect(x - 32, y - 10, 64, 20); ctx.fillStyle = '#16181b'; rr(x + (Math.sin(G.clock) > 0 ? 2 : -30), y - 8, 28, 16, 3); ctx.fill(); },
  chip555(x, y) { ctx.fillStyle = '#aab4bd'; for (let i = 0; i < 4; i++) { ctx.fillRect(x - 46, y - 36 + i * 22, 10, 8); ctx.fillRect(x + 36, y - 36 + i * 22, 10, 8); } ctx.fillStyle = '#16181b'; rr(x - 36, y - 46, 72, 92, 4); ctx.fill(); ctx.fillStyle = '#0a0b0d'; ctx.beginPath(); ctx.arc(x, y - 46, 8, 0, Math.PI); ctx.fill(); rotText('NE555', x, y, '#6f7a85'); },
  ledbar(x, y) { const on = Math.floor(G.clock * 6) % 5; for (let i = 0; i < 5; i++) { const xx = x - 60 + i * 30, lit = i === on; if (lit) glow(xx, y, 22, '255,70,60', .6); ctx.fillStyle = lit ? 'rgb(255,90,70)' : 'rgba(255,90,70,.25)'; ctx.beginPath(); ctx.arc(xx, y, 9, 0, 6.28); ctx.fill(); ctx.fillStyle = '#8d99a3'; ctx.fillRect(xx - 4, y + 9, 2, 16); ctx.fillRect(xx + 2, y + 9, 2, 16); } },
  moon(x, y) { glow(x, y, 70, '230,236,255', .18); ctx.fillStyle = 'rgba(230,236,255,.75)'; ctx.beginPath(); ctx.arc(x, y, 30, 0, 6.28); ctx.fill(); ctx.fillStyle = THEMES.purple.board; ctx.beginPath(); ctx.arc(x + 14, y - 8, 27, 0, 6.28); ctx.fill(); },
  bell(x, y) { ctx.fillStyle = '#2a2d31'; rr(x - 26, y - 40, 52, 80, 10); ctx.fill(); ctx.fillStyle = '#c4ced6'; ctx.beginPath(); ctx.arc(x, y, 15, 0, 6.28); ctx.fill(); ctx.strokeStyle = 'rgba(232,238,244,.5)'; ctx.lineWidth = 2; for (let i = 0; i < 3; i++) { const q = (G.clock * .8 + i / 3) % 1; ctx.globalAlpha = .5 * (1 - q); ctx.beginPath(); ctx.arc(x, y, 30 + q * 60, -0.7, 0.7); ctx.stroke(); ctx.beginPath(); ctx.arc(x, y, 30 + q * 60, Math.PI - .7, Math.PI + .7); ctx.stroke(); } ctx.globalAlpha = 1; },
  speaker(x, y) { const k = 1 + Math.max(0, Math.sin(G.clock * 9)) * .06; ctx.fillStyle = '#16181b'; ctx.beginPath(); ctx.arc(x, y, 48, 0, 6.28); ctx.fill(); ctx.fillStyle = '#2a2d31'; ctx.beginPath(); ctx.arc(x, y, 38 * k, 0, 6.28); ctx.fill(); ctx.fillStyle = '#3a3e43'; ctx.beginPath(); ctx.arc(x, y, 14 * k, 0, 6.28); ctx.fill(); },
  tuner(x, y) { ctx.strokeStyle = '#aab4bd'; ctx.lineWidth = 2; const a = Math.sin(G.clock * .7) * .8; for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.arc(x, y + i * 7 - 18, 36, Math.PI + a, 2 * Math.PI + a); ctx.stroke(); ctx.beginPath(); ctx.arc(x, y + i * 7 - 14, 36, 0, Math.PI); ctx.stroke(); } ctx.fillStyle = '#c4ced6'; ctx.fillRect(x - 3, y - 50, 6, 100); },
  waves(x, y) { const g = ctx.createLinearGradient(x - 60, 0, x + 60, 0); g.addColorStop(0, '#2b2f34'); g.addColorStop(1, '#3a3e43'); ctx.fillStyle = g; rr(x - 60, y - 8, 120, 16, 8); ctx.fill(); ctx.strokeStyle = COL.copper; ctx.lineWidth = 2; for (let xx = x - 30; xx < x + 30; xx += 4) { ctx.beginPath(); ctx.moveTo(xx, y - 10); ctx.lineTo(xx + 2, y + 10); ctx.stroke(); } ctx.strokeStyle = 'rgba(160,220,255,.5)'; for (let i = 0; i < 3; i++) { const q = (G.clock * .6 + i / 3) % 1; ctx.globalAlpha = .6 * (1 - q); ctx.beginPath(); ctx.arc(x, y, 20 + q * 90, -2.6, -.54); ctx.stroke(); } ctx.globalAlpha = 1; },
  usbc(x, y) { ctx.fillStyle = '#c4ced6'; rr(x - 46, y - 16, 92, 32, 16); ctx.fill(); ctx.fillStyle = '#16181b'; rr(x - 38, y - 9, 76, 18, 9); ctx.fill(); ctx.fillStyle = '#d4af37'; for (let i = 0; i < 8; i++) ctx.fillRect(x - 28 + i * 8, y - 3, 4, 6); const on = Math.sin(G.clock * 3) > 0; ctx.fillStyle = on ? 'rgba(140,255,160,.9)' : 'rgba(140,255,160,.3)'; ctx.beginPath(); ctx.moveTo(x + 4, y - 60); ctx.lineTo(x - 12, y - 32); ctx.lineTo(x, y - 32); ctx.lineTo(x - 6, y - 10 - 14); ctx.lineTo(x + 14, y - 44); ctx.lineTo(x + 2, y - 44); ctx.closePath(); ctx.fill(); },
  toroidbig(x, y) { ctx.fillStyle = '#2b2f34'; ctx.beginPath(); ctx.arc(x, y, 50, 0, 6.28); ctx.fill(); ctx.strokeStyle = COL.copper; ctx.lineWidth = 3; for (let a = 0; a < 6.28; a += .2) { ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * 22, y + Math.sin(a) * 22); ctx.lineTo(x + Math.cos(a) * 50, y + Math.sin(a) * 50); ctx.stroke(); } ctx.fillStyle = THEMES.black.board; ctx.beginPath(); ctx.arc(x, y, 20, 0, 6.28); ctx.fill(); },
  knobs(x, y) { ['GAIN', 'TONE', 'LEVEL'].forEach((t, i) => { const xx = x - 60 + i * 60; ctx.fillStyle = '#16181b'; ctx.beginPath(); ctx.arc(xx, y - 20, 18, 0, 6.28); ctx.fill(); const a = -2.2 + i * 1.4 + Math.sin(G.clock + i) * .3; ctx.strokeStyle = '#ecf0f1'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(xx, y - 20); ctx.lineTo(xx + Math.cos(a) * 15, y - 20 + Math.sin(a) * 15); ctx.stroke(); font(700, 9); ctx.fillStyle = 'rgba(232,238,244,.6)'; ctx.textAlign = 'center'; ctx.fillText(t, xx, y + 10); }); ctx.fillStyle = '#c4ced6'; ctx.beginPath(); ctx.arc(x, y + 44, 14, 0, 6.28); ctx.fill(); },
  scope(x, y) { ctx.fillStyle = '#071a12'; rr(x - 70, y - 44, 140, 88, 6); ctx.fill(); ctx.strokeStyle = 'rgba(120,255,160,.15)'; ctx.lineWidth = 1; for (let i = 1; i < 4; i++) { ctx.beginPath(); ctx.moveTo(x - 70 + i * 35, y - 44); ctx.lineTo(x - 70 + i * 35, y + 44); ctx.stroke(); } ctx.strokeStyle = 'rgba(120,255,160,.85)'; ctx.lineWidth = 2; ctx.beginPath(); for (let i = 0; i <= 70; i++) { const v = Math.max(-.7, Math.min(.7, Math.sin(i / 6 + G.clock * 5) * 1.6)); i ? ctx.lineTo(x - 70 + i * 2, y - v * 40) : ctx.moveTo(x - 70, y - v * 40); } ctx.stroke(); },
  header(x, y) { for (const [dy, lab] of [[-30, 'D7 D6 D5 D4 D3 D2 D1 D0'], [30, 'A0 A1 A2 A3 A4 A5']]) { const n = dy < 0 ? 8 : 6; ctx.fillStyle = '#16181b'; ctx.fillRect(x - n * 9, y + dy - 7, n * 18, 14); ctx.fillStyle = '#d4af37'; for (let i = 0; i < n; i++) ctx.fillRect(x - n * 9 + 6 + i * 18, y + dy - 3, 6, 6); font(600, 8); ctx.fillStyle = 'rgba(232,238,244,.55)'; ctx.textAlign = 'center'; ctx.fillText(lab, x, y + dy + (dy < 0 ? -12 : 20)); } },
  atmega(x, y) { ctx.fillStyle = '#aab4bd'; for (let i = 0; i < 7; i++) { ctx.fillRect(x - 62 + i * 18, y - 30, 8, 8); ctx.fillRect(x - 62 + i * 18, y + 22, 8, 8); } ctx.fillStyle = '#16181b'; rr(x - 68, y - 22, 136, 44, 3); ctx.fill(); font(700, 11); ctx.fillStyle = '#6f7a85'; ctx.textAlign = 'center'; ctx.fillText('ATMEGA328P', x, y + 4); const on = Math.sin(G.clock * 4) > 0; ctx.fillStyle = on ? 'rgb(255,190,60)' : 'rgba(255,190,60,.25)'; ctx.fillRect(x + 80, y - 4, 10, 6); if (on) glow(x + 85, y, 14, '255,190,60', .5); font(700, 8); ctx.fillStyle = 'rgba(232,238,244,.55)'; ctx.fillText('L', x + 85, y + 18); },
  prop(x, y) { ctx.fillStyle = '#6d777f'; ctx.beginPath(); ctx.arc(x, y, 18, 0, 6.28); ctx.fill(); const a = G.clock * 25; ctx.fillStyle = 'rgba(200,210,220,.18)'; ctx.beginPath(); ctx.arc(x, y, 64, 0, 6.28); ctx.fill(); ctx.fillStyle = 'rgba(220,228,236,.7)'; for (const o of [0, Math.PI]) { ctx.save(); ctx.translate(x, y); ctx.rotate(a + o); rr(4, -5, 60, 10, 5); ctx.fill(); ctx.restore(); } ctx.fillStyle = '#c4ced6'; ctx.beginPath(); ctx.arc(x, y, 6, 0, 6.28); ctx.fill(); },
  imu(x, y) { ctx.fillStyle = '#16181b'; rr(x - 22, y - 22, 44, 44, 3); ctx.fill(); ctx.lineWidth = 3; const tilt = Math.sin(G.clock * 1.3) * .25; [['X', '#f08a72', tilt], ['Y', '#77c9a3', tilt - Math.PI / 2], ['Z', '#6dbcd6', tilt + 2.4]].forEach(([t, c, a]) => { ctx.strokeStyle = c; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * 60, y + Math.sin(a) * 60); ctx.stroke(); font(700, 11); ctx.fillStyle = c; ctx.textAlign = 'center'; ctx.fillText(t, x + Math.cos(a) * 72, y + Math.sin(a) * 72 + 4); }); },
  busbar(x, y) { for (const dy of [-26, 0, 26]) { const g = ctx.createLinearGradient(0, y + dy - 8, 0, y + dy + 8); g.addColorStop(0, '#e8a868'); g.addColorStop(1, '#8a5a2e'); ctx.fillStyle = g; rr(x - 80, y + dy - 8, 160, 16, 3); ctx.fill(); for (const xx of [x - 60, x + 60]) { ctx.fillStyle = '#c4ced6'; ctx.beginPath(); ctx.arc(xx, y + dy, 5, 0, 6.28); ctx.fill(); } } },
  heatsinkbig(x, y) { for (let i = 0; i < 9; i++) { const g = ctx.createLinearGradient(x - 70 + i * 16, 0, x - 60 + i * 16, 0); g.addColorStop(0, '#5d676f'); g.addColorStop(1, '#cfd6dc'); ctx.fillStyle = g; ctx.fillRect(x - 70 + i * 16, y - 50, 8, 90); } ctx.fillStyle = '#8d99a3'; ctx.fillRect(x - 74, y + 40, 148, 10); ctx.strokeStyle = 'rgba(255,150,80,.35)'; ctx.lineWidth = 2; for (let i = 0; i < 4; i++) { ctx.beginPath(); for (let t2 = 0; t2 < 50; t2 += 4) ctx.lineTo(x - 50 + i * 32 + Math.sin(t2 / 6 + G.clock * 4 + i) * 4, y - 56 - t2); ctx.stroke(); } },
  primary(x, y) { ctx.strokeStyle = COL.copper; ctx.lineWidth = 3; ctx.beginPath(); for (let a = 0; a < 6.28 * 5; a += .15) { const r2 = 8 + a * 2.6; ctx.lineTo(x + Math.cos(a) * r2, y + Math.sin(a) * r2 * .45); } ctx.stroke(); },
  toroidtop(x, y) { ctx.fillStyle = '#9aa3ab'; ctx.beginPath(); ctx.ellipse(x, y, 60, 18, 0, 0, 6.28); ctx.fill(); ctx.fillStyle = '#c4ced6'; ctx.beginPath(); ctx.ellipse(x, y - 4, 56, 12, 0, 0, 6.28); ctx.fill(); if (Math.sin(G.clock * 11) > .2) { ctx.strokeStyle = 'rgba(210,190,255,.85)'; ctx.lineWidth = 2; for (const s2 of [-1, 1]) { ctx.beginPath(); let px = x + s2 * 56, py = y; ctx.moveTo(px, py); for (let i = 0; i < 6; i++) { px += s2 * (10 + Math.random() * 10); py += (Math.random() - .5) * 26; ctx.lineTo(px, py); } ctx.stroke(); } } }
};
function drawProps(cam, L) {
  if (!L || !L.props) return;
  const par = 0.7, sp = 330, base = cam * par, i0 = Math.floor((base - 200) / sp), i1 = Math.floor((base + W + 200) / sp);
  ctx.save(); ctx.globalAlpha = 0.42;
  for (let i = i0; i <= i1; i++) {
    const kind = L.props[((i % L.props.length) + L.props.length) % L.props.length], h = ((i * 2654435761) >>> 0) / 4294967296;
    const top = H * 0.2, x = i * sp + 160 - base, y = top + h * Math.max(10, GROUND - top - 120);
    PROPS[kind](x, y);
  }
  ctx.restore();
}
function drawAmbient(amb) {
  if (amb === 'fireflies') { for (let i = 0; i < 14; i++) { const x = (i * 97 + Math.sin(G.clock * .5 + i) * 30 + 400) % W, y = 80 + (i * 53) % (GROUND - 140) + Math.sin(G.clock * .8 + i * 2) * 14, a = .4 + .4 * Math.sin(G.clock * 2 + i); glow(x, y, 9, '255,230,140', a * .6); ctx.fillStyle = `rgba(255,240,170,${a})`; ctx.fillRect(x - 1, y - 1, 2, 2); } }
  else if (amb === 'bits') { font(600, 9); ctx.textAlign = 'center'; for (let c = 0; c < 9; c++) { const x = 20 + c * 40, off = (G.clock * (30 + c * 7)) % 20; for (let r = 0; r < 30; r++) { const y = r * 20 + off; if (y > GROUND - 10) break; ctx.fillStyle = `rgba(120,230,240,${.05 + ((r * 7 + c * 3 + Math.floor(G.clock * 4)) % 9 === 0 ? .2 : 0)})`; ctx.fillText(((r * 31 + c * 17 + Math.floor(G.clock * 3)) % 3) ? '0' : '1', x, y); } } }
  else if (amb === 'heat') { ctx.strokeStyle = 'rgba(255,150,80,.07)'; ctx.lineWidth = 2; for (let i = 0; i < 8; i++) { ctx.beginPath(); const x0 = (i * 53 + G.clock * 10) % W; for (let y = GROUND; y > 40; y -= 8) ctx.lineTo(x0 + Math.sin(y / 20 + G.clock * 3 + i) * 5, y); ctx.stroke(); } }
  else if (amb === 'lightning') { const k = Math.floor(G.clock * 2.3); if ((k * 7919) % 5 === 0 && (G.clock * 2.3) % 1 < .12) { ctx.fillStyle = 'rgba(200,180,255,.10)'; ctx.fillRect(0, 0, W, GROUND); ctx.strokeStyle = 'rgba(220,200,255,.55)'; ctx.lineWidth = 2; let x = ((k * 131) % (W - 80)) + 40, y = 0; ctx.beginPath(); ctx.moveTo(x, y); while (y < GROUND * .7) { x += ((k * y * 13) % 30) - 15; y += 22; ctx.lineTo(x, y); } ctx.stroke(); } }
}
function drawBoardLayer(bg, tx, alpha) {
  ctx.globalAlpha = alpha;
  ctx.drawImage(bg.canvas, tx, 0, W, H); ctx.drawImage(bg.canvas, tx + W, 0, W, H);
  for (const off of [tx, tx + W]) {
    for (const ck of bg.clocks) { // a clock pulse running along its trace
      let d = (G.clock * ck.speed + ck.phase) % (ck.len + 40);
      for (const [a, b, s0, l] of ck.segs) if (d >= s0 && d <= s0 + l) { const k = (d - s0) / l, x = off + lerp(a[0], b[0], k), y = lerp(a[1], b[1], k); glow(x, y, 9, bg.glow, .55 * alpha); ctx.fillStyle = `rgba(255,255,255,${.8 * alpha})`; ctx.fillRect(x - 1.5, y - 1.5, 3, 3); }
    }
    for (const L of bg.leds) { const on = Math.sin(G.clock * L.rate + L.ph) > 0; ctx.fillStyle = `rgba(${L.col},${(on ? .95 : .18) * alpha})`; ctx.fillRect(off + L.x - 3, L.y - 2, 6, 4); if (on) glow(off + L.x, L.y, 12, L.col, .4 * alpha); }
  }
  ctx.globalAlpha = 1;
}

function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 3);
  const cw = innerWidth, ch = innerHeight;
  cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr);
  S = Math.min(cw / W, ch / H); OX = (cw - W * S) / 2; OY = (ch - H * S) / 2;
  for (const k in tiles) delete tiles[k];
  G.bg = buildTile(G.look); G.bgPrev = null; G.bgFade = 0;
}

function rotText(text, x, y, col) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(-Math.PI / 2);
  ctx.font = '600 10px "Chakra Petch", system-ui'; ctx.fillStyle = col; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, 0, 0); ctx.restore();
}

function drawPart(p, cx, by, bl, isTop) {
  if (bl < 18) return;
  const fx = p.fx, end = isTop ? by + bl : by; // end: the face at the gap
  if (p.kind === 'R') {
    const bw = 30, g = ctx.createLinearGradient(cx - bw / 2, 0, cx + bw / 2, 0);
    g.addColorStop(0, '#9c8461'); g.addColorStop(.45, '#e0c9a0'); g.addColorStop(1, '#8f7656');
    ctx.fillStyle = g; rr(cx - bw / 2, by, bw, bl, 11); ctx.fill();
    const order = isTop ? [.2, .33, .46, .8] : [.8, .67, .54, .2];
    p.bands.forEach((col, i) => { ctx.fillStyle = col; ctx.fillRect(cx - bw / 2 + 1, by + bl * order[i] - 3, bw - 2, 6); });
    if (fx > 0) { glow(cx, by + bl / 2, 40, '255,110,50', .45 * fx); ctx.fillStyle = `rgba(255,96,40,${.55 * fx})`; rr(cx - bw / 2, by, bw, bl, 11); ctx.fill(); }
  } else if (p.kind === 'C') {
    const bw = 38, g = ctx.createLinearGradient(cx - bw / 2, 0, cx + bw / 2, 0);
    g.addColorStop(0, '#1d3b52'); g.addColorStop(.5, '#3a6b8f'); g.addColorStop(1, '#1a3346');
    ctx.fillStyle = g; rr(cx - bw / 2, by, bw, bl, 6); ctx.fill();
    ctx.fillStyle = '#a9c3d3'; ctx.fillRect(cx - bw / 2 + 4, by + 3, 8, bl - 6);
    ctx.fillStyle = '#1d3b52'; for (let y = by + 10; y < by + bl - 10; y += 14) ctx.fillRect(cx - bw / 2 + 6, y, 4, 2);
    ctx.fillStyle = '#c4ced6'; ctx.fillRect(cx - bw / 2 + 2, isTop ? by + bl - 5 : by + 1, bw - 4, 4);
    if (fx > 0) { glow(cx, end, 44, '160,215,255', .5 * fx); ctx.fillStyle = `rgba(190,230,255,${.45 * fx})`; rr(cx - bw / 2, by, bw, bl, 6); ctx.fill(); }
  } else if (p.kind === 'L') {
    const bw = 30;
    if (fx > 0) { ctx.strokeStyle = `rgba(221,180,95,${.5 * fx})`; ctx.lineWidth = 1.5; for (let i = 1; i <= 3; i++) { const k = ((G.clock * 1.5 + i / 3) % 1); ctx.globalAlpha = (1 - k) * fx; ctx.beginPath(); ctx.ellipse(cx, end, 16 + k * 40, 6 + k * 18, 0, 0, 6.2832); ctx.stroke(); } ctx.globalAlpha = 1; }
    ctx.fillStyle = '#2b2f34'; rr(cx - bw / 2, by, bw, bl, 4); ctx.fill();
    ctx.lineCap = 'round';
    const glint = by + 6 + ((G.clock * 40 + cx * 3) % Math.max(6, bl - 10));
    for (let y = by + 6; y < by + bl - 4; y += 6) {
      ctx.strokeStyle = Math.abs(y - glint) < 4 ? '#ffd9a8' : fx > 0 ? `rgb(${201 + 54 * fx},${138 + 80 * fx},${74 + 60 * fx})` : COL.copper; ctx.lineWidth = 3.4; ctx.beginPath(); ctx.moveTo(cx - bw / 2 - 3, y); ctx.lineTo(cx + bw / 2 + 3, y + 3); ctx.stroke();
      ctx.strokeStyle = '#efb984'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(cx - bw / 2 - 2, y - .8); ctx.lineTo(cx + bw / 2 + 2, y + 2.2); ctx.stroke();
    }
  } else if (p.kind === 'U') {
    const bw = 30; let i = 0;
    const idle = Math.floor(G.clock * 3 + cx) % 8;
    for (let y = by + 7; y < by + bl - 8; y += 11, i++) {
      const lit = (fx > 0 && Math.floor(G.clock * 14 + i) % 3 === 0) || i === idle;
      ctx.fillStyle = lit ? COL.good : '#aab4bd'; ctx.fillRect(cx - bw / 2 - 5, y, 5, 5);
      ctx.fillStyle = fx > 0 && Math.floor(G.clock * 14 + i + 1) % 3 === 0 ? COL.good : '#aab4bd'; ctx.fillRect(cx + bw / 2, y, 5, 5);
    }
    ctx.fillStyle = '#1a1f25'; rr(cx - bw / 2, by, bw, bl, 3); ctx.fill();
    ctx.fillStyle = '#0b0e11'; ctx.beginPath(); ctx.arc(cx, end, 5, 0, 6.2832); ctx.fill();
    rotText(p.val, cx + 2, by + bl / 2, fx > 0 ? COL.good : '#8a96a1');
  } else if (p.kind === 'D') {
    const bw = 24;
    ctx.fillStyle = '#1b1d20'; rr(cx - bw / 2, by, bw, bl, 10); ctx.fill();
    ctx.fillStyle = '#c4ced6'; ctx.fillRect(cx - bw / 2 + 1, by + 8, bw - 2, 8); // cathode band towards the top: current flows up
    if (fx > 0) { glow(cx, end, 36, '119,201,163', .5 * fx); }
  } else if (p.kind === 'Q') {
    const bw = 32;
    ctx.strokeStyle = COL.lead; ctx.lineWidth = 2; ctx.beginPath();
    for (const o of [-9, 9]) { ctx.moveTo(cx + o, isTop ? by : by + bl); ctx.lineTo(cx + o, isTop ? by - 400 : by + bl + 400); }
    ctx.stroke();
    ctx.fillStyle = '#202326'; rr(cx - bw / 2, by, bw, bl, 6); ctx.fill();
    ctx.fillStyle = '#2f3438'; ctx.fillRect(cx - bw / 2 + 3, by + 3, 6, bl - 6);
    rotText(p.val, cx + 3, by + bl / 2, fx > 0 ? COL.cyan : '#8a96a1');
    if (fx > 0) glow(cx, end, 36, '109,188,214', .45 * fx);
  } else if (p.kind === 'E') {
    const bw = 30;
    ctx.fillStyle = '#d9d4c7'; rr(cx - bw / 2, by, bw, bl, 8); ctx.fill();
    ctx.fillStyle = '#aab4bd'; ctx.fillRect(cx - bw / 2, by, bw, 7); ctx.fillRect(cx - bw / 2, by + bl - 7, bw, 7);
    rotText(p.val, cx + 1, by + bl / 2, '#5b5548');
  } else drawLevelPart(p, cx, by, bl, isTop, fx, end);
}
function legs(cx, y0, y1, offs) { ctx.strokeStyle = COL.lead; ctx.lineWidth = 2; ctx.beginPath(); for (const o of offs) { ctx.moveTo(cx + o, y0); ctx.lineTo(cx + o, y1); } ctx.stroke(); }
function drawLevelPart(p, cx, by, bl, isTop, fx, end) {
  const k = p.kind, far = isTop ? by : by + bl; // far: the end away from the gap
  const seg = (len) => { len = Math.min(bl, len); return isTop ? [by + bl - len, len] : [by, len]; }; // a body sitting at the gap end
  if (k === 'B') { // a battery cell
    const bw = 30, g = ctx.createLinearGradient(cx - bw / 2, 0, cx + bw / 2, 0);
    g.addColorStop(0, '#1d2f5a'); g.addColorStop(.5, '#3a5ba8'); g.addColorStop(1, '#16244a');
    ctx.fillStyle = g; rr(cx - bw / 2, by, bw, bl, 5); ctx.fill();
    ctx.fillStyle = '#c4ced6'; ctx.fillRect(cx - bw / 2, by, bw, 5); ctx.fillRect(cx - bw / 2, by + bl - 5, bw, 5);
    ctx.fillRect(cx - 5, isTop ? by + bl : by - 4, 10, 4); // + nub at the gap
    ctx.fillStyle = '#c9a227'; ctx.fillRect(cx - bw / 2, by + bl * .42, bw, 4);
    rotText(p.val, cx + 1, by + bl * .7, '#c8d4ee');
    if (fx > 0) glow(cx, end, 40, '255,210,120', .5 * fx);
  } else if (k === 'A') { // an LED: legs, then the epoxy dome at the gap
    const [y, len] = seg(34); legs(cx, far, isTop ? y : y + len, [-5, 5]);
    const lit = .35 + .65 * fx + .08 * Math.sin(G.clock * 13 + cx); glow(cx, isTop ? y + len - 10 : y + 10, 26 + 40 * fx, p.rgb, .25 + .5 * fx);
    ctx.fillStyle = `rgba(${p.rgb},${.45 + .4 * lit})`; ctx.beginPath();
    if (isTop) { ctx.moveTo(cx - 12, y); ctx.lineTo(cx - 12, y + len - 12); ctx.arc(cx, y + len - 12, 12, Math.PI, 0, true); ctx.lineTo(cx + 12, y); }
    else { ctx.moveTo(cx - 12, y + len); ctx.lineTo(cx - 12, y + 12); ctx.arc(cx, y + 12, 12, Math.PI, 0); ctx.lineTo(cx + 12, y + len); }
    ctx.closePath(); ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillRect(cx - 8, isTop ? y + 4 : y + 8, 3, len - 14);
    ctx.fillStyle = `rgba(${p.rgb},.9)`; ctx.fillRect(cx - 14, isTop ? y : y + len - 3, 28, 3);
  } else if (k === 'S') { // a tact switch
    const [y, len] = seg(30); legs(cx, far, isTop ? y : y + len, [-11, 11]);
    ctx.fillStyle = '#1b1d20'; rr(cx - 16, y, 32, len, 3); ctx.fill(); ctx.strokeStyle = '#aab4bd'; ctx.lineWidth = 1.5; rr(cx - 16, y, 32, len, 3); ctx.stroke();
    const rad = fx > .5 ? 7 : 9; ctx.fillStyle = fx > .5 ? '#8f2a20' : '#c0392b'; ctx.beginPath(); ctx.arc(cx, y + len / 2, rad, 0, 6.28); ctx.fill();
  } else if (k === 'Z') { // a buzzer
    const [y, len] = seg(32); legs(cx, far, isTop ? y : y + len, [-7, 7]);
    ctx.fillStyle = '#16181b'; rr(cx - 19, y, 38, len, 6); ctx.fill(); ctx.fillStyle = '#2a2d31'; ctx.fillRect(cx - 19, isTop ? y + len - 5 : y, 38, 5);
    ctx.fillStyle = '#0a0b0d'; ctx.beginPath(); ctx.arc(cx, y + len / 2, 4, 0, 6.28); ctx.fill();
    if (fx > 0) { ctx.strokeStyle = `rgba(232,238,244,${.5 * fx})`; ctx.lineWidth = 1.5; for (let i = 1; i <= 3; i++) { const q = (G.clock * 3 + i / 3) % 1; ctx.globalAlpha = (1 - q) * fx; ctx.beginPath(); ctx.arc(cx, end, 10 + q * 34, isTop ? 0.3 : Math.PI + .3, isTop ? Math.PI - .3 : 2 * Math.PI - .3); ctx.stroke(); } ctx.globalAlpha = 1; }
  } else if (k === 'P') { // a light dependent resistor
    const [y, len] = seg(24); legs(cx, far, isTop ? y : y + len, [-6, 6]);
    if (fx > 0) glow(cx, y + len / 2, 40, '255,220,150', .45 * fx);
    ctx.fillStyle = '#b5652e'; ctx.beginPath(); ctx.ellipse(cx, y + len / 2, 16, len / 2, 0, 0, 6.28); ctx.fill();
    ctx.strokeStyle = '#4a2410'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(cx - 10, y + len / 2 - 4);
    for (let i = 0; i < 5; i++) { const xx = cx - 10 + i * 5; ctx.lineTo(xx + 2.5, y + len / 2 + (i % 2 ? -4 : 4)); } ctx.lineTo(cx + 12, y + len / 2); ctx.stroke();
  } else if (k === 'K') { // a potentiometer knob
    const [y, len] = seg(40); ctx.fillStyle = '#8d99a3'; ctx.fillRect(cx - 4, far < y ? far : y + len, 8, Math.abs((isTop ? y : y + len) - far));
    ctx.fillStyle = '#c4ced6'; rr(cx - 9, isTop ? y : y + len - 12, 18, 12, 2); ctx.fill();
    const ky = isTop ? y + 10 : y; ctx.fillStyle = '#16181b'; rr(cx - 17, ky, 34, len - 10, 6); ctx.fill();
    ctx.strokeStyle = '#2f3438'; ctx.lineWidth = 1; for (let xx = cx - 14; xx < cx + 15; xx += 4) { ctx.beginPath(); ctx.moveTo(xx, ky + 2); ctx.lineTo(xx, ky + len - 12); ctx.stroke(); }
    p.ang += fx * .08; const a = p.ang, mx = cx + Math.sin(a) * 12; ctx.strokeStyle = '#ecf0f1'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(mx, ky + 3); ctx.lineTo(mx, ky + len - 13); ctx.stroke();
  } else if (k === 'J') { // an audio jack
    const [y, len] = seg(54); legs(cx, far, isTop ? y : y + len, [-9, 0, 9]);
    ctx.fillStyle = '#1a1c1f'; rr(cx - 16, y, 32, len, 3); ctx.fill();
    const ny = isTop ? y + len - 10 : y; ctx.fillStyle = '#c4ced6'; ctx.fillRect(cx - 13, ny, 26, 10); ctx.fillStyle = '#0a0b0d'; ctx.beginPath(); ctx.arc(cx, ny + 5, 4, 0, 6.28); ctx.fill();
    if (fx > 0) glow(cx, end, 30, '200,210,220', .4 * fx);
  } else if (k === 'X') { // a quartz crystal can
    const [y, len] = seg(40); legs(cx, far, isTop ? y : y + len, [-6, 6]);
    const g = ctx.createLinearGradient(cx - 14, 0, cx + 14, 0); g.addColorStop(0, '#7d878f'); g.addColorStop(.5, '#eef2f5'); g.addColorStop(1, '#6d777f');
    ctx.fillStyle = g; rr(cx - 14, y, 28, len, 8); ctx.fill(); rotText(p.val, cx, y + len / 2, '#2a2f34');
    if (fx > 0) { ctx.fillStyle = `rgba(255,255,255,${.6 * fx})`; const sy = y + ((G.clock * 120) % len); ctx.fillRect(cx - 13, sy, 26, 2); }
  } else if (k === 'H') { // a pin header
    ctx.fillStyle = '#16181b'; ctx.fillRect(cx - 7, by, 14, bl); let i = 0;
    for (let y = by + 4; y < by + bl - 4; y += 10, i++) { ctx.fillStyle = fx > 0 && (i + Math.floor(G.clock * 12)) % 4 === 0 ? COL.good : '#d4af37'; ctx.fillRect(cx - 15, y, 30, 3); }
  } else if (k === 'T') { // a toroid inductor
    const [y, len] = seg(40); legs(cx, far, isTop ? y : y + len, [-10, 10]);
    const yc = y + len / 2, rad = Math.min(19, len / 2);
    if (fx > 0) { ctx.strokeStyle = `rgba(221,180,95,${.4 * fx})`; ctx.lineWidth = 1.2; for (let i = 1; i <= 2; i++) { ctx.beginPath(); ctx.arc(cx, yc, rad + 6 + ((G.clock * 30 + i * 12) % 24), 0, 6.28); ctx.stroke(); } }
    ctx.fillStyle = '#2b2f34'; ctx.beginPath(); ctx.arc(cx, yc, rad, 0, 6.28); ctx.fill();
    ctx.strokeStyle = COL.copper; ctx.lineWidth = 2.2; for (let a = 0; a < 6.28; a += .35) { ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * rad * .45, yc + Math.sin(a) * rad * .45); ctx.lineTo(cx + Math.cos(a) * rad, yc + Math.sin(a) * rad); ctx.stroke(); }
    ctx.fillStyle = COL.board; ctx.beginPath(); ctx.arc(cx, yc, rad * .4, 0, 6.28); ctx.fill();
  } else if (k === 'M') { // a drone motor with its propeller at the gap
    const [y, len] = seg(34); legs(cx, far, isTop ? y : y + len, [-8, 0, 8]);
    const g = ctx.createLinearGradient(cx - 17, 0, cx + 17, 0); g.addColorStop(0, '#6d777f'); g.addColorStop(.5, '#dfe5ea'); g.addColorStop(1, '#5d676f');
    ctx.fillStyle = g; rr(cx - 17, y, 34, len, 4); ctx.fill(); ctx.fillStyle = 'rgba(20,22,26,.6)'; for (let i = 0; i < 3; i++) ctx.fillRect(cx - 15, y + 6 + i * 8, 30, 2);
    p.ang += 0.25 + fx * .6; const py = isTop ? y + len + 2 : y - 2, sw = Math.abs(Math.cos(p.ang)) * 23 + 3;
    ctx.fillStyle = 'rgba(200,210,220,.85)'; rr(cx - sw, py - 2, sw * 2, 4, 2); ctx.fill(); ctx.fillStyle = '#c4ced6'; ctx.beginPath(); ctx.arc(cx, py, 3.5, 0, 6.28); ctx.fill();
  } else if (k === 'F') { // a film capacitor box
    const [y, len] = seg(46); legs(cx, far, isTop ? y : y + len, [-10, 10]);
    const g = ctx.createLinearGradient(cx - 17, 0, cx + 17, 0); g.addColorStop(0, '#b8902a'); g.addColorStop(.5, '#f0c94e'); g.addColorStop(1, '#a8801e');
    ctx.fillStyle = g; rr(cx - 17, y, 34, len, 4); ctx.fill(); rotText(p.val, cx + 1, y + len / 2, '#5a4410');
    if (fx > 0) glow(cx, end, 36, '255,224,138', .45 * fx);
  } else if (k === 'W') { // a heatsink
    ctx.fillStyle = '#6d777f'; ctx.fillRect(cx - 3, by, 6, bl);
    for (let y = by + 2; y < by + bl - 2; y += 6) { const g = ctx.createLinearGradient(cx - 20, 0, cx + 20, 0); g.addColorStop(0, '#5d676f'); g.addColorStop(.5, '#cfd6dc'); g.addColorStop(1, '#5d676f'); ctx.fillStyle = g; ctx.fillRect(cx - 20, y, 40, 3); }
    if (fx > 0) { ctx.strokeStyle = `rgba(255,150,80,${.45 * fx})`; ctx.lineWidth = 1.5; for (let i = -1; i <= 1; i++) { ctx.beginPath(); for (let t2 = 0; t2 < 30; t2 += 3) ctx.lineTo(cx + i * 10 + Math.sin(t2 / 4 + G.clock * 8) * 3, (isTop ? end + 4 : end - 4) + (isTop ? t2 : -t2)); ctx.stroke(); } }
  } else if (k === 'G') { // an IGBT power module
    const [y, len] = seg(72); legs(cx, far, isTop ? y : y + len, [-12, 12]);
    ctx.fillStyle = '#15171a'; rr(cx - 20, y, 40, len, 4); ctx.fill(); ctx.fillStyle = '#2a2e33'; ctx.fillRect(cx - 17, y + 4, 34, len - 8);
    for (const yy of [y + 9, y + len - 9]) { ctx.fillStyle = '#aab4bd'; ctx.beginPath(); ctx.arc(cx, yy, 4.5, 0, 6.28); ctx.fill(); ctx.strokeStyle = '#4a5056'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(cx - 3, yy); ctx.lineTo(cx + 3, yy); ctx.stroke(); }
    rotText(p.val, cx + 1, y + len / 2, fx > 0 ? '#bfe6ff' : '#8a96a1');
    if (fx > 0) glow(cx, end, 40, '190,230,255', .5 * fx);
  }
}

function drawHalf(g, p, x, y0, y1, isTop, edge) {
  const h = y1 - y0; if (h < 1) return;
  const bl = Math.min(84, h - 6), by = isTop ? y1 - bl - 2 : y0 + 2, cx = x + g.w / 2;
  ctx.save(); ctx.beginPath(); ctx.rect(x, y0, g.w, h); ctx.clip();
  if (g.style === 1) { // solid copper pour with a grid of vias
    ctx.fillStyle = '#3a2716'; ctx.fillRect(x, y0, g.w, h);
    ctx.fillStyle = 'rgba(201,138,74,.35)'; for (let yy = y0 + 6; yy < y1; yy += 12) for (let xx = x + 6 + ((yy / 12 | 0) % 2) * 6; xx < x + g.w; xx += 12) { ctx.beginPath(); ctx.arc(xx, yy, 2.2, 0, 6.2832); ctx.fill(); }
  } else if (g.style === 2) { // bare board inside a silkscreen outline
    ctx.fillStyle = 'rgba(16,35,42,.75)'; ctx.fillRect(x, y0, g.w, h);
    ctx.fillStyle = 'rgba(200,210,220,.10)'; for (let yy = y0 + 5; yy < y1; yy += 10) ctx.fillRect(x + 4, yy, g.w - 8, 1);
  } else {
    ctx.fillStyle = COL.pour; ctx.fillRect(x, y0, g.w, h);
    ctx.strokeStyle = 'rgba(109,188,214,.07)'; ctx.lineWidth = 1; ctx.beginPath();
    for (let k = 0; k < g.w + h; k += 9) { ctx.moveTo(x + k, y0); ctx.lineTo(x + k - h, y1); }
    ctx.stroke();
  }
  if (p.kind !== 'Q') {
    ctx.strokeStyle = COL.lead; ctx.lineWidth = 2; ctx.beginPath();
    if (isTop) { ctx.moveTo(cx, y0); ctx.lineTo(cx, by + 4); } else { ctx.moveTo(cx, by + bl - 4); ctx.lineTo(cx, y1); }
    ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = g.style === 2 ? 'rgba(220,228,236,.45)' : COL.pourLine; ctx.lineWidth = 1.5; ctx.strokeRect(x + .75, y0 + .75, g.w - 1.5, h - 1.5);
  // a second part further up the pillar, when there is room
  const p2 = isTop ? g.top2 : g.bot2, room = h - bl - 16;
  if (p2 && room > 46) { const bl2 = Math.min(64, room - 8), by2 = isTop ? by - 10 - bl2 : by + bl + 10; drawPart(p2, cx, by2, bl2, isTop); }
  drawPart(p, cx, by, bl, isTop);
  if (h - bl > 30 && !(p2 && room > 46)) {
    ctx.font = '600 10px "Chakra Petch", system-ui'; ctx.fillStyle = COL.silk; ctx.textAlign = 'center';
    ctx.fillText(p.id, cx + 13, isTop ? by - 8 : by + bl + 16);
  }
  const ey = isTop ? y1 : y0, fl = p.fx > 0 ? p.fx : 0;
  ctx.fillStyle = edge; ctx.globalAlpha = .25 + .4 * fl; ctx.fillRect(x - 2, ey - 4 - 3 * fl, g.w + 4, 8 + 6 * fl);
  ctx.globalAlpha = 1; ctx.fillRect(x, ey - 1.5, g.w, 3);
  const sh = ((G.clock * 0.9 + g.x * 0.013) % 1.6) / 1.6; // a glint travelling along the edge
  if (sh < 1) { ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.fillRect(x + sh * (g.w - 10), ey - 1.5, 10, 3); }
}

function bolt(x, y0, y1, wob) {
  ctx.beginPath(); ctx.moveTo(x, y0);
  const n = Math.max(3, Math.round(Math.abs(y1 - y0) / 9));
  for (let i = 1; i < n; i++) ctx.lineTo(x + (Math.random() * 2 - 1) * wob, lerp(y0, y1, i / n));
  ctx.lineTo(x, y1);
}

function drawSpecial(g, x, c, top, bot, t) {
  const cx = x + g.w / 2;
  if (g.type === 'diode') {
    const col = G.vy < 0 ? COL.good : COL.danger;
    ctx.strokeStyle = col; ctx.globalAlpha = .4; ctx.lineWidth = 2; ctx.setLineDash([4, 5]);
    ctx.beginPath(); ctx.moveTo(cx, top + 4); ctx.lineTo(cx, bot - 4); ctx.stroke(); ctx.setLineDash([]);
    ctx.globalAlpha = .8; ctx.lineWidth = 2.5; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(cx, c - 11); ctx.lineTo(cx - 11, c + 8); ctx.lineTo(cx + 11, c + 8); ctx.closePath(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx - 13, c - 11); ctx.lineTo(cx + 13, c - 11); ctx.stroke();
    ctx.globalAlpha = 1;
  } else if (g.type === 'arc') {
    const s = arcAt(g, t);
    ctx.fillStyle = '#c4ced6';
    ctx.beginPath(); ctx.moveTo(cx - 6, top); ctx.lineTo(cx + 6, top); ctx.lineTo(cx, top + 9); ctx.fill();
    ctx.beginPath(); ctx.moveTo(cx - 6, bot); ctx.lineTo(cx + 6, bot); ctx.lineTo(cx, bot - 9); ctx.fill();
    if (s.soon) { // the half that fires next warms up
      const ny0 = s.up ? c : top, ny1 = s.up ? bot : c;
      ctx.strokeStyle = 'rgba(221,180,95,.55)'; ctx.lineWidth = 2; ctx.setLineDash([3, 5]);
      ctx.beginPath(); ctx.moveTo(cx, ny0); ctx.lineTo(cx, ny1); ctx.stroke(); ctx.setLineDash([]);
    }
    if (s.on) {
      const y0 = s.up ? top + 8 : c, y1 = s.up ? c : bot - 8;
      glow(cx, (y0 + y1) / 2, Math.abs(y1 - y0) * 0.7, '190,235,255', .35);
      ctx.strokeStyle = 'rgba(160,220,255,.5)'; ctx.lineWidth = 6; bolt(cx, y0, y1, 7); ctx.stroke();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; bolt(cx, y0, y1, 6); ctx.stroke();
    }
    glow(cx, c, 14, '196,206,214', .3);
    ctx.fillStyle = '#c4ced6'; ctx.beginPath(); ctx.arc(cx, c, 5, 0, 6.2832); ctx.fill();
    ctx.fillStyle = COL.board; ctx.beginPath(); ctx.arc(cx, c, 2, 0, 6.2832); ctx.fill();
  } else if (g.type === 'fet') {
    if (g.open < 1) {
      const end = top + (1 - g.open) * (bot - top);
      ctx.fillStyle = '#3c4852'; ctx.fillRect(cx - 4, top, 8, end - top);
      ctx.fillStyle = COL.danger; ctx.globalAlpha = .7 + .3 * Math.sin(G.clock * 8); ctx.fillRect(cx - 4, end - 4, 8, 4); ctx.globalAlpha = 1;
      if (g.open === 0) { ctx.font = '700 11px "Chakra Petch", system-ui'; ctx.fillStyle = COL.danger; ctx.textAlign = 'center'; ctx.fillText('OFF', cx, c + 4); }
    }
  }
  if (g.type === 'ac') { ctx.font = '700 13px "Chakra Petch", system-ui'; ctx.fillStyle = 'rgba(221,180,95,.7)'; ctx.textAlign = 'center'; ctx.fillText('LC ~', cx, bot - 8); }
}

function zig(x0, y0, x1, y1) { // resistor zigzag along a wire
  const n = 6, dx = (x1 - x0) / n, dy = (y1 - y0) / n, len = Math.hypot(x1 - x0, y1 - y0), px = -(y1 - y0) / len * 4, py = (x1 - x0) / len * 4;
  ctx.moveTo(x0, y0); for (let i = 1; i < n; i++) { const s = i % 2 ? 1 : -1; ctx.lineTo(x0 + dx * i + px * s, y0 + dy * i + py * s); } ctx.lineTo(x1, y1);
}
function schematic(qz, sx, sy, w, h) {
  const x0 = sx + 16, x1 = sx + w - 14, y0 = sy + 18, y1 = sy + h - 8, my = (y0 + y1) / 2, L = qz.lab;
  ctx.strokeStyle = COL.cyan; ctx.lineWidth = 1.6; ctx.lineJoin = 'round'; ctx.beginPath();
  ctx.moveTo(x0, my - 5); ctx.lineTo(x0, y0); // battery on the left
  if (qz.kind === 'ohm' || qz.kind === 'series') {
    if (qz.kind === 'ohm') { const a = (x0 + x1) / 2 - 14; ctx.lineTo(a, y0); zig(a, y0, a + 28, y0); ctx.lineTo(x1, y0); }
    else { const a = x0 + 14, b = x1 - 42; ctx.lineTo(a, y0); zig(a, y0, a + 26, y0); ctx.lineTo(b, y0); zig(b, y0, b + 26, y0); ctx.lineTo(x1, y0); }
    ctx.lineTo(x1, y1); ctx.lineTo(x0, y1);
  } else if (qz.kind === 'par') {
    const xa = x1 - 30; ctx.lineTo(x1, y0); ctx.moveTo(xa, y0); ctx.lineTo(xa, y0 + 8); zig(xa, y0 + 8, xa, y1 - 8); ctx.lineTo(xa, y1);
    ctx.moveTo(x1, y0); ctx.lineTo(x1, y0 + 8); zig(x1, y0 + 8, x1, y1 - 8); ctx.lineTo(x1, y1); ctx.lineTo(x0, y1);
  } else { // divider
    ctx.lineTo(x1, y0); ctx.lineTo(x1, y0 + 4); zig(x1, y0 + 4, x1, my - 3); ctx.lineTo(x1, my + 3); zig(x1, my + 3, x1, y1 - 4); ctx.lineTo(x1, y1); ctx.lineTo(x0, y1);
    ctx.moveTo(x1, my); ctx.lineTo(x1 + 10, my);
  }
  ctx.lineTo(x0, my + 5); ctx.stroke();
  ctx.lineWidth = 2.2; ctx.beginPath(); ctx.moveTo(x0 - 9, my - 4); ctx.lineTo(x0 + 9, my - 4); ctx.moveTo(x0 - 5, my + 4); ctx.lineTo(x0 + 5, my + 4); ctx.stroke();
  ctx.font = '600 10px "Chakra Petch", system-ui'; ctx.fillStyle = COL.ink; ctx.textAlign = 'left';
  if (L.bat && L.bat !== '·') { ctx.fillStyle = L.bat === '?' ? COL.warn : COL.ink; ctx.fillText(L.bat, x0 + 8, my + 4); }
  ctx.fillStyle = L.r1 === '?' ? COL.warn : COL.ink; ctx.textAlign = 'center';
  if (qz.kind === 'ohm') ctx.fillText(L.r1, (x0 + x1) / 2, y0 - 7);
  else if (qz.kind === 'series') { ctx.fillText(L.r1, x0 + 27, y0 - 7); ctx.fillText(L.r2, x1 - 29, y0 - 7); }
  else if (qz.kind === 'par') { ctx.textAlign = 'right'; ctx.fillText(L.r1, x1 - 35, my + 4); ctx.textAlign = 'left'; ctx.fillText(L.r2, x1 + 5, my + 4); }
  else { ctx.textAlign = 'right'; ctx.fillText(L.r1, x1 - 6, (y0 + my) / 2 + 4); ctx.fillText(L.r2, x1 - 6, (my + y1) / 2 + 4); ctx.textAlign = 'left'; ctx.fillStyle = COL.warn; ctx.fillText('?', x1 + 12, my + 4); }
  if (L.i) { ctx.fillStyle = COL.ink; ctx.textAlign = 'center'; ctx.fillText('→ ' + L.i, (x0 + x1) / 2, y1 - 4); }
}
function drawQuizGate(g, x, c) {
  const ops = quizOpens(g, c); let prev = 0;
  ops.forEach((o, i) => {
    if (i === 0) drawHalf(g, g.top, x, 0, o.y0, true, COL.cyan);
    else { // the board between two answers
      ctx.fillStyle = COL.pour; ctx.fillRect(x, prev, g.w, o.y0 - prev); ctx.strokeStyle = COL.pourLine; ctx.lineWidth = 1.5; ctx.strokeRect(x + .75, prev + .75, g.w - 1.5, o.y0 - prev - 1.5);
      ctx.fillStyle = COL.cyan; ctx.fillRect(x, prev - 1.5, g.w, 3); ctx.fillRect(x, o.y0 - 1.5, g.w, 3);
      ctx.fillStyle = '#c4ced6'; for (let k = 0; k < 4; k++) ctx.fillRect(x + 8 + k * 12, (prev + o.y0) / 2 - 2, 6, 4);
    }
    prev = o.y1;
  });
  drawHalf(g, g.bot, x, prev, GROUND, false, COL.cyan);
  ops.forEach((o, i) => {
    const my = (o.y0 + o.y1) / 2, done = g.picked >= 0, right = i === g.quiz.correct;
    const col = done ? (right ? COL.good : i === g.picked ? COL.danger : 'rgba(147,162,177,.5)') : COL.warn;
    ctx.font = '700 15px "Chakra Petch", system-ui'; const tw = Math.max(54, ctx.measureText(g.quiz.answers[i]).width + 16);
    ctx.fillStyle = 'rgba(5,9,12,.82)'; rr(x + g.w / 2 - tw / 2, my - 14, tw, 28, 14); ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 1.5; rr(x + g.w / 2 - tw / 2, my - 14, tw, 28, 14); ctx.stroke();
    ctx.fillStyle = col; ctx.textAlign = 'center'; ctx.fillText(g.quiz.answers[i], x + g.w / 2, my + 5);
  });
}
function drawQuizCard() {
  const g = G.quiz; if (!g || g.passed) return;
  const qz = g.quiz, sx = 20, sy = 92, w = 320, h = 92;
  ctx.fillStyle = 'rgba(5,9,12,.86)'; rr(sx, sy, w, h, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(109,188,214,.6)'; ctx.lineWidth = 1.2; rr(sx, sy, w, h, 14); ctx.stroke();
  schematic(qz, sx + 6, sy + 4, 124, h - 8);
  ctx.textAlign = 'left'; ctx.fillStyle = COL.warn; ctx.font = '700 11px "Chakra Petch", system-ui'; ctx.fillText('CIRCUIT QUIZ · ' + (g.x - G.cam - PX > 0 ? Math.ceil((g.x - G.cam - PX) / speed() * 10) / 10 + ' s' : 'now'), sx + 142, sy + 22);
  ctx.fillStyle = COL.ink; ctx.font = '700 26px "Chakra Petch", system-ui'; ctx.fillText(qz.ask + ' = ?', sx + 142, sy + 52);
  ctx.fillStyle = COL.silk; ctx.font = '500 11px "Chakra Petch", system-ui'; ctx.fillText(qz.given, sx + 142, sy + 70);
  ctx.fillText('Right answer: overdrive boost', sx + 142, sy + 84);
}

function drawPickup(p, x, py) {
  if (p.kind === 'B') {
    const gx = p.g.x - (G.cam - (p.x - x)) , on = p.g.opening;
    ctx.strokeStyle = on ? COL.cyan : 'rgba(109,188,214,.3)'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(x + 9, py); ctx.lineTo(gx + p.g.w / 2 - 9 - 12, py); ctx.lineTo(gx + p.g.w / 2 - 9, py - 12); ctx.stroke();
    glow(x, py, 20, '109,188,214', .3 + .15 * Math.sin(G.clock * 6));
    ctx.fillStyle = COL.copper; ctx.beginPath(); ctx.arc(x, py, 9, 0, 6.2832); ctx.fill();
    ctx.fillStyle = COL.board; ctx.beginPath(); ctx.arc(x, py, 6.5, 0, 6.2832); ctx.fill();
    ctx.font = '700 10px "Chakra Petch", system-ui'; ctx.fillStyle = COL.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('B', x, py + .5); ctx.textBaseline = 'alphabetic';
    return;
  }
  if (p.taken) return;
  if (p.kind === 'V') {
    glow(x, py, 18, '221,180,95', .3 + .15 * Math.sin(G.clock * 6 + p.x));
    ctx.fillStyle = '#c9a227'; rr(x - 7, py - 7, 14, 17, 2); ctx.fill();
    ctx.fillStyle = '#1b1b1b'; ctx.fillRect(x - 7, py - 7, 14, 6);
    ctx.fillStyle = '#c4ced6'; ctx.fillRect(x - 5, py - 11, 4, 4); ctx.beginPath(); ctx.arc(x + 3.5, py - 9, 2.4, 0, 6.2832); ctx.fill();
    ctx.font = '700 8px "Chakra Petch", system-ui'; ctx.fillStyle = '#1b1b1b'; ctx.textAlign = 'center'; ctx.fillText('9V', x, py + 7);
    return;
  }
  glow(x, py, 17, '143,195,224', .35 + .2 * Math.sin(G.clock * 6 + p.x));
  ctx.fillStyle = '#2f5d80'; rr(x - 5.5, py - 8, 11, 16, 3); ctx.fill();
  ctx.fillStyle = '#a9c3d3'; ctx.fillRect(x - 4, py - 6, 3, 12);
  ctx.fillStyle = '#c4ced6'; ctx.fillRect(x - 4.5, py - 8, 9, 2);
}

function render(a) {
  const cam = lerp(G.pcam, G.cam, a), y = lerp(G.py, G.y, a), t = lerp(G.pt, G.t, a);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#05090c'; ctx.fillRect(0, 0, innerWidth, innerHeight);
  const sx = G.shake ? (Math.random() * 2 - 1) * G.shake : 0, sy = G.shake ? (Math.random() * 2 - 1) * G.shake : 0;
  ctx.setTransform(dpr * S, 0, 0, dpr * S, dpr * OX, dpr * OY);
  const tx = -((cam * 0.5) % W);
  // the board carries on, dimmed, past the fair play area (tall phones, wide screens)
  ctx.globalAlpha = .32;
  const L = -OX / S, T = -OY / S, RT = W + OX / S, B = H + OY / S;
  for (let yy = Math.floor(T / H) * H; yy < B; yy += H)
    for (let xx = tx + Math.floor((L - tx) / W) * W; xx < RT; xx += W) ctx.drawImage(G.bg.canvas, xx, yy, W, H);
  ctx.globalAlpha = 1;
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
  ctx.translate(sx, sy);
  drawBoardLayer(G.bg, tx, 1);
  if (G.bgPrev && G.bgFade > 0) drawBoardLayer(G.bgPrev, tx, G.bgFade);
  { const LL = G.look >= 0 ? LEVELS[G.look] : null; drawAmbient(LL && LL.amb); drawProps(cam, LL); }
  // inductor zones
  for (const z of G.zones) {
    const x0 = z.x0 - cam, x1 = z.x1 - cam; if (x1 < 0 || x0 > W) continue;
    ctx.fillStyle = 'rgba(221,180,95,.06)'; ctx.fillRect(x0, 0, x1 - x0, GROUND);
    ctx.strokeStyle = 'rgba(221,180,95,.10)'; ctx.lineWidth = 2;
    for (let x = x0 + 8; x < x1; x += 14) { ctx.beginPath(); ctx.ellipse(x, GROUND / 2, 7, GROUND / 2 - 30, 0, 0, 6.2832); ctx.stroke(); }
  }
  // gates
  for (const g of G.gates) {
    const x = g.x - cam; if (x > W + 30 || x + g.w < -30) continue;
    const c = gateC(g, t), top = c - g.gap / 2, bot = c + g.gap / 2;
    const edge = { ac: COL.warn, L: COL.warn, diode: COL.good, arc: '#c4ced6', fet: COL.cyan }[g.type] || COL.cyan;
    if (g.type === 'quiz') { drawQuizGate(g, x, c); continue; }
    drawHalf(g, g.top, x + g.ot, 0, top, true, edge);
    drawHalf(g, g.bot, x + g.ob, bot, GROUND, false, edge);
    drawSpecial(g, x, c, top, bot, t);
  }
  for (const p of G.pickups) {
    const x = p.x - cam; if (x < -20 || x > W + 60) continue;
    drawPickup(p, x, gateC(p.g, t) + p.off);
  }
  if (G.boost > 0 && G.state === 'play') { // overdrive streaks
    ctx.strokeStyle = 'rgba(221,180,95,.22)'; ctx.lineWidth = 1.5; ctx.beginPath();
    for (let i = 0; i < 14; i++) { const yy = (i * 47 + (G.clock * 900 * (i % 3 + 1)) % 37) % GROUND, xx = W - ((G.clock * 1400 + i * 97) % (W + 120)); ctx.moveTo(xx, yy); ctx.lineTo(xx + 50 + (i % 4) * 20, yy); }
    ctx.stroke();
  }
  // trail: the trace you lay down, hotter with more volts
  if (G.trail.length > 1) {
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    const tr = () => { ctx.beginPath(); G.trail.forEach((p, i) => i ? ctx.lineTo(p.x - cam, p.y) : ctx.moveTo(p.x - cam, p.y)); if (G.state !== 'dead') ctx.lineTo(PX, y); };
    const m = multOf(G.volts);
    ctx.strokeStyle = m >= 3 ? 'rgba(221,180,95,.25)' : 'rgba(109,188,214,.18)'; ctx.lineWidth = 9 + m * 1.5; tr(); ctx.stroke();
    ctx.strokeStyle = COL.copper; ctx.lineWidth = 3.5; tr(); ctx.stroke();
    ctx.strokeStyle = m >= 4 ? '#fff6d8' : 'rgba(239,185,132,.9)'; ctx.lineWidth = 1.2; tr(); ctx.stroke();
  }
  // player
  if (G.state !== 'dead' && !(G.inv > 0 && Math.floor(G.clock * 16) % 2)) {
    const m = multOf(G.volts), od = G.boost > 0 && !(G.boost < .5 && Math.floor(G.clock * 12) % 2);
    glow(PX, y, od ? 40 : 22 + m * 3, od || m >= 3 ? '221,200,140' : '109,188,214', od ? .8 : .55);
    ctx.strokeStyle = COL.hot; ctx.lineWidth = 1.2; ctx.globalAlpha = .8;
    for (let i = 0; i < 2 + m; i++) {
      let a0 = Math.random() * 6.2832, px = PX, pyy = y; ctx.beginPath(); ctx.moveTo(px, pyy);
      for (let s = 0; s < 3; s++) { a0 += (Math.random() - .5) * 1.4; px += Math.cos(a0) * (4 + m); pyy += Math.sin(a0) * (4 + m); ctx.lineTo(px, pyy); }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    const sq = G.squash || 0; ctx.fillStyle = od ? COL.warn : COL.cyan; ctx.beginPath(); ctx.ellipse(PX, y, R * (1 - .25 * sq), R * (1 + .3 * sq), 0, 0, 6.2832); ctx.fill();
    if (G.ring > 0) { ctx.strokeStyle = `rgba(221,180,95,${G.ring})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(PX, y, R + 6 + (1 - G.ring) * 30, 0, 6.2832); ctx.stroke(); }
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(PX, y, R * .5, 0, 6.2832); ctx.fill();
    if (G.shield) {
      ctx.strokeStyle = COL.warn; ctx.lineWidth = 2; ctx.setLineDash([5, 4]); ctx.lineDashOffset = -G.clock * 30;
      ctx.beginPath(); ctx.arc(PX, y, R + 7, 0, 6.2832); ctx.stroke(); ctx.setLineDash([]);
    }
  }
  for (const p of G.parts) { ctx.globalAlpha = Math.max(0, p.life / p.max); ctx.fillStyle = p.col; ctx.fillRect(p.x - cam - p.s / 2, p.y - p.s / 2, p.s, p.s); }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center'; ctx.font = '700 15px "Chakra Petch", system-ui';
  for (const p of G.pops) { ctx.globalAlpha = Math.min(1, p.life * 2); ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(5,9,12,.7)'; ctx.strokeText(p.text, p.x - cam, p.y); ctx.fillStyle = p.col; ctx.fillText(p.text, p.x - cam, p.y); }
  ctx.globalAlpha = 1;
  // ground rail
  const gg = ctx.createLinearGradient(0, GROUND, 0, H); gg.addColorStop(0, '#5a3d22'); gg.addColorStop(1, '#22180f');
  ctx.fillStyle = gg; ctx.fillRect(0, GROUND, W, H - GROUND);
  ctx.fillStyle = COL.copper; ctx.fillRect(0, GROUND, W, 2);
  ctx.font = '700 11px "Chakra Petch", system-ui'; ctx.fillStyle = 'rgba(232,200,160,.45)'; ctx.textAlign = 'left';
  for (let x = -(cam % 120); x < W; x += 120) { ctx.fillText('GND', x + 16, GROUND + 22); ctx.beginPath(); ctx.arc(x + 78, GROUND + 18, 3, 0, 6.2832); ctx.fill(); }
  // HUD
  if (G.state === 'play' || G.state === 'dead' || G.state === 'paused' || G.state === 'won') {
    ctx.textAlign = 'center'; ctx.font = '700 ' + Math.round(48 * (1 + .18 * (G.scorePop || 0))) + 'px "Chakra Petch", system-ui'; ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(5,9,12,.85)'; ctx.lineWidth = 7; ctx.strokeText(G.score, W / 2, 66);
    ctx.fillStyle = COL.ink; ctx.fillText(G.score, W / 2, 66);
    ctx.fillStyle = 'rgba(5,9,12,.62)'; rr(6, 10, 112, G.mode === 'daily' ? 84 : 66, 10); ctx.fill();
    ctx.textAlign = 'left'; ctx.font = '600 11px "Chakra Petch", system-ui';
    ctx.fillStyle = G.shield ? COL.warn : COL.silk; ctx.fillText(G.shield ? 'SHIELD READY' : 'CHARGE', 14, 22);
    for (let i = 0; i < 5; i++) { ctx.fillStyle = G.shield ? COL.warn : i < G.charge ? '#8fc3e0' : 'rgba(147,162,177,.2)'; rr(14 + i * 15, 28, 12, 7, 2); ctx.fill(); }
    const m = multOf(G.volts);
    ctx.fillStyle = COL.silk; ctx.fillText('VOLTS ' + G.volts.toFixed(1), 14, 54);
    ctx.fillStyle = 'rgba(147,162,177,.2)'; rr(14, 60, 72, 7, 3); ctx.fill();
    ctx.fillStyle = m >= 3 ? COL.warn : COL.cyan; rr(14, 60, Math.max(4, 72 * G.volts / 12), 7, 3); ctx.fill();
    ctx.fillStyle = 'rgba(232,238,244,.35)'; for (const v of [4, 7, 10]) ctx.fillRect(14 + 72 * v / 12, 59, 1, 9);
    ctx.font = '700 18px "Chakra Petch", system-ui'; ctx.fillStyle = m > 1 ? (m >= 3 ? COL.warn : COL.cyan) : 'rgba(147,162,177,.45)'; ctx.fillText('×' + m, 92, 68);
    if (G.mode === 'daily') { ctx.font = '600 11px "Chakra Petch", system-ui'; ctx.fillStyle = COL.silk; ctx.fillText('DAILY ' + today(), 14, 86); }
    if (G.level) {
      const Lv = G.level, C = CLASSES[Lv.cls], f = Math.min(1, G.score / Lv.target);
      ctx.fillStyle = 'rgba(5,9,12,.6)'; ctx.fillRect(0, 0, W, 5); ctx.fillStyle = C.col; ctx.fillRect(0, 0, W * f, 5);
      ctx.textAlign = 'center'; ctx.font = '600 11px "Chakra Petch", system-ui'; ctx.fillStyle = COL.silk;
      ctx.fillText('LEVEL ' + (Lv.i + 1) + ' · ' + Lv.name.toUpperCase() + ' · ' + Math.min(G.score, Lv.target) + ' / ' + Lv.target, W / 2, 84);
    }
    if (G.inL && G.state === 'play') {
      ctx.textAlign = 'center'; ctx.font = '600 12px "Chakra Petch", system-ui'; ctx.fillStyle = 'rgba(5,9,12,.7)';
      rr(W / 2 - 112, GROUND - 32, 224, 22, 11); ctx.fill(); ctx.fillStyle = COL.warn; ctx.fillText('INDUCTOR ZONE · the current lags', W / 2, GROUND - 17);
    }
    drawQuizCard();
    if (G.quizDone && !G.quiz) {
      const q = G.quizDone; ctx.globalAlpha = Math.min(1, q.life * 2); ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(5,9,12,.8)'; rr(W / 2 - 110, 96, 220, 34, 12); ctx.fill();
      ctx.font = '700 15px "Chakra Petch", system-ui'; ctx.fillStyle = q.ok ? COL.good : COL.danger;
      ctx.fillText((q.ok ? 'Correct! ' : 'Not quite: ') + q.text, W / 2, 118); ctx.globalAlpha = 1;
    }
    if (G.boost > 0 && G.state === 'play') {
      ctx.textAlign = 'center'; ctx.font = '700 13px "Chakra Petch", system-ui'; ctx.fillStyle = COL.warn; ctx.fillText('OVERDRIVE', W / 2, GROUND - 22);
      ctx.fillStyle = 'rgba(221,180,95,.25)'; rr(W / 2 - 50, GROUND - 16, 100, 5, 2); ctx.fill();
      ctx.fillStyle = COL.warn; rr(W / 2 - 50, GROUND - 16, 100 * G.boost / 2.4, 5, 2); ctx.fill();
    }
    if (G.banner && G.state === 'play' && !G.quiz && !G.quizDone) {
      const b = G.banner, al = Math.min(1, b.life * 3, (2.4 - b.life) * 6);
      ctx.globalAlpha = al; ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(5,9,12,.78)'; rr(W / 2 - 130, 96, 260, 50, 12); ctx.fill();
      ctx.strokeStyle = 'rgba(221,180,95,.5)'; ctx.lineWidth = 1; rr(W / 2 - 130, 96, 260, 50, 12); ctx.stroke();
      ctx.font = '700 16px "Chakra Petch", system-ui'; ctx.fillStyle = COL.warn; ctx.fillText(b.title, W / 2, 117);
      ctx.font = '500 13px "Chakra Petch", system-ui'; ctx.fillStyle = COL.ink; ctx.fillText(b.sub, W / 2, 136);
      ctx.globalAlpha = 1;
    }
  }
  if (G.state === 'ready') {
    ctx.textAlign = 'center'; ctx.globalAlpha = .65 + .35 * Math.sin(G.clock * 4);
    ctx.font = '700 22px "Chakra Petch", system-ui'; ctx.fillStyle = COL.ink; ctx.fillText('Tap to send current', W / 2, H * 0.62);
    ctx.globalAlpha = 1; ctx.font = '500 13px "Chakra Petch", system-ui'; ctx.fillStyle = COL.silk;
    if (G.level) {
      const Lv = G.level, C = CLASSES[Lv.cls];
      ctx.fillStyle = 'rgba(5,9,12,.78)'; rr(W / 2 - 140, H * 0.24 - 30, 280, 104, 14); ctx.fill();
      ctx.font = '700 12px "Chakra Petch", system-ui'; ctx.fillStyle = C.col; ctx.fillText('LEVEL ' + (Lv.i + 1) + ' · ' + C.name.toUpperCase(), W / 2, H * 0.24 - 8);
      ctx.font = '700 28px "Chakra Petch", system-ui'; ctx.fillStyle = COL.ink; ctx.fillText(Lv.name, W / 2, H * 0.24 + 22);
      ctx.font = '500 13px "Chakra Petch", system-ui'; ctx.fillStyle = COL.silk; ctx.fillText(Lv.circuit, W / 2, H * 0.24 + 42);
      ctx.fillStyle = COL.warn; ctx.fillText('Reach ' + Lv.target + ' points', W / 2, H * 0.24 + 62);
      ctx.fillStyle = COL.silk; ctx.fillText('Tap anywhere to start', W / 2, H * 0.62 + 24);
    } else ctx.fillText(G.mode === 'daily' ? 'Daily circuit · ' + today() : 'Endless', W / 2, H * 0.62 + 24);
  }
  if (G.flash > 0) { ctx.fillStyle = `rgba(240,138,114,${G.flash * .35})`; ctx.fillRect(-20, -20, W + 40, H + 40); }
  ctx.restore();
  ctx.strokeStyle = '#1f3540'; ctx.lineWidth = 2 / S; ctx.strokeRect(0, 0, W, H);
}

let held = false; // the jump button is down (Run mode jumps while held)
function setDims(runMode) { W = runMode ? RW : 360; H = runMode ? RH : 640; GROUND = runMode ? RFLOOR : H - 36; resize(); }
/* ============================================================
   RUN MODE: the spark rides the board to the beat (landscape).
   Every course is strung together from patterns with a fixed seed,
   so the same seed is always the same board.
   ============================================================ */
const RW = 640, RH = 296, RFLOOR = 250, RCEIL = 22, RPX = 150, RR = 8, RG = 2600, RJUMP = 760, RLAUNCH = 1080;
const RUNBPM = [96, 104, 108, 112, 118, 122, 126, 128, 136, 144, 160];
const RCLS = {
  easy:    { speed: 250, secs: 34, rest: 2,   pats: ['pin1', 'pin2', 'step', 'plat', 'batt', 'stairs'] },
  normal:  { speed: 280, secs: 42, rest: 1.5, pats: ['pin1', 'pin2', 'pin3', 'step', 'plat', 'stairs', 'blockpin', 'pad', 'via', 'clock', 'fly', 'batt'] },
  hard:    { speed: 312, secs: 50, rest: 1,   pats: ['pin2', 'pin3', 'step', 'plat', 'stairs', 'blockpin', 'pad', 'via', 'clock', 'fly', 'batt', 'flip', 'arc', 'double'] },
  extreme: { speed: 345, secs: 58, rest: 0.6, pats: ['pin3', 'stairs', 'blockpin', 'pad', 'clock', 'fly', 'flip', 'flip', 'arc', 'double', 'batt'] }
};
const SEED_CLASSES = ['easy', 'normal', 'normal', 'hard', 'extreme'];
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const seedCode = n => { let s = ''; n >>>= 0; for (let i = 0; i < 7; i++) { s = B32[n & 31] + s; n >>>= 5; } return 'VD-' + s.slice(0, 3) + '-' + s.slice(3); };
function parseSeed(str) { // anything typed becomes a seed; a VD code reads back to its own number
  const t = String(str || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16);
  if (!t) return null;
  const body = t.startsWith('VD') ? t.slice(2) : t;
  if (/^[0-9A-HJKMNP-TV-Z]{7}$/.test(body)) { let n = 0; for (const ch of body) n = (n * 32 + B32.indexOf(ch)) >>> 0; return n; }
  return hash('seed:' + t);
}

function makeCourse(seed, sections, look) {
  const r = rngFrom(seed), objs = [], o = v => (objs.push(v), v);
  const pins = (x, n, ceil) => { for (let i = 0; i < n; i++) o({ t: 'pin', x: x + i * 16, w: 14, ceil: !!ceil }); };
  const block = (x, h, w, kind, top) => o({ t: 'block', x, y: top !== undefined ? top : RFLOOR - h, w, h, kind: kind || 'chip', lab: ['U' + (1 + (r() * 30 | 0)), 'IC' + (1 + (r() * 9 | 0)), ''][r() * 3 | 0] });
  const PAT = {
    pin1: x => (pins(x, 1), x + 16), pin2: x => (pins(x, 2), x + 32), pin3: x => (pins(x, 3), x + 48),
    step: x => { const w = 70 + (r() * 40 | 0); block(x, 30 + (r() * 18 | 0), w); return x + w; },
    stairs: x => { block(x, 34, 60); block(x + 60, 68, 70); return x + 130; },
    plat: x => { const h = 54 + (r() * 12 | 0); o({ t: 'block', x: x + 40, y: RFLOOR - h - 12, w: 112, h: 12, kind: 'res' }); pins(x + 52, 5); return x + 170; },
    blockpin: x => { block(x, 40, 70); pins(x + 100, 2); return x + 132; },
    pad: x => { o({ t: 'pad', x, w: 28 }); block(x + 90, 18, 170, 'chip', RFLOOR - 150); pins(x + 60, 12); return x + 290; },
    flip: x => { o({ t: 'flip', x }); pins(x + 250, 2, true); pins(x + 350, 2, true); o({ t: 'flip', x: x + 470 }); return x + 640; },
    arc: x => { o({ t: 'arc', x, y1: RFLOOR - 58, ph: r() }); pins(x + 110, 1); return x + 126; },
    double: x => { block(x, 40, 54); pins(x + 56, 2); block(x + 90, 40, 54); return x + 144; },
    via: x => { o({ t: 'via', x }); pins(x + 120, 1); return x + 140; },
    clock: x => { o({ t: 'clock', x, mul: 1.3 }); pins(x + 220, 1); block(x + 420, 36, 80); o({ t: 'clock', x: x + 640, mul: 1 }); return x + 660; },
    fly: x => {
      o({ t: 'fly0', x }); let yc = (RCEIL + RFLOOR) / 2, cx = x + 140;
      for (let i = 0; i < 11; i++, cx += 52) {
        yc = clamp(yc + (r() * 2 - 1) * 28, RCEIL + 72, RFLOOR - 72);
        o({ t: 'fly', x: cx, y: RCEIL, w: 52, h: yc - 55 - RCEIL }); o({ t: 'fly', x: cx, y: yc + 55, w: 52, h: RFLOOR - yc - 55 });
      }
      o({ t: 'fly1', x: cx + 30 }); return cx + 200;
    },
    batt: x => { pins(x, 1); o({ t: 'batt', x: x + 7, y: RFLOOR - 82 }); return x + 16; }
  };
  let x = 520, last = '', prev = '';
  const secs = [];
  sections.forEach((cls, k) => {
    const C = RCLS[cls], beat = 60 / (sections.bpm || 120), bd = C.speed * beat, end = x + C.speed * (sections.secs || C.secs);
    secs.push({ x, cls, speed: C.speed, look: look(k) });
    while (x < end) {
      let p; do { p = C.pats[r() * C.pats.length | 0]; } while (p === last && p === prev && C.pats.length > 1);
      x += bd * (C.rest + r() * 0.8); x = Math.ceil(x / (bd / 2)) * (bd / 2); // start on a half beat
      x = PAT[p](x); prev = last; last = p;
      if (['step', 'stairs', 'blockpin', 'double', 'pad', 'plat'].includes(p)) x += 70; // room to land
    }
    if (k < sections.length - 1) { x += 260; o({ t: 'sect', x, k }); x += 420; }
  });
  x += 300; o({ t: 'finish', x });
  objs.sort((a, b) => a.x - b.x);
  return { seed, objs, secs, finish: x, len: x + 400 };
}

/* ---- the physics, shared by the game and the solver in tools/run-check.js ---- */
function runPhys(st, held, dt) {
  const C = st.course, m = st.mods, ev = st.events;
  const fresh = held && !st.prevHeld; st.prevHeld = held;
  let slow = 1;
  if (m.slowNear && !st.sim) for (let i = st.ci; i < C.objs.length && C.objs[i].x < st.x + 100; i++) if (C.objs[i].t === 'pin' && C.objs[i].x > st.x) { slow = 0.72; break; }
  dt *= slow;
  const px = st.x, sp = st.speed * st.mul;
  st.t += dt; st.x += sp * dt;
  while (st.oi < C.objs.length && C.objs[st.oi].x <= st.x) { // gates you pass through
    const g = C.objs[st.oi++];
    if (g.x <= px) continue;
    if (g.t === 'flip') { st.gs *= -1; ev.push('flip'); }
    else if (g.t === 'clock') { st.mul = 1 + (g.mul - 1) * (m.heatsink ? 0.4 : 1); ev.push('clock'); }
    else if (g.t === 'fly0') { st.fly = true; ev.push('fly'); }
    else if (g.t === 'fly1') st.fly = false;
    else if (g.t === 'via') { st.layer ^= 1; ev.push('via'); }
    else if (g.t === 'sect') { st.sect = g.k + 1; st.speed = C.secs[g.k + 1].speed; ev.push('sect'); }
    else if (g.t === 'finish') { ev.push('win'); return 'win'; }
  }
  const prevY = st.y, gs = st.gs;
  if (st.fly) { st.vy = clamp(st.vy + (held ? -1700 : 1700) * dt, -330, 330); }
  else {
    st.vy += RG * gs * dt;
    if (m.hover && held && !st.grounded && st.hover > 0 && st.vy * gs > 0) { st.vy *= 0.86; st.hover -= dt; }
    const maxF = m.maxFall || 900; if (st.vy * gs > maxF) st.vy = maxF * gs;
    if (held && st.grounded) { st.vy = -gs * RJUMP * (m.jumpMul || 1); st.grounded = false; st.air = m.airMax || 0; st.hover = 0.35; ev.push('jump'); }
    else if (fresh && !st.grounded && st.air > 0) { st.vy = -gs * RJUMP * (m.jumpMul || 1) * 0.9; st.air--; ev.push('air'); }
  }
  st.y += st.vy * dt; st.grounded = false;
  if (st.y + RR >= RFLOOR) { st.y = RFLOOR - RR; if (gs > 0 && !st.fly) { st.vy = 0; st.grounded = true; } else st.vy = Math.min(st.vy, 0); }
  if (st.y - RR <= RCEIL) { st.y = RCEIL + RR; if (gs < 0 && !st.fly) { st.vy = 0; st.grounded = true; } else st.vy = Math.max(st.vy, 0); }
  while (st.ci < C.objs.length && C.objs[st.ci].x + (C.objs[st.ci].w || 40) < st.x - 60) st.ci++;
  const inv = st.inv > 0; if (inv) st.inv -= dt;
  const pinH = m.tallPins ? 30 : 24;
  for (let i = st.ci; i < C.objs.length; i++) {
    const b = C.objs[i]; if (b.x > st.x + 40) break;
    if (b.t === 'block' || b.t === 'fly') {
      if (st.x + RR * 0.8 < b.x || st.x - RR * 0.8 > b.x + b.w || st.y + RR <= b.y || st.y - RR >= b.y + b.h) continue;
      if (b.t === 'fly') { if (!inv) return die(st, b); continue; }
      const pb = prevY + RR, pt = prevY - RR;
      if (gs > 0 && pb <= b.y + 6 && st.vy >= 0) { st.y = b.y - RR; st.vy = 0; st.grounded = true; }
      else if (gs < 0 && pt >= b.y + b.h - 6 && st.vy <= 0) { st.y = b.y + b.h + RR; st.vy = 0; st.grounded = true; }
      else if (pt >= b.y + b.h - 6) { st.y = b.y + b.h + RR; st.vy = Math.max(st.vy, 0); }
      else if (pb <= b.y + 6) { st.y = b.y - RR; st.vy = Math.min(st.vy, 0); }
      else if (!inv) return die(st, b);
    } else if (b.t === 'pin') {
      const y0 = b.ceil ? RCEIL : RFLOOR - pinH * 0.78, y1 = b.ceil ? RCEIL + pinH * 0.78 : RFLOOR;
      const dx = st.x - clamp(st.x, b.x + 3, b.x + b.w - 3), dy = st.y - clamp(st.y, y0, y1);
      if (dx * dx + dy * dy < (RR * 0.72) ** 2 && !inv) return die(st, b);
    } else if (b.t === 'pad') {
      if (gs > 0 && st.x > b.x - 2 && st.x < b.x + b.w + 2 && st.y + RR >= RFLOOR - 16 && st.vy >= 0) { st.vy = -RLAUNCH; st.grounded = false; st.air = m.airMax || 0; ev.push('pad'); }
    } else if (b.t === 'arc') {
      const on = ((st.t * (C.bpm / 60) + b.ph) % 1) < 0.5;
      if (on && Math.abs(st.x - b.x) < 10 && st.y - RR < b.y1 && !inv) return die(st, b);
    } else if (b.t === 'batt' && !st.sim && !b.taken) {
      const d = Math.hypot(st.x - b.x, st.y - b.y);
      if (m.magnet && d < 130) { b.x += (st.x - b.x) * 0.12; b.y += (st.y - b.y) * 0.12; }
      if (d < RR + 12) { b.taken = true; ev.push('batt'); }
    }
  }
  return null;
}
function die(st, b) { st.hitBy = b; return 'dead'; }

/* ---- parts you can collect in a seeded run ---- */
const ITEMS = {
  schottky:   { name: 'Schottky diode',     rar: 'common',   tags: ['diode'], icon: 'diode',   fx: 'Double jump',                        fact: 'Drops only 0.3 V, so there is power left to hop again.' },
  zener:      { name: 'Zener diode',        rar: 'common',   tags: ['diode'], icon: 'zener',   fx: 'You fall more slowly',               fact: 'Clamps a voltage at a fixed level, like a ceiling.' },
  led:        { name: 'LED',                rar: 'common',   tags: ['diode'], icon: 'led',     fx: 'Pins glow ahead; batteries worth more', fact: 'A diode that gives off light when current flows forward.' },
  opamp:      { name: 'Op-amp',             rar: 'common',   tags: ['chip'],  icon: 'opamp',   fx: 'Jumps 12% higher',                   fact: 'Amplifies the difference between its two inputs.' },
  decap:      { name: 'Decoupling cap',     rar: 'uncommon', tags: ['cap'],   icon: 'cap',     fx: 'Absorbs one short every section',    fact: 'Sits by a chip’s power pin and smooths the spikes.' },
  magnet:     { name: 'Inductor magnet',    rar: 'uncommon', tags: ['coil'],  icon: 'coil',    fx: 'Pulls batteries in',                 fact: 'A coil stores energy in its magnetic field.' },
  heatsink:   { name: 'Heatsink',           rar: 'uncommon', tags: [],        icon: 'fins',    fx: 'Clock gates speed you up less',      fact: 'Fins spread heat into the air so parts stay cool.' },
  relay:      { name: 'Relay',              rar: 'uncommon', tags: ['coil'],  icon: 'relay',   fx: 'Hold in the air to hover a moment',  fact: 'A coil that pulls a switch closed with a click.' },
  crystal:    { name: 'Crystal oscillator', rar: 'rare',     tags: ['clock'], icon: 'crystal', fx: 'Time slows near pins',               fact: 'Quartz that rings millions of times a second.' },
  fuse:       { name: 'Fuse',               rar: 'rare',     tags: [],        icon: 'fuse',    fx: 'Survive one short, then it blows',   fact: 'A thin wire that melts to protect the rest of the circuit.' },
  thermistor: { name: 'Thermistor',         rar: 'rare',     tags: [],        icon: 'therm',   fx: '+25% points per section cleared',    fact: 'Its resistance changes with temperature.' },
  solder:     { name: 'Solder bridge',      rar: 'cursed',   tags: [],        icon: 'solder',  fx: '×2 points, but pins grow taller',  fact: 'A short between two pads. Nobody wants one.' }
};
const RAR = { common: ['#7a4a2a', 'Common', 50], uncommon: ['#c0392b', 'Uncommon', 30], rare: ['#c9a227', 'Rare', 14], cursed: ['#4a5056', 'Cursed', 6] };
const SETS = [
  { id: 'rectifier', name: 'Bridge rectifier', fx: 'One more jump in the air', ok: s => s.items.filter(i => ITEMS[i].tags.includes('diode')).length >= 3 },
  { id: 'lctank', name: 'LC tank', fx: 'Batteries recharge your decoupling cap', ok: s => s.items.includes('magnet') && s.items.includes('decap') }
];
function modsFor(items) {
  const has = id => items.includes(id), n = id => items.filter(i => i === id).length;
  const s = { items };
  const set = SETS.filter(x => x.ok(s)).map(x => x.id);
  return { airMax: n('schottky') + (set.includes('rectifier') ? 1 : 0), maxFall: has('zener') ? 520 : 0, jumpMul: has('opamp') ? 1.12 : 1, hover: has('relay'),
    slowNear: has('crystal'), magnet: has('magnet'), heatsink: has('heatsink'), tallPins: has('solder'), sets: set };
}
function iconDraw(c, kind, x, y, k) { // part pictures for cards, the catalogue and the belt
  c.save(); c.translate(x, y); c.scale(k, k); c.lineCap = 'round';
  const leads = (len) => { c.fillStyle = '#8d99a3'; c.fillRect(-len, -1.5, len * 2, 3); };
  if (kind === 'diode' || kind === 'zener' || kind === 'led') {
    if (kind === 'led') { c.fillStyle = '#8d99a3'; c.fillRect(-6, 4, 2, 18); c.fillRect(4, 4, 2, 14); const g = c.createRadialGradient(0, -6, 2, 0, -4, 22); g.addColorStop(0, 'rgba(255,120,100,1)'); g.addColorStop(1, 'rgba(255,70,60,0)'); c.fillStyle = g; c.beginPath(); c.arc(0, -4, 22, 0, 6.28); c.fill(); c.fillStyle = 'rgba(255,90,70,.85)'; c.beginPath(); c.moveTo(-10, 6); c.lineTo(-10, -6); c.arc(0, -6, 10, Math.PI, 0); c.lineTo(10, 6); c.fill(); }
    else { leads(26); c.fillStyle = kind === 'zener' ? '#a33b2b' : '#1b1d20'; c.beginPath(); c.roundRect ? c.roundRect(-15, -8, 30, 16, 7) : c.rect(-15, -8, 30, 16); c.fill(); c.fillStyle = '#c4ced6'; c.fillRect(6, -8, 5, 16); }
  } else if (kind === 'opamp') { c.fillStyle = '#aab4bd'; for (let i = 0; i < 4; i++) { c.fillRect(-18 + i * 10, -18, 5, 5); c.fillRect(-18 + i * 10, 13, 5, 5); } c.fillStyle = '#1a1f25'; c.fillRect(-22, -13, 44, 26); c.strokeStyle = '#6dbcd6'; c.lineWidth = 1.8; c.beginPath(); c.moveTo(-8, -8); c.lineTo(9, 0); c.lineTo(-8, 8); c.closePath(); c.stroke(); }
  else if (kind === 'cap') { c.fillStyle = '#8d99a3'; c.fillRect(-7, 14, 2, 10); c.fillRect(5, 14, 2, 10); const g = c.createLinearGradient(-14, 0, 14, 0); g.addColorStop(0, '#1d3b52'); g.addColorStop(.5, '#3a6b8f'); g.addColorStop(1, '#1a3346'); c.fillStyle = g; c.fillRect(-14, -20, 28, 34); c.fillStyle = '#a9c3d3'; c.fillRect(-11, -17, 6, 28); }
  else if (kind === 'coil') { c.fillStyle = '#2b2f34'; c.fillRect(-16, -14, 32, 28); c.strokeStyle = '#c98a4a'; c.lineWidth = 3; for (let i = -12; i <= 12; i += 6) { c.beginPath(); c.moveTo(-19, i - 1); c.lineTo(19, i + 2); c.stroke(); } }
  else if (kind === 'fins') { for (let i = 0; i < 6; i++) { c.fillStyle = i % 2 ? '#cfd6dc' : '#8d99a3'; c.fillRect(-20 + i * 7, -18, 5, 30); } c.fillStyle = '#6d777f'; c.fillRect(-22, 12, 44, 6); }
  else if (kind === 'relay') { c.fillStyle = '#2c5fa8'; c.fillRect(-20, -15, 40, 30); c.fillStyle = 'rgba(255,255,255,.7)'; c.font = '700 8px sans-serif'; c.textAlign = 'center'; c.fillText('5V', 0, 3); }
  else if (kind === 'crystal') { c.fillStyle = '#8d99a3'; c.fillRect(-8, 8, 2, 14); c.fillRect(6, 8, 2, 14); const g = c.createLinearGradient(0, -12, 0, 12); g.addColorStop(0, '#eef2f5'); g.addColorStop(1, '#8a949c'); c.fillStyle = g; c.beginPath(); c.ellipse(0, 0, 26, 12, 0, 0, 6.28); c.fill(); c.fillStyle = '#2a2f34'; c.font = '700 8px sans-serif'; c.textAlign = 'center'; c.fillText('16.000', 0, 3); }
  else if (kind === 'fuse') { c.fillStyle = '#c4ced6'; c.fillRect(-26, -8, 9, 16); c.fillRect(17, -8, 9, 16); c.fillStyle = 'rgba(200,230,255,.3)'; c.fillRect(-17, -7, 34, 14); c.strokeStyle = '#e8b07a'; c.lineWidth = 1.3; c.beginPath(); c.moveTo(-17, 0); for (let i = 1; i < 8; i++) c.lineTo(-17 + i * 4.25, i % 2 ? -3 : 3); c.lineTo(17, 0); c.stroke(); }
  else if (kind === 'therm') { leads(24); c.fillStyle = '#2e7d4f'; c.beginPath(); c.arc(0, 0, 11, 0, 6.28); c.fill(); c.fillStyle = 'rgba(255,255,255,.6)'; c.font = '700 8px sans-serif'; c.textAlign = 'center'; c.fillText('NTC', 0, 3); }
  else if (kind === 'solder') { c.fillStyle = '#c98a4a'; c.fillRect(-22, -6, 14, 12); c.fillRect(8, -6, 14, 12); const g = c.createRadialGradient(0, -3, 1, 0, 0, 16); g.addColorStop(0, '#f2f4f6'); g.addColorStop(1, '#7d868e'); c.fillStyle = g; c.beginPath(); c.ellipse(0, 0, 18, 8, 0, 0, 6.28); c.fill(); }
  c.restore();
}

/* ---- music: a beat built from the circuit's clock ---- */
const music = {
  timer: null, next: 0, i: 0, bpm: 120, root: 110,
  start(bpm, root) { this.stop(); if (!sfx.ctx) return; this.bpm = bpm; this.root = root; this.next = sfx.ctx.currentTime + 0.06; this.i = 0; this.timer = setInterval(() => this.tick(), 25); },
  stop() { if (this.timer) clearInterval(this.timer); this.timer = null; },
  tick() {
    const c = sfx.ctx; if (!c) return; const half = 30 / this.bpm;
    while (this.next < c.currentTime + 0.12) { if (!sfx.muted) this.play(this.next - c.currentTime, this.i); this.next += half; this.i++; }
  },
  play(d, i) {
    if (i % 2 === 0) sfx.tone(140, 42, .13, 'sine', .22, d);
    else { const c = sfx.ctx, n = Math.floor(c.sampleRate * .03), b = c.createBuffer(1, n, c.sampleRate), x = b.getChannelData(0); for (let k = 0; k < n; k++) x[k] = (Math.random() * 2 - 1) * (1 - k / n); const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = b; f.type = 'highpass'; f.frequency.value = 7000; g.gain.value = .05; s.connect(f).connect(g).connect(c.destination); s.start(c.currentTime + Math.max(0, d)); }
    if (i % 4 === 0) { const step = [1, 1, 1.5, 1.335, 1, 1.2, 1.5, 0.89][(i / 4) % 8]; sfx.tone(this.root * step, this.root * step, .22, 'triangle', .07, d); }
    if (i % 8 === 6) sfx.tone(this.root * 4, this.root * 4.02, .08, 'square', .02, d);
  }
};

/* ---- run state and flow ---- */
const RS = { on: false };
const runProg = () => { const p = store.get('runprog', null), out = { unlocked: 1, best: {} }; if (p && typeof p === 'object' && !Array.isArray(p)) { out.unlocked = clamp(Math.floor(+p.unlocked) || 1, 1, LEVELS.length); if (p.best && typeof p.best === 'object') for (const k of Object.keys(p.best)) { const v = +p.best[k]; if (/^\d+$/.test(k) && +k < LEVELS.length && isFinite(v)) out.best[k] = clamp(Math.round(v), 0, 100); } } return out; };
const catalogue = () => { const c = store.get('catalogue', []); return Array.isArray(c) ? c.filter(id => typeof id === 'string' && ITEMS[id]) : []; };

function newRunState(course) {
  return { course, x: 0, y: RFLOOR - RR, vy: 0, gs: 1, grounded: true, fly: false, mul: 1, speed: course.secs[0].speed, layer: 0, t: 0, oi: 0, ci: 0,
    air: 0, hover: 0, inv: 0, sect: 0, prevHeld: false, events: [], mods: modsFor(RS.items || []), sim: false };
}
function startRun(kind, arg) { // kind: 'level' (arg = index) or 'seed' (arg = seed number)
  sfx.init(); music.stop();
  G.mode = 'run'; G.level = null; setDims(true); only(null); $('pauseBtn').hidden = false;
  Object.assign(RS, { on: true, kind, items: kind === 'seed' && RS.kind === 'seed' && RS.keepItems ? RS.items : [], keepItems: false, batts: 0, score: 0, decap: 0, fuse: false, attempts: (RS.kind === kind && RS.arg === arg ? RS.attempts : 0) + 1, arg, best: 0, parts: [], pops: [], trail: [], deadT: 0, won: false, banner: null, sectionsCleared: 0 });
  RS.items = [];
  const course = courseFor(kind, arg), lv = kind === 'level' ? LEVELS[arg] : null;
  RS.best = kind === 'level' ? runProg().best[arg] || 0 : store.num('seedbest.' + seedCode(arg));
  RS.course = course; RS.lv = lv; RS.st = newRunState(course); RS.prevX = 0; RS.prevY = RS.st.y;
  G.look = -2; setLook(course.secs[0].look);
  G.state = 'play'; G.clock = G.clock || 0;
  music.start(course.bpm, [110, 98, 123, 82, 110, 98, 87, 110, 73, 82, 65][course.secs[0].look] || 110);
  RS.banner = { title: lv ? lv.name : 'Seeded run · ' + seedCode(arg), sub: lv ? CLASSES[lv.cls].name + ' · ' + lv.circuit : 'Section 1 of 5 · Easy', life: 2.2 };
  checkRotate();
}
function courseFor(kind, arg) {
  if (kind === 'level') { const lv = LEVELS[arg], secs = [lv.cls]; secs.bpm = RUNBPM[arg]; const c = makeCourse(hash('run:' + arg), secs, () => arg); c.bpm = RUNBPM[arg]; return c; }
  const r = rngFrom(arg ^ 0x5eed), looks = SEED_CLASSES.map(cls => { const opts = LEVELS.filter(L => L.cls === cls); return opts[r() * opts.length | 0].i; });
  const secs = SEED_CLASSES.slice(); secs.bpm = 120 + (arg % 5) * 6; secs.secs = 15; const c = makeCourse(arg, secs, k => looks[k]); c.bpm = secs.bpm; return c;
}
function runRespawn() { // circuits: straight back to the start, like it should be
  const st = newRunState(RS.course); st.mods = modsFor(RS.items); RS.st = st; RS.prevX = 0; RS.prevY = st.y; RS.trail = []; RS.deadT = 0; RS.attempts++;
  for (const b of RS.course.objs) if (b.t === 'batt') { b.taken = false; if (b.x0 !== undefined) { b.x = b.x0; b.y = b.y0; } }
  G.state = 'play'; setLook(RS.course.secs[0].look); music.start(RS.course.bpm, music.root);
}
function runStep(dt) {
  const st = RS.st; if (!st) return;
  if (G.state === 'play' && !RS.rotWait) {
    RS.prevX = st.x; RS.prevY = st.y;
    for (const b of RS.course.objs) if (b.t === 'batt' && b.x0 === undefined) { b.x0 = b.x; b.y0 = b.y; }
    const res = runPhys(st, held, dt);
    for (const e of st.events.splice(0)) runEvent(e);
    if (res === 'dead') runDie(st.hitBy);
    else if (res === 'win') runWin();
    if (RS.kind === 'seed') RS.score = Math.floor((st.x / 10 + RS.batts * (RS.items.includes('led') ? 15 : 10)) * scoreMul());
    const last = RS.trail[RS.trail.length - 1];
    if (!last || st.x - last.x >= 4) RS.trail.push({ x: st.x, y: st.y });
    while (RS.trail.length && RS.trail[0].x < st.x - RPX - 20) RS.trail.shift();
    const k = st.sect; if (RS.course.secs[k] && G.look !== RS.course.secs[k].look) setLook(RS.course.secs[k].look);
  } else if (G.state === 'dead') {
    RS.deadT += dt;
    if (RS.deadT > 0.75 && !RS.overShown) { if (RS.kind === 'level') runRespawn(); else { RS.overShown = true; showRunOver(false); } }
  } else if (G.state === 'won') { RS.deadT += dt; if (RS.deadT > 1 && !RS.overShown) { RS.overShown = true; showRunOver(true); } }
  for (const p of RS.parts) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.grav * dt; p.life -= dt; }
  RS.parts = RS.parts.filter(p => p.life > 0);
  for (const p of RS.pops) { p.y -= 30 * dt; p.life -= dt; } RS.pops = RS.pops.filter(p => p.life > 0);
  if (RS.banner) { RS.banner.life -= dt; if (RS.banner.life <= 0) RS.banner = null; }
  G.shake = Math.max(0, G.shake - 28 * dt); G.flash = Math.max(0, G.flash - 2.5 * dt);
  if (G.bgFade > 0) G.bgFade = Math.max(0, G.bgFade - dt / 1.4);
}
const scoreMul = () => (RS.items.includes('solder') ? 2 : 1) * (RS.items.includes('thermistor') ? 1 + 0.25 * RS.sectionsCleared : 1);
function rburst(x, y, n, col, sp, life, grav) { for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, v = sp * (.3 + Math.random()); RS.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life, max: life, col, s: 1 + Math.random() * 2, grav: grav || 0 }); } }
function runEvent(e) {
  const st = RS.st;
  if (e === 'jump' || e === 'air') { sfx.tone(520, 980, .06, 'square', .035); if (e === 'air') rburst(st.x, st.y, 10, COL.warn, 90, .35); }
  else if (e === 'pad') { sfx.tone(300, 1400, .18, 'sawtooth', .05); rburst(st.x, st.y + 8, 16, COL.cyan, 140, .5); }
  else if (e === 'flip') { sfx.tone(900, 300, .2, 'triangle', .06); G.flash = .25; }
  else if (e === 'clock') { sfx.tone(600, 1200, .15, 'square', .04); }
  else if (e === 'via') { sfx.tone(400, 800, .2, 'sine', .06); rburst(st.x, st.y, 20, COL.copper, 160, .5); }
  else if (e === 'fly') sfx.tone(700, 900, .2, 'triangle', .05);
  else if (e === 'batt') {
    RS.batts++; RS.pops.push({ x: st.x, y: st.y - 20, text: '+' + (RS.items.includes('led') ? 15 : 10), col: COL.warn, life: .8 }); sfx.tone(500, 1300, .12, 'sawtooth', .04);
    if (RS.st.mods.sets.includes('lctank')) RS.decap = 1;
  } else if (e === 'sect') {
    RS.sectionsCleared++; music.stop();
    if (RS.kind === 'seed') openDrawer(RS.st.sect);
  }
}
function runDie(b) {
  const st = RS.st;
  if (RS.decap > 0 || (RS.items.includes('fuse') && !RS.fuse)) {
    if (RS.decap > 0) { RS.decap--; RS.pops.push({ x: st.x, y: st.y - 22, text: 'ABSORBED', col: COL.warn, life: 1 }); }
    else { RS.fuse = true; RS.pops.push({ x: st.x, y: st.y - 22, text: 'FUSE BLOWN', col: COL.danger, life: 1.2 }); }
    st.inv = 1.1; st.vy = -st.gs * 520; st.grounded = false; sfx.tone(1300, 220, .25, 'sawtooth', .05); G.shake = 5; return;
  }
  G.state = 'dead'; RS.deadT = 0; RS.overShown = false; G.shake = 10; G.flash = 1; music.stop();
  rburst(st.x, st.y, 46, COL.hot, 260, .8, 200); rburst(st.x, st.y, 18, COL.danger, 140, 1, 200);
  for (const p of RS.trail.slice(-30)) RS.parts.push({ x: p.x, y: p.y, vx: (Math.random() - .5) * 120, vy: -40 - Math.random() * 100, life: 1, max: 1, col: COL.copper, s: 2.5, grav: 420 });
  RS.trail = []; sfx.noise(.5); sfx.tone(320, 50, .4, 'sawtooth', .07);
  const pct = Math.min(99, Math.floor(100 * st.x / RS.course.finish));
  RS.lastPct = pct; RS.cause = b && b.t === 'pin' ? 'Touched an IC pin' : b && b.t === 'arc' ? 'Zapped by the spark gap' : b && b.t === 'fly' ? 'Hit a chip while flying' : 'Ran into the side of a part';
  if (RS.kind === 'level') { const pr = runProg(); if (pct > (pr.best[RS.arg] || 0)) { pr.best[RS.arg] = pct; store.set('runprog', pr); RS.best = pct; RS.pops.push({ x: st.x, y: st.y - 40, text: 'NEW BEST ' + pct + '%', col: COL.good, life: 1.2 }); } }
}
function runWin() {
  G.state = 'won'; RS.deadT = 0; RS.overShown = false; RS.won = true; music.stop();
  const st = RS.st; rburst(st.x, st.y, 60, COL.warn, 280, 1); rburst(st.x, st.y, 30, COL.good, 200, 1);
  [523, 659, 784, 1047].forEach((f, i) => sfx.tone(f, f, .18, 'triangle', .07, i * .11));
  if (RS.kind === 'level') { const pr = runProg(); pr.best[RS.arg] = 100; pr.unlocked = Math.max(pr.unlocked, Math.min(LEVELS.length, RS.arg + 2)); store.set('runprog', pr); }
}

/* ---- the parts drawer ---- */
function openDrawer(k) {
  G.state = 'drawer'; $('pauseBtn').hidden = true;
  const r = rngFrom((RS.arg ^ Math.imul(k + 1, 2654435761)) >>> 0), pool = Object.keys(ITEMS).filter(id => id === 'schottky' || !RS.items.includes(id)), offer = [];
  while (offer.length < 3 && pool.length) {
    const tot = pool.reduce((a, id) => a + RAR[ITEMS[id].rar][2], 0); let v = r() * tot, pick = pool[0];
    for (const id of pool) { v -= RAR[ITEMS[id].rar][2]; if (v <= 0) { pick = id; break; } }
    offer.push(pick); pool.splice(pool.indexOf(pick), 1);
  }
  $('drawerTitle').textContent = 'Section ' + k + ' of 5 cleared · next: ' + CLASSES[SEED_CLASSES[k]].name;
  $('drawerSeed').textContent = 'Seed ' + seedCode(RS.arg) + ' · same seed, same drawers';
  const box = $('drawerCards'); box.textContent = '';
  offer.forEach((id, i) => {
    const it = ITEMS[id], b = document.createElement('button'); b.className = 'card' + (it.rar === 'cursed' ? ' cursed' : '');
    const band = document.createElement('span'); band.className = 'band'; band.style.background = RAR[it.rar][0];
    const cv2 = document.createElement('canvas'); cv2.width = 240; cv2.height = 128; iconDraw(cv2.getContext('2d'), it.icon, 120, 64, 2.2);
    const rar = document.createElement('span'); rar.className = 'rar'; rar.textContent = RAR[it.rar][1]; rar.style.color = it.rar === 'common' ? '#c08a62' : RAR[it.rar][0] === '#4a5056' ? '#9aa3ab' : RAR[it.rar][0];
    const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = it.name;
    const fx = document.createElement('span'); fx.className = 'fx'; fx.textContent = it.fx;
    const fact = document.createElement('span'); fact.className = 'fact'; fact.textContent = it.fact;
    b.append(band, cv2, rar, nm, fx, fact);
    b.onclick = () => takeItem(id);
    box.append(b); if (i === 0) setTimeout(() => b.focus({ preventScroll: true }), 40);
  });
  only('drawer');
}
function takeItem(id) {
  const before = modsFor(RS.items).sets;
  RS.items.push(id);
  const cat = catalogue(); if (!cat.includes(id)) { cat.push(id); store.set('catalogue', cat); }
  const m = modsFor(RS.items); RS.st.mods = m;
  const newSet = m.sets.find(s => !before.includes(s));
  RS.decap = RS.items.includes('decap') ? 1 : 0;
  RS.banner = newSet ? { title: 'SET COMPLETE: ' + SETS.find(s => s.id === newSet).name, sub: SETS.find(s => s.id === newSet).fx, life: 2.6, set: true } : { title: ITEMS[id].name, sub: ITEMS[id].fx, life: 1.8 };
  only(null); G.state = 'play'; $('pauseBtn').hidden = false; sfx.tone(660, 1320, .15, 'triangle', .06);
  music.start(RS.course.bpm, music.root);
}

/* ---- run screens ---- */
function showRunMenu() {
  leaveRun(); only('runmenu');
  const pr = runProg(), nx = LEVELS[Math.min(pr.unlocked, LEVELS.length) - 1];
  $('runNext').textContent = pr.unlocked > 1 ? 'Next up: ' + nx.name + ' (' + CLASSES[nx.cls].name + ')' : '11 courses, from flashlight to Tesla coil';
  $('catCount').textContent = catalogue().length + ' of ' + Object.keys(ITEMS).length + ' found';
}
function leaveRun() { music.stop(); RS.on = false; if (G.mode === 'run') { G.mode = 'menu'; setDims(false); G.look = -2; setLook(-1); } G.state = 'menu'; $('pauseBtn').hidden = true; $('rotate').hidden = true; }
function showRunLevels() {
  only('runlevels'); const pr = runProg(), list = $('runLevelList'); list.textContent = ''; let lastCls = '';
  LEVELS.forEach((L, i) => {
    const C = CLASSES[L.cls], locked = i >= pr.unlocked, best = pr.best[i] || 0;
    if (L.cls !== lastCls) { const h = document.createElement('div'); h.className = 'cls'; h.style.color = C.col; h.textContent = C.name.toUpperCase(); list.append(h); lastCls = L.cls; }
    const b = document.createElement('button'); b.className = 'lvl' + (best >= 100 ? ' done' : ''); b.disabled = locked;
    const no = document.createElement('span'); no.className = 'no'; no.textContent = best >= 100 ? '✓' : String(i + 1);
    const mid = document.createElement('span'), nm = document.createElement('span'), ci = document.createElement('span');
    nm.className = 'nm'; nm.textContent = L.name; ci.className = 'ci'; ci.textContent = locked ? 'Locked: finish circuit ' + i : L.circuit; mid.append(nm, ci);
    const cl = document.createElement('span'); cl.className = 'cl'; cl.style.color = C.col; cl.textContent = best + '%'; const sub = document.createElement('span'); sub.textContent = RUNBPM[i] + ' bpm'; cl.append(sub);
    b.append(no, mid, cl); b.onclick = () => startRun('level', i); list.append(b);
  });
  const first = list.querySelector('.lvl:not(:disabled):not(.done)') || list.querySelector('.lvl'); setTimeout(() => first && first.focus(), 30);
}
function showSeedPanel(prefill) {
  only('seedpanel'); const inp = $('seedInput');
  inp.value = prefill || (RS.arg && RS.kind === 'seed' ? seedCode(RS.arg) : seedCode((Math.random() * 4294967296) >>> 0));
  const daily = hash('run-daily:' + today()), db = store.num('seedbest.' + seedCode(daily));
  $('seedDaily').textContent = 'Daily seed: ' + seedCode(daily) + (db ? ' · your best ' + db : '');
  $('seedDaily').onclick = () => { inp.value = seedCode(daily); };
  setTimeout(() => inp.focus(), 30);
}
function showCatalogue() {
  only('catalogue'); const cat = catalogue(), grid = $('catGrid'); grid.textContent = '';
  for (const id in ITEMS) {
    const it = ITEMS[id], found = cat.includes(id), d = document.createElement('div'); d.className = 'cat' + (found ? '' : ' unknown');
    const cv2 = document.createElement('canvas'); cv2.width = 120; cv2.height = 56; cv2.style.width = '60px'; cv2.style.height = '28px'; if (found) iconDraw(cv2.getContext('2d'), it.icon, 60, 28, 1);
    const b = document.createElement('b'), f = document.createElement('span'), t = document.createElement('span');
    b.textContent = found ? it.name : '???'; f.textContent = found ? it.fx : RAR[it.rar][1] + ' part, not found yet'; t.textContent = found ? it.fact : '';
    b.style.color = found ? (it.rar === 'common' ? '#e8eef4' : RAR[it.rar][0] === '#4a5056' ? '#9aa3ab' : RAR[it.rar][0]) : '';
    d.append(cv2, b, f, t); grid.append(d);
  }
}
function showRunOver(won) {
  $('pauseBtn').hidden = true;
  const level = RS.kind === 'level';
  $('roTitle').textContent = won ? (level ? 'Circuit complete!' : 'Run complete!') : 'Short circuit';
  $('roTitle').className = won ? 'ok' : '';
  $('roCause').textContent = won ? (level ? RS.lv.name + ' is powered. ' + RS.attempts + (RS.attempts === 1 ? ' attempt' : ' attempts') : 'Seed ' + seedCode(RS.arg)) : RS.cause + (level ? '' : ' · seed ' + seedCode(RS.arg));
  $('roScore').textContent = level ? (won ? '100%' : RS.lastPct + '%') : String(RS.score);
  let best = '';
  if (!level) { const key = 'seedbest.' + seedCode(RS.arg), prev = store.num(key); if (RS.score > prev) { store.set(key, RS.score); best = prev ? 'New best! (was ' + prev + ')' : 'New best!'; } else best = 'Best ' + prev; }
  $('roBest').textContent = best;
  $('roStats').textContent = level ? '' : 'Section ' + Math.min(5, RS.st.sect + 1) + ' of 5 · ' + RS.batts + ' batteries · ×' + (+scoreMul().toFixed(2)) + ' points';
  const belt = $('roParts'); belt.textContent = ''; for (const id of RS.items) { const s2 = document.createElement('span'); s2.textContent = ITEMS[id].name; belt.append(s2); }
  $('roRetry').textContent = level ? (won ? (RS.arg < LEVELS.length - 1 ? 'Next: ' + LEVELS[RS.arg + 1].name : 'Play a seeded run') : 'Try again') : 'Retry this seed';
  $('roNew').textContent = level ? 'Play again' : 'New seed';
  $('roMenu').textContent = level ? 'Circuits' : 'Menu';
  only('runover'); RS.overAt = performance.now(); setTimeout(() => $('roRetry').focus({ preventScroll: true }), 50);
}
function checkRotate() {
  const portrait = innerHeight > innerWidth * 1.1;
  RS.rotWait = G.mode === 'run' && portrait && !RS.rotOk && G.state === 'play';
  $('rotate').hidden = !RS.rotWait;
}

/* ---- drawing the run ---- */
function rPins(x, ceil, pinH, glowAhead) {
  const base = ceil ? RCEIL : RFLOOR, s = ceil ? 1 : -1;
  ctx.fillStyle = 'rgba(200,205,210,.35)'; ctx.beginPath(); ctx.ellipse(x + 7, base, 9, 3, 0, 0, 6.28); ctx.fill();
  const g = ctx.createLinearGradient(x, 0, x + 14, 0); g.addColorStop(0, '#7d8790'); g.addColorStop(.5, '#e4e9ee'); g.addColorStop(1, '#6d777f');
  ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(x, base); ctx.lineTo(x + 7, base + s * pinH); ctx.lineTo(x + 14, base); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = glowAhead ? 'rgba(255,90,70,.95)' : 'rgba(240,138,114,.55)'; ctx.lineWidth = glowAhead ? 1.8 : 1; ctx.stroke();
}
function rChip(x, y, w, h, lab) {
  ctx.fillStyle = '#aab4bd'; for (let px = x + 6; px < x + w - 6; px += 10) ctx.fillRect(px, y - 4, 5, 4);
  ctx.fillStyle = '#1a1f25'; rr(x, y, w, h, 3); ctx.fill();
  ctx.fillStyle = COL.cyan; ctx.fillRect(x, y, w, 2);
  ctx.fillStyle = '#0b0e11'; ctx.beginPath(); ctx.arc(x + 7, y + Math.min(h / 2, 12), 3, 0, 6.28); ctx.fill();
  if (lab && h > 16) { font(600, 9); ctx.fillStyle = '#8a96a1'; ctx.textAlign = 'center'; ctx.fillText(lab, x + w / 2, y + Math.min(h / 2 + 3, 20)); }
}
function rRes(x, y, w) {
  ctx.strokeStyle = COL.lead; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x + 2, y + 6); ctx.lineTo(x + 2, RFLOOR); ctx.moveTo(x + w - 2, y + 6); ctx.lineTo(x + w - 2, RFLOOR); ctx.stroke();
  const g = ctx.createLinearGradient(0, y, 0, y + 12); g.addColorStop(0, '#e0c9a0'); g.addColorStop(1, '#8f7656');
  ctx.fillStyle = g; rr(x, y, w, 12, 6); ctx.fill();
  ['#e67e22', '#ecf0f1', '#c0392b', '#c9a227'].forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(x + 14 + i * (w - 32) / 3.4, y + 1, 4, 10); });
  ctx.fillStyle = COL.cyan; ctx.fillRect(x + 6, y - 1, w - 12, 2);
}
function rGate(x, col, label, icon) {
  ctx.fillStyle = col.replace('rgb', 'rgba').replace(')', ',.10)'); ctx.fillRect(x - 12, RCEIL, 24, RFLOOR - RCEIL);
  ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.setLineDash([4, 5]); ctx.beginPath(); ctx.moveTo(x, RCEIL); ctx.lineTo(x, RFLOOR); ctx.stroke(); ctx.setLineDash([]);
  if (icon) icon(); font(700, 9); ctx.fillStyle = col; ctx.textAlign = 'center'; ctx.fillText(label, x, RFLOOR - 8);
}
function renderRun(a) {
  const st = RS.st, px = lerp(RS.prevX, st.x, a), py = lerp(RS.prevY, st.y, a), cam = px - RPX;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = '#05090c'; ctx.fillRect(0, 0, innerWidth, innerHeight);
  ctx.setTransform(dpr * S, 0, 0, dpr * S, dpr * OX, dpr * OY);
  const tx = -((cam * 0.5) % W);
  ctx.globalAlpha = .32; const L0 = -OX / S, T0 = -OY / S, R0 = W + OX / S, B0 = H + OY / S;
  for (let yy = Math.floor(T0 / H) * H; yy < B0; yy += H) for (let xx = tx + Math.floor((L0 - tx) / W) * W; xx < R0; xx += W) ctx.drawImage(G.bg.canvas, xx, yy, W, H);
  ctx.globalAlpha = 1;
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
  if (G.shake) ctx.translate((Math.random() * 2 - 1) * G.shake, (Math.random() * 2 - 1) * G.shake);
  drawBoardLayer(G.bg, tx, 1); if (G.bgPrev && G.bgFade > 0) drawBoardLayer(G.bgPrev, tx, G.bgFade);
  const LL = G.look >= 0 ? LEVELS[G.look] : null; drawAmbient(LL && LL.amb); drawProps(cam, LL);
  if (st.layer) { ctx.fillStyle = 'rgba(30,10,40,.28)'; ctx.fillRect(0, 0, W, H); font(700, 10); ctx.fillStyle = 'rgba(220,200,255,.6)'; ctx.textAlign = 'center'; ctx.fillText('BOTTOM LAYER', W / 2, RCEIL + 16); }
  // rails, with LEDs that light on the beat
  const beat = Math.floor(st.t * (RS.course.bpm / 60));
  for (const [y0, y1, lab] of [[0, RCEIL, 'VCC'], [RFLOOR, H, 'GND']]) {
    const g = ctx.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, '#5a3d22'); g.addColorStop(1, '#22180f'); ctx.fillStyle = g; ctx.fillRect(0, y0, W, y1 - y0);
    ctx.fillStyle = COL.copper; ctx.fillRect(0, lab === 'VCC' ? y1 - 2 : y0, W, 2);
    font(700, 11); ctx.fillStyle = 'rgba(232,200,160,.45)'; ctx.textAlign = 'left';
    for (let x = -(cam % 130); x < W; x += 130) ctx.fillText(lab, x + 10, (y0 + y1) / 2 + 4);
    for (let x = -(cam % 40), i = Math.floor(cam / 40); x < W; x += 40, i++) { const on = (i - beat) % 4 === 0, yy = lab === 'VCC' ? y1 - 7 : y0 + 9; ctx.fillStyle = on ? 'rgba(255,210,120,1)' : 'rgba(255,210,120,.18)'; ctx.fillRect(x - 4, yy - 2, 8, 4); if (on) glow(x, yy, 13, '255,210,120', .5); }
  }
  const pinH = st.mods.tallPins ? 30 : 24, led = RS.items.includes('led');
  for (let i = Math.max(0, st.ci - 4); i < RS.course.objs.length; i++) {
    const b = RS.course.objs[i], x = b.x - cam; if (x > W + 60) break; if (x + (b.w || 40) < -60) continue;
    if (b.t === 'pin') rPins(x, b.ceil, pinH, led && x > RPX && x < RPX + 220);
    else if (b.t === 'block') { if (b.kind === 'res') rRes(x, b.y, b.w); else rChip(x, b.y, b.w, b.h, b.lab); }
    else if (b.t === 'fly') { ctx.fillStyle = '#16191d'; ctx.fillRect(x, b.y, b.w, b.h); ctx.fillStyle = '#aab4bd'; for (let k = b.y + 6; k < b.y + b.h - 4; k += 10) { ctx.fillRect(x - 3, k, 3, 4); ctx.fillRect(x + b.w, k, 3, 4); } ctx.fillStyle = COL.cyan; ctx.fillRect(x, b.y === RCEIL ? b.y + b.h - 2 : b.y, b.w, 2); }
    else if (b.t === 'pad') { for (let k = 0; k < 3; k++) { ctx.globalAlpha = .7 - k * .2 + .2 * Math.sin(G.clock * 8 - k); ctx.strokeStyle = COL.cyan; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(x + 4, RFLOOR - 34 - k * 12); ctx.lineTo(x + 14, RFLOOR - 44 - k * 12); ctx.lineTo(x + 24, RFLOOR - 34 - k * 12); ctx.stroke(); } ctx.globalAlpha = 1; ctx.fillStyle = '#202326'; ctx.beginPath(); ctx.moveTo(x, RFLOOR); ctx.lineTo(x, RFLOOR - 12); ctx.arc(x + 14, RFLOOR - 12, 14, Math.PI, 0); ctx.lineTo(x + 28, RFLOOR); ctx.fill(); glow(x + 14, RFLOOR - 20, 18, '109,188,214', .6); ctx.fillStyle = COL.copper; ctx.beginPath(); ctx.arc(x + 14, RFLOOR - 20, 6, 0, 6.28); ctx.fill(); font(700, 8); ctx.fillStyle = '#071015'; ctx.textAlign = 'center'; ctx.fillText('B', x + 14, RFLOOR - 17); }
    else if (b.t === 'flip') rGate(x, 'rgb(119,201,163)', 'POLARITY', () => { const c = (RCEIL + RFLOOR) / 2; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(x, c - 12); ctx.lineTo(x - 11, c + 7); ctx.lineTo(x + 11, c + 7); ctx.closePath(); ctx.stroke(); ctx.beginPath(); ctx.moveTo(x - 13, c - 12); ctx.lineTo(x + 13, c - 12); ctx.stroke(); });
    else if (b.t === 'clock') rGate(x, b.mul > 1 ? 'rgb(221,180,95)' : 'rgb(147,162,177)', b.mul > 1 ? '16 MHz' : '8 MHz', () => { ctx.lineWidth = 2; for (let y = RCEIL + 20; y < RFLOOR - 30; y += 26) { ctx.beginPath(); ctx.moveTo(x - 7, y); ctx.lineTo(x + 2, y + 8); ctx.lineTo(x - 7, y + 16); ctx.stroke(); } });
    else if (b.t === 'fly0' || b.t === 'fly1') rGate(x, 'rgb(159,211,240)', b.t === 'fly0' ? 'HOLD TO FLY' : 'LAND', () => { if (b.t === 'fly0') { const g = ctx.createLinearGradient(x - 14, 0, x + 14, 0); g.addColorStop(0, '#1d3b52'); g.addColorStop(.5, '#3a6b8f'); g.addColorStop(1, '#1a3346'); ctx.fillStyle = g; rr(x - 14, 110, 28, 60, 5); ctx.fill(); ctx.fillStyle = '#a9c3d3'; ctx.fillRect(x - 11, 113, 6, 54); } });
    else if (b.t === 'via') { const c = (RCEIL + RFLOOR) / 2; glow(x, c, 46, '109,188,214', .3 + .1 * Math.sin(G.clock * 5)); ctx.strokeStyle = COL.copper; ctx.lineWidth = 7; ctx.beginPath(); ctx.ellipse(x, c, 16, 40, 0, 0, 6.28); ctx.stroke(); ctx.strokeStyle = '#efb984'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.ellipse(x, c, 16, 40, 0, 0, 6.28); ctx.stroke(); font(700, 9); ctx.fillStyle = COL.cyan; ctx.textAlign = 'center'; ctx.fillText('VIA', x, c - 50); }
    else if (b.t === 'arc') { const on = ((st.t * (RS.course.bpm / 60) + b.ph) % 1) < 0.5; ctx.fillStyle = '#c4ced6'; ctx.beginPath(); ctx.moveTo(x - 7, RCEIL); ctx.lineTo(x + 7, RCEIL); ctx.lineTo(x, RCEIL + 12); ctx.fill(); ctx.beginPath(); ctx.moveTo(x - 7, b.y1); ctx.lineTo(x + 7, b.y1); ctx.lineTo(x, b.y1 - 10); ctx.fill(); if (on) { glow(x, (RCEIL + b.y1) / 2, 70, '190,235,255', .3); ctx.strokeStyle = 'rgba(160,220,255,.5)'; ctx.lineWidth = 6; bolt(x, RCEIL + 10, b.y1 - 8, 7); ctx.stroke(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; bolt(x, RCEIL + 10, b.y1 - 8, 6); ctx.stroke(); } else { ctx.strokeStyle = 'rgba(221,180,95,.35)'; ctx.setLineDash([3, 6]); ctx.beginPath(); ctx.moveTo(x, RCEIL + 12); ctx.lineTo(x, b.y1 - 10); ctx.stroke(); ctx.setLineDash([]); } }
    else if (b.t === 'batt' && !b.taken) { glow(x, b.y, 16, '221,180,95', .4); ctx.fillStyle = '#c9a227'; rr(x - 7, b.y - 7, 14, 17, 2); ctx.fill(); ctx.fillStyle = '#1b1b1b'; ctx.fillRect(x - 7, b.y - 7, 14, 6); ctx.fillStyle = '#c4ced6'; ctx.fillRect(x - 5, b.y - 11, 4, 4); ctx.beginPath(); ctx.arc(x + 3.5, b.y - 9, 2.4, 0, 6.28); ctx.fill(); }
    else if (b.t === 'sect') { ctx.fillStyle = 'rgba(221,180,95,.12)'; ctx.fillRect(x - 20, RCEIL, 40, RFLOOR - RCEIL); font(700, 10); ctx.fillStyle = COL.warn; ctx.textAlign = 'center'; ctx.fillText('PARTS DRAWER', x, RCEIL + 30); }
    else if (b.t === 'finish') { ctx.fillStyle = '#16181b'; rr(x, RFLOOR - 120, 40, 120, 4); ctx.fill(); ctx.fillStyle = '#d4af37'; for (let k = 0; k < 6; k++) ctx.fillRect(x + 8, RFLOOR - 110 + k * 18, 24, 6); glow(x + 20, RFLOOR - 60, 60, '119,201,163', .3 + .15 * Math.sin(G.clock * 4)); font(700, 10); ctx.fillStyle = COL.good; ctx.textAlign = 'center'; ctx.fillText('OUTPUT', x + 20, RFLOOR - 128); }
  }
  // trail and spark
  if (RS.trail.length > 1) {
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    const tr = () => { ctx.beginPath(); RS.trail.forEach((p, i) => i ? ctx.lineTo(p.x - cam, p.y) : ctx.moveTo(p.x - cam, p.y)); if (G.state !== 'dead') ctx.lineTo(RPX, py); };
    ctx.strokeStyle = 'rgba(109,188,214,.2)'; ctx.lineWidth = 10; tr(); ctx.stroke(); ctx.strokeStyle = COL.copper; ctx.lineWidth = 3.5; tr(); ctx.stroke(); ctx.strokeStyle = 'rgba(239,185,132,.9)'; ctx.lineWidth = 1.2; tr(); ctx.stroke();
  }
  if (G.state !== 'dead' && !(st.inv > 0 && Math.floor(G.clock * 16) % 2)) {
    const flip = st.gs < 0, col = st.fly ? '159,211,240' : flip ? '119,201,163' : '109,188,214';
    glow(RPX, py, 26, col, .6);
    ctx.strokeStyle = COL.hot; ctx.lineWidth = 1.2; ctx.globalAlpha = .8;
    for (let i = 0; i < 4; i++) { let a0 = Math.random() * 6.28, qx = RPX, qy = py; ctx.beginPath(); ctx.moveTo(qx, qy); for (let s2 = 0; s2 < 3; s2++) { a0 += (Math.random() - .5) * 1.4; qx += Math.cos(a0) * 5; qy += Math.sin(a0) * 5; ctx.lineTo(qx, qy); } ctx.stroke(); }
    ctx.globalAlpha = 1; ctx.fillStyle = `rgb(${col})`; ctx.beginPath(); ctx.arc(RPX, py, RR, 0, 6.28); ctx.fill(); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(RPX, py, RR * .5, 0, 6.28); ctx.fill();
    if (RS.decap > 0) { ctx.strokeStyle = COL.warn; ctx.lineWidth = 2; ctx.setLineDash([5, 4]); ctx.lineDashOffset = -G.clock * 30; ctx.beginPath(); ctx.arc(RPX, py, RR + 7, 0, 6.28); ctx.stroke(); ctx.setLineDash([]); }
  }
  for (const p of RS.parts) { ctx.globalAlpha = Math.max(0, p.life / p.max); ctx.fillStyle = p.col; ctx.fillRect(p.x - cam - p.s / 2, p.y - p.s / 2, p.s, p.s); }
  ctx.globalAlpha = 1; font(700, 13); ctx.textAlign = 'center';
  for (const p of RS.pops) { ctx.globalAlpha = Math.min(1, p.life * 2); ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(5,9,12,.7)'; ctx.strokeText(p.text, p.x - cam, p.y); ctx.fillStyle = p.col; ctx.fillText(p.text, p.x - cam, p.y); }
  ctx.globalAlpha = 1;
  // HUD
  const pct = Math.min(100, Math.floor(100 * st.x / RS.course.finish)), lv = RS.lv, cc = lv ? CLASSES[lv.cls].col : CLASSES[RS.course.secs[st.sect].cls].col;
  ctx.fillStyle = 'rgba(5,9,12,.6)'; ctx.fillRect(0, 0, W, 4); ctx.fillStyle = cc; ctx.fillRect(0, 0, W * pct / 100, 4);
  if (RS.best > 0 && RS.best < 100) { ctx.fillStyle = COL.ink; ctx.fillRect(W * RS.best / 100 - 1, 0, 2, 7); }
  ctx.fillStyle = 'rgba(5,9,12,.85)'; rr(8, 6, 220, 20, 10); ctx.fill();
  font(700, 11); ctx.textAlign = 'left'; const left = lv ? 'RUN · ' + CLASSES[lv.cls].name.toUpperCase() + '  ' : 'SECTION ' + (st.sect + 1) + '/5 · ' + CLASSES[RS.course.secs[st.sect].cls].name.toUpperCase() + '  ';
  ctx.fillStyle = cc; ctx.fillText(left, 18, 20); ctx.fillStyle = COL.ink; ctx.fillText(lv ? lv.name : seedCode(RS.arg), 18 + ctx.measureText(left).width, 20);
  ctx.textAlign = 'right'; font(700, 22); ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(5,9,12,.8)';
  const big = RS.kind === 'seed' ? String(RS.score) : pct + '%'; ctx.strokeText(big, W - 118, 26); ctx.fillStyle = COL.ink; ctx.fillText(big, W - 118, 26);
  font(600, 10); ctx.fillStyle = COL.silk; ctx.fillText(RS.kind === 'seed' ? pct + '% · ' + RS.batts + ' batteries' : 'ATTEMPT ' + RS.attempts, W - 118, 40);
  if (RS.items.length) { ctx.fillStyle = 'rgba(5,9,12,.85)'; rr(8, RFLOOR + 6, Math.min(W - 16, 14 + RS.items.length * 30), 34, 9); ctx.fill(); RS.items.forEach((id, i) => iconDraw(ctx, ITEMS[id].icon, 26 + i * 30, RFLOOR + 23, .42)); }
  if (RS.banner) {
    const b = RS.banner, al = Math.min(1, b.life * 3); ctx.globalAlpha = al; ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(5,9,12,.82)'; rr(W / 2 - 160, 44, 320, 48, 12); ctx.fill(); ctx.strokeStyle = b.set ? '#8e44ad' : 'rgba(221,180,95,.5)'; ctx.lineWidth = b.set ? 2 : 1; rr(W / 2 - 160, 44, 320, 48, 12); ctx.stroke();
    font(700, 15); ctx.fillStyle = b.set ? '#c39bd3' : COL.warn; ctx.fillText(b.title, W / 2, 64); font(500, 12); ctx.fillStyle = COL.ink; ctx.fillText(b.sub, W / 2, 82); ctx.globalAlpha = 1;
  }
  if (st.t < 1.6 && G.state === 'play') { ctx.globalAlpha = Math.min(1, (1.6 - st.t) * 2); font(700, 16); ctx.textAlign = 'center'; ctx.fillStyle = COL.ink; ctx.fillText('Hold or tap to jump', W / 2, 150); ctx.globalAlpha = 1; }
  if (G.flash > 0) { ctx.fillStyle = `rgba(240,138,114,${G.flash * .3})`; ctx.fillRect(0, 0, W, H); }
  ctx.restore();
  ctx.strokeStyle = '#1f3540'; ctx.lineWidth = 2 / S; ctx.strokeRect(0, 0, W, H);
}

/* ---- headless solver for tools/run-check.js: proves a course can be finished ---- */
function runSolve(course, budget) {
  const base = newRunState(course); base.sim = true; base.mods = modsFor([]);
  const clone = s => Object.assign({}, s, { events: [] });
  const seen = new Set(), stack = [{ s: base, c: 0 }]; let best = 0, nodes = 0; budget = budget || 400000;
  while (stack.length) {
    const top = stack[stack.length - 1];
    if (top.c > 1) { stack.pop(); continue; }
    const hold = top.c === (top.s.fly ? 0 : 1); top.c++;
    const s = clone(top.s); let res = null;
    for (let i = 0; i < 4 && !res; i++) res = runPhys(s, hold, STEP);
    if (++nodes > budget) return { ok: false, best, nodes, why: 'budget' };
    if (res === 'win') return { ok: true, nodes };
    if (res === 'dead') { best = Math.max(best, s.x); continue; }
    const key = Math.round(s.x / 5) + ',' + Math.round(s.y / 3) + ',' + Math.round(s.vy / 50) + ',' + s.gs + (s.fly ? 'f' : '') + (s.grounded ? 'g' : '');
    if (seen.has(key)) continue; seen.add(key);
    best = Math.max(best, s.x); stack.push({ s, c: 0 });
  }
  return { ok: false, best, nodes, why: 'stuck' };
}

/* ---------- screens ---------- */
const bestKey = () => G.mode === 'daily' ? 'daily.' + today() : G.mode === 'level' ? 'level.' + G.level.i : 'endless';
function showMenu() { leaveRun(); only('menu'); }
function showTrace() {
  leaveRun(); G.state = 'menu'; $('pauseBtn').hidden = true;
  only('trace'); setLook(-1);
  const pr = progress(), nx = LEVELS[Math.min(pr.unlocked, LEVELS.length) - 1];
  $('nextLevel').textContent = pr.unlocked > 1 ? 'Next up: ' + nx.name + ' (' + CLASSES[nx.cls].name + ')' : 'Start with the flashlight';
  const be = store.num('endless'), bd = store.num('daily.' + today());
  $('bestEndless').textContent = 'Best ' + be + (be ? ' · ' + rankOf(be) : '');
  $('bestDaily').textContent = bd ? 'Today\'s best ' + bd : 'Same board for all';
}
const PANELS = ['menu', 'trace', 'levels', 'win', 'over', 'pause', 'runmenu', 'runlevels', 'seedpanel', 'drawer', 'runover', 'catalogue'];
const only = id => PANELS.forEach(p => $(p).hidden = p !== id);
function start(mode, levelIdx) {
  sfx.init(); if (G.mode === 'run' || W !== 360) leaveRun(); reset(mode);
  if (mode === 'level') { G.level = LEVELS[levelIdx]; G.nextQuiz = 9; setLook(levelIdx); } else setLook(0);
  G.dNow = prof(0).d;
  only(null); $('shareOut').textContent = '';
}
function showLevels() {
  G.state = 'menu'; $('pauseBtn').hidden = true; only('levels');
  const pr = progress(), list = $('levelList'); let lastCls = ''; list.textContent = '';
  LEVELS.forEach((L, i) => {
    const C = CLASSES[L.cls], locked = i >= pr.unlocked, best = pr.best[i] || 0, done = best >= L.target;
    if (L.cls !== lastCls) { const h = document.createElement('div'); h.className = 'cls'; h.style.color = C.col; h.textContent = C.name.toUpperCase(); list.append(h); lastCls = L.cls; }
    const b = document.createElement('button'); b.className = 'lvl' + (done ? ' done' : ''); b.disabled = locked;
    const no = document.createElement('span'); no.className = 'no'; no.textContent = done ? '\u2713' : String(i + 1);
    const mid = document.createElement('span'), nm = document.createElement('span'), ci = document.createElement('span');
    nm.className = 'nm'; nm.textContent = L.name; ci.className = 'ci'; ci.textContent = locked ? 'Locked: finish level ' + i : L.circuit; mid.append(nm, ci);
    const cl = document.createElement('span'); cl.className = 'cl'; cl.style.color = C.col; cl.textContent = L.target + ' pts';
    const sub = document.createElement('span'); sub.textContent = best ? 'best ' + best : ''; cl.append(sub);
    b.append(no, mid, cl); b.onclick = () => start('level', i); list.append(b);
  });
  const firstOpen = $('levelList').querySelector('.lvl:not(:disabled):not(.done)') || $('levelList').querySelector('.lvl');
  setTimeout(() => firstOpen && firstOpen.focus({ preventScroll: false }), 30);
}
function showWin() {
  const L = G.level, last = L.i === LEVELS.length - 1;
  $('winName').textContent = 'Level ' + (L.i + 1) + ' · ' + L.name + ': ' + L.circuit.toLowerCase();
  $('winScore').textContent = G.score;
  $('winBest').textContent = G.score > G.prevBest && G.prevBest ? 'New best! (was ' + G.prevBest + ')' : G.prevBest ? 'Best ' + Math.max(G.prevBest, G.score) : '';
  $('winStats').textContent = G.passed + ' gates · ' + G.tights + ' tight' + (G.quizTried ? ' · circuits ' + G.quizRight + '/' + G.quizTried : '');
  $('nextBtn').textContent = last ? 'Play endless' : 'Next: ' + LEVELS[L.i + 1].name;
  only('win'); G.overAt = performance.now();
  setTimeout(() => $('nextBtn').focus({ preventScroll: true }), 50);
}
function showOver() {
  const k = bestKey(), prev = store.num(k), isNew = G.score > prev;
  if (isNew) store.set(k, G.score);
  $('cause').textContent = G.why || (G.cause === 'gnd' ? 'Shorted to ground' : 'Shorted on ' + G.cause.id + ' · ' + G.cause.val);
  $('score').textContent = G.score; $('rank').textContent = rankOf(G.score);
  $('best').textContent = isNew ? (prev ? 'New best! (was ' + prev + ')' : 'New best!') : 'Best ' + prev;
  $('best').className = 'best' + (isNew ? ' new' : '');
  $('stats').textContent = G.passed + ' gates · ' + G.tights + ' tight · peak ' + G.peakV.toFixed(1) + ' V' + (G.quizTried ? ' · circuits ' + G.quizRight + '/' + G.quizTried : '');
  $('shareOut').textContent = '';
  if (G.level) $('stats').textContent += ' · reached ' + G.score + ' / ' + G.level.target;
  only('over'); G.overAt = performance.now();
  setTimeout(() => $('retry').focus({ preventScroll: true }), 50);
}
function pause() { if (G.state !== 'play') return; G.state = 'paused'; held = false; if (G.mode === 'run') music.stop(); $('pause').hidden = false; $('pauseBtn').hidden = true; }
function resume() { if (G.state !== 'paused') return; $('pause').hidden = true; G.state = 'play'; $('pauseBtn').hidden = false; sfx.init(); if (G.mode === 'run') music.start(RS.course.bpm, music.root); }
function setMute(m) {
  sfx.muted = m; store.set('muted', m);
  $('muteBtn').setAttribute('aria-label', m ? 'Sound off' : 'Sound on');
  $('muteIcon').setAttribute('d', m ? 'M4 9h4l5-4v14l-5-4H4zM17 9l5 6M22 9l-5 6' : 'M4 9h4l5-4v14l-5-4H4zM17 9a4 4 0 0 1 0 6M19.5 6.5a8 8 0 0 1 0 11');
}
const canRetry = () => G.state === 'dead' && G.overShown && performance.now() - G.overAt > 350;

$('playEndless').onclick = () => start('endless');
$('playLevels').onclick = showLevels;
$('levelsBack').onclick = showTrace; $('winLevels').onclick = showLevels;
$('nextBtn').onclick = () => { if (performance.now() - G.overAt < 350) return; const L = G.level; L.i === LEVELS.length - 1 ? start('endless') : start('level', L.i + 1); };
$('playDaily').onclick = () => start('daily');
$('retry').onclick = () => { if (canRetry()) start(G.mode, G.level && G.level.i); };
$('menuBtn').onclick = () => G.level ? showLevels() : showTrace(); $('quit').onclick = () => G.mode === 'run' ? (RS.kind === 'level' ? (leaveRun(), showRunLevels()) : showRunMenu()) : showTrace();
$('resume').onclick = resume; $('pauseBtn').onclick = () => { $('pauseBtn').blur(); pause(); };
$('pickRun').onclick = showRunMenu; $('pickTrace').onclick = showTrace; $('traceBack').onclick = showMenu; $('runBack').onclick = showMenu;
$('runCircuits').onclick = () => { leaveRun(); showRunLevels(); }; $('runSeeded').onclick = () => { leaveRun(); showSeedPanel(); }; $('runCatalogue').onclick = () => { leaveRun(); showCatalogue(); };
$('runLevelsBack').onclick = showRunMenu; $('seedBack').onclick = showRunMenu; $('catBack').onclick = showRunMenu;
const playSeed = () => { const n = parseSeed($('seedInput').value); if (n === null) { $('seedInput').focus(); return; } startRun('seed', n); };
$('seedPlay').onclick = playSeed; $('seedInput').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); playSeed(); } });
$('seedRandom').onclick = () => { $('seedInput').value = seedCode((Math.random() * 4294967296) >>> 0); };
$('seedCopy').onclick = () => { const n = parseSeed($('seedInput').value); if (n === null) return; const code = seedCode(n); $('seedInput').value = code; const link = location.protocol === 'https:' ? location.origin + location.pathname + '?seed=' + code : code; try { navigator.clipboard.writeText(link).then(() => { $('seedCopy').textContent = 'Copied'; setTimeout(() => $('seedCopy').textContent = 'Copy', 1200); }, () => {}); } catch (e) {} };
const roReady = () => performance.now() - (RS.overAt || 0) > 300;
$('roRetry').onclick = () => { if (!roReady()) return; if (RS.kind === 'level') { if (RS.won) { RS.arg < LEVELS.length - 1 ? startRun('level', RS.arg + 1) : (leaveRun(), showSeedPanel()); } else startRun('level', RS.arg); } else startRun('seed', RS.arg); };
$('roNew').onclick = () => { if (!roReady()) return; if (RS.kind === 'level') startRun('level', RS.arg); else { leaveRun(); showSeedPanel(seedCode((Math.random() * 4294967296) >>> 0)); } };
$('roMenu').onclick = () => { leaveRun(); RS.kind === 'level' ? showRunLevels() : showRunMenu(); };
$('rotateOk').onclick = () => { RS.rotOk = true; checkRotate(); };
$('muteBtn').onclick = () => { sfx.init(); setMute(!sfx.muted); };
$('shareBtn').onclick = () => {
  const text = 'Volt Dash · ' + (G.mode === 'daily' ? 'Daily circuit ' + today() : 'Endless') + '\nScore ' + G.score + ' · ' + rankOf(G.score) + '\n' + G.passed + ' gates, ' + G.tights + ' tight, peak ' + G.peakV.toFixed(1) + ' V' + (G.quizTried ? ', circuits ' + G.quizRight + '/' + G.quizTried : '') + '\nCan you beat it?';
  const done = ok => { $('shareOut').textContent = ok ? 'Copied. Paste it to a friend.' : text; };
  try { navigator.clipboard.writeText(text).then(() => done(true), () => done(false)); } catch (e) { done(false); }
};

cv.addEventListener('pointerdown', e => { e.preventDefault(); sfx.init(); held = true; if (G.mode === 'run') return; if (G.state === 'ready' || G.state === 'play') pulse(); }, { passive: false });
for (const ev of ['pointerup', 'pointercancel', 'blur']) addEventListener(ev, () => { held = false; });
addEventListener('keyup', e => { if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') held = false; });
addEventListener('keydown', e => {
  const k = e.code;
  if (e.repeat) { if (G.mode === 'run' && k === 'Space') e.preventDefault(); return; }
  if ((k === 'Space' || k === 'ArrowUp' || k === 'KeyW') && G.mode === 'run' && G.state === 'play') { e.preventDefault(); sfx.init(); held = true; return; }
  if (k === 'Space' || k === 'ArrowUp' || k === 'KeyW') {
    if (G.state === 'ready' || G.state === 'play') { e.preventDefault(); sfx.init(); pulse(); }
    else if (G.state === 'dead' && canRetry()) { e.preventDefault(); start(G.mode, G.level && G.level.i); }
    else if (G.state === 'paused') { e.preventDefault(); resume(); }
  } else if (k === 'Escape' || k === 'KeyP') { G.state === 'paused' ? resume() : pause(); }
  else if (k === 'KeyM') setMute(!sfx.muted);
  else if (k === 'Enter' && G.state === 'dead' && canRetry()) { e.preventDefault(); start(G.mode, G.level && G.level.i); }
});
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
addEventListener('resize', () => { resize(); if (G.mode === 'run') checkRotate(); });
cv.addEventListener('contextmenu', e => e.preventDefault());

G.look = -1; resize(); setMute(sfx.muted); showMenu();
{ const q = new URLSearchParams(location.search).get('seed'); const n = q ? parseSeed(q) : null; if (n !== null) { showRunMenu(); showSeedPanel(seedCode(n)); } }
if (document.fonts && document.fonts.load) document.fonts.load('600 12px "Chakra Petch"').then(() => resize(), () => {});

let last = performance.now(), acc = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now; G.clock += dt;
  const tdt = G.slowmo > 0 ? dt * 0.5 : dt; if (G.slowmo > 0) G.slowmo -= dt;
  const runMode = G.mode === 'run' && RS.st;
  if (G.state !== 'paused' && G.state !== 'drawer') { acc += tdt; while (acc >= STEP) { runMode ? runStep(STEP) : step(STEP); acc -= STEP; } } else acc = 0;
  runMode ? renderRun(G.state === 'paused' || G.state === 'drawer' ? 1 : acc / STEP) : render(G.state === 'paused' ? 1 : acc / STEP);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
window.VD = { G, RS, start, pulse, showMenu, showLevels, LEVELS, startRun, makeCourse, runSolve, courseFor, parseSeed, seedCode, RCLS, RUNBPM, SEED_CLASSES, hash, showRunMenu, showSeedPanel, showCatalogue, showRunLevels, setHeld: v => { held = v; } };
}
