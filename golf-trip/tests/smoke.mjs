// Smoke test for the Golf Trip Planner: runs the real page, with the sheet script running against a pretend Google Sheet.
//   cd golf-trip/tests && npm install && npx playwright install chromium && npm test
// CHROME=/path/to/chrome uses a browser that is already there. Screenshots go to golf-trip/tests/out/.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import vm from 'node:vm'; import assert from 'node:assert/strict'; import { fileURLToPath } from 'node:url';
const { chromium } = await import(process.env.PW || 'playwright');
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '../..'), out = path.join(here, 'out'); fs.mkdirSync(out, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png' };
const server = http.createServer((q, r) => { let p = path.join(root, decodeURIComponent(q.url.split(/[?#]/)[0])); if (p.endsWith('/')) p += 'index.html'; fs.readFile(p, (e, b) => { r.writeHead(e ? 404 : 200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' }); r.end(e ? '' : b); }); });
await new Promise(r => server.listen(0, r)); const site = `http://localhost:${server.address().port}/golf-trip/`;

// ---- a pretend Google Sheet ----
const { sample } = await import('../sample.js'), { readList } = await import('../lists.js'), data = sample(), sheets = {}, asCells = t => Object.fromEntries(Object.entries(t).map(([n, r]) => [n, r.map(x => x.map(v => ({ v })))])), list = readList(asCells(data.tabs));
assert.equal(list.first, [new Date(new Date().setDate(new Date().getDate() + 49))].map(d => { d.setDate(d.getDate() + (5 - d.getDay() + 7) % 7); return d.toLocaleDateString('en-CA'); })[0]);
assert.equal(readList(asCells(sample(new Date(2027, 10, 12)).tabs)).first, '2027-12-31'); // a trip over New Year
assert.ok(!/palm|canyons|indio/i.test(JSON.stringify(data)));
const mk = (name, rows) => sheets[name] = { rows,
  getLastRow: () => rows.length, setFrozenRows() {}, getDataRange() { return this.getRange(1, 1, rows.length, Math.max(...rows.map(r => r.length))); },
  getRange: (y, x, h = 1, w = 1) => ({ getValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => { const c = rows[y - 1 + i]?.[x - 1 + j]; return (Array.isArray(c) ? c[0] : c) ?? ''; })), getFormulas: () => Array.from({ length: h }, () => Array(w).fill('')),
    getRichTextValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => { const c = rows[y - 1 + i]?.[x - 1 + j]; return typeof c === 'number' ? null : { getLinkUrl: () => Array.isArray(c) ? c[1] : null }; })),
    setValues(v) { v.forEach((r, i) => r.forEach((c, j) => { (rows[y - 1 + i] ||= [])[x - 1 + j] = c; })); return this; }, setFontWeight() {} }) };
for (const [n, r] of Object.entries(data.tabs)) mk(n, r);
const book = { getName: () => 'Our trip', getSheetByName: n => sheets[n] || null, getNumSheets: () => 9, insertSheet: n => mk(n, []) };
const gs = vm.createContext({ SpreadsheetApp: { getActiveSpreadsheet: () => book, flush() {} }, LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }, ContentService: { createTextOutput: t => ({ setMimeType: () => t }), MimeType: {} }, Utilities: {}, Session: {} });
vm.runInContext(fs.readFileSync(path.join(root, 'golf-trip/sheet-script.js'), 'utf8'), gs);
const post = o => JSON.parse(gs.doPost({ postData: { contents: JSON.stringify(o) } }));
assert.match(post({ golfer: '=HYPERLINK("x")', course: 'Heron Lake Golf Club', vote: 'Yes' }).error, /starts with a letter/);
assert.match(post({ golfer: 'Al', course: '=1+1', vote: 'Yes' }).error, /no longer/); assert.match(post({ golfer: 'Al', course: 'Heron Lake Golf Club', vote: 'Hm' }).error, /vote/); assert.ok(!sheets.Votes);

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), errors = [];
async function open(size, hash = '', phone = false) {
  const c = await browser.newContext({ viewport: size, hasTouch: phone, isMobile: phone, permissions: ['clipboard-read', 'clipboard-write'] }), p = await c.newPage();
  p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && !/404|ERR_/.test(m.text()) && errors.push(m.text()));
  await c.route('https://script.google.com/**', r => { const q = r.request(); if (down) return r.abort(); const b = q.method() === 'POST' ? gs.doPost({ postData: { contents: q.postData() } }) : gs.doGet({ parameter: Object.fromEntries(new URL(q.url()).searchParams) }); return r.fulfill({ body: b, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' } }); });
  await p.goto(site + hash); await p.waitForSelector('#steps button'); return p;
}
let down = false; const ID = 'AKfycbTESTTESTTESTTESTTEST', tab = (p, t) => p.click(`#steps button:has-text("${t}")`), count = p => p.textContent('#found h2');
const snug = async (p, n) => { const w = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth]); assert.ok(w[0] <= w[1], `${n}: page is wider than the screen ${w}`); };

// Mac, sample courses
let p = await open({ width: 1440, height: 900 });
assert.match(await p.textContent('.start .panel .row p'), /12 courses/); assert.equal(await p.inputValue('#first'), list.first); assert.equal(await p.inputValue('#state'), 'Sample State'); await p.screenshot({ path: out + '/mac-1.png' });
await tab(p, 'Narrow down'); const wide = await count(p); await p.selectOption('#rate', '4'); await p.check('[value="Full-length only"]'); assert.equal(wide, '10 of 12 courses match'); assert.equal(await count(p), '7 of 12 courses match');
const day = async t => { await p.click(`.seg button:text-is("${t}")`); return parseInt(await count(p)); }; const any = 7, wed = await day('Fri'), thu = await day('Sat'); assert.ok(wed <= any && thu <= any); await day('Any day');
await p.locator('#max').fill('100'); assert.ok(parseInt(await count(p)) < 7); await p.locator('#max').fill('200');
await p.click('[data-c="Old Quarry Golf Course"][data-v="Yes"]'); await p.fill('#ask input', '=bad'); await p.click('#ask .go'); assert.match(await p.textContent('#ask .err'), /letter/); await p.fill('#ask input', 'Alex'); await p.click('#ask .go');
await p.waitForSelector('tr.Yes'); await p.click('[data-c="Pine Shadow Country Club"][data-v="Maybe"]'); await p.screenshot({ path: out + '/mac-2.png' });
// Sorting: headings and the menu agree, blanks go last, and Go through follows the same order
const col = (q, n) => q.$$eval(`.found tbody tr td:nth-of-type(${n})`, t => t.map(x => x.lastChild.textContent.replace(/[~$]/g, ''))), up = l => l.every((x, i) => !i || l[i - 1] === x || x === '–' || +l[i - 1] <= +x);
await p.click('.sorter[data-k="day0"]'); let c1 = await col(p, 3); assert.ok(up(c1), c1.join()); assert.equal(await p.inputValue('#sort'), 'day0:1'); await p.click('.sorter[data-k="day0"]'); c1 = (await col(p, 3)).filter(x => x !== '–'); assert.ok(up(c1.reverse()), c1.join());
await p.selectOption('#sort', 'rating:-1'); assert.ok(up((await col(p, 2)).reverse())); assert.equal(await p.getAttribute('th:has([data-k="rating"])', 'aria-sort'), 'descending');
await p.selectOption('#sort', 'name:1'); const firstName = await p.textContent('.found tbody .name'); await tab(p, 'Go through'); assert.equal(await p.textContent('#course'), firstName); await p.selectOption('#sort', 'rank:1'); await tab(p, 'Narrow down');
await p.click('text=Go through them'); await p.waitForSelector('#course'); const a = await p.textContent('#course'); await p.click('.decide [data-v="Yes"]'); assert.notEqual(await p.textContent('#course'), a); await p.click('.decide >> text=Back'); for (const v of ['Yes', 'Maybe', 'No']) { await p.click(`.decide [data-v="${v}"]`); await p.click('.decide >> text=Back'); const [a1, b1] = await p.$eval(`.decide [data-v="${v}"]`, x => [getComputedStyle(x).color, getComputedStyle(x).backgroundColor]); assert.equal(a1, 'rgb(255, 255, 255)'); assert.notEqual(a1, b1); } await p.click('.decide [data-v="Yes"]'); await p.click('.decide >> text=Back'); await p.screenshot({ path: out + '/mac-6.png' }); await p.click('text=Skip'); await p.click('text=Skip'); await p.screenshot({ path: out + '/mac-3.png' });
await tab(p, 'Picks'); assert.equal(await p.locator('.picks tbody tr').count(), 3); await p.reload(); await p.waitForSelector('#steps button'); await tab(p, 'Picks'); assert.equal(await p.locator('.picks tbody tr').count(), 3);
await p.click('[data-act="remove"][data-c="Pine Shadow Country Club"]'); assert.equal(await p.locator('.picks tbody tr').count(), 2); await p.screenshot({ path: out + '/mac-7.png' });
const [dl] = await Promise.all([p.waitForEvent('download'), p.click('text=Save to Excel')]); await dl.saveAs(out + '/picks.xlsx');
if (process.env.XLSX) { await p.evaluate(() => localStorage.setItem('golftrip.votes:starter', JSON.stringify([['Alex', 'Classic Club', 'Yes'], ['Alex', 'Gone', 'Yes']]))); await tab(p, 'Location'); await p.setInputFiles('#file', process.env.XLSX); await p.waitForSelector('text=from your Excel file'); assert.match(await p.textContent('.start .panel .row p'), new RegExp((process.env.COUNT || 49) + ' courses')); if (!process.env.COUNT) { await tab(p, 'Picks'); assert.match(await p.textContent('.picks tbody'), /^Classic Club/); await tab(p, 'Narrow down'); await p.selectOption('#rate', '4'); await p.check('[value="Full-length only"]'); assert.equal(await count(p), '14 of 49 courses match'); } await p.reload(); await p.waitForSelector('text=from your Excel file'); }
await tab(p, 'Location'); await p.setInputFiles('#file', { name: 'x.xlsx', mimeType: '', buffer: Buffer.from('nope, this is not a workbook at all') }); await p.waitForSelector('.start .err');

// The blank starter file says what is missing; its columns, filled in for another state, load
await tab(p, 'Location'); await p.setInputFiles('#file', path.join(root, 'golf-trip/golf-trip-starter.xlsx')); await p.waitForSelector('.start .err:has-text("No courses found")');
if (process.env.TRIP2) { await p.setInputFiles('#file', process.env.TRIP2); await p.waitForSelector('.file:has-text("2 courses")'); assert.equal(await p.inputValue('#first'), '2027-03-30'); assert.equal(await p.inputValue('#state'), 'Arizona'); await tab(p, 'Narrow down'); const t = (await p.textContent('.found table')).replace(/\s+/g, ' '); assert.match(t, /Tue 30.*Wed 31.*Thu 1/); assert.match(t, /Test North.*\$150.*\$160.*–.*On sale.*Test South.*~\$80.*Opens Mar 16/); await tab(p, 'Location'); await p.click('text=Use the sample courses'); await p.waitForSelector('text=made up, so you can try the app'); }

// Connect a sheet, and vote from a phone by invite
await p.click('[data-to="setup"]'); await p.fill('#sheet', 'https://docs.google.com/spreadsheets/d/abc/edit'); await p.click('#sheetform .go'); assert.match(await p.textContent('#sheeterr'), /link to the sheet itself/);
await p.waitForTimeout(200); await p.click('text=Copy the script'); await p.waitForSelector('#toast:has-text("copied")'); assert.match(await p.evaluate(() => navigator.clipboard.readText()), /@OnlyCurrentDoc/); await p.screenshot({ path: out + '/mac-5.png', fullPage: true });
await p.fill('#sheet', `https://script.google.com/macros/s/${ID}/exec`); await p.click('#sheetform .go'); await p.waitForSelector('text=from a Google Sheet'); await tab(p, 'Narrow down'); await p.click('[data-c="Old Quarry Golf Course"][data-v="Yes"]');
await tab(p, 'Picks'); await p.click('text=Invite golfers'); await p.waitForSelector('#toast:has-text("Invite link copied")'); const link = await p.evaluate(() => navigator.clipboard.readText()); assert.ok(link.endsWith('#sheet=' + ID), link);
const q = await open({ width: 390, height: 844 }, '#sheet=' + ID, true); await q.waitForSelector('#ask[open]'); assert.match(await q.textContent('#ask'), /Alex/); await q.fill('#ask input', 'Sam <b>'); await q.click('#ask .go'); assert.match(await q.textContent('#ask .err'), /letter/); await q.fill('#ask input', 'Sam'); await q.click('#ask .go');
await snug(q, 'start'); await q.screenshot({ path: out + '/phone-1.png' }); await tab(q, 'Narrow down'); await q.click('.vote [data-c="Old Quarry Golf Course"][data-v="Maybe"]'); await q.click('.vote [data-c="Heron Lake Golf Club"][data-v="Yes"]').catch(() => {}); await snug(q, 'list'); await q.screenshot({ path: out + '/phone-2.png' });
await tab(q, 'Go through'); await snug(q, 'review'); await q.screenshot({ path: out + '/phone-3.png' }); await tab(q, 'Picks'); await snug(q, 'picks'); await q.waitForTimeout(300); await q.screenshot({ path: out + '/phone-4.png' });
assert.deepEqual(sheets.Votes.rows.filter(r => r[1].startsWith('Old')).map(r => r.slice(0, 3)), [['Alex', 'Old Quarry Golf Course', 'Yes'], ['Sam', 'Old Quarry Golf Course', 'Maybe']]);
await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.waitForSelector('text=Votes from Alex, Sam'); await p.screenshot({ path: out + '/mac-4.png' });
// Remove takes back only your own vote
await p.click('[data-act="remove"][data-c="Old Quarry Golf Course"]'); await p.waitForFunction(() => !document.querySelector('[data-act="remove"][data-c="Old Quarry Golf Course"]')); await p.waitForTimeout(200); assert.match(await p.textContent('.picks tbody'), /Maybe: Sam/); assert.ok(!/Yes: Alex/.test(await p.textContent('.picks tbody tr:has-text("Old Quarry")'))); assert.equal(sheets.Votes.rows.find(r => r[0] === 'Alex' && r[1].startsWith('Old'))[2], '');
// A vote that doesn't reach the sheet is taken back, and the golfer is told
down = true; await tab(p, 'Narrow down'); await p.click('[data-c="Larkspur Hills (27 holes)"][data-v="Yes"]'); await p.waitForFunction(() => /didn’t reach/.test(document.querySelector('#toast').textContent)); assert.equal(await p.locator('tr.Yes:has-text("Larkspur")').count(), 0);
const z = await open({ width: 390, height: 844 }, '#sheet=' + ID, true); await z.waitForSelector('.err:has-text("didn’t answer")'); assert.ok(z.url().endsWith(ID)); down = false;
for (const w of [700, 1120, 1121]) { const t = await open({ width: w, height: 900 }); await tab(t, 'Narrow down'); await snug(t, 'list ' + w); await tab(t, 'Go through'); await snug(t, 'review ' + w); await t.screenshot({ path: `${out}/w${w}.png` }); }
// The directions page, and every file it and the app link to
for (const [w, n] of [[1440, 'guide-mac'], [390, 'guide-phone']]) { const g = await open({ width: w, height: 900 }); await g.click('text=Read the directions'); await g.waitForSelector('.guide'); await snug(g, n); await g.screenshot({ path: `${out}/${n}.png`, fullPage: true }); for (const u of await g.$$eval('a[href], img', l => l.map(x => x.href || x.src).filter(x => x.startsWith(location.origin)))) assert.ok((await fetch(u)).ok, u); }
assert.deepEqual(errors, []); await browser.close(); server.close(); console.log('All golf trip checks passed.');
