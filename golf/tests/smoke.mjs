// Smoke tests for Golf Stats.
// Runs the real app at iPhone, iPad and Mac sizes (or Android phones and a tablet, ANDROID=1) and checks the main flows:
// adding a course, playing a round hole by hole, the scorecard and its totals,
// stats over time, export/import, sample rounds and printing. Also checks the
// golf math (GIR, scrambling, sand saves, handicap differential and index).
//
//   cd golf/tests && npm install && npx playwright install chromium
//   npm test                      (or: node smoke.mjs; BROWSER=webkit for Safari's engine)
//
// Screenshots go to golf/tests/out/.
import { chromium, webkit, devices } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');           // the golf/ folder
const out = path.join(here, 'out');
fs.mkdirSync(out, { recursive: true });

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
// Set by a test to act as if a file changed on the server: { 'how-to.html': body => newBody }
const serverEdit = {};
// The course list's Google Sheet: off in the tests (they never call the real one), or a stand-in's id.
let siteSheet = '';
// Made-up course maps, beside the real ones: Juniper Run with numbered holes, Little Nine without, Elk Bend's is missing.
const box = (x, y, w, h) => [x, y, x + w, y, x + w, y + h, x, y + h];
const madeMaps = {
  'gs-juniper-run': { v: 1, at: [39.76, -104.9], n: 'card', s: Array.from({ length: 18 }, (_, i) => [['f', box(i * 90, 60, 40, 260)], ['g', box(i * 90 + 8, 340, 24, 24)], ['t', box(i * 90 + 14, 0, 12, 12)], ['b', box(i * 90 + 42, 200, 10, 12)]]).flat().concat([['w', box(-80, 100, 50, 90)]]),
    h: Array.from({ length: 18 }, (_, i) => ({ g: [i * 90 + 20, 352], b: [i * 90 + 20, 6, i * 90 + 24, 200], t: { Blue: [i * 90 + 20, 6, i * 90 + 24, 200], 'Blue/White': [i * 90 + 20, 20] } })) },
  'gs-little-nine': { v: 1, p: 1, at: [39.7, -104.9], s: [['f', box(0, 0, 30, 200)], ['g', box(0, 210, 20, 20)]] },
};
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0].split('#')[0]);
  // The site's "‹ Apex apps" bar lives outside golf/.
  if (p === '/assets/back-to-apps.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(fs.readFileSync(path.join(root, '..', 'assets', 'back-to-apps.js'))); }
  if (!p.startsWith('/golf/')) { res.writeHead(404); return res.end(); }
  p = p.slice('/golf/'.length) || 'index.html';
  if (p === 'layouts/index.json') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ 'gs-juniper-run': 1, 'gs-little-nine': 0, 'gs-elk-bend': 1 })); }
  const made = /^layouts\/(.+)\.json$/.exec(p); if (made && madeMaps[made[1]]) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(madeMaps[made[1]])); }
  const f = path.join(root, p);
  if (!f.startsWith(root)) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (err, body) => {
    if (err) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
    if (p === 'golf.js') body = body.toString().replace(/const SITE_SHEET = '[^']*'/, `const SITE_SHEET = '${siteSheet}'`);
    const ed = serverEdit[p];
    res.end(ed ? ed(body.toString()) : body);
  });
});
await new Promise(r => server.listen(0, r));
const APP = `http://localhost:${server.address().port}/golf/`;

const ONLY = process.env.ONLY;
// ANDROID=1 runs the same checks as Chrome on Android instead: two phones (a common
// 360-wide one and a 412-wide Pixel) and a tablet, with each device's real user agent,
// touch and pixel density (Playwright's device list).
const ANDROID = !!process.env.ANDROID;
const MANIFEST = APP + 'manifest.webmanifest';
const DEVICES = ANDROID ? [
  { name: 'Android phone', ...devices['Galaxy S24'], phone: true },
  { name: 'Pixel', ...devices['Pixel 7'], phone: true },
  { name: 'Android tablet', ...devices['Galaxy Tab S9'] },
] : [
  { name: 'iPhone', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1, phone: true },
  { name: 'iPad', viewport: { width: 820, height: 1180 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 },
  { name: 'Mac', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
];
const BROWSER = process.env.BROWSER || 'chromium';
const browser = await (BROWSER === 'webkit' ? webkit : chromium).launch();
console.log(`Browser: ${BROWSER}`);

let passed = 0, failed = 0;
const results = [];
let current = null;
async function test(device, name, fn) {
  if (process.env.VERBOSE) console.log("…", device, name);
  try { await fn(); passed++; results.push(`  ✓ ${device}: ${name}`); }
  catch (e) { if (current) await current.screenshot({ path: path.join(out, `FAILED-${device}-${name.replace(/\W+/g, '-').slice(0, 40)}.png`) }).catch(() => {}); failed++; results.push(`  ✗ ${device}: ${name}\n      ${String(e && e.message || e).split("\n").slice(0, process.env.VERBOSE ? 30 : 1).join("\n      ")}`); }
}
function ok(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }

async function openApp(ctx, url = APP) {
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', e => page.errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') page.errors.push(m.text()); });
  await page.goto(url);
  await page.waitForFunction(() => window.golf && document.querySelector('#play').innerHTML.length > 0);
  return page;
}
const tap = (page, sel) => page.locator(sel).first().click();
// Click after scrolling the element to the middle (the bottom bar on phones can cover the very bottom).
const cc = async (page, sel) => { const l = page.locator(sel).first(); await l.evaluate(el => el.scrollIntoView({ block: 'center' })); await l.click(); };
const visible = (page, sel) => page.locator(sel).first().isVisible();

// Golf math, checked once (no browser layout needed).
{
  const ctx = await browser.newContext();
  const page = await openApp(ctx);
  await test('Math', 'GIR, scrambling, sand saves, putts per GIR', async () => {
    const s = await page.evaluate(() => golf.stats([
      { par: 4, strokes: 4, putts: 2, fw: 'hit', done: true },              // GIR, par
      { par: 4, strokes: 4, putts: 1, fw: 'left', sand: true, done: true }, // missed GIR, up and down from sand
      { par: 3, strokes: 4, putts: 3, fw: null, done: true },               // GIR (1 shot), 3-putt bogey
      { par: 5, strokes: 7, putts: 2, fw: 'short', pen: 1, done: true },    // missed GIR, double
      { par: 5, strokes: 4, putts: 1, fw: 'hit', done: true },              // GIR, birdie... 3 shots to green = par-2
      { par: 4, strokes: 9, putts: 2, done: false },                        // not entered: ignored
    ]));
    ok(s.n === 5 && s.strokes === 23 && s.par === 21 && s.toPar === 2, JSON.stringify(s));
    ok(s.gir === 3 && s.puttsGir === 6, 'gir ' + s.gir + ' puttsGir ' + s.puttsGir);
    ok(s.fwN === 4 && s.fwHit === 2 && s.fwL === 1 && s.fwS === 1, 'fairways');
    ok(s.scrN === 2 && s.scrY === 1, 'scrambling');
    ok(s.sandN === 1 && s.sandY === 1, 'sand');
    ok(s.pen === 1 && s.three === 1, 'pen/three');
    ok(s.dist.birdie === 1 && s.dist.par === 2 && s.dist.bogey === 1 && s.dist.dbl === 1, 'dist');
  });
  await test('Math', 'handicap differential and index (WHS)', async () => {
    const r = await page.evaluate(() => {
      const holes = Array.from({ length: 18 }, () => ({ par: 4, strokes: 5, putts: 2, done: true })); // 90
      const mk = (id, strokes) => ({ id, courseId: 'c', course: { name: 'T', rating: 70, slope: 130, size: 18 }, date: '2026-01-0' + id, finished: true, updated: 1,
        holes: holes.map((h, i) => ({ ...h, strokes: i === 0 ? strokes - 85 : 5 })) });
      const d = golf.differential(mk(1, 90));
      golf.db.rounds.push(mk(1, 90), mk(2, 95), mk(3, 85));
      const hi = golf.handicapIndex();
      golf.reset();
      return { d, hi };
    });
    ok(r.d === 17.4, 'differential ' + r.d);            // (90-70)*113/130 = 17.38
    ok(r.hi.n === 3 && r.hi.value === 11, 'index ' + JSON.stringify(r.hi)); // 3 rounds: lowest differential (85 → 13.0) minus 2
  });
  await test('Math', 'handicap: capped holes, 9-hole rounds, sample rounds left out', async () => {
    const x = await page.evaluate(() => {
      const mk = (id, first, n = 18, more = {}) => ({ id: 'r' + id, courseId: 'c', course: { name: 'T', rating: 70, slope: 130, size: 18 }, date: '2026-01-0' + id, finished: true, updated: 1,
        holes: Array.from({ length: n }, (_, i) => ({ n: i + 1, par: 4, hcp: i + 1, strokes: i ? 5 : first, putts: 2, done: true })), ...more });
      const load = (...rs) => { golf.reset(); golf.db.rounds.push(...rs); return rs.map(r => golf.differential(r)); };
      const out = {};
      out.noIndex = load(mk(1, 14));                                 // capped at par + 5 = 9 → 94
      out.nines = load(mk(1, 5, 9), mk(2, 5, 9)); out.ninesN = golf.handicapIndex().n;
      out.one = load(mk(1, 5, 9));
      out.full = load(mk(1, 5), mk(2, 10), mk(3, 0), mk(4, 12), mk(5, 5, 9)); out.hi = golf.handicapIndex();
      golf.db.rounds.push(mk(6, -20, 18, { sample: true })); out.hi2 = golf.handicapIndex();
      load(mk(1, 5, 18, { sample: true }), mk(2, 5, 18, { sample: true }), mk(3, 5, 18, { sample: true })); out.onlySample = golf.handicapIndex();
      golf.reset(); return out;
    });
    ok(x.noIndex[0] === 20.9, 'par + 5 before an index ' + x.noIndex);
    ok(x.nines[1] === 17.4 && x.ninesN === 1 && x.one[0] === null, 'two nines make one score ' + JSON.stringify([x.nines, x.one]));
    ok(x.full[3] === 19.1, 'net double bogey: 12 counts as 7 ' + x.full);         // index 11 → 11 strokes, 1 on hole 1
    ok(x.full[4] === 16.1, 'nine holes plus the expected nine ' + x.full);        // 8.69 + 0.52 × 12.0 + 1.2
    ok(x.hi.n === 5 && x.hi.value === 13 && !x.hi.sample && x.hi2.value === 13 && x.hi2.n === 5, 'samples left out ' + JSON.stringify([x.hi, x.hi2]));
    ok(x.onlySample.sample === true && x.onlySample.value === 15.4, 'samples alone still show ' + JSON.stringify(x.onlySample));
  });
  await test('Math', 'handicap strokes in skins, Nassau and the money', async () => {
    const x = await page.evaluate(() => {
      const mk = (mine, pat, n = 18, hole = {}) => ({ hcp: mine, players: [{ name: 'Pat', hcp: pat }], games: { skins: true, skinAmt: 1, nassau: true, nassauAmt: 5, strokes: true },
        holes: Array.from({ length: n }, (_, i) => ({ n: i + 1, par: 4, hcp: i + 1, strokes: 4, putts: 2, done: true, ps: [4], ...hole })) });
      const r = mk(10, 14), no = mk(10, undefined), noH = mk(10, 14, 18, { hcp: null });
      return { s: golf.skins(r), n: golf.nassau(r).map(s => s.winner), m: golf.settle(r), nine: golf.gameStrokes(mk(10, 15, 9)).give, plus: golf.gameStrokes(mk(-2, 3)).give,
        lots: golf.allot(r.holes, 20).slice(0, 3), back: golf.allot(r.holes, -2).slice(-3), no: [golf.gameStrokes(no).why, golf.settle(no)], noH: [golf.gameStrokes(noH).why, golf.settle(noH)] };
    });
    ok(x.s.won.join() === '0,4' && x.s.carry === 14, 'Pat wins the 4 hardest holes ' + JSON.stringify(x.s.won));
    ok(x.n.join() === '1,-1,1' && x.m.join() === '-14,14', 'Nassau and money ' + x.n + ' / ' + x.m);
    ok(x.nine.join() === '0,3' && x.plus.join() === '0,5', 'half on 9 holes, plus players ' + x.nine + ' / ' + x.plus);
    ok(x.lots.join() === '2,2,1' && x.back.join() === '0,-1,-1', 'allotment ' + x.lots + ' / ' + x.back);
    ok(/Pat/.test(x.no[0]) && x.no[1].join() === '0,0' && /hole handicaps/.test(x.noH[0]) && x.noH[1].join() === '0,0', 'gross when something is missing ' + JSON.stringify([x.no, x.noH]));
  });
  await test('Math', 'strokes gained: parts add up to the total, scaled to 18', async () => {
    const g = await page.evaluate(() => {
      const holes = [4, 4, 3, 5, 4, 4, 3, 4, 5].map((par, i) => ({ par, strokes: par + (i % 3 === 0 ? 1 : 0), putts: 2, fw: par > 3 ? (i % 2 ? 'hit' : 'left') : null, pen: i === 4 ? 1 : 0, done: true }));
      return [golf.strokesGained(holes, 'scratch'), golf.strokesGained(holes, 'bogey')];
    });
    for (const x of g) ok(Math.abs(x.tee + x.approach + x.short + x.putting - x.total) < 0.25, JSON.stringify(x));
    ok(g[0].total === -6 && g[1].total === 12, 'totals ' + g[0].total + ' ' + g[1].total); // +3 over 9 holes = +6 per 18
  });
  await test('Math', 'skins carry over on ties; Nassau front, back, overall; money', async () => {
    const x = await page.evaluate(() => {
      // You vs Pat: tie on 1 carries, you win 2 (2 skins), Pat wins 3, ties on 4-10 carry, Pat wins 11 (8 skins), 12-18 carry 7.
      const holes = Array.from({ length: 18 }, (_, i) => ({ n: i + 1, par: 4, strokes: i === 1 ? 3 : 4, putts: 2, done: true, ps: [i === 2 ? 3 : 4] }));
      holes[10].ps = [3]; // Pat wins hole 11 on the back nine
      const r = { players: [{ name: 'Pat' }], games: { skins: true, skinAmt: 1, nassau: true, nassauAmt: 5 }, holes };
      return { s: golf.skins(r), n: golf.nassau(r), m: golf.settle(r) };
    });
    ok(x.s.won[0] === 2 && x.s.won[1] === 9 && x.s.carry === 7, 'skins ' + JSON.stringify(x.s.won) + ' carry ' + x.s.carry);
    ok(x.n[0].winner === -1 && x.n[1].winner === 1 && x.n[2].winner === 1, 'nassau ' + x.n.map(s => s.winner)); // front tied, Pat wins back and overall
    ok(x.m[0] === -17 && x.m[1] === 17, 'money ' + x.m);
  });
  await test('Math', 'yards between GPS points and per-club stats', async () => {
    const x = await page.evaluate(() => {
      const y = golf.yardsBetween({ lat: 44.5, lng: -93.2 }, { lat: 44.5 + 0.002, lng: -93.2 }); // 0.002° of latitude ≈ 222.4 m ≈ 243 yds
      const cs = golf.clubStats([
        { par: 4, strokes: 4, putts: 2, done: true, fw: 'hit', tee: 'Driver', appr: '8i', shots: [{ club: 'Driver', yds: 240 }, { club: '8i', yds: 150 }] },
        { par: 4, strokes: 5, putts: 2, done: true, fw: 'left', tee: 'Driver', appr: '6i', shots: [{ club: 'Driver', yds: 260 }] },
        { par: 3, strokes: 3, putts: 2, done: true, fw: null, tee: '7i', shots: [] }]);
      return { y, cs };
    });
    ok(Math.abs(x.y - 243.2) < 1, 'yards ' + x.y);
    const d = x.cs.find(c => c.club === 'Driver'), i8 = x.cs.find(c => c.club === '8i'), i7 = x.cs.find(c => c.club === '7i');
    ok(d.avg === 250 && d.long === 260 && d.fwN === 2 && d.fwHit === 1 && d.miss === 'left', 'driver ' + JSON.stringify(d));
    ok(i8.appr === 1 && i8.gir === 1 && i7.appr === 1 && i7.gir === 1, 'approach clubs');
  });
  await test('Math', 'scorecard paste: labeled rows, split nines, totals skipped', async () => {
    const pc = await page.evaluate(() => golf.parseScorecard(`Hole 1 2 3 4 5 6 7 8 9 Out
Blue 402 365 158 512 388 371 166 420 530 3312
Par 4 4 3 5 4 4 3 4 5 36
Handicap 7 1 15 11 3 13 17 5 9
Hole 10 11 12 13 14 15 16 17 18 In Tot
Blue 380 410 172 545 395 360 150 415 505 3332 6644
Par 4 4 3 5 4 4 3 4 5 36 72
Handicap 8 2 16 12 4 14 18 6 10
Rating 71.2 / Slope 128`));
    ok(pc.par.length === 18 && pc.par.reduce((a, b) => a + b, 0) === 72, 'par ' + pc.par);
    ok(pc.yards.length === 18 && pc.yards[0] === 402 && pc.yards[17] === 505, 'yards ' + pc.yards);
    ok(pc.hcp.length === 18 && pc.hcp[1] === 1, 'hcp ' + pc.hcp);
    ok(pc.rating === 71.2 && pc.slope === 128, 'rating/slope');
    const bare = await page.evaluate(() => golf.parseScorecard('4 4 3 5 4 4 3 4 5'));
    ok(bare.par.length === 9, 'unlabeled par row');
  });
  await ctx.close();
}

for (const dev of DEVICES.filter(d => !ONLY || d.name === ONLY)) {
  const D = dev.name;
  const TEE = { latitude: 44.5, longitude: -93.2, accuracy: 4 };
  const ctx = await browser.newContext({ ...dev, acceptDownloads: true, geolocation: TEE, permissions: ['geolocation'] });
  const page = await openApp(ctx);
  current = page;
  const wide = dev.viewport.width >= 700;

  await test(D, 'opens on the start screen with no errors', async () => {
    ok(await page.evaluate(() => { const v = document.querySelector('#appVer'), r = v.getBoundingClientRect(), n = [...document.querySelectorAll('.top button')].filter(b => b.offsetWidth).map(b => b.getBoundingClientRect().left); return /^v\d+\.\d+$/.test(v.textContent) && r.width > 0 && r.right <= Math.min(innerWidth, ...n); }), 'version next to the name, clear of the buttons');
    ok(await page.locator('#play svg[aria-label^="A golf scorecard"]').count() === 1, 'Scorecard picture by default');
    ok(await page.getByText('Track every hole').isVisible(), 'start card');
    ok(!page.errors.length, page.errors.join('; '));
    await page.screenshot({ path: path.join(out, `${D}-1-start.png`) });
  });

  await test(D, 'copyright, Terms and Privacy sit at the bottom of every screen, clear of the tab bar', async () => {
    for (const v of ['summary', 'stats', 'rounds', 'courses', 'play']) {
      await page.locator(`[data-go=${v}]:visible`).first().click();
      const x = await page.evaluate(() => { scrollTo(0, document.documentElement.scrollHeight); const f = document.querySelector('.legal'), r = f.getBoundingClientRect(), b = document.querySelector('.bottom').getBoundingClientRect();
        return { text: f.textContent, links: [...f.querySelectorAll('a')].map(a => a.getAttribute('href')).join(), shown: r.height > 0 && r.bottom <= (b.height ? b.top : innerHeight) }; });
      ok(x.shown && x.text === '© 2026 Apex Foundry Works. All rights reserved. · Terms · Privacy' && x.links === '../terms/,../terms/#privacy', v + ' ' + JSON.stringify(x));
    }
    await page.evaluate(() => scrollTo(0, 0));
  });

  await test(D, '◀ Back (Android back button) closes the ⋯ menu, not the app', async () => {
    const url = page.url(), guarded = () => page.waitForFunction(() => !!(history.state && history.state.clsBack));
    await tap(page, '#menuBtn'); await guarded();
    await page.evaluate(() => history.back());
    await page.waitForFunction(() => !document.querySelector('#sheet'));
    ok(page.url() === url && await page.getByText('Track every hole').isVisible(), 'still in the app');
    // Closed with ✕ instead: the extra history entry comes off, so Back leaves the app as before.
    await tap(page, '#menuBtn'); await guarded();
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('#sheet') && !(history.state && history.state.clsBack));
    ok(!page.errors.length, page.errors.join('; '));
  });

  if (dev === DEVICES[0]) await test(D, 'can be installed on Android: manifest has 192 and 512 icons, a maskable icon, start page and id', async () => {
    const m = await page.evaluate(async u => { const r = await fetch(u); const j = await r.json();
      const img = async s => { const i = new Image(); i.src = new URL(s, u); await i.decode(); return i.naturalWidth + 'x' + i.naturalHeight; };
      return { ...j, real: await Promise.all(j.icons.map(i => img(i.src))) }; }, MANIFEST);
    const has = (sz, p) => m.icons.some((i, k) => i.sizes === sz && m.real[k] === sz && (i.purpose || 'any').split(' ').includes(p));
    ok(has('192x192', 'any') && has('512x512', 'any') && has('512x512', 'maskable'), JSON.stringify(m.icons) + m.real);
    ok(m.start_url && m.id && m.display === 'standalone' && (m.short_name || m.name), JSON.stringify(m));
  });

  await test(D, '💬 Ask a question answers from the guide', async () => {
    await tap(page, '#menuBtn'); await tap(page, '[data-act="ask"]');
    await page.waitForSelector('#askBody .hclog');
    await page.fill('#askBody form input', 'How do skins work?'); await page.press('#askBody form input', 'Enter');
    await page.waitForSelector('#askBody .msg.bot .ans');
    const a = await page.textContent('#askBody .msg.bot:last-child .ans');
    ok(/Skins/.test(a) && /ties/.test(a) && /skins and Nassau/.test(a), a);
    ok(/how-to\.html#playing-with-others-skins-and-nassau$/.test(await page.getAttribute('#askBody .msg.bot:last-child .ans a', 'href')), 'guide link');
    await page.fill('#askBody form input', 'banana smoothie recipe'); await page.press('#askBody form input', 'Enter');
    await page.waitForFunction(() => /couldn't find/.test(document.querySelector('#askBody .msg.bot:last-child').textContent));
    await page.screenshot({ path: path.join(out, `${D}-ask.png`) });
    await tap(page, '#sheet [data-act="close"]');
    ok(!page.errors.length, page.errors.join('; '));
  });

  await test(D, 'Settings: pick a start picture, kept after reload', async () => {
    await tap(page, '#menuBtn');
    await tap(page, '#sheet [data-act=settings]');
    ok(await page.locator('#sheet [data-act=setArt]').count() === 5, 'five pictures');
    await page.locator('#sheet [data-act=setArt][data-v="4"]').click();
    ok(await page.locator('#sheet [data-v="4"][aria-checked=true]').count() === 1, 'checked');
    await page.screenshot({ path: path.join(out, `${D}-1b-settings.png`) });
    await tap(page, '#sheet [data-act=closeSettings]');
    await page.reload();
    await page.waitForFunction(() => window.golf);
    ok(await page.locator('#play svg[aria-label^="Map of a golf hole"]').count() === 1, 'hole map on start screen');
  });

  await test(D, 'course quick fill: common layout and pasted scorecard', async () => {
    await page.locator('[data-go=courses]:visible').first().click();
    await tap(page, '#courses [data-act=newCourse]');
    await page.locator('#sheet [data-act=layout][data-v="Par 70"]').click();
    ok((await page.locator('#courseForm h3').textContent()).includes('par 70'), 'par 70 layout');
    await page.fill('#pasteCard', 'Par 4 4 3 5 4 4 3 4 5\nYards 400 380 150 520 410 390 160 420 530\nRating 35.6 Slope 121');
    await page.locator('#sheet [data-act=pasteFill]').click();
    ok((await page.locator('#courseForm h3').textContent()).includes('par 36'), '9 holes pasted');
    ok(await page.locator('#courseForm [data-h="3"][data-f=yards]').inputValue() === '520', 'yards filled');
    ok(await page.locator('#courseForm [data-k=slope]').inputValue() === '121', 'slope filled');
    await page.screenshot({ path: path.join(out, `${D}-2a-quickfill.png`) });
    await page.keyboard.press('Escape');
    await page.locator('[data-go=play]:visible').first().click();
  });

  await test(D, 'first round asks for a course, then tees off', async () => {
    await tap(page, '[data-act=newRound]');
    await page.waitForSelector('#sheet #fcList');                  // Find a course opens first
    await tap(page, '#sheet [data-act=newCourseFromFind]');
    await page.fill('[data-k=name]', 'Maple Ridge');
    ok(JSON.stringify(await page.locator('[data-k=tees] option').allTextContents()) === JSON.stringify(['Black', 'Blue', 'Gold', 'Copper', 'White', 'Red', 'Silver', 'Bronze', 'Green']), 'tees list');
    await page.selectOption('[data-k=tees]', 'Blue');
    await page.fill('[data-k=rating]', '71.2');
    await page.fill('[data-k=slope]', '128');
    await page.fill('[data-h="0"][data-f=yards]', '402');
    await page.screenshot({ path: path.join(out, `${D}-2-course.png`) });
    await tap(page, '[data-act=saveCourse]');
    await page.waitForSelector('.srtee[aria-pressed=true]');         // the course just added, with its tees picked
    ok(await page.locator('#srPick h2').textContent() === 'Maple Ridge' && await page.locator('#srFoot .btn').textContent() === 'Tee off from Blue →', 'course and tees are picked');
    ok(await page.locator('.srl').isVisible() === page.viewportSize().width >= 900, 'courses and tees side by side only on a wide screen');
    await page.locator('#srMore summary').click();
    await page.fill('[data-pname="0"]', 'Pat');
    await page.locator('[data-game=skins]').check();
    await page.fill('[data-amt=skinAmt]', '2');
    ok(/^Today · With Pat/.test(await page.locator('#srSum').textContent()), 'summary line');
    await page.screenshot({ path: path.join(out, `${D}-2b-start-round.png`) });
    await tap(page, '[data-act=startRound]');
    await page.waitForSelector('.holecard');
    ok((await page.locator('.roundnav .mid b').textContent()).includes('Hole 1'), 'hole 1');
    ok(await page.evaluate(() => golf.db.courses.length === 1 && golf.db.rounds.length === 1), 'saved');
    ok(await page.evaluate(() => golf.db.courses[0].tees === 'Blue'), 'tees saved');
    ok(!(await page.locator('#play .holepic').count()), 'no hole picture');
    const r = await page.evaluate(() => golf.db.rounds[0]);
    ok(r.players.length === 1 && r.players[0].name === 'Pat' && r.games.skins && r.games.skinAmt === 2 && !r.games.nassau, 'players and games saved ' + JSON.stringify([r.players, r.games]));
    ok(r.holes.every(h => h.ps.length === 1 && h.ps[0] === h.par), 'partner starts at par');
    await page.locator('[data-act=pstroke][data-p="0"][data-d="1"]').click();
    ok(await page.evaluate(() => golf.db.rounds[0].holes[0].ps[0] === 5), 'partner + works');
  });

  await test(D, 'clubs and Mark ball: GPS measures the drive', async () => {
    await page.locator('#play [data-act=teeClub][data-v=Driver]').click();
    ok(await page.evaluate(() => golf.db.rounds[0].holes[0].tee === 'Driver'), 'tee club saved');
    await page.waitForFunction(() => /GPS ready/.test(document.querySelector('#shotPanel .gps').textContent), null, { timeout: 5000 });
    await page.locator('#play [data-act=markBall]').click();
    ok(await page.evaluate(() => !!golf.db.rounds[0].gpsFrom), 'start marked');
    await ctx.setGeolocation({ latitude: 44.5 + 250 / 1.0936133 / 111195, longitude: -93.2, accuracy: 4 }); // 250 yds north
    await page.waitForTimeout(400);
    await page.locator('#play [data-act=markBall]').click();
    const sh = await page.evaluate(() => golf.db.rounds[0].holes[0].shots);
    ok(sh && sh.length === 1 && Math.abs(sh[0].yds - 250) <= 2 && sh[0].club === 'Driver', 'shot ' + JSON.stringify(sh));
    ok(/250 yds/.test(await page.locator('#shotPanel .shotlist').textContent()), 'shot shown');
    await page.screenshot({ path: path.join(out, `${D}-3a-markball.png`) });
    await page.locator('#play [data-act=cancelMark]').click();
    await ctx.setGeolocation(TEE);
  });

  await test(D, 'my bag: only bag clubs show, and the picked club sits in the middle', async () => {
    const mid = sel => page.evaluate(s => { const row = document.querySelector(s), b = row.querySelector('[data-mid]'); const a = row.getBoundingClientRect(), c = b.getBoundingClientRect(); return Math.abs((c.left + c.width / 2) - (a.left + a.width / 2)); }, sel);
    await page.waitForTimeout(500);
    ok(await mid('#play .clubs.pick[aria-label="Club off the tee"]') < 3, 'Driver centered off the tee');
    await page.locator('#play .bagedit').first().click();
    ok(/Set up my bag|My bag/.test(await page.locator('#sheet h2').textContent()), 'bag sheet opens');
    await page.locator('#sheet [data-act=bagClub][data-v="3W"]').click();
    await page.locator('#sheet [data-act=bagClub][data-v="3H"]').click();
    await page.locator('#sheet [data-act=bagClub][data-v="56°"]').click();
    ok(/14/.test(await page.locator('#sheet .bagcount').textContent()), 'count updates');
    await page.screenshot({ path: path.join(out, `${D}-3b-bag.png`) });
    await page.locator('#sheet [data-act=closeBag]').click();
    const tee = await page.locator('#play .clubs.pick[aria-label="Club off the tee"] button').allTextContents();
    ok(!tee.includes('3W') && tee.includes('3H') && tee.includes('56°') && !tee.includes('2i'), 'picker shows only bag clubs ' + tee.join(','));
    await page.locator('#play [data-act=teeClub][data-v="7i"]').click();
    await page.waitForTimeout(700);
    ok(await mid('#play .clubs.pick[aria-label="Club off the tee"]') < 3, '7i glides to the middle');
    await page.screenshot({ path: path.join(out, `${D}-3c-centered.png`) });
    await page.locator('#play [data-act=teeClub][data-v="Driver"]').click();
    await page.evaluate(() => { golf.settings.bag = null; localStorage.setItem('clsGolf.settings', JSON.stringify(golf.settings)); });
  });

  await test(D, 'hole 1: bogey, missed left, two putts, GIR worked out', async () => {
    await tap(page, '[data-act=strokes][data-d="1"]');
    await tap(page, '[data-act=fw][data-v=left]');
    if (!wide) { ok(!(await visible(page, '.s2')), 'one step at a time on phones'); await tap(page, '[data-act=step2]'); }
    else ok(await visible(page, '.s2') && await visible(page, '.s3'), 'three cards side by side');
    await page.screenshot({ path: path.join(out, `${D}-3-hole.png`) });
    await tap(page, '[data-act=putts][data-v="2"]');
    ok((await page.locator('.gir').textContent()).includes('No'), 'GIR no (3 shots to the green on a par 4)');
    ok((await page.locator('.sofar').textContent()).includes('Missed left'), 'so far');
    await page.screenshot({ path: path.join(out, `${D}-4-putts.png`) });
    await tap(page, '[data-act=next]');
    const h = await page.evaluate(() => golf.db.rounds[0].holes[0]);
    ok(h.strokes === 5 && h.putts === 2 && h.fw === 'left' && h.done, JSON.stringify(h));
    ok((await page.locator('.roundnav .mid b').textContent()).includes('Hole 2'), 'moved to hole 2');
  });

  await test(D, 'round bar stays pinned at the top with Back and Next', async () => {
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(100);
    const box = await page.locator('#play .pinned').boundingBox();
    const top = await page.evaluate(() => document.querySelector('.top').getBoundingClientRect().bottom);
    ok(box.y >= top - 2 && box.y <= top + 30, `bar at ${Math.round(box.y)}, header ends at ${Math.round(top)}`);
    ok(await page.locator('#play .pinned [data-act=next]:visible, #play .pinned [data-act=step2]:visible').count() === 1, 'one Next button visible');
    ok(!(await page.locator('#play .navbtns').count()), 'no buttons left at the bottom');
    for (const w of [320, 375, dev.viewport.width]) {   // 320 = iPhone with Display Zoom (larger text)
      await page.setViewportSize({ width: w, height: dev.viewport.height });
      const gap = await page.evaluate(() => { const t = document.querySelector('.roundnav .mid b').getBoundingClientRect(); const n = [...document.querySelectorAll('.roundnav .btn.pri')].find(b => b.offsetParent).getBoundingClientRect(); return n.left - t.right; });
      ok(gap >= 0, `title runs under the Next button by ${-gap}px at ${w}px wide`);
    }
    await page.setViewportSize(dev.viewport);
    await page.evaluate(() => scrollTo(0, 0));
  });

  await test(D, 'putts can never be more than strokes minus one; par 3 hides fairway', async () => {
    await page.evaluate(() => { const r = golf.db.rounds[0]; });
    await page.locator('.holedots button').nth(2).click();          // hole 3 is a par 3
    ok(await page.locator('.par3note').isVisible(), 'par 3 note');
    ok(!(await page.locator('[data-act=fw]').count()), 'no fairway buttons on a par 3');
    for (let i = 0; i < 2; i++) await tap(page, '[data-act=strokes][data-d="-1"]'); // 1 = ace
    if (!wide) await tap(page, '[data-act=step2]');
    ok(await page.locator('[data-act=putts][data-v="1"]').isDisabled(), '1 putt disabled on an ace');
    const h = await page.evaluate(() => golf.db.rounds[0].holes[2]);
    ok(h.strokes === 1 && h.putts === 0, JSON.stringify(h));
    await page.locator('.holedots button').nth(1).click();
  });

  await test(D, 'plays the rest of the round and finishes', async () => {
    for (let i = 1; i < 18; i++) {
      if (i === 15) {
        const vis = await page.evaluate(() => { const s = document.querySelector('.holedots'), c = s.querySelector('.cur'); const a = s.getBoundingClientRect(), b = c.getBoundingClientRect(); return b.left >= a.left - 1 && b.right <= a.right + 1; });
        ok(vis, 'current hole visible in the hole strip');
      }
      if (!wide && await visible(page, '[data-act=step2]')) await tap(page, '[data-act=step2]');
      await tap(page, '[data-act=next]');
    }
    await page.waitForSelector('#summary.on table.sc');
    const r = await page.evaluate(() => golf.db.rounds[0]);
    ok(r.finished && r.holes.every(h => h.done), 'all holes done');
    const total = r.holes.reduce((a, h) => a + h.strokes, 0);
    ok(total === 72 + 1 - 2, 'total ' + total);          // bogey on 1, ace on a par 3
    ok((await page.locator('#summary .scorebox').textContent()).includes(String(total)), 'score shown');
    const card = await page.locator('#summary .card').nth(1).textContent();
    ok(/GIR\s*\d+ \/ 18 · \d+%/.test(card) && /Fairways hit\s*\d+ \/ \d+ · \d+%/.test(card), 'GIR and fairway percentages');
    ok(await page.locator('.sv.bogey').count() >= 1 && await page.locator('.sv.eagle').count() >= 1, 'colored scores');
    await page.screenshot({ path: path.join(out, `${D}-5-scorecard.png`), fullPage: true });
  });

  await test(D, 'tapping a hole on the scorecard reopens it for editing', async () => {
    await page.locator('table.sc [data-act=openHole]').nth(4).click();
    await page.waitForSelector('#play.on .holecard');
    ok((await page.locator('.roundnav .mid b').textContent()).includes('Hole 5'), 'hole 5');
    await tap(page, '[data-act=strokes][data-d="1"]');
    await page.locator('[data-go=summary]:visible').first().click();
    ok(await page.locator('#summary .scpend').isVisible(), 'open round: card says fairway, GIR and putts fill in at the finish');
    ok(await page.locator('#summary .scA tr.ann .gd, #summary .scA tr.ann .gn').count() === 0, 'open round: no GIR marks yet');
    await tap(page, '[data-act=finish]');
    ok(await page.locator('#summary .scA tr.ann .gd, #summary .scA tr.ann .gn').count() === 18, 'finished: a GIR mark per hole');
    const r = await page.evaluate(() => golf.db.rounds[0]);
    ok(r.finished && r.holes[4].strokes === r.holes[4].par + 1, 'edited');
  });

  await test(D, 'sample rounds fill the stats screen with charts', async () => {
    await tap(page, '#menuBtn');
    await tap(page, '#sheet [data-act=sample]');
    await page.waitForSelector('#stats.on .tiles');
    ok(await page.locator('#stats .chart svg').count() >= 3, 'charts');
    ok(await page.locator('.tile').count() === 8, 'tiles');
    await page.selectOption('[data-act=statCourse]', 'sample-course');
    ok(await page.getByText('Average to par, hole by hole').isVisible(), 'hole by hole');
    const hi = await page.locator('.tile').nth(1).textContent();
    ok(/\d/.test(hi), 'handicap estimate ' + hi);
    const clubs = page.locator('#stats .clubscard');
    ok(await clubs.count() === 1 && /Driver/.test(await clubs.textContent()), 'clubs card on stats');
    await page.screenshot({ path: path.join(out, `${D}-6-stats.png`), fullPage: true });
  });

  await test(D, 'goals: turn one on in Settings, see ✓/✗ on round cards and the scorecard', async () => {
    await tap(page, '#menuBtn'); await tap(page, '#sheet [data-act=settings]');
    await page.check('#sheet [data-goal=score]');
    for (let i = 0; i < 2; i++) await page.locator('#sheet [data-act=goalT][data-k=score][data-d="1"]').click();
    ok((await page.locator('#sheet .goalrow').first().textContent()).includes('Score under 92'), 'target changed');
    await tap(page, '#sheet [data-act=closeSettings]');
    const gr = await page.evaluate(() => golf.goalResults(golf.stats(golf.db.rounds.find(r => r.sample).holes)).map(x => x.g.k));
    ok(gr.includes('score') && gr.includes('putts'), 'score and putts goals on: ' + gr);
    await page.locator('[data-go=rounds]:visible').first().click();
    ok(await page.locator('#rounds .rcard .goal').count() >= 2, 'goal chips on cards');
    await page.locator('#rounds .rcard').first().click();
    ok(await page.getByText('Your goals').first().isVisible(), 'goals card on scorecard');
  });

  await test(D, 'scorecard styles: Classic, Hole by hole and Picture, remembered', async () => {
    ok(await page.locator('#summary .grid3 .scA').count() === 1, 'Classic is the default');
    ok(await page.locator('#summary .scA tr.ann .fw').count() >= 1, 'fairway marks on a finished round');
    await page.locator('#summary .cardstyle [data-act=setCard][data-v=list]').click();
    ok(await page.locator('#summary .scB td.n').count() === 18 && await page.locator('#summary .scB svg.fwi').count() >= 1, 'a row per hole with fairway pictures');
    await page.screenshot({ path: path.join(out, `${D}-5b-card-list.png`), fullPage: true });
    await page.locator('#summary .cardstyle [data-act=setCard][data-v=picture]').click();
    ok(await page.locator('#summary .scC .tile').count() === 18 && await page.locator('#summary .scC .tile svg.gri').count() === 18, 'a tile per hole with a green');
    await page.screenshot({ path: path.join(out, `${D}-5c-card-picture.png`), fullPage: true });
    ok(await page.evaluate(() => JSON.parse(localStorage.getItem('clsGolf.settings')).card) === 'picture', 'saved in settings');
    await tap(page, '#menuBtn'); await tap(page, '#sheet [data-act=settings]');
    ok(await page.locator('#sheet [data-act=setCard][data-v=picture][aria-checked=true]').count() === 1, 'Settings shows the style');
    await page.locator('#sheet [data-act=setCard][data-v=classic]').click();
    await tap(page, '#sheet [data-act=closeSettings]');
    ok(await page.locator('#summary .grid3 .scA').count() === 1, 'back to Classic');
  });

  await test(D, 'share image: draws the round card and offers save', async () => {
    await page.locator('#summary [data-act=share]').click();
    await page.waitForSelector('#sheet img.sharepreview');
    const w = await page.locator('#sheet img.sharepreview').evaluate(i => i.naturalWidth);
    ok(w === 1080, 'image width ' + w);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#sheet [data-act=saveShare]').click()]);
    ok(/\.png$/.test(dl.suggestedFilename()), dl.suggestedFilename());
    await page.keyboard.press('Escape');
  });

  await test(D, 'email round: PDF, choices, sharing and the fallback', async () => {
    const pdfOf = async () => { const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#sheet [data-act=emSave]').click()]); ok(/^golf-[\d-]+\.pdf$/.test(dl.suggestedFilename()), dl.suggestedFilename()); return fs.readFileSync(await dl.path(), 'latin1'); };
    // A browser that shares files: the share call gets the PDF, a subject and the text.
    await page.evaluate(() => { window.shared = null; Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true }); Object.defineProperty(navigator, 'share', { configurable: true, value: async x => { window.shared = { title: x.title, text: x.text, name: x.files[0].name, type: x.files[0].type, size: x.files[0].size }; } }); });
    await page.locator('#summary [data-act=emailRound]').click();
    ok(await page.locator('#emPage').evaluate(c => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 60 && d[i + 1] > 80) n++; return n > 5000; }), 'the preview is drawn');
    await page.screenshot({ path: path.join(out, `${D}-5d-email.png`) });
    await page.locator('#sheet [data-act=emSend]').click();
    const s = await page.evaluate(() => window.shared);
    ok(s && s.type === 'application/pdf' && s.size > 3000 && /: \d+/.test(s.title) && /Putts: \d+/.test(s.text), JSON.stringify(s));
    const both = await pdfOf();
    fs.writeFileSync(path.join(out, `${D}-round.pdf`), both, 'latin1');
    ok(both.startsWith('%PDF-1.4') && both.includes('(SCORECARD)') && both.includes('(Round stats)'), 'scorecard and stats');
    const at = +/startxref\n(\d+)/.exec(both)[1]; ok(both.slice(at, at + 4) === 'xref', 'xref offset');
    [...both.slice(at).matchAll(/(\d{10}) 00000 n/g)].forEach((m, i) => ok(both.startsWith(`${i + 1} 0 obj`, +m[1]), 'object ' + (i + 1)));
    await page.locator('#sheet .emwhat label', { hasText: 'Scorecard only' }).click();
    const card = await pdfOf(); ok(card.includes('(SCORECARD)') && !card.includes('(Round stats)'), 'scorecard only');
    ok(!/Putts/.test(await page.textContent('#emText')), 'no stats in the message');
    await page.locator('#sheet .emwhat label', { hasText: 'Stats only' }).click();
    const st = await pdfOf(); ok(!st.includes('(SCORECARD)') && st.includes('(Round stats)'), 'stats only');
    // The fullest page, a group of four with long and non-Western names, still fits above the footer.
    const fits = await page.evaluate(() => { const holes = Array.from({ length: 18 }, (_, i) => ({ n: i + 1, par: 4, yards: 400, hcp: i + 1, done: true, strokes: 5, putts: 2, fw: 'hit', gir: false, ps: [4, 3, 7] }));
      const d = { course: 'A very long golf course name that goes on and on – Championship (North)', sub: 'x', date: 'x', tee: 'Blue/White', teeColors: ['#2c5f8a', '#ffffff'], player: 'Zoë (the \\ one)', others: ['Łukasz', '山田', 'Bartholomew-Alexander'], fin: true, parts: { card: true, stats: true }, holes, st: golf.stats(holes) };
      const p = GolfPdf.page(d); GolfPdf.pdf(d); return { bottom: p.bottom, side: Math.max(...p.ops.filter(o => o.k === 't').map(o => o.x + o.w)), nan: p.ops.some(o => Object.values(o).some(v => typeof v === 'number' && !Number.isFinite(v))) }; });
    ok(fits.bottom < 750 && fits.side <= 577 && !fits.nan, JSON.stringify(fits));
    await page.keyboard.press('Escape');
    // A browser that can't: an email draft without the file, and the sheet says so.
    await page.evaluate(() => Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => false }));
    await page.locator('#summary [data-act=emailRound]').click();
    ok(/attach the file you saved/.test(await page.textContent('#sheet')) && await page.locator('#sheet [data-act=emSend]').textContent() === 'Open email', 'Firefox steps');
    await page.evaluate(() => { delete navigator.share; delete navigator.canShare; });
    await page.keyboard.press('Escape');
  });

  await test(D, 'strokes gained card on stats with scratch/bogey switch', async () => {
    await page.locator('[data-go=stats]:visible').first().click();
    const card = page.locator('#stats .card', { hasText: 'Where your strokes go' });
    ok(await card.locator('.sgrow').count() === 5, 'four parts and total');
    await card.locator('[data-act=sgBase][data-v=bogey]').click();
    ok(await page.evaluate(() => golf.settings.sgBase === 'bogey'), 'saved');
    ok(await page.locator('#stats [data-act=sgBase][data-v=bogey][aria-pressed=true]').count() === 1, 'pressed');
  });

  await test(D, 'playing partners: leaderboard, skins, Nassau and money on the scorecard', async () => {
    await page.locator('[data-go=rounds]:visible').first().click();
    await page.locator('#rounds .rcard', { hasText: 'With Alex, Sam, Jordan' }).click();
    await page.waitForSelector('#summary .gamescard');
    const card = page.locator('#summary .gamescard');
    ok(await card.locator('.skinstrip span').count() === 18, 'a skins cell per hole');
    ok(/Front 9[\s\S]*Back 9[\s\S]*Overall/.test(await card.textContent()), 'three Nassau bets');
    ok(await page.locator('#summary table.sc tr.pscrow').count() === 6, 'a scorecard row per partner on both nines');
    const net = await page.evaluate(() => golf.settle(golf.db.rounds.find(r => r.id === 'sample-7')));
    ok(Math.abs(net.reduce((a, b) => a + b, 0)) < 0.001, 'money adds to zero ' + net);
    await page.screenshot({ path: path.join(out, `${D}-6b-group.png`), fullPage: true });
    // Edit players: remove Jordan, keep Alex's scores.
    const before = await page.evaluate(() => golf.db.rounds.find(r => r.id === 'sample-7').holes.map(h => h.ps[0]).join());
    await page.locator('#summary [data-act=editPlayers]').first().click();
    await page.fill('[data-pname="2"]', '');
    await page.locator('#sheet [data-act=savePlayers]').click();
    const after = await page.evaluate(() => { const r = golf.db.rounds.find(r => r.id === 'sample-7'); return { n: r.players.length, a: r.holes.map(h => h.ps[0]).join(), len: r.holes[0].ps.length }; });
    ok(after.n === 2 && after.len === 2 && after.a === before, 'Jordan removed, Alex kept ' + JSON.stringify(after));
  });

  await test(D, 'handicap strokes: typed in Players and games, shown on the card and the hole, remembered', async () => {
    await page.locator('#summary [data-act=editPlayers]').first().click();
    ok(!(await page.locator('[data-phcp="1"]').isVisible()), 'handicap boxes hidden until asked for');
    await page.locator('[data-game=strokes]').check();
    await page.fill('[data-phcp="0"]', '8'); await page.fill('[data-phcp="1"]', '12'); await page.fill('[data-phcp="2"]', '+1');
    const [nm, hc] = [await page.locator('[data-pname="0"]').boundingBox(), await page.locator('[data-phcp="0"]').boundingBox()];
    ok(nm.width >= 150 && hc.width >= 44, `boxes fit: name ${nm.width}, handicap ${hc.width}`);
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no sideways scroll');
    await page.screenshot({ path: path.join(out, `${D}-6c-strokes-form.png`) });
    await page.locator('#sheet [data-act=savePlayers]').click();
    const r = await page.evaluate(() => { const r = golf.db.rounds.find(r => r.id === 'sample-7'); return { me: r.hcp, ps: r.players, g: golf.gameStrokes(r).give, net: golf.settle(r) }; });
    ok(r.me === 8 && r.ps[0].hcp === 12 && r.ps[1].hcp === -1 && r.g.join() === '9,13,0', 'saved ' + JSON.stringify(r));
    ok(Math.abs(r.net.reduce((a, b) => a + b, 0)) < 0.001, 'money adds to zero ' + r.net);
    const t = await page.locator('#summary .gamescard').textContent();
    ok(/Handicap strokes/.test(t) && / net /.test(t) && /net scores/.test(t), t);
    await page.screenshot({ path: path.join(out, `${D}-6d-strokes-card.png`), fullPage: true });
    await page.evaluate(() => { const r = golf.db.rounds.find(r => r.id === 'sample-7'); r.finished = false; r.cur = r.holes.findIndex(h => h.hcp === 1); golf.db.active = r.id; });
    await page.locator('[data-go=play]:visible').first().click();
    ok(/Strokes here: .*You.* 1, .*Alex.* 1/.test(await page.locator('#play .holestrokes').textContent()), 'strokes on the hole screen');
    await page.screenshot({ path: path.join(out, `${D}-6e-strokes-hole.png`) });
    await page.evaluate(() => { const r = golf.db.rounds.find(r => r.id === 'sample-7'); r.finished = true; golf.db.active = null; });
    // A new round: Alex's handicap comes back with the name.
    await page.locator('[data-go=rounds]:visible').first().click();
    await page.locator('[data-act=newRound]:visible').first().click();
    await page.locator('#srList .clpick').first().click();
    await page.locator('#srMore summary').click();
    await page.locator('[data-game=strokes]').check();
    await page.fill('[data-pname="0"]', 'alex'); await page.locator('[data-pname="1"]').click();
    ok(await page.inputValue('[data-phcp="1"]') === '12', 'handicap remembered');
    if (await visible(page, '.srback')) await tap(page, '.srback');
    await page.locator('#sheet [data-act=close]').first().click();
  });

  await test(D, 'export then import restores everything', async () => {
    await tap(page, '#menuBtn');
    const [dl] = await Promise.all([page.waitForEvent('download'), tap(page, '[data-act=export]')]);
    const f = path.join(out, `${D}-backup.json`);
    await dl.saveAs(f);
    const data = JSON.parse(fs.readFileSync(f, 'utf8'));
    ok(data.app === 'centerline-golf' && data.rounds.length === 9 && data.courses.length === 2, 'backup contents');
    await page.evaluate(() => golf.reset());
    await page.setInputFiles('#importFile', f);
    await page.waitForFunction(() => golf.db.rounds.length === 9);
    ok(await page.evaluate(() => golf.db.courses.length === 2), 'courses back');
  });

  await test(D, 'rounds list, courses list and print layout', async () => {
    await page.locator('[data-go=rounds]:visible').first().click();
    ok(await page.locator('#rounds .rcard').count() === 9, 'rounds listed');
    ok(/FW/.test(await page.locator('#rounds .rcard').first().textContent()), 'round card tiles');
    await page.screenshot({ path: path.join(out, `${D}-7-rounds.png`) });
    await page.locator('#rounds .rcard').first().click();
    await page.waitForSelector('#summary.on');
    await page.emulateMedia({ media: 'print' });
    ok(await page.locator('#summary table.sc').first().isVisible(), 'scorecard prints');
    ok(!(await page.locator('.top').isVisible()), 'toolbar hidden in print');
    if (D === 'Mac') await page.pdf?.({ path: path.join(out, 'scorecard.pdf') }).catch(() => {});
    await page.emulateMedia({ media: 'screen' });
    await page.locator('[data-go=courses]:visible').first().click();
    ok(await page.locator('#courses .item').count() === 2, 'courses listed');
    ok(!page.errors.length, page.errors.join('; '));
  });

  await test(D, '⋯ menu: grouped into This round, Your app and Backup', async () => {
    await page.locator('[data-go=rounds]:visible').first().click();
    await page.locator('#rounds .rcard').first().click();
    await tap(page, '#menuBtn');
    const groups = await page.locator('#sheet .mgt').allTextContents();
    ok(JSON.stringify(groups) === JSON.stringify(['This round', 'Your app', 'Backup']), 'groups ' + groups);
    for (const a of ['emailRound', 'share', 'printFromMenu', 'editPlayers', 'settings', 'howto', 'export', 'import']) ok(await page.locator(`#sheet .mrow[data-act=${a}]`).count() === 1, 'row ' + a);
    await page.screenshot({ path: path.join(out, `${D}-8-menu.png`) });
    await page.locator('#sheet [data-act=editPlayers]').click();
    ok(await page.locator('#sheet [data-act=savePlayers]').count() === 1, 'Players and games opens from the menu');
    await page.keyboard.press('Escape');
    await page.locator('[data-go=play]:visible').first().click();
    await tap(page, '#menuBtn');
    ok(await page.locator('#sheet .mgt').count() === 3, 'This round shows the last round viewed');
    await tap(page, '#sheet [data-act=close]');
  });

  await test(D, 'fits the screen (no sideways scrolling)', async () => {
    for (const v of ['play', 'summary', 'stats', 'rounds', 'courses']) {
      await page.locator(`[data-go=${v}]:visible`).first().click();
      const w = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      ok(w <= 1, `${v} overflows by ${w}px`);
    }
  });
  await ctx.close();
}

// Sync between devices, checked once at Mac size against a stand-in for GitHub's gist API.
if (!ONLY || ONLY === 'Mac') {
  const D = 'Mac';
  await test(D, 'syncs courses and rounds between devices through an encrypted gist', async () => {
    const gists = new Map(); let n = 0;
    const tag = c => '"' + c.length + '-' + [...c].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) | 0, 7) + '"';
    const fake = async route => {
      const req = route.request(), u = new URL(req.url()), auth = req.headers()['authorization'];
      const json = (status, body, headers = {}) => route.fulfill({ status, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-expose-headers': 'ETag', ...headers }, body: body === null ? '' : JSON.stringify(body) });
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Authorization, Content-Type, If-None-Match', 'access-control-allow-methods': 'GET,POST,PATCH' } });
      if (auth !== 'Bearer good-token') return json(401, { message: 'Bad credentials' });
      const m = u.pathname.match(/^\/gists(?:\/(\w+))?$/);
      if (!m) return json(404, {});
      if (!m[1] && req.method() === 'GET') return json(200, [...gists].map(([id, g]) => ({ id, files: { [g.name]: {} } })));
      if (!m[1] && req.method() === 'POST') { const b = JSON.parse(req.postData()), name = Object.keys(b.files)[0], id = 'g' + (++n); gists.set(id, { name, content: b.files[name].content, public: b.public }); return json(201, { id }); }
      const g = gists.get(m[1]); if (!g) return json(404, {});
      if (req.method() === 'PATCH') { const b = JSON.parse(req.postData()); g.content = b.files[g.name].content; }
      const et = tag(g.content);
      // Playwright can't answer 304 in WebKit, so there an unchanged gist comes back in full (the app handles both).
      if (BROWSER !== 'webkit' && req.method() === 'GET' && req.headers()['if-none-match'] === et) return json(304, null, { ETag: et });
      return json(200, { id: m[1], files: { [g.name]: { content: g.content, truncated: false } } }, { ETag: et });
    };
    // No service worker: in WebKit, Playwright's routes miss requests from a page a service worker controls.
    const opts = { viewport: { width: 1200, height: 800 }, serviceWorkers: 'block' };
    const ctxA = await browser.newContext(opts), ctxB = await browser.newContext(opts);
    await ctxA.route('https://api.github.com/**', fake); await ctxB.route('https://api.github.com/**', fake);
    const a = await openApp(ctxA); current = a;
    await a.evaluate(() => window.golfSyncReady);
    // Device A has a real course and round, plus sample rounds (which stay on A).
    await a.evaluate(() => { const g = window.golf.db, t = Date.now();
      g.courses.push({ id: 'c1', name: 'Home Club', tees: 'White', rating: 70, slope: 120, holes: Array.from({ length: 9 }, () => ({ par: 4, yards: 380, hcp: 1 })), updated: t });
      g.rounds.push({ id: 'r1', courseId: 'c1', course: { name: 'Home Club', tees: 'White', rating: 70, slope: 120, size: 9 }, date: '2026-12-01', holes: Array.from({ length: 9 }, (_, i) => ({ n: i + 1, par: 4, strokes: 5, putts: 2, fw: 'hit', pen: 0, sand: false, done: true })), cur: 8, finished: true, updated: t }); });
    await tap(a, '#menuBtn'); await tap(a, '#sheet [data-act=sync]');
    ok(await visible(a, '#syTok'), 'sync sheet shows the token field');
    await a.fill('#syTok', 'good-token');
    await a.click('[data-act=syncOn]');
    await a.waitForFunction(() => window.golf.sync.on() && window.golf.sync.state().last);
    ok(gists.size === 1 && [...gists.values()][0].public === false, 'one secret gist');
    await a.screenshot({ path: path.join(out, `${D}-sync-on.png`) });
    const stored = [...gists.values()][0].content;
    ok(!stored.includes('Home Club') && JSON.parse(stored).format === 1, 'gist holds only ciphertext');
    // Sample rounds are loaded on A after sync is on: they must not reach the gist.
    await a.evaluate(() => { document.querySelector('#sheet') && document.querySelector('#sheet').remove(); });
    await tap(a, '#menuBtn'); await tap(a, '#sheet [data-act=sample]');
    await a.evaluate(() => window.golf.sync.now());
    // Device B pastes A's setup link (the Home Screen app way): it gets the course and round, not the samples.
    const link = await a.evaluate(() => window.golf.sync.link());
    ok(/#sync=/.test(link), 'setup link');
    const b = await openApp(ctxB); current = b;
    await b.evaluate(() => window.golfSyncReady);
    await tap(b, '#menuBtn'); await tap(b, '#sheet [data-act=sync]');
    await b.fill('#syLink', 'Here you go: ' + link);
    await b.click('[data-act=syncUseLink]');
    await b.waitForFunction(() => window.golf.db.rounds.some(r => r.id === 'r1'));
    const bData = await b.evaluate(() => ({ c: window.golf.db.courses.map(c => c.name).join('|'), r: window.golf.db.rounds.length }));
    ok(bData.c === 'Home Club' && bData.r === 1, JSON.stringify(bData));
    // An edit on B reaches A; A keeps its sample rounds.
    await b.evaluate(async () => { const r = window.golf.db.rounds[0]; r.holes[0].strokes = 3; r.updated = Date.now(); await window.golf.sync.now(); });
    await a.evaluate(() => window.golf.sync.now());
    ok(await a.evaluate(() => window.golf.db.rounds.find(r => r.id === 'r1').holes[0].strokes === 3), 'edit synced');
    ok(await a.evaluate(() => window.golf.db.rounds.filter(r => r.sample).length === 8), 'samples kept on A');
    // A round played on A while B also played one: both end up on both.
    await a.evaluate(async () => { const g = window.golf.db, r = JSON.parse(JSON.stringify(g.rounds.find(x => x.id === 'r1'))); r.id = 'rA'; r.date = '2026-12-05'; r.updated = Date.now(); g.rounds.push(r); });
    await b.evaluate(async () => { const g = window.golf.db, r = JSON.parse(JSON.stringify(g.rounds.find(x => x.id === 'r1'))); r.id = 'rB'; r.date = '2026-12-06'; r.updated = Date.now(); g.rounds.push(r); });
    await a.evaluate(() => window.golf.sync.now()); await b.evaluate(() => window.golf.sync.now()); await a.evaluate(() => window.golf.sync.now());
    const ids = p => p.evaluate(() => window.golf.db.rounds.filter(r => !r.sample).map(r => r.id).sort().join(','));
    ok(await ids(a) === 'r1,rA,rB' && await ids(b) === 'r1,rA,rB', (await ids(a)) + ' / ' + (await ids(b)));
    // Deleting a round on B deletes it on A.
    await b.evaluate(async () => { const g = window.golf.db; g.rounds.splice(g.rounds.findIndex(r => r.id === 'rB'), 1); await window.golf.sync.now(); });
    await a.evaluate(() => window.golf.sync.now());
    ok(await ids(a) === 'r1,rA', 'deletion synced: ' + await ids(a));
    // The ⋯ menu says sync is on.
    await a.evaluate(() => { const s = document.querySelector('#sheet'); if (s) s.remove(); });
    await tap(a, '#menuBtn');
    ok(/last synced/.test(await a.locator('[data-act=sync]').innerText()), 'menu shows sync status');
    ok(!a.errors.length && !b.errors.length, a.errors.concat(b.errors).join('; '));
    // A token GitHub turns down stops sync with a message.
    await a.evaluate(() => { const s = window.golf.sync.state(); s.token = 'expired'; localStorage.setItem('clsGolf.sync', JSON.stringify(s)); return window.golf.sync.now(); });
    await a.evaluate(() => { const s = document.querySelector('#sheet'); if (s) s.remove(); });
    await tap(a, '#menuBtn');
    ok(/Needs attention/.test(await a.locator('[data-act=sync]').innerText()), 'expired token shows in the menu');
    await ctxA.close(); await ctxB.close();
  });
}

// The Apex site around the app: the bar back to the app folder, and other apps' offline copies.
if (!ONLY || ONLY === 'Mac') {
  await test('Site', 'bar back to the homepage or the app folder, none from its own icon; no usage counts', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    let page = await openApp(ctx); current = page;
    ok(await page.locator('.apex-back').getAttribute('href') === '/', 'in a browser the bar links to the homepage');
    const icon = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await icon.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
    ok(await (await openApp(icon)).locator('.apex-back').count() === 0, 'no bar when opened from its own Home Screen icon');
    await icon.close();
    ok(!await page.evaluate(() => golfStats.statsOn() || golfStats.statCount('', 'x')), 'usage counts are off');
    await tap(page, '#menuBtn'); await tap(page, '#sheet [data-act=settings]');
    ok(await page.locator('[data-setting=stats]').count() === 0, 'no usage switch in Settings');
    await ctx.addInitScript(() => sessionStorage.setItem('apexFromFolder', '1'));
    page = await openApp(ctx); current = page;
    ok(await page.locator('.apex-back').getAttribute('href') === '/?view=app', 'bar links to the folder');
    const [bar, top] = await page.evaluate(() => ['.apex-back', 'header.top'].map(s => { const b = document.querySelector(s).getBoundingClientRect(); return { t: b.top, b: b.bottom }; }));
    ok(bar.t === 0 && top.t >= bar.b, 'bar sits above the header: ' + JSON.stringify([bar, top]));
    await page.screenshot({ path: path.join(out, 'Site-apex-bar.png') });
    ok(!page.errors.length, page.errors.join('; '));
    await ctx.close();
  });
  await test('Site', 'the service worker leaves the other apps\' offline copies alone', async () => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage(); current = page;
    await page.goto(APP + 'how-to.html');   // same address, doesn't start the service worker
    const keys = await page.evaluate(async () => {
      for (const k of ['mjfinder-v4', 'boltforge-v1', 'golf-stats-v1']) await caches.open(k);
      await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready;
      for (let i = 0; i < 50 && await caches.has('golf-stats-v1'); i++) await new Promise(r => setTimeout(r, 100));
      return (await caches.keys()).sort();
    });
    ok(keys.includes('mjfinder-v4') && keys.includes('boltforge-v1') && !keys.includes('golf-stats-v1'), keys.join(', '));
    await ctx.close();
  });
}

// Shared course list: Find a course (Near me, search, tees) and the admin editor that publishes to GitHub.
// A made-up list for the tests; the real golf/courses.json is edited in the app.
const T18 = (a, b) => Array.from({ length: 18 }, (_, i) => a + ((i * b) % 120));
const LIST = { version: '2026-12-10T10:00Z', updated: '2026-12-10', courses: [
  { id: 'aspen-meadows', name: 'Aspen Meadows', city: 'Lakeview', state: 'CO', lat: 39.76, lon: -105.0, holes: 18, par: [4,4,3,5,4,4,3,4,5,4,4,3,5,4,4,3,4,5], hcp: [7,1,15,11,3,13,17,5,9,8,2,16,12,4,14,18,6,10],
    tees: [{ name: 'Blue', rating: 71.2, slope: 128, yards: T18(300, 37) }, { name: 'White', rating: 69.1, slope: 121, yards: T18(280, 31) }] },
  { id: 'cedar-flats', name: 'Cedar Flats', city: 'Millbrook', state: 'CO', lat: 39.85, lon: -105.05, holes: 9, par: [4,4,3,5,4,4,3,4,5], hcp: [1,3,5,7,9,2,4,6,8],
    tees: [{ name: 'White', rating: 34.5, slope: 113, yards: [350,360,150,480,370,340,160,390,500] }] },
  { id: 'pine-hollow', name: 'Pine Hollow', city: 'Far Town', state: 'MT', lat: 46.5, lon: -112.0, holes: 18, par: [4,4,3,5,4,4,3,4,5,4,4,3,5,4,4,3,4,5], hcp: [1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18],
    tees: [{ name: 'Gold', rating: 70, slope: 125, yards: T18(310, 29) }] },
] };
{
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  const page = await openApp(ctx);
  await test('Math', 'course list: scorecard paste with a row per tee, map links, miles', async () => {
    const r = await page.evaluate(() => {
      const G = window.GolfCourses;
      const pc = G.parseCard(`Hole 1 2 3 4 5 6 7 8 9 Out\nBlack 431 388 176 548 410 395 189 445 561 3543\nBlue 402 365 158 512 388 371 166 420 530 3312\nPar 4 4 3 5 4 4 3 4 5 36\nHandicap 7 1 15 11 3 13 17 5 9\nBlack 431 388 176 548 410 395 189 445 561\nBlue 410 172 545 380 395 415 190 405 520 3432\nPar 4 3 5 4 4 4 3 4 5\nHandicap 8 16 2 12 4 10 18 6 14\nBlue rating 71.2 slope 128\nBlack 73.4/135`);
      return { holes: pc.holes, par: pc.par.length, tees: pc.tees.map(t => `${t.name}:${t.yards.length}:${t.rating}/${t.slope}`).join(' '),
        g: G.parseLatLon('https://www.google.com/maps/place/X/@39.9,-104.8,17z/data=!3m1!4b1!4m6!3m5!8m2!3d39.9512!4d-104.8401'),
        a: G.parseLatLon('https://maps.apple.com/?ll=48.8642,-115.0517&q=Club'), plain: G.parseLatLon('39.7, -105.0'), bad: G.parseLatLon('no numbers'),
        mi: G.miles({ lat: 39.7392, lon: -104.9903 }, { lat: 40.015, lon: -105.2705 }),
        ids: G.applyChanges([{ id: 'oak-park', name: 'Oak Park', holes: 9, par: [], hcp: [], tees: [] }], { 'new-1': { ...G.blankCourse('new-1'), name: 'Oak Park' } }).courses.map(c => c.id).join(',') };
    });
    ok(r.holes === 18 && r.par === 18, 'pars ' + JSON.stringify(r));
    ok(r.tees === 'Black:18:73.4/135 Blue:18:71.2/128', r.tees);
    ok(r.g.lat === 39.9512 && r.g.lon === -104.8401, 'google pin ' + JSON.stringify(r.g));
    ok(r.a.lat === 48.8642 && r.plain.lon === -105 && r.bad === null, 'apple and plain');
    ok(Math.abs(r.mi - 24.4) < 0.5, 'Denver to Boulder ' + r.mi);
    ok(r.ids === 'oak-park,oak-park-2', 'new ids stay unique: ' + r.ids);
  });
  await ctx.close();
}
for (const D of ['iPhone 320', 'Mac']) {
  if (ONLY && !D.startsWith(ONLY)) continue;
  const vp = D === 'Mac' ? { viewport: { width: 1440, height: 900 } } : { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true };
  // Near Aspen Meadows (about 1 mile) and Cedar Flats (about 7 miles); Pine Hollow is far away.
  const ctx = await browser.newContext({ ...vp, serviceWorkers: 'block', geolocation: { latitude: 39.75, longitude: -105.01 }, permissions: ['geolocation'] });
  let listBody = JSON.stringify(LIST);
  await ctx.route('**/golf/courses.json*', r => r.fulfill({ status: 200, headers: { 'content-type': 'application/json' }, body: listBody }));
  const page = await openApp(ctx); current = page;
  await page.waitForFunction(() => window.golf.shared.courses.length === 3);
  await test(D, 'find a course: near me, search, pick tees, then tee off there', async () => {
    await page.click('[data-act=newRound]'); await page.click('[data-act=findFromRound]');
    await page.waitForSelector('#sheet #fcList .clpick');
    await page.waitForFunction(() => /Closest first/.test(document.querySelector('#fcList').textContent));
    const names = await page.locator('#fcList .clpick b').allTextContents();
    ok(names.join('|') === 'Aspen Meadows|Cedar Flats|Pine Hollow', 'nearest first: ' + names.join('|'));
    ok(/mi/.test(await page.locator('#fcList .dist').first().textContent()), 'distance shown');
    await page.screenshot({ path: path.join(out, `${D}-find-near-me.png`) });
    await page.fill('#fcQ', 'pine');
    ok((await page.locator('#fcList .clpick b').allTextContents()).join() === 'Pine Hollow', 'search');
    ok(await page.locator('#fcList .clhead').textContent() === '1 course found', 'search count');
    await page.fill('#fcQ', '');
    await page.click('#fcList .clpick[data-c="aspen-meadows"]');
    await page.click('#fcList [data-act=findTee][data-t="White"]');
    await page.waitForSelector('#sheet .srtee');
    ok(await page.locator('#srPick h2').textContent() === 'Aspen Meadows' && /^White/.test(await page.locator('.srtee[aria-pressed=true] b').first().textContent()), 'new round has the course and tees picked');
    const c = await page.evaluate(() => window.golf.db.courses[0]);
    ok(c.id === 'cl-aspen-meadows-white' && c.rating === 69.1 && c.holes.length === 18 && c.holes[0].yards === 280 && c.src.tee === 'White', JSON.stringify(c).slice(0, 200));
    await page.click('[data-act=startRound]');
    ok(await page.evaluate(() => window.golf.db.rounds[0].course.name === 'Aspen Meadows'), 'round started');
  });
  await test(D, 'Reload picks up a new list and the added course follows it', async () => {
    const l2 = JSON.parse(JSON.stringify(LIST)); l2.version = '2026-12-11T10:00Z'; l2.updated = '2026-12-11'; l2.courses[0].tees[1].rating = 69.5;
    listBody = JSON.stringify(l2);
    await page.evaluate(() => document.querySelector('#sheet') && document.querySelector('#sheet').remove());
    await tap(page, '#menuBtn');
    ok(/3 courses/.test(await page.locator('#sheet [data-act=reloadCourses]').innerText()), 'menu shows the list');
    await page.click('#sheet [data-act=reloadCourses]');
    await page.waitForFunction(() => window.golf.shared.version === '2026-12-11T10:00Z');
    ok(await page.evaluate(() => window.golf.db.courses[0].rating === 69.5), 'copied course updated');
    ok(await page.evaluate(() => window.golf.db.rounds[0].course.rating === 69.1), 'the round keeps what it was played with');
  });
  await test(D, 'course list par is locked: fix this round only, admins edit the list', async () => {
    await page.route('https://api.github.com/**', r => r.fulfill({ status: 401, body: '{"message":"Bad credentials"}' }));
    await page.click('[data-go=play] >> visible=true');
    await page.click('.holedots [data-i="0"]');
    ok(/From the course list/.test(await page.locator('.holecard .meta .lockpar').textContent()), 'lock note');
    ok(await page.locator('.holecard [data-act=editHole]').innerText() === 'Fix this round', 'player button');
    await page.click('.holecard [data-act=editHole]');
    ok(/this round only/.test(await page.locator('#sheet .note').textContent()), 'sheet says round only');
    await page.click('#sheet [data-act=setPar][data-v="3"]');
    await page.screenshot({ path: path.join(out, `${D}-fix-this-round.png`) });
    await page.click('#sheet [data-act=saveHole]');
    const r = await page.evaluate(() => ({ rp: window.golf.db.rounds[0].holes[0].par, cp: window.golf.db.courses[0].holes[0].par, src: !!window.golf.db.courses[0].src }));
    ok(r.rp === 3 && r.cp === 4 && r.src, 'round changed, course untouched and still follows the list ' + JSON.stringify(r));
    await page.evaluate(() => { window.golf.admin.token = 'test-token'; });
    await page.click('.holedots [data-i="1"]');
    ok(await page.locator('.holecard [data-act=editInList]').count() === 1 && await page.locator('.holecard [data-act=editHole]').count() === 0, 'admin button');
    await page.screenshot({ path: path.join(out, `${D}-edit-in-list-button.png`) });
    await page.click('.holecard [data-act=editInList]');
    await page.waitForSelector('#admEd [data-hf="par"][data-i="1"]');
    ok(await page.evaluate(() => document.activeElement.matches('[data-hf="par"][data-i="1"]')), 'hole 2 par focused in the editor');
    ok(/Aspen Meadows/.test(await page.locator('#admEd').textContent()), 'right course open');
    await page.evaluate(() => { window.golf.admin.token = ''; });
    await page.unroute('https://api.github.com/**');
    await page.click('[data-go=play] >> visible=true');
  });
  await test(D, 'Settings: Online search distance, and A to Z in Find a course', async () => {
    await tap(page, '#menuBtn'); await page.click('#sheet [data-act=settings]');
    await page.click('#sheet [data-act=radius][data-v="5"]');
    ok(await page.evaluate(() => window.golf.settings.radius === 5), 'saved');
    await page.click('[data-act=closeSettings]');
    await page.click('[data-go=courses] >> visible=true');
    await page.click('#courses [data-act=findCourse]');
    await page.waitForFunction(() => /Look online near me · 5 mi/.test(document.querySelector('#fcList').textContent));
    await page.click('#fcList [data-act=listNear][data-v="0"]');
    ok(await page.locator('#fcList .clpick').count() === 3 && await page.locator('#fcList .clrow .dist').count() === 0, 'A to Z shows every course');
    await page.fill('#fcQ', 'zzz');
    ok(/No course matches “zzz”/.test(await page.locator('#fcList').textContent()), 'no match');
    await page.fill('#fcQ', '');
    const sw = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    ok(sw, 'no sideways scrolling');
    await page.evaluate(() => document.querySelector('#sheet').remove());
  });
  await ctx.close();

  await test(D, 'find a course: with location off, the note and every course', async () => {
    const off = await browser.newContext({ ...vp, serviceWorkers: 'block' });
    try {
      await off.route('**/golf/courses.json*', r => r.fulfill({ status: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify(LIST) }));
      await off.addInitScript(() => { navigator.geolocation.getCurrentPosition = (ok, no) => no({ code: 1 }); });
      const p = await openApp(off); current = p;
      await p.waitForFunction(() => window.golf.shared.courses.length === 3);
      await p.click('[data-go=courses] >> visible=true'); await p.click('#courses [data-act=findCourse]');
      const heads = await p.locator('#fcList > .findhead').allTextContents();
      ok(heads.length === 1 && /^Location is off/.test(heads[0]) && await p.locator('#fcList .clpick').count() === 3, heads.join('|'));
      await p.screenshot({ path: path.join(out, `${D}-find-location-off.png`) });
    } finally { await off.close(); current = null; }
  });

  if (D === 'Mac') await test(D, 'location off: the steps are the ones for this device and browser', async () => {
    const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/', IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ';
    for (const [ua, want, not] of [
      [MAC + '537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36', /left of the web address.*Turn on Chrome in System Settings/, /Safari Websites/],
      [MAC + '605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15', /Safari menu choose Settings → Websites → Location/, /Safari Websites/],
      ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0', /left of the web address/, /System Settings|Safari/],
      [IOS + 'Version/26.1 Mobile/15E148 Safari/604.1', /Location Services → Safari Websites/, /web address/],
      [IOS + 'CriOS/143.0.0.0 Mobile/15E148 Safari/604.1', /Location Services → Chrome/, /Safari Websites/],
      ['Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36', /in Chrome tap ⋮ → Site controls/, /Safari/]]) {
      const c = await browser.newContext({ ...vp, serviceWorkers: 'block', userAgent: ua });
      try {
        await c.route('**/golf/courses.json*', r => r.fulfill({ status: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify(LIST) }));
        await c.addInitScript(() => { navigator.geolocation.getCurrentPosition = (ok, no) => no({ code: 1 }); });
        const p = await openApp(c); await p.waitForFunction(() => window.golf.shared.courses.length === 3); await p.waitForTimeout(200);
        await p.click('[data-go=courses] >> visible=true'); await p.click('#courses [data-act=findCourse]');
        const t = await p.locator('#fcList > .findhead').first().textContent();
        ok(want.test(t) && !not.test(t), ua.slice(12, 45) + ': ' + t);
      } finally { await c.close(); }
    }
  });

  // Admin: a stand-in for GitHub's contents API holds the repo's files.
  const files = new Map([['golf/courses.json', { sha: 's1', text: JSON.stringify(LIST) }]]); let shaN = 1, conflictOnce = true;
  const gh = async route => {
    const req = route.request(), u = new URL(req.url());
    const json = (status, body) => route.fulfill({ status, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Authorization, Content-Type, Accept, X-GitHub-Api-Version', 'access-control-allow-methods': 'GET,PUT,DELETE' } });
    if (req.headers()['authorization'] !== 'Bearer admin-token') return json(401, { message: 'Bad credentials' });
    const p = decodeURIComponent(u.pathname.replace('/repos/apexfoundryworks/site/contents/', ''));
    if (req.method() === 'GET') {
      if (p === 'golf/backups') return json(200, [...files].filter(([k]) => k.startsWith('golf/backups/')).map(([k, v]) => ({ name: k.split('/').pop(), path: k, sha: v.sha })));
      const f = files.get(p); if (!f) return json(404, { message: 'Not Found' });
      return json(200, { sha: f.sha, content: Buffer.from(f.text).toString('base64') });
    }
    const b = JSON.parse(req.postData());
    if (req.method() === 'DELETE') { files.delete(p); return json(200, {}); }
    const f = files.get(p);
    if (p === 'golf/courses.json' && conflictOnce) { conflictOnce = false; files.set(p, { sha: 's-other', text: f.text }); return json(409, { message: 'conflict' }); }
    if (f && b.sha !== f.sha) return json(409, { message: 'sha mismatch' });
    const sha = 's' + (++shaN); files.set(p, { sha, text: Buffer.from(b.content, 'base64').toString(), message: b.message });
    return json(f ? 200 : 201, { content: { sha } });
  };
  const actx = await browser.newContext({ ...vp, serviceWorkers: 'block', geolocation: { latitude: 48.8642, longitude: -115.0517 }, permissions: ['geolocation'] });
  await actx.route('**/golf/courses.json*', r => r.fulfill({ status: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify(LIST) }));
  await actx.route('https://api.github.com/**', gh);
  const a = await openApp(actx); current = a;
  await test(D, 'course list admin: token in Settings, then the admin list', async () => {
    await tap(a, '#menuBtn'); await a.click('#sheet [data-act=settings]');
    await a.click('#sheet details.quick summary >> text=Keep the shared course list');
    await a.fill('#admTok', 'wrong');
    await a.click('[data-act=admSaveTok]');
    await a.waitForFunction(() => /turned down the token/.test(document.querySelector('#admTokMsg').textContent));
    await a.fill('#admTok', 'admin-token');
    await a.click('[data-act=admSaveTok]');
    await a.waitForSelector('#admin.on #admList .item');
    await a.waitForFunction(() => /On GitHub: 3 courses/.test(document.querySelector('#admStatus').textContent));
    ok(await a.locator('#admList .item').count() === 3, 'three courses');
    if (D === 'Mac') ok(await a.locator('.tabs .admtab').isVisible(), 'Course list tab on the Mac');
  });
  await test(D, 'course list admin: new course from a pasted scorecard and a map link', async () => {
    await cc(a, '[data-act=admNew]');
    await a.fill('[data-af=name]', 'Wilderness Club');
    await a.fill('[data-af=city]', 'Eureka'); await a.fill('[data-af=state]', 'MT');
    await a.fill('#admPaste', 'Blue 402 365 158 512 388 371 166 420 530\nWhite 371 340 139 480 360 344 148 392 498\nPar 4 4 3 5 4 4 3 4 5\nHandicap 7 1 15 11 3 13 17 5 9\nBlue 410 172 545 380 395 415 190 405 520\nWhite 380 150 500 350 360 380 170 370 480\nPar 4 3 5 4 4 4 3 4 5\nHandicap 8 16 2 12 4 10 18 6 14\nBlue rating 71.2 slope 128\nWhite 69.0/122');
    await cc(a, '[data-act=admPaste]');
    ok(/Filled/.test(await a.locator('#admFound').textContent()), 'paste filled');
    await cc(a, '[data-act=admTee][data-ti="1"]');
    ok(await a.inputValue('[data-hf=yds][data-i="0"]') === '371', 'White yards on hole 1');
    await a.fill('#admMap', 'https://maps.apple.com/?ll=48.8642,-115.0517&q=Wilderness');
    ok(await a.inputValue('[data-af=lat]') === '48.8642', 'location from the link');
    const checks = await a.locator('#admChecks').innerText();
    ok(/18 pars, par 72/.test(checks) && /Handicaps 1 to 18/.test(checks) && /Every tee has 18 yardages/.test(checks), checks);
    // A custom tee from the tee dropdown: kept for next time and published with the list.
    await cc(a, '[data-act=admAddTee]');
    await a.selectOption('[data-tf=name][data-ti="2"]', '__custom');
    await a.fill('#ctName', 'combo');
    await cc(a, '[data-act=ctAdd]');
    ok(await a.$eval('[data-tf=name][data-ti="2"]', s => s.value) === 'Combo', 'custom tee picked');
    ok(await a.locator('[data-tf=name][data-ti="0"] option', { hasText: 'Combo' }).count() === 1, 'custom tee offered on the other tees too');
    await a.fill('[data-tf=rating][data-ti="2"]', '67.5');
    await a.screenshot({ path: path.join(out, `${D}-admin-edit.png`), fullPage: true });
    ok(await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scrolling');
    await cc(a, '[data-act=admDone] >> nth=0');
    ok(/NEW/.test(await a.locator('#admList .item', { hasText: 'Wilderness Club' }).innerText()), 'NEW badge');
  });
  await test(D, 'course list admin: edit, delete, review and publish to GitHub', async () => {
    await cc(a, '#admList [data-c="aspen-meadows"]');
    await a.fill('[data-hf=yds][data-i="6"]', '182');
    await cc(a, '[data-act=admDone] >> nth=0');
    await cc(a, '#admList [data-c="pine-hollow"]');
    await cc(a, '[data-act=admDel]'); await a.click('[data-act=confirmYes]');
    ok(/3 changes/.test(await a.locator('.pubbar').innerText()), 'bar counts changes');
    await cc(a, '[data-act=admReview]');
    const rv = await a.locator('#sheet').innerText();
    ok(/Added\s+Wilderness Club/.test(rv) && /Changed\s+Aspen Meadows/.test(rv) && /Blue tees, hole 7: \d+ → 182 yds/.test(rv) && /Deleted\s+Pine Hollow/.test(rv), rv.slice(0, 300));
    await a.screenshot({ path: path.join(out, `${D}-admin-review.png`) });
    await a.fill('#admNote', 'Added Wilderness Club');
    await cc(a, '[data-act=admPublish]');
    await a.waitForFunction(() => !document.querySelector('#sheet') && !document.querySelector('.pubbar'));
    const f = JSON.parse(files.get('golf/courses.json').text);
    ok(f.courses.map(c => c.id).join() === 'aspen-meadows,cedar-flats,wilderness-club-eureka-mt', f.courses.map(c => c.id).join());
    const w = f.courses[2];
    ok(w.lat === 48.8642 && w.tees.length === 3 && w.tees[2].name === 'Combo' && w.tees[2].rating === 67.5 && f.customTees.join() === 'Combo' && w.tees[0].yards[9] === 410 && w.tees[1].rating === 69 && w.hcp[17] === 14, JSON.stringify(w).slice(0, 200));
    ok(f.courses[0].tees[0].yards[6] === 182, 'edit published');
    ok(files.get('golf/courses.json').message === 'Golf course list: Added Wilderness Club', 'commit message');
    ok([...files.keys()].some(k => /^golf\/backups\/courses-\d{8}-\d{6}\.json$/.test(k)), 'backup saved');
    ok(await a.evaluate(() => window.golf.shared.courses.length === 3 && !Object.keys(window.golf.admin.changes).length), 'app uses the new list right away');
    const errs = a.errors.filter(e => !/Failed to load resource/.test(e));   // the 401 and 409 above are on purpose
    ok(!errs.length, errs.join('; '));
  });
  await actx.close();
}

// A player's own Google Sheet of scorecards. A stand-in answers for the script in the sheet; the courses are made up.
{
  const H = ['Course', 'Card', 'Row', ...Array.from({ length: 18 }, (_, i) => i + 1), 'Rating', 'Slope', 'Source'], no = Array(18).fill('');
  const PAR = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5], HCP = [7, 1, 15, 11, 3, 13, 17, 5, 9, 8, 2, 16, 12, 4, 14, 18, 6, 10], Y = n => PAR.map((p, i) => p * 90 + n + i);
  const row = (c, card, what, cells, r = '', s = '') => [c, card, what, ...cells, ...Array(18 - cells.length).fill(''), r, s, ''];
  const SHEET = () => ({ app: 'golf-stats-sheet', v: 1, title: 'My courses', tabs: {
    Scorecards: [['My scorecards'], H,
      row('Juniper Run', '', 'Par', PAR), row('Juniper Run', '', 'Handicap', HCP), row('Juniper Run', '', 'Women’s handicap', HCP.slice().reverse()), row('Juniper Run', '', 'Blue', Y(20), 71.4, 129), row('Juniper Run', '', 'Blue/White', Y(5), 70, 125), row('Juniper Run', '', 'Combo', Y(0)),
      row('Three Nines', 'North + South', 'Par', PAR), row('Three Nines', 'North + South', 'White', Y(0), 69.5, 120), row('Three Nines', 'South + West', 'Par', PAR), row('Three Nines', 'South + West', 'White', Y(3), 69.9, 121),
      row('Little Nine', '', 'Par', PAR.slice(0, 9)), row('Little Nine', '', 'Red', Y(0).slice(0, 9), 33.1, 110),
      row('No Par Club', '', 'White', Y(0), 70, 120), row('Gap Links', '', 'Par', PAR.map((p, i) => i === 4 ? '' : p)), row('Gap Links', '', 'White', Y(0)), ['', '', '', ...no, '', '', '']],
    Courses: [['Course', 'City', 'State', 'Latitude', 'Longitude'], ['Juniper Run', 'Lakeview', 'CO', 39.76, -105.0]] } });
  const ID = 'AKfycbTest_Sheet-0123456789abcdef', LINK = `https://script.google.com/macros/s/${ID}/exec`;
  for (const [D, vp] of [['iPhone 320', { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true }], ['iPad', { viewport: { width: 820, height: 1180 }, isMobile: true, hasTouch: true }], ['Mac', { viewport: { width: 1440, height: 900 } }]]) {
    if (ONLY && !D.startsWith(ONLY)) continue;
    const ctx = await browser.newContext({ ...vp, serviceWorkers: 'block', geolocation: { latitude: 39.75432, longitude: -105.01234 }, permissions: ['geolocation'] });
    let answer = SHEET(), mode = 'ok', reads = 0;
    await ctx.route('https://script.google.com/**', r => { reads++; if (mode === 'down') return r.abort();
      r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' }, body: mode === 'signin' ? '<html>Sign in</html>' : JSON.stringify(answer) }); });
    const page = await openApp(ctx); current = page; page.setDefaultTimeout(8000);
    await page.evaluate(() => { window.copied = []; Object.defineProperty(navigator, 'clipboard', { value: { writeText: t => { window.copied.push(t); return Promise.resolve(); } } }); });
    const fits = () => page.evaluate(() => { const p = document.querySelector('#sheet .panel'); return document.documentElement.scrollWidth <= innerWidth && (!p || p.scrollWidth <= p.clientWidth + 1); });
    const shut = () => page.evaluate(() => { const s = document.querySelector('#sheet'); if (s) s.remove(); });
    await test(D, 'Google Sheet: the steps copy what to paste, and wrong links are explained', async () => {
      await page.click('[data-go=courses] >> visible=true'); await page.click('#courses [data-act=mySheet]');
      await cc(page, '[data-act=sheetHeads][data-v=cards]');
      await page.waitForResponse(/sheet-script\.js/).catch(() => {}); await cc(page, '[data-act=sheetScript]');
      const c = await page.evaluate(() => window.copied);
      ok(c[0].split('\t').length === 24 && /^Course\tCard\tRow\t1\t/.test(c[0]) && /function doGet/.test(c[1] || ''), 'copied ' + JSON.stringify(c).slice(0, 120));
      await page.fill('#msLink', 'https://docs.google.com/spreadsheets/d/abc/edit'); await cc(page, '[data-act=sheetConnect]');
      ok(/link to the sheet itself/.test(await page.locator('#msMsg').textContent()) && !reads, 'sheet link');
      await page.fill('#msLink', `https://script.google.com/macros/library/d/${ID}/1`); await cc(page, '[data-act=sheetConnect]');
      ok(/That's the Library link.*under Web app/.test(await page.locator('#msMsg').textContent()) && !reads, 'library link');
      ok(await fits(), 'no sideways scrolling');
      await page.screenshot({ path: path.join(out, `${D}-sheet-connect.png`) });
      mode = 'signin'; await page.fill('#msLink', LINK); await cc(page, '[data-act=sheetConnect]');
      await page.waitForFunction(() => /Who has access is Anyone/.test(document.querySelector('#msMsg').textContent));
      mode = 'down'; await page.evaluate(() => { document.querySelector('#msMsg').textContent = ''; }); await cc(page, '[data-act=sheetConnect]');
      await page.waitForFunction(() => /Couldn't read your Google Sheet.*Who has access is Anyone.*script from step 2/.test(document.querySelector('#msMsg').textContent));
      ok(await fits(), 'the long message fits'); const at = await page.evaluate(() => { const r = document.querySelector('#msMsg').getBoundingClientRect(); return [r.top, r.bottom, innerHeight]; }); ok(at[0] >= 0 && at[1] <= at[2] + 1, 'the message is in view: ' + at); await page.screenshot({ path: path.join(out, `${D}-sheet-blocked.png`) });
      ok(await page.evaluate(() => golf.mySheet === null), 'nothing saved');
    });
    await test(D, 'Google Sheet: connects, lists what was left out, and copies a request for Claude', async () => {
      mode = 'ok'; await cc(page, '[data-act=sheetConnect]'); await page.waitForSelector('[data-act=sheetRead]');
      const s = await page.evaluate(() => golf.mySheet);
      ok(s.courses.map(c => c.name).join('|') === 'Juniper Run|Little Nine|Three Nines: North + South|Three Nines: South + West', s.courses.map(c => c.name).join('|'));
      const j = s.courses[0];
      ok(j.tees.map(t => t.name).join() === 'Blue,Blue/White,Combo' && j.tees[0].rating === 71.4 && j.tees[0].slope === 129 && j.hcp[1] === 1 && j.lat === 39.76 && j.state === 'CO' && s.courses[1].holes === 9 && s.courses[1].tees[0].rating === 33.1, JSON.stringify(j).slice(0, 200));
      const t = await page.locator('.checknotes').textContent();
      ok(/No Par Club: it has no Par line/.test(t) && /Gap Links: par is missing on hole 5/.test(t), t);
      ok(await fits(), 'no sideways scrolling');
      await page.screenshot({ path: path.join(out, `${D}-sheet-connected.png`) });
      await page.fill('#msNames', 'Pole Creek, Tabernash CO'); await cc(page, '[data-act=sheetAsk]');
      ok(/Pole Creek, Tabernash CO[\s\S]*Course \| Card \| Row \| 1 \|/.test(await page.evaluate(() => window.copied.pop())), 'request');
      await shut();
    });
    await test(D, 'Google Sheet: Near me and search find its courses, and every tee can be picked', async () => {
      await page.click('#courses [data-act=findCourse]'); await page.waitForFunction(() => /Closest first/.test(document.querySelector('#fcList').textContent));
      ok(/^Juniper Run/.test(await page.locator('#fcList .clpick').first().textContent()) && await page.locator('#fcList .clpick').count() === 3, 'the closest first, and courses with no location last');
      await page.fill('#fcQ', 'nines north'); ok(await page.locator('#fcList .clpick').count() === 1, 'search');
      await page.fill('#fcQ', 'juniper'); await page.click('[data-c=gs-juniper-run]');
      ok(await page.locator('[data-act=findTee]').count() === 3, 'three tees'); await page.screenshot({ path: path.join(out, `${D}-sheet-find.png`) });
      await page.click('[data-act=findTee][data-t=Blue]');
      const c = await page.evaluate(() => golf.db.courses[0]);
      ok(c.id === 'cl-gs-juniper-run-blue' && c.rating === 71.4 && c.holes[1].hcp === 1 && /your Google Sheet/.test(await page.locator('#courses .fromlist').textContent()), JSON.stringify(c).slice(0, 160));
    });
    await test(D, 'Course scorecards: browse, pick tees, compare, print a blank card, and start a round from the card', async () => {
      const phone = vp.viewport.width < 900, S = page.locator('#summary');
      await page.click('[data-go=summary] >> visible=true'); await page.waitForSelector('#summary .cc');
      ok(await S.locator('#ccList .clpick').count() === 3, 'every course in the sheet, the added one only once and a 27-hole club on one row');
      ok(await S.locator('.ccmain').isVisible() === !phone, 'phones show the list first');
      await page.screenshot({ path: path.join(out, `${D}-cards-list.png`), fullPage: true });
      await page.fill('#ccQ', 'juniper'); ok(await S.locator('#ccList .clpick').count() === 1, 'search');
      await S.locator('#ccList [data-c=gs-juniper-run]').click();
      ok(await S.locator('.cc table.sc').count() === 2 && await S.locator('.cc tr.tee').count() === 6 && !await S.locator('[data-act=ccStart]').count(), 'every tee on both nines, and no start before tees are picked');
      ok(await fits(), 'full card fits'); await page.screenshot({ path: path.join(out, `${D}-cards-full.png`), fullPage: true });
      await S.locator('[data-act=ccMode][data-v=compare]').click();
      ok(await S.locator('.cccmp tbody tr').count() === 3 && /Blue\s*6,?993.*71\.4\s*129/s.test(await S.locator('.cccmp tbody tr').first().textContent()), await S.locator('.cccmp tbody tr').first().textContent());
      await S.locator('.cccmp tr[data-t="Blue/White"] td').last().click();
      ok(await S.locator('.cccmp tr.on').count() === 1 && /Blue\/White tees, 18 holes/.test(await S.locator('.ccfoot').textContent()) && await fits(), 'a row picks the tees');
      await page.screenshot({ path: path.join(out, `${D}-cards-compare.png`), fullPage: true });
      await S.locator('[data-act=ccPrint]').click();
      ok(await S.locator('.paper tr.tee').count() === 2 && await S.locator('.paper tr.blank').count() === 8, 'prints the picked tees with four lines');
      await S.locator('[data-act=ccPTee][data-t=Blue]').click(); await S.locator('[data-act=ccLines][data-v="2"]').click();
      ok(await S.locator('.paper tr.tee').count() === 4 && await S.locator('.paper tr.blank').count() === 4 && await fits(), 'tees and lines can change');
      await page.screenshot({ path: path.join(out, `${D}-cards-print.png`), fullPage: true });
      await page.emulateMedia({ media: 'print' });
      ok(await S.locator('.paper').isVisible() && !await S.locator('[data-act=ccPrintNow]').isVisible() && !await page.locator('.top').isVisible(), 'only the card prints');
      if (BROWSER === 'chromium' && D === 'Mac') ok(((await page.pdf({ format: 'Letter' })).toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length === 1, 'one sheet of paper');
      await page.emulateMedia({ media: null });
      await S.locator('[data-act=ccMode][data-v=card]').click();
      await S.locator('[data-act=ccTee][data-t=Blue]').click(); ok(await S.locator('.cc tr.tee').count() === 2, 'one set of tees');
      await S.locator('[data-act=ccStart]').click(); ok(await page.locator('.srtee[aria-pressed=true]').getAttribute('data-t') === 'cl-gs-juniper-run-blue', 'the round form has the course and tees');
      await page.click('[data-act=startRound]');
      // With a round in progress, starting from another card keeps the course that was picked.
      await page.click('[data-go=summary] >> visible=true');
      ok(await S.locator('.grid3 .scA').count() === 1 && await S.locator('.cc.under').count() === 1, 'the round shows first, the course cards below it');
      await page.emulateMedia({ media: 'print' }); ok(!await S.locator('.cc').isVisible() && await S.locator('.grid3 .scA').isVisible(), 'a round still prints alone'); await page.emulateMedia({ media: null });
      if (phone) await S.locator('[data-act=ccBack]').click();
      await page.fill('#ccQ', ''); await S.locator('#ccList [data-c=gs-little-nine]').click();
      ok(await S.locator('.cc table.sc').count() === 1, 'a nine is one table');
      await S.locator('[data-act=ccStart]').click(); await page.click('[data-act=confirmYes]');
      ok(await page.locator('.srtee[aria-pressed=true]').getAttribute('data-t') === 'cl-gs-little-nine-red', 'the picked course is kept'); await shut();
      await page.evaluate(() => { const d = golf.db; d.rounds.length = 0; d.active = null; d.courses = d.courses.filter(c => c.id === 'cl-gs-juniper-run-blue'); });
      await page.click('[data-go=courses] >> visible=true');
    });
    await test(D, 'Course layouts: the map, a hole, tees, no numbers, no map, and the strip on the Play screen', async () => {
      const phone = vp.viewport.width < 900, S = page.locator('#summary'), M = page.locator('#ccMain');
      const open = async id => { if (phone && await S.locator('[data-act=ccBack]').isVisible()) await S.locator('[data-act=ccBack]').click(); await S.locator(`#ccList [data-c="${id}"]`).click(); };
      await page.click('[data-go=summary] >> visible=true'); if (phone && await S.locator('[data-act=ccBack]').isVisible()) await S.locator('[data-act=ccBack]').click(); await page.fill('#ccQ', ''); await open('gs-juniper-run');
      await S.locator('[data-act=ccMode][data-v=layout]').click(); await M.locator('.laymap').waitFor();
      ok(await M.locator('.laymap [data-act=layHole]').count() === 18 && /worked out from the scorecard.*OpenStreetMap contributors/.test(await M.locator('.laycredit').textContent()), 'every hole, and the credit');
      ok(await M.locator('.holemap').count() === (phone ? 0 : 1) && await fits(), 'a wide screen shows a hole beside the map');
      await page.screenshot({ path: path.join(out, `${D}-layout-course.png`), fullPage: true });
      await M.locator('.laymap [data-n="4"] text').click();
      ok(/Hole 4 · Par/.test(await M.locator('.layhole .schead').textContent()) && await M.locator('.holemap').count() === 1 && await fits(), 'the hole');
      await M.locator('[data-act=ccTee][data-t=Blue]').click();
      ok(/yards · Blue/.test(await M.locator('.layhole .schead').textContent()) && /195–208/.test(await M.locator('.holemap').textContent()), 'yards and the bunker from the blue tee: ' + await M.locator('.holemap').textContent());
      await M.locator('[data-act=ccTee][data-t=Combo]').click(); ok(/doesn't show the Combo tee/.test(await M.locator('.layhole').textContent()), 'a tee the map lacks');
      await page.screenshot({ path: path.join(out, `${D}-layout-hole.png`), fullPage: true });
      await M.locator('.laynav [data-n="5"]').click(); ok(/Hole 5 ·/.test(await M.locator('.layhole .schead').textContent()), 'next hole');
      if (phone) { await M.locator('.laynav [data-n="0"]').click(); ok(await M.locator('.laymap').count() === 1, 'back to the whole course'); }
      await open('gs-little-nine'); await M.locator('.laymap').waitFor();
      ok(/not which hole is which.*Some holes aren't complete/.test(await M.locator('.laytip').textContent()) && !await M.locator('[data-act=layHole]').count(), 'shapes only');
      await S.locator('[data-act=ccMode][data-v=compare]').click(); await S.locator('[data-act=ccMode][data-v=layout]').click();
      const none = await S.locator('#ccList [data-c^="gs-three-nines"]').first().getAttribute('data-c'); await open(none);
      ok(!await S.locator('[data-act=ccMode][data-v=layout]').count() && await M.locator('table.sc').count() === 2, 'no map: the card, as before');
      await open('gs-juniper-run'); await S.locator('[data-act=ccMode][data-v=card]').click(); await S.locator('[data-act=ccTee][data-t=Blue]').click(); await S.locator('[data-act=ccStart]').click(); await page.click('[data-act=startRound]');
      await page.waitForSelector('.playmap .holemap'); ok(await page.evaluate(() => scrollY) === 0 && await fits(), 'the strip, from the top of the screen');
      await page.screenshot({ path: path.join(out, `${D}-layout-play.png`) });
      await page.click('.playmap'); ok(/Hole 1 · Par/.test(await page.locator('#sheet').textContent()) && /OpenStreetMap/.test(await page.locator('#sheet').textContent()), 'the hole up close');
      await page.click('#sheet [data-act=close]'); await page.click('#play [data-act=hole][data-i="2"]'); ok(await page.locator('.playmap').getAttribute('aria-label') === 'Map of hole 3', 'follows the hole');
      await page.evaluate(() => { const d = golf.db; d.rounds.length = 0; d.active = null; d.courses = d.courses.filter(c => c.id === 'cl-gs-juniper-run-blue'); });
      await page.click('[data-go=courses] >> visible=true');
    });
    await test(D, 'Start a round: course, tees, 27 holes, last tees, suggested tees and Play again', async () => {
      const phone = vp.viewport.width < 900, pressed = () => page.locator('.srtee[aria-pressed=true]'), shot = n => page.screenshot({ path: path.join(out, `${D}-start-${n}.png`) });
      const start = async () => { await page.click('[data-go=play] >> visible=true'); await page.click('#play [data-act=newRound]'); await page.waitForSelector('#srList .clpick'); };
      const find = async q => { await page.fill('#srQ', q); await page.click('#srList .clpick'); };
      const off = async () => { await page.click('[data-act=startRound]'); await page.evaluate(() => { const r = golf.db.rounds.at(-1); r.finished = true; golf.db.active = null; }); await page.click('[data-go=rounds] >> visible=true'); };
      await page.evaluate(() => { golf.db.courses.length = 0; });
      await start(); await page.waitForSelector('.srbig:not(.wait)');
      ok(/You're at\s*Juniper Run/.test(await page.locator('.srbig.first').textContent()), 'the course you are at: ' + await page.locator('#srBig').textContent());
      await shot('course');
      await find('juniper');
      ok(!await pressed().count() && await page.locator('#srFoot .btn').isDisabled() && /Rating 71\.4 · Slope 129\s*6,993 yds/.test(await page.locator('.srtee').first().textContent()), 'nothing to go on yet, so you pick the tees: ' + await page.locator('.srtee').first().textContent());
      ok(await page.evaluate(() => golf.db.courses.length) === 0, 'nothing is added by looking');
      await page.locator('.srtee').first().click(); await page.click('[data-act=srHoles][data-v=back]'); ok(await fits(), 'fits'); await shot('tees'); await off();
      ok(await page.evaluate(() => { const r = golf.db.rounds[0]; return golf.db.courses.length === 1 && golf.db.courses[0].id === 'cl-gs-juniper-run-blue' && r.holes.length === 9 && r.holes[0].n === 10; }), 'the course is added at Tee off, and the back nine starts on 10');
      // Play again repeats it, the same nine too.
      await page.click('[data-go=play] >> visible=true');
      ok(/Juniper Run.*Blue tees · [\d,]+ yds · Back 9/s.test(await page.locator('.again').textContent()), await page.locator('.again').textContent());
      ok(await fits(), 'fits'); await shot('again');
      await page.click('[data-act=playAgain]');
      ok(await page.evaluate(() => { const r = golf.db.rounds[1]; return golf.db.active === r.id && r.courseId === 'cl-gs-juniper-run-blue' && r.holes[0].n === 10 && r.holes.every(h => !h.done); }), 'play again');
      await page.evaluate(() => { golf.db.rounds.at(-1).finished = true; golf.db.active = null; }); await page.click('[data-go=rounds] >> visible=true');
      // Your tees from last time, two taps in all.
      await start(); await page.waitForSelector('.srbig:not(.wait)'); await page.click('.srbig.first');
      ok(/Last time/.test(await pressed().textContent()) && await pressed().getAttribute('data-t') === 'cl-gs-juniper-run-blue' && await page.locator('[data-act=srHoles][data-v=all]').getAttribute('aria-pressed') === 'true', 'last tees, 18 holes');
      // Back on a phone goes to the courses, then closes.
      if (phone) { await page.goBack(); await page.waitForSelector('#srQ', { state: 'visible' }); await page.waitForTimeout(150); await page.goBack(); await page.waitForSelector('#sheet', { state: 'detached' }); await start(); }
      // A 27-hole club: one row, the nines on the tee screen.
      await find('three nines');
      ok(await page.locator('[data-act=srNines]').count() === 2 && await pressed().count() === 1, 'nines, and its only tees are picked');
      await page.click('[data-act=srNines] >> nth=1'); ok(await pressed().count() === 1 && await fits(), 'tees stay picked with other nines'); await shot('27');
      await off(); ok(await page.evaluate(() => golf.db.rounds.at(-1).course.name) === 'Three Nines: South + West', 'the nines picked');
      // A course you haven't played: the tees closest to your usual length.
      await page.evaluate(() => { golf.db.rounds = golf.db.rounds.slice(-1); golf.db.rounds[0].holes.forEach(h => { h.yards = 320; }); }); await start(); await find('juniper');
      const want = await page.evaluate(() => golf.mySheet.courses[0].tees.map(t => [Math.abs(t.yards.reduce((a, b) => a + b, 0) - 5800), t.name]).sort((a, b) => a[0] - b[0])[0][1]);
      ok((await pressed().locator('b').first().textContent()).startsWith(want + ' Suggested') && /You usually play about 5,800 yards/.test(await page.locator('.srhint').textContent()), 'suggested tees: ' + await pressed().textContent()); await shot('suggested');
      await page.evaluate(() => document.querySelector('#sheet').remove());
      await page.evaluate(() => { const d = golf.db; d.rounds.length = 0; d.active = null; d.courses = d.courses.filter(c => c.id === 'cl-gs-juniper-run-blue'); });
      await page.click('[data-go=courses] >> visible=true');
    });
    await test(D, 'Google Sheet: a fix and a new course come in, and the copy works with no signal', async () => {
      answer = SHEET(); answer.tabs.Scorecards[5][22] = 131; answer.tabs.Scorecards.push(row('Added Later', '', 'Par', PAR), row('Added Later', '', 'White', Y(0), 70, 120));
      await page.click('#courses [data-act=mySheet]'); await page.click('[data-act=sheetRead]');
      await page.waitForFunction(() => golf.mySheet.courses.length === 5);
      ok(await page.evaluate(() => golf.db.courses[0].slope) === 131, 'the picked course follows the sheet');
      mode = 'down'; await page.waitForSelector('[data-act=sheetRead]:not([disabled])'); await ctx.setOffline(true); await page.click('[data-act=sheetRead]');
      await page.waitForFunction(() => /Couldn't reach your Google Sheet. Check your connection/.test(document.querySelector('#msMsg').textContent)); await ctx.setOffline(false);
      await page.reload(); await page.waitForFunction(() => window.golf && golf.mySheet);
      ok(await page.evaluate(() => golf.mySheet.courses.length) === 5, 'kept on the device');
      await page.click('[data-go=courses] >> visible=true'); await page.click('#courses [data-act=mySheet]'); await cc(page, '[data-act=sheetOff]'); await page.click('[data-act=confirmYes]');
      ok(await page.evaluate(() => golf.mySheet === null && golf.db.courses.length === 1 && !localStorage.getItem('clsGolf.v1.sheet')), 'disconnected, and the added course stays');
      const errs = page.errors.filter(e => !/Failed to load resource/.test(e)); ok(!errs.length, errs.join('; '));
    });
    await ctx.close();
  }
}

// Online course search (OpenGolfAPI) and two nines as one round. A stand-in answers for the database,
// with the kinds of mistakes the real one has: another nine's holes, 21 holes, missing ratings.
{
  const nine = (par, hcp, blue, white) => par.map((p, i) => ({ number: i + 1, par: p, handicap_index: hcp[i], yardages: { blue: blue[i], web: blue[i], ...(white ? { white: white[i] } : {}) } }));
  const PAR = [4, 5, 4, 3, 4, 3, 5, 4, 4], HCP = [17, 9, 7, 15, 5, 13, 3, 1, 11], BLUE = [350, 510, 350, 180, 385, 190, 550, 430, 410], WHITE = [320, 470, 300, 160, 330, 160, 515, 400, 360];
  const tee = (name, total, rating, slope, gender = 'Male') => ({ tee_key: name.toLowerCase(), tee_name: name, tee_color: name.toLowerCase(), gender, course_rating: rating, slope, yardage: total });
  const DB = {
    creek: { c: { id: 'creek', course_name: 'Creek Golf Course At Elk Run Golf Club', city: 'Elk Run', state: 'CO', holes: 9, par: 36, lat: 39.76, lng: -105.02 }, holes: nine(PAR, HCP, BLUE, WHITE), tees: [tee('Blue', 3355, 35.5, 131), tee('White', 3015, 34.1, 125), tee('White', 3015, 37.9, 139, 'Female')] },
    mesa: { c: { id: 'mesa', course_name: 'Mesa Golf Course At Elk Run Golf Club', city: 'Elk Run', state: 'CO', holes: 9, par: 36, lat: 39.76, lng: -105.02 }, holes: nine(PAR, HCP, BLUE), tees: [tee('Blue', 3564, null, 129)] }, // holes belong to another nine
    odd: { c: { id: 'odd', course_name: 'Twenty One Links', city: 'Farville', state: 'CO', holes: 18, par: 71, lat: 39.9, lng: -105.0 }, holes: Array.from({ length: 21 }, (_, i) => ({ number: i + 1, par: 4, yardages: null })), tees: [tee('Gold', 6200, 70.1, 120)] },
    far: { c: { id: 'far', course_name: 'Beyond The Radius', city: 'Elsewhere', state: 'CO', holes: 18, par: 72, lat: 40.4, lng: -105.0 }, holes: [], tees: [] },
  };
  for (const [D, vp] of [['iPhone 320', { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true }], ['Mac', { viewport: { width: 1440, height: 900 } }]]) {
    if (ONLY && !D.startsWith(ONLY)) continue;
    const ctx = await browser.newContext({ ...vp, serviceWorkers: 'block', geolocation: { latitude: 39.75432, longitude: -105.01234 }, permissions: ['geolocation'] });
    const asked = []; let mode = 'ok';
    await ctx.route('https://api.opengolfapi.org/**', r => {
      const u = new URL(r.request().url()), json = (status, b) => r.fulfill({ status, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
      asked.push(u.pathname + u.search);
      if (mode === 'limit') return json(429, {});
      if (mode === 'down') return r.abort();
      if (u.pathname.endsWith('/search')) { const q = (u.searchParams.get('q') || '').toLowerCase(); return json(200, { courses: Object.values(DB).map(x => x.c).filter(c => !q || c.course_name.toLowerCase().includes(q)) }); }
      const [, id, what] = /courses\/([^/]+)\/(holes|tees)$/.exec(u.pathname); return json(200, { [what]: DB[id][what] });
    });
    const page = await openApp(ctx); current = page; page.setDefaultTimeout(8000);
    const open = async () => { await page.evaluate(() => { const s = document.querySelector('#sheet'); if (s) s.remove(); }); await page.click('[data-go=courses] >> visible=true'); await page.click('#courses [data-act=findCourse]'); await page.fill('#fcQ', ''); await page.waitForSelector('#fcList .ogl .btn, #fcList .ogl .item'); };
    const names = () => page.locator('.ogl .item b').allTextContents();

    await test(D, 'online search near me: only after a tap, rough location, nearest first', async () => {
      await open();
      ok(!asked.length, 'nothing sent before the tap: ' + asked);
      ok(/rough location/.test(await page.locator('.ogl').textContent()), 'says what is sent');
      await page.click('[data-act=oglSearch]'); await page.waitForSelector('.ogl .item');
      ok(/lat=39\.75&lng=-105\.01&/.test(asked[0]) && asked.length === 1, 'rounded location ' + asked[0]);
      ok((await names()).join('|') === 'Elk Run Golf Club: Creek|Elk Run Golf Club: Mesa', 'in range only: ' + (await names()).join('|'));
      ok(/OpenStreetMap/.test(await page.locator('.ogl .oglcredit').textContent()), 'credit line');
      await page.screenshot({ path: path.join(out, `${D}-online-near-me.png`) });
    });
    await test(D, 'online course opens the form to check, and saves only on Save', async () => {
      await page.click('.ogl [data-c=creek]'); await page.waitForSelector('[data-act=oglTee]');
      ok(await page.locator('[data-act=oglTee]').count() === 3 && /White \(women\)/.test(await page.locator('.ogl .teepick').textContent()), 'tees for men and women');
      await page.screenshot({ path: path.join(out, `${D}-online-tees.png`) });
      await page.locator('[data-act=oglTee]').nth(1).click();
      ok(/Check this against the scorecard/.test(await page.locator('.checknotes').textContent()), 'check first');
      ok(await page.locator('.checknotes li').count() === 0, 'nothing wrong with this one');
      ok(await page.evaluate(() => golf.db.courses.length) === 0, 'not saved yet');
      ok(await page.inputValue('[data-k=name]') === 'Elk Run Golf Club: Creek' && await page.inputValue('[data-k=tees]') === 'White' && await page.inputValue('[data-k=rating]') === '34.1' && await page.inputValue('[data-h="1"][data-f=yards]') === '470' && await page.inputValue('[data-h="7"][data-f=hcp]') === '1', 'filled in');
      await page.click('[data-act=saveCourse]');
      const c = await page.evaluate(() => golf.db.courses[0]);
      ok(c.og === 'creek' && !c.src && c.holes.length === 9 && c.holes[3].par === 3, JSON.stringify(c).slice(0, 160));
      ok(/OpenStreetMap/.test(await page.locator('#courses').textContent()), 'credit on Courses');
    });
    await test(D, 'online search by name warns when the holes don\'t add up, and leaves gaps blank', async () => {
      await open(); await page.fill('#fcQ', 'mesa');
      ok(/not your location/.test(await page.locator('.ogl').textContent()), 'only the words are sent');
      await page.click('[data-act=oglSearch]'); await page.waitForSelector('.ogl .item');
      ok(!/lat=/.test(asked[asked.length - 1]), 'no location in a name search');
      await page.click('.ogl [data-c=mesa]'); await page.waitForSelector('.checknotes');    // one tee: straight to the form
      const t = await page.locator('.checknotes').textContent();
      ok(/add up to 3,355 yards, but the listed total is 3,564/.test(t) && /wrong holes/.test(t) && /left blank: course rating/.test(t), t);
      await page.screenshot({ path: path.join(out, `${D}-online-check.png`) });
      await page.click('[data-act=cpar][data-i="0"][data-v="5"]');
      ok(await page.locator('.checknotes').count() === 1, 'notes stay while editing');
      await page.click('[data-act=saveCourse]');
      await open(); await page.fill('#fcQ', 'twenty'); await page.click('[data-act=oglSearch]'); await page.waitForSelector('.ogl .item');
      await page.click('.ogl [data-c=odd]'); await page.waitForSelector('.checknotes');
      ok(/lists 21 holes/.test(await page.locator('.checknotes').textContent()) && await page.locator('.holes-edit tbody tr').count() === 18, '21 holes are not used');
    });
    await test(D, 'online search: limit reached, offline and no match say so', async () => {
      await open(); await page.fill('#fcQ', 'zzz'); await page.click('[data-act=oglSearch]');
      await page.waitForFunction(() => /0 found online/.test(document.querySelector('.ogl').textContent));
      mode = 'limit'; await page.fill('#fcQ', 'creek'); await page.click('[data-act=oglSearch]');
      await page.waitForFunction(() => /lookups are used up/.test(document.querySelector('.ogl').textContent));
      mode = 'down'; await page.click('[data-act=oglSearch]');
      await page.waitForFunction(() => /Couldn't reach/.test(document.querySelector('.ogl').textContent));
      mode = 'ok';
    });
    await test(D, 'two nines play as one 18, and fixing a hole saves to the right nine', async () => {
      await page.evaluate(() => document.querySelector('#sheet').remove());
      const ids = await page.evaluate(() => golf.db.courses.map(c => c.id));
      await page.click('[data-go=play] >> visible=true'); await page.click('[data-act=newRound]');
      await page.fill('#srQ', 'creek'); await page.click('#srList .clpick');
      ok((await page.locator('#nrHoles option').allTextContents()).join('|') === '9 holes|+ Mesa · Blue|+ this nine again', 'choices ' + (await page.locator('#nrHoles option').allTextContents()).join('|'));
      await page.selectOption('#nrHoles', 'with:' + ids[1]);
      await page.screenshot({ path: path.join(out, `${D}-two-nines.png`) });
      await page.click('[data-act=startRound]');
      const r = await page.evaluate(() => golf.db.rounds[0]);
      ok(r.courseId === ids.join('+') && r.holes.length === 18 && r.holes[17].n === 18 && r.course.name === 'Elk Run Golf Club: Creek / Mesa' && r.course.tees === 'White / Blue', JSON.stringify(r.course));
      ok([...r.holes.map(h => h.hcp)].sort((a, b) => a - b).every((v, i) => v === i + 1) && r.holes[7].hcp === 1 && r.holes[16].hcp === 2, 'handicaps 1 to 18 once each ' + r.holes.map(h => h.hcp));
      ok(r.course.rating === null && r.course.slope === 127, 'no rating when one nine has none');
      await page.click('.holedots [data-i="10"]'); await page.click('.holecard [data-act=editHole]');
      await page.fill('#ehY', '499'); await page.click('[data-act=saveHole]');
      const cs = await page.evaluate(() => golf.db.courses);
      ok(cs[1].holes[1].yards === 499 && cs[1].holes[1].hcp === 9 && cs[0].holes[1].yards === 470, 'hole 11 is hole 2 of the second nine');
      const j = await page.evaluate(() => GolfCourses.joinNines({ name: 'A', tees: 'Blue', rating: 35.5, slope: 131, holes: Array(9).fill({ par: 4 }) }, { name: 'A', tees: 'Blue', rating: 36.1, slope: 128, holes: Array(9).fill({ par: 4 }) }));
      ok(j.rating === 71.6 && j.slope === 130 && j.name === 'A (twice)' && j.holes[0].hcp === null, 'rating adds, slope averages ' + JSON.stringify([j.rating, j.slope, j.name]));
      for (const v of ['play', 'summary', 'stats', 'courses']) { await page.click(`[data-go=${v}] >> visible=true`); ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), v + ' no sideways scrolling'); }
      ok((await page.locator('#courses .item').allTextContents()).every(t => /1 round/.test(t)), 'both nines count the round');
      const errs = page.errors.filter(e => !/Failed to load resource/.test(e)); ok(!errs.length, errs.join('; '));   // 429 and offline are on purpose
    });
    await ctx.close();
  }
}

// The course list on the Scorecard tab and in Find a course: states, stars, recently played, Near me and 27-hole clubs.
for (const [D, vp] of [['iPhone 320', { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true }], ['iPad', { viewport: { width: 820, height: 1180 }, isMobile: true, hasTouch: true }], ['Mac', { viewport: { width: 1440, height: 900 } }]]) {
  if (ONLY && !D.startsWith(ONLY)) continue;
  const tee = (name, par) => ({ name, rating: 70, slope: 120, yards: par.map(p => p * 90) }), par = Array(18).fill(4);
  const mk = (name, city, state, lat, lon) => ({ id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name, city, state, lat, lon, holes: 18, par, hcp: par.map((_, i) => i + 1), tees: [tee('Blue', par), tee('White', par)] });
  const MANY = { ...LIST, courses: [mk('Zia Mesa', 'Tucson', 'AZ', 32.2, -110.9), mk('Agave', 'Mesa', 'AZ', 33.4, -111.8), mk('Dune Club', 'Indio', 'CA', 33.7, -116.2),
    ...['Elk + Fox', 'Fox + Owl', 'Owl + Elk'].map(n => mk(`Trio Creek (27 holes): ${n}`, 'Golden', 'CO', 39.76, -105.2)), ...Array.from({ length: 30 }, (_, i) => mk(`Filler ${String(i + 1).padStart(2, '0')}`, 'Denver', 'CO', 39.8 + i / 50, -105))] };
  const ctx = await browser.newContext({ ...vp, serviceWorkers: 'block', geolocation: { latitude: 39.75, longitude: -105.19 }, permissions: ['geolocation'] });
  await ctx.route('**/golf/courses.json*', r => r.fulfill({ status: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify(MANY) }));
  const page = await openApp(ctx); current = page; page.setDefaultTimeout(8000);
  await page.waitForFunction(() => window.golf.shared.courses.length === 36);
  const names = at => page.locator(`${at} .clpick b`).allTextContents(), heads = at => page.locator(`${at} .clhead`).allTextContents().then(a => a.join('|'));
  const fits = () => page.evaluate(() => { const p = document.querySelector('#sheet .panel'); return document.documentElement.scrollWidth <= innerWidth && (!p || p.scrollWidth <= p.clientWidth + 1); });
  const card = () => page.click('[data-go=summary] >> visible=true'), view = v => page.check(`[name=ccView][value=${v}]`);
  await test(D, 'course list: states count clubs, and the pick is remembered', async () => {
    await card(); ok(await page.isChecked('[name=ccView][value=areas]'), 'starts on Areas'); await view('list'); ok(await page.getAttribute('#ccQ', 'placeholder') === 'Search 34 courses', 'a 27-hole club counts once');
    ok((await page.locator('#ccState option').allTextContents()).join('|') === 'All states (34)|Arizona (2)|California (1)|Colorado (31)', (await page.locator('#ccState option').allTextContents()).join('|'));
    await page.selectOption('#ccState', 'AZ');
    ok((await names('#ccList')).join() === 'Agave,Zia Mesa' && await heads('#ccList') === 'Arizona', (await names('#ccList')).join());
    ok(await page.evaluate(() => document.activeElement.id) === 'ccState', 'the menu keeps the focus');
    await page.reload(); await page.waitForFunction(() => window.golf && golf.shared.courses.length === 36); await card();
    ok((await names('#ccList')).join() === 'Agave,Zia Mesa', 'remembered');
    await page.fill('#ccQ', 'dune'); ok((await names('#ccList')).join() === 'Dune Club', 'search looks in every state');
    await page.fill('#ccQ', ''); ok((await names('#ccList')).length === 2, 'back to the state'); ok(await fits(), 'fits');
  });
  await test(D, 'course list: starred and recently played courses stay on top', async () => {
    await page.click('#ccList .clstar[data-k^="zia mesa"]');
    ok(await heads('#ccList') === 'Favorites and recent|Arizona' && (await names('#ccList')).join() === 'Zia Mesa,Agave', await heads('#ccList'));
    ok(await page.evaluate(() => golf.settings.favs.length === 1 && document.activeElement.matches('.clstar[aria-pressed=true]')), 'saved, and the star keeps the focus');
    await page.evaluate(() => { const c = golf.shared.courses.find(x => x.name === 'Agave'), lc = { id: 'cl-agave-blue', name: 'Agave', tees: 'Blue', holes: c.par.map(p => ({ par: p })), src: { id: c.id, tee: 'Blue' } };
      golf.db.courses.push(lc); golf.db.rounds.push({ id: 'r1', courseId: lc.id, course: { name: 'Agave' }, date: '2026-12-01', holes: [], updated: 1, finished: true }); });
    await page.selectOption('#ccState', 'All');
    ok((await names('#ccList')).slice(0, 3).join() === 'Zia Mesa,Agave,Dune Club' && /Played recently/.test(await page.locator('#ccList .clpick').nth(1).textContent()), (await names('#ccList')).slice(0, 3).join());
    await page.screenshot({ path: path.join(out, `${D}-course-list.png`) });
    await page.click('#ccList .clstar[aria-pressed=true]'); ok(await page.evaluate(() => golf.settings.favs.length === 0), 'a second tap takes the star off');
    await page.evaluate(() => { golf.db.rounds.length = 0; golf.db.courses.length = 0; });
  });
  await test(D, 'course list: Near me sorts by distance, and a 27-hole club opens to its nines', async () => {
    await page.click('#ccCtl [data-act=listNear][data-v="1"]'); await page.waitForSelector('#ccList .dist');
    ok((await names('#ccList'))[0] === 'Trio Creek' && (await names('#ccList')).length === 34 && /27 holes/.test(await page.locator('#ccList .clpick').first().textContent()), (await names('#ccList'))[0]);
    await page.click('#ccList .clpick >> nth=0');
    ok(await page.locator('.ccnines button').count() === 3 && /Elk \+ Fox/.test(await page.locator('.schead').textContent()), 'nines above the card');
    await page.click('.ccmain [data-act=ccTee][data-t=Blue]'); await page.click('.ccnines button >> nth=1');
    ok(/Fox \+ Owl/.test(await page.locator('.schead').textContent()) && /Blue tees/.test(await page.locator('.ccfoot').textContent()), 'other nines, same tees'); ok(await fits(), 'fits');
    await page.screenshot({ path: path.join(out, `${D}-nines.png`) });
  });
  await test(D, 'course views: areas, map and table, and the card follows the state', async () => {
    const wide = vp.viewport.width >= 900, back = async () => { if (await page.locator('.ccback').isVisible()) await page.click('.ccback'); }, title = () => page.locator('#ccMain .schead b').first().textContent();
    await back(); await page.click('#ccCtl [data-act=listNear][data-v="0"]');
    await view('areas'); await page.selectOption('#ccState', 'All');
    ok((await page.locator('#ccList .ccarea b').allTextContents()).join() === 'Arizona,California,Colorado', 'states to pick from'); await page.click('#ccList .ccarea >> nth=2');
    ok(await page.inputValue('#ccState') === 'CO' && (await names('#ccList')).length === 31, 'one area shows its courses at once');
    const areas = await page.evaluate(() => GolfCourses.areas([['Carson City', 39.16, -119.77], ['Carson City', 39.17, -119.75], ['Reno', 39.5, -119.8], ['Ely', 39.2, -114.9], ['Elko', null, null]].map(([city, lat, lon]) => ({ city, lat, lon })), 'NV').map(a => a.name + ' ' + a.items.length));
    ok(areas.join() === 'Reno & Tahoe 3,Everywhere else 2', areas.join());
    await page.evaluate(() => { const c = golf.shared.courses; window.keep = c.slice(); const mk = (name, city, lat, lon) => c.push({ ...c[0], id: name.toLowerCase().replace(/[^a-z]+/g, '-'), name, city, state: 'NV', lat, lon });
      mk('Palm Park – East', 'Las Vegas', 36.17, -115.2); mk('Palm Park – West', 'Las Vegas', 36.18, -115.2); mk('Ace', 'Henderson', 36.04, -115); mk('Two Nines (27 holes): Red / Blue', 'Las Vegas', 36.1, -115.1); mk('Two Nines (27 holes): Blue / Gold', 'Las Vegas', 36.1, -115.1); mk('Lonely', 'Ely', 39.2, -114.9); });
    await view('list'); await view('areas'); await page.selectOption('#ccState', 'NV');
    ok((await page.locator('#ccList .ccarea').allTextContents()).join() === 'Las Vegas area4›,Everywhere else1›', (await page.locator('#ccList .ccarea').allTextContents()).join());
    ok(await title() === 'Ace', 'the card follows the state: ' + await title());
    await page.click('#ccList .ccarea >> nth=0'); ok((await names('#ccList')).join() === 'Ace,Two Nines' && await page.locator('.ccres button').count() === 2, 'one row for a 27-hole club and for a resort');
    await page.click('.ccres button >> nth=1'); ok(await title() === 'Palm Park – West' && await fits(), 'a resort course opens');
    await page.click('#ccMain .clstar'); ok(await page.evaluate(() => golf.settings.favs.join() === 'palm park – west|las vegas|nv'), 'star above the card'); await page.click('#ccMain .clstar'); await back();
    await view('map'); ok(await title() === 'Palm Park – West' && await page.locator('.ccmap .ar').count() === 1, 'the open course stays'); ok(/Las Vegas area · 4 courses/.test(await heads('#ccList')), await heads('#ccList'));
    await page.screenshot({ path: path.join(out, `${D}-course-map.png`) });
    await page.focus('.ccmap g >> nth=0'); await page.keyboard.press('Enter'); ok((await names('#ccList')).join() === 'Lonely', 'a dot opens the others, from the keyboard too');
    await page.selectOption('#ccState', 'All'); await cc(page, '.ccmap g[data-v=AZ]'); ok(await page.inputValue('#ccState') === 'AZ' && await title() === 'Agave', 'a state on the map'); ok(await fits(), 'fits');
    await view('table'); await page.selectOption('#ccState', 'NV'); const rows = () => page.locator('.cctable td.c-name').allTextContents().then(a => a.map(x => x.trim()).join());
    ok(await rows() === 'Ace,Lonely,Palm Park – East,Palm Park – West,Two Nines', await rows()); await page.click('.cctable th.c-name button'); ok((await rows()).startsWith('Two Nines') && await page.getAttribute('.cctable th.c-name', 'aria-sort') === 'descending', 'sorts');
    if (wide) { await page.selectOption('#ccHoles', '27'); ok(await rows() === 'Two Nines', 'holes'); await page.selectOption('#ccHoles', ''); await page.selectOption('#ccArea', 'Las Vegas'); ok((await rows()).split(',').length === 4, 'area'); }
    ok(!await page.locator('#ccMain').isVisible() && await fits(), 'the table has the page'); await page.screenshot({ path: path.join(out, `${D}-course-table.png`) });
    await page.click('.cctable td.c-name button >> nth=1'); ok(await title() === 'Palm Park – West' && !await page.locator('#ccList').isVisible() && await fits(), 'a course opens its card'); await back(); ok(await page.locator('.cctable').isVisible(), 'and back');
    await page.evaluate(() => { const c = golf.shared.courses; c.splice(0, c.length, ...window.keep); });
    await page.reload(); await page.waitForFunction(() => window.golf && golf.shared.courses.length === 36); await card(); ok(await page.isChecked('[name=ccView][value=table]'), 'the view is remembered');
  });
  await test(D, 'course list: Find a course has the same list, nearest 20 first', async () => {
    await page.click('[data-go=courses] >> visible=true'); await page.click('#courses [data-act=findCourse]'); await page.waitForSelector('#fcList .dist');
    ok((await names('#fcList')).length === 20, 'twenty'); await cc(page, '[data-act=listMore]'); ok((await names('#fcList')).length === 34, 'all');
    await cc(page, '#fcList [data-act=listState][data-v=CA]'); ok((await names('#fcList')).join() === 'Dune Club', 'state in Near me');
    await page.fill('#fcQ', 'fox owl'); ok((await names('#fcList')).join() === 'Trio Creek', 'search by a nine');
    await cc(page, '#fcList .clpick'); ok(await page.getAttribute('#fcList .teepick [aria-pressed=true]', 'data-c') === 'trio-creek-27-holes-fox-owl', 'opens on the nines you typed');
    await cc(page, '[data-act=findNines] >> nth=2'); ok(await fits(), 'fits'); await page.screenshot({ path: path.join(out, `${D}-find-nines.png`) });
    await cc(page, '[data-act=findTee][data-t=White]'); ok(await page.evaluate(() => golf.db.courses[0].name) === 'Trio Creek (27 holes): Owl + Elk', 'the picked nines and tees are added');
    ok(!page.errors.length, page.errors.join('; '));
  });
  await ctx.close();
}

// Short lists: the sheet's script (sheet-script.js, run here with stand-ins for Google's services) sends a list first, then each card.
for (const [D, vp] of [['iPhone 320', { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true }], ['Mac', { viewport: { width: 1440, height: 900 } }]]) {
  if (ONLY && !D.startsWith(ONLY)) continue;
  const H = ['Course', 'Card', 'Row', ...Array.from({ length: 18 }, (_, i) => String(i + 1)), 'Rating', 'Slope', 'Source'], all = v => Array(18).fill(v), hcp = all(0).map((_, i) => i + 1);
  const tabs = { Scorecards: [H], Courses: [['Course', 'City', 'State', 'Latitude', 'Longitude']] };
  for (const n of ['Juniper Run', 'Elk Bend', 'Fox Hill', 'Owl Creek', 'Red Rock', ...Array.from({ length: 25 }, (_, i) => 'Zebra ' + (i + 1))]) {
    tabs.Scorecards.push([n, '', 'Par', ...all(4), '', '', ''], [n, '', 'Handicap', ...hcp, '', '', ''], [n, '', 'Blue', ...all(350), 70.1, 120, ''], [n, '', 'White', ...all(300), 67.2, 110, '']);
    tabs.Courses.push([n, 'Lakeview', 'CO', 39.76, -105.0]);
  }
  for (const k of ['North + South', 'South + West']) tabs.Scorecards.push(['Three Nines', k, 'Par', ...all(4), '', '', ''], ['Three Nines', k, 'Blue', ...all(310), 70, 121, '']);
  const tab = rows => ({ getLastRow: () => rows.length, getLastColumn: () => H.length, getDataRange: () => ({ getValues: () => rows }), getRange: (r, c, n, w) => ({ getValues: () => rows.slice(r - 1, r - 1 + n).map(x => x.slice(c - 1, c - 1 + w)) }) });
  const store = new Map(), blob = b => ({ getBytes: () => b, getDataAsString: () => b.toString() }), gs = vm.createContext({
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getName: () => 'Golf courses', getSheetByName: n => tabs[n] ? tab(tabs[n]) : null }) },
    ContentService: { MimeType: {}, createTextOutput: text => ({ text, setMimeType() { return this; } }) },
    CacheService: { getScriptCache: () => ({ get: k => store.get(k) ?? null, put: (k, v) => store.set(k, v), putAll: o => Object.entries(o).forEach(([k, v]) => store.set(k, v)), getAll: ks => Object.fromEntries(ks.map(k => [k, store.get(k)])), remove: k => store.delete(k) }) },
    Utilities: { newBlob: d => blob(Buffer.from(d)), gzip: b => blob(zlib.gzipSync(b.getBytes())), ungzip: b => blob(zlib.gunzipSync(b.getBytes())), base64Encode: b => b.toString('base64'), base64Decode: s => Buffer.from(s, 'base64') } });
  vm.runInContext(fs.readFileSync(path.join(root, 'sheet-script.js'), 'utf8'), gs);
  siteSheet = 'AKfycbShort_Sheet-0123456789abcd';
  try {
    const ctx = await browser.newContext({ ...vp, serviceWorkers: 'block' }), asked = []; let down = false, hold = true;   // hold: the background read of every card fails
    await ctx.route('**/golf/courses.json*', r => r.fulfill({ status: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ version: '1', courses: [] }) }));
    await ctx.route('https://script.google.com/**', r => { const q = Object.fromEntries(new URL(r.request().url()).searchParams); asked.push(q.cards ? JSON.parse(q.cards).join() : q.fresh ? 'fresh' : q.list ? 'list' : 'all'); if (down || hold && !q.cards && !q.list) return r.abort();
      gs.q = q; r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' }, body: vm.runInContext('doGet({ parameter: q }).text', gs) }); });
    const page = await openApp(ctx); current = page; page.setDefaultTimeout(8000);
    const card = () => page.locator('#ccMain').textContent(), pick = async id => { if (await page.locator('.ccback').isVisible()) await page.click('.ccback'); await cc(page, `#ccList [data-act=ccPick][data-c=${id}]`); };
    const shut = () => page.evaluate(() => { const s = document.querySelector('#sheet'); if (s) s.remove(); });
    await test(D, 'short list: courses come without their cards, and opening one reads only that card', async () => {
      await page.waitForFunction(() => window.golf.site.courses.length === 32); ok(asked[0] === 'list', 'asked for ' + asked);
      await page.click('[data-go=summary] >> visible=true'); await pick('gs-juniper-run');
      await page.waitForFunction(() => /6,300/.test(document.querySelector('#ccMain').textContent)); ok(asked.includes('Juniper Run') && !asked.includes('Fox Hill'), 'asked for ' + asked);
      ok(await page.evaluate(() => { const c = golf.site.courses.find(x => x.id === 'gs-juniper-run'); return !c.slim && c.hcp[2] === 3 && c.tees[1].yards[0] === 300; }), 'the whole card');
      const n = asked.length; await page.reload(); await page.waitForFunction(() => window.golf); await page.click('[data-go=summary] >> visible=true'); await pick('gs-juniper-run');
      ok(/6,300/.test(await card()) && !asked.slice(n).includes('Juniper Run'), 'saved on the device');
      await pick('gs-three-nines-north-south'); await page.waitForFunction(() => /5,580/.test(document.querySelector('#ccMain').textContent)); ok(asked.includes('Three Nines'), 'a card of a club: ' + asked);
    });
    await test(D, 'short list: a changed card is read again, and the old one shows until then', async () => {
      tabs.Scorecards.find(r => r[0] === 'Juniper Run' && r[2] === 'Blue')[3] = 360;
      await page.evaluate(() => golf.reloadList());
      ok(asked.includes('fresh'), 'Reload skips the kept list'); await pick('gs-juniper-run'); await page.waitForFunction(() => /6,310/.test(document.querySelector('#ccMain').textContent));
    });
    await test(D, 'short list: with no signal a missing card says so, and comes with Try again', async () => {
      down = true; await pick('gs-fox-hill'); await page.waitForSelector('[data-act=cardRetry]'); await page.screenshot({ path: path.join(out, `${D}-card-failed.png`) });
      ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scrolling');
      down = false; await cc(page, '[data-act=cardRetry]'); await page.waitForFunction(() => /6,300/.test(document.querySelector('#ccMain').textContent));
    });
    await test(D, 'short list: a starred course is saved for no signal, and picking one waits for its card', async () => {
      if (await page.locator('.ccback').isVisible()) await page.click('.ccback');
      const n = asked.length; await cc(page, '#ccList .clrow:has([data-c=gs-red-rock]) [data-act=fav]'); await page.waitForFunction(() => !golf.site.courses.find(c => c.id === 'gs-red-rock').slim); ok(asked.slice(n).filter(x => x !== 'all').join() === 'Red Rock', asked.slice(n).join());
      await page.click('[data-go=courses] >> visible=true'); await page.click('#courses [data-act=findCourse]'); await cc(page, '#fcList [data-act=listNear][data-v="0"]');
      await cc(page, '[data-act=findPick][data-c=gs-three-nines-north-south]'); await cc(page, '[data-act=findTee]'); await page.waitForFunction(() => golf.db.courses.length === 1);
      ok(await page.evaluate(() => golf.db.courses[0].holes.every(h => h.yards === 310)), 'yards on every hole');
    });
    await test(D, 'short list: a round can start with par only, and its yards fill in later', async () => {
      await shut(); await page.click('[data-go=play] >> visible=true'); down = true; await cc(page, '[data-act=newRound]');
      await cc(page, '#srList [data-act=srPick][data-c=gs-owl-creek]'); ok(/6,300/.test(await page.locator('#srPick').textContent()), 'the tees show their length');
      await cc(page, '#srPick .srtee'); await cc(page, '[data-act=startRound]'); await page.waitForFunction(() => /starts with par only/.test(document.querySelector('#srFoot').textContent));
      await page.screenshot({ path: path.join(out, `${D}-par-only.png`) }); await cc(page, '[data-act=startRound]');
      await page.waitForFunction(() => golf.db.rounds.length === 1); ok(await page.evaluate(() => golf.db.rounds[0].holes.every(h => h.par === 4 && !h.yards)), 'par only');
      down = false; await page.evaluate(() => window.dispatchEvent(new Event('online'))); await page.waitForFunction(() => golf.db.rounds[0].holes.every(h => h.yards === 350 && h.hcp) && !golf.db.rounds[0].bare);
    });
    await test(D, 'short list: the other cards come in the background, and stay for no signal', async () => {
      hold = false; await page.evaluate(() => golf.reloadList()); await page.waitForFunction(() => !golf.site.courses.some(c => c.slim)); ok(asked.includes('all'), 'all at once');
      await page.waitForFunction(() => new Promise(ok => { const o = indexedDB.open('golf-cards', 1); o.onerror = () => ok(false); o.onsuccess = () => { const q = o.result.transaction('cards').objectStore('cards').count(); q.onsuccess = () => { o.result.close(); ok(q.result > 0); }; }; }));
      const n = asked.length; await page.reload(); await page.waitForFunction(() => window.golf && !golf.site.courses.some(c => c.slim)); ok(asked.length === n, 'not read again: ' + asked.slice(n));
      tabs.Scorecards.find(r => r[0] === 'Zebra 9' && r[2] === 'Blue')[3] = 365; await page.evaluate(() => golf.reloadList()); await page.waitForFunction(() => golf.site.courses.find(c => c.name === 'Zebra 9').tees[0].yards[0] === 365);
      ok(asked.slice(n).join() === 'fresh,Zebra 9', 'only the changed card: ' + asked.slice(n));
      down = true; await page.reload(); await page.waitForFunction(() => window.golf && !golf.site.courses.some(c => c.slim || c.old)); ok(await page.evaluate(() => golf.site.courses.find(c => c.name === 'Zebra 9').tees[0].yards[0]) === 365, 'works with no signal');
      const errs = page.errors.filter(e => !/Failed to load resource/.test(e)); ok(!errs.length, errs.join('; '));
    });
    await ctx.close();
  } finally { siteSheet = ''; }
}

// The course list's Google Sheet: everyone gets its courses, with nothing to connect.
for (const [D, vp] of [['iPhone 320', { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true }], ['Mac', { viewport: { width: 1440, height: 900 } }]]) {
  if (ONLY && !D.startsWith(ONLY)) continue;
  const SITE = 'AKfycbSite_Sheet-0123456789abcd', OWN = 'AKfycbOwn_Sheet-0123456789abcd', url = id => `https://script.google.com/macros/s/${id}/exec`;
  const H = ['Course', 'Card', 'Row', ...Array.from({ length: 18 }, (_, i) => String(i + 1)), 'Rating', 'Slope', 'Source'], line = (n, r, v, a = '', b = '') => [n, '', r, ...Array(9).fill(v), ...Array(9).fill(''), a, b, ''];
  const body = (names, slope = 120) => JSON.stringify({ app: 'golf-stats-sheet', v: 1, title: 'Golf courses', tabs: { Scorecards: [H, ...names.flatMap(n => [line(n, 'Par', 4), line(n, 'Blue', 350, 35, slope)])], Courses: [['Course', 'City', 'State', 'Latitude', 'Longitude'], ...names.map(n => [n, 'Lakeview', 'CO', 39.76, -105.0])] } });
  siteSheet = SITE;
  try {
    const ctx = await browser.newContext({ ...vp, serviceWorkers: 'block', geolocation: { latitude: 39.75, longitude: -105.01 }, permissions: ['geolocation'] });
    let mode = 'down', names = ['Juniper Run', 'Elk Bend'], slope = 120, own = names, reads = 0, release = null;
    await ctx.route('**/golf/courses.json*', r => r.fulfill({ status: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify(LIST) }));
    await ctx.route('https://script.google.com/**', async r => { const mine = r.request().url().includes(OWN); if (!mine) reads++;
      if (mode === 'down') return r.abort(); if (mode === 'slow' && !mine) await new Promise(ok => { release = ok; });
      r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' }, body: mine ? body(own) : body(names, slope) }); });
    const page = await openApp(ctx); current = page; page.setDefaultTimeout(8000);
    const shut = () => page.evaluate(() => { const s = document.querySelector('#sheet'); if (s) s.remove(); });
    const find = async () => { await shut(); await page.click('[data-go=courses] >> visible=true'); await page.click('#courses [data-act=findCourse]'); await cc(page, '#fcList [data-act=listNear][data-v="0"]'); };
    const shown = () => page.locator('#fcList .clpick b').allTextContents().then(a => a.sort().join('|'));
    await test(D, 'course list sheet: a first visit works while the sheet is down or slow, then shows its courses', async () => {
      await page.waitForFunction(() => window.golf.shared.courses.length === 3);
      await find(); ok(await shown() === 'Aspen Meadows|Cedar Flats|Pine Hollow', 'the rest of the list works: ' + await shown());
      mode = 'slow'; await cc(page, '[data-act=reloadCourses]'); await page.waitForTimeout(300); ok(await shown() === 'Aspen Meadows|Cedar Flats|Pine Hollow', 'nothing waits for a slow sheet');
      mode = 'ok'; release(); await page.waitForFunction(() => window.golf.site.courses.length === 2);
      await page.waitForFunction(() => document.querySelectorAll('#fcList .clpick').length === 5);
      ok(/^5 courses/.test(await page.locator('#fcInfo').textContent()) && !/SHEET/.test(await page.locator('#fcList').textContent()), 'counted, and not marked as your own sheet');
      ok(/Course locations:.*OpenStreetMap/.test(await page.locator('#sheet').textContent()), 'locations are credited');
      ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scrolling'); await page.screenshot({ path: path.join(out, `${D}-site-sheet.png`) });
      await page.click('[data-c=gs-juniper-run]'); if (await page.locator('[data-act=findTee]').count()) await page.click('[data-act=findTee]');
      await page.waitForFunction(() => window.golf.db.courses.length === 1); ok(/From the course list/.test(await page.locator('#courses .fromlist').textContent()), 'picked from the course list');
      await page.click('[data-go=summary] >> visible=true'); await page.check('[name=ccView][value=list]'); ok(/Elk Bend/.test(await page.locator('#summary .cc').textContent()), 'its cards show on the Scorecard tab');
    });
    await test(D, 'course list sheet: changes reach picked courses, and the copy works when the sheet is down', async () => {
      names = ['Juniper Run', 'Elk Bend', 'New Course']; slope = 131; await find(); await cc(page, '[data-act=reloadCourses]');
      await page.waitForFunction(() => window.golf.site.courses.length === 3); ok(await page.evaluate(() => window.golf.db.courses[0].slope) === 131, 'follows the sheet');
      const n = reads; await page.reload(); await page.waitForFunction(() => window.golf); await find(); ok(reads === n, 'a fresh copy is not read again');
      mode = 'down'; await cc(page, '[data-act=reloadCourses]'); await page.waitForFunction(() => /Using the copy saved/.test(document.body.textContent));
      ok((await shown()).split('|').length === 6, 'copy kept: ' + await shown());
    });
    await test(D, 'course list sheet: connecting a sheet with the same courses does not show them twice', async () => {
      mode = 'ok'; own = ['Juniper Run', 'Elk Bend', 'New Course', 'Only Mine']; await shut(); await page.click('[data-go=courses] >> visible=true'); await page.click('#courses [data-act=mySheet]');
      await page.fill('#msLink', url(OWN)); await cc(page, '[data-act=sheetConnect]'); await page.waitForSelector('[data-act=sheetRead]');
      await find(); ok(await shown() === 'Aspen Meadows|Cedar Flats|Elk Bend|Juniper Run|New Course|Only Mine|Pine Hollow', await shown());
      const errs = page.errors.filter(e => !/Failed to load resource/.test(e)); ok(!errs.length, errs.join('; '));
    });
    await ctx.close();
  } finally { siteSheet = ''; }
}

// Update ready: only a new app version shows it, never the guide that 💬 Ask a question reads.
{
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  const p = await openApp(ctx);
  await test('Offline', 'a changed guide (Ask a question) does not show Update ready; a new version does', async () => {
    await p.evaluate(() => navigator.serviceWorker.ready);
    await p.reload(); await p.waitForFunction(() => !!navigator.serviceWorker.controller);
    serverEdit['how-to.html'] = b => b + '<!-- guide edited -->';
    serverEdit['helpchat.js'] = b => b + '\n// edited';
    try {
      await p.evaluate(() => document.querySelector('#menuBtn').click());
      await p.locator('[data-act="ask"]').first().click();
      await p.fill('#askBody form input', 'How do skins work?'); await p.press('#askBody form input', 'Enter');
      await p.waitForSelector('#askBody .msg.bot .ans'); await p.waitForTimeout(1500);
      ok(!(await p.$('#updPop')), 'popup appeared after Ask a question read the changed guide');
      await p.reload(); await p.waitForTimeout(1500);
      ok(!(await p.$('#updPop')), 'popup appeared after reload');
      serverEdit['golf.js'] = b => b.replace(/const VERSION = '[^']+'/, "const VERSION = '99.0'");
      await p.reload(); await p.waitForSelector('#updPop', { timeout: 5000 });
      ok(/99\.0|version/i.test(await p.textContent('#updPop')), 'popup for the new version');
    } finally { for (const k of Object.keys(serverEdit)) delete serverEdit[k]; }
  });
  await ctx.close();
}

await browser.close();
server.close();
console.log(results.join('\n'));
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
