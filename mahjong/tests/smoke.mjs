// Smoke tests for Mahjong Hand Finder.
// Runs the real app (mahjong.html) with a made-up practice card and checks
// the main flows: tile entry, ranking, Mahjong, Charleston, dead tiles,
// call helper, joker swap, pinning, big tiles, new game, practice deal,
// the card file on GitHub and offline use.
//
//   cd mahjong/tests && npm install && npx playwright install chromium
//   npm test                      (or: node smoke.mjs)
//
// Screenshots go to mahjong/tests/out/.
import { chromium, webkit } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');           // the mahjong/ folder
const out = path.join(here, 'out');
fs.mkdirSync(out, { recursive: true });
const FIXTURE = fs.readFileSync(path.join(here, 'fixture_card.json'), 'utf8');

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.mp3': 'audio/mpeg' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0].split('#')[0]);
  if (!p.startsWith('/mahjong/')) { res.writeHead(404); return res.end(); }
  p = p.slice('/mahjong/'.length) || 'index.html';
  // the real card is locked, so tests use the practice card instead
  if (p === 'mahjong_hands.json') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(FIXTURE); }
  if (p === 'mahjong_cards.json') { res.writeHead(404); return res.end(); }
  const f = path.join(root, p);
  if (!f.startsWith(root)) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (err, body) => {
    if (err) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
    res.end(body);
  });
});
await new Promise(r => server.listen(0, r));
const BASE = `http://localhost:${server.address().port}/mahjong/`;
const APP = BASE + 'mahjong.html';

let passed = 0, failed = 0;
const results = [];
async function test(name, fn) {
  try { await fn(); passed++; results.push(`  ✓ ${name}`); }
  catch (e) { failed++; results.push(`  ✗ ${name}\n      ${String(e && e.message || e).split('\n')[0]}`); }
}
function ok(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }

const browserName = process.env.BROWSER || 'chromium';
const browser = await (browserName === 'webkit' ? webkit : chromium).launch();

async function fresh(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: opts.sw ? 'allow' : 'block' });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', e => page.errors.push(e.message));
  page.on('dialog', d => d.accept());
  await page.route('**/fonts.g*/**', r => r.abort());
  await page.goto(APP);
  await page.waitForFunction(() => document.querySelector('#cardsrc') && /from|saved/.test(document.querySelector('#cardsrc').textContent));
  return { ctx, page };
}
const add = async (page, tiles) => { for (const t of tiles) await page.click(`#picker .t[data-t="${t}"]`); };
// on a phone, New game and Deal a practice hand are under More
const more = async (page, id) => { if (!(await page.isVisible(id))) await page.click('#barmore'); await page.click(id); };
const topHand = page => page.evaluate(() => { const d = document.querySelector('#results .hand'); return d ? d.querySelector('.nm').textContent + ' | ' + d.querySelector('.away').textContent : ''; });

// 1. Card file in the repo is valid
await test('mahjong_hands.json in the repo is valid JSON (locked or plain)', async () => {
  const j = JSON.parse(fs.readFileSync(path.join(root, 'mahjong_hands.json'), 'utf8'));
  ok(j.encrypted ? (j.encrypted.data && j.encrypted.salt && j.encrypted.iv) : Array.isArray(j.sections), 'unexpected shape');
});
await test('mahjong_cards.json (if any) lists files that exist', async () => {
  const f = path.join(root, 'mahjong_cards.json');
  if (!fs.existsSync(f)) return;
  const j = JSON.parse(fs.readFileSync(f, 'utf8'));
  ok(Array.isArray(j.cards) && j.cards.length, 'no cards');
  for (const c of j.cards) ok(fs.existsSync(path.join(root, c.file)), `${c.file} is missing`);
  ok(j.cards.some(c => c.file === j.default), 'default card is not in the list');
});

const { ctx, page } = await fresh();

await test("What's new: not on a first visit; shown once to returning players; Settings brings it back", async () => {
  ok(await page.isHidden('#news'), 'shown on a first visit');
  await page.evaluate(() => localStorage.setItem('mj.seennews', 'old'));
  await page.reload(); await page.waitForTimeout(800);
  ok(await page.isVisible('#news'), 'not shown after an update');
  ok((await page.locator('#news li').count()) >= 20, 'too few items');
  await page.click('#newsok');
  ok(await page.isHidden('#news'), 'Got it did not close it');
  await page.reload(); await page.waitForTimeout(800);
  ok(await page.isHidden('#news'), 'shown again after Got it');
  await page.click('#setbtn'); await page.waitForSelector('#setdlg:not([hidden])'); await page.click('#setnews');
  ok(await page.isVisible('#news'), 'See what\'s new did not show it');
  await page.click('#newsok');
});

await test('page loads the practice card with no errors', async () => {
  ok((await page.textContent('#cardsrc')).includes('Practice hands'), 'card did not load');
  ok(!(await page.$$eval('#errs li', l => l.length)), 'card has pattern errors');
});

await test('a complete hand shows Mahjong!', async () => {
  await add(page, ['1B', '1B', '3B', '3B', '3B', '5B', '5B', '5B', '5B', '7C', '7C', '7C', '9C', '9C']);
  ok((await topHand(page)).includes('Mahjong!'), await topHand(page));
});

await test('I won saves the hand to the game log', async () => {
  ok(await page.isVisible('.wonbtn'), 'no I won button on a Mahjong hand');
  await page.click('.wonbtn');
  ok((await page.textContent('#logsum')).includes('1 win'), await page.textContent('#logsum'));
  await page.click('#gamelog summary'); await page.click('#logundo');
  ok((await page.textContent('#logsum')).includes('no wins'), 'remove last win failed');
});

await test('VoiceOver labels use tile names', async () => {
  ok((await page.getAttribute('#rack .t', 'aria-label')).startsWith('Remove 1 Bam'), await page.getAttribute('#rack .t', 'aria-label'));
  ok((await page.getAttribute('#count', 'aria-label')) === '14 of 14 tiles', 'count label');
  ok((await page.textContent('#srtop')).startsWith('Best hand:'), 'best hand not announced');
});

await test('ranking: one tile short is 1 away and lists what is still needed', async () => {
  await page.click('#rack .t >> nth=13');
  ok((await topHand(page)).includes('1 away'), await topHand(page));
  ok((await page.textContent('#results .hand .need')).includes('9'), 'still need line missing 9 Crak');
});

await test('View opens the card at the #1 pick, even from another hand', async () => {
  await page.click('#results .view >> nth=2');
  await page.waitForSelector('#modal:not([hidden])');
  const seen = await page.evaluate(() => {
    const row = document.querySelector('#mpages .rk.r1').closest('.srow');
    const r = row.getBoundingClientRect(), p = row.closest('.pg').getBoundingClientRect(), b = document.querySelector('#mpages').getBoundingClientRect();
    return r.top >= p.top - 1 && r.bottom <= p.bottom + 1 && r.left >= b.left - 1 && r.right <= b.right + 1;
  });
  await page.click('#mclose');
  ok(seen, '#1 pick is not in view');
});

await test('Charleston suggests 3 tiles and never a joker', async () => {
  await more(page, '#newgame');
  await add(page, ['F', 'F', '2B', '0', '2B', '6B', '2C', '2C', '2C', 'J', '6D', '6D', '6D', 'N']);
  const t = await page.evaluate(() => [...document.querySelector('.pass .tiles').querySelectorAll('.t')].map(x => x.textContent));
  ok(t.length === 3, 'got ' + t.length);
  ok(!t.some(x => x.includes('Joker')), 'suggested a joker');
});

await test('pass tiles are rack size and they leave the rack only after Confirm', async () => {
  const w = sel => page.evaluate(s => document.querySelector(s).getBoundingClientRect().width, sel);
  ok(Math.abs((await w('#rack .t')) - (await w('.pass .t'))) < 1, 'pass tile is not rack size');
  const n = await page.$$eval('#rack .t', l => l.length);
  const best = () => page.$$eval('.pass .tiles', b => [...b[0].querySelectorAll('.t')].map(x => x.dataset.t).join());
  const before = await best();
  ok(await page.isDisabled('#passgo'), 'Confirm is on with nothing chosen');
  await page.click('.pass .t >> nth=0');
  ok((await page.$$eval('#rack .t', l => l.length)) === n, 'tile left the rack before Confirm');
  ok((await best()) === before, 'suggestions changed before Confirm');
  await page.click('#passno');
  ok((await page.locator('.pass .t.sel').count()) === 0, 'Cancel left a tile chosen');
  for (const i of [0, 1, 2]) await page.click(`.pass .t >> nth=${i}`);
  ok((await page.textContent('#passgo')).includes('3 tiles'), await page.textContent('#passgo'));
  await page.screenshot({ path: path.join(out, `confirm-${browserName}.png`) });
  await page.click('#passgo');
  ok((await page.$$eval('#rack .t', l => l.length)) === n - 3, '3 tiles not removed');
  ok((await page.textContent('.pass .taphint')).includes('Took off'), 'does not say what was taken off');
  await page.click('#undo');
  ok((await page.$$eval('#rack .t', l => l.length)) === n, 'undo did not put it back');
});

await test('hand probability: a percent and dot by each hand at 13 tiles, updated by dead tiles, and off in Settings', async () => {
  const { ctx, page } = await fresh();
  const read = () => page.$$eval('#results .hand', l => l.map(d => { const p = d.querySelector('.prob'); return { away: d.querySelector('.away').textContent, t: p && p.textContent, c: p && p.className, a: p && p.getAttribute('aria-label') }; }));
  const done = () => page.waitForSelector('#results[data-prob="done"]', { timeout: 15000 });
  const val = t => t === '<1%' ? 0 : parseInt(t);
  // 13 tiles, one Flower short of FF 2026 2222 6666
  await add(page, ['2B', '0', '2B', '6B', '2C', '2C', '2C', '2C', '6D', '6D', '6D', '6D']);
  ok(!(await page.locator('.prob').count()), 'shown before 13 tiles');
  await add(page, ['F']); await done();
  const a = await read(), top = a[0];
  ok(top.away === '1 away' && /^\d+%$/.test(top.t), JSON.stringify(top));
  ok(val(top.t) >= 90 && /\bhi\b/.test(top.c), 'one of 7 Flowers left should be very likely: ' + top.t);
  ok(top.a === `Estimated chance of making this hand: ${parseInt(top.t)} percent`, top.a);
  ok(a.every(x => !x.t || x.c.includes(val(x.t) >= 25 ? 'hi' : val(x.t) >= 8 ? 'mid' : 'lo')), 'a dot color does not match its percent');
  ok(a.some(x => x.t && val(x.t) < 8 && /\blo\b/.test(x.c)), 'no long shot is red');
  await page.evaluate(() => scrollTo(0, document.querySelector('#results .hand').getBoundingClientRect().top + scrollY - document.querySelector('.dock').offsetHeight - 30));
  await page.screenshot({ path: path.join(out, `probability-${browserName}.png`) });
  await page.click('#mdead'); await add(page, ['F', 'F', 'F', 'F', 'F', 'F']); await done();
  const b = (await read())[0];
  ok(b.away === '1 away' && val(b.t) < val(top.t) - 15, `one Flower left should be less likely: ${top.t} then ${b.t}`);
  await page.click('#mrack'); await page.click('#rack .t >> nth=0');
  ok(!(await page.locator('.prob').count()), 'still shown at 12 tiles');
  await page.click('#undo'); await done();
  ok((await read())[0].t === b.t, 'the same tiles should give the same percent');
  await page.click('#setbtn'); await page.click('.stab:has-text("During play")'); await page.click('.sw:has(input[data-f="prob"])'); await page.click('#setclose');
  ok(!(await page.locator('.prob').count()), 'off in Settings but still shown');
  ok(!page.errors.length, page.errors.join('; '));
  await ctx.close();
});

await test('dead tiles mark a hand Dead when its pair can no longer be made', async () => {
  await more(page, '#newgame');
  await add(page, ['2B', '2B', '0', '6B', '2C', '2C', '2C', '2C', '6D', '6D', '6D', '6D', 'N', 'J']);
  await page.click('#mdead');
  for (let i = 0; i < 8; i++) await page.click('#picker .t[data-t="F"]');
  const dead = await page.$$eval('#results .hand .away', l => l.filter(x => x.textContent === 'Dead').length);
  ok(dead >= 1, 'no hand marked Dead');
  await page.click('#mrack');
});

await test('call helper says to call a tile that completes an exposed group', async () => {
  await more(page, '#newgame');
  await add(page, ['F', 'F', '2B', '2B', '2B', '4B', '4B', '4B', '4B', '6B', '6B', '6B', 'N']);
  await page.click('#mdead'); await page.click('#picker .t[data-t="6B"]');
  const box = await page.$eval('#results', r => (r.querySelector('.callbox') || {}).textContent || 'no call box: ' + r.textContent.slice(0, 300));
  ok(box.includes('Call it'), box);
  await page.click('#callit');
  ok((await page.$$eval('#rack .t', l => l.length)) === 14, 'called tile not moved to rack');
  // the called group is locked as exposed; unlock it so the tests below see the whole card
  ok((await page.evaluate(() => localStorage.getItem('mj.exp'))) === '[["6B","6B","6B","6B"]]', 'the called group was not locked: ' + await page.evaluate(() => localStorage.getItem('mj.exp')));
  ok((await page.$$eval('#rack .t.xp', l => l.length)) === 4 && (await page.$eval('#results', r => (r.querySelector('.xnote') || {}).textContent || '')).includes('Exposed'), 'the locked group does not show: ' + (await page.textContent('#results')).slice(0, 300));
  await page.click('#xpose'); await page.locator('#rack .t.xp').first().click(); await page.click('#xpose');
  ok((await page.evaluate(() => localStorage.getItem('mj.exp'))) === '[]' && (await page.$$eval('#rack .t', l => l.length)) === 14, 'unlocking lost a tile or kept the group');
  await page.click('#mrack');
});

await test('joker swap alert appears for a tile you hold', async () => {
  await page.click('#mjx'); await page.click('#picker .t[data-t="N"]');
  ok((await page.textContent('.callbox.swap')).includes('Swap your North'), 'no swap alert');
  await page.click('.swapit');
  ok((await page.$$eval('#rack .t', l => l.filter(x => x.textContent.includes('Joker')).length)) === 1, 'joker not added');
  await page.click('#mrack');
});

await test('pin keeps the chosen hand on top', async () => {
  await page.click('#results .pinb >> nth=2');
  ok(await page.isVisible('.hand.pinned .pinlab'), 'pinned label missing');
  ok(await page.evaluate(() => document.querySelector('#results .hand').classList.contains('pinned')), 'pinned hand not first');
  await page.click('#results .pinb >> nth=0');
});

await test('Hide C, Hide pairs and Match #1 are one row of buttons that light up', async () => {
  for (const w of [320, 360, 375, 431, 390]) {
    await page.setViewportSize({ width: w, height: 844 });
    const b = await page.$$eval('.tog', l => l.map(x => { const r = x.getBoundingClientRect(); return [r.top, r.right, r.height]; }));
    ok(b.length === 3 && b.every(x => x[0] === b[0][0]), `not one row at ${w}: ${JSON.stringify(b)}`);
    ok(b.every(x => x[1] <= w && x[2] >= 44), `off screen or too small to tap at ${w}: ${JSON.stringify(b)}`);
  }
  const color = () => page.$eval('#conctog', x => getComputedStyle(x).backgroundColor), off = await color();
  await page.click('#conctog');
  ok(await page.isChecked('#hidec') && (await color()) !== off, 'tapping Hide C did not turn it on');
  await page.locator('.togs').scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(out, `pills-${browserName}.png`) });
  await page.focus('#hidec'); await page.keyboard.press('Space');
  ok(!(await page.isChecked('#hidec')) && (await color()) === off, 'the space key did not turn it off');
});

await test('hide concealed hands', async () => {
  await page.check('#hidec');
  const names = await page.$$eval('#results .hand .cl .cc', l => l.length);
  ok(names === 0, 'a C hand is still shown');
  await page.uncheck('#hidec');
});

await test('hide hands that have pairs', async () => {
  await page.check('#hidep');
  if (await page.isVisible('#more')) await page.click('#more');
  const names = await page.$$eval('#results .hand .cl', l => l.map(x => [...x.querySelectorAll('.pt')].map(p => p.textContent).join(' ')));
  ok(names.length === 3, 'expected the 3 hands with no pair, got ' + names.join(' / '));
  ok(!names.some(n => /\b(FF|11|22|99)\b/.test(n)), 'a hand with a pair is still shown: ' + names.join(' / '));
  await page.uncheck('#hidep');
});

await test('Match my rack to the #1 hand: groups, faded tiles still needed, spare tiles below, kept after a reload', async () => {
  const read = sel => page.$$eval(sel, l => l.map(x => x.querySelector('b').textContent + x.querySelector('i').textContent[0]).join(' '));
  const own = '#rack .t:not(.want)', rackH = () => page.$eval('#rack', r => r.offsetHeight);
  await more(page, '#newgame');
  await add(page, ['F', 'F', '2B', '2B', '2B', '4B', '4B', '4B', '6B', '6B', 'N', 'J']);
  const std = await read(own);
  await page.check('#matchtop');
  // each rack group matches the #1 hand's group: same size, same tiles faded, jokers where that hand puts them
  const groups = sel => page.$$eval(sel, l => l.map(g => [...g.querySelectorAll('.t')].map(x => x.matches('.want,.no') ? '-' : x.matches('.jk,.J') ? 'J' : x.querySelector('b').textContent).join('')).join(' '));
  const rack = await groups('#rack .rg'), hand = (await groups('#results .pat .grp')).split(' ').slice(0, rack.split(' ').length).join(' ');
  ok(rack && rack === hand, `rack ${rack} / hand ${hand}`);
  ok(await page.evaluate(() => new Set([...document.querySelectorAll('#rack .rg .t')].map(t => Math.round(t.offsetHeight))).size === 1), 'rack tiles are not all the same height');
  ok(rack.includes('-'), 'no faded tiles for what is still needed');
  ok((await read(own)).split(' ').sort().join() === std.split(' ').sort().join(), 'tiles lost or added');
  ok((await read('#rack .rx .t')) === 'NN', 'spare tiles: ' + await read('#rack .rx .t'));
  await page.screenshot({ path: path.join(out, `match-${browserName}.png`) });
  const h = await rackH();
  await page.click('#rack .want >> nth=0', { force: true });
  ok((await page.locator(own).count()) === 12, 'tapping a faded tile changed the rack');
  await page.click('#rack .rx .t');
  ok(!(await read(own)).includes('NN'), 'tapping the spare took off a different tile');
  ok((await rackH()) === h, 'rack height jumped when a tile came off');
  await page.click('#undo'); const got = await read('#rack .t');
  await page.reload(); await page.waitForTimeout(800);
  ok((await read('#rack .t')) === got, 'not kept after a reload');
  await page.uncheck('#matchtop');
  ok((await read('#rack .t')) === std, 'unchecking did not bring back the usual rack');
});

await test('practice deal gives 14 tiles and New game clears them (Undo restores)', async () => {
  await more(page, '#deal');
  ok((await page.$$eval('#rack .t', l => l.length)) === 14, 'deal not 14');
  await more(page, '#newgame');
  ok((await page.$$eval('#rack .t', l => l.length)) === 0, 'not cleared');
  await page.click('#undo');
  ok((await page.$$eval('#rack .t', l => l.length)) === 14, 'undo did not restore');
});

await test('bigger tiles setting is remembered', async () => {
  await page.click('#setbtn'); await page.click('.stab:has-text("Display")'); await page.click('.sw:has(input[data-f="big"])'); await page.click('#setclose');
  await page.reload(); await page.waitForTimeout(800);
  ok(await page.evaluate(() => document.body.classList.contains('big')), 'big mode not kept');
  await page.screenshot({ path: path.join(out, `big-${browserName}.png`) });
  await page.click('#setbtn'); await page.click('.stab:has-text("Display")'); await page.click('.sw:has(input[data-f="big"])'); await page.click('#setclose');
});

await test('Settings: Simple hides the helpers and still ranks hands', async () => {
  await more(page, '#newgame');
  await add(page, ['F', 'F', '2B', '2B', '2B', '4B', '4B', '4B', '4B', '6B', '6B', '6B', 'N']);
  await page.click('#setbtn'); await page.click('#psimple'); await page.click('#setclose');
  ok(!(await page.isVisible('.mode')), 'mode switch still shown');
  ok(!(await page.isVisible('#deal')), 'deal still shown');
  ok((await page.locator('.pass').count()) === 0, 'pass box still shown');
  ok((await page.locator('#results .hand').count()) > 0, 'no hands ranked');
  ok((await page.locator('#results .need').count()) > 0, 'still need missing');
  await page.screenshot({ path: path.join(out, `simple-${browserName}.png`) });
});

await test('Settings: Everything brings them back, and the call helper needs Dead tiles', async () => {
  await page.click('#setbtn'); await page.click('#pall');
  await page.click('.stab:has-text("During play")');
  ok((await page.locator('#spanel .sw').count()) === 7, 'During play tab should show 7 switches');
  await page.click('.sw:has(input[data-f="dead"])');
  ok(!(await page.isChecked('input[data-f="call"]')), 'call helper left on without dead tiles');
  await page.click('.sw:has(input[data-f="call"])');
  ok(await page.isChecked('input[data-f="dead"]'), 'dead tiles not turned back on');
  await page.click('#setclose');
  ok(await page.isVisible('.mode'), 'mode switch missing');
  ok((await page.locator('.pass').count()) === 1, 'pass box missing');
});

await test('admin tabs: Admin button, six tabs, one panel at a time', async () => {
  await page.click('#setbtn');
  ok(await page.isHidden('#setlogin'), 'a player can see Ask for the password');
  await page.click('#admsign');
  await page.fill('#lpw', 'admin123'); await page.fill('#lpw2', 'admin123'); await page.press('#lpw2', 'Enter');
  await page.waitForTimeout(600);
  ok(await page.isVisible('#setlogin') && await page.isHidden('#admsign'), 'Settings did not open again with the admin section');
  await page.screenshot({ path: path.join(out, `admin-${browserName}.png`) });
  await page.click('#admtools');
  ok(await page.isVisible('#adminjump'), 'Admin button missing'); await page.waitForTimeout(700);
  ok((await page.locator('.atab').count()) === 6, 'expected 6 tabs');
  for (const t of ['hands', 'publish', 'cards', 'backups', 'help', 'builder']) {
    await page.click('#atab-' + t);
    const shown = await page.$$eval('.apanel', l => l.filter(p => !p.hidden).map(p => p.id));
    ok(shown.length === 1 && shown[0] === 'apanel-' + t, `tab ${t} shows ${shown}`);
  }
  await page.click('#adminout');
  ok(!(await page.isVisible('#adminjump')), 'Admin button still shown after sign out');
});

await test('Admin in Settings asks for the password every time; 5 taps no longer do; a wrong password stays out', async () => {
  for (let i = 0; i < 5; i++) await page.click('#apptitle');
  ok(await page.isHidden('#lock'), 'title taps still open admin sign-in');
  await page.click('#setbtn');
  ok(await page.isVisible('#setdlg'), 'Settings did not open');
  await page.click('#admsign');
  ok(await page.isVisible('#lock') && await page.isHidden('#setdlg'), 'no password box');
  await page.fill('#lpw', 'wrong-one'); await page.press('#lpw', 'Enter');
  await page.waitForFunction(() => document.querySelector('#lerr').textContent);
  ok(!(await page.evaluate(() => document.body.classList.contains('admin'))), 'wrong password signed in');
  await page.keyboard.press('Escape');
  await page.click('#setbtn'); await page.click('#admsign');
  await page.fill('#lpw', 'admin123'); await page.press('#lpw', 'Enter');
  await page.waitForSelector('#setdlg:not([hidden])');
  await page.click('#admout');
  ok(await page.isVisible('#admsign') && await page.isHidden('#setlogin'), 'sign out left the admin section open');
  await page.click('#setclose');
});

await test('pull bar on the rack shows the title after scrolling down', async () => {
  await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(200);
  ok(await page.isHidden('#grip'), 'bar shown while the title is visible');
  await page.evaluate(() => scrollTo(0, 1500)); await page.waitForTimeout(300);
  ok(await page.isVisible('#grip'), 'bar missing after scrolling');
  const y = await page.evaluate(() => scrollY);
  await page.click('#grip'); await page.waitForTimeout(600);
  const st = await page.evaluate(() => ({ peek: document.body.classList.contains('peek'), top: document.querySelector('header').getBoundingClientRect().top, y: scrollY, pos: getComputedStyle(document.querySelector('header')).position }));
  ok(st.peek && Math.abs(st.top) < 1, 'title not shown ' + JSON.stringify(st));
  ok(Math.abs(st.y - y) < 2, `page jumped from ${y} to ${st.y}`);
  await page.click('#grip'); await page.waitForTimeout(200);
  ok(!(await page.evaluate(() => document.body.classList.contains('peek'))), 'title not hidden again');
});

await test('Share hand link opens the same rack, and Undo brings yours back', async () => {
  await more(page, '#newgame'); await add(page, ['2B', '2B', '4B', 'N']);
  const link = await page.evaluate(() => { navigator.share = undefined; return null; });
  await page.evaluate(() => navigator.clipboard.writeText = async t => { window.__copied = t; });
  await page.click('#share');
  const url = await page.evaluate(() => window.__copied);
  ok(url && url.includes('#hand=2B.2B.4B.N'), 'bad link ' + url);
  await more(page, '#newgame'); await add(page, ['E']);
  await page.goto(url); await page.waitForTimeout(800);
  ok((await page.$$eval('#rack .t', l => l.length)) === 4, 'shared rack not opened');
  ok(!(await page.evaluate(() => location.hash)), 'link left in the address bar');
  await page.click('#undo');
  ok((await page.$$eval('#rack .t', l => l.length)) === 1, 'undo did not bring back own tiles');
});

await test('Practice: deal, arrange, choose, compare with the same answer as Play, streak, and the real rack comes back', async () => {
  const { ctx, page } = await fresh();
  const tiles = sel => page.$$eval(sel, l => l.map(x => x.querySelector('b').textContent + x.querySelector('i').textContent));
  // the same "random" tiles every time the seed is set
  const seed = n => page.evaluate(n => { let x = n; Math.random = () => (x = (x * 16807) % 2147483647) / 2147483647; }, n);
  const mark = async want => { for (const t of want) { const i = await page.$$eval('#prack .t', (l, t) => l.findIndex(x => !x.classList.contains('sel') && x.querySelector('b').textContent + x.querySelector('i').textContent === t), t); await page.locator('#prack .t').nth(i).click(); } };
  await add(page, ['1B', '1B', '2C']); const real = await tiles('#rack .t');
  await page.click('#mprac'); await seed(4242); await page.click('[data-kind="one"]');
  ok((await page.$$('#prack .t')).length === 13, 'did not deal 13');
  for (const s of ['#results', '#picker', '#rack', '#undo']) ok(!(await page.isVisible(s)), `${s} shows in Practice`);
  ok(await page.isDisabled('#pcheck'), 'compare is on before any picks');
  // drag the first tile to the last place
  const before = await tiles('#prack .t'), a = await page.locator('#prack .t').first().boundingBox(), z = await page.locator('#prack .t').last().boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down(); await page.mouse.move(z.x + z.width / 2, z.y + z.height / 2, { steps: 8 }); await page.mouse.up();
  ok((await tiles('#prack .t')).join() === [...before.slice(1), before[0]].join(), 'drag did not move the tile');
  ok(!(await page.$('#prack .sel')) && !(await page.$('.pghost')), 'drag marked a tile or left a copy behind');
  // round 1: any three tiles that aren't jokers
  await mark((await tiles('#prack .t')).filter(t => t !== 'JJoker').slice(0, 3));
  // each page tab shows only that page's sections, and together they hold the whole card
  const perPage = [], nTabs = await page.locator('.ptabs button').count();
  for (let k = 0; k < nTabs; k++) { const b = page.locator('.ptabs button').nth(k); await b.click(); ok((await b.getAttribute('aria-selected')) === 'true', 'tab not selected'); perPage.push(await page.$$eval('#plist h4', l => l.map(x => x.textContent))); }
  const secs = JSON.parse(FIXTURE).sections.slice().sort((x, y) => x.sectionorder - y.sectionorder), want = [...new Set(secs.map(x => x.page))].sort((x, y) => x - y).map(p => secs.filter(x => x.page === p).map(x => x.name));
  ok(want.length > 1 && JSON.stringify(perPage) === JSON.stringify(want), 'pages: ' + JSON.stringify(perPage));
  ok(!(await page.locator('#practice .prob, #pchance').count()), 'percents give the answer away before Compare');
  await page.locator('#plist button').last().click(); await page.click('#pcheck');
  // both hands show a percent, on one line with the rank, and the chance line agrees with them
  await page.waitForFunction(() => { const c = document.querySelector('#pchance'); return c && !/Working/.test(c.textContent); }, null, { timeout: 15000 });
  const pcts = await page.$$eval('#practice .pcol .prob', l => l.map(x => x.textContent)), line = await page.textContent('#pchance');
  ok(pcts.length === 2 && pcts.every(t => /^(<1|\d+)%$/.test(t)), 'percents: ' + pcts);
  ok(await page.$$eval('#practice .pcol .prob', l => l.every(x => { const n = x.textContent === '<1%' ? 0 : parseInt(x.textContent); return x.classList.contains(n >= 25 ? 'hi' : n >= 8 ? 'mid' : 'lo'); })), 'a dot color does not match its percent');
  ok(/about the same/.test(line) || pcts.every(t => line.includes(t)), line + ' vs ' + pcts);
  ok(await page.$$eval('.pcol h4', l => l.every(h => h.scrollWidth <= h.clientWidth && h.offsetHeight < 34)), 'the heading wraps or overflows');
  await page.screenshot({ path: path.join(out, `practice-chance-${browserName}.png`) });
  const top = await page.textContent('.pcol:nth-child(2) .hn'), topLine = await page.textContent('.pcol:nth-child(2) .cl'), app = await tiles('.pcol:nth-child(2) .ptiles .t');
  ok(app.length === 3 && (await page.$$('.pcol')).length === 2, 'no comparison');
  const ranks = await page.$$eval('.pcol .prank', l => l.map(x => { const r = x.getBoundingClientRect(), h = x.parentNode.getBoundingClientRect(); return r.width > 10 && r.left > h.left && r.right < h.left + h.width / 2 && r.top >= h.top - 2 && r.bottom <= h.bottom + 2 ? x.textContent : 'not beside the name'; })); ok(/^#\d+$/.test(ranks[0]) && ranks[1] === '#1', 'ranks: ' + ranks);
  const fit = await page.evaluate(() => { const d = document.querySelector('.dock').getBoundingClientRect().bottom, r = [...document.querySelectorAll('.pcol')].map(x => x.getBoundingClientRect()), one = [...document.querySelectorAll('.pcol .pat')].every(p => new Set([...p.querySelectorAll('.t')].map(t => Math.round(t.getBoundingClientRect().top))).size === 1); return { top: r[0].top >= d, bottom: r[1].bottom, one }; });
  ok(fit.top && fit.bottom <= 700 && fit.one, 'comparison does not fit without scrolling: ' + JSON.stringify(fit));
  // round 2: same tiles, MJ Finder's own answer
  await seed(4242); await page.click('#pnext'); ok((await tiles('#prack .t')).join() === before.join(), 'seeded deal differs');
  await mark(app);
  let idx = -1;
  for (let k = 0; k < perPage.length && idx < 0; k++) { await page.locator('.ptabs button').nth(k).click(); idx = await page.$$eval('#plist button', (l, want) => l.findIndex(b => b.textContent === want), topLine); }
  await page.locator('#plist button').nth(idx).click(); await page.click('#pcheck');
  ok(/^3 of 3 good passes, same hand/.test(await page.textContent('#pscore')), 'matching answer not scored 3 of 3: ' + await page.textContent('#pscore'));
  ok(+(await page.textContent('#pstreak')) >= 1, 'streak did not go up');
  await page.screenshot({ path: path.join(out, 'practice.png'), fullPage: true });
  // Play agrees about the same tiles, and the real rack was kept
  await page.click('#mplay'); ok((await tiles('#rack .t')).join() === real.join(), 'real rack changed');
  await page.click('#clear'); for (const t of before) await page.evaluate(t => [...document.querySelectorAll('#picker .t')].find(x => x.querySelector('b').textContent + x.querySelector('i').textContent === t).click(), t);
  ok((await topHand(page)).startsWith(top + ' |'), 'Play has a different top hand'); ok((await tiles('#results .pass .tiles:first-of-type .t')).slice(0, 3).join() === app.join(), 'Play suggests different passes');
  // Play works out its own percents for the same 13 tiles and gets the same answer for MJ Finder's hand
  await page.waitForSelector('#results[data-prob="done"]', { timeout: 15000 });
  ok((await page.textContent('#results .hand .prob')) === pcts[1], 'Play and Practice give different percents');
  await page.reload(); ok(await page.isVisible('#rack') && !(await page.isVisible('#prack')), 'did not open in Play');
  ok(!page.errors.length, page.errors.join()); await ctx.close();
});
await test('Practice: both Charlestons and the courtesy pass, or stopping after the first, then every pass is scored', async () => {
  const { ctx, page } = await fresh();
  const tiles = sel => page.$$eval(sel, l => l.map(x => x.querySelector('b').textContent + x.querySelector('i').textContent));
  // the app keeps its state private, so this test serves a copy that also hands it out, to check all four racks
  await page.route(/mahjong\.html/, async r => { const mark = '/* ---------- settings: which features are on', b = fs.readFileSync(path.join(root, 'mahjong.html'), 'utf8'); ok(b.split(mark).length === 2, 'test hook not found'); await r.fulfill({ contentType: 'text/html', body: b.replace(mark, 'Object.assign(window,{PR,counts,charleston,pTop,pRank,pGo});' + mark) }); });
  await page.reload(); await page.waitForFunction(() => window.PR && pRank({}).length > 0);
  const whole = () => page.evaluate(() => { const c = {}; [...PR.tiles.map(x => x.t), ...PR.opp.flat()].forEach(t => c[t] = (c[t] || 0) + 1); return JSON.stringify(Object.entries(c).sort()); });
  // pass MJ Finder's own answer for this rack, n tiles, and check what comes back from the player in seat `from` (0 right, 1 across, 2 left)
  const pass = async (n, from, label, start) => {
    const exp = await page.evaluate(([n, from]) => { const best = r => { const c = counts(r); return charleston(pTop(pRank(c)), c).slice(0, n).sort(); }; return { mine: best(PR.tiles.map(x => x.t)), got: best(PR.opp[from]), ids: PR.tiles.map(x => x.t) }; }, [n, from]);
    const left = exp.mine.slice();
    for (let i = 0; i < 13; i++) { const j = left.indexOf(exp.ids[i]); if (j >= 0) { left.splice(j, 1); await page.locator('#prack .t').nth(i).click(); } }
    ok((await page.textContent('#ppass')) === label, `button says ${await page.textContent('#ppass')}, not ${label}`);
    await page.click('#ppass');
    const now = await page.evaluate(() => ({ n: PR.tiles.length, ids: new Set(PR.tiles.map(x => x.id)).size, opp: PR.opp.map(o => o.length), got: PR.tiles.filter(x => PR.got.includes(x.id)).map(x => x.t).sort(), sel: PR.sel.size }));
    ok(now.n === 13 && now.ids === 13 && now.opp.join() === '13,13,13' && !now.sel, 'racks: ' + JSON.stringify(now));
    ok(now.got.join() === exp.got.join() && !now.got.includes('J'), `received ${now.got}, expected ${exp.got}`);
    ok((await page.$$('#prack .t.new')).length === n && (await page.$$('.pgot .t')).length === n, 'received tiles are not shown');
    ok((await whole()) === start, 'a tile was lost or made up');
    ok(!(await page.locator('#practice .prob, #pscore').count()), 'the answer shows before the end');
  };
  const WAY = [['Right', 'to the right', 2], ['Across', 'across', 1], ['Left', 'to the left', 0]];
  const round = async (order, title, start) => { for (const k of order) {
    ok((await page.textContent('.psteps .now')) === WAY[k][0] && (await page.textContent('.pround-n')) === title, 'wrong step');
    ok(await page.isDisabled('#ppass') && !(await page.$('#pcheck')), 'can pass with nothing marked, or compare early');
    await pass(3, WAY[k][2], 'Pass 3 ' + WAY[k][1], start);
  } };
  const finish = async (good, names) => {
    await page.locator('#prack .t').first().click(); ok(!(await page.$('#prack .sel')), 'can still mark tiles at the end');
    ok(await page.isDisabled('#pcheck'), 'compare is on before choosing a hand');
    await page.locator('#plist button').first().click(); await page.click('#pcheck');
    ok((await page.textContent('#pscore')).startsWith(`${good} of ${good} good passes`), await page.textContent('#pscore'));
    const got = await page.$$eval('.pround h4', l => l.map(x => x.firstChild.textContent.trim())); ok(got.join() === names.join(), 'passes listed: ' + got);
    ok(JSON.parse(await page.evaluate(() => localStorage.getItem('mj.practice'))).hits >= good, 'passes not counted');
  };
  await page.click('#mprac'); await page.click('[data-kind="full"]'); ok(!(await page.$('#fgch')), 'Charleston practice gives hints');
  // round 1: both Charlestons, then a courtesy pass of 2
  let start = await whole(); await round([0, 1, 2], 'First Charleston', start);
  await page.locator('#prack .t').first().click(); ok(!(await page.$('#prack .sel')), 'can mark tiles before choosing to go on');
  await page.screenshot({ path: path.join(out, `charleston-ask-${browserName}.png`) });
  await page.click('#pmore'); await round([2, 1, 0], 'Second Charleston', start);
  ok(/Courtesy/.test(await page.textContent('#pstage')), 'no courtesy pass after the second Charleston');
  const offer = await page.evaluate(() => PR.offer); ok(offer >= 0 && offer <= 3, 'offer ' + offer);
  ok((await page.textContent('#ppass')) === (offer ? 'No courtesy pass' : 'Continue'), 'cannot skip the courtesy pass');
  // the offer depends on the deal, so set it to 2 and check it is the limit
  await page.evaluate(() => { PR.offer = 2; }); await page.locator('#plist button').first().click(); await page.click('#prepick');
  await page.screenshot({ path: path.join(out, `charleston-courtesy-${browserName}.png`) });
  const plain = await page.evaluate(() => PR.tiles.map((x, i) => [x.t, i]).filter(x => x[0] !== 'J').slice(0, 3).map(x => x[1]));
  for (const i of plain) await page.locator('#prack .t').nth(i).click();
  ok((await page.$$('#prack .sel')).length === 2, 'can pass more than the player across wants'); for (const i of plain.slice(0, 2)) await page.locator('#prack .t').nth(i).click();
  await pass(2, 1, 'Pass 2 across', start);
  await finish(20, ['1. Right', '2. Across', '3. Left', '4. Left', '5. Across', '6. Right', 'Courtesy pass']);
  await page.waitForFunction(() => { const c = document.querySelector('#pchance'); return !c || !/Working/.test(c.textContent); }, null, { timeout: 15000 });
  await page.locator('.pround summary').first().click();
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the page scrolls sideways');
  await page.screenshot({ path: path.join(out, `charleston-result-${browserName}.png`), fullPage: true });
  ok(JSON.parse(await page.evaluate(() => localStorage.getItem('mj.practice'))).tot === 20, 'passes not counted');
  // round 2: stop after the first, and the player across doesn't want to trade
  await page.click('#pnext'); start = await whole(); await round([0, 1, 2], 'First Charleston', start);
  await page.click('#pstop'); ok(/Courtesy/.test(await page.textContent('#pstage')), 'no courtesy pass after stopping');
  await page.evaluate(() => { PR.offer = 0; }); await page.locator('#plist button').first().click(); await page.click('#prepick');
  ok((await page.textContent('#ppass')) === 'Continue', 'no way past a refused courtesy pass'); await page.click('#ppass');
  await finish(9, ['1. Right', '2. Across', '3. Left']);
  // a round saved by an older version counts 3 passes
  await page.evaluate(() => localStorage.setItem('mj.practice', '{"rounds":2,"hits":3,"streak":1,"best":1}')); await page.click('#pnext');
  ok(/Good passes 50%/.test(await page.textContent('.pstats')), await page.textContent('.pstats'));
  // One pass is remembered
  await page.click('[data-kind="one"]'); ok(!(await page.$('#ppass')) && await page.$('#pcheck'), 'One pass did not open');
  await page.reload(); await page.click('#mprac'); ok(await page.getAttribute('[data-kind="one"]', 'aria-pressed') === 'true', 'One pass was not remembered');
  await page.setViewportSize({ width: 320, height: 640 }); await page.click('[data-kind="full"]');
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'too wide on a small phone');
  ok(!page.errors.length, page.errors.join()); await ctx.close();
});
await test('copyright, Terms and Privacy are the last line of every screen, and never under the buttons', async () => {
  const { page } = await fresh(); await page.setViewportSize({ width: 320, height: 640 });
  for (const id of ['mplay', 'mgame', 'mprac']) { await page.click('#' + id); await page.waitForTimeout(80);
    const x = await page.evaluate(() => { scrollTo(0, document.documentElement.scrollHeight); const f = document.querySelector('footer.legal'), on = e => { const r = e.getBoundingClientRect(); return f.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); };
      return { text: f.textContent, links: [...f.querySelectorAll('a')].map(a => a.getAttribute('href')).join(), on: [...f.querySelectorAll('a')].every(on), wide: document.documentElement.scrollWidth > innerWidth }; });
    ok(x.text === '© 2026 Apex Foundry Works. All rights reserved. · Terms · Privacy' && x.links === '/terms/,/terms/#privacy' && x.on && !x.wide, id + ' ' + JSON.stringify(x)); await page.evaluate(() => scrollTo(0, 0)); }
  await page.click('#mplay'); await page.click('#setbtn'); ok(await page.locator('#setdlg .legal a').count() === 2, 'missing in Settings'); await page.context().close();
});

await test('Game: a whole turn on one screen, with call and throw advice, and your own discards counted', async () => {
  const { ctx, page } = await fresh(); await page.evaluate(() => { window.saved = k => JSON.parse(localStorage.getItem(k)); });
  const st = k => page.evaluate(k => JSON.parse(localStorage.getItem(k)), k), pad = t => page.click(`#gpad .t[data-t="${t}"]`), adv = () => page.textContent('#gadv');
  const fits = async () => page.evaluate(() => ({ bottom: Math.round(document.querySelector('.ghands').getBoundingClientRect().bottom), h: innerHeight, wide: document.documentElement.scrollWidth > innerWidth, n: document.querySelectorAll('.gmh').length, y: scrollY }));
  await page.click('#mgame');
  for (const x of ['#picker', '#results', '#rack', '#apptitle']) ok(!(await page.isVisible(x)), x + ' shows in Game');
  for (const t of ['1B', '1B', '2B', '3B', '3B', '4C', '5C', '6C', '7D', '8D', 'F', 'F', 'J']) await pad(t);
  ok((await page.getAttribute('#gthey', 'aria-pressed')) === 'true', 'not watching discards at 13 tiles');
  // others throw: advice about that tile, nothing on the rack changes
  await pad('9D'); ok((await st('mj.dead')).join() === '9D' && (await st('mj.hand')).length === 13, 'a discard was not marked dead');
  ok(/call/i.test(await adv()), 'no call advice: ' + await adv());
  // a stray tap on the rack must not lose a tile
  await page.locator('#grack .t').first().click(); ok((await st('mj.hand')).length === 13, 'a tap on the rack lost a tile');
  // my turn: draw, then take the suggested throw
  await page.click('#gdrew'); await pad('2D'); ok((await st('mj.hand')).length === 14, 'the draw was not added');
  const go = await page.getAttribute('#grack .go', 'data-t'); ok(go && go !== 'J' && /Throw the/.test(await adv()), 'no throw advice: ' + await adv());
  ok(await page.isDisabled('#gdrew'), 'can draw twice');
  await page.screenshot({ path: path.join(out, `game-throw-${browserName}.png`) });
  await page.click('#gthrew');
  ok((await st('mj.hand')).length === 13 && (await st('mj.dead')).sort().join() === ['9D', go].sort().join(), 'the throw was not counted as dead');
  ok((await page.getAttribute('#gthey', 'aria-pressed')) === 'true', 'did not go back to watching');
  await page.click('#gundo'); ok((await st('mj.hand')).length === 14 && (await st('mj.dead')).join() === '9D', 'Undo did not bring the throw back');
  // throw a different tile by tapping the rack
  const other = await page.evaluate(g => [...document.querySelectorAll('#grack .t')].map(x => x.dataset.t).find(t => t && t !== g && t !== 'J'), go);
  await page.locator(`#grack .t[data-t="${other}"]`).first().click(); ok((await st('mj.dead')).includes(other), 'a tile tapped on the rack was not thrown');
  // everything fits, on a tall phone and a short one
  for (const [w, h] of [[390, 760], [375, 667], [430, 850]]) { await page.setViewportSize({ width: w, height: h }); const f = await fits(); ok(f.n === 3 && f.bottom <= h && !f.wide && f.y === 0, `does not fit ${w}x${h}: ${JSON.stringify(f)}`); await page.screenshot({ path: path.join(out, `game-${w}-${browserName}.png`) }); }
  // percents show and match Play; a reload comes back to Game
  await page.waitForFunction(() => { const p = [...document.querySelectorAll('#game .prob')]; return p.length && document.querySelector('#results').dataset.prob === 'done' && p.every(x => /%/.test(x.textContent)); }, null, { timeout: 15000 });
  const line = await page.textContent('#game .gmh .cl'), pct = await page.textContent('#game .prob');
  await page.reload(); ok(await page.isVisible('#grack'), 'a reload left Game');
  await page.waitForSelector('.gmh'); await page.click('#mplay'); await page.waitForSelector('#results .hand');
  ok(!(await page.isVisible('#game')) && (await page.textContent('#results .hand .cl')) === line, 'Play ranks a different hand first');
  await page.waitForSelector('#results[data-prob="done"]', { timeout: 15000 }); ok((await page.textContent('#results .hand .prob')) === pct, 'Play and Game give different percents');
  // in Play, confirming one tile from a full rack is a discard too
  await page.click('#picker .t[data-t="9C"]'); const was = (await st('mj.dead')).length;
  await page.locator('#results .pass .t').first().click(); await page.click('#passgo');
  ok((await st('mj.hand')).length === 13 && (await st('mj.dead')).length === was + 1, 'a confirmed discard in Play was not counted');
  ok(!page.errors.length, page.errors.join()); await ctx.close();
});
await test('Game: calling a discard, winning, and Simple settings still count discards', async () => {
  const { ctx, page } = await fresh();
  // build a finished hand from the practice card, hold back one tile, and have someone throw it
  const pad = t => page.click(`#gpad .t[data-t="${t}"]`);
  const full = ['1B', '1B', '3B', '3B', '3B', '5B', '5B', '5B', '5B', '7C', '7C', '7C', '9C', '9C']; await page.click('#mgame');
  const last = full.find(t => t !== 'J'), rest = full.slice(); rest.splice(rest.indexOf(last), 1); for (const t of rest) await pad(t);
  await pad(last); ok(/Call it for Mahjong/.test(await page.textContent('#gadv')), await page.textContent('#gadv'));
  await page.click('#gcall'); ok(/Mahjong!/.test(await page.textContent('#gadv')), 'not a win after the call');
  await page.click('#gwon'); ok(JSON.parse(await page.evaluate(() => localStorage.getItem('mj.log'))).length === 1, 'the win was not logged');
  await page.click('#gnew'); ok(await page.evaluate(() => localStorage.getItem('mj.hand') === '[]' && localStorage.getItem('mj.dead') === '[]'), 'New game did not clear');
  await page.evaluate(() => localStorage.setItem('mj.settings', JSON.stringify({ preset: 'simple' }))); await page.reload(); await page.waitForTimeout(500);
  await page.click('#mgame'); for (const t of rest) await pad(t); await pad(last); ok(/Call it for Mahjong/.test(await page.textContent('#gadv')), 'Simple settings turned off the call advice');
  ok(!page.errors.length, page.errors.join()); await ctx.close();
});
await test('Game: card page labels, and locking exposed groups rules out hands and never throws from them', async () => {
  const { ctx, page } = await fresh(); const pad = t => page.click(`#gpad .t[data-t="${t}"]`), adv = () => page.textContent('#gadv'), st = k => page.evaluate(k => JSON.parse(localStorage.getItem(k)), k);
  await page.click('#mgame');
  for (const t of ['2C', '2C', '3C', '3C', '3C', '4C', '4C', '4C', '4C', 'F', 'F', 'N', 'W']) await pad(t);
  // each hand says where it is on the printed card
  ok(await page.$$eval('.gmh .gn', l => l.length && l.every(x => /^Page \d+, \S/.test(x.textContent))), 'no page label: ' + await page.$$eval('.gmh .gn', l => l.map(x => x.textContent).join(' / ')));
  const before = await page.$$eval('.gmh .gn', l => l.map(x => x.textContent));
  // someone throws a 2 Crak: calling it locks the group as exposed
  await pad('2C'); ok(/Call it/.test(await adv()) && /exposed/.test(await adv()), 'no call advice: ' + await adv());
  await page.click('#gcall'); const ex = await st('mj.exp');
  ok(ex.length === 1 && ex[0].length >= 3 && ex[0].every(t => t === '2C' || t === 'J'), 'the called group was not locked: ' + JSON.stringify(ex));
  ok((await page.$$eval('#grack .t.xp', l => l.length)) === ex[0].length, 'the locked tiles do not show on the rack');
  // the throw never comes from the exposed group, and a tap on it does not throw it
  const go = await page.getAttribute('#grack .go', 'data-t'); ok(go && !(await page.$('#grack .t.xp.go')), 'the suggested throw is in the exposed group');
  await page.locator('#grack .t.xp').first().click(); ok((await st('mj.hand')).length === 14 && /exposed/.test(await adv()), 'a tap on an exposed tile threw it');
  // every hand left has a matching group, and none is concealed
  const names = await page.$$eval('.gmh', l => l.map(x => x.textContent));
  ok(names.length && names.every(n => !/ C \d/.test(n)), 'a concealed hand is still shown');
  await page.screenshot({ path: path.join(out, `game-exposed-${browserName}.png`) });
  // lock a second group by hand, then unlock it; Undo brings back the state before
  await page.click('#gthrew'); await page.click('#gxp'); ok(/Expose/.test(await adv()) && await page.isDisabled('#xglock'), 'Expose did not start');
  for (const t of ['4C', '4C', '4C', '4C']) await page.locator(`#grack .t[data-t="${t}"]:not(.xp):not(.sel)`).first().click();
  await page.click('#xglock'); ok((await st('mj.exp')).length === 2 && (await page.$$eval('#grack .t.xp', l => l.length)) === ex[0].length + 4, 'locking by hand did not work');
  await page.click('#gxp'); await page.locator('#grack .t.xp').last().click(); await page.click('#gxp');
  ok((await st('mj.exp')).length === 1, 'unlocking did not work');
  await page.click('#gundo'); ok((await st('mj.exp')).length === 2, 'Undo did not bring the group back');
  // Play shows the same lock and hides what can't be made; New game clears it
  await page.click('#mplay'); await page.waitForSelector('#results .hand');
  ok((await page.textContent('.xnote')).includes('Exposed') && (await page.$$eval('#rack .t.xp', l => l.length)) === ex[0].length + 4, 'Play does not show the exposed groups');
  ok(await page.$$eval('#results .hand .nm', l => l.every(x => /^Page \d+, /.test(x.textContent))), 'Play has no page labels');
  await page.screenshot({ path: path.join(out, `play-exposed-${browserName}.png`) });
  const pass = await page.$$eval('#results .pass .t', l => l.map(x => x.dataset.t)); ok(!pass.includes('4C') && !pass.includes('2C'), 'Play suggests passing an exposed tile: ' + pass);
  await more(page, '#newgame'); ok((await st('mj.exp')).length === 0, 'New game kept the exposed groups');
  ok(before.length === 3, 'Game did not show 3 hands'); ok(!page.errors.length, page.errors.join()); await ctx.close();
});
/* Full game. The page also hands out its private state here, so a test can set up a table and check all four racks. */
async function fullGame() {
  const f = await fresh(), { page } = f, mark = '/* ---------- settings: which features are on';
  await page.route(/mahjong\.html/, async r => { const b = fs.readFileSync(path.join(root, 'mahjong.html'), 'utf8'); ok(b.split(mark).length === 2, 'test hook not found'); await r.fulfill({ contentType: 'text/html', body: b.replace(mark, 'Object.assign(window,{PR,FG,FGT,FGNAMES,fgFace,WALL,counts,pBest,fgStep,fgReset,fgSave,fgBegin,fgOver,closeHelp,pDeal,pRender,cardNow:()=>card,realRack:()=>hand});' + mark) }); });
  await page.reload(); await page.waitForFunction(() => window.FG && cardNow().hands.length > 0);
  // a table with these tiles; anything left out is filled from the rest of the set
  f.table = async o => { await page.evaluate(o => {
    fgReset(); PR.kind = 'game'; const pool = WALL.slice(), take = t => { const i = pool.indexOf(t); if (i < 0) throw Error('no ' + t + ' left'); return pool.splice(i, 1)[0]; };
    const named = o.seats.map(s => ({ tiles: (s.tiles || '').split(' ').filter(Boolean).map(take), exp: (s.exp || []).map(g => g.split(' ').map(take)) })), disc = (o.disc || '').split(' ').filter(Boolean).map(take), next = (o.next || '').split(' ').filter(Boolean).map(take);
    const J = pool.filter(t => t === 'J'), rest = pool.filter(t => t !== 'J'); let id = 0, k = 0;   // no surprise jokers on the other racks
    named.forEach(s => { while (s.tiles.length + s.exp.flat().length < 13) { k = (k + 7) % rest.length; s.tiles.push(rest.splice(k, 1)[0]); } });
    Object.assign(FG, { st: 'play', seats: named.map((s, i) => ({ name: ['You', 'Rosie', 'Gus', 'Pearl'][i], cpu: i > 0, tiles: s.tiles.map(t => ({ id: id++, t })), exp: s.exp })), wall: [...rest, ...J, ...next.reverse()], disc, turn: o.turn, ph: 'draw', nid: 1000, drew: null, sel: null, last: null, ask: null, no: false, say: 'Go.', sayT: '', ...(o.last === undefined ? {} : { ph: 'claim', last: { t: disc.at(-1), from: o.last } }) });
    Object.keys(FGT).forEach(k => FGT[k] = 30);
  }, o); if (await page.getAttribute('#mprac', 'aria-pressed') !== 'true') await page.click('#mprac'); else await page.evaluate(() => pRender()); };
  f.whole = () => page.evaluate(() => { const all = [...FG.wall, ...FG.disc, ...FG.seats.flatMap(s => [...s.tiles.map(x => x.t), ...s.exp.flat()])], c = counts(all), w = counts(WALL); return all.length === 152 && Object.keys(w).every(t => c[t] === w[t]); });
  f.pick = t => page.locator(`#fgrack .t[aria-label^="${t},"]`).first().click();
  f.phase = ph => page.waitForFunction(ph => FG.st === 'over' ? ph === 'over' : FG.ph === ph && (ph !== 'throw' || FG.turn === 0), ph, { timeout: 8000 });
  return f;
}
const junk = '1B 2B 4B 7B 8B 1C 3C 8C 9C 1D 6D N 0';   // nothing here helps, so a computer player keeps out of the way

await test('Full game: start, Charleston, then play; the real rack is kept', async () => {
  const f = await fullGame(), { page, ctx } = f;
  await page.click('#mplay'); await add(page, ['1B', '1B', '2C']);
  await page.click('#mprac'); ok((await page.getAttribute('[data-kind="game"]', 'aria-pressed')) === 'true' && await page.isHidden('#prack'), 'Full game is not the first choice');
  await page.screenshot({ path: path.join(out, `fullgame-start-${browserName}.png`) });
  await page.click('#fgdeal'); ok(await page.isVisible('#prack') && await page.isHidden('#pdeal') && !(await page.$('#pstreak')), 'the Charleston did not open');
  // three different names for the game, shown with where each player sits
  const names = await page.evaluate(() => FG.names.slice()); ok(new Set(names).size === 3 && names.every(n => /^[A-Z][a-z]{1,9}$/.test(n)), 'names: ' + names);
  ok((await page.textContent('.pstep')).includes(names[0] + ' is on your right'), 'the pass does not say who gets it');
  // one switch: hidden at first, stays as set from pass to pass, and names tiles you hold
  ok((await page.textContent('#fgchb')) === 'Show hints' && !(await page.$('#fgch p')), 'Charleston hints do not start hidden'); await page.click('#fgchb');
  // a tap on a hint tile marks that tile on the rack, and a mark on the rack shows on the hint
  { const hint = page.locator('#fgch .pgot .t'), n = q => page.$$eval(q, l => l.length), label = await hint.first().textContent();
    await hint.first().click(); ok(await n('#prack .sel') === 1 && await n('#fgch .sel') === 1 && (await page.textContent('#prack .sel')) === label, 'a hint tile did not mark the rack');
    await page.locator('#prack .sel').click(); ok(await n('#fgch .sel') === 0, 'the hint still shows a mark'); for (let i = 0; i < 3; i++) await hint.nth(i).click();
    ok(await n('#prack .sel') === 3 && await page.isEnabled('#ppass'), 'three hint tiles did not make a pass'); await page.screenshot({ path: path.join(out, `hint-taps-${browserName}.png`) });
    for (let i = 0; i < 3; i++) await hint.nth(i).click(); ok(await n('#prack .sel') === 0, 'a second tap did not unmark'); }
  for (let k = 0; k < 3; k++) { ok((await page.textContent('#fgchb')) === 'Hide hints' && /pass these 3/.test(await page.textContent('#fgch')) && /away from/.test(await page.textContent('#fgch')), await page.textContent('#fgch'));
    const tip = await page.$$eval('#fgch .t', l => l.map(x => x.textContent)); ok(tip.length === 3 && !tip.includes('JJoker'), 'hint tiles: ' + tip);
    if (!k) await page.screenshot({ path: path.join(out, `fullgame-charleston-${browserName}.png`) });
    for (const t of tip) { const i = await page.$$eval('#prack .t', (l, t) => l.findIndex(x => !x.classList.contains('sel') && x.textContent === t), t); ok(i >= 0, 'the hint names a tile you do not have: ' + t); await page.locator('#prack .t').nth(i).click(); }
    ok((await page.$$('#fgch .t')).length === 3, 'marking tiles closed the hint'); await page.click('#ppass'); }
  ok(/keep passing|stop here/.test(await page.textContent('#fgch')), await page.textContent('#fgch'));
  await page.click('#pstop'); await page.evaluate(() => { PR.offer = 2; pRender(); }); ok(/pass this tile|pass these 2|no courtesy pass/.test(await page.textContent('#fgch')) && (await page.$$('#fgch .t')).length <= 2, await page.textContent('#fgch'));
  await page.click('#fgchb'); ok(!(await page.$('#fgch p')) && (await page.textContent('#fgchb')) === 'Show hints', 'the hint did not hide');
  const mine = await page.$$eval('#prack .t', l => l.map(x => x.textContent)); await page.click('#ppass');
  await page.waitForSelector('#fgrack'); ok((await page.$$eval('#fgrack .t', l => l.map(x => x.textContent))).slice(0, 13).join() === mine.join(), 'the tiles changed between the Charleston and the game');
  ok(await f.whole(), 'the four racks and the wall are not one full set');
  ok(await page.isHidden('#prack') && (await page.$$('.fgopp')).length === 3, 'the table did not open');
  ok((await page.$$eval('.fgopp strong', l => l.map(x => x.textContent).join())) === `${names[2]} Left,${names[1]} Across,${names[0]} Right`, 'names or places are wrong: ' + await page.$$eval('.fgopp strong', l => l.map(x => x.textContent).join()));
  await page.click('#fgcard'); ok(await page.isVisible('#modal') && !(await page.$('#mpages .rk')) && await page.isHidden('#mblur'), 'the card is missing or gives ranks away'); await page.click('#mclose');
  // leaving stops the game; coming back carries on
  await page.click('#mplay'); const was = await page.evaluate(() => JSON.stringify([FG.disc, FG.wall.length])); await page.waitForTimeout(1800);
  ok(was === await page.evaluate(() => JSON.stringify([FG.disc, FG.wall.length])), 'the game went on without you');
  ok((await page.$$('#rack .t')).length === 3, 'the real rack changed');
  await page.click('#mprac'); ok(await page.isVisible('#fgrack'), 'the game was lost');
  await page.click('#fgquit'); ok(await page.isVisible('#fgrack'), 'End game did not ask first'); await page.click('#fgquit'); ok(await page.isVisible('#fgdeal'), 'End game did not end it');
  const seen = new Set(); for (let k = 0; k < 6; k++) { await page.click('#fgdeal'); seen.add(await page.evaluate(() => FG.names.join())); await page.click('#fgquit'); await page.click('#fgquit'); } ok(seen.size > 1, 'the names never change');
  ok(!page.errors.length, page.errors.join()); await ctx.close();
});

await test('Full game: your turn, hint, throwing, calling with a joker, joker swap, reload and winning on a thrown tile', async () => {
  const f = await fullGame(), { page, ctx } = f;
  // you hold Like numbers with 5s. Left has an exposed Joker that stands for the 4 Crak you are about to draw
  await f.table({ turn: 0, seats: [{ tiles: 'F F 5B 5B 5B J 5C 5C 5C 5D 5D 1B E' }, { tiles: junk }, { tiles: '1B 2B 4B 7B 8B 1C 3C 8C 9C 1D 4D N 5D' }, { exp: ['4C 4C 4C J'], tiles: '1B 7B 9C 1D 2D 7D S W R' }], next: '4C', disc: 'W N 1D 9B R' });
  await f.phase('throw'); ok(/You drew the 4 Crak/.test(await page.textContent('#fgsay')), await page.textContent('#fgsay'));
  ok(await page.isDisabled('#fggo') && !(await page.$('#fghtx')), 'can throw nothing, or a tip shows by itself');
  await page.click('#fghint'); ok(/throw the .*3 away from Like numbers on page 1/i.test(await page.textContent('#fghtx')), await page.textContent('#fghtx'));
  await page.click('.sw2'); ok(await page.evaluate(() => FG.seats[0].tiles.filter(x => x.t === 'J').length === 2 && FG.seats[3].exp[0].join() === '4C,4C,4C,4C'), 'the Joker swap went wrong');
  ok(await f.whole(), 'the swap lost a tile');
  // the switch stays on through your moves, other players' turns and a reload, until you hide it
  await f.pick('East'); ok((await page.textContent('#fggo')) === 'Throw East', await page.textContent('#fggo'));
  await page.screenshot({ path: path.join(out, `fullgame-turn-${browserName}.png`) }); await page.click('#fggo');
  ok(await page.evaluate(() => FG.disc.includes('E') && FG.seats[0].tiles.length === 13), 'East was not thrown');
  // Across throws the 5 Dot
  await f.table({ turn: 2, last: 2, seats: [{ tiles: 'F F 5B 5B 5B J 5C 5C 5C 5D 5D 1B 8C' }, { tiles: junk }, {}, {}], disc: 'W N 1D 9B R 5D' });
  await f.phase('ask'); ok(/Gus threw the 5 Dot. Want it\?/.test(await page.textContent('#fgsay')), await page.textContent('#fgsay'));
  // no hand on the practice card has three 5 Dots with these tiles in reach, so check only what is offered fits: every choice starts with the thrown tile
  ok(await page.evaluate(() => FG.ask.gs.length && FG.ask.gs.every(g => g[0] === '5D' && g.length >= 3)), 'no way to take it');
  ok(await page.isVisible('#fghtx') && (await page.textContent('#fghint')) === 'Hide hints', 'hints did not stay on after a move');
  await page.click('#fghint'); ok(!(await page.$('#fghtx')) && (await page.textContent('#fghint')) === 'Show hints', 'hints did not hide');
  await page.click('#fghint');
  await page.locator('.fgopts button', { hasText: 'Take it as 4' }).click(); await page.screenshot({ path: path.join(out, `fullgame-call-${browserName}.png`) }); await page.click('#fggo');
  ok(await page.evaluate(() => FG.seats[0].exp[0].join() === '5D,5D,5D,J' && FG.seats[0].tiles.length === 10 && FG.ph === 'throw' && FG.turn === 0 && !FG.disc.includes('5D')), 'the call went wrong');
  ok(await f.whole() && (await page.$$('#fgup .t')).length === 4, 'the called tiles are not face up');
  // a reload comes back to the same turn
  const before = await page.evaluate(() => JSON.stringify([FG.seats, FG.wall, FG.disc])); await page.reload(); await page.waitForSelector('#fgrack .t');
  ok(before === await page.evaluate(() => JSON.stringify([FG.seats, FG.wall, FG.disc])), 'the reload changed the game'); ok(await page.isVisible('#fghint'), 'the hints button is missing'); ok(await page.isVisible('#fghtx'), 'the reload turned hints off'); await page.click('#fghint'); ok(!(await page.$('#fghtx')), 'hints did not hide after the reload');
  await page.evaluate(() => Object.keys(FGT).forEach(k => FGT[k] = 30)); await f.pick('1 Bam'); await page.click('#fggo');
  // Right throws the last 5 Crak: Mahjong
  await f.table({ turn: 1, last: 1, seats: [{ exp: ['5D 5D 5D J'], tiles: 'F F 5B 5B 5B J 5C 5C 5C' }, {}, {}, {}], disc: 'W N 1D 5C' });
  await f.phase('ask'); ok(/That's Mahjong!/.test(await page.textContent('#fgsay')), await page.textContent('#fgsay')); await page.click('#fggo');
  ok(/You won/.test(await page.textContent('#fgh')) && /Rosie threw the 5 Crak/.test(await page.textContent('.fgres')), await page.textContent('.fgres'));
  ok((await page.textContent('.fgres .lastt')) === '5Crak', 'the winning tile is not marked'); ok(await f.whole(), 'a tile was lost at the end');
  await page.screenshot({ path: path.join(out, `fullgame-win-${browserName}.png`) });
  const log = await page.evaluate(() => JSON.parse(localStorage.getItem('mj.log'))); ok(log.length === 1 && log[0].vs === 1, 'the win is not in the game log');
  ok(/1 game played, 1 won/.test(await page.textContent('.fgres')), 'games not counted');
  await page.click('#fgsee'); ok((await page.$$('#fgall h4')).length === 4, "everyone's tiles are not shown"); await page.click('#fgagain'); ok(await page.isVisible('#ppass'), 'Play again did not deal');
  ok(!page.errors.length, page.errors.join()); await ctx.close();
});

await test('Full game: the hand in a hint, highlighted on the card, and the tiles still needed', async () => {
  const f = await fullGame(), { page, ctx } = f, shot = n => page.screenshot({ path: path.join(out, `hand-${n}-${browserName}.png`) }); await page.setViewportSize({ width: 390, height: 844 });
  const marked = () => page.$$eval('#mpages .srow.on', l => l.map(x => x.className + ' ' + x.querySelector('.rk').textContent)), close = () => page.click('#mclose');
  // the Charleston hint has both, and the choice to show the tiles is kept for the game
  await page.click('#mprac'); await page.click('#fgdeal'); ok(!(await page.$('[data-see], [data-need]')), 'shows with hints off'); await page.click('#fgchb');
  await page.click('#fgch [data-see]'); ok((await marked()).length === 1, 'Charleston: no hand is marked on the card'); await close();
  ok(!(await page.$('.fgnd')), 'the tiles show by themselves'); await page.click('#fgch [data-need]'); ok(await page.isVisible('#fgch .fgnd .pat .t.no'), 'Charleston: no faded tiles'); ok(await page.evaluate(() => document.activeElement.hasAttribute('data-need')), 'the button lost its place'); await shot('charleston');
  await f.table({ turn: 0, seats: [{ tiles: 'F F 5B 5B 5B J 5C 5C 5C 5D 5D 1B E' }, { tiles: junk }, {}, {}], next: '4C', disc: 'W N 1D 9B R' }); await f.phase('throw');
  const away = +(await page.textContent('#fghtx')).match(/(\d+) away/)[1]; ok(away > 0 && (await page.$$('#fgneed .pat .t')).length === 14 && (await page.$$('#fgneed .pat .t.no')).length === away, 'faded tiles do not match ' + away + ' away');
  ok(/Still needed: \d/.test(await page.textContent('.fgnd')), await page.textContent('.fgnd')); await shot('game');
  // Show on card blurs the rest; Card marks the same hand and leaves the rest readable
  await page.click('#fgneed [data-see]'); let on = await marked(); ok(on.length === 1 && on[0].includes(away + ' away') && await page.evaluate(() => document.querySelector('#mcard').classList.contains('blur')), 'Show on card: ' + on);
  ok(await page.evaluate(() => { const a = document.querySelector('#mpages .srow.on').getBoundingClientRect(), b = document.querySelector('#mpages').getBoundingClientRect(); return a.left >= b.left && a.right <= b.right + 7 && a.top >= b.top && a.bottom <= b.bottom; }), 'the marked hand is out of sight'); await shot('card'); await close();
  await page.click('#fgcard'); ok((await marked()).join() === on.join() && !(await page.evaluate(() => document.querySelector('#mcard').classList.contains('blur'))), 'Card does not mark the hand'); await close();
  // nothing runs off the side, and the buttons stay in reach
  for (const w of [320, 390, 820, 1280]) { await page.setViewportSize({ width: w, height: 800 }); await page.waitForTimeout(60); ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('#fggo').getBoundingClientRect().bottom <= innerHeight && [...document.querySelectorAll('.fgnd .t')].every(t => t.getBoundingClientRect().right <= document.querySelector('.fgadv').getBoundingClientRect().right)), 'does not fit at ' + w); await shot(w); } await page.setViewportSize({ width: 390, height: 844 });
  // it stays up while the others play, and when you are asked about a tile
  await f.table({ turn: 2, last: 2, seats: [{ tiles: 'F F 5B 5B 5B J 5C 5C 5C 5D 5D 1B 8C' }, { tiles: junk }, {}, {}], disc: 'W N 1D 9B R 5D' }); await f.phase('ask'); ok(await page.isVisible('#fgneed .pat') && await page.isVisible('#fghtx'), 'nothing to see when asked');
  await page.evaluate(() => { clearTimeout(FG.tm); FG.ph = 'draw'; FG.turn = 2; FG.ask = null; pRender(); clearTimeout(FG.tm); }); ok(await page.isVisible('#fgneed .pat') && !(await page.$('#fghtx')), 'the tiles went away on another turn');
  await page.click('#fgneed [data-need]'); ok(!(await page.$('#fgneed *')), 'did not hide');
  // with hints off the card gives nothing away
  await page.click('#fghint'); await page.click('#fgcard'); ok(!(await page.$('#mpages .rk, #mpages .srow.on')), 'the plain card gives the hand away'); await close();
  // the end screen: your hand, without hints
  await page.evaluate(() => fgOver(null)); const near = +(await page.textContent('#practice')).match(/You were (\d+) away/)[1]; await page.click('[data-see="me"]'); on = await marked(); ok(on.length === 1 && on[0].includes(near + ' away'), 'end: ' + on); await close(); await page.locator('[data-see="me"]').scrollIntoViewIfNeeded(); await shot('end');
  // the winning hand too
  await f.table({ turn: 0, seats: [{ tiles: 'F F 5B 5B 5B J 5C 5C 5C 5D 5D 5D 5D' }, { tiles: junk }, {}, {}], next: '5B' }); await f.phase('throw');
  if (await page.$('#fgwin')) { await page.click('#fgwin'); await page.click('[data-see="won"]'); on = await marked(); ok(on.length === 1 && on[0].includes('Mahjong!'), 'winning hand: ' + on); await close(); } else ok(false, 'the test hand did not win');
  ok(!page.errors.length, page.errors.join()); await ctx.close();
});
await test('Full game: who gets a tile, concealed hands, thrown Jokers, declining, a computer win and an empty wall', async () => {
  const f = await fullGame(), { page, ctx } = f, st = () => page.evaluate(() => ({ st: FG.st, ph: FG.ph, turn: FG.turn, res: FG.res && FG.res.i, exp: FG.seats.map(s => s.exp.length) }));
  // you could call the 5 Dot, but Left needs it for Mahjong, and Mahjong comes first
  const near = 'F F 5B 5B 5B 5C 5C 5C 5D 5D 1B 8C E';
  await f.table({ turn: 2, last: 2, seats: [{ tiles: near }, { tiles: junk }, {}, { tiles: 'F F F 3D 3D 3D 4D 4D 4D 4D 5D J J' }], disc: 'W N 5D' });
  await f.phase('over'); ok((await st()).res === 3 && /Pearl won this one/.test(await page.textContent('#fgh')), JSON.stringify(await st())); ok(/You were \d+ away/.test(await page.textContent('.fgres')), 'your own hand is not shown');
  await page.screenshot({ path: path.join(out, `fullgame-lost-${browserName}.png`) });
  // a concealed hand can take a thrown tile only to win. Singles and pairs needs one more 6 Crak
  await f.table({ turn: 3, last: 3, seats: [{ tiles: 'F F 1B 1B 2B 2B 3B 3B 4C 4C 5C 5C 6C' }, {}, {}, {}], disc: 'W N 6C' });
  await f.phase('ask'); ok(await page.evaluate(() => FG.ask.mj), 'a concealed hand could not win on a thrown tile');
  // saying no lets the game go on, to the player after the one who threw
  await page.evaluate(() => Object.keys(FGT).forEach(k => FGT[k] = 1e6)); await page.click('#fgno'); await page.waitForFunction(() => FG.ph !== 'ask' && FG.ph !== 'claim'); ok((await st()).turn === 0 && (await st()).ph === 'draw', JSON.stringify(await st()));
  // a thrown Joker can't be called by anyone
  await f.table({ turn: 3, last: 3, seats: [{ tiles: near }, {}, {}, {}], disc: 'W N J' }); await page.waitForFunction(() => FG.ph !== 'claim'); ok((await st()).ph !== 'ask' && (await st()).exp.join() === '0,0,0,0', 'a Joker was called');
  // no tiles left: nobody wins
  await f.table({ turn: 1, seats: [{}, {}, {}, {}] }); await page.evaluate(() => { FG.wall = []; pRender(); }); await f.phase('over'); ok(/Nobody won/.test(await page.textContent('#fgh')), 'an empty wall did not end the game');
  ok(!page.errors.length, page.errors.join()); await ctx.close();
});

await test('Full game: 12 whole games by computer players never lose a tile, and all end', async () => {
  const f = await fullGame(), { page, ctx } = f;
  const r = await page.evaluate(() => { let x = 777; Math.random = () => (x = (x * 16807) % 2147483647) / 2147483647; const set = counts(WALL), bad = []; let wins = 0, calls = 0;
    for (let g = 0; g < 12; g++) { fgReset(); PR.kind = 'game'; PR.full = true; FG.st = 'char'; pDeal(); fgBegin(); FG.seats[0].cpu = true; FG.seats.forEach(s => s.lv = g < 8 ? 2 : g % 2); let n = 0;
      while (FG.st === 'play' && n++ < 900) { clearTimeout(FG.tm); fgStep(); const all = [...FG.wall, ...FG.disc, ...FG.seats.flatMap(s => [...s.tiles.map(x => x.t), ...s.exp.flat()])], c = counts(all);
        if (all.length !== 152 || Object.keys(set).some(t => c[t] !== set[t])) bad.push('tiles');
        FG.seats.forEach((s, i) => { const q = s.tiles.length + s.exp.flat().length; if (q !== 13 && !(q === 14 && (i === FG.turn || FG.st === 'over'))) bad.push('rack of ' + q); }); if (bad.length) break; }
      if (FG.st !== 'over') bad.push('did not end'); else if (FG.res.i !== null) { wins++; if (FG.res.r.s.miss) bad.push('won without a hand'); } calls += FG.seats ? FG.seats.reduce((a, s) => a + s.exp.length, 0) : 0; }
    return { bad, wins, calls }; });
  ok(!r.bad.length, r.bad.join()); ok(r.wins >= 2 && r.calls >= 6, JSON.stringify(r)); ok(!page.errors.length, page.errors.join()); await ctx.close();
});

await test('Expose in Play: the message and Lock can be read in Light and Dark', async () => {
  const { ctx, page } = await fresh(); await add(page, ['5D', '5D', '5D', 'N']); await page.click('#xpose');
  // contrast of an element's text against its background (4.5 is the usual minimum)
  const ratio = (q, box) => page.evaluate(([q, box]) => { const lum = c => { const [r, g, b] = c.match(/[\d.]+/g).map(Number).map(v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
    const [a, b] = [lum(getComputedStyle(document.querySelector(q)).color), lum(getComputedStyle(document.querySelector(box)).backgroundColor)].sort((x, y) => y - x); return (a + .05) / (b + .05); }, [q, box]);
  for (const t of ['light', 'dark']) { await page.evaluate(t => { localStorage.setItem('mj.theme', t); setTheme(); }, t); ok(await ratio('#xmsg', '#xbar') >= 4.5, 'message in ' + t); ok(await page.evaluate(() => getComputedStyle(document.querySelector('#xlock')).opacity) === '1', 'Lock is faded in ' + t); ok(await ratio('#results .t.N.ok b', '#results .t.N.ok') >= 4.5, 'North in the hands in ' + t); ok(await ratio('#xlock', '#xlock') >= 4.5, 'Lock, off, in ' + t); }
  for (let i = 0; i < 3; i++) await page.locator('#rack .t', { hasText: '5Dot' }).nth(i).click(); ok(await page.isEnabled('#xlock') && await ratio('#xlock', '#xlock') >= 4.5, 'Lock, on'); await page.click('#xlock'); ok(await page.isHidden('#xbar'), 'Lock did not close the message');
  ok(!page.errors.length, page.errors.join()); await ctx.close();
});

if (browserName === 'chromium') await test('The rack: no empty space above it, and it stays below the iPhone clock', async () => {
  const { ctx, page } = await fresh(); await page.setViewportSize({ width: 320, height: 693 }); const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 47 } }); await add(page, ['5D', 'N']);
  const at = q => page.evaluate(q => { const r = document.querySelector(q).getBoundingClientRect(); return [r.top, r.bottom]; }, q);
  await page.evaluate(() => scrollTo(0, 0)); const gap = (await at('#rack'))[0] - (await at('.playsw'))[1]; ok(gap > 0 && gap < 30, 'space above the rack: ' + gap);
  ok(await page.evaluate(() => { const r = document.querySelector('#mplay').getBoundingClientRect(); return document.elementFromPoint(r.x + 20, r.bottom - 4).id === 'mplay'; }), 'the tabs are covered');
  await page.evaluate(() => scrollTo(0, 600)); await page.waitForTimeout(100); ok((await at('#rack'))[0] >= 47, 'the rack is behind the clock'); ok(await page.evaluate(() => !!document.elementFromPoint(100, 20).closest('.dock')), 'the page shows behind the clock');
  ok(!page.errors.length, page.errors.join()); await ctx.close();
});

await test('Icon buttons: one row on phones, the plain buttons on wider screens', async () => {
  const f = await fullGame(), { page, ctx } = f, kids = q => page.$$eval(q + ' > .ic', l => l.filter(x => x.offsetWidth).map(x => x.id).join());
  // in every row: nothing spills out, labels fit their button, and everything is on one line
  const neat = q => page.evaluate(q => { const r = document.querySelector(q), b = [...r.children].filter(x => x.offsetWidth && getComputedStyle(x).position !== 'absolute'); return document.documentElement.scrollWidth <= innerWidth && b.every(x => x.scrollWidth <= x.clientWidth + 1) && Math.max(...b.map(x => x.getBoundingClientRect().top)) < Math.min(...b.map(x => x.getBoundingClientRect().bottom)); }, q);
  const widths = [320, 375, 390, 430];
  for (const w of widths) { await page.setViewportSize({ width: w, height: 800 }); ok(await neat('#rack+.bar'), 'Play row at ' + w); }
  ok(await kids('#rack+.bar') === 'undo,clear,xpose,share,barmore', await kids('#rack+.bar')); ok(await page.isHidden('#newgame'), 'the More menu starts open');
  await page.click('#barmore'); ok(await page.isVisible('#newgame') && await page.getAttribute('#barmore', 'aria-expanded') === 'true', 'More did not open');
  await page.keyboard.press('Escape'); ok(await page.isHidden('#newgame'), 'Escape did not close More');
  await page.click('#barmore'); for (const w of widths) { await page.setViewportSize({ width: w, height: 800 }); ok(await neat('#moremenu'), 'More row at ' + w); }
  ok(await page.evaluate(() => document.querySelector('#moremenu').getBoundingClientRect().top >= document.querySelector('#undo').getBoundingClientRect().bottom), 'More is not its own row'); await page.click('#barmore'); ok(await page.isHidden('#newgame'), 'a second tap did not close More');
  await more(page, '#newgame'); ok(await page.isHidden('#newgame'), 'More stayed open after a pick');
  await page.click('#mgame'); ok(await kids('.gturn') === 'gthey,gdrew,gundo,gxp,gnew', await kids('.gturn')); for (const w of widths) { await page.setViewportSize({ width: w, height: 800 }); ok(await neat('.gturn'), 'Game row at ' + w); }
  await page.setViewportSize({ width: 1000, height: 800 }); await page.waitForTimeout(80); ok(await kids('.gfoot') === 'gnew,gxp' && await page.isHidden('.gturn svg'), 'Game did not go back to plain buttons');
  await page.click('#mplay'); ok(await page.isVisible('#newgame') && await page.isVisible('#deal') && await page.isHidden('#barmore'), 'Play did not go back to plain buttons');
  await page.setViewportSize({ width: 390, height: 800 }); await page.click('#mprac'); await page.click('#fgdeal'); await page.evaluate(() => fgBegin()); await f.table({ turn: 0, seats: [{}, {}, {}, {}], next: '9B 9B' }); await f.phase('throw');
  ok(await kids('.fgbtn') === 'fghint,fgcard,fgsort,fgquit', await kids('.fgbtn')); for (const w of widths) { await page.setViewportSize({ width: w, height: 800 }); ok(await neat('.fgbtn'), 'full game row at ' + w); }
  await page.click('#fgquit'); ok(await page.getAttribute('#fgquit', 'aria-label') === 'Tap again to end this game' && await page.isVisible('#fgrack'), 'End did not ask first');
  await page.setViewportSize({ width: 1000, height: 800 }); await page.waitForTimeout(80); ok(await kids('.fgfoot') === 'fgquit', 'End game is not under the table on a wide screen');
  await page.click('#fgquit'); ok(await page.isVisible('#fgdeal'), 'End did not end the game'); ok(!page.errors.length, page.errors.join()); await ctx.close();
});

await test('Full game: Easy, Medium and Hard, kept for the next game, and hints that never change', async () => {
  const f = await fullGame(), { page, ctx } = f; await page.click('#mprac');
  const on = () => page.textContent('.fglv [aria-pressed=true]'); ok(await on() === 'Medium', 'does not start at Medium');
  await page.click('[data-lv="0"]'); ok(await on() === 'Easy' && /wrong tile/.test(await page.textContent('.fglv p')), 'Easy was not picked');
  await page.reload(); await page.click('#mprac'); ok(await on() === 'Easy', 'the level was not remembered');
  // the same table at each level: an Easy player slips, a Hard one never does, and nobody misses Mahjong
  const table = { turn: 1, seats: [{ tiles: 'F F 5B 5B 5B 5C 5C 5C 5D 5D 1B 8C 9C' }, { tiles: '1D 1D 1D 2D 2D 2D 2D 3D 3D 3D 3D F F' }, {}, {}], next: '9B' };
  await f.table({ ...table, turn: 0, next: '9B 9B' }); await f.phase('throw'); const throws = lv => page.evaluate(lv => { const out = new Set(), keep = JSON.stringify(FG); for (let k = 0; k < 40; k++) { Object.assign(FG, JSON.parse(keep)); clearTimeout(FG.tm); FG.seats[1].lv = lv; FG.turn = 1; FG.ph = 'draw'; fgStep(); fgStep(); if (FG.last) out.add(FG.last.t); } Object.assign(FG, JSON.parse(keep)); return out.size; }, lv);
  await page.click('#mplay'); ok(await throws(2) === 1, 'Hard makes mistakes'); ok(await throws(0) > 1, 'Easy never makes a mistake');
  await f.table({ ...table, next: 'F' }); await page.evaluate(() => FG.seats.forEach(s => s.lv = 0)); await f.phase('over'); ok(/Rosie won/.test(await page.textContent('#fgh')), 'an Easy player missed Mahjong');
  await page.click('[data-lv="2"]'); await page.click('#fgagain'); await page.evaluate(() => { fgBegin(); }); ok(/Hard/.test(await page.textContent('.fgfoot')) && await page.evaluate(() => FG.seats[1].lv === 2), 'the next game is not Hard');
  ok(!page.errors.length, page.errors.join()); await ctx.close();
});

await test('Full game: pick the players for each seat, remembered, with the rest random', async () => {
  const f = await fullGame(), { page, ctx } = f; await page.click('#mprac');
  const seats = () => page.$$eval('.fgseats b', l => l.map(x => x.textContent).join()), names = () => page.evaluate(() => FG.names), again = async () => { await page.click('#fgdeal'); const n = await names(); await page.click('#fgquit'); await page.click('#fgquit'); return n; };
  ok(await seats() === 'Random,Random,Random' && !(await page.$('.fgfaces')), 'does not start on Random');
  await page.click('[data-seat="2"]'); ok((await page.$$('.fgfaces [data-who]')).length === 42, 'not every player is there');
  for (const w of [320, 375, 390, 820, 1100]) { await page.setViewportSize({ width: w, height: 844 }); ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.fgfaces button,.fgseats button')].every(b => { const r = document.createRange(); r.selectNodeContents(b.querySelector('b')); const x = r.getBoundingClientRect(), y = b.getBoundingClientRect(); return x.left >= y.left && x.right <= y.right; })), 'the faces do not fit at ' + w); if (w === 390 || w === 1100) await page.screenshot({ path: path.join(out, `fullgame-pick${w}-${browserName}.png`) }); }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('[data-who="Goose"]'); ok(await seats() === 'Goose,Random,Random' && await page.getAttribute('[data-seat="1"]', 'aria-expanded') === 'true', 'the next seat did not open');
  await page.click('[data-done]'); const seen = new Set(); for (let k = 0; k < 6; k++) { const n = await again(); ok(n[2] === 'Goose' && new Set(n).size === 3, 'wrong table ' + n); seen.add(n.join()); } ok(seen.size > 1, 'the random seats never change');
  await page.reload(); await page.click('#mprac'); ok(await seats() === 'Goose,Random,Random', 'the pick was not remembered');
  await page.click('[data-seat="1"]'); await page.click('[data-who="Maverick"]'); await page.click('[data-who="Ghostrider"]'); ok(await seats() === 'Goose,Maverick,Ghostrider' && !(await page.$('.fgfaces')), 'three picks do not fill the table');
  await page.screenshot({ path: path.join(out, `fullgame-picked-${browserName}.png`), fullPage: true });
  await page.click('[data-seat="0"]'); await page.click('[data-who="Goose"]'); ok(await seats() === 'Ghostrider,Maverick,Goose', 'seats were not traded: ' + await seats());
  ok((await again()).join() === 'Goose,Maverick,Ghostrider', 'the game has other players');
  await page.click('#fgdeal'); await page.evaluate(() => fgBegin()); ok((await page.$$eval('.fgopp strong span', l => l.map(x => x.textContent).join())) === 'Ghostrider,Maverick,Goose', 'the table shows other players'); await page.click('#fgquit'); await page.click('#fgquit');
  await page.click('[data-all]'); ok(await seats() === 'Random,Random,Random', 'All random did not clear the picks');
  await page.evaluate(() => localStorage.setItem('mj.fgwho', '["Nobody","Gus","Gus"]')); await page.reload(); await page.click('#mprac'); ok(await seats() === 'Random,Gus,Random', 'a bad saved pick was used');
  ok(!page.errors.length, page.errors.join()); await ctx.close();
});

await test('Theme: light at first even on a dark device, then Dark or Auto, remembered', async () => {
  const { page, ctx } = await fresh(), bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor), L = 'rgb(243, 239, 228)', D = 'rgb(28, 43, 35)';
  await page.emulateMedia({ colorScheme: 'dark' }); await page.reload(); ok(await bg() === L, 'does not start light: ' + await bg());
  const pick = async t => { await page.click('#setbtn'); await page.click(`#theme [data-t=${t}]`); ok(await page.getAttribute(`#theme [data-t=${t}]`, 'aria-pressed') === 'true', t + ' is not marked'); await page.click('#setclose'); };
  await pick('auto'); ok(await bg() === D, 'Auto is not dark on a dark device'); await page.emulateMedia({ colorScheme: 'light' }); ok(await bg() === L, 'Auto does not follow the device');
  await pick('dark'); await page.reload(); ok(await bg() === D, 'Dark was not remembered'); await pick('light'); ok(await bg() === L, 'Light did not come back'); ok(!page.errors.length, page.errors.join()); await ctx.close();
});

await test('Help: a page for each tab, opened at the one you are on, and the game waits', async () => {
  const f = await fullGame(), { page, ctx } = f, head = () => page.textContent('#helptabs [aria-pressed=true]');
  for (const [id, name, has] of [['mplay', 'Play', 'Best hands to go for'], ['mgame', 'Game', 'I drew'], ['mprac', 'Practice', 'Show hints']]) {
    await page.click('#' + id); await page.click('#helpbtn'); ok(await head() === name && (await page.textContent('#helpbody')).includes(has), `${name} help is wrong`); await page.keyboard.press('Escape'); ok(await page.isHidden('#helpdlg'), 'Escape did not close Help'); }
  await page.click('#helpbtn'); await page.click('[data-h=play]'); ok(await head() === 'Play', 'could not switch pages'); await page.click('#helpok');
  await f.table({ turn: 1, seats: [{}, { tiles: junk }, {}, {}] }); await page.click('#helpbtn'); const n = () => page.evaluate(() => FG.disc.length + FG.ph), b4 = await n(); await page.waitForTimeout(300); ok(await n() === b4, 'the game went on behind Help');
  await page.click('#helpclose'); await page.waitForFunction(() => FG.disc.length > 0);
  for (const [w, h] of [[320, 568], [390, 844], [820, 1180], [1252, 835]]) for (const id of ['mplay', 'mgame', 'mprac']) { await page.setViewportSize({ width: w, height: h }); await page.click('#' + id);
    const m = await page.evaluate(() => { const t = document.querySelector('.playsw').getBoundingClientRect(), q = document.querySelector('#helpbtn').getBoundingClientRect(), W = document.documentElement.clientWidth; return { off: Math.abs(t.x + t.width / 2 - W / 2), cut: [...document.querySelectorAll('.playsw button')].some(b => b.scrollWidth > b.clientWidth), wide: document.documentElement.scrollWidth > W, q: q.right <= W && q.x >= t.right }; });
    ok((w < 600 || m.off < 2) && !m.cut && !m.wide && m.q, `tabs at ${w} ${id}: ${JSON.stringify(m)}`); }
  await page.click('#helpbtn'); await page.screenshot({ path: path.join(out, `help-${browserName}.png`) }); ok(!page.errors.length, page.errors.join()); await ctx.close();
});

await test('Full game: fits from a small iPhone to an iPad and a Mac, and tiles can be dragged', async () => {
  const f = await fullGame(), { page, ctx } = f;
  await f.table({ turn: 0, seats: [{ exp: ['5D 5D 5D J'], tiles: 'F F 5B 5B 5B 5C 5C 5C 1B' }, { exp: ['7D 7D 7D', '2B 2B 2B J', '9C 9C 9C 9C'] }, {}, { exp: ['4C 4C 4C J'] }], next: '3D', disc: 'W N 1D 9B R 9D 2D S 1C N 6B G 3D 1D W 8B E 2D 8C 6D 9B S 0 8B 1C 3B 3C 6C 7C 0 G' }); await f.phase('throw'); await page.click('#fghint');
  for (const [w, h] of [[320, 568], [375, 667], [390, 844], [820, 1180], [1280, 800]]) { await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(80);
    const m = await page.evaluate(() => { const g = document.querySelector('#fggo').getBoundingClientRect(); return { wide: document.documentElement.scrollWidth > innerWidth, rack: innerWidth < 390 || document.querySelector('.fgrk').getBoundingClientRect().bottom <= g.top, go: g.bottom <= innerHeight && g.right <= innerWidth, out: [...document.querySelectorAll('.fg .t')].filter(t => { const a = t.getBoundingClientRect(), b = t.closest('.fgopp,.fgtab,.fgadv,.fgrk').getBoundingClientRect(); return a.right > b.right + 4; }).length, two: [...document.querySelectorAll('.fgbtn button:not([hidden])')].some(b => b.scrollWidth > b.clientWidth + 1) }; });
    ok(!m.wide && m.go && m.rack && !m.out && !m.two, `${w}x${h}: ${JSON.stringify(m)}`); await page.screenshot({ path: path.join(out, `fullgame-${w}-${browserName}.png`), fullPage: true }); }
  await page.evaluate(() => { ['Walter', 'Dottie', 'Murray'].forEach((n, i) => FG.seats[i + 1].name = n); pRender(); });
  ok(await page.evaluate(() => FGNAMES.length === 41 && FGNAMES.every(n => /<svg/.test(fgFace(n))) && new Set(FGNAMES.map(fgFace)).size === 41), 'a name has no face of its own'); ok((await page.$$('.fgopp .face svg')).length === 3, 'faces are missing');
  for (const w of [320, 375, 390, 820, 1100]) { await page.setViewportSize({ width: w, height: 844 }); await page.waitForTimeout(60); for (const set of [['Maverick', 'Whiplash', 'Ghostrider'], ['Walter', 'Dottie', 'Murray']]) { await page.evaluate(set => { set.forEach((n, i) => FG.seats[i + 1].name = n); pRender(); }, set); const cut = await page.$$eval('.fgopp', l => l.filter(c => { const b = c.getBoundingClientRect(), r = document.createRange(); r.selectNodeContents(c.querySelector('strong span')); return r.getBoundingClientRect().right > b.right - 3; }).length); ok(!cut, set + ': a name is cut off at ' + w); if (set[0] === 'Maverick') await page.screenshot({ path: path.join(out, `fullgame-long${w}-${browserName}.png`) }); } await page.screenshot({ path: path.join(out, `fullgame-names${w}-${browserName}.png`) }); }
  // the call row has the longest set of buttons
  await f.table({ turn: 2, last: 2, seats: [{ tiles: 'F F 5B 5B 5B J 5C 5C 5C 5D 5D 1B 8C' }, { tiles: junk }, {}, {}], disc: 'W N 1D 9B R 5D' }); await f.phase('ask');
  for (const w of [320, 375, 390, 430]) { await page.setViewportSize({ width: w, height: 700 }); await page.waitForTimeout(60); const bad = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth || [...document.querySelectorAll('.fgbtn button:not([hidden])')].some(b => b.scrollWidth > b.clientWidth + 1 || b.getBoundingClientRect().right > innerWidth)); ok(!bad, `call buttons do not fit at ${w}`); if (w === 320) await page.screenshot({ path: path.join(out, `fullgame-call320-${browserName}.png`) }); }
  await f.table({ turn: 0, seats: [{ exp: ['5D 5D 5D J'], tiles: 'F F 5B 5B 5B 5C 5C 5C 1B' }, {}, {}, {}], next: '3D' }); await f.phase('throw');
  await page.setViewportSize({ width: 390, height: 844 }); const T = () => page.$$eval('#fgrack .t', l => l.map(x => x.textContent)), b4 = await T();
  await page.locator('#fgrack').scrollIntoViewIfNeeded(); const a = await page.locator('#fgrack .t').first().boundingBox(), z = await page.locator('#fgrack .t').nth(3).boundingBox();
  await page.mouse.move(a.x + 15, a.y + 15); await page.mouse.down(); await page.mouse.move(z.x + 20, z.y + 20, { steps: 6 }); await page.mouse.up();
  ok((await T()).join() === [...b4.slice(1, 4), b4[0], ...b4.slice(4)].join(), 'drag did not move the tile'); ok(!(await page.$('#fgrack .sel, .pghost')), 'drag marked a tile');
  ok(!page.errors.length, page.errors.join()); await ctx.close();
});
await test('Full game: faces over the Charleston steps, the timer, and average times at the end', async () => {
  const f = await fullGame(), { page, ctx } = f; await page.click('#mprac');
  ok(!(await page.isChecked('#fgtime')), 'the timer does not start off');
  await page.click('#fgdeal'); const names = await page.evaluate(() => FG.names.slice());
  ok((await page.$$eval('.psteps li', l => l.map(x => x.querySelector('.nm').textContent + x.querySelector('.pl').textContent + x.querySelectorAll('svg').length).join())) === `${names[0]}Right1,${names[1]}Across1,${names[2]}Left1`, await page.textContent('.psteps'));
  ok(!(await page.$('.mk')), 'a clock shows with the timer off'); await page.click('#fgquit'); await page.click('#fgquit');
  await page.check('#fgtime'); await page.click('#fgdeal'); await page.waitForTimeout(1700);
  ok(/You 0:0[1-3]/.test(await page.textContent('#fgck')) && (await page.$$('.psteps .mk')).length === 3, 'the Charleston clock is not running');
  for (const w of [320, 390, 1100]) { await page.setViewportSize({ width: w, height: 844 }); const bad = await page.evaluate(() => { const was = FG.names; FG.names = ['Ghostrider', 'Whiplash', 'Maverick']; pRender(); const b = document.documentElement.scrollWidth > innerWidth || [...document.querySelectorAll('.psteps .nm')].some(e => e.scrollWidth > e.clientWidth); FG.names = was; pRender(); return b; }); ok(!bad, 'the faces do not fit at ' + w); await page.screenshot({ path: path.join(out, `timer-charleston${w}-${browserName}.png`) }); }
  // Help stops the clock
  const ck = () => page.evaluate(() => FG.ck); await page.click('#helpbtn'); await page.waitForTimeout(300); const c0 = await ck(); await page.waitForTimeout(700); ok(await ck() === c0, 'the clock runs behind Help'); await page.keyboard.press('Escape'); if (await page.isVisible('#helpdlg')) await page.evaluate(() => closeHelp());
  const pass = async () => { for (let i = 0; i < 3; i++) { const k = await page.$$eval('#prack .t', l => l.findIndex(x => !x.classList.contains('sel') && !/Joker/.test(x.textContent))); await page.locator('#prack .t').nth(k).click(); } await page.click('#ppass'); };
  await pass(); ok(await page.evaluate(() => FG.tt.p.length === 1 && FG.tt.p[0] > 1200 && FG.ck < 600), 'the first pass was not kept'); await pass(); await pass();
  ok(!(await page.$('#fgck')), 'the clock runs while you decide'); await page.click('#pstop'); await page.click('#ppass'); await page.waitForSelector('#fgrack');
  ok(await page.evaluate(() => FG.st === 'play' && FG.tt.p.length === 3), 'the pass times were lost');
  // a turn
  await f.table({ turn: 0, seats: [{ tiles: 'F F 5B 5B 5B J 5C 5C 5C 5D 5D 1B E' }, { tiles: junk }, { tiles: '1B 2B 4B 7B 8B 1C 3C 8C 9C 1D 4D N 0' }, { tiles: '1B 7B 9C 1D 2D 7D S W R 3C 2B 8D 6D' }], next: 'W', disc: 'W N' });
  await page.evaluate(() => { FG.tt = { p: [20000, 30000, 19000], t: [9000] }; FG.ck = 0; Object.assign(FGT, { draw: 60, throw: 850, claim: 60 }); }); await f.phase('throw'); await page.waitForTimeout(1700);
  ok(await page.isVisible('#fgck') && /You 0:0[1-3]/.test(await page.textContent('#fgck')), 'your clock is not running'); await f.pick('East'); await page.click('#fggo');
  ok(await page.isHidden('#fgck') && await page.evaluate(() => FG.tt.t.length === 2 && FG.tt.t[1] > 1000 && FG.tt.t[1] < 9000), 'your throw was not kept: ' + await page.evaluate(() => JSON.stringify(FG.tt)));
  await page.waitForFunction(() => FG.seats[1].ms > 0, null, { timeout: 8000 }); ok(await page.evaluate(() => FG.seats[1].ms > 600 && FG.seats[1].ms < 2500), 'a computer player took ' + await page.evaluate(() => FG.seats[1].ms));
  ok(/0:0[12]/.test(await page.textContent('.fgopps .fgopp:nth-child(3) .mk')), await page.textContent('.fgopps'));
  // averages at the end: yours only
  await f.table({ turn: 0, seats: [{ exp: ['5D 5D 5D J'], tiles: 'F F 5B 5B 5B 5C 5C 5C 1B' }, { exp: ['7D 7D 7D', '2B 2B 2B J', '9C 9C 9C 9C'] }, {}, { exp: ['4C 4C 4C J'] }], next: '3D', disc: 'W N 1D 9B R 9D 2D S 1C N 6B G 3D 1D W 8B E 2D 8C 6D 9B S 0 8B 1C 3B 3C 6C 7C 0 G' }); await f.phase('throw'); if (await page.textContent('#fghint') === 'Show hints') await page.click('#fghint');
  await page.evaluate(() => { ['Whiplash', 'Bubba', 'Ghostrider'].forEach((n, i) => { FG.seats[i + 1].name = n; FG.seats[i + 1].ms = 850; }); pRender(); });
  for (const [w, h] of [[320, 568], [375, 667], [390, 844], [700, 900], [820, 1180], [1000, 800], [1280, 800]]) { await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(80);
    const m = await page.evaluate(() => { const g = document.querySelector('#fggo').getBoundingClientRect(), hit = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1, box = e => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); };
      return { wide: document.documentElement.scrollWidth > innerWidth, go: g.bottom <= innerHeight, over: [...document.querySelectorAll('.fgopp')].some(c => hit(c.querySelector('.mk').getBoundingClientRect(), box(c.querySelector('strong span'))) || c.querySelector('.mk').getBoundingClientRect().right > c.getBoundingClientRect().right), mine: hit(document.querySelector('#fgck').getBoundingClientRect(), box(document.querySelector('#fgsay .l p'))) }; });
    await page.screenshot({ path: path.join(out, `timer-${w}-${browserName}.png`) }); ok(!m.wide && m.go && !m.over && !m.mine, `${w}x${h}: ${JSON.stringify(m)}`); }
  await page.evaluate(() => { FG.tt = { p: [20000, 30000, 19000], t: [9000, 15000, 18000] }; fgOver(null); }); const end = await page.textContent('.fgavg');
  ok(/14 seconds.*3 throws/.test(end) && /23 seconds.*3 passes/.test(end), end); await page.evaluate(() => { FG.tt.t = [70000]; pRender(); }); ok(/1:10.*1 throw$/.test(await page.textContent('.fgavg div')), await page.textContent('.fgavg div'));
  ok(await page.isChecked('#fgtime'), 'the switch is not on the end screen'); await page.uncheck('#fgtime'); await page.click('#fgagain'); ok(!(await page.$('.mk')) && await page.evaluate(() => !FG.tt), 'the timer did not turn off');
  ok(!page.errors.length, page.errors.join()); await ctx.close();
});
await test('no page errors', async () => { ok(!page.errors.length, page.errors.join(' | ')); });
await page.screenshot({ path: path.join(out, `app-${browserName}.png`), fullPage: true });
await ctx.close();

await test('starting settings in the card file reach a new player', async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await ctx.newPage(); page.errors = []; page.on('pageerror', e => page.errors.push(e.message));
  const card = JSON.parse(FIXTURE); card.settings = { preset: 'simple', need: true, conc: true, guru: true, pass3: false, safe: false, chance: false, pin: false, dead: false, call: false, jx: false, deal: false };
  await page.route('**/mahjong_hands.json', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(card) }));
  await page.route('**/fonts.g*/**', r => r.abort());
  await page.goto(APP); await page.waitForTimeout(1200);
  ok(!(await page.isVisible('.mode')), 'did not follow the card settings');
  await page.click('#setbtn'); await page.waitForSelector('#setdlg:not([hidden])');
  ok((await page.getAttribute('#psimple', 'aria-pressed')) === 'true', 'Simple not shown as chosen');
  const ver = await page.textContent('#setver');
  ok(/^Mahjong Hand Finder v\d+\.\d+ · 2026 card · build \d{8}-\d{4}$/.test(ver), 'version not shown in Settings: ' + ver);
  const help = await page.$$eval('#setdlg .helpgrid a', l => l.map(a => a.href));
  ok(help.length === 3 && help.every(h => h.startsWith('https://apexfoundryworks.com/mahjong/')), 'help links wrong: ' + help);
  await page.click('#shareapp'); await page.waitForTimeout(200);
  ok(/apexfoundryworks\.com\/mahjong|copied/.test(await page.textContent('#sharemsg')), 'Share the app gave no message');
  ok(!page.errors.length, page.errors.join(' | '));
  await ctx.close();
});

await test('Publish without a password uploads a plain card, and publishing locked again asks for the new password twice', async () => {
  const { webcrypto: c } = await import('node:crypto'); const b = x => Buffer.from(x).toString('base64');
  const salt = c.getRandomValues(new Uint8Array(16)), iv = c.getRandomValues(new Uint8Array(12));
  const base = await c.subtle.importKey('raw', Buffer.from('card-pass-1'), 'PBKDF2', false, ['deriveKey']);
  const key = await c.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 1000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  let repo = JSON.stringify({ locked: true, encrypted: { iter: 1000, salt: b(salt), iv: b(iv), data: b(await c.subtle.encrypt({ name: 'AES-GCM', iv }, key, Buffer.from(FIXTURE))) } });
  const puts = [];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await ctx.newPage(); page.errors = []; page.on('pageerror', e => page.errors.push(e.message));
  await page.route('**/fonts.g*/**', r => r.abort());
  await page.route('**/mahjong/mahjong_hands.json', r => r.fulfill({ contentType: 'application/json', body: FIXTURE }));
  await page.route('https://api.github.com/**', r => {
    const u = new URL(r.request().url()), m = r.request().method();
    if (m === 'PUT') { const body = JSON.parse(r.request().postData()); puts.push({ path: u.pathname, text: Buffer.from(body.content, 'base64').toString('utf8') });
      if (u.pathname.endsWith('/mahjong/mahjong_hands.json')) repo = puts.at(-1).text;
      return r.fulfill({ contentType: 'application/json', body: '{"content":{"sha":"new"}}' }); }
    if (u.pathname.endsWith('/mahjong/backups')) return r.fulfill({ contentType: 'application/json', body: '[]' });
    if (u.pathname.endsWith('/mahjong/mahjong_hands.json')) return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ sha: 'old', content: Buffer.from(repo).toString('base64') }) });
    return r.fulfill({ status: 404, body: '{}' });
  });
  await page.addInitScript(() => localStorage.setItem('mj.ghtoken', 'github_pat_' + 'x'.repeat(30)));
  await page.goto(APP); await page.waitForTimeout(1200);
  await page.click('#setbtn'); await page.click('#admsign');
  await page.fill('#lpw', 'admin123'); await page.fill('#lpw2', 'admin123'); await page.press('#lpw2', 'Enter');
  await page.waitForSelector('#setdlg:not([hidden])'); await page.click('#admtools'); await page.waitForTimeout(700);
  await page.click('#atab-publish');
  ok(await page.isVisible('#ghpw') && !(await page.isChecked('#ghopen')), 'Publish should start locked, with the password box');
  await page.click('.sw:has(#ghopen)');
  ok(await page.isHidden('#ghpw'), 'password box still shown without a password');
  const msg = () => page.textContent('#ghmsg');
  await page.click('#ghpub'); await page.waitForFunction(() => /Confirm publish/.test(document.querySelector('#ghpub').textContent));
  ok(/anyone with the link/.test(await msg()), 'no warning before publishing without a password: ' + await msg());
  await page.click('#ghpub'); await page.waitForFunction(() => /Published/.test(document.querySelector('#ghmsg').textContent));
  ok(/without a password/.test(await msg()), 'done message: ' + await msg());
  const main = puts.find(x => x.path.endsWith('/mahjong/mahjong_hands.json')), bk = puts.find(x => x.path.includes('/backups/'));
  ok(bk && JSON.parse(bk.text).encrypted, 'the locked file was not backed up first');
  const plain = JSON.parse(main.text);
  ok(!plain.encrypted && Array.isArray(plain.sections) && plain.sections.length, 'uploaded card is not plain');
  // lock it again: the file on GitHub has no password, so the new one is typed twice
  await page.click('.sw:has(#ghopen)');
  await page.fill('#ghpw', 'card-pass-2'); await page.click('#ghpub');
  await page.waitForFunction(() => !document.querySelector('#ghpw2row').hidden);
  ok(/no password now/.test(await msg()), 'did not ask to type the new password again: ' + await msg());
  await page.fill('#ghpw2', 'card-pass-2'); await page.click('#ghpub');
  await page.waitForFunction(() => /Confirm publish/.test(document.querySelector('#ghpub').textContent)); await page.click('#ghpub');
  await page.waitForFunction(() => /Published/.test(document.querySelector('#ghmsg').textContent));
  ok(JSON.parse(repo).encrypted, 'publishing with a password did not lock the card');
  ok(!page.errors.length, page.errors.join(' | '));
  await ctx.close();
});

await test('Ask for the password: off by default and stays signed in, even after a card update; on asks again', async () => {
  const { webcrypto: c } = await import('node:crypto'); const b = x => Buffer.from(x).toString('base64');
  const lock = async pw => { const salt = c.getRandomValues(new Uint8Array(16)), iv = c.getRandomValues(new Uint8Array(12));
    const base = await c.subtle.importKey('raw', Buffer.from(pw), 'PBKDF2', false, ['deriveKey']);
    const key = await c.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 1000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
    return JSON.stringify({ locked: true, encrypted: { iter: 1000, salt: b(salt), iv: b(iv), data: b(await c.subtle.encrypt({ name: 'AES-GCM', iv }, key, Buffer.from(FIXTURE))) } }); };
  let body = await lock('test-pass-1');
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await ctx.route('**/fonts.g*/**', r => r.abort());
  await ctx.route('**/mahjong_hands.json', r => r.fulfill({ contentType: 'application/json', body }));
  // a new tab has an empty session, like closing the app and opening it again
  const open = async () => { const p = await ctx.newPage(); await p.goto(APP); await p.waitForTimeout(900); return p; };
  const loaded = p => p.waitForFunction(() => /hands loaded/.test(document.querySelector('#cardmsg').textContent), null, { timeout: 5000 });
  const unlock = async (p, pw) => { await p.fill('#lpw', pw); await p.press('#lpw', 'Enter'); await loaded(p); };
  const flip = async p => { await p.click('#setbtn'); if (await p.isVisible('#admsign')) { await p.click('#admsign'); await p.fill('#lpw', 'admin123'); if (await p.isVisible('#lpw2')) await p.fill('#lpw2', 'admin123'); await p.press('#lpw', 'Enter'); await p.waitForSelector('#setdlg:not([hidden])'); }
    await p.click('.sw:has(#setlogin)'); await p.click('#setclose'); };
  // off by default: asks once, then stays signed in
  let p = await open(); ok(await p.isVisible('#lock'), 'a locked card did not ask the first time'); await unlock(p, 'test-pass-1'); await p.close();
  p = await open(); ok(!(await p.isVisible('#lock')), 'default (off): asked again'); await loaded(p); await p.close();
  body = await lock('test-pass-1');
  p = await open(); ok(!(await p.isVisible('#lock')), 'off: asked after a card update with the same password'); await loaded(p); await p.close();
  body = await lock('test-pass-2');
  p = await open(); ok(await p.isVisible('#lock'), 'a changed password did not ask'); await unlock(p, 'test-pass-2'); await p.close();
  // turned on: asks in every new session
  p = await open(); await loaded(p); await flip(p); await p.waitForTimeout(300); await p.close();
  p = await open(); ok(await p.isVisible('#lock'), 'turned on: did not ask'); await unlock(p, 'test-pass-2'); await p.close();
  p = await open(); ok(await p.isVisible('#lock'), 'on: a new session did not ask'); await unlock(p, 'test-pass-2');
  // turned off again: stays signed in
  await flip(p); await p.waitForTimeout(300); await p.close();
  p = await open(); ok(!(await p.isVisible('#lock')), 'turned back off: still asked'); await loaded(p);
  await ctx.close();
});

if (browserName === 'chromium') {
  await test('opens offline after one visit', async () => {
    const { ctx, page } = await fresh({ sw: true });
    await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(() => {});
    await page.reload(); await page.waitForTimeout(1000);
    await ctx.setOffline(true);
    const p2 = await ctx.newPage();
    await p2.goto(APP); await p2.waitForTimeout(1200);
    ok((await p2.title()).includes('Mahjong'), 'did not open offline');
    ok((await p2.$$eval('#picker .t', l => l.length)) > 30, 'picker missing offline');
    await ctx.close();
  });
}

await browser.close(); server.close();
console.log(`Mahjong Hand Finder smoke tests (${browserName})\n` + results.join('\n') + `\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
