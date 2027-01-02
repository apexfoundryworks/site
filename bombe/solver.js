// Breaks Enigma messages: the work behind the Bombe page, with no user interface. It is the same
// method as the Bombe Mac app, so the two find the same settings.

import { ARMY, BACKWARD, Enigma, FORWARD, NOTCHES, REFLECTORS } from '../enigma/engine.js';
import * as data from './language-data.js';

const unpack = s => Float64Array.from(atob(s), c => (c.charCodeAt(0) - 128) / 16);
const TABLES = [unpack(data.english), unpack(data.german)];

/** How much more likely the text is as language than as random letters, in bits, for the likelier
 *  of English and German. Letters from `from` up to `to` are read but earn nothing: a guessed word
 *  always looks like language, so it proves nothing. */
function bits(t, n, from, to) {
  if (n < 3) return 0;
  const [english, german] = TABLES;
  let e = 0, g = 0, key = t[0] * 26 + t[1];
  for (let i = 2; i < n; i++) {
    key = key * 26 + t[i];
    if (i < from || i >= to) { e += english[key]; g += german[key]; }
    key %= 676;
  }
  return Math.max(e, g);
}

// MARK: The guess

export const SHORTEST_GUESS = 8, LONGEST_GUESS = 26;

/** Enigma never turns a letter into itself, so any match rules a place out. */
export const clashes = (cipher, plain, place) => [...plain.keys()].filter(i => cipher[place + i] === plain[i]);
export function places(cipher, plain) {
  const out = [];
  if (plain.length) for (let p = 0; p <= cipher.length - plain.length; p++) if (!plain.some((c, i) => cipher[p + i] === c)) out.push(p);
  return out;
}

/** A guessed piece of plain text (a "crib") lined up under the intercepted message. */
export class Crib {
  constructor(cipher, plain, place) {
    this.cipher = cipher; this.plain = plain; this.place = place;
    this.end = place + plain.length;
    /** One link of the menu: at this step, the rotors join these two letters. */
    this.links = plain.map((a, step) => ({ step, a, b: cipher[place + step] }));
  }
  /** The connected parts of the menu that are worth wiring up, largest first. A letter pair or
   *  two on its own rules out nothing, so those are left for later. */
  get menus() {
    let group = [...Array(26).keys()];
    for (const l of this.links) { const g = group[l.a], h = group[l.b]; group = group.map(x => x === h ? g : x); }
    const parts = new Map();
    for (const l of this.links) { const g = group[l.a]; parts.set(g, [...(parts.get(g) || []), l]); }
    return [...parts.values()].sort((p, q) => q.length - p.length || p[0].step - q[0].step).filter((p, i) => i === 0 || p.length > 2);
  }
  /** Independent closed loops. Each one makes wrong settings about 26 times rarer. */
  get loops() { return this.menus.reduce((n, m) => n + m.length - new Set(m.flatMap(l => [l.a, l.b])).size + 1, 0); }
}
/** The letter with the most links, where the Bombe's test current goes in. */
function busiest(links) {
  const n = Array(26).fill(0);
  for (const l of links) { n[l.a]++; n[l.b]++; }
  return n.indexOf(Math.max(...n));
}

// When the rotors to the left of the fast one move during the guess. The Bombe has to assume
// something here, because its drums all turn together. `step`: the middle rotor has moved from
// this step on (0 = it does not move). `double`: the middle and left rotors both move one step
// later, Enigma's double step.
export function turnovers(length) {
  const out = [{ step: 0, double: false }];
  for (let s = 1; s < length; s++) out.push({ step: s, double: false });
  for (let s = 0; s < length - 1; s++) out.push({ step: s, double: true });
  return out;
}
/** How far the left and middle rotors have moved at step i. */
export function offsets(t, i) {
  const d = t.double && i > t.step ? 1 : 0;
  return [d, (t.step > 0 && i >= t.step ? 1 : 0) + d];
}
/** The order to try places and turnovers in, likeliest first. A turnover of the middle rotor
 *  during a guess of n letters happens about n times in 26, and a double step far more rarely, so
 *  all places are tried without a turnover before any other place is tried with one. */
export function plan(all, chosen, length) {
  const t = turnovers(length), none = t[0], single = t.filter(x => !x.double && x.step), double = t.filter(x => x.double);
  const others = all.filter(p => p !== chosen).sort((a, b) => Math.abs(a - chosen) - Math.abs(b - chosen) || a - b);
  const job = (place, turnover) => ({ place, turnover });
  return [job(chosen, none), ...single.map(x => job(chosen, x)), ...others.map(p => job(p, none)),
    ...others.flatMap(p => single.map(x => job(p, x))), ...[chosen, ...others].flatMap(p => double.map(x => job(p, x)))];
}

// MARK: The machine

/** The 60 ways to pick and order three of the five rotors. */
export const ORDERS = ARMY.flatMap(a => ARMY.flatMap(b => ARMY.filter(c => a !== b && b !== c && a !== c).map(c => [a, b, c])));

/** Three rotors and a reflector, worked out in advance for all 17,576 positions, with no
 *  plugboard. This is the part of Enigma that a column of Bombe drums stands in for. */
export class Scrambler {
  constructor(rotors, reflector) {
    this.rotors = rotors; this.reflector = reflector;
    const f = rotors.map(r => FORWARD[r]), b = rotors.map(r => BACKWARD[r]), u = REFLECTORS[reflector];
    const via = (w, c, p) => (w[(c + p) % 26] - p + 26) % 26;
    const t = this.table = new Uint8Array(17576 * 26), core = new Uint8Array(26);
    for (let l = 0, k = 0; l < 26; l++) for (let m = 0; m < 26; m++) {
      for (let c = 0; c < 26; c++) core[c] = via(b[1], via(b[0], u[via(f[0], via(f[1], c, m), l)], l), m);
      for (let r = 0; r < 26; r++) for (let c = 0; c < 26; c++) t[k++] = via(b[2], core[via(f[2], c, r)], r);
    }
  }
}
const index = (l, m, r) => ((l % 26 * 26 + m % 26) * 26 + r % 26) * 26;

/** Enough evidence that chance cannot explain it, after millions of wrong tries. */
export const isCertain = s => !!s && s.bits > 32 && s.bits > 0.45 * s.tested;

/** Runs the message through a finished machine: what it says, and the evidence, in bits, that the
 *  text outside the guess is real language. */
function solution(machine, crib, tested) {
  const plain = machine.copy().encipher(crib.cipher);
  return { machine, plain, bits: bits(plain, plain.length, crib.place, crib.end), tested };
}
const keepsGuess = (plain, crib) => crib.plain.every((c, i) => plain[crib.place + i] === c);

/** Tries every drum position of one rotor order, the way the Bombe did: guess the plugboard
 *  partner of one letter, follow what that forces around the menu, and stop only where no letter
 *  ends up with two partners. Each stop has the drum positions for the first letter of the guess,
 *  and the plugboard partners the menu forces, or -1 where it says nothing. */
export function run(s, crib, turnover, limit = 50000) {
  const menus = crib.menus, links = menus.flat(), stops = [];
  if (!links.length) return stops;
  // One letter of each separate menu to guess at, the best connected first.
  const tests = menus.map(busiest), t = s.table;
  // For each letter, its links as (other letter, link number).
  const start = new Int32Array(27), other = [], via = [];
  for (let a = 0; a < 26; a++) {
    links.forEach((l, n) => {
      if (l.a === a) { other.push(l.b); via.push(n); }
      if (l.b === a) { other.push(l.a); via.push(n); }
    });
    start[a + 1] = other.length;
  }
  const to = Int32Array.from(other), by = Int32Array.from(via), base = new Int32Array(links.length);
  const shift = links.map(l => [...offsets(turnover, l.step), l.step]);
  // `queue` holds the letters given a partner so far, so a wrong guess is easy to take back.
  const plug = new Int8Array(26).fill(-1), queue = new Int32Array(28);
  let drums;
  /** Follows everything the letters from `head` on force. Returns the new end of the queue, or
   *  its negative (less one) on a contradiction. */
  function follow(head, tail) {
    while (head < tail) {
      const a = queue[head++], p = plug[a];
      for (let k = start[a], end = start[a + 1]; k < end; k++) {
        const b = to[k], x = t[base[by[k]] + p];
        if (plug[b] === x) continue;
        if (plug[b] >= 0 || plug[x] >= 0) return -tail - 1;
        plug[b] = x; queue[tail++] = b;
        if (b !== x) { plug[x] = b; queue[tail++] = x; }
      }
    }
    return tail;
  }
  function search(menu, end) {
    if (menu === tests.length) { stops.push({ rotors: s.rotors, drums, plugs: Array.from(plug) }); return; }
    const a = tests[menu];
    if (plug[a] >= 0) { search(menu + 1, end); return; }   // an earlier menu settled it
    for (let x = 0; x < 26; x++) {
      if (plug[x] >= 0) continue;
      plug[a] = x; queue[end] = a;
      let tail = end + 1;
      if (x !== a) { plug[x] = a; queue[tail++] = x; }
      tail = follow(end, tail);
      if (tail >= 0) search(menu + 1, tail); else tail = -tail - 1;
      for (let i = end; i < tail; i++) plug[queue[i]] = -1;
    }
  }
  for (let p = 0; p < 17576 && stops.length < limit; p++) {
    const l = p / 676 | 0, m = (p / 26 | 0) % 26, r = p % 26;
    for (let n = 0; n < base.length; n++) base[n] = index(l + shift[n][0], m + shift[n][1], r + shift[n][2]);
    drums = [l, m, r];
    search(0, 0);
  }
  return stops;
}

/** Where each letter's scrambler sits in the table for one choice of ring settings, or null if
 *  the rotors would not turn over where this run of the Bombe assumed. */
function walk(stop, s, ringM, ringR, crib, turnover, from, to) {
  const nM = NOTCHES[s.rotors[1]][0], nR = NOTCHES[s.rotors[2]][0];
  const l0 = stop.drums[0], m0 = (stop.drums[1] + ringM) % 26, r0 = (stop.drums[2] + ringR) % 26, steps = crib.end - crib.place;
  // Most ring settings fail in the guess itself, so that comes first, before any other work.
  for (let k = 1, m = m0, r = r0, dl = 0, dm = 0; k < steps; k++) {
    if (m === nM) { dl++; dm++; m = m === 25 ? 0 : m + 1; } else if (r === nR) { dm++; m = m === 25 ? 0 : m + 1; }
    r = r === 25 ? 0 : r + 1;
    const d = turnover.double && k > turnover.step ? 1 : 0;      // the same sums as offsets()
    if (dl !== d || dm !== (turnover.step > 0 && k >= turnover.step ? 1 : 0) + d) return null;
  }
  const bases = new Int32Array(to - from), dm = 26 - ringM, dr = 26 - ringR;
  let mark = 0;   // tells two different walks apart
  const put = (i, l, m, r) => {
    const b = bases[i - from] = ((l * 26 + (m + dm) % 26) * 26 + (r + dr) % 26) * 26;
    mark = Math.imul(mark, 1000003) + b | 0;
  };
  // Forward from the first letter of the guess.
  let l = l0, m = m0, r = r0;
  for (let i = crib.place; i < to; i++) {
    if (i > crib.place) {
      if (m === nM) { l = (l + 1) % 26; m = (m + 1) % 26; } else if (r === nR) m = (m + 1) % 26;
      r = (r + 1) % 26;
    }
    put(i, l, m, r);
  }
  // Back to the start of the message, one press at a time.
  l = l0; m = m0; r = r0;
  for (let i = crib.place; i >= 0; i--) {
    if (i >= from) put(i, l, m, r);
    const m1 = (m + 25) % 26, r1 = (r + 25) % 26;
    if (r1 === nR) {
      if (m1 === nM) l = (l + 25) % 26;
      m = m1; r = r1;
    } else if (m1 === nM && (r + 24) % 26 === nR) {
      l = (l + 25) % 26; m = m1; r = r1;
    } else if (m !== nM) r = r1;
    else return null;   // the middle rotor cannot be resting on its notch here
  }
  return { bases, start: [l, m, r], ringM, ringR, mark };
}

const scratch = new Uint8Array(4096);
function score(s, bases, cipher, plugs, from, to) {
  const t = s.table, n = cipher.length;
  for (let i = 0; i < n; i++) scratch[i] = plugs[t[bases[i] + plugs[cipher[i]]]];
  return bits(scratch, n, from, to);
}
/** The score, less a fine for every letter of the guess that does not come out. */
function strict(s, bases, cipher, plugs, from, crib) {
  const g = crib.plain, v = score(s, bases, cipher, plugs, from, from + g.length);
  let wrong = 0;
  for (let i = 0; i < g.length; i++) if (scratch[from + i] !== g[i]) wrong++;
  return v - 12 * wrong;
}
/** Joins a and b in p, freeing their old partners. If they are joined already, parts them. */
function swap(p, a, b) {
  const x = p[a], y = p[b];
  p[x] = x; p[y] = y; p[a] = a; p[b] = b;
  if (x !== b) { p[a] = b; p[b] = a; }
}
const same = () => Uint8Array.from({ length: 26 }, (_, i) => i);

/** Adds, swaps or removes one cable at a time for as long as the text reads better. */
function climb(s, bases, cipher, known, free, from, crib) {
  const open = [...Array(26).keys()].filter(a => free[a]), p = Uint8Array.from(known);
  let plugs = Uint8Array.from(known), top = strict(s, bases, cipher, known, from, crib);
  for (;;) {
    let next = null;
    for (let i = 0; i < open.length; i++) for (let j = i + 1; j < open.length; j++) {
      p.set(plugs);
      swap(p, open[i], open[j]);
      const v = strict(s, bases, cipher, p, from, crib);
      if (v > top + 0.01) { top = v; next = p.slice(); }
    }
    if (!next) return [top, plugs];
    plugs = next;
  }
}

/** The best ring settings and cables, judged on `margin` letters either side of the guess. */
function fit(stop, s, crib, turnover, margin, tries) {
  const from = Math.max(0, crib.place - margin), to = Math.min(crib.cipher.length, crib.end + margin);
  const free = stop.plugs.map(p => p < 0), known = Uint8Array.from(stop.plugs, (p, i) => p < 0 ? i : p);
  const a = crib.place - from, b = crib.end - from, cipher = Uint8Array.from(crib.cipher.slice(from, to));
  const seen = new Set(), walks = [];
  // The middle ring only matters if the middle rotor comes to its notch in these letters. It moves
  // at most this many times either way, so all rings that keep it further off give the same walk.
  const reach = Math.ceil((to - from) / 26) + 3, rest = NOTCHES[s.rotors[1]][0] - stop.drums[1] + 52;
  for (let ringR = 0; ringR < 26; ringR++) for (let ringM = 0, far = false; ringM < 26; ringM++) {
    const gap = (rest - ringM) % 26;
    if (gap > reach && gap < 26 - reach) { if (far) continue; far = true; }
    // Many ring settings move the rotors at the same moments; look at each case once.
    const w = walk(stop, s, ringM, ringR, crib, turnover, from, to);
    if (!w || seen.has(w.mark)) continue;
    seen.add(w.mark);
    walks.push([score(s, w.bases, cipher, known, a, b), w]);
  }
  walks.sort((x, y) => y[0] - x[0]);
  let best = null;
  for (const [, w] of walks.slice(0, tries)) {
    const [v, plugs] = climb(s, w.bases, cipher, known, free, a, crib);
    if (!best || v > best[0]) best = [v, plugs, w];
  }
  return best;
}

function machine(s, rings, positions, plugs) {
  return new Enigma({ rotors: s.rotors, reflector: s.reflector, rings, positions, plugs: Array.from(plugs) });
}

/** Works a stop through to a full message: finds the ring settings that make the rotors turn over
 *  at the right moments, then the cables the menu said nothing about. */
export function check(stop, s, crib, turnover) {
  // Most stops are chance. A quick look at the letters near the guess weeds them out.
  const quick = fit(stop, s, crib, turnover, 45, 4);
  if (!quick || quick[0] <= 6) return null;
  let [, plugs, final] = fit(stop, s, crib, turnover, 200, 3);
  // Settle the ring settings and the last cables in turns, now with all of the text.
  const all = Uint8Array.from(crib.cipher), free = stop.plugs.map(p => p < 0), walks = [];
  for (let ringR = 0; ringR < 26; ringR++) for (let ringM = 0; ringM < 26; ringM++) {
    const w = walk(stop, s, ringM, ringR, crib, turnover, 0, all.length);
    if (w) walks.push(w);
  }
  let top = -Infinity;
  for (let round = 0; round < 5; round++) {
    let better = null;
    for (const w of walks) {
      const v = score(s, w.bases, all, plugs, crib.place, crib.end);
      if (v > top + 0.01) { top = v; better = w; }
    }
    if (!better) break;
    final = better;
    [top, plugs] = climb(s, better.bases, all, plugs, free, crib.place, crib);
  }
  const found = solution(machine(s, [0, final.ringM, final.ringR], final.start, plugs), crib, crib.cipher.length - crib.plain.length);
  return keepsGuess(found.plain, crib) ? found : null;
}

/** The scrambler for every letter of a message, from the machine's state before the first press. */
function basesOf(s, rings, positions, n) {
  const nM = NOTCHES[s.rotors[1]][0], nR = NOTCHES[s.rotors[2]][0], out = new Int32Array(n);
  let [l, m, r] = positions;
  for (let i = 0; i < n; i++) {
    if (m === nM) { l = (l + 1) % 26; m = (m + 1) % 26; } else if (r === nR) m = (m + 1) % 26;
    r = (r + 1) % 26;
    out[i] = index(l + 26 - rings[0], m + 26 - rings[1], r + 26 - rings[2]);
  }
  return out;
}

/** Second look at a broken message, free of what the menu assumed. If a letter of the guess is
 *  ambiguous, the break can come out right but for a turnover one step off or a wrong cable. */
export function polish(found, s, crib) {
  const cipher = Uint8Array.from(crib.cipher), n = cipher.length, all = Array(26).fill(true);
  let { rings, positions } = found.machine, plugs = Uint8Array.from(found.machine.plugs);
  let top = strict(s, basesOf(s, rings, positions, n), cipher, plugs, crib.place, crib);
  for (let round = 0; round < 4; round++) {
    const before = top, old = positions.map((p, i) => p - rings[i] + 52);
    for (let ringR = 0; ringR < 26; ringR++) for (let ringM = 0; ringM < 26; ringM++) for (let near = 0; near < 9; near++) {
      const g = [0, ringM, ringR], p = [(old[0] + (near / 3 | 0) - 1) % 26, (old[1] + ringM + near % 3 - 1) % 26, (old[2] + ringR) % 26];
      const v = strict(s, basesOf(s, g, p, n), cipher, plugs, crib.place, crib);
      if (v > top + 0.01) { top = v; rings = g; positions = p; }
    }
    const c = climb(s, basesOf(s, rings, positions, n), cipher, plugs, all, crib.place, crib);
    if (c[0] > top) [top, plugs] = c;
    if (top <= before + 0.01) break;
  }
  const better = solution(machine(s, rings, positions, plugs), crib, found.tested);
  return keepsGuess(better.plain, crib) && better.bits > found.bits ? better : found;
}

/** One rotor order for one place and turnover: how many stops, and the best three worked out. */
export function runAndCheck(s, crib, turnover) {
  const stops = run(s, crib, turnover), kept = [];
  for (const stop of stops) {
    let found = check(stop, s, crib, turnover);
    if (isCertain(found)) found = polish(found, s, crib);
    if (found || kept.length < 3) kept.push({ stop, solution: found });
  }
  kept.sort((a, b) => (a.solution?.bits || 0) - (b.solution?.bits || 0));
  return { count: stops.length, shown: kept.slice(-3) };
}

// MARK: Without a guess

// Breaks a long message with no guessed words, the way a modern computer can: try every rotor
// order and position without cables, keep those whose letters bunch up the way language does (the
// index of coincidence), then find the cables and ring settings by hill climbing. Bletchley Park
// could not do this. It needs a few hundred letters.

export const SHORTEST_MESSAGE = 400;

/** All positions of one rotor order, without cables. Returns the best `keep`.
 *
 *  The middle ring setting decides when the left rotor moves, once in 676 letters. That matters
 *  in a long message, so every moment for it is tried too. It costs little: up to that moment the
 *  letters come out as from one start, and after it as from the start one further on in the left
 *  and middle rotors, so counts kept along the way can be combined. */
export function scan(s, message, keep = 2000) {
  const n = message.length, t = s.table, nM = NOTCHES[s.rotors[1]][0], nR = NOTCHES[s.rotors[2]][0];
  let best = [], floor = -1;   // [pairs, start, right ring, moment]
  const mid = new Uint8Array(n), low = new Int32Array(n), counts = new Int16Array(26);
  // Room for the counts at every mark. Messages are short enough for 16 bits.
  const prefix = new Int16Array(676 * 26 * (Math.ceil(n / 26) + 3));
  // Only every second right ring setting is tried here. The rest come later.
  for (let ring = 0; ring < 26; ring += 2) for (let r = 0; r < 26; r++) {
    // With the left rotor held still, the middle rotor moves at the same letters for every left
    // and middle start. `marks` are the moments when the left rotor may move: the first letter,
    // and the letter after each move of the middle rotor.
    const marks = [0];
    for (let i = 0, rc = r, moved = 0; i < n; i++) {
      if ((rc + ring) % 26 === nR) { moved++; if (i + 1 < n) marks.push(i + 1); }
      rc = rc === 25 ? 0 : rc + 1;
      mid[i] = moved;
      // Where the letter's wiring sits in the table, apart from the left and middle starts.
      low[i] = (rc - ring + 26) % 26 * 26 + message[i];
    }
    marks.push(n);
    const width = marks.length * 26, end = marks.length - 1;
    for (let lm = 0; lm < 676; lm++) {
      const l = (lm / 26 | 0) * 26, m = lm % 26;
      counts.fill(0);
      for (let j = 0; j < end; j++) {
        for (let c = 0, k = lm * width + j * 26; c < 26; c++) prefix[k + c] = counts[c];
        for (let i = marks[j], stop = marks[j + 1]; i < stop; i++) counts[t[(l + (m + mid[i]) % 26) * 676 + low[i]]]++;
      }
      for (let c = 0, k = lm * width + end * 26; c < 26; c++) prefix[k + c] = counts[c];
    }
    for (let lm = 0; lm < 676; lm++) {
      const l = lm / 26 | 0, m = lm % 26;
      const zero = lm * width, one = ((l + 1) % 26 * 26 + (m + 1) % 26) * width, two = ((l + 2) % 26 * 26 + (m + 2) % 26) * width;
      for (let j = 0; j < 26; j++) {
        // The left rotor moves at mark j, and again when the middle rotor is back at its notch: 25
        // moves of the right rotor's notch later, since the double step itself moved it once.
        const a = Math.min(j, end) * 26, b = Math.min(j + 25, end) * 26, z = end * 26;
        let pairs = 0;
        for (let c = 0; c < 26; c++) {
          const v = prefix[zero + a + c] - prefix[zero + c] + prefix[one + b + c] - prefix[one + a + c] + prefix[two + z + c] - prefix[two + b + c];
          pairs += v * (v - 1);
        }
        if (pairs > floor || best.length < keep) {
          // The middle ring that makes the left rotor move at mark j.
          best.push([pairs, (l * 26 + m) * 26 + r, ring, (nM - m - j + 52) % 26]);
          if (best.length > keep * 2) { best.sort((x, y) => y[0] - x[0]); best.length = keep; floor = best[keep - 1][0]; }
        }
        if (j >= end) break;   // the left rotor does not move in this message
      }
    }
  }
  best.sort((x, y) => y[0] - x[0]);
  const chance = n * (n - 1) / 26;
  return best.slice(0, keep).map(([pairs, p, ring, mring]) => ({
    rotors: s.rotors, rings: [0, mring, ring],
    positions: [p / 676 | 0, ((p / 26 | 0) + mring) % 26, (p + ring) % 26],
    coincidence: pairs / chance,
  }));
}

/** For each message letter and each cable partner it could have, how often each letter comes out
 *  of the rotors. With these counts, trying a cable takes the same time however long the message
 *  is. The cable on the way out only relabels letters, so it cannot change how they bunch up. */
function tally(s, bases, cipher, into) {
  const t = s.table;
  into.fill(0);
  for (let i = 0; i < cipher.length; i++) {
    const at = bases[i], row = cipher[i] * 676;
    for (let x = 0; x < 26; x++) into[row + x * 26 + t[at + x]]++;
  }
}
const tallies = new Int16Array(26 * 676), sums = new Int32Array(26), trial = new Int32Array(26);

/** Adds or changes one cable at a time while the letters bunch up more, taking each improvement
 *  as soon as it turns up. Returns how far they bunch up, and the cables. */
function bunch(s, bases, cipher, passes = 99) {
  tally(s, bases, cipher, tallies);
  const plugs = same(), p = same();
  sums.fill(0);
  for (let c = 0; c < 26; c++) for (let o = 0, k = c * 676 + c * 26; o < 26; o++) sums[o] += tallies[k + o];
  let top = 0;
  for (let o = 0; o < 26; o++) top += sums[o] * (sums[o] - 1);
  for (let pass = 0, better = true; better && pass < passes; pass++) {
    better = false;
    for (let a = 0; a < 26; a++) for (let b = a + 1; b < 26; b++) {
      const x = plugs[a], y = plugs[b];
      swap(p, a, b);
      trial.set(sums);
      // At most four letters have a new partner: a, b and the two they were joined to.
      for (let k = 0; k < 4; k++) {
        const c = k === 0 ? a : k === 1 ? b : k === 2 ? x : y;
        if (p[c] === plugs[c] || k === 2 && (x === a || x === b) || k === 3 && (y === a || y === b)) continue;
        const was = (c * 26 + plugs[c]) * 26, now = (c * 26 + p[c]) * 26;
        for (let o = 0; o < 26; o++) trial[o] += tallies[now + o] - tallies[was + o];
      }
      let v = 0;
      for (let o = 0; o < 26; o++) v += trial[o] * (trial[o] - 1);
      if (v > top) { top = v; plugs.set(p); sums.set(trial); better = true; } else { p[a] = plugs[a]; p[b] = plugs[b]; p[x] = plugs[x]; p[y] = plugs[y]; }
    }
  }
  return [top, plugs];
}
function coincidence(s, bases, cipher, plugs) {
  const t = s.table, k = new Int32Array(26);
  for (let i = 0; i < cipher.length; i++) k[t[bases[i] + plugs[cipher[i]]]]++;
  return k.reduce((sum, v) => sum + v * (v - 1), 0);
}

/** One quick round of cable finding: how far the letters bunch up after it. */
export const quick = (cand, s, message) => bunch(s, basesOf(s, cand.rings, cand.positions, message.length), message, 1)[0];

/** Works one candidate through to a full message: cables by coincidence, then by how much the
 *  text reads like language, then exact ring settings. */
export function solve(cand, s, message) {
  const crib = new Crib(message, [], 0), cipher = Uint8Array.from(message), n = cipher.length;
  let { rings, positions } = cand, bases = basesOf(s, rings, positions, n), [, plugs] = bunch(s, bases, cipher);
  // The scan only tried a few right ring settings. Now try them all, keeping what the rotor shows
  // its wiring at, then look again for cables.
  const core = positions[2] - rings[2] + 26;
  let top = coincidence(s, bases, cipher, plugs);
  for (let ring = 0; ring < 26; ring++) {
    const g = [rings[0], rings[1], ring], p = [positions[0], positions[1], (core + ring) % 26];
    const b = basesOf(s, g, p, n), v = coincidence(s, b, cipher, plugs);
    if (v > top) { top = v; rings = g; positions = p; bases = b; }
  }
  plugs = climb(s, bases, cipher, bunch(s, bases, cipher)[1], Array(26).fill(true), 0, crib)[1];
  const first = solution(machine(s, rings, positions, plugs), crib, n);
  return first.bits > 0.2 * n ? polish(first, s, crib) : first;
}
