// The Enigma page: the machine in the picture, the paper, and the panels.
// engine.js does the enciphering. The pictures come from the Mac app's renders.

import { ARMY, Enigma, FOURTH, ROTORS, groups, isSheet, letter, letters, readSheet, text, typed, unlink, writeLink, writeSheet } from './engine.js';
import help from './help.js';
import { closable, copy, el, showReading, toast } from './ui.js';

const $ = id => document.getElementById(id);
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem('enigma.' + k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem('enigma.' + k, JSON.stringify(v)); } catch { /* private mode or full */ } },
};

// MARK: State

const LINE = 15, LINES = 3, LONGEST = 20000;
const fresh = m => ({ machine: m, start: m.windows, typed: [], output: [], trail: [] });

/** The machine, where it started, what was typed and came out, and the rotor positions before
 *  each letter, so that Backspace can step back. */
let state, undos = [];
let pressed = null, lit = null, path = [], pressedAt = 0;
let view = 0, paperOffset = 0;            // lines the paper is scrolled back from its end
let signalOn = false, soundOn = store.get('sound') !== false;
const wheelPhase = [0, 0, 0, 0];          // which picture each wheel shows while it turns

function restore() {
  const s = store.get('state');
  if (!Enigma.valid(s?.machine) || !Array.isArray(s.start)) return fresh(new Enigma());
  // The typed letters are enough: running them again from the start gives the rest.
  const m = new Enigma(s.machine);
  m.windows = s.start;
  return enciphered(letters(String(s.typed)), fresh(m));
}
state = restore();
function enciphered(message, from) {
  const s = { machine: from.machine.copy(), start: from.start, typed: [...from.typed], output: [...from.output], trail: [...from.trail] };
  for (const k of message) {
    s.trail.push([...s.machine.positions]);
    path = s.machine.press(k);
    s.typed.push(k);
    s.output.push(path.at(-1));
  }
  return s;
}
let saving;
function save() {
  clearTimeout(saving);
  saving = setTimeout(saveNow, 300);
}
function saveNow() { clearTimeout(saving); store.set('state', { machine: state.machine, start: state.start, typed: text(state.typed) }); }
addEventListener('pagehide', saveNow);

const lineCount = () => Math.ceil(state.output.length / LINE);
const lastOffset = () => Math.max(0, lineCount() - LINES);

function press(key) {
  const before = [...state.machine.positions];
  state = enciphered([key], state);
  pressed = key; pressedAt = performance.now(); lit = path.at(-1); paperOffset = 0;
  state.machine.positions.forEach((p, i) => { if (p !== before[i]) spin(i + (state.machine.isM4 ? 1 : 0), 1); });
  play('down');
  $('lamp').textContent = 'Lamp ' + letter(lit);
  changed();
}
function release() {
  if (pressed === null) return;
  const stamp = pressedAt;
  // A quick tap still shows the key and lamp for long enough to see.
  setTimeout(() => {
    if (pressedAt !== stamp || pressed === null) return;
    pressed = lit = null;
    play('up');
    draw();
  }, Math.max(0, 140 - (performance.now() - stamp)));
}
function deleteLast() {
  if (!state.trail.length) return;
  state.machine.positions = state.trail.pop();
  state.typed.pop(); state.output.pop();
  path = []; paperOffset = 0;
  play('wheel'); changed();
}
function remember() {
  undos.push({ ...state, machine: state.machine.copy(), typed: [...state.typed], output: [...state.output], trail: [...state.trail] });
  if (undos.length > 50) undos.shift();
}
function undo() {
  if (!undos.length) return;
  state = undos.pop(); path = []; paperOffset = 0;
  changed();
}
/** Any change to the setup starts a new message slip, since the old text no longer matches it. */
function change(edit) {
  const m = state.machine.copy();
  edit(m);
  if (JSON.stringify(m) === JSON.stringify(state.machine)) return;
  remember();
  state = fresh(m); path = []; paperOffset = 0;
  changed();
}
function turn(slot, n) {
  change(m => { const w = m.windows; w[slot] = ((w[slot] + n) % 26 + 26) % 26; m.windows = w; });
  spin(slot, n); play('wheel');
}
function reset() {
  if (state.typed.length || text(state.machine.windows) !== text(state.start)) {
    remember();
    const m = state.machine.copy(); m.windows = state.start;
    state = fresh(m); path = []; paperOffset = 0;
  }
  play('wheel'); changed();
}
/** Settings, from the Bombe page or from someone who shared theirs, set up the machine and run any
 *  message that came with them. Anything else is enciphered. Returns whether anything happened. */
function enter(s) {
  s = unlink(s);
  if (isSheet(s)) {
    const sheet = readSheet(s);
    if (!sheet) { toast('Those settings are incomplete or damaged, so nothing was changed.'); return false; }
    remember();
    path = [];
    state = enciphered(sheet.message.slice(0, LONGEST), fresh(sheet.machine));
    if (!sheet.message.length) toast('Enigma is set up with the shared settings. Now enter the message.');
  } else {
    const all = typed(s), message = all.slice(0, LONGEST);
    if (!message.length) { toast('There are no letters in that text.'); return false; }
    if (all.length > LONGEST) toast(`Only the first ${LONGEST.toLocaleString()} letters were used.`);
    remember();
    state = enciphered(message, state);
  }
  paperOffset = lastOffset();   // start reading at the top
  play('wheel'); changed();
  $('typed').scrollTop = $('output').scrollTop = 0;
  return true;
}
function spin(slot, n) {
  (n > 0 ? [2, 1, 0] : [1, 2, 0]).forEach((f, i) => setTimeout(() => { wheelPhase[slot] = f; draw(); }, i * 35));
}
const copyOutput = () => state.output.length ? copy(groups(state.output).join(' '), 'Output copied') : toast('Nothing on the paper yet.');

// MARK: Sharing

/** The machine as it stood before the first letter, which is what the other person needs. */
function shared() { const m = state.machine.copy(); m.windows = state.start; return m; }
const sharedText = () => writeSheet(shared(), []).replace(/\nMessage: $/, '');
async function shareLink() {
  const url = location.href.split('#')[0] + writeLink(shared());
  // Phones and tablets have a good share sheet. On a computer, a copied link is easier to place.
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ title: 'Enigma settings', url }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  copy(url, 'Link copied');
}
/** Uses settings from the page's own address, then takes them out, so that a reload keeps what was typed since. */
function openLink() {
  if (!/^#key=/i.test(location.hash)) return;
  const link = location.hash;
  history.replaceState(null, '', location.pathname + location.search);
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  enter(link);
}
addEventListener('hashchange', () => { if (layout) openLink(); });

// MARK: Sounds, made here so that the page needs no recordings

const KNOCKS = {   // start, decay, tone in Hz, tone level, noise level of each knock
  down: [[0, .004, 2100, .10, .35], [.018, .028, 145, .55, .22], [.034, .007, 1500, .12, .30]],
  up: [[0, .006, 1300, .10, .18], [.012, .014, 260, .20, .08]],
  wheel: [[0, .005, 2600, .14, .26], [.022, .006, 1900, .10, .16]],
  plug: [[0, .012, 420, .30, .20], [.03, .005, 1700, .10, .20]],
};
// iPhones and iPads have two rules of their own, handled here as on the Typewriter page. A finger allows sound when it
// lifts, not when it lands. And the silent switch mutes plain web audio, unless the page says that it plays media.
const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
let audio, silence, missed, tries = 0;
const buffers = {};
function ignoreSilentSwitch() {
  if (!isApple) return;
  if (navigator.audioSession) { try { navigator.audioSession.type = soundOn ? 'playback' : 'auto'; } catch { /* the recording may still do it */ } }
  // Some iPhones ignore that setting, but go by a recording being played. This one is a second of silence.
  if (!silence) {
    const bytes = new Uint8Array(44 + 8000).fill(128), v = new DataView(bytes.buffer), word = (at, t) => bytes.set([...t].map(c => c.charCodeAt(0)), at);
    word(0, 'RIFF'); v.setUint32(4, 8036, true); word(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); word(36, 'data'); v.setUint32(40, 8000, true);
    silence = new Audio('data:audio/wav;base64,' + btoa(String.fromCharCode(...bytes)));
    silence.loop = true;
  }
  if (!soundOn || document.hidden) silence.pause(); else if (silence.paused) silence.play().catch(() => {});
}
/** Starts the sound. Call from a key, a click or a lifted finger, as often as you like. */
function wake() {
  const Context = self.AudioContext || self.webkitAudioContext;
  if (!soundOn || !Context) return;
  if (!silence || silence.paused) ignoreSilentSwitch();
  if (audio?.state === 'running') return;
  try {
    // One that will not start after a few taps is stuck, which can happen after a phone call. Begin again.
    if (audio && ++tries > 6) { audio.close().catch(() => {}); audio = null; }
    if (!audio) {
      tries = 0;
      const mine = audio = new Context();
      mine.onstatechange = () => { if (mine === audio) started(); };
    }
    audio.resume().then(started).catch(() => {});
  } catch { /* no sound device: the machine just stays silent */ }
}
// The very first key lands before the sound starts, so it is heard a moment late instead of not at all.
function started() {
  if (audio?.state !== 'running') return;
  tries = 0;
  const first = missed;
  missed = null;
  if (first && performance.now() - first.at < 600) play(first.kind);
}
function play(kind) {
  if (!soundOn) return;
  if (audio?.state !== 'running') { missed = { kind, at: performance.now() }; return; }
  if (!buffers[kind]) {
    const rate = audio.sampleRate, b = buffers[kind] = audio.createBuffer(1, rate * .2, rate), out = b.getChannelData(0);
    for (let i = 0; i < out.length; i++) for (const [start, decay, hz, tone, noise] of KNOCKS[kind]) {
      const u = i / rate - start;
      if (u >= 0) out[i] += Math.exp(-u / decay) * (tone * Math.sin(2 * Math.PI * hz * u) + noise * (Math.random() * 2 - 1));
    }
  }
  const s = audio.createBufferSource();
  s.buffer = buffers[kind]; s.connect(audio.destination); s.start();
}
addEventListener('pointerdown', e => { if (e.pointerType !== 'touch') wake(); }, true);
for (const lifted of ['pointerup', 'touchend', 'click', 'keydown']) addEventListener(lifted, wake, true);
document.addEventListener('visibilitychange', () => { if (silence) ignoreSilentSwitch(); });
ignoreSilentSwitch();

// MARK: Pictures

let layout, lastView = 6;
const shots = [];      // per view: { photo, pieces } once loaded
const loading = [];
function load(n) {
  const get = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => (i.decode ? i.decode().catch(() => {}) : Promise.resolve()).then(() => ok(i)); i.onerror = no; i.src = src; });
  return loading[n] ||= Promise.all([get(`art/view${n}.webp`), get(`art/pieces${n}.webp`)])
    .then(([photo, pieces]) => { shots[n] = { photo, pieces }; draw(); })
    .catch(() => { loading[n] = null; throw new Error('picture ' + n); });
}
const here = () => layout.views[view];
const seesFront = () => view > lastView / 2;

function show(n) {
  const v = Math.min(Math.max(0, n), lastView);
  if (v === view) return;
  view = v;
  store.set('view', v);
  load(v).catch(() => toast('A picture of the machine did not load. Check your connection.'));
  changed(false);
}
let tilting;
function tilt(to) {
  clearInterval(tilting);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { show(to); return; }
  // Without the pictures in between, go straight there.
  tilting = setInterval(() => {
    if (view === to) { clearInterval(tilting); return; }
    const next = view + Math.sign(to - view);
    show(shots[next] ? next : to);
  }, 50);
}

// The camera the pictures were rendered with, so that cables can be drawn in three dimensions.
const W = 2200, H = 1452, DISTANCE = 120;
function camera() {
  const { elevation, target: [tx, ty, tz], width } = here().camera, f = DISTANCE / width * W;
  const sin = Math.sin(elevation * Math.PI / 180), cos = Math.cos(elevation * Math.PI / 180);
  const scale = (x, y, z) => f / (DISTANCE + (y - ty) * cos - (z - tz) * sin);
  return {
    scale,
    project(x, y, z) { const k = scale(x, y, z); return [W / 2 + (x - tx) * k, H / 2 - ((y - ty) * sin + (z - tz) * cos) * k]; },
    /** The model point under a picture point, on the upright plane at depth y. */
    unproject(px, py, y) {
      const u = (px - W / 2) / f, v = (H / 2 - py) / f, dy = y - ty;
      const dz = (v * (DISTANCE + dy * cos) - dy * sin) / (cos + v * sin);
      return [tx + u * (DISTANCE + dy * cos - dz * sin), y, tz + dz];
    },
  };
}
/** A cable hanging down in front of the board and resting on the open flap. `spread` (0 to 1)
 *  moves its lowest part forward, so that cables do not lie on top of each other. */
function cable(a, b, spread, resting = true) {
  const flap = -11.88, floor = resting ? flap : Math.max(flap, Math.min(a[2], b[2]) - 2.5), cam = camera();
  // The middle of a cubic is an eighth of each end plus three eighths of each control point.
  const z = (floor - (a[2] + b[2]) / 8) / .75, y = (-4.2 - spread * 2.7 - (a[1] + b[1]) / 8) / .75, lean = (b[0] - a[0]) * .06;
  const curve = (t, p, q, r, s) => { const u = 1 - t; return u * u * u * p + 3 * u * u * t * q + 3 * u * t * t * r + t * t * t * s; };
  const at = t => [curve(t, a[0], a[0] + lean, b[0] - lean, b[0]), curve(t, a[1], y, y, b[1]), curve(t, a[2], z, z, b[2])];
  return { points: Array.from({ length: 49 }, (_, i) => cam.project(...at(i / 48))), scale: cam.scale(...at(.5)) };
}
function distance(c, x, y) {
  let best = Infinity;
  for (let i = 1; i < c.points.length; i++) {
    const [ax, ay] = c.points[i - 1], dx = c.points[i][0] - ax, dy = c.points[i][1] - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / Math.max(.001, dx * dx + dy * dy)));
    best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return best;
}
const exit = i => here().plugs[letter(i)].exit;
const pairs = () => state.machine.pairs.map(([a, b], i) => ({ a, b, cable: cable(exit(a), exit(b), i * 5 % 13 / 12) }));
/** Every plug in the board, back to front. */
function plugged() {
  const p = state.machine.pairs.flat();
  if (pull) p.push(pull.from);
  return p.sort((a, b) => exit(b)[2] - exit(a)[2]);
}
const wheelFrames = () => state.machine.isM4 ? here().m4.wheels : here().wheels;

// MARK: Drawing

const scene = $('scene'), ctx = scene.getContext('2d');
let tall = false, crop = { x: 0, w: W }, zoom = 1, pull = null, pointer = null, queued = false;

/** Fits the picture to the window. Upright screens leave out the desk beside the machine. */
function resize() {
  tall = innerWidth / innerHeight < 1.05;
  document.documentElement.classList.toggle('tall', tall);
  crop = tall ? { x: 60, w: 1232 } : { x: 0, w: W };
  const box = $('stage').getBoundingClientRect();
  const room = tall ? (innerWidth > 620 ? innerHeight * .68 : Infinity) : box.height;
  zoom = Math.min(box.width / crop.w, room / H);
  const w = Math.round(crop.w * zoom), h = Math.round(H * zoom), dpr = Math.min(devicePixelRatio || 1, 1 / zoom, 3);
  $('machine').style.width = w + 'px'; $('machine').style.height = h + 'px';
  scene.width = Math.round(w * dpr); scene.height = Math.round(h * dpr);
  $('desk').style.transform = `scale(${zoom})`;
  const p = $('path');
  if (tall) { p.style.cssText = `width:${Math.min(box.width - 16, 620)}px`; }
  else {
    // At the top right of the picture, but never too small to read.
    const pw = Math.min(box.width - 24, Math.max(890 * zoom, 480));
    p.style.cssText = `width:${pw}px;right:${Math.max(12, (box.width - w) / 2 + 40 * zoom)}px;top:${Math.max(8, (box.height - h) / 2 + 24 * zoom)}px`;
  }
  drawNow();
}
function draw() { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; drawNow(); }); } }

function drawNow() {
  const shot = shots[view];
  if (!layout || !shot) return;       // the last view stays up until the next one has loaded
  $('loading').hidden = true;
  const v = here(), m = state.machine, k = scene.width / crop.w;
  ctx.setTransform(k, 0, 0, k, -crop.x * k, 0);
  ctx.drawImage(shot.photo, 0, 0, W, H);
  const sprite = (name, [x, y, w, h]) => { const s = v.sheet[name]; ctx.drawImage(shot.pieces, s[0], s[1], s[2], s[3], x, y, w, h); };

  if (m.isM4) sprite('cover_m4', v.m4.frame);
  m.windows.forEach((p, i) => {
    if (wheelPhase[i]) sprite(`wheel_${m.isM4 ? 'm4_' : ''}${i}_${wheelPhase[i]}`, wheelFrames()[i]);
    const [a, b, , d] = (m.isM4 ? v.m4.windows : v.windows)[i];
    ctx.save();
    ctx.transform((b[0] - a[0]) / 118, (b[1] - a[1]) / 118, (d[0] - a[0]) / 111, (d[1] - a[1]) / 111, a[0], a[1]);
    label(ctx, m.show(p), 59, 57, 54, '#141414', 600);
    ctx.restore();
  });
  if (pressed !== null) sprite('key_' + letter(pressed), v.keys[letter(pressed)].frame);
  if (lit !== null) {
    glow(ctx, letter(lit), v.lamps[letter(lit)]);
    // From low down, the back row of keys stands in front of the bottom row of lamps.
    for (const c of Object.keys(v.caps)) { const down = pressed !== null && letter(pressed) === c; sprite(`cap_${c}_${down ? 'down' : 'up'}`, v.caps[c][down ? 1 : 0]); }
  }
  const shade = (x, y, blur, alpha) => { ctx.shadowColor = `rgba(0,0,0,${alpha})`; ctx.shadowBlur = blur * k; ctx.shadowOffsetX = x * k; ctx.shadowOffsetY = y * k; };
  const unshade = () => { ctx.shadowColor = 'transparent'; };
  for (const i of plugged()) { shade(7, 8, 14, .7); sprite('plug_' + letter(i), v.plugs[letter(i)].frame); unshade(); }

  const all = pairs(), hot = pointed(all), strokeCable = (c, bright) => {
    const u = c.scale / 36;
    const line = (color, w, shift = 0) => {
      ctx.beginPath();
      c.points.forEach(([x, y], i) => i ? ctx.lineTo(x + shift * u, y + shift * u) : ctx.moveTo(x + shift * u, y + shift * u));
      ctx.strokeStyle = color; ctx.lineWidth = w * u; ctx.stroke();
    };
    ctx.lineJoin = ctx.lineCap = 'round';
    shade(9 * u, 11 * u, 12, .55);
    line(bright ? '#6b3d0d' : '#0f0d0b', bright ? 16 : 14);
    unshade();
    line(bright ? '#f29e2e' : '#211d1a', bright ? 11 : 9, -1);
    line(bright ? '#ffdb80' : '#453d36', 3, -2.5);
    ctx.lineCap = 'butt'; ctx.setLineDash([1.5, 3.5]);
    line('rgba(0,0,0,.28)', 13);
    ctx.setLineDash([]);
  };
  for (const p of all) if (p !== hot) strokeCable(p.cable, false);
  if (pull) strokeCable(cable(exit(pull.from), camera().unproject(pull.x, pull.y, -3), 0, false), false);
  if (hot) strokeCable(hot.cable, true);

  const squash = Math.sin(v.camera.elevation * Math.PI / 180) / .8;
  spares().slice(0, v.spareNames.length).forEach((r, i) => {
    ctx.save(); ctx.translate(...v.spareNames[i]); ctx.scale(1, squash); label(ctx, r, 0, 0, 21, '#b8b09e', 600); ctx.restore();
  });

  const tip = $('tip');
  tip.hidden = !hot;
  if (hot) { tip.textContent = `${letter(hot.a)} – ${letter(hot.b)}`; tip.style.transform = `translate(${(pointer.x - crop.x) * zoom}px, ${pointer.y * zoom - 46}px) translateX(-50%)`; }
  drawLamps();
  drawPath();
}
const spares = () => (state.machine.isM4 ? ROTORS : ARMY).filter(r => !state.machine.rotors.includes(r));
function label(c, s, x, y, size, color, weight = 400) {
  c.font = `${weight} ${size}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
  c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = color; c.fillText(s, x, y);
}
function glow(c, l, [x, y, w, h]) {
  const rx = w * .95, ry = h * .95;
  const ellipse = (sx, sy, stops, r0 = 0) => {
    const g = c.createRadialGradient(0, 0, r0, 0, 0, 1);
    stops.forEach(([at, color]) => g.addColorStop(at, color));
    c.save(); c.translate(x, y); c.scale(sx, sy); c.beginPath(); c.arc(0, 0, 1, 0, 7); c.fillStyle = g; c.fill(); c.restore();
  };
  c.save(); c.globalCompositeOperation = 'screen';
  ellipse(rx * 4.4, ry * 4.5, [[0, 'rgba(255,153,38,.5)'], [.5, 'rgba(255,128,13,.18)'], [1, 'rgba(255,128,13,0)']]);
  c.restore();
  ellipse(rx, ry, [[0, '#ffde6b'], [1, '#ffb329']]);
  c.save(); c.translate(x, y); c.scale(1, h / w / .8); label(c, l, 0, 0, 29 * w / 36, '#291400', 700); c.restore();
}

/** Low down, the keys hide lamps. This is the lamp panel as seen from above. */
function drawLamps() {
  const box = $('lamps'), wanted = here().camera.elevation < (tall ? 30 : 39) && !(signalOn && !tall) && shots[0];
  box.hidden = !wanted;
  if (!wanted) return;
  const c = box.getContext('2d');
  c.setTransform(1, 0, 0, 1, -205, -378);
  c.drawImage(shots[0].photo, 0, 0, W, H);
  if (lit !== null) glow(c, letter(lit), layout.views[0].lamps[letter(lit)]);
}

/** The route the current took for the last key: amber on the way in, blue on the way back. */
function drawPath() {
  const box = $('path');
  box.hidden = !signalOn;
  if (!signalOn) return;
  const m = state.machine, m4 = m.isM4, k = Math.min(devicePixelRatio || 1, 3) * (parseFloat(box.style.width) || 600) / 890;
  box.width = Math.round(890 * k); box.height = Math.round(610 * k);
  const c = box.getContext('2d');
  c.scale(k, k);
  c.fillStyle = '#151211'; c.fillRect(0, 0, 890, 610);
  const top = 74, row = (610 - top - 18) / 26, y = i => top + (i + .5) * row, amber = '#ffb840', blue = '#73bfff';
  // Reflector, rotors from the left, plugboard. The M4 has its fourth rotor beside the reflector.
  const w = m4 ? 92 : 104, gap = m4 ? 136 : 164;
  const names = [(m4 ? 'Refl. ' : 'Reflector ') + m.reflector, ...(m4 ? [`${m.fourth.kind} · ${m.show(m.fourth.position)}`] : []),
    ...m.rotors.map((r, i) => `${r} · ${m.show(m.positions[i])}`), 'Plugboard'];
  const n = names.length, last = 2 * n - 1, xs = names.map((_, i) => 790 - w - (n - 1 - i) * gap);
  names.forEach((name, i) => {
    c.beginPath(); c.rect(xs[i], top, w, row * 26); c.fillStyle = 'rgba(255,255,255,.07)'; c.fill(); c.strokeStyle = 'rgba(255,255,255,.2)'; c.stroke();
    label(c, name, xs[i] + w / 2, 44, m4 ? 18 : 21, '#fff', 600);
  });
  for (let i = 0; i < 26; i++) {
    const key = path[0] === i, lamp = path.at(-1) === i;
    label(c, letter(i), 842, y(i), 18, key ? amber : lamp ? blue : 'rgba(255,255,255,.5)', key || lamp ? 700 : 400);
  }
  box.setAttribute('aria-label', 'Signal path' + (path.length ? ': ' + path.map(letter).join(', ') : ''));
  if (path.length !== last + 1) { label(c, 'Press a key to see its path', 445, 305, 26, '#fff', 500); return; }
  const go = [[822, y(path[0])]], back = [[822, y(path[last])]];
  for (let j = 0; j < n - 1; j++) {
    const b = n - 1 - j;
    go.push([xs[b] + w, y(path[j])], [xs[b], y(path[j + 1])]);
    back.push([xs[b] + w, y(path[last - j])], [xs[b], y(path[last - 1 - j])]);
  }
  const mid = [xs[0] + 34, (y(path[n - 1]) + y(path[n])) / 2];
  go.push([xs[0] + w, y(path[n - 1])], mid); back.push([xs[0] + w, y(path[n])], mid);
  for (const [points, color] of [[go, amber], [back, blue]]) {
    c.strokeStyle = c.fillStyle = color; c.lineWidth = 4; c.lineJoin = 'round';
    c.beginPath(); points.forEach(p => c.lineTo(...p)); c.stroke();
    for (const p of points) { c.beginPath(); c.arc(...p, 5, 0, 7); c.fill(); }
  }
}

// MARK: The paper

/** The CSS transform that lays a flat rectangle onto four corners of the picture. */
function perspective(w, h, [a, b, c, d]) {
  const dx1 = b[0] - c[0], dx2 = d[0] - c[0], dx3 = a[0] - b[0] + c[0] - d[0], dy1 = b[1] - c[1], dy2 = d[1] - c[1], dy3 = a[1] - b[1] + c[1] - d[1];
  const det = dx1 * dy2 - dx2 * dy1, g = (dx3 * dy2 - dx2 * dy3) / det, k = (dx1 * dy3 - dx3 * dy1) / det;
  return `matrix3d(${[(b[0] - a[0] + g * b[0]) / w, (b[1] - a[1] + g * b[1]) / w, 0, g / w, (d[0] - a[0] + k * d[0]) / h, (d[1] - a[1] + k * d[1]) / h, 0, k / h, 0, 0, 1, 0, a[0], a[1], 0, 1]})`;
}
function drawPaper() {
  const m = state.machine, cables = m.pairs.map(text), lines = lineCount(), first = Math.max(0, lines - LINES - paperOffset);
  const rotors = [...(m.fourth ? [m.fourth.kind] : []), ...m.rotors].join(' ') + (m.isM4 ? ' ' : '  ') + `(${m.reflector})`, start = state.start.map(p => m.show(p)).join(' '), rings = m.allRings.map(p => m.show(p)).join(' ');
  const at = (y, s, name = '') => el('span', { class: name, style: `top:${y}px` }, s);
  const block = (all, y) => [0, 1, 2].map(i => at(y + i * 70, groups(all.slice((first + i) * LINE, (first + i + 1) * LINE)).join(' '), 'text'));
  const thumb = Math.max(26, 206 * LINES / lines), bar = y => [
    el('i', { style: `top:${y}px;height:206px` }),
    el('i', { style: `top:${y + (206 - thumb) * first / Math.max(1, lines - LINES)}px;height:${thumb}px` })];
  const paper = $('paper');
  if (layout) paper.style.transform = perspective(680, 960, here().paper);
  paper.replaceChildren(at(146, 'Rotors  ' + rotors), at(188, 'Rings   ' + rings), at(230, 'Start   ' + start), at(272, 'Plugs   ' + (cables.slice(0, 7).join(' ') || 'none')),
    at(308, '        ' + cables.slice(7).join(' ')), ...block(state.typed, 436), ...block(state.output, 720),
    ...(lines > LINES ? [at(372, `Lines ${first + 1} to ${first + LINES} of ${lines}`, 'where'), el('div', {}, bar(402)), el('div', {}, bar(686))] : []));

  $('setup').replaceChildren(...[['Rotors', rotors], ['Rings', rings], ['Start', start], ['Plugs', cables.join(' ') || 'none']].flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)]));
  $('typed').textContent = groups(state.typed).join(' ');
  $('output').textContent = groups(state.output).join(' ');
}
function scrollPaper(to) {
  const o = Math.min(Math.max(0, to), lastOffset());
  if (o !== paperOffset) { paperOffset = o; drawPaper(); }
}

/** Brings everything on the page up to date. */
function changed(content = true) {
  drawPaper(); draw();
  $('name').textContent = state.machine.isM4 ? 'Enigma M4' : 'Enigma I';
  $('rotors-at').textContent = state.machine.windows.map(p => state.machine.show(p)).join(' ');
  $('rotors-at').setAttribute('aria-label', 'Rotors at ' + $('rotors-at').textContent);
  $('tilt').lastElementChild.textContent = seesFront() ? 'Top view' : 'Front view';
  $('undo').disabled = !undos.length;
  if (!content) return;
  save();
  if ($('rotors').open) drawSettings();
  for (const id of ['typed', 'output']) $(id).scrollTop = $(id).scrollHeight;
}

// MARK: Mouse and touch

const grabs = new Map();      // what each finger holds
const inRect = ([x, y, w, h], p, pad = 0) => p.x >= x - pad && p.x <= x + w + pad && p.y >= y && p.y <= y + h;
function spot(e) {
  const r = scene.getBoundingClientRect();
  return { x: (e.clientX - r.left) / zoom + crop.x, y: (e.clientY - r.top) / zoom };
}
function nearest(entries, limit) {
  const [l, d] = entries.reduce((a, b) => b[1] < a[1] ? b : a);
  return d <= limit ? l.charCodeAt(0) - 65 : null;
}
const socket = (p, reach) => nearest(Object.entries(here().plugs).map(([l, s]) => [l, Math.hypot(p.x - s.socket[0], (p.y - s.socket[1]) * .9)]), reach);
function onPaper(p) {
  if (tall) return false;
  const q = here().paper;
  return q.every((a, i) => { const b = q[(i + 1) % 4]; return (b[0] - a[0]) * (p.y - a[1]) - (b[1] - a[1]) * (p.x - a[0]) >= 0; });
}
/** The cable under the mouse. */
function pointed(all) {
  if (!pointer || grabs.size) return null;
  const i = plugged().findLast(i => inRect(here().plugs[letter(i)].frame, pointer));
  if (i !== undefined) return all.find(p => p.a === i || p.b === i);
  const near = all.map(p => [p, distance(p.cable, pointer.x, pointer.y)]).filter(p => p[1] < 11).sort((a, b) => a[1] - b[1])[0];
  return near ? near[0] : null;
}

scene.addEventListener('pointerdown', e => {
  if (!layout || e.button) return;
  const p = spot(e), finger = e.pointerType !== 'mouse';
  pointer = null;
  e.preventDefault();
  closeMore();
  const g = { at: p, x: e.clientX, y: e.clientY, kind: 'tilt', from: view };
  // Keys look for the nearest cap, so a finger that lands between two still types.
  const key = nearest(Object.entries(here().keys).map(([l, { cap: c }]) => [l, Math.hypot((p.x - c[0]) / c[2], (p.y - c[1]) / c[3])]), finger ? 1.3 : 1);
  const slot = wheelFrames().findIndex(f => inRect(f, p, finger ? 22 : 4));
  // A plug is a small target, so a finger may miss it by a little too.
  const plug = plugged().findLast(i => inRect(here().plugs[letter(i)].frame, p, finger ? 6 : 0)) ?? socket(p, 48);
  if (key !== null) { g.kind = 'key'; g.key = key; press(key); }
  else if ([...grabs.values()].some(o => o.kind !== 'key')) return;
  else if (slot >= 0) { g.kind = 'wheel'; g.slot = slot; g.done = 0; }
  else if (plug !== null) {
    // Grabbing a plug pulls it out; the other end of the cable stays in.
    const other = state.machine.plugs[plug];
    g.kind = 'cable';
    if (other !== plug) { change(m => m.unplug(plug)); play('plug'); }
    pull = { from: other, ...p };
  } else if (onPaper(p)) { g.kind = 'paper'; g.from = paperOffset; }
  grabs.set(e.pointerId, g);
  try { scene.setPointerCapture(e.pointerId); } catch { /* the pointer has gone already */ }
  draw();
});
scene.addEventListener('pointermove', e => {
  if (!layout) return;
  const p = spot(e), g = grabs.get(e.pointerId);
  if (!g) { if (e.pointerType === 'mouse') { pointer = p; if (state.machine.pairs.length) draw(); } return; }
  const dy = p.y - g.at.y;
  if (g.kind === 'wheel') { const n = Math.trunc(dy / 26); if (n !== g.done) { turn(g.slot, n - g.done); g.done = n; } }
  else if (g.kind === 'cable') { Object.assign(pull, p); draw(); }
  else if (g.kind === 'tilt') { clearInterval(tilting); show(g.from - Math.round(dy / 110)); }
  else if (g.kind === 'paper') scrollPaper(g.from + Math.round(dy / 34));
});
function letGo(e) {
  const g = grabs.get(e.pointerId);
  if (!g) return;
  grabs.delete(e.pointerId);
  const p = spot(e), moved = Math.hypot(e.clientX - g.x, e.clientY - g.y), done = e.type === 'pointerup';
  if (g.kind === 'key') { if (pressed === g.key) release(); }
  else if (g.kind === 'wheel' && done && !g.done && moved < 8) { const f = wheelFrames()[g.slot]; turn(g.slot, p.y < f[1] + f[3] / 2 ? -1 : 1); }
  else if (g.kind === 'cable') {
    const from = pull.from, to = done && moved > 8 ? socket(p, tall ? 62 : 48) : null;
    pull = null;
    if (to !== null && to !== from) { change(m => m.plug(from, to)); play('plug'); }
  } else if (g.kind === 'tilt' && done && moved < 8 && !tall && here().spares.some(([x, y, r, b]) => inRect([x, y, r - x, b - y], p))) openRotors();
  if (e.pointerType === 'mouse') pointer = p;
  draw();
}
scene.addEventListener('pointerup', letGo);
scene.addEventListener('pointercancel', letGo);
scene.addEventListener('pointerleave', () => { pointer = null; draw(); });
scene.addEventListener('contextmenu', e => e.preventDefault());
let rolled = 0;
scene.addEventListener('wheel', e => {
  if (!layout || e.ctrlKey || !onPaper(spot(e))) return;
  e.preventDefault();
  rolled -= e.deltaY * (e.deltaMode ? 22 : 1) / 22;
  const n = Math.trunc(rolled);
  if (n) { rolled -= n; scrollPaper(paperOffset + n); }
}, { passive: false });

// MARK: Keyboard

const busy = e => document.querySelector('dialog[open]') || e.target.closest?.('input, textarea, select');
let held = null;
addEventListener('keydown', e => {
  if (busy(e)) return;
  if (e.ctrlKey || e.metaKey) {
    if (e.key.toLowerCase() === 'z' && !e.shiftKey && !e.altKey) { e.preventDefault(); undo(); }
    return;
  }
  if (e.altKey) return;
  const act = {
    ArrowDown: () => tilt(Math.min(view + 1, lastView)), ArrowUp: () => tilt(Math.max(view - 1, 0)), Backspace: deleteLast,
    PageUp: () => scrollPaper(paperOffset + LINES), PageDown: () => scrollPaper(paperOffset - LINES), Home: () => scrollPaper(Infinity), End: () => scrollPaper(0),
    '?': openHelp, Escape: closeMore,
  }[e.key];
  if (act) { if (!e.target.closest?.('.sheet')) { e.preventDefault(); act(); } return; }
  if (/^[a-z]$/i.test(e.key)) { e.preventDefault(); if (!e.repeat) { held = e.code; press(e.key.toUpperCase().charCodeAt(0) - 65); } }
});
addEventListener('keyup', e => { if (e.code === held) { held = null; release(); } });
addEventListener('blur', () => { held = null; release(); });
addEventListener('copy', e => {
  if (busy(e) || String(getSelection()) || !state.output.length) return;
  e.preventDefault();
  e.clipboardData.setData('text/plain', groups(state.output).join(' '));
  toast('Output copied');
});
addEventListener('paste', e => { if (!busy(e)) { e.preventDefault(); enter(e.clipboardData.getData('text/plain')); } });

// MARK: Panels

function closeMore() { $('extra').classList.remove('open'); $('more').setAttribute('aria-expanded', 'false'); }
$('more').onclick = () => $('more').setAttribute('aria-expanded', $('extra').classList.toggle('open'));
document.addEventListener('click', e => { if (!e.target.closest('#more')) closeMore(); });
document.querySelectorAll('dialog').forEach(closable);

const choose = (name, value, options, set) => el('select', { 'aria-label': name, onchange: e => set(e.target.value) },
  options.map(([v, s]) => el('option', { value: v, selected: v === value }, s)));
let drawnFor;
function drawSettings() {
  const m = state.machine, now = JSON.stringify(m), box = $('settings');
  $('army').setAttribute('aria-pressed', !m.isM4); $('navy').setAttribute('aria-pressed', m.isM4);
  if (now === drawnFor) return;
  drawnFor = now;
  const focus = document.activeElement?.getAttribute('aria-label');
  const slots = [...(m.isM4 ? ['Fourth'] : []), 'Left', 'Middle', 'Right'], off = slots.length - 3, same = a => a.map(x => [x, x]);
  const numbers = Array.from({ length: 26 }, (_, i) => [i, m.show(i)]), put = (key, i) => v => change(x => { const a = [...x[key]]; a[i] = +v; x[key] = a; });
  box.style.gridTemplateColumns = `auto repeat(${slots.length}, minmax(0, 1fr))`;
  const cables = el('input', { type: 'text', 'aria-label': 'Cables', autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false', placeholder: 'Such as AR GK OX', value: m.pairs.map(text).join(' '), onchange: e => {
    const l = letters(e.target.value.toUpperCase());
    if (l.length % 2 || new Set(l).size !== l.length) { toast('Write letters in pairs, and use each letter once.'); return; }
    change(x => { x.unplugAll(); for (let i = 0; i < l.length; i += 2) x.plug(l[i], l[i + 1]); }); play('plug');
  } });
  box.replaceChildren(el('span'), ...slots.map(s => el('b', {}, s)),
    el('span', {}, 'Rotor'), m.fourth && choose('Fourth rotor', m.fourth.kind, same(FOURTH), v => change(x => { x.fourth.kind = v; })) || '',
    ...m.rotors.map((r, i) => choose(slots[i + off] + ' rotor', r, same(m.isM4 ? ROTORS : ARMY), v => change(x => x.setRotor(v, i)))),
    el('span', {}, 'Ring'), ...m.allRings.map((r, i) => choose(slots[i] + ' ring', r, numbers, put('allRings', i))),
    el('span', {}, 'Position'), ...m.windows.map((r, i) => choose(slots[i] + ' position', r, numbers, put('windows', i))),
    el('span', {}, 'Reflector'), choose('Reflector', m.reflector, same(m.isM4 ? ['B', 'C'] : ['A', 'B', 'C']), v => change(x => { x.reflector = v; })),
    el('span', { style: 'grid-column: 1' }, 'Cables'), el('div', { class: 'wide' }, cables),
    el('button', { type: 'button', class: 'wide', style: 'justify-self:start', disabled: !m.pairs.length, onclick: () => { change(x => x.unplugAll()); play('plug'); } }, 'Remove all cables'));
  if (focus) box.querySelector(`[aria-label="${focus}"]`)?.focus();
}
function openShare() { $('rotors').close(); $('share-box').textContent = sharedText(); $('share').showModal(); }
function openRotors() { drawnFor = null; drawSettings(); $('rotors').showModal(); }
$('army').onclick = () => change(m => m.useM4(false));
$('navy').onclick = () => change(m => m.useM4(true));

$('enter-form').onsubmit = e => { e.preventDefault(); if (enter($('enter-box').value)) { $('enter').close(); $('enter-box').value = ''; } };

$('help-box').append(...help.map(([title, blocks], i) => el('details', { open: i === 0, name: 'help' }, el('summary', {}, title), blocks.flatMap(b =>
  typeof b === 'string' ? el('p', {}, b) : [b.title && el('h3', {}, b.title), b.steps && el('ol', {}, b.steps.map(s => el('li', {}, s))),
    b.list && el('dl', {}, b.list.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)]))].filter(Boolean)))));
function openHelp() { $('help').showModal(); }

const toggle = (id, on) => $(id).setAttribute('aria-pressed', on);
const clicks = {
  tilt: () => tilt(seesFront() ? 0 : lastView), 'open-rotors': openRotors, 'open-text': () => { $('enter').showModal(); $('enter-box').focus(); },
  copy: copyOutput, reset, undo, 'open-help': openHelp,
  signal: () => { toggle('signal', signalOn = !signalOn); drawNow(); if (signalOn && tall) $('path').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); },
  sound: () => { toggle('sound', soundOn = !soundOn); store.set('sound', soundOn); ignoreSilentSwitch(); wake(); play('up'); },
  'open-share': openShare, 'rotors-share': openShare, 'share-link': shareLink, 'share-copy': () => copy(sharedText(), 'Settings copied'),
  'open-words': () => {
    $('words').showModal();
    $('words-box').replaceChildren();
    if (state.output.length) showReading($('words-box'), state.output);
    else $('words-box').append(el('p', {}, 'Nothing on the paper yet. Enter a message to decode it, or type one.'));
  },
};
for (const [id, f] of Object.entries(clicks)) $(id).onclick = e => {
  if (e.detail) e.currentTarget.blur();   // after a click, typing goes to the machine
  f();
};
toggle('sound', soundOn);

// MARK: Start

new ResizeObserver(resize).observe($('stage'));
addEventListener('resize', resize);
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
changed();
try {
  const r = await fetch('art/layout.json');
  if (!r.ok) throw new Error(r.status);
  layout = await r.json();
  lastView = layout.views.length - 1;
  view = Math.min(Math.max(0, Math.trunc(store.get('view')) || 0), lastView);
  resize(); changed(false);
  // "Open in Enigma" on the Bombe page leaves its settings and message here.
  const sheet = store.get('sheet');
  if (sheet) { store.set('sheet', null); enter(String(sheet)); }
  openLink();
  await load(view);
  // The other angles follow, so that tilting the machine is smooth.
  for (const n of [0, lastView, 1, 2, 3, 4, 5]) await load(n).catch(() => {});
} catch {
  $('loading').textContent = 'The pictures did not load. Check your connection and reload the page.';
}
