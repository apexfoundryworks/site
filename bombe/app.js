// The Bombe page: five steps from a message nobody can read to its plain text. solver.js does the
// breaking, in workers, so that the page stays smooth.

import { ARMY, Enigma, groups, letter, letters, text, typed, writeSheet } from '../enigma/engine.js';
import { copy, el, showReading, toast } from '../enigma/ui.js';
import examples, { typedText } from './examples.js';
import { layOut } from './graph.js';
import { Crib, LONGEST_GUESS, ORDERS, SHORTEST_GUESS, SHORTEST_MESSAGE, clashes, isCertain, offsets, places, plan, turnovers } from './solver.js';

const $ = id => document.getElementById(id);
const store = {
  get() { try { return JSON.parse(localStorage.getItem('bombe.state')) || {}; } catch { return {}; } },
  set(v) { try { localStorage.setItem('bombe.state', JSON.stringify(v)); } catch { /* private mode or full */ } },
};
const LONGEST = 2000, SETTINGS = 17576;
const NAMES = { message: 'Message', guess: 'Guess', menu: 'Menu', bombe: 'Bombe', answer: 'Answer' }, STEPS = Object.keys(NAMES);
/** Seconds spent showing one rotor order in the first run through all 60, and each later run with
 *  all 60 at once. Later runs only differ in when the rotors turn over. */
const SPEEDS = { Slow: [4, 4], Normal: [.4, 1], 'Full speed': [0, 0] };
const SHOWN = 10;   // how many of the later runs are slowed down to watch
const random = n => Math.floor(Math.random() * n);
function shuffled(a) { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = random(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// MARK: State

const s = {
  step: 'message', text: '', guess: '', reflector: 'B', speed: 'Normal', noGuess: false, place: 0, isExample: false, asWords: true,
  cipher: [], word: [], places: [],
};
const idle = () => ({
  phase: 'ready', rotors: ['I', 'II', 'III'], turnover: turnovers(1)[0], place: s.place, orders: 0, stops: 0, lines: [], best: null, bestStop: null,
  allAtOnce: false, pace: 0, began: 0, stage: '', progress: 0, pass: 0, passes: 0, left: 0,
});
let run = idle(), ticket = 0;

const save = () => store.set({ text: s.text, guess: s.guess, reflector: s.reflector, noGuess: s.noGuess, place: s.place, isExample: s.isExample, step: s.step, answer: answer() });
/** What is worth keeping of a finished search, so that a reload does not throw the answer away. */
const answer = () => run.best && run.phase !== 'running' ? { phase: run.phase, rotors: run.rotors, turnover: run.turnover, place: run.place, orders: run.orders, stops: run.stops, best: run.best, bestStop: run.bestStop } : null;
/** Takes in a changed message or guess. */
function edited() {
  s.cipher = typed(s.text).slice(0, LONGEST);
  s.word = typed(s.guess).slice(0, LONGEST_GUESS);
  s.places = places(s.cipher, s.word);
  s.place = s.places[0] ?? 0;
  s.isExample = false;
  clearRun(); save();
}
function clearRun() {
  ticket++; stopWorkers();
  run = idle();
  if (s.step === 'answer') s.step = 'bombe';
}
/** Enciphers a sample with settings picked at random and forgotten straight away. */
function loadExample(e) {
  const long = !e.guess, m = new Enigma({ rotors: shuffled(['I', 'II', 'III', 'IV', 'V']).slice(0, 3), rings: [0, 0, 0].map(() => random(26)), positions: [0, 0, 0].map(() => random(26)) });
  const l = shuffled(Array(26).keys());
  // Long practice messages have 6 cables, as in 1938, so that they break without a guess.
  for (let i = 0; i < (long ? 6 : 10); i++) m.plug(l[2 * i], l[2 * i + 1]);
  const plain = typedText(e.text);
  s.text = groups(m.encipher(letters(plain))).join(' ');
  s.guess = e.guess; s.noGuess = long; s.reflector = 'B';
  edited();
  // A practice guess starts where it belongs. Real codebreakers often knew the place too.
  if (e.guess) s.place = run.place = plain.indexOf(e.guess);
  s.isExample = true;
  save();
}
const lastPlace = () => Math.max(0, s.cipher.length - s.word.length);
function move(p) {
  const q = Math.min(Math.max(p, 0), lastPlace());
  if (q === s.place) return;
  s.place = q; clearRun(); save(); refresh();
}
const clash = () => clashes(s.cipher, s.word, s.place);
const messageIsReady = () => s.cipher.length >= 40;
const guessIsReady = () => messageIsReady() && s.word.length >= SHORTEST_GUESS && s.word.length <= s.cipher.length && !clash().length;
const longEnough = () => s.cipher.length >= SHORTEST_MESSAGE;
const crib = () => new Crib(s.cipher, s.word, s.place);
const canOpen = step => ({
  message: () => true, guess: messageIsReady, menu: () => guessIsReady() && !s.noGuess,
  bombe: () => s.noGuess ? longEnough() : guessIsReady(), answer: () => !!run.best,
})[step]();

// MARK: Workers

let workers = [], queue = [];
const waiting = new Map();
let nextId = 1;
function stopWorkers() { workers.forEach(w => w.worker.terminate()); workers = []; queue = []; waiting.clear(); }
function pump() {
  // One core is left for the page itself.
  const most = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1));
  while (queue.length) {
    let w = workers.find(w => !w.busy);
    if (!w) {
      if (workers.length >= most) return;
      const worker = new Worker(new URL('worker.js', import.meta.url), { type: 'module' });
      w = { worker, busy: false };
      worker.onmessage = ({ data }) => {
        w.busy = false;
        const done = waiting.get(data.id);
        waiting.delete(data.id);
        if (data.error) done?.no(new Error(data.error)); else done?.ok(data.result);
        pump();
      };
      worker.onerror = e => { e.preventDefault(); waiting.forEach(d => d.no(new Error(e.message || 'The code breaker could not start.'))); };
      workers.push(w);
    }
    const task = queue.shift();
    w.busy = true;
    waiting.set(task.id, task);
    w.worker.postMessage({ id: task.id, kind: task.kind, job: task.job });
  }
}
const work = (kind, job) => new Promise((ok, no) => { queue.push({ id: nextId++, kind, job, ok, no }); pump(); });
const sleep = seconds => new Promise(r => setTimeout(r, seconds * 1000));

// MARK: Breaking

async function start() {
  if (!canOpen('bombe')) return;
  clearRun();
  const mine = ticket, live = () => mine === ticket;
  run.phase = 'running';
  render();
  try { await (s.noGuess ? hunt(live) : search(live)); } catch (e) {
    if (!live()) return;
    clearRun(); render();
    toast('The search stopped: ' + e.message);
    return;
  }
  if (!live()) return;
  if (run.phase === 'running') run.phase = 'failed';
  // Once it is broken the workers, and the memory they use, can go.
  stopWorkers(); save(); render();
}

async function search(live) {
  const { cipher, word, reflector } = s;
  const passes = plan(s.places, s.place, word.length);
  let since = 0;
  for (const [n, { place, turnover }] of passes.entries()) {
    // The first pass may be slowed down to watch, so the time left is judged by the ones after it.
    if (n === 1) since = performance.now();
    Object.assign(run, { pass: n + 1, passes: passes.length, progress: n / passes.length });
    if (n > 3) run.left = (performance.now() - since) / (n - 1) * (passes.length - n);
    for (let next = 0; next < ORDERS.length;) {
      const all = s.speed === 'Full speed' || n > 0, end = all ? ORDERS.length : next + 1, 
        seconds = n > SHOWN ? 0 : SPEEDS[s.speed][n ? 1 : 0];   // after that, watching would only hold up the answer
      Object.assign(run, { allAtOnce: all, pace: seconds, place, turnover, rotors: ORDERS[next], began: performance.now() });
      refresh();
      const jobs = [];
      for (let order = next; order < end; order++) {
        jobs.push(work('run', { order, reflector, cipher, word, place, turnover }).then(r => { if (live()) { run.orders++; run.stops += r.count; refresh(); } return r; }));
      }
      const [results] = await Promise.all([Promise.all(jobs), sleep(seconds)]);
      if (!live() || take(results)) return;
      next = end;
    }
  }
}
function addLine(stop, solution) { run.lines.push({ stop, solution }); if (run.lines.length > 300) run.lines.shift(); }
function solved(stop, solution) { Object.assign(run, { best: solution, bestStop: stop, rotors: stop.rotors, phase: 'solved' }); }
/** Adds results to the log. True when the message is broken. */
function take(results) {
  let winner = null;
  for (const { shown } of results) for (const line of shown) {
    const { stop, solution } = line;
    if (isCertain(solution) && solution.bits > (winner?.solution.bits ?? 0)) { if (winner) addLine(winner.stop, winner.solution); winner = line; continue; }
    addLine(stop, solution);
    if (solution && solution.bits > 12 && solution.bits > (run.best?.bits ?? 0)) { run.best = solution; run.bestStop = stop; }
  }
  if (!winner) return false;
  addLine(winner.stop, winner.solution);      // the log shows the newest line first
  solved(winner.stop, winner.solution);
  return true;
}

async function hunt(live) {
  const { cipher, reflector } = s;
  run.allAtOnce = true;
  const began = performance.now();
  run.stage = 'Counting letters at every rotor position, and looking for cables';
  // 1. Every position of every rotor order, without cables, then a quick look for cables at the best.
  const found = await Promise.all(ORDERS.map((_, order) => work('hunt', { order, reflector, cipher }).then(r => {
    if (live()) { run.orders++; run.progress = run.orders / 60 * .85; if (run.orders > 5) run.left = (performance.now() - began) / run.orders * (60 - run.orders); run.rotors = ORDERS[order]; refresh(); }
    return r;
  })));
  if (!live()) return;
  // 2. The full work on the most promising, best first, until one reads as language.
  const top = found.flat().sort((a, b) => b.bunched - a.bunched).slice(0, 300);
  run.stage = 'Reading the most promising settings'; run.left = 0;
  for (let from = 0; from < top.length; from += 24) {
    const batch = top.slice(from, from + 24);
    const tried = await Promise.all(batch.map(candidate => work('solve', { candidate, reflector, cipher })));
    if (!live()) return;
    run.progress = .85 + (from + batch.length) / top.length * .15;
    run.stops += batch.length;
    const best = tried.map((solution, i) => ({ solution, stop: { rotors: batch[i].rotors, drums: batch[i].positions } })).sort((a, b) => a.solution.bits - b.solution.bits).slice(-3);
    for (const { stop, solution } of best) addLine(stop, solution);
    if (isCertain(best.at(-1).solution)) { solved(best.at(-1).stop, best.at(-1).solution); return; }
    refresh();
  }
}

// MARK: The words on the page

const heading = () => ({
  message: "Start with a message you can't read", guess: s.noGuess ? 'Or try without a guess' : 'Guess some words in it', menu: 'Turn the guess into a wiring plan',
  bombe: s.noGuess ? 'Let the computer hunt for the settings' : 'Let the Bombe hunt for the settings', answer: 'Read the message',
})[s.step];
const story = () => ({
  message: 'Enigma has about 159 million million million possible settings, far too many to try one by one. The codebreakers at Bletchley Park needed a shortcut.',
  guess: s.noGuess
    ? 'Bletchley Park always needed a guess. A modern computer can do without one: in a long message, the letters bunch up the way language does once the rotors are right, even before the cables are found. With 10 cables it needs about 1,000 letters and still fails sometimes. With 6 cables, as in 1938, about 500 letters are enough.'
    : "Many messages began the same way or held a weather report, so the codebreakers could guess a few words. They called this a crib. Enigma also had a flaw: it never turns a letter into itself. If the guess and the message share a letter in the same place, the guess can't belong there.",
  menu: 'Each pair of letters, one from the guess and one from the message, was joined through the rotors at one step. Linking the pairs gives this diagram, which they called a menu. Loops matter most, because a wrong setting rarely fits all the way around one.',
  bombe: s.noGuess
    ? 'With no menu to test, the computer tries all 17,576 positions of all 60 rotor orders, and counts how often letters repeat in each result. It keeps the best, finds their cables by trial and error, and stops when one reads as English or German. This can take a few minutes, longer on a phone. Keep this page open.'
    : 'Each column of drums copies one Enigma, set to one link of the menu. The machine tries all 17,576 positions of the drums for each of the 60 ways to pick and order the rotors. It stops where the plugboard cables fit together without a contradiction.',
  answer: s.noGuess
    ? 'The letter counts gave the rotors and their positions. The cables and ring settings came from trial and error until the whole message read as language.'
    : 'The drum position gives the rotors and most of the cables. The rest comes from trying ring settings and spare cables until the whole message reads as language.',
})[s.step];
/** A rough time, since a browser's speed goes up and down. */
function about(ms) {
  const m = ms / 60000;
  return m < 1 ? 'less than a minute' : m < 1.5 ? 'about a minute' : m < 90 ? `about ${m < 10 ? Math.round(m) : Math.round(m / 5) * 5} minutes` : `about ${Math.round(m / 60)} hours`;
}
/** True if this is the message now on the Enigma page, and its machine is an M4 that no Enigma I can match. */
function fromM4() {
  try {
    const e = JSON.parse(localStorage.getItem('enigma.state')), f = e?.machine?.fourth;
    if (!f || !Enigma.valid(e.machine) || !s.cipher.length || e.typed.length !== typed(s.text).length) return false;
    // Beta with reflector B, or Gamma with C, at rest: the M4 then works like an Enigma I.
    if (f.ring === f.position && f.kind === { B: 'Beta', C: 'Gamma' }[e.machine.reflector] && e.machine.rotors.every(r => ARMY.includes(r))) return false;
    const m = new Enigma(e.machine);
    m.windows = e.start;
    return text(m.encipher(letters(e.typed)).slice(0, LONGEST)) === text(s.cipher);
  } catch { return false; }
}
function blocked() {
  if (s.step === 'message' && !messageIsReady()) return 'The message needs at least 40 letters.';
  if (s.step !== 'guess') return '';
  if (s.noGuess) return longEnough() ? '' : `Without a guess, the message needs at least ${SHORTEST_MESSAGE} letters.`;
  if (s.word.length < SHORTEST_GUESS) return `The guess needs at least ${SHORTEST_GUESS} letters.`;
  return guessIsReady() ? '' : "The guess can't be here. Move it to a green place.";
}

// MARK: Views. Each returns its elements, and a function that brings them up to date.

const paper = (title, ...inside) => el('section', { class: 'paper' }, el('h2', {}, title), ...inside);
const button = (label, onclick, props = {}) => el('button', { type: 'button', onclick, ...props }, label);
/** A row of buttons of which one is pressed. */
function segments(name, options, get, set) {
  const row = el('div', { class: 'segments', role: 'group', 'aria-label': name }, options.map(o => button(o, () => { set(o); update(); }, { 'data-value': o })));
  const update = () => { for (const b of row.children) b.setAttribute('aria-pressed', b.dataset.value === get()); };
  update();
  return row;
}

const views = {
  message() {
    const box = el('textarea', { 'aria-label': 'Intercepted message', spellcheck: 'false', autocomplete: 'off', autocapitalize: 'characters', oninput: () => { s.text = box.value; edited(); refresh(); } });
    const count = el('p', { class: 'dim' }), example = el('p', { style: 'color:var(--amber)' }, '✓ This is a practice message.');
    const m4 = el('p', { class: 'wrong', role: 'status' });
    const names = [...new Set(examples.map(e => e.group))];
    const pick = el('select', { 'aria-label': 'New practice message', onchange: () => { loadExample(examples[pick.value]); pick.value = ''; render(); } },
      el('option', { value: '' }, 'New practice message…'), names.map(g => el('optgroup', { label: g }, examples.map((e, i) => e.group === g && el('option', { value: i }, e.name)))));
    return [el('div', { class: 'two' },
      paper('Intercepted message', box, count, m4),
      el('div', {}, el('h2', {}, 'Use your own'),
        el('p', {}, 'On the ', el('a', { href: '../enigma/' }, 'Enigma page'), ', type a message and press Copy. Then paste it here. Longer messages are easier to break: aim for 80 letters or more.'),
        el('p', { class: 'dim' }, 'Use the Enigma I (army). The Bombe cannot break the M4 of the U-boats, which has a fourth rotor.'),
        button('Clear the message', () => { s.text = s.guess = ''; s.noGuess = false; edited(); render(); $('view').querySelector('textarea').focus(); }),
        el('hr'), el('h2', {}, 'Or practise'),
        el('p', {}, 'Get a message made with random settings. The page forgets the settings right away, so the break is real.'), pick, example)),
    () => {
      if (box.value !== s.text) box.value = s.text;
      const n = s.cipher.length;
      count.textContent = `${n.toLocaleString()} letters${typed(s.text).length > LONGEST ? `. Only the first ${LONGEST.toLocaleString()} are used.` : ''}`;
      example.hidden = !s.isExample;
      m4.hidden = !fromM4();
      m4.textContent = m4.hidden ? '' : 'This message comes from the M4 on your Enigma page. The Bombe only breaks the Enigma I, so it will not find the answer.';
    }];
  },

  guess() {
    const check = el('input', { type: 'checkbox', checked: s.noGuess, onchange: () => { s.noGuess = check.checked; clearRun(); save(); render(); } });
    const choice = el('label', { class: 'check' }, check, 'Try without a guess (long messages only)');
    if (s.noGuess) {
      const n = s.cipher.length.toLocaleString();
      return [paper('The guess', choice, el('p', {}, longEnough() ? `The message has ${n} letters, enough to try.` : `The message has ${n} letters. Without a guess it needs at least ${SHORTEST_MESSAGE}, and 1,000 or more is better.`)), () => {}];
    }
    const box = el('input', { type: 'text', 'aria-label': 'Guess', placeholder: 'Words you think are in it', spellcheck: 'false', autocomplete: 'off', autocapitalize: 'characters', value: s.guess, oninput: () => { s.guess = box.value; edited(); refresh(); } });
    const count = el('span', { class: 'dim' }), hint = el('p', { class: 'dim' }), note = el('p');
    const strip = el('div', { class: 'strip', role: 'slider', tabindex: 0, 'aria-label': 'Place of the guess', onkeydown: e => {
      const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
      if (d) { e.preventDefault(); move(s.place + d); }
    } });
    const map = el('canvas', { class: 'map', 'aria-hidden': 'true' });
    const earlier = button('‹ Earlier place', () => move(s.places.findLast(p => p < s.place)), { }), later = button('Later place ›', () => move(s.places.find(p => p > s.place)));
    const verdict = el('span', { role: 'status' }), total = el('p', { class: 'dim' });
    const tools = el('div', {}, strip, map, el('div', { class: 'row' }, earlier, later, verdict), total);
    let from = null, cell = 30;
    const grab = (target, go) => {
      target.addEventListener('pointerdown', e => { if (e.button) return; from = { x: e.clientX, place: s.place }; target.setPointerCapture(e.pointerId); if (target === map) go(e); });
      target.addEventListener('pointermove', e => { if (from) go(e); });
      for (const t of ['pointerup', 'pointercancel']) target.addEventListener(t, () => { from = null; });
    };
    grab(strip, e => move(from.place + Math.round((e.clientX - from.x) / cell)));
    grab(map, e => { const r = map.getBoundingClientRect(); move(Math.floor((e.clientX - r.left) / r.width * (lastPlace() + 1))); });
    return [paper('The guess', choice, el('div', { class: 'guess' }, box, count), hint, note, tools), () => {
      const { cipher, word, place } = s, n = word.length;
      count.textContent = `${n} letters`;
      hint.textContent = `8 to 26 letters, no spaces needed. 14 or more works best.${typed(s.guess).length > LONGEST_GUESS ? ' Only the first 26 are used.' : ''}`;
      note.textContent = !n ? 'Type a guess to slide it along the message.' : n > cipher.length ? 'The guess is longer than the message.' : '';
      tools.hidden = !!note.textContent;
      if (tools.hidden) return;
      const bad = clash(), width = strip.clientWidth || 600;
      cell = Math.min(30, Math.max(11, Math.floor(width / (n + 2))));   // all of the guess shows, on a phone too
      const across = Math.floor(width / cell), first = Math.max(0, Math.min(place - Math.max(1, Math.floor((across - n) / 2)), cipher.length - across));
      strip.style.setProperty('--cell', cell + 'px');
      strip.replaceChildren(...cipher.slice(first, first + across).map((c, k) => {
        const i = first + k, j = i - place, inside = j >= 0 && j < n, wrong = inside && bad.includes(j);
        return el('div', { class: inside ? wrong ? 'in bad' : 'in' : '' }, el('small', {}, i % 5 ? '' : String(i + 1)), el('span', {}, letter(c)), el('small', {}, inside ? wrong ? '=' : '|' : ''), el('b', {}, inside ? letter(word[j]) : ''));
      }));
      const c = map.getContext('2d'), w = map.clientWidth || 600, all = lastPlace() + 1, one = w / all, ratio = devicePixelRatio || 1, good = new Set(s.places);
      map.width = w * ratio; map.height = 36 * ratio; c.scale(ratio, ratio);
      for (let p = 0; p < all; p++) { c.fillStyle = good.has(p) ? 'rgba(31,102,51,.75)' : 'rgba(179,26,18,.35)'; c.fillRect(p * one, 7, Math.max(one - (one > 4 ? 1 : 0), .5), 20); }
      const size = Math.max(one, 6) + 2;
      c.strokeStyle = '#211c17'; c.lineWidth = 2.5;
      c.strokeRect(Math.max(1.25, Math.min((place + .5) * one - size / 2, w - size - 1.25)), 3, size, 28);
      earlier.disabled = !s.places.some(p => p < place); later.disabled = !s.places.some(p => p > place);
      verdict.className = bad.length ? 'wrong' : 'good';
      verdict.textContent = `Letter ${place + 1}: ` + (bad.length ? `impossible, ${bad.length} letter${bad.length === 1 ? ' matches' : 's match'} itself` : 'possible, no letter matches itself');
      for (const [k, v] of [['min', 1], ['max', all], ['now', place + 1], ['text', verdict.textContent]]) strip.setAttribute('aria-value' + k, v);
      total.textContent = `${s.places.length} of ${all} places are possible. ` + (s.isExample ? 'This practice guess started out in the right place.' : "If you don't know the place, leave it at the first one. The Bombe tries the others afterwards, which can take many minutes.");
    }];
  },

  menu() {
    const c = crib(), wired = new Set(c.menus.flat().map(l => l.step)).size, loops = c.loops, { edges, points } = layOut(c);
    const strength = wired + 2 * loops >= 14 ? ['Strong', 'False stops will be rare.'] : wired + 2 * loops >= 11 ? ['Fair', 'There will be some false stops to sift through.']
      : ['Weak', 'There will be thousands of false stops, so it takes longer. A longer guess helps.'];
    const sheet = el('div', { role: 'img', 'aria-label': 'Menu. ' + c.links.map(l => `${l.step + 1}: ${letter(l.a)} to ${letter(l.b)}`).join(', ') });
    const facts = [[wired, 'links to wire up'], [loops, loops === 1 ? 'loop, in red' : 'loops, in red'], strength];
    return [el('div', { class: 'two' }, el('section', { class: 'paper menu' }, el('h2', {}, 'Menu'), sheet), el('div', {},
      el('dl', { class: 'facts' }, facts.map(([big, small]) => el('div', {}, el('dt', {}, String(big)), el('dd', {}, small)))),
      el('p', {}, 'Each number is a step after the guess begins. Link 3 between two letters means: at step 3, the rotors joined them.'),
      wired < c.links.length && el('p', {}, 'Letter pairs that link to nothing else are left off the Bombe and used at the end as a check.'))),
    () => {
      const ns = 'http://www.w3.org/2000/svg', node = (tag, props, inside = '') => { const e = document.createElementNS(ns, tag); for (const k in props) e.setAttribute(k, props[k]); e.textContent = inside; return e; };
      const svg = node('svg', { 'aria-hidden': 'true' });
      sheet.replaceChildren(svg);
      const { width, height } = svg.getBoundingClientRect(), narrow = width < height * 1.1;
      // On a phone the drawing stands on its side.
      const at = a => { const [x, y] = points.get(a), [u, v] = narrow ? [y, x] : [x, y]; return [22 + u * (width - 44), 24 + v * (height - 48)]; };
      for (const e of edges) { const [x1, y1] = at(e.a), [x2, y2] = at(e.b); svg.append(node('line', { x1, y1, x2, y2, stroke: e.loop ? '#b31a12' : '#4b433a', 'stroke-width': e.loop ? 3 : 2 })); }
      for (const e of edges) { const p = at(e.a), q = at(e.b); svg.append(node('text', { x: (p[0] + q[0]) / 2, y: (p[1] + q[1]) / 2, class: 'step' + (e.loop ? ' loop' : '') }, e.steps.map(n => n + 1).join(', '))); }
      for (const a of points.keys()) { const [x, y] = at(a); svg.append(node('circle', { cx: x, cy: y, r: 18, fill: '#e0d3b1', stroke: '#211c17', 'stroke-width': 2 }), node('text', { x, y: y + 1 }, letter(a))); }
    }];
  },

  bombe() {
    const bank = el('canvas', { id: 'bank', role: 'img', 'aria-label': 'The front of the Bombe' });
    const go = button('', () => { if (run.phase === 'running') { clearRun(); render(); } else start(); }, { class: 'main' });
    const status = el('p', { role: 'status' }), counts = el('p'), assumed = el('p', { class: 'dim' }), bar = el('progress', { max: 1, 'aria-label': 'Progress' }), time = el('p');
    const speed = !s.noGuess && segments('Speed', Object.keys(SPEEDS), () => s.speed, v => { s.speed = v; });
    const reflector = el('div', {}, el('div', { class: 'row' }, 'Reflector', segments('Reflector', ['A', 'B', 'C'], () => s.reflector, v => { if (v !== s.reflector) { s.reflector = v; clearRun(); save(); refresh(); } })),
      el('p', { class: 'dim' }, el('small', {}, 'Leave the reflector on B, unless the sender used another.')));
    const empty = el('p', { class: 'dim' }, s.noGuess ? 'The most promising settings are written here as they are read.' : 'When the drums stop, the position is written here. Most stops are chance. The right one turns the message into words.');
    const log = el('ul', { class: 'log', tabindex: 0, 'aria-label': 'Stops' });
    let shown = null;
    return [[bank, el('div', { class: 'bombe' }, el('div', {}, el('div', { class: 'row' }, go, speed), status, bar, time, counts, assumed, reflector), paper('Stops', empty, log))], () => {
      const { phase } = run, order = run.rotors.join(', ');
      go.textContent = phase === 'running' ? 'Stop' : phase !== 'ready' ? 'Run again' : s.noGuess ? 'Start the search' : 'Start the Bombe';
      status.className = 'status ' + phase;
      const links = s.noGuess || !guessIsReady() ? 0 : crib().menus.flat().length, room = columns();
      status.textContent = phase === 'solved' ? `Broken! The rotors are ${order}.`
        : s.noGuess ? { ready: `Ready to search ${s.cipher.length.toLocaleString()} letters with no guess.`, running: run.stage, failed: 'No setting read as language. The message may be too short or have too many cables. A guess would help. Messages from the M4 of the U-boats cannot be broken here.' }[phase]
        : { ready: `Ready. The drums are set for ${links} links.${links > room ? ` The front has room to show ${room} of them.` : ''}`,
          running: run.allAtOnce ? 'Trying all rotor orders at once' : `Trying rotors ${order}`,
          failed: run.best ? 'Nothing certain turned up, but one stop looks promising. See Answer. A longer guess or message would settle it.' : 'No setting fits. Check the guess and the reflector, or try a longer guess. Messages from the M4 of the U-boats cannot be broken here.' }[phase];
      reflector.hidden = phase !== 'ready'; counts.hidden = phase === 'ready';
      bar.hidden = phase !== 'running'; bar.value = run.progress;
      time.hidden = phase !== 'running' || !run.left && !(run.pass > 1);
      time.textContent = s.noGuess ? `This step has ${about(run.left)} left.`
        : `Pass ${run.pass.toLocaleString()} of ${run.passes.toLocaleString()}.` + (run.left ? ` Trying everything would take ${about(run.left)} more. The answer can turn up at any time.` : '');
      counts.textContent = s.noGuess ? `Rotor orders counted: ${run.orders} of 60. Settings read: ${run.stops}.` : `Settings tried: ${(run.orders * SETTINGS).toLocaleString()}. Stops: ${run.stops.toLocaleString()}.`;
      const t = run.turnover;
      assumed.hidden = phase !== 'running' || s.noGuess;
      assumed.textContent = (run.place !== s.place ? `Now trying the guess at letter ${run.place + 1}. ` : '')
        + (t.double ? `Assuming the middle and left rotors move together at step ${t.step + 2}.` : t.step ? `Assuming the middle rotor moves at step ${t.step + 1}.` : 'Assuming only the right rotor moves during the guess.');
      empty.hidden = run.lines.length > 0; log.hidden = !run.lines.length;
      const last = run.lines.at(-1);
      if (last !== shown) {
        shown = last;
        log.replaceChildren(...run.lines.slice(-100).reverse().map(({ stop, solution }) => {
          const hit = isCertain(solution);
          return el('li', { class: hit ? 'hit' : '' }, el('span', {}, stop.rotors.join(' ')), el('span', {}, text(stop.drums)), el('span', {}, hit ? text(solution.plain.slice(0, 26)) + '…' : s.noGuess ? 'no words' : 'false stop, no words'));
        }));
      }
      drawBank();
    }];
  },

  answer() {
    const found = run.best, m = new Enigma(found.machine), two = v => v.map(n => String(n + 1).padStart(2, '0')).join(' '), out = el('div');
    const note = el('p', { class: 'dim' });
    const show = () => {
      if (s.asWords) {
        // Each reading gets a box of its own, so that a slow one cannot land on top of the letters.
        const box = el('div');
        out.replaceChildren(box); showReading(box, found.plain);
      } else {
        const all = text(found.plain), a = s.noGuess ? 0 : run.place, b = s.noGuess ? 0 : run.place + s.word.length;
        out.replaceChildren(el('p', { class: 'letters' }, all.slice(0, a), el('mark', {}, all.slice(a, b)), all.slice(b)));
      }
      note.textContent = (s.asWords ? "The words are the page's best reading, with X taken as a space and Q as CH. " : s.noGuess ? '' : 'Your guess is in green. ') + 'One or two wrong letters can remain where a letter is too rare to pin down its cable.';
    };
    show();
    const settings = [['Rotors', m.rotors.join(' ')], ['Rings', two(m.rings)], ['Start', two(m.positions)], ['Reflector', m.reflector], ['Cables', m.pairs.map(text).join(' ') || 'None']];
    const sheet = () => writeSheet(m, s.cipher);
    return [el('div', { class: 'two' },
      paper(isCertain(found) ? 'Decrypted message' : 'Best guess so far, may be wrong', out, segments('Show', ['Words', 'Letters as typed'], () => s.asWords ? 'Words' : 'Letters as typed', v => { s.asWords = v === 'Words'; show(); }), note),
      el('div', { class: 'side' }, paper('Enigma settings', el('dl', { class: 'settings' }, settings.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)]))),
        el('p', {}, 'Check it yourself: open the Enigma page with these settings, and it decodes the message.'),
        el('div', { class: 'row' }, button('Open in Enigma', () => {
          try { localStorage.setItem('enigma.sheet', JSON.stringify(sheet())); } catch { copy(sheet(), 'Settings copied. Paste them on the Enigma page.'); return; }
          location.href = '../enigma/';
        }, { class: 'main' }), button('Copy for Enigma', () => copy(sheet(), 'Copied. Now paste it on the Enigma page or in the Mac app.')), button('Copy message', () => copy(text(found.plain)))),
        el('p', { class: 'dim' }, el('small', {}, "The left ring always reads 01, and other rings may differ from the sender's. Several ring and start settings encrypt a message in the same way.")))),
    () => {}];
  },
};

// MARK: The front of the machine

// Each column of three drums stands for one step of the guess: left rotor on top, right rotor at
// the bottom. Measured in drum widths, the picture is 15.6 wide. A phone shows the first six
// columns and the panel on the right.
const pictures = {};
function picture(name) {
  if (!pictures[name]) { const i = pictures[name] = new Image(); i.onload = () => { if (s.step === 'bombe') drawBank(); }; i.src = `art/${name}.webp`; }
  return pictures[name].complete && pictures[name].naturalWidth ? pictures[name] : null;
}
const narrow = () => innerWidth < 700, columns = () => narrow() ? 6 : 12;
const still = matchMedia('(prefers-reduced-motion: reduce)');
let frame = 0;
/** Letters each row has turned. The top row turns fastest, as on the real machine, but slower
 *  than it did, since the true speed would only be a blur. */
function angles(now) {
  if (run.phase !== 'running') return run.bestStop && run.phase === 'solved' ? run.bestStop.drums : [0, 0, 0];
  if (still.matches) return [0, 0, 0];
  const t = now / 1000, done = run.pace ? Math.min(1, (now - run.began) / 1000 / run.pace) : t % .4 / .4;
  return [t % 1000 * 26 * 1.7, t % 1000 * 26 * .45, done * 26];
}
function drawBank() {
  cancelAnimationFrame(frame);
  const bank = $('bank');
  if (!bank) return;
  const wide = narrow() ? 9.36 : 15.6, cut = narrow() ? 6.45 : 12.69, width = bank.clientWidth, u = width / wide, ratio = Math.min(devicePixelRatio || 1, 2.5);
  const w = Math.round(width * ratio), h = Math.round(4.4 * u * ratio);
  if (bank.width !== w || bank.height !== h) { bank.width = w; bank.height = h; }
  const c = bank.getContext('2d'), k = u * ratio, back = picture('bank'), ring = picture('letters'), turn = angles(performance.now());
  c.setTransform(k, 0, 0, k, 0, 0);
  if (back) {
    const px = back.naturalWidth / 15.6;
    c.drawImage(back, 0, 0, cut * px, back.naturalHeight, 0, 0, cut, 4.4);
    c.drawImage(back, 12.69 * px, 0, 2.91 * px, back.naturalHeight, cut, 0, 2.91, 4.4);
  }
  // Without a guess there is no menu: one copy of Enigma is enough.
  const steps = s.noGuess ? [0] : guessIsReady() ? crib().menus.flat().map(l => l.step).sort((a, b) => a - b).slice(0, columns()) : [];
  for (let row = 0; row < 3; row++) {
    const drum = picture('drum_' + run.rotors[row]), y = 1.08 + 1.12 * row;
    const draw = (x, letters) => {
      if (!drum || !ring) return;
      c.save(); c.translate(x, y);
      const g = c.createRadialGradient(.05, .07, .38, .05, .07, .54);
      g.addColorStop(0, 'rgba(0,0,0,.8)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g; c.fillRect(-.6, -.6, 1.3, 1.3);
      c.drawImage(drum, -.5, -.5, 1, 1);
      c.rotate(-letters * 2 * Math.PI / 26); c.drawImage(ring, -.5, -.5, 1, 1);
      c.restore();
    };
    steps.forEach((step, i) => draw(.95 + i, turn[row] + [...offsets(run.turnover, step), step][row]));
    const panel = cut - 12.69;
    draw(13.72 + panel, turn[row]);
    if (run.phase !== 'running') {
      c.save(); c.translate(14.6 + panel, y); c.scale(.01, .01);      // tiny font sizes are unreliable
      c.font = '700 34px "Courier Prime", "Courier New", monospace'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#211c17';
      c.fillText(letter(turn[row]), 0, 2); c.restore();
    }
  }
  bank.setAttribute('aria-label', `The front of the Bombe with rotors ${run.rotors.join(', ')}`);
  if (run.phase === 'running' && !still.matches) frame = requestAnimationFrame(drawBank);
}

// MARK: Page

let update = () => {};
function render() {
  const [content, refreshView] = views[s.step]();
  $('view').replaceChildren(...[content].flat());
  update = refreshView;
  refresh();
}
const numbers = STEPS.map((step, i) => button([el('i', {}, String(i + 1)), el('span', {}, NAMES[step])], () => open(step)));
$('steps').append(...numbers);
function refresh() {
  $('heading').textContent = heading(); $('story').textContent = story();
  numbers.forEach((b, i) => {
    b.disabled = !canOpen(STEPS[i]);
    if (STEPS[i] === s.step) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
  });
  const i = STEPS.indexOf(s.step);
  let next = STEPS[i + 1];
  if (next === 'menu' && s.noGuess) next = 'bombe';   // without a guess there is no menu
  $('back').hidden = !i; $('next').hidden = !next;
  if (next) { $('next').textContent = 'Next: ' + NAMES[next]; $('next').disabled = !canOpen(next); $('next').dataset.step = next; }
  $('blocked').textContent = blocked();
  update();
}
function open(step) {
  if (!canOpen(step) || step === s.step) return;
  s.step = step;
  save();
  render();
  scrollTo(0, 0);
  $('heading').focus({ preventScroll: true });
}
$('back').onclick = () => { const i = STEPS.indexOf(s.step); open(STEPS[i - 1] === 'menu' && s.noGuess ? 'guess' : STEPS[i - 1]); };
$('next').onclick = e => open(e.currentTarget.dataset.step);

let sized = innerWidth;
addEventListener('resize', () => { if (innerWidth !== sized) { sized = innerWidth; refresh(); } });
document.fonts?.ready.then(() => refresh());
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});

const old = store.get();
if (typeof old.text === 'string' && old.text) {
  Object.assign(s, { text: old.text, guess: String(old.guess || ''), reflector: ['A', 'B', 'C'].includes(old.reflector) ? old.reflector : 'B', noGuess: !!old.noGuess });
  edited();
  if (Number.isInteger(old.place)) s.place = run.place = Math.min(Math.max(old.place, 0), lastPlace());
  s.isExample = !!old.isExample;
  const a = old.answer, three = v => Array.isArray(v) && v.length === 3;
  if (a && ['solved', 'failed'].includes(a.phase) && Enigma.valid(a.best?.machine) && Array.isArray(a.best.plain) && a.best.plain.length === s.cipher.length && three(a.rotors) && three(a.bestStop?.drums) && three(a.bestStop.rotors) && a.turnover) {
    Object.assign(run, a, { lines: [{ stop: a.bestStop, solution: a.best }] });
    if (old.step === 'answer') s.step = 'answer';
  }
  save();
} else loadExample(examples[0]);
render();
