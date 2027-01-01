/* Typewriter: the page, key layout, typing timer, passages, motion and sounds. No user interface.
   A web version of typewriter/Typewriter/Core in the Mac app. Loads in a page (window.TW) or in Node for the tests. */
(function () {
'use strict';

/* ---------- Keys ---------- */
const ROWS = ['1234567890-=', 'qwertyuiop', "asdfghjkl;'", 'zxcvbnm,./'];
const SHIFTED = { 1: '!', 2: '@', 3: '#', 4: '$', 5: '%', 6: '¢', 7: '&', 8: '*', 9: '(', 0: ')', '-': '_', '=': '+', ';': ':', "'": '"', ',': '<', '.': '>', '/': '?' };
const UNSHIFTED = Object.fromEntries(Object.entries(SHIFTED).map(([k, v]) => [v, k]));
/* Four rows that wrap around the ball. Turning picks the column and tilting picks the row. */
const BALL = ['1234567890-', 'qwertyuiop=', "asdfghjkl;'", 'zxcvbnm,./'];
/* Type bars from left to right, fed by one column of keys after another. */
const BARS = [];
for (let c = 0; c < 11; c++) for (const row of BALL) if (row[c]) BARS.push(row[c]);

/* The key that prints a letter, or null if the machine does not have it. */
function keyFor(letter) {
  if (letter === ' ') return ' ';
  if (Object.hasOwn(UNSHIFTED, letter)) return UNSHIFTED[letter];
  const lower = letter.toLowerCase();
  return BARS.includes(lower) ? lower : null;
}
const upper = (key) => SHIFTED[key] || key.toUpperCase();
/* What lands on the paper for a character from the keyboard, or null. */
function letterFor(typed) {
  const letter = typed === '^' ? '¢' : typed;
  return keyFor(letter) === null ? null : letter;
}
function ballPosition(key) {
  for (let r = 0; r < BALL.length; r++) { const c = BALL[r].indexOf(key); if (c >= 0) return { row: r, column: c }; }
  return { row: 2, column: 4 };
}

/* ---------- Page ---------- */
const COLUMNS = 60, LINES = 50, TAB = 5;
/* The bell rings this many letters before the right margin. Margins may not be closer together than NARROWEST. */
const BELL_WARNING = 7, NARROWEST = 20;
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
const whole = (v, or) => (Number.isFinite(v) ? Math.round(v) : or);

function newId() {
  if (globalThis.crypto && crypto.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
}

/* A sheet of paper, and where the machine is on it. Moves return 'blocked', 'moved' or 'bell'. */
class Page {
  constructor() {
    /* lines[row] is a list of strikes { letter, column, red }. Letters can land on top of each other. */
    this.lines = Array.from({ length: LINES }, () => []);
    this.row = 0; this.column = 0; this.left = 0; this.right = COLUMNS;
    this.spacing = 1;            // lines the paper moves up for each return: 1 or 2
    this.id = newId(); this.started = Date.now();
    this.lifts = 0;              // goes up when ink is taken off, so the picture knows to start again
  }
  get isBlank() { return this.lines.every((l) => !l.length); }
  get bellColumn() { return this.right - BELL_WARNING; }
  get isAtLineEnd() { return this.column >= this.right; }
  get isOnLastLine() { return this.row + this.spacing >= LINES; }

  type(letter, red = false) {
    if (this.isAtLineEnd) return 'blocked';
    if (letter !== ' ') this.lines[this.row].push({ letter, column: this.column, red });
    this.column++;
    return this.column === this.bellColumn ? 'bell' : 'moved';
  }
  tab() {
    if (this.column >= this.right - 1) return 'blocked';
    const from = this.column;
    this.column = Math.min(this.right - 1, (Math.floor(from / TAB) + 1) * TAB);
    return from < this.bellColumn && this.column >= this.bellColumn ? 'bell' : 'moved';
  }
  back() {
    if (this.column <= this.left) return 'blocked';
    this.column--;
    return 'moved';
  }
  /* Lifts whatever is printed at the current column. False if there was nothing. */
  lift() {
    const line = this.lines[this.row], kept = line.filter((s) => s.column !== this.column);
    if (kept.length === line.length) return false;
    this.lines[this.row] = kept; this.lifts++;
    return true;
  }
  newLine() {
    if (this.isOnLastLine) return 'blocked';
    this.row += this.spacing; this.column = this.left;
    return 'moved';
  }
  /* Moves the margins. What is typed already stays where it is. */
  setMargins(left, right) {
    const atMargin = this.column === this.left && !this.lines[this.row].length;
    this.left = clamp(left, 0, COLUMNS - NARROWEST);
    this.right = clamp(right, this.left + NARROWEST, COLUMNS);
    this.column = atMargin ? this.left : Math.max(this.left, this.column);
  }
  setSpacing(n) { this.spacing = clamp(n, 1, 2); }
  /* A clean sheet with the same margins and spacing. */
  freshSheet() {
    const next = new Page();
    next.setMargins(this.left, this.right); next.setSpacing(this.spacing);
    return next;
  }
  /* One line, a cell for each column up to the last letter. Where letters overlap, the last one wins. */
  cells(row) {
    const cells = Array(this.lines[row].reduce((m, s) => Math.max(m, s.column + 1), 0)).fill(' ');
    for (const s of this.lines[row]) cells[s.column] = s.letter;
    return cells;
  }
  get text() { return this.lines.map((_, r) => this.cells(r).join('')).join('\n').replace(/\n+$/, ''); }

  /* Saved small, because a browser only gives a site a few megabytes. Each line is a list of layers of text,
     [letters, red columns], with a second layer only where something was typed over. */
  toJSON() {
    const lines = this.lines.map((line) => {
      const layers = [], depth = {};
      for (const s of line) {
        const d = depth[s.column] = (depth[s.column] ?? -1) + 1;
        const layer = layers[d] = layers[d] || { cells: [], red: [] };
        while (layer.cells.length <= s.column) layer.cells.push(' ');
        layer.cells[s.column] = s.letter;
        if (s.red) layer.red.push(s.column);
      }
      return layers.map((l) => (l.red.length ? [l.cells.join(''), l.red] : [l.cells.join('')]));
    });
    while (lines.length && !lines[lines.length - 1].length) lines.pop();
    return { v: 1, lines, row: this.row, column: this.column, left: this.left, right: this.right, spacing: this.spacing, id: this.id, started: this.started };
  }
  /* A damaged save must not put the machine off the paper. Null if it is not a page at all. */
  static from(saved) {
    if (!saved || typeof saved !== 'object' || !Array.isArray(saved.lines)) return null;
    const page = new Page();
    saved.lines.slice(0, LINES).forEach((layers, r) => {
      if (!Array.isArray(layers)) return;
      for (const layer of layers) {
        if (!Array.isArray(layer) || typeof layer[0] !== 'string') continue;
        const red = new Set(Array.isArray(layer[1]) ? layer[1] : []);
        [...layer[0]].slice(0, COLUMNS).forEach((letter, column) => {
          if (letter !== ' ' && letterFor(letter) === letter) page.lines[r].push({ letter, column, red: red.has(column) });
        });
      }
    });
    page.row = clamp(whole(saved.row, 0), 0, LINES - 1);
    page.column = clamp(whole(saved.column, 0), 0, COLUMNS);
    page.left = clamp(whole(saved.left, 0), 0, COLUMNS - NARROWEST);
    page.right = clamp(whole(saved.right, COLUMNS), page.left + NARROWEST, COLUMNS);
    page.setSpacing(whole(saved.spacing, 1));
    if (typeof saved.id === 'string' && saved.id) page.id = saved.id;
    if (Number.isFinite(saved.started)) page.started = saved.started;
    return page;
  }
}

/* ---------- Passages and the typing timer ---------- */
const LINE_LENGTH = 56;
const PARAGRAPHS = [
  'The morning train left at ten past six, and for once every seat was taken. A man in a gray coat read the paper aloud to nobody in particular. By the second stop, half the car was listening, and by the third they were asking him to turn back to the weather.',
  'Good bread needs very little: flour, water, salt and time. Mix it in the evening, cover the bowl and leave it alone. In the morning the dough will have doubled. Fold it twice, let it rest, and bake it until the crust is dark and sounds hollow when you tap it.',
  'My grandmother kept a box of buttons on the top shelf. Some were brass, some were bone, and one was shaped like a small blue fish. She could tell you which coat each had come from, who wore it, and what they were doing on the day it fell off.',
  'The lighthouse has 199 steps, and the keeper knew them all by sound. The ninth one creaked. The fortieth was loose. On quiet nights he climbed without a lamp, counting under his breath, and reached the top just as the first ships turned for home.',
  'Dear Sir, Thank you for your letter of June 12. We regret that the machine arrived with its bell missing. A new one is on its way, along with two spare ribbons, at no charge. Please keep the old parts; our driver will collect them within the week.',
  'It rained for eight days, and the river came up to the garden gate. We moved the chairs, then the piano, then the hens. On the ninth day the sun came out. The water went down as quickly as it had come, and left a rowing boat under the apple tree.',
];

/* Something to copy during a timed run. It uses only letters both machines have. */
class Passage {
  /* Every paragraph in turn, over and over, so even a very fast typist does not run out in five minutes. */
  constructor(first = 0) {
    const order = PARAGRAPHS.map((_, i) => PARAGRAPHS[(first + i) % PARAGRAPHS.length]).join(' ');
    this.lines = Passage.wrap([order, order, order].join(' '));
  }
  static random() { return new Passage(Math.floor(Math.random() * PARAGRAPHS.length)); }
  static wrap(text) {
    const lines = []; let line = '';
    for (const word of text.split(' ').filter(Boolean)) {
      if (line && line.length + 1 + word.length > LINE_LENGTH) { lines.push(line); line = ''; }
      line += (line ? ' ' : '') + word;
    }
    return line ? [...lines, line] : lines;
  }
  /* Counts the letters typed and the mistakes: letters wrong, missing or extra. One missed letter is one mistake,
     however far it pushes the rest along. Line breaks count as spaces, so breaking a line early costs nothing.
     Extra spaces cost nothing and earn nothing. */
  compare(text) {
    const typed = text.split('\n').map((l) => l.trim()).filter(Boolean).join(' ');
    if (!typed) return { typed: 0, mistakes: 0 };
    const wanted = this.lines.join(' ').slice(0, typed.length * 2 + 20);
    // Edit distance from everything typed to each possible stopping place in the passage. The nearest one counts.
    const row = Int32Array.from({ length: wanted.length + 1 }, (_, i) => i);
    let before = '', extraSpaces = 0;
    for (const letter of typed) {
      const isExtraSpace = letter === ' ' && before === ' ', extra = isExtraSpace ? 0 : 1;
      if (isExtraSpace) extraSpaces++;
      before = letter;
      let corner = row[0];
      row[0] += extra;
      for (let j = 0; j < wanted.length; j++) {
        const best = Math.min(corner + (letter === wanted[j] ? 0 : 1), row[j] + 1, row[j + 1] + extra);
        corner = row[j + 1];
        row[j + 1] = best;
      }
    }
    return { typed: typed.length - extraSpaces, mistakes: row.reduce((a, b) => Math.min(a, b)) };
  }
}

/* A timed run at the keys. The clock starts with the first key, not with the button. Times are in seconds. */
class TypingTest {
  constructor(minutes, passage = new Passage(0)) {
    this.minutes = minutes; this.passage = passage;
    this.started = null; this.strokes = 0;
    this.fullSheets = []; this.linesBefore = 0;
  }
  get length() { return this.minutes * 60; }
  get end() { return this.started === null ? null : this.started + this.length; }
  press(at) {
    if (this.started === null) this.started = at;
    if (at < this.end) this.strokes++;
  }
  /* Backing up takes a letter off the count, so typing over a mistake does not count twice. */
  takeBack(at) { if (this.started !== null && at < this.end) this.strokes = Math.max(0, this.strokes - 1); }
  fillSheet(page) { this.fullSheets.push(page.text); this.linesBefore += LINES; }
  elapsed(at) { return this.started === null ? 0 : clamp(at - this.started, 0, this.length); }
  /* Whole seconds left on the clock, as in 0:42. */
  clock(at) {
    const left = Math.ceil(this.length - this.elapsed(at));
    return Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
  }
  /* Counts every key, right or wrong. Null for the first few seconds, when the number would jump around.
     The usual rule for typing speed: five letters, spaces or returns make a word. */
  wordsPerMinute(at) {
    const seconds = this.elapsed(at);
    return seconds < 3 ? null : Math.round(this.strokes / 5 / (seconds / 60));
  }
  /* How it went, by comparing what is on the paper with the passage. Mistakes are taken off the speed. */
  result(page, at, oldBest) {
    const seconds = this.elapsed(at);
    const { typed, mistakes } = this.passage.compare([...this.fullSheets, page.text].join('\n'));
    const right = Math.max(0, typed - mistakes);
    const words = seconds > 0 ? Math.round(right / 5 / (seconds / 60)) : 0;
    const stoppedEarly = seconds < this.length - 0.5;
    return {
      wordsPerMinute: words, mistakes, seconds: Math.round(seconds), minutes: this.minutes, stoppedEarly, oldBest,
      accuracy: typed ? Math.floor(right * 100 / typed) : 0,   // rounded down, so 100 means not one mistake
      isNewBest: !stoppedEarly && words > (oldBest || 0),
    };
  }
}

/* ---------- Motion ---------- */
/* A value on its way from one place to another. The picture is worked out from the clock,
   so a fast typist can change a move halfway through and nothing jumps. */
class Motion {
  constructor(value = 0) { this.from = this.to = value; this.start = this.length = 0; this.eased = false; }
  get end() { return this.start + this.length; }
  at(time) {
    if (!(this.length > 0) || time >= this.end) return time < this.start ? this.from : this.to;
    if (time <= this.start) return this.from;
    const k = (time - this.start) / this.length;
    return this.from + (this.to - this.from) * (this.eased ? k * k * (3 - 2 * k) : k);
  }
  go(target, time, seconds, { after = 0, eased = false } = {}) {
    this.from = this.at(time); this.to = target;
    this.start = time + after; this.length = seconds; this.eased = eased;
  }
}

/* One swing of a type bar, or one hit of the ball: 0 at rest, 1 against the paper. */
const SWING = { hit: 0.018, hold: 0.05, length: 0.12 };
function reach(swing, time) {
  const t = time - swing.start;
  if (t < 0 || t >= SWING.length) return 0;
  if (t < SWING.hit) return t / SWING.hit;
  if (t < SWING.hold) return 1;
  return 1 - (t - SWING.hold) / (SWING.length - SWING.hold);
}

/* ---------- Sounds ---------- */
/* Made in code, so there are no sound files. 'home3' is the trip home from about column 30. */
const RATE = 44100;
const NOISES = ['key0', 'key1', 'key2', 'space', 'back', 'shift', 'stop', 'bell', 'paper', 'motor', ...[0, 1, 2, 3, 4, 5, 6].map((n) => 'home' + n)];
/* How long the trip back to the left margin takes. */
const homeTime = (kind, columns) => (kind === 'lever' ? 0.17 + 0.006 * columns : 0.13 + 0.005 * columns);

/* Mixes short bursts of filtered noise and falling tones. */
class Synth {
  constructor(seed = 0x1964) { this.out = []; this.seed = seed; }
  noise() {
    let t = this.seed = (this.seed + 0x6D2B79F5) | 0;
    t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2147483648 - 1;
  }
  reserve(at, length) {
    const start = Math.floor(at * RATE), count = Math.floor(length * RATE);
    while (this.out.length < start + count) this.out.push(0);
    return { start, count };
  }
  /* A burst of noise through a band-pass filter. Soft ones swell up first. */
  tick(at, length, pitch, q, volume, soft = false, slideTo = pitch) {
    const { start, count } = this.reserve(at, length), nudge = 1 + 0.06 * this.noise();
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0, b = 0, a1 = 0, a2 = 0;
    for (let n = 0; n < count; n++) {
      const k = n / count;
      if (n % 64 === 0) {
        const w = 2 * Math.PI * (pitch + (slideTo - pitch) * k) * nudge / RATE, alpha = Math.sin(w) / (2 * q);
        b = alpha / (1 + alpha); a1 = -2 * Math.cos(w) / (1 + alpha); a2 = (1 - alpha) / (1 + alpha);
      }
      const x = this.noise(), y = b * (x - x2) - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      const fall = soft ? Math.max(0, (k - 0.35) / 0.65) : k, swell = soft ? Math.min(1, k / 0.35) : 1;
      this.out[start + n] += y * volume * swell * Math.pow(0.0008 / volume, fall);
    }
  }
  /* A tone that slides from one pitch to another while it dies away. */
  tone(at, length, from, to, volume) {
    const { start, count } = this.reserve(at, length);
    let phase = 0;
    for (let n = 0; n < count; n++) {
      const k = n / count;
      this.out[start + n] += Math.sin(phase) * volume * Math.pow(0.0008 / volume, k);
      phase += 2 * Math.PI * from * Math.pow(to / from, k) / RATE;
    }
  }
  /* Whole cycles of 60 Hz mains hum in exactly one second, so it loops without a click. */
  hum() {
    const { count } = this.reserve(0, 1), s = (f, n) => Math.sin(2 * Math.PI * f * n / RATE);
    for (let n = 0; n < count; n++) this.out[n] += s(120, n) + 0.45 * s(240, n) + 0.2 * s(360, n) + 0.3 * s(60, n);
  }
  finished(peak, fade) {
    const all = this.out, loudest = all.reduce((m, v) => Math.max(m, Math.abs(v)), 0) || 1;
    return Float32Array.from(all, (v, i) => v * peak / loudest * (fade ? Math.min(1, (all.length - i) / 200) : 1));
  }
}

function samples(noise, kind) {
  const lever = kind === 'lever', name = noise.replace(/\d+$/, ''), number = parseInt(noise.slice(name.length), 10) || 0;
  const s = new Synth(0x1964 + (name === 'key' ? number * 977 : 0));
  let peak = 0.3;
  switch (name) {
    case 'key':
      peak = [0.8, 0.72, 0.76][number % 3];
      if (lever) {
        s.tick(0, 0.02, 1500, 1, 0.25); s.tick(0.014, 0.045, 2500, 0.8, 1.5); s.tick(0.014, 0.075, 850, 0.9, 1.1);
        s.tone(0.014, 0.07, 175, 75, 0.5); s.tone(0.016, 0.06, 3150, 3050, 0.05); s.tone(0.016, 0.045, 4720, 4600, 0.03);
        s.tick(0.072, 0.02, 3900, 2, 0.5);
      } else {
        s.tick(0, 0.014, 1700, 1.4, 0.7); s.tick(0.016, 0.022, 3500, 1.2, 1.5); s.tone(0.016, 0.035, 260, 130, 0.42);
        s.tick(0.046, 0.016, 2300, 2, 0.6); s.tick(0.02, 0.09, 520, 1.5, 0.3, true);
      }
      break;
    case 'space':
      peak = 0.4;
      if (lever) { s.tick(0, 0.05, 650, 0.9, 0.9); s.tone(0, 0.06, 130, 70, 0.35); s.tick(0.045, 0.02, 3800, 2, 0.5); }
      else { s.tick(0, 0.016, 1500, 1.4, 0.7); s.tick(0.03, 0.02, 2200, 2, 0.45); s.tone(0, 0.04, 190, 110, 0.22); }
      break;
    case 'back':
      s.tick(0, 0.025, lever ? 2900 : 2000, 2, 0.7); s.tick(0.035, 0.03, 1100, 1, 0.5);
      break;
    case 'shift':
      peak = lever ? 0.3 : 0.15;
      s.tick(0, 0.05, lever ? 480 : 1300, 1, 0.8);
      if (lever) s.tone(0, 0.07, 120, 60, 0.35);
      break;
    case 'stop':
      s.tick(0, 0.04, 500, 1, 0.7); s.tone(0, 0.05, 110, 70, 0.3);
      break;
    case 'bell': {
      peak = 0.5;
      const f = lever ? 2350 : 1760, length = lever ? 1.3 : 0.5;
      s.tone(0.05, length, f, f, 0.24); s.tone(0.05, length * 0.6, f * 2.76, f * 2.76, 0.09); s.tone(0.05, length * 0.3, f * 5.4, f * 5.4, 0.04);
      break;
    }
    case 'paper':
      peak = 0.35;
      for (let i = 0; i < 16; i++) s.tick(i * 0.032, 0.014, 2500, 3, 0.4);
      s.tick(0, 0.55, 3200, 0.5, 0.16, true);
      break;
    case 'home': {
      peak = 0.8;
      const time = homeTime(kind, number * 10);
      if (lever) {
        s.tick(0, 0.025, 2700, 2.5, 0.9); s.tick(0.03, 0.025, 2700, 2.5, 0.9);
        const clicks = clamp(number * 5, 3, 26);
        for (let i = 0; i < clicks; i++) s.tick(0.07 + (time - 0.07) * Math.pow(i / clicks, 0.85), 0.014, 3300, 3, 0.45);
        s.tick(0.05, time, 950, 0.8, 0.28, true); s.tick(time, 0.07, 700, 0.8, 0.9); s.tone(time, 0.1, 140, 55, 0.42);
      } else {
        s.tick(0, 0.03, 1300, 1.4, 0.8); s.tick(0.02, time + 0.05, 500, 1.6, 0.7, true, 1250);
        s.tick(time, 0.045, 900, 1, 0.9); s.tone(time, 0.07, 170, 75, 0.4);
      }
      break;
    }
    case 'motor': peak = 0.05; s.hum(); break;
  }
  return s.finished(peak, name !== 'motor');
}

const TW = {
  ROWS, SHIFTED, BALL, BARS, keyFor, upper, letterFor, ballPosition,
  COLUMNS, LINES, NARROWEST, Page, Passage, PARAGRAPHS, LINE_LENGTH, TypingTest, Motion, SWING, reach,
  RATE, NOISES, homeTime, samples, KINDS: { lever: 'Lever', ball: 'IBM ball' },
};
if (typeof module !== 'undefined' && module.exports) module.exports = TW; else window.TW = TW;
})();
