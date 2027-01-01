// Checks the page, keys, timer, motion and sounds without a browser: node engine.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url), TW = require('../engine.js');
const { Page, Passage, TypingTest, Motion } = TW;
let checks = 0, failures = 0;
const check = (name, ok) => { checks++; if (!ok) { failures++; console.log('FAILED: ' + name); } };
const type = (page, text) => [...text].map((c) => page.type(c));

// Typing
let page = new Page();
type(page, 'Hello Kurt');
check('text', page.text === 'Hello Kurt' && page.column === 10 && page.lines[0].length === 9);
page.back(); page.type('X', true);
check('strikes land on top of each other', page.lines[0].filter((s) => s.column === 9).length === 2 && page.text === 'Hello KurX');
const copy = Page.from(JSON.parse(JSON.stringify(page)));
check('overstrikes and red survive saving', copy.text === page.text && copy.lines[0].length === 10 && copy.lines[0].filter((s) => s.red).map((s) => s.letter).join('') === 'X' && copy.id === page.id && copy.column === 10);
check('the last letter is still on top after saving', copy.lines[0].filter((s) => s.column === 9).map((s) => s.letter).join('') === 'tX');
page.back();
check('lift takes everything off the spot', page.lift() && page.text === 'Hello Kur' && !page.lift());
check('return', page.newLine() === 'moved' && page.row === 1 && page.column === 0 && page.back() === 'blocked');

// Bell, line end and tabs
page = new Page();
const moves = type(page, 'x'.repeat(60));
check('one bell a line', moves.filter((v) => v === 'bell').length === 1 && moves[52] === 'bell');
check('line end blocks', page.isAtLineEnd && page.type('x') === 'blocked' && page.lines[0].length === 60);
page = new Page(); page.type('a'); page.tab();
check('tab', page.column === 5);
for (let i = 0; i < 20; i++) page.tab();
check('tab stops on the paper', page.column === 59 && page.tab() === 'blocked');
for (let i = 0; i < 80; i++) page.newLine();
check('last line', page.row === 49 && page.newLine() === 'blocked');

// Margins and spacing
page = new Page(); page.setMargins(10, 40);
check('a clean line moves to the new margin', page.column === 10 && page.back() === 'blocked');
check('bell moves with the margin', type(page, 'x'.repeat(30)).indexOf('bell') === 22 && page.isAtLineEnd);
page.setSpacing(2); page.newLine();
check('double spacing', page.row === 2 && page.column === 10);
page.type('a'); page.setMargins(5, 60);
check('typing stays put when margins move', page.column === 11 && page.cells(2).length === 11);
const next = page.freshSheet();
check('a new sheet keeps the settings', next.isBlank && next.left === 5 && next.right === 60 && next.spacing === 2 && next.column === 5 && next.id !== page.id);
page.setMargins(90, 0); page.setSpacing(9);
check('silly settings are limited', page.left === 40 && page.right === 60 && page.spacing === 2);

// Damaged saves
const mended = Page.from({ lines: [[['  b\u0000é', [2]], 'junk', [7]], 5], row: -4, column: 999, spacing: 'x' });
check('mends a bad save', mended.row === 0 && mended.column === 60 && mended.text === '  b' && mended.lines[0][0].red && mended.lines.length === 50 && mended.spacing === 1);
check('not a page', [null, 5, {}, { lines: 'a' }].every((v) => Page.from(v) === null));
const full = new Page(); for (let r = 0; r < 50; r++) { type(full, 'x'.repeat(60)); full.newLine(); }
check('a full page saves small', JSON.stringify(full).length < 4000);

// Keys
check('bars', TW.BARS.length === 43 && new Set(TW.BARS).size === 43);
for (const k of TW.ROWS.join('')) {
  const p = TW.ballPosition(k);
  check('key ' + k, TW.keyFor(k) === k && TW.keyFor(TW.upper(k)) === k && TW.BALL[p.row][p.column] === k);
}
check('caret types a cent sign', TW.letterFor('^') === '¢');
check('missing letters', ['[', 'é', '~', '\n', 'ß', '😀'].every((c) => TW.letterFor(c) === null));

// Motion
const mo = new Motion(0); mo.go(10, 0, 1, { after: 1 });
check('motion', mo.at(0.5) === 0 && mo.at(1.5) === 5 && mo.at(3) === 10);
mo.go(0, 1.5, 1);
check('motion turns around without a jump', mo.at(1.5) === 5 && mo.at(2) === 2.5);
mo.go(7, 2, 0);
check('instant motion', mo.at(2) === 7);
check('swing', TW.reach({ start: 0 }, 0.03) === 1 && TW.reach({ start: 0 }, 0.2) === 0 && TW.reach({ start: 0 }, -1) === 0);

// Typing speed
const run = new TypingTest(1);
run.takeBack(99);
check('clock waits for the first key', run.clock(500) === '1:00' && run.started === null && run.strokes === 0);
for (let i = 0; i < 300; i++) run.press(100 + i * 0.2);
check('60 words a minute', run.strokes === 300 && run.wordsPerMinute(160) === 60 && run.end === 160);
run.press(160); run.takeBack(161);
check('nothing counts after time is up', run.strokes === 300 && run.clock(900) === '0:00');
check('clock', run.clock(100.5) === '1:00' && run.clock(118) === '0:42' && run.clock(151.2) === '0:09');
const passage = new Passage(2), wanted = passage.lines.join('\n'), start = wanted.slice(0, 200);
const same = (r, typed, mistakes) => r.typed === typed && r.mistakes === mistakes;
check('passages fit the line', TW.PARAGRAPHS.every((_, i) => new Passage(i).lines.every((l) => l.length <= TW.LINE_LENGTH)));
check('passages use letters the machines have', [...TW.PARAGRAPHS.join('')].every((c) => TW.letterFor(c) === c));
check('perfect copy', same(passage.compare(start), 200, 0) && same(passage.compare(''), 0, 0));
check('line breaks may differ', passage.compare(start.replaceAll('\n', ' ')).mistakes === 0);
check('one missed letter is one mistake', passage.compare(start.slice(0, 20) + start.slice(21)).mistakes === 1);
check('extra spaces cost and earn nothing', same(passage.compare(start.replaceAll('. ', '.   ')), 200, 0));
check('one extra letter is one mistake', passage.compare('M' + start).mistakes === 1);
const copying = new TypingTest(1, passage), sheet = new Page(), second = new Page();
copying.press(0); type(sheet, passage.lines[0]); type(second, passage.lines[1]);
const good = copying.result(sheet, 60, null);
check('a clean run', good.accuracy === 100 && good.mistakes === 0 && !good.stoppedEarly && good.isNewBest && good.wordsPerMinute === Math.round(passage.lines[0].length / 5));
check('not a best', !copying.result(sheet, 60, 99).isNewBest && !copying.result(sheet, 30, null).isNewBest);
copying.fillSheet(sheet);
check('a second sheet carries on', copying.linesBefore === 50 && copying.result(second, 60, null).mistakes === 0);

// Sounds
for (const kind of Object.keys(TW.KINDS)) for (const noise of TW.NOISES) {
  const s = TW.samples(noise, kind), peak = s.reduce((a, b) => Math.max(a, Math.abs(b)), 0);
  check(`sound ${kind} ${noise}`, peak > 0.04 && peak < 0.9 && s.every(Number.isFinite));
}

// One version everywhere, so a browser never mixes old and new files
const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8'), version = read('app.js').match(/VERSION = '([\d.]+)'/)[1];
check('index.html asks for this version', [...read('index.html').matchAll(/\?v=([\d.]+)/g)].map((x) => x[1]).join() === Array(4).fill(version).join());
check('sw.js keeps this version', read('sw.js').includes(`'typewriter-${version}'`) && read('sw.js').includes(`'?v=${version}'`));
check('the homepage names this version', read('../index.html').includes(`data-id="typewriter" data-version="${version}"`));

console.log(`${checks - failures} of ${checks} checks passed`);
process.exit(failures ? 1 : 0);
