/* Typewriter: runs whichever machine is on the desk. What is on the paper, what is moving, and what it sounds like.
   Follows TypewriterModel.swift in the Mac app. Everything is saved in this browser only. */
(function () {
'use strict';
const VERSION = '1.4';
const TW = window.TW, { Page, Passage, TypingTest, Motion, SWING } = TW;
const $ = (id) => document.getElementById(id);
const app = $('app');

/* ---------- Saving ---------- */
/* typewriter.page.lever and .ball are the pages in the machines, typewriter.drawer.<id> is one page each in the drawer.
   Without storage (some private windows) everything still works until the tab is closed. */
const PREFIX = 'typewriter.';
const store = {
  get(key) { try { const v = localStorage.getItem(PREFIX + key); return v === null ? null : JSON.parse(v); } catch (e) { return null; } },
  set(key, value) { try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); return true; } catch (e) { return false; } },
  drop(key) { try { localStorage.removeItem(PREFIX + key); } catch (e) { /* nothing was saved */ } },
  keys(start) { try { return Object.keys(localStorage).filter((k) => k.startsWith(PREFIX + start)).map((k) => k.slice(PREFIX.length)); } catch (e) { return []; } },
  works: (() => { try { localStorage.setItem(PREFIX + 'test', '1'); localStorage.removeItem(PREFIX + 'test'); return true; } catch (e) { return false; } })(),
};
const settings = Object.assign({ machine: 'lever', soundOn: true, humOn: true, volume: 1 }, store.get('settings'));
if (!TW.KINDS[settings.machine]) settings.machine = 'lever';
const saveSettings = () => store.set('settings', settings);
const loadPage = (kind) => Page.from(store.get('page.' + kind));

/* ---------- Sound ---------- */
/* Browsers allow sound only after a key, click or tap, so the audio starts with the first one.
   iPhones and iPads add two rules of their own. A finger counts when it lifts, not when it lands. And plain web audio
   is silenced by the Silent switch, unless the page says it is there to be listened to, as a music or video page does. */
const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const sound = {
  clips: {}, buffers: {}, context: null, motor: null, missed: null, tries: 0, silence: null,
  get isRunning() { return !!this.context && this.context.state === 'running'; },
  clip(kind, noise) { const id = kind + noise; return this.clips[id] = this.clips[id] || TW.samples(noise, kind); },
  /* Made a little at a time, so the page opens at once. */
  prepare() {
    this.ignoreSilentSwitch();
    const list = [settings.machine, settings.machine === 'lever' ? 'ball' : 'lever'].flatMap((k) => TW.NOISES.map((n) => [k, n]));
    const next = () => { const one = list.shift(); if (one) { this.clip(...one); setTimeout(next, 4); } };
    setTimeout(next, 50);
  },
  ignoreSilentSwitch() {
    if (!isApple) return;
    if (navigator.audioSession) { try { navigator.audioSession.type = settings.soundOn ? 'playback' : 'auto'; } catch (e) { /* the recording may still do it */ } }
    // Some iPhones and apps do not follow that setting, but do go by a recording being played. This one is silent.
    // Neither is certain to work, so the page also shows a hint about Silent Mode.
    if (!this.silence) {
      const bytes = new Uint8Array(44 + 8000).fill(128), view = new DataView(bytes.buffer), text = (at, t) => [...t].forEach((c, i) => { bytes[at + i] = c.charCodeAt(0); });
      text(0, 'RIFF'); view.setUint32(4, 8036, true); text(8, 'WAVEfmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
      view.setUint32(24, 8000, true); view.setUint32(28, 8000, true); view.setUint16(32, 1, true); view.setUint16(34, 8, true); text(36, 'data'); view.setUint32(40, 8000, true);
      this.silence = new Audio('data:audio/wav;base64,' + btoa(String.fromCharCode(...bytes)));
      this.silence.loop = true;
    }
    if (!settings.soundOn || document.hidden) this.silence.pause(); else if (this.silence.paused) this.silence.play().catch(() => {});
  },
  /* Call from a key, click or lifted finger. Safe to call every time. */
  wake() {
    if (!settings.soundOn) return;
    if (!this.silence || this.silence.paused) this.ignoreSilentSwitch();
    if (this.isRunning) return;
    // One that will not start after a few taps is stuck, which can happen on an iPhone after a call. Begin again.
    if (this.context && ++this.tries > 6) { this.context.close().catch(() => {}); this.context = this.motor = null; }
    if (!this.context) {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) return;
      const context = this.context = new Context({ latencyHint: 'interactive' });
      this.tries = 0;
      this.out = context.createGain(); this.out.gain.value = settings.volume; this.out.connect(context.destination);
      context.onstatechange = () => { if (context === this.context) this.started(); };
    }
    this.context.resume().then(() => this.started()).catch(() => {});
    this.started();
  },
  started() {
    if (!this.isRunning) return;
    this.tries = 0;
    // The very first key lands just before the sound starts, so it is heard a moment late instead of not at all.
    const first = this.missed; this.missed = null;
    if (first && now() - first.at < 0.6) this.play(first.kind, first.noise);
    this.runMotor();
  },
  buffer(kind, noise) {
    const id = kind + noise;
    if (!this.buffers[id]) {
      const data = this.clip(kind, noise), b = this.context.createBuffer(1, data.length, TW.RATE);
      b.getChannelData(0).set(data); this.buffers[id] = b;
    }
    return this.buffers[id];
  },
  source(kind, noise, to) { const s = this.context.createBufferSource(); s.buffer = this.buffer(kind, noise); s.connect(to); return s; },
  play(kind, noise) {
    if (!settings.soundOn) return;
    if (this.isRunning) this.source(kind, noise, this.out).start(); else this.missed = { kind, noise, at: now() };
  },
  setVolume() { if (this.out) this.out.gain.value = settings.volume; },
  runMotor() {
    const want = m.kind === 'ball' && settings.soundOn && settings.humOn && !document.hidden && document.hasFocus();
    if (!this.isRunning || want === !!this.motor) return;
    const t = this.context.currentTime;
    if (want) {
      const level = this.context.createGain(), hum = this.source('ball', 'motor', level);
      level.gain.setValueAtTime(0.0001, t); level.gain.linearRampToValueAtTime(1, t + 0.4);
      level.connect(this.out); hum.loop = true; hum.start(); this.motor = { hum, level };
    } else {
      this.motor.level.gain.cancelScheduledValues(t); this.motor.level.gain.setTargetAtTime(0, t, 0.08); this.motor.hum.stop(t + 0.5); this.motor = null;
    }
  },
};

/* ---------- The machine ---------- */
const now = () => performance.now() / 1000;
const stillness = window.matchMedia('(prefers-reduced-motion: reduce)');
const calm = (seconds) => (stillness.matches ? 0 : seconds);

const m = {
  kind: settings.machine, page: loadPage(settings.machine) || new Page(),
  travel: new Motion(), feed: new Motion(), pull: new Motion(), leverTurn: new Motion(), basket: new Motion(), spool: new Motion(),
  swings: [], lastKey: 'g', lastWasShifted: false,
  usesRed: false, shiftNext: false, shiftHeld: false, shiftLocked: false, capsHeld: false,
  held: null,        // the real page, while a timed run is typed on a spare sheet
  test: null, result: null, drawer: [], view: 'machine',   // or 'sheet' or 'drawer'
  busy: false, waiting: [], hasTyped: !!store.keys('page.').length,
};
const isShifted = () => m.shiftNext || m.shiftHeld || m.shiftLocked || m.capsHeld;
const play = (noise) => sound.play(m.kind, noise);

/* Keys pressed while the carriage is going home wait their turn. */
function whenFree(action) { if (!m.busy) action(); else if (m.waiting.length < 40) m.waiting.push(action); }
function hold(seconds, finish) {
  m.busy = true;
  setTimeout(() => {
    m.busy = false;
    finish();
    while (!m.busy && m.waiting.length) m.waiting.shift()();
    refresh();
  }, seconds * 1000);
}

/* A character from the computer's keyboard. False if this machine has no such key. */
function typeLetter(typed) {
  let letter = TW.letterFor(typed);
  if (letter === null) return false;
  const key = TW.keyFor(letter);
  if (m.shiftNext || (m.shiftLocked && !m.shiftHeld && /[a-z]/.test(letter))) letter = TW.upper(key);
  strike(letter, key);
  return true;
}
/* A tap on one of the keys on screen. */
function tapLetter(key) {
  const shifted = m.shiftNext || m.shiftHeld || ((m.shiftLocked || m.capsHeld) && /[a-z]/.test(key));
  strike(shifted ? TW.upper(key) : key, key);
}
/* A held down space bar repeats, but only the first one counts toward typing speed. */
function strike(letter, key, counts = true) {
  flash(key);
  if (m.shiftNext) { m.shiftNext = false; moveBasket(); }
  whenFree(() => {
    const moved = m.page.type(letter, m.usesRed && m.kind === 'lever'), t = now();
    if (moved === 'blocked') return play('stop');
    if (counts) countKey();
    if (letter === ' ') {
      play('space'); moveCarriage(0.045);
    } else {
      play('key' + Math.floor(Math.random() * 3));
      m.lastKey = key; m.lastWasShifted = letter !== key;
      m.swings = m.swings.filter((s) => t - s.start < SWING.length);
      m.swings.push({ key, start: t });
      moveCarriage(0.04, calm(SWING.hold)); move(t + SWING.length);
    }
    m.spool.go(m.spool.to + 12, t, calm(0.09)); move(m.spool.end);
    if (moved === 'bell') play('bell');
    changed();
  });
  refresh();
}
function back() {
  flash('back');
  whenFree(() => {
    if (m.page.back() === 'blocked') return play('stop');
    if (m.test) m.test.takeBack(now());
    play('back'); moveCarriage(0.06); changed();
  });
}
/* The ball machine's correcting key: step back and lift the letter off. */
function correct() {
  flash('correct');
  whenFree(() => {
    if (m.page.back() === 'blocked') return play('stop');
    if (m.test) m.test.takeBack(now());
    play('back');
    if (m.page.lift()) play('key0');
    moveCarriage(0.06); changed();
  });
}
function tab() {
  flash('tab');
  whenFree(() => {
    const moved = m.page.tab();
    if (moved === 'blocked') return play('stop');
    countKey(); play('space');
    if (moved === 'bell') play('bell');
    moveCarriage(0.11); changed();
  });
}
function home() {
  flash('home');
  whenFree(() => {
    const from = m.page.column;
    if (m.page.newLine() === 'blocked') {
      // A long timed run goes on to a second sheet by itself.
      if (!m.test) return play('stop');
      countKey();
      return swapSheet(new Page(), () => { if (m.test) m.test.fillSheet(m.page); });
    }
    countKey();
    // Sounds are made for every tenth column, so the trip is timed to match.
    const tens = Math.round(Math.max(0, from - m.page.left) / 10), time = calm(TW.homeTime(m.kind, tens * 10)), t = now();
    play('home' + tens);
    m.feed.go(m.page.row, t, calm(0.09), { eased: true });
    m.travel.go(m.page.column, t, time, { eased: true });
    m.leverTurn.go(calm(1), t, calm(0.1), { eased: true });
    move(Math.max(m.feed.end, m.travel.end)); changed();
    hold(time, () => { m.leverTurn.go(0, now(), calm(0.16), { eased: true }); move(m.leverTurn.end); });
  });
}

function toggleShift() { play('shift'); m.shiftNext = !m.shiftNext; moveBasket(); refresh(); }
function toggleLock() { play('shift'); m.shiftLocked = !m.shiftLocked; moveBasket(); refresh(); }
function toggleRibbon() { play('shift'); m.usesRed = !m.usesRed; refresh(); }
/* Shift and caps lock on the computer's own keyboard. */
function realShift(shift, caps) {
  if (shift === m.shiftHeld && caps === m.capsHeld) return;
  if ((shift && !m.shiftHeld) || caps !== m.capsHeld) play('shift');
  m.shiftHeld = shift; m.capsHeld = caps;
  moveBasket(); refresh();
}
function moveBasket() { m.basket.go(isShifted() ? 6 : 0, now(), calm(0.05)); move(m.basket.end); }
function moveCarriage(seconds, after = 0) { m.travel.go(m.page.column, now(), calm(seconds), { after }); move(m.travel.end); }

/* ---------- Paper and machines ---------- */
/* Runs `before` just as the old sheet leaves the machine. */
function swapSheet(next, before) {
  show('machine');
  play('paper');
  m.pull.go(-1300, now(), calm(0.48), { eased: true }); move(now() + calm(0.9));
  hold(calm(0.49), () => {
    if (before) before();
    m.page = next;
    m.feed = new Motion(next.row); m.pull = new Motion(110 + next.row * 20);
    m.pull.go(0, now(), calm(0.28), { eased: true });
    m.travel.go(next.column, now(), calm(0.28), { eased: true });
    move(m.pull.end); changed();
  });
  refresh();
}
function newSheet() {
  if (m.busy || !(m.held || filePage())) return;
  swapSheet(m.page.freshSheet());
}
function choose(kind) {
  if (m.busy || kind === m.kind) return;
  dropPractice();
  saveNow();
  m.kind = settings.machine = kind; saveSettings();
  m.page = loadPage(kind) || unsaved[kind] || new Page();
  show('machine');
  settle(); play('shift'); sound.runMotor();
  buildKeys(); refresh();
}
function settle() {
  m.travel = new Motion(m.page.column); m.feed = new Motion(m.page.row); m.pull = new Motion(); m.swings = [];
  wantFrame();
}

const unsaved = {};   // pages as they are now, for browsers that will not save
let saveTimer = 0, warned = false;
function changed() { m.hasTyped = true; if (!m.held) { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 600); } refresh(); }
/* During a timed run the real page is already saved, and the spare sheet never is. */
function saveNow() {
  clearTimeout(saveTimer); saveTimer = 0;
  if (m.held) return true;
  unsaved[m.kind] = m.page;
  const ok = store.set('page.' + m.kind, m.page);
  if (!ok && store.works && !warned) { warned = true; say('This browser has no room left to save your page.\nPrint it or save it as a PDF, or throw away some pages in the drawer.'); }
  return ok;
}

/* ---------- Drawer ---------- */
function openDrawerFiles() {
  m.drawer = store.keys('drawer.').map((key) => {
    const saved = store.get(key), page = saved && Page.from(saved.page);
    return page && TW.KINDS[saved.kind] ? { page, kind: saved.kind } : null;
  }).filter(Boolean);
}
/* Keeps the page in the machine, unless it is blank. False if it could not be saved, and then it must stay put. */
function filePage() {
  if (m.page.isBlank) return true;
  const filed = { page: m.page, kind: m.kind };
  if (!store.set('drawer.' + m.page.id, filed) && store.works) {
    say('This browser has no room left for another page.\nThrow away some pages in the drawer, or save them as a PDF first.');
    return false;
  }
  m.drawer = m.drawer.filter((f) => f.page.id !== m.page.id).concat(filed);
  return true;
}
function dropPages(ids) { ids.forEach((id) => store.drop('drawer.' + id)); m.drawer = m.drawer.filter((f) => !ids.includes(f.page.id)); }
/* Puts a page from the drawer in its own machine. The page that was there goes in the drawer. */
function putInMachine(filed) {
  if (m.busy || m.held) return;
  choose(filed.kind);
  if (!filePage()) return;
  swapSheet(filed.page, () => {
    // Only leaves the drawer once it is safely saved as the page in the machine.
    m.page = filed.page;
    if (saveNow() || !store.works) dropPages([filed.page.id]);
  });
}

/* ---------- Typing speed ---------- */
let finishAt = 0, ticking = 0;
function setTimer(minutes) {
  whenFree(() => {
    clearTimeout(finishAt);
    m.result = null;
    show('machine');
    // Changing the time before starting keeps the same passage.
    const passage = m.test && m.test.started === null ? m.test.passage : Passage.random();
    m.test = new TypingTest(minutes, passage);
    clearInterval(ticking); ticking = setInterval(refreshTimer, 200);
    // The spare sheet has plain margins, so the lines of the passage fit.
    const needsSpare = !m.held;
    if (needsSpare) { saveNow(); m.held = m.page; }
    if (needsSpare || !m.page.isBlank || m.page.row || m.page.column) swapSheet(new Page());
    refresh();
  });
}
/* Stops the clock. Shows the speed so far, unless there is hardly anything to go on. */
function stopTimer() {
  if (!m.test) return;
  if (m.test.wordsPerMinute(now()) !== null && m.test.strokes) finishTimer(); else putPageBack();
}
function clearTimer() { clearTimeout(finishAt); clearInterval(ticking); m.test = null; m.result = null; }
/* Clears the timer away and brings the real page back. */
function putPageBack() {
  whenFree(() => {
    clearTimer();
    const real = m.held;
    if (real) swapSheet(real, () => { m.held = null; });
    refresh();
  });
}
function countKey() {
  if (!m.test) return;
  const isFirst = m.test.started === null;
  m.test.press(now());
  if (isFirst) finishAt = setTimeout(finishTimer, m.test.length * 1000);
}
function finishTimer() {
  const run = m.test;
  if (!run) return;
  const key = `best.${m.kind}.${run.minutes}`, best = store.get(key);
  const score = run.result(m.page, now(), best);
  if (score.isNewBest) store.set(key, score.wordsPerMinute);
  clearTimer();
  m.result = score;
  play('bell'); refresh();
}
function dropPractice() {
  clearTimer();
  if (m.held) { m.page = m.held; m.held = null; }
}

/* ---------- Drawing ---------- */
const painter = new TW.MachinePainter($('stage'));
let restAt = 0, frame = 0;
function move(until) { restAt = Math.max(restAt, until); wantFrame(); }
function wantFrame() { if (!frame) frame = requestAnimationFrame(draw); }
function draw() {
  frame = 0;
  if (!painter.view.width) return;
  painter.draw(m, now());
  if (now() < restAt + 0.05) wantFrame();
}

let compact = null;
function layout() {
  const width = $('desk').clientWidth, height = $('desk').clientHeight;
  if (!width || !height) return;
  const fingers = window.matchMedia('(pointer: coarse)').matches;
  const small = width < 760 || height < 440 || (fingers && width < 900);
  app.classList.toggle('compact', small);
  app.classList.toggle('short', small && width > height);
  if (small !== compact) { compact = small; buildKeys(); }
  const keys = $('keyboard');
  const scale = Math.min(width / 1280, height / 748);
  keys.style.setProperty('--s', scale);
  $('desk').style.setProperty('--h', Math.min(56, Math.max(28, height * (width > height ? 0.5 : 0.46) / 5)) + 'px');
  $('passage').style.setProperty('--passage', small ? '14px' : Math.max(13, 18 * scale) + 'px');
  painter.resize(width, $('paper').clientHeight, small);
  if (m.view === 'sheet') drawPulledPage();
  wantFrame();
}

/* ---------- Keys on screen ---------- */
const TOOLS = {
  back: ['Back', back], tab: ['Tab', tab], ribbon: ['Red ribbon', toggleRibbon, 'Red'], correct: ['Correct', correct],
  lock: ['Shift lock', toggleLock, 'Lock'], home: ['Return', home], shift: ['Shift', toggleShift],
};
function buildKeys() {
  app.dataset.kind = m.kind;
  const esc = (s) => s.replace('&', '&amp;').replace('<', '&lt;').replace('"', '&quot;');
  const letter = (c) => {
    const up = TW.SHIFTED[c];
    return `<button type="button" tabindex="-1" class="key" data-key="${esc(c)}" style="--w:${m.kind === 'lever' ? 50 : 54};--f:1" aria-label="${esc(up ? c + ' or ' + up : c.toUpperCase())}"><span class="cap">${up ? `<small>${esc(up)}</small>` : ''}<span>${esc(c.toUpperCase())}</span></span></button>`;
  };
  const tool = (id, f) => `<button type="button" tabindex="-1" class="key tool" data-tool="${id}" style="--w:92;--f:${f}" aria-label="${TOOLS[id][0]}"><span class="cap">${compact && TOOLS[id][2] || TOOLS[id][0]}</span></button>`;
  const space = '<button type="button" tabindex="-1" class="key" data-key=" " style="--w:430;--f:4" aria-label="Space"><span class="cap"></span></button>';
  const [r1, r2, r3, r4] = TW.ROWS.map((r) => [...r].map(letter).join('')), mend = m.kind === 'lever' ? 'ribbon' : 'correct';
  const rows = compact
    ? [r1, r2, r3, tool('shift', 1.9) + r4 + tool('back', 1.9), tool('lock', 1.5) + tool('tab', 1.2) + space + tool(mend, 1.9) + tool('home', 2.2)]
    : [r1 + tool('back'), tool('tab') + r2 + tool(mend), tool('lock') + r3 + tool('home'), tool('shift') + r4 + tool('shift'), space];
  $('keyboard').innerHTML = `<div class="well">${rows.map((r) => `<div class="keys">${r}</div>`).join('')}</div>`;
  refreshKeys();
}
const keyButtons = (id) => [...$('keyboard').querySelectorAll('.key')].filter((b) => b.dataset.key === id || b.dataset.tool === id);
function flash(id) {
  for (const b of keyButtons(id)) { b.classList.add('down'); clearTimeout(b.up); b.up = setTimeout(() => b.classList.remove('down'), 110); }
}
function refreshKeys() {
  for (const [id, on] of [['shift', m.shiftNext || m.shiftHeld], ['lock', m.shiftLocked || m.capsHeld], ['ribbon', m.usesRed]])
    for (const b of keyButtons(id)) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
}
function pressOnScreen(button) {
  const { key, tool } = button.dataset;
  if (tool) TOOLS[tool][1](); else if (key === ' ') strike(' ', ' '); else tapLetter(key);
}
$('keyboard').addEventListener('pointerdown', (e) => {
  const button = e.target.closest('.key');
  if (!button || e.button) return;
  e.preventDefault();   // the letter lands as the finger does, and the focus stays where it was
  if (button.hasPointerCapture && button.hasPointerCapture(e.pointerId)) button.releasePointerCapture(e.pointerId);
  pressOnScreen(button);   // the listener below wakes the sound
});
$('keyboard').addEventListener('mousedown', (e) => e.preventDefault());
// Screen readers and switches click without a pointer.
$('keyboard').addEventListener('click', (e) => { const b = e.target.closest('.key'); if (b && e.detail === 0) { sound.wake(); pressOnScreen(b); } });
// Safari on iPhone zooms in on a quick double tap, whatever the page asks for. Cancelling also stops the click,
// which some phones need to start the sound, so this waits until it is running.
$('keyboard').addEventListener('touchend', (e) => { if (e.cancelable && (sound.isRunning || !settings.soundOn)) e.preventDefault(); }, { passive: false });

/* ---------- Words on screen ---------- */
function status() {
  const p = m.page;
  if (!m.hasTyped && p.isBlank) return compact ? 'Tap the keys to type' : 'Type on your keyboard, or click the keys';
  if (p.isAtLineEnd) return p.isOnLastLine ? 'Page full, start a new sheet' : 'End of line, press Return';
  return p.isOnLastLine ? 'Last line of the page' : `Line ${p.row + 1}, column ${p.column + 1}`;
}
const press = (list, test) => list.forEach((b) => b.setAttribute('aria-pressed', test(b)));
let typedTimer = 0;
function refresh() {
  $('status').textContent = m.test ? (m.test.started === null ? 'Copy the passage' : '') : status();
  press(document.querySelectorAll('[data-machine]'), (b) => b.dataset.machine === m.kind);
  $('tools').hidden = !!m.test; $('timer').hidden = !m.test;
  $('openDrawer').disabled = !!m.held;
  const pulled = m.view === 'sheet';   // a narrow screen leaves out the word "page"
  $('pullLabel').innerHTML = pulled ? 'Put <span class="wide">page </span>back' : 'Pull out<span class="wide"> page</span>';
  $('pull').setAttribute('aria-label', pulled ? 'Put page back' : 'Pull out page');
  $('hint').hidden = !isApple || !settings.soundOn || settings.hintSeen || !!m.test || m.view !== 'machine';
  refreshKeys(); refreshTimer(); refreshPassage(); refreshScore(); refreshSetup(); wantFrame();
  clearTimeout(typedTimer); typedTimer = setTimeout(() => { $('typed').textContent = m.page.text; }, 400);
}
function refreshTimer() {
  const run = m.test, t = now();
  if (!run) return;
  const waiting = run.started === null, words = run.wordsPerMinute(t);
  $('clock').textContent = run.clock(t);
  $('speed').textContent = waiting ? '' : words === null ? 'Keep going' : `${words} words a minute`;
  $('lengths').hidden = !waiting;
  press(document.querySelectorAll('[data-minutes]'), (b) => +b.dataset.minutes === run.minutes);
  $('stopTimer').textContent = waiting ? 'Cancel' : 'Stop';
}
/* The lines to copy, held up above the paper. Done letters go pale, wrong ones red, and the next one is marked. */
function refreshPassage() {
  const box = $('passage');
  box.hidden = !m.test || m.view !== 'machine';
  if (box.hidden) return;
  const p = m.page, first = m.test.linesBefore + p.row, lines = m.test.passage.lines, typed = p.cells(p.row);
  box.replaceChildren(...lines.slice(first, first + (app.classList.contains('short') ? 1 : compact ? 2 : 3)).map((line, i) => {
    const div = document.createElement('div');
    if (i) { div.textContent = line; return div; }
    [...line].forEach((letter, c) => {
      const span = document.createElement('span');
      span.textContent = letter;
      if (c < p.column) span.className = (typed[c] || ' ') === letter ? 'done' : 'wrong'; else if (c === p.column) span.className = 'next';
      div.append(span);
    });
    if (p.column >= line.length) { const hint = document.createElement('span'); hint.className = 'next'; hint.textContent = ' Return'; div.append(hint); }
    return div;
  }));
}
let shownScore = null;
function refreshScore() {
  const r = m.result, box = $('score');
  box.hidden = !r || m.view !== 'machine';
  if (!r || r === shownScore) return;
  shownScore = r;
  const length = r.stoppedEarly ? `${r.seconds} seconds` : r.minutes === 1 ? '1 minute' : `${r.minutes} minutes`;
  const mistakes = r.mistakes === 0 ? 'No mistakes' : r.mistakes === 1 ? '1 mistake' : `${r.mistakes} mistakes`;
  const best = r.isNewBest ? (r.oldBest ? `New best for this machine and time. It was ${r.oldBest}.` : 'Your first run of this length on this machine.')
    : r.stoppedEarly ? 'Stopped early, so it does not count as a best.' : r.oldBest ? `Your best for this machine and time is ${r.oldBest}.` : '';
  box.innerHTML = `<b>${r.wordsPerMinute}</b><strong>${r.wordsPerMinute === 1 ? 'word' : 'words'} a minute</strong><strong>${r.accuracy}% accurate</strong>
    <p>${mistakes} in ${length}. Mistakes are taken off your speed.</p><p>${best}</p>
    <div><button type="button" class="btn" data-again>Try again</button><button type="button" class="btn" data-done>Done</button></div>`;
}
function refreshSetup() {
  const p = m.page, locked = !!m.held, gap = TW.NARROWEST;
  $('left').textContent = p.left; $('right').textContent = p.right;
  const ok = { 'left,-5': p.left > 0, 'left,5': p.left + 5 <= p.right - gap, 'right,-5': p.right - 5 >= p.left + gap, 'right,5': p.right < TW.COLUMNS };
  document.querySelectorAll('[data-step]').forEach((b) => { b.disabled = locked || !ok[b.dataset.step]; });
  document.querySelectorAll('[data-spacing]').forEach((b) => { b.disabled = locked; b.setAttribute('aria-pressed', +b.dataset.spacing === p.spacing); });
  $('paperNote').textContent = locked ? 'These wait until your own page is back.' : 'The red marks on the machine show the margins.';
  $('soundOn').checked = settings.soundOn; $('humOn').checked = settings.humOn; $('volume').value = Math.round(settings.volume * 100);
  $('humOn').disabled = $('volume').disabled = !settings.soundOn;
}

/* ---------- Pulled out page, drawer and setup ---------- */
function show(view) {
  if (m.view === view) return;
  const had = m.view;
  m.view = view;
  $('sheet').hidden = view !== 'sheet'; $('drawer').hidden = view !== 'drawer';
  for (const id of ['paper', 'keyboard']) $(id).inert = view !== 'machine';
  if (view === 'sheet') { drawPulledPage(); $('sheet').querySelector('button').focus({ preventScroll: true }); }
  if (view === 'drawer') { picked.clear(); buildDrawer(); $('drawerBar').querySelector('[data-do=close]').focus({ preventScroll: true }); }
  if (had === 'drawer') $('drawerPages').replaceChildren();
  refresh();
}
function toggle(view) {
  if (m.busy || (view === 'drawer' && m.held)) return;
  play('paper'); openSetup(false); show(m.view === view ? 'machine' : view);
}
function drawPulledPage() {
  const box = $('sheet'), side = !compact || app.classList.contains('short'), buttons = box.querySelector('.actions');
  const style = getComputedStyle(box), pad = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
  const tall = box.clientHeight - pad - (side ? 0 : buttons.offsetHeight + 14), wide = box.clientWidth - 24 - (side ? buttons.offsetWidth + 60 : 0);
  const width = Math.max(80, Math.min(wide, tall * TW.SHEET.width / TW.SHEET.height)), picture = $('sheetPicture');
  TW.drawSheet(picture, m.page, m.kind, width);
  picture.style.width = width + 'px';
  picture.setAttribute('aria-label', m.page.text || 'A blank page');
}

const picked = new Set();
/* First page first, as a letter is read. */
const chosen = () => m.drawer.filter((f) => picked.has(f.page.id)).sort((a, b) => a.page.started - b.page.started);
let watcher = null;
function buildDrawer() {
  const list = $('drawerPages');
  if (watcher) watcher.disconnect();
  watcher = new IntersectionObserver((entries) => entries.forEach((e) => {
    if (!e.isIntersecting) return;
    watcher.unobserve(e.target);
    TW.drawSheet(e.target, e.target.filed.page, e.target.filed.kind, e.target.clientWidth || 180);
  }), { root: list, rootMargin: '300px' });
  list.replaceChildren(...[...m.drawer].sort((a, b) => b.page.started - a.page.started).map((filed) => {
    const button = document.createElement('button'), canvas = document.createElement('canvas');
    const when = new Date(filed.page.started).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
    button.type = 'button'; button.className = 'filed'; button.dataset.id = filed.page.id;
    button.title = filed.page.text.slice(0, 200);
    canvas.filed = filed; watcher.observe(canvas);
    button.append(canvas, `${TW.KINDS[filed.kind]}, ${when}`);
    return button;
  }));
  refreshDrawer();
}
function refreshDrawer() {
  const count = chosen().length, empty = !m.drawer.length;
  press($('drawerPages').querySelectorAll('.filed'), (b) => picked.has(b.dataset.id));
  $('drawerEmpty').hidden = !empty; $('drawerPages').hidden = empty;
  $('drawerActions').hidden = !count;
  $('drawerActions').querySelector('[data-do=machine]').hidden = count !== 1;
  $('drawerTitle').textContent = count ? (count === 1 ? '1 page' : `${count} pages`) : empty ? 'Drawer' : 'Choose the pages you want';
}
function openSetup(open) { $('setup').hidden = !open; $('setupButton').setAttribute('aria-expanded', open); if (open) refreshSetup(); }

/* ---------- Printing, PDF and text ---------- */
let printing = null;
async function printSheets(sheets) {
  await Promise.all(sheets.map((s) => document.fonts.load(`17px "${TW.FONTS[s.kind].name}"`))).catch(() => {});
  printing = sheets;
  window.print();
}
// Also covers the browser's own Print command, which prints the page in the machine.
window.addEventListener('beforeprint', () => {
  const sheets = printing || [{ page: m.page, kind: m.kind }];
  $('print').innerHTML = sheets.map((s) => TW.sheetSvg(s.page, s.kind)).join('');
});
window.addEventListener('afterprint', () => { printing = null; });

async function savePdf(sheets) {
  let pdf;
  try { pdf = await TW.makePdf(sheets); } catch (e) { say('The PDF could not be made. Check your internet connection and try again.'); return; }
  const name = sheets.length === 1 ? 'Typed-page.pdf' : 'Typed-pages.pdf', file = new File([pdf], name, { type: 'application/pdf' });
  // On a phone the share sheet can save to Files, which a download from a Home Screen app cannot.
  if (window.matchMedia('(pointer: coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file); link.download = name;
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
async function copyText(sheets) {
  try { await navigator.clipboard.writeText(sheets.map((s) => s.page.text).join('\n\n')); toast('Text copied'); }
  catch (e) { say('This browser did not allow copying.'); }
}

/* ---------- Messages ---------- */
let answer = null;
function ask(text, yes) {
  $('askText').textContent = text; $('askYes').textContent = yes; $('askNo').hidden = false; $('askYes').classList.add('danger');
  $('ask').showModal();
  return new Promise((done) => { answer = done; });
}
function say(text) {
  if ($('ask').open) return;
  $('askText').textContent = text; $('askYes').textContent = 'OK'; $('askNo').hidden = true; $('askYes').classList.remove('danger');
  $('ask').showModal();
}
function reply(value) { const done = answer; answer = null; if ($('ask').open) $('ask').close(); if (done) done(value); }
$('askYes').onclick = () => reply(true);
$('askNo').onclick = () => reply(false);
$('ask').addEventListener('close', () => reply(false));
let toastTimer = 0;
function toast(text) { $('toast').textContent = text; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 1800); }

/* ---------- Buttons ---------- */
document.addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'touch') sound.wake();
  if (!$('setup').hidden && !e.target.closest('#setup, #setupButton')) openSetup(false);
});
// A finger only unlocks sound when it lifts.
for (const lifted of ['pointerup', 'touchend', 'click']) document.addEventListener(lifted, () => sound.wake(), true);
// After a click with the mouse, Return and Space belong to the typewriter again, not to that button.
app.addEventListener('click', (e) => { const b = e.target.closest('button, #legal a'); if (b && e.detail > 0 && m.view === 'machine') b.blur(); });

document.querySelectorAll('[data-machine]').forEach((b) => { b.onclick = () => { openSetup(false); choose(b.dataset.machine); }; });
document.querySelectorAll('[data-minutes]').forEach((b) => { b.onclick = () => setTimer(+b.dataset.minutes); });
$('timeMe').onclick = () => { openSetup(false); setTimer(m.result ? m.result.minutes : 1); };
$('stopTimer').onclick = stopTimer;
$('pull').onclick = () => toggle('sheet');
$('newSheet').onclick = newSheet;
$('openDrawer').onclick = () => toggle('drawer');
$('hintClose').onclick = () => { settings.hintSeen = true; saveSettings(); refresh(); };
$('setupButton').onclick = () => openSetup($('setup').hidden);
$('score').onclick = (e) => { if (e.target.closest('[data-again]')) setTimer(m.result.minutes); else if (e.target.closest('[data-done]')) putPageBack(); };

$('sheet').onclick = (e) => {
  const what = e.target.dataset.do, sheets = [{ page: m.page, kind: m.kind }];
  if (what === 'close') toggle('sheet'); else if (what === 'print') printSheets(sheets); else if (what === 'pdf') savePdf(sheets);
  else if (what === 'copy') copyText(sheets); else if (what === 'new') newSheet();
};
$('drawerBar').onclick = async (e) => {
  const what = e.target.dataset.do, sheets = chosen();
  if (what === 'close') toggle('drawer'); else if (what === 'machine') putInMachine(sheets[0]); else if (what === 'print') printSheets(sheets);
  else if (what === 'pdf') savePdf(sheets); else if (what === 'copy') copyText(sheets);
  else if (what === 'discard') {
    const one = sheets.length === 1;
    if (!await ask(one ? 'Throw away this page?\nYou cannot get it back.' : `Throw away these ${sheets.length} pages?\nYou cannot get them back.`, 'Throw away')) return;
    dropPages(sheets.map((s) => s.page.id)); picked.clear(); buildDrawer();
  }
};
$('drawerPages').onclick = (e) => {
  const b = e.target.closest('.filed');
  if (!b) return;
  if (!picked.delete(b.dataset.id)) picked.add(b.dataset.id);
  refreshDrawer();
};

document.querySelectorAll('[data-step]').forEach((b) => {
  b.onclick = () => {
    if (m.busy || m.held) return;
    const [side, by] = b.dataset.step.split(','), p = m.page;
    p.setMargins(p.left + (side === 'left' ? +by : 0), p.right + (side === 'right' ? +by : 0));
    play('space'); moveCarriage(0.11); changed();
  };
});
document.querySelectorAll('[data-spacing]').forEach((b) => { b.onclick = () => { if (m.busy || m.held) return; m.page.setSpacing(+b.dataset.spacing); play('shift'); changed(); }; });
$('soundOn').onchange = (e) => { settings.soundOn = e.target.checked; saveSettings(); sound.ignoreSilentSwitch(); sound.wake(); sound.runMotor(); if (settings.soundOn) play('key0'); refresh(); };
$('humOn').onchange = (e) => { settings.humOn = e.target.checked; saveSettings(); sound.runMotor(); };
$('volume').oninput = (e) => { settings.volume = e.target.value / 100; sound.setVolume(); };
$('volume').onchange = () => { saveSettings(); play('key0'); };

/* ---------- The computer's own keyboard ---------- */
const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
document.addEventListener('keydown', (e) => {
  if ($('ask').open || e.isComposing) return;
  const altGr = e.getModifierState('AltGraph'), key = e.key, at = document.activeElement;
  // Leave the browser's own shortcuts alone.
  if (e.metaKey || ((e.ctrlKey || (e.altKey && !isMac)) && !altGr)) return;
  sound.wake();
  if (key === 'Escape') {
    if (e.repeat) return;
    if (!$('setup').hidden) { openSetup(false); $('setupButton').focus(); }
    else if (m.view !== 'machine') toggle(m.view);
    else if (m.test) stopTimer();
    else if (m.result) putPageBack();
    return;
  }
  if (m.view !== 'machine') return;
  realShift(e.shiftKey, e.getModifierState('CapsLock'));
  // While a button or slider has the focus, these keys work it.
  const onControl = at && at !== document.body && at !== $('paper') && at.matches('button, input, a');
  if (onControl && (['Tab', 'Enter', ' ', 'Home', 'End'].includes(key) || key.startsWith('Arrow'))) return;
  if (key === 'Tab') { if (e.shiftKey) return; e.preventDefault(); if (!e.repeat) tab(); }
  else if (key === 'Enter') { e.preventDefault(); if (!e.repeat) home(); }
  else if (key === 'Backspace' || key === 'Delete') { e.preventDefault(); if (m.kind === 'lever') back(); else correct(); }
  else if (key === ' ') { e.preventDefault(); strike(' ', ' ', !e.repeat); }   // Space may repeat. Letters may not.
  else if (key.length === 1) { e.preventDefault(); if (!e.repeat && !typeLetter(key)) play('stop'); }
});
document.addEventListener('keyup', (e) => { if (e.key === 'Shift' || e.key === 'CapsLock') realShift(e.shiftKey, e.getModifierState('CapsLock')); });

/* ---------- Coming and going ---------- */
function leave() { if (saveTimer) saveNow(); }
window.addEventListener('blur', () => { realShift(false, m.capsHeld); leave(); sound.runMotor(); });
window.addEventListener('focus', () => sound.runMotor());
window.addEventListener('pagehide', leave);
document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); if (sound.silence) sound.ignoreSilentSwitch(); sound.runMotor(); });
// Another tab changed something. This one follows, so the two do not save over each other.
window.addEventListener('storage', (e) => {
  if (!e.key || !e.key.startsWith(PREFIX)) return;
  if (e.key.startsWith(PREFIX + 'drawer.')) { openDrawerFiles(); if (m.view === 'drawer') buildDrawer(); }
  if (e.key === PREFIX + 'page.' + m.kind && !m.busy) {
    const page = loadPage(m.kind);
    if (!page) return;
    if (m.held) m.held = page; else { clearTimeout(saveTimer); saveTimer = 0; m.page = page; settle(); if (m.view === 'sheet') drawPulledPage(); refresh(); }
  }
});

openDrawerFiles();
// If the tab closed halfway through a swap, a page can be both here and in a machine. The one in the machine is newer.
for (const kind of Object.keys(TW.KINDS)) { const page = loadPage(kind); if (page) dropPages([page.id].filter((id) => m.drawer.some((f) => f.page.id === id))); }
settle(); layout(); refresh();
new ResizeObserver(layout).observe($('desk'));
window.addEventListener('resize', layout);   // a move to another screen can change the sharpness alone
Promise.all(Object.values(TW.FONTS).map((f) => document.fonts.load(`17px "${f.name}"`))).catch(() => {}).then(() => { painter.ink.forget(); wantFrame(); });
sound.prepare();
window.typewriter = { m, VERSION };   // for the tests

if ('serviceWorker' in navigator && /^(apexfoundryworks\.com|localhost|127\.0\.0\.1)$/.test(location.hostname)) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
