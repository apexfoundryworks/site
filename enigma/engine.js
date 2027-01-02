// The Enigma I of the German army (three rotors out of five) and the M4 of the U-boats, which
// has a fourth rotor. Letters are 0 to 25 throughout. The Bombe page uses this file too.

const A = 65;
export const letter = i => String.fromCharCode(A + i);
export const letters = s => { const out = []; for (const c of s) { const i = c.charCodeAt(0) - A; if (c.length === 1 && i >= 0 && i < 26) out.push(i); } return out; };
export const text = a => Array.from(a, letter).join('');
const mod = i => ((i % 26) + 26) % 26;

/** Any text as Enigma letters: capitals, umlauts spelled out, accents dropped, the rest skipped. */
export function typed(s) {
  return letters(s.replace(/ß|ẞ/g, 'SS').toUpperCase().normalize('NFC').replace(/Ä/g, 'AE').replace(/Ö/g, 'OE').replace(/Ü/g, 'UE').normalize('NFD'));
}
/** Letters in groups of five, the way operators wrote them. */
export const groups = a => text(a).match(/.{1,5}/g) || [];

const WIRING = {
  I: 'EKMFLGDQVZNTOWYHXUSPAIBRCJ', II: 'AJDKSIRUXBLHWTMCQGZNPYFVOE', III: 'BDFHJLCPRTXVZNYEIWGAKMUSQO',
  IV: 'ESOVPZJAYQUIRHXLNFTGKDCMWB', V: 'VZBRGITYUPSDNHLXAWMJQOFECK', VI: 'JPGVOUMFYQBENHZRDKASXLICTW',
  VII: 'NZJHGRCXMYSWBOUFAIVLPEKQDT', VIII: 'FKQHTLXOCBJSPDZRAMEWNIUYGV',
  Beta: 'LEYJVCNIXWPBQMDRTAKZGFUHOS', Gamma: 'FSOKANUERHMBTIYCWLQPZXVGJD',
};
export const ROTORS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];
/** The rotors of the Enigma I. The Navy had VI, VII and VIII as well. */
export const ARMY = ROTORS.slice(0, 5);
export const FOURTH = ['Beta', 'Gamma'];
/** The window positions from which the next step also moves the rotor to the left. */
export const NOTCHES = { I: [16], II: [4], III: [21], IV: [9], V: [25], VI: [25, 12], VII: [25, 12], VIII: [25, 12] };
export const FORWARD = {}, BACKWARD = {};
for (const [name, w] of Object.entries(WIRING)) {
  FORWARD[name] = letters(w);
  BACKWARD[name] = FORWARD[name].map((_, i) => FORWARD[name].indexOf(i));
}
export const REFLECTORS = {
  A: letters('EJMZALYXVBWFCRQUONTSPIKHGD'), B: letters('YRUHQSLDPXNGOKMIEBFZCWVJAT'), C: letters('FVPJIAOYEDRZXWGCTKUQSBNMHL'),
};
/** The M4's thin reflectors. There was no thin A. */
const THIN = { B: letters('ENKQAUYWJICOPBLMDXZVFTHRGS'), C: letters('RDOBJNTKVEHMLFCWZAXGYIPSUQ') };

export class Enigma {
  constructor(from = {}) {
    /** Left, middle, right. */
    this.rotors = [...(from.rotors || ['I', 'II', 'III'])];
    /** Ring settings, 0 = 01. */
    this.rings = [...(from.rings || [0, 0, 0])];
    /** What shows in the windows, 0 = 01. */
    this.positions = [...(from.positions || [0, 0, 0])];
    this.reflector = from.reflector || 'B';
    /** The M4's extra rotor, left of the other three. It never moves by itself. */
    this.fourth = from.fourth ? { ...from.fourth } : null;
    /** plugs[i] is the letter that i is swapped with, or i itself when unplugged. */
    this.plugs = [...(from.plugs || Array(26).keys())];
  }
  copy() { return new Enigma(this); }
  /** True for saved settings that make a working machine. */
  static valid(m) {
    const all = (v, n) => Array.isArray(v) && v.length === n && v.every(x => Number.isInteger(x) && x >= 0 && x < 26);
    return !!m && Array.isArray(m.rotors) && m.rotors.length === 3 && new Set(m.rotors).size === 3
      && m.rotors.every(r => (m.fourth ? ROTORS : ARMY).includes(r)) && all(m.rings, 3) && all(m.positions, 3)
      && (m.fourth ? ['B', 'C'] : ['A', 'B', 'C']).includes(m.reflector)
      && (!m.fourth || FOURTH.includes(m.fourth.kind) && all([m.fourth.ring, m.fourth.position], 2))
      && all(m.plugs, 26) && m.plugs.every((p, i) => m.plugs[p] === i);
  }

  get pairs() { return this.plugs.map((b, a) => [a, b]).filter(([a, b]) => a < b); }
  unplug(a) { const b = this.plugs[a]; this.plugs[a] = a; this.plugs[b] = b; }
  plug(a, b) { this.unplug(a); this.unplug(b); if (a !== b) { this.plugs[a] = b; this.plugs[b] = a; } }
  unplugAll() { this.plugs = [...Array(26).keys()]; }

  get isM4() { return !!this.fourth; }
  /** What all the windows show, from the left: three, or four on the M4. */
  get windows() { return [...(this.fourth ? [this.fourth.position] : []), ...this.positions]; }
  set windows(v) { this.positions = v.slice(-3); if (this.fourth && v.length === 4) this.fourth.position = v[0]; }
  /** The ring settings in the same order as `windows`. */
  get allRings() { return [...(this.fourth ? [this.fourth.ring] : []), ...this.rings]; }
  set allRings(v) { this.rings = v.slice(-3); if (this.fourth && v.length === 4) this.fourth.ring = v[0]; }
  /** What a rotor window shows: numbers on the army's rotors, letters on the Navy's. */
  show(position) { return this.fourth ? letter(position) : String(position + 1).padStart(2, '0'); }

  /** Changes between the Enigma I and the M4, keeping every setting that the other one has too. */
  useM4(on) {
    if (on === this.isM4) return;
    if (on) {
      this.fourth = { kind: 'Beta', ring: 0, position: 0 };
      if (this.reflector === 'A') this.reflector = 'B';
    } else {
      this.fourth = null;
      for (let i = 0; i < 3; i++) if (!ARMY.includes(this.rotors[i])) this.rotors[i] = ARMY.find(r => !this.rotors.includes(r));
    }
  }
  /** Puts a rotor in a slot. If it is already in another slot, the two trade places. */
  setRotor(type, slot) {
    const other = this.rotors.indexOf(type);
    if (other >= 0) this.rotors[other] = this.rotors[slot];
    this.rotors[slot] = type;
  }

  /** Moves the rotors as a key goes down, including the middle rotor's double step. */
  step() {
    const p = this.positions, at = i => NOTCHES[this.rotors[i]].includes(p[i]);
    if (at(1)) { p[0] = (p[0] + 1) % 26; p[1] = (p[1] + 1) % 26; } else if (at(2)) p[1] = (p[1] + 1) % 26;
    p[2] = (p[2] + 1) % 26;
  }
  /** The contact the current is on after each stage: key, plugboard, right, middle and left
   *  rotor, reflector, left, middle and right rotor, plugboard (the lamp). On the M4 the fourth
   *  rotor comes just before and just after the reflector. */
  path(input) {
    let c = input;
    const p = [c], f = this.fourth;
    const through = (wires, shift) => { c = mod(wires[mod(c + shift)] - shift); p.push(c); };
    const rotor = (i, set) => through(set[this.rotors[i]], this.positions[i] - this.rings[i]);
    through(this.plugs, 0);
    for (const i of [2, 1, 0]) rotor(i, FORWARD);
    if (f) through(FORWARD[f.kind], f.position - f.ring);
    through((f ? THIN : REFLECTORS)[this.reflector], 0);
    if (f) through(BACKWARD[f.kind], f.position - f.ring);
    for (const i of [0, 1, 2]) rotor(i, BACKWARD);
    through(this.plugs, 0);
    return p;
  }
  /** Presses a key: the rotors step, then the current flows. */
  press(input) { this.step(); return this.path(input); }
  /** Runs a whole message through, from where the rotors stand. */
  encipher(message) { return message.map(k => this.press(k).at(-1)); }
}

// Settings and a message as plain text, so that one copy on the Bombe page and one paste here
// set up the machine and run the message. The Mac apps read and write the same text.

export function writeSheet(m, message) {
  const nums = v => v.map(n => String(n + 1).padStart(2, '0')).join(' ');
  return [
    'Rotors: ' + [...(m.fourth ? [m.fourth.kind] : []), ...m.rotors].join(' '),
    'Rings: ' + nums(m.allRings),
    'Start: ' + nums(m.windows),
    'Reflector: ' + m.reflector,
    'Cables: ' + (m.pairs.map(text).join(' ') || 'None'),
    'Message: ' + groups(message).join(' '),
  ].join('\n');
}
/** The settings as the end of a link: rotors, rings, start, reflector, cables. The part of a link
 *  after # stays in the browser, so the key never reaches the web server. */
export function writeLink(m) {
  const nums = v => v.map(n => n + 1).join('.');
  return '#key=' + [[...(m.fourth ? [m.fourth.kind] : []), ...m.rotors].join('.'), nums(m.allRings), nums(m.windows), m.reflector, m.pairs.map(text).join('.') || 'None'].join(',');
}
/** Turns text that has such a link in it into the settings as plain text. Other text stays as it is. */
export function unlink(s) {
  const found = s.match(/#key=([\w.,%]*)/i);
  if (!found) return s;
  // Some apps write the commas as %2C.
  const [rotors = '', rings = '', start = '', reflector = '', cables = ''] = found[1].replace(/%2C/gi, ',').split(',').map(x => x.replaceAll('.', ' ').trim());
  return `Rotors: ${rotors}\nRings: ${rings}\nStart: ${start}\nReflector: ${reflector}\nCables: ${cables}`;
}
/** Splits "Name: words" lines. A line without a label carries on the one before. */
function fields(s) {
  const names = ['ROTORS', 'RINGS', 'START', 'REFLECTOR', 'CABLES', 'MESSAGE'], out = {};
  let name;
  for (const line of s.toUpperCase().split(/[\r\n]+/)) {
    let rest = line;
    const colon = line.indexOf(':'), label = line.slice(0, Math.max(0, colon)).trim();
    if (names.includes(label)) { name = label; out[name] = []; rest = line.slice(colon + 1); }
    if (name) out[name].push(...rest.split(/\s+/).filter(Boolean));
  }
  return out;
}
/** True for text that is meant as settings, even if they are damaged. */
export function isSheet(s) { const f = fields(s); return !!(f.ROTORS && f.START); }
/** The machine and message, or null if any setting is missing or impossible. */
export function readSheet(s) {
  const f = fields(s), rotors = f.ROTORS || [];
  const fourth = FOURTH.find(k => k.toUpperCase() === rotors[0]);   // four rotors, so an M4
  if (fourth) rotors.shift();
  const nums = name => {
    const v = f[name] || [];
    return v.length === (fourth ? 4 : 3) && v.every(x => /^\d+$/.test(x) && +x >= 1 && +x <= 26) ? v.map(x => x - 1) : null;
  };
  const rings = nums('RINGS'), start = nums('START'), reflector = f.REFLECTOR;
  if (!rings || !start || !reflector || reflector.length !== 1) return null;
  const m = new Enigma({ rotors, reflector: reflector[0], fourth: fourth && { kind: fourth, ring: 0, position: 0 } });
  m.allRings = rings; m.windows = start;
  const cables = f.CABLES || [];
  if (cables.join() !== 'NONE') for (const c of cables) {
    const [a, b] = letters(c);
    if (c.length !== 2 || b === undefined || a === b || m.plugs[a] !== a || m.plugs[b] !== b) return null;
    m.plug(a, b);
  }
  return Enigma.valid(m) ? { machine: m, message: letters((f.MESSAGE || []).join('')) } : null;
}
