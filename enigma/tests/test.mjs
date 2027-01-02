// Checks the Enigma and Bombe pages' engines: published Enigma messages, the Mac apps' results
// (mac-results.json, written by their Swift code), and messages broken from scratch.
//   node enigma/tests/test.mjs
import { readFileSync } from 'node:fs';
import { ARMY, Enigma, isSheet, letters, readSheet, text, typed, unlink, writeLink, writeSheet } from '../engine.js';
import { Lexicon, readWith } from '../words.js';
import * as B from '../../bombe/solver.js';

const file = name => readFileSync(new URL(name, import.meta.url), 'utf8');
let failures = 0, checks = 0;
function check(name, got, want) {
  checks++;
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g !== w) { failures++; console.log(`FAIL ${name}: got ${g?.slice(0, 300)}, expected ${w?.slice(0, 300)}`); }
}
const machine = (from, pairs = '') => { const m = new Enigma(from); if (pairs) pairs.split(' ').forEach(p => m.plug(...letters(p))); return m; };
const run = (m, s) => text(m.encipher(letters(s)));

// Published results.
check('I II III, B, AAA', run(machine(), 'AAAAA'), 'BDZGO');
check('ring settings BBB', run(machine({ rings: [1, 1, 1] }), 'AAAAA'), 'EWTYX');
const d = machine({ positions: [0, 3, 20] });
check('double step', [1, 2, 3, 4].map(() => { d.step(); return text(d.positions); }), ['ADV', 'AEW', 'BFX', 'BFY']);
check('1930 manual message',
  run(machine({ rotors: ['II', 'I', 'III'], reflector: 'A', rings: [23, 12, 21], positions: [0, 1, 11] }, 'AM FI NV PS TU WZ'), 'GCDSEAHUGWTQGRKVLFGXUCALXVYMIGMMNMFDXTGNVHVRMMEVOUYFZSLRHDRRXFJWCFHUHMUNZEFRDISIKBGPMYVXUZ'),
  'FEINDLIQEINFANTERIEKOLONNEBEOBAQTETXANFANGSUEDAUSGANGBAERWALDEXENDEDREIKMOSTWAERTSNEUSTADT');
check('U-264 message, 1942',
  run(machine({ rotors: ['II', 'IV', 'I'], rings: [0, 0, 21], positions: letters('JNA'), fourth: { kind: 'Beta', ring: 0, position: 21 } }, 'AT BL DF GJ HM NW OP QY RZ VX'), 'NCZWVUSXPNYMINHZXMQXSFWXWLKJAHSHNMCOCCAKUQPMKCSMHKSEINJUSBLKIOSXCKUBHMLLXCSJUSRRDVKOHULXWCCBGVLIYXEOAHXRHKKFVDREWEZLXOBAFGYUJQUKGRTVUKAMEURBVEKSUHHVOYHABCJWMAKLFKLMYFVNRIZRVVRTKOFDANJMOLBGFFLEOPRGTFLVRHOWOPBEKVWMUQFMPWPARMFHAGKXIIBG'),
  'VONVONJLOOKSJHFFTTTEINSEINSDREIZWOYYQNNSNEUNINHALTXXBEIANGRIFFUNTERWASSERGEDRUECKTYWABOSXLETZTERGEGNERSTANDNULACHTDREINULUHRMARQUANTONJOTANEUNACHTSEYHSDREIYZWOZWONULGRADYACHTSMYSTOSSENACHXEKNSVIERMBFAELLTYNNNNNNOOOVIERYSICHTEINSNULL');
check('umlauts and accents', text(typed('Größe, ÄÖÜ café 12 straße')), 'GROESSEAEOEUECAFESTRASSE');

// Settings as text: anything damaged is refused.
const sheet = writeSheet(machine({ rotors: ['V', 'I', 'III'], rings: [0, 0, 2], positions: [25, 17, 5] }, 'AZ BN'), letters('HELLOWORLD'));
check('a message is not settings', isSheet('START THE ROTORS: NOW'), false);
for (const [from, to] of [['V I III', 'V V III'], ['V I III', 'VI I III'], ['01 01 03', '01 01 27'], ['AZ BN', 'AZ AN'], ['26 18 06', '26 18'], ['Reflector: B', 'Reflector: D']]) {
  check(`refuses ${to}`, [isSheet(sheet.replace(from, to)), readSheet(sheet.replace(from, to))], [true, null]);
}

// Settings as a link, which both the page and the Mac app read.
for (const m of [machine(), machine({ rotors: ['V', 'I', 'III'], rings: [0, 9, 2], positions: [25, 17, 5] }, 'AZ BN'), machine({ rotors: ['VIII', 'IV', 'I'], rings: [0, 0, 21], reflector: 'C', fourth: { kind: 'Gamma', ring: 3, position: 21 } }, 'AT BL')]) {
  const link = 'Here: https://apexfoundryworks.com/enigma/' + writeLink(m);
  for (const l of [link, link.replaceAll(',', '%2C')]) check('a link keeps the settings', readSheet(unlink(l))?.machine, m);
}
for (const bad of ['#key=', '#key=I.II.II,1.1.1,1.1.1,B,None', '#key=I.II.III,1.1.1,1.1.27,B,None']) check(`refuses ${bad}`, [isSheet(unlink(bad)), readSheet(unlink(bad))], [true, null]);
check('a message is not a link', unlink('HELLO WORLD'), 'HELLO WORLD');

// The Mac apps' results.
const mac = JSON.parse(file('mac-results.json'));
for (const r of mac.engine) {
  const s = readSheet(r.sheet);
  check('settings survive', writeSheet(s.machine, s.message), r.sheet);
  check('path', s.machine.copy().press(3), r.path);
  check('cipher', run(s.machine, r.text), r.cipher);
}
const english = new Lexicon(file('../words-en.txt'), false), german = new Lexicon(file('../words-de.txt'), true);
for (const w of mac.words) check('words', readWith(english, german, letters(w.in)), { text: w.out, language: w.lang });
const brief = s => s && [writeSheet(s.machine, []), text(s.plain), Math.round(s.bits * 10)];
const theirs = s => s && [s.sheet, s.plain, Math.round(s.bits * 10)];
for (const b of mac.bombe) {
  const cipher = letters(b.cipher), word = letters(b.guess), crib = new B.Crib(cipher, word, b.place), s = new B.Scrambler(b.rotors, 'B');
  check('places', B.places(cipher, word), b.places);
  check('menus', [crib.loops, crib.menus.map(m => m.map(l => l.step))], [b.loops, b.menus]);
  check('plan', B.plan(b.places, b.place, word.length).slice(0, 60).map(j => [j.place, j.turnover.step, +j.turnover.double]), b.plan);
  for (const r of b.runs) {
    const stops = B.run(s, crib, r);
    check('stops', [stops.length, stops[0] ? text(stops[0].drums) : ''], [r.stops, r.first]);
    const best = stops.slice(0, 400).map(x => B.check(x, s, crib, r)).filter(Boolean).reduce((a, x) => !a || x.bits > a.bits ? x : a, null);
    check('best stop', brief(best), theirs(r.best));
    check('polished', brief(best && B.isCertain(best) ? B.polish(best, s, crib) : best), theirs(r.polished));
  }
}
const long = letters(mac.noguess.cipher), ls = new B.Scrambler(mac.noguess.rotors, 'B'), cands = B.scan(ls, long);
check('letter counts', cands.slice(0, 40).map(c => Math.round(c.coincidence * 1e6)), mac.noguess.coincidence);
check('cable finding', cands.map(c => B.quick(c, ls, long)).sort((a, b) => b - a).slice(0, 40), mac.noguess.quick);

// Breaks new messages, given the right rotors to keep it short. The settings come from a fixed list of chance numbers,
// the same on every run: even at the right stop, the search for the last cables misses about 1 message in 200.
let seed = 1942;
const chance = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 2 ** 32;
const { default: examples, typedText } = await import('../../bombe/examples.js');
const random = n => Math.floor(chance() * n), three = () => [0, 0, 0].map(() => random(26));
for (const e of examples) for (let round = 0; round < (e.guess ? 3 : 1); round++) {
  const m = machine({ rotors: [...ARMY].sort(() => chance() - .5).slice(0, 3), rings: three(), positions: three() }), l = [...Array(26).keys()].sort(() => chance() - .5);
  for (let i = 0; i < (e.guess ? 10 : 6); i++) m.plug(l[2 * i], l[2 * i + 1]);
  const settings = writeSheet(m, []), plain = letters(typedText(e.text)), cipher = m.encipher(plain), s = new B.Scrambler(m.rotors, 'B');
  let found = null;
  if (e.guess) {
    const place = typedText(e.text).indexOf(e.guess), crib = new B.Crib(cipher, letters(e.guess), place);
    for (const t of B.turnovers(e.guess.length)) { found = B.runAndCheck(s, crib, t).shown.at(-1)?.solution; if (B.isCertain(found)) break; }
  } else {
    const tried = B.scan(s, cipher).map(c => [B.quick(c, s, cipher), c]).sort((a, b) => b[0] - a[0]).slice(0, 30).map(([, c]) => B.solve(c, s, cipher));
    found = tried.sort((a, b) => b.bits - a.bits)[0];
  }
  const right = plain.filter((c, i) => found?.plain[i] === c).length;
  check(`breaks ${e.name} (${settings.replaceAll('\n', ', ')})`, B.isCertain(found) && right > plain.length * .9, true);
}
console.log(`${checks - failures} of ${checks} checks passed`);
process.exit(failures ? 1 : 0);
