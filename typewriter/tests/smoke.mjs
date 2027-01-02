// Runs the real page at Mac, iPhone and iPad sizes and checks the main jobs: typing, keys on screen, saving, the
// drawer, setup, the typing timer, printing, PDF, sound and opening with no signal.
//
//   cd typewriter/tests && npm install && npx playwright install chromium
//   node smoke.mjs mac          (one part; the others are phones and tablets, and they can run side by side)
//   npm test                      (or: node smoke.mjs; BROWSER=webkit for Safari's engine)
//
// Screenshots and a PDF go to typewriter/tests/out/.
import * as playwright from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const only = process.argv.slice(2), part = (name) => !only.length || only.includes(name);
const engine = process.env.BROWSER || 'chromium', here = path.dirname(fileURLToPath(import.meta.url)), site = path.resolve(here, '..', '..'), out = path.join(here, 'out');
fs.mkdirSync(out, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ttf': 'font/ttf', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  let file = path.join(site, decodeURIComponent(req.url.split('?')[0]));
  if (file.endsWith('/')) file += 'index.html';
  if (!file.startsWith(site)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, body) => { res.writeHead(err ? 404 : 200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }); res.end(body); });
});
await new Promise((r) => server.listen(0, r));
const url = `http://localhost:${server.address().port}/typewriter/`;

let checks = 0, failures = 0;
const check = (name, ok, more) => { checks++; if (!ok) { failures++; console.log('FAILED: ' + name + (more === undefined ? '' : ' ' + JSON.stringify(more))); } };
const browser = await playwright[engine].launch();
const errors = [];
async function open(name, options) {
  const context = await browser.newContext(options), page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('console', (x) => { if (x.type() === 'error') errors.push(`${name}: ${x.text()}`); });
  // Counts sounds, and turns the print box into a note of what would be printed.
  await page.addInitScript(() => {
    window.sounds = 0;
    // Stands in for the iPhone's own setting, and notes what the page asked for.
    Object.defineProperty(navigator, 'audioSession', { configurable: true, value: { get type() { return window.silentWay || 'auto'; }, set type(v) { window.silentWay = v; } } });
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...a) { window.sounds++; return start.apply(this, a); };
    window.print = () => { dispatchEvent(new Event('beforeprint')); window.printed = document.querySelectorAll('#print svg').length; dispatchEvent(new Event('afterprint')); };
  });
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
  return page;
}
const text = (page) => page.evaluate(() => window.typewriter.m.page.text);
const idle = (page) => page.waitForFunction(() => !window.typewriter.m.busy);
// Words stay inside their button or key, with a little room on each side.
const wordsFit = (page) => page.evaluate(() => [...document.querySelectorAll('#bar button, .key.tool .cap')].filter((b) => {
  const words = document.createRange(); words.selectNodeContents(b);
  const w = words.getBoundingClientRect(), r = b.getBoundingClientRect();
  return r.width && (w.left < r.left + 3 || w.right > r.right - 3);
}).map((b) => b.textContent));
// The copyright line, on one line inside the window, with both links.
const legal = (page) => page.evaluate(() => {
  const f = document.getElementById('legal'), r = f.getBoundingClientRect(), a = f.querySelector('a').getBoundingClientRect();
  return f.textContent === '© 2026 Apex Foundry Works. All rights reserved. · Terms · Privacy' && [...f.querySelectorAll('a')].map((b) => b.getAttribute('href')).join() === '../terms/,../terms/#privacy'
    && f.scrollWidth <= innerWidth && Math.abs(r.bottom - innerHeight) < 1 && f.contains(document.elementFromPoint(a.x + a.width / 2, a.y + a.height / 2));
});
const fits = (page) => page.evaluate((innerWidth) => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('#bar button, .key')].every((b) => { const r = b.getBoundingClientRect(); return !r.width || (r.left >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1); }), page.viewportSize().width);
const button = (page, name) => page.getByRole('button', { name, exact: true });

/* ---------- Mac ---------- */
if (part('mac')) {
  const page = await open('mac', { viewport: { width: 1280, height: 800 }, acceptDownloads: true });
  check('mac: no Silent Mode hint', await page.isHidden('#hint'));
  check('mac: nothing typed yet', (await page.textContent('#status')).startsWith('Type on your keyboard'));
  await page.keyboard.type('Dear Ann,');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Cost: 5^ & "up"');       // waits for the carriage, so nothing is lost
  await idle(page);
  check('mac: types', await text(page) === 'Dear Ann,\nCost: 5¢ & "up"', await text(page));
  check('mac: makes sounds', await page.evaluate(() => window.sounds) > 20);
  await page.keyboard.press('Backspace');
  check('mac: the lever machine backs up without erasing', (await text(page)).endsWith('"up"') && await page.textContent('#status') === 'Line 2, column 15');
  await page.keyboard.type('é');
  check('mac: a letter it does not have is refused', !(await text(page)).includes('é'));
  await button(page, 'Red ribbon').click();
  await page.keyboard.press('Tab'); await page.keyboard.type('R');
  check('mac: red ribbon and tab', await page.evaluate(() => { const s = window.typewriter.m.page.lines[1].at(-1); return s.red && s.letter === 'R' && s.column === 15; }));
  check('mac: fits', await fits(page));
  check('mac: words fit their buttons', !(await wordsFit(page)).length, await wordsFit(page));
  await page.waitForTimeout(300); await page.screenshot({ path: path.join(out, 'mac-lever.png') });

  // A click on a button must not leave Return and Space working that button.
  await button(page, 'IBM ball').click();
  await page.keyboard.type('One two'); await page.keyboard.press('Backspace');
  check('mac: the ball machine erases', await text(page) === 'One tw');
  await page.keyboard.press('Enter'); await idle(page);
  check('mac: Return after a click', await page.textContent('#status') === 'Line 2, column 1');
  await page.waitForTimeout(700);
  await page.reload();
  check('mac: pages are kept', await text(page) === 'One tw');
  await button(page, 'Lever').click();
  check('mac: each machine has its own page', (await text(page)).startsWith('Dear Ann,'));

  // Margins
  await button(page, 'Setup').click();
  await page.click('[data-step="left,5"]'); await page.click('[data-spacing="2"]');
  await page.screenshot({ path: path.join(out, 'mac-setup.png') });
  await page.keyboard.press('Escape');
  check('mac: setup', await page.isHidden('#setup') && await page.evaluate(() => { const p = window.typewriter.m.page; return p.left === 5 && p.spacing === 2; }));
  await page.click('#paper');

  // Drawer
  await button(page, 'New sheet').click(); await idle(page);
  check('mac: new sheet', await text(page) === '' && await page.evaluate(() => window.typewriter.m.page.left) === 5);
  await page.keyboard.type('Second'); await page.keyboard.press('Enter'); await idle(page);
  await button(page, 'New sheet').click(); await idle(page);
  await button(page, 'Drawer').click();
  check('mac: two pages in the drawer', await page.locator('.filed').count() === 2);
  await page.locator('.filed').nth(0).click(); await page.locator('.filed').nth(1).click();
  await page.waitForTimeout(200); await page.screenshot({ path: path.join(out, 'mac-drawer.png') });
  check('mac: copyright line under the drawer', await legal(page));
  await page.locator('#drawerBar').getByText('Print').click();
  await page.waitForFunction(() => window.printed);
  check('mac: prints both', await page.evaluate(() => window.printed) === 2);
  const [pdf] = await Promise.all([page.waitForEvent('download'), page.locator('#drawerBar').getByText('Save as PDF').click()]);
  await pdf.saveAs(path.join(out, 'pages.pdf'));
  const bytes = fs.readFileSync(path.join(out, 'pages.pdf'), 'latin1');
  check('mac: PDF', bytes.startsWith('%PDF-1.4') && bytes.includes('/Count 2') && bytes.trimEnd().endsWith('%%EOF'), `${bytes.length} bytes, starts ${JSON.stringify(bytes.slice(0, 12))}, ends ${JSON.stringify(bytes.slice(-12))}`);
  check('mac: PDF name', pdf.suggestedFilename() === 'Typed-pages.pdf', pdf.suggestedFilename());
  await page.locator('.filed').nth(1).click();
  await page.locator('#drawerBar').getByText('Put in machine').click(); await idle(page);
  check('mac: back in the machine', await text(page) === '     Second', await text(page));
  await page.reload(); await button(page, 'Drawer').click();
  check('mac: the drawer is kept', await page.locator('.filed').count() === 1);
  await page.locator('.filed').click();
  await page.locator('#drawerBar').getByText('Throw away').click(); await page.click('#askNo');
  check('mac: keeps the page on Cancel', await page.locator('.filed').count() === 1);
  await page.locator('#drawerBar').getByText('Throw away').click(); await page.click('#askYes');
  await page.waitForFunction(() => !document.querySelector('.filed'));
  await page.keyboard.press('Escape');
  check('mac: Escape closes the drawer', await page.isHidden('#drawer'));

  // Typing timer
  const before = await text(page);
  await button(page, 'Time me').click(); await idle(page);
  check('mac: a passage to copy', await page.isVisible('#passage') && await text(page) === '');
  const line = await page.evaluate(() => window.typewriter.m.test.passage.lines[0]);
  await page.keyboard.type(line.slice(0, 20) + '#', { delay: 10 });
  check('mac: marks a mistake', await page.locator('#passage .wrong').count() === 1);
  await page.screenshot({ path: path.join(out, 'mac-timer.png') });
  await page.evaluate(() => { window.typewriter.m.test.started -= 30; });
  await page.keyboard.press('Escape');
  check('mac: score', /1 mistake in 3\d seconds/.test(await page.textContent('#score')), await page.textContent('#score'));
  await page.reload();
  check('mac: closing during a run brings the real page back', await text(page) === before, await text(page));
  await button(page, 'Time me').click(); await idle(page); await page.keyboard.type('abc');
  await button(page, 'Stop').click(); await idle(page);
  check('mac: stopping early brings the real page back', await text(page) === before);

  // Two tabs
  const other = await page.context().newPage(); await other.goto(url);
  await other.keyboard.type('!'); await other.waitForTimeout(800); await page.waitForTimeout(100);
  check('mac: another tab keeps up', await text(page) === await text(other));
  await other.close();

  if (engine === 'chromium') {
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    await page.context().setOffline(true); await page.reload();
    check('mac: opens with no signal', (await text(page)).includes('Second') && await page.evaluate(() => document.fonts.check('17px "Special Elite"')));
    await page.context().setOffline(false);
  }
  await page.context().close();
}

/* ---------- Phones and tablets ---------- */
const devices = [...(part('phones') ? ['iPhone SE', 'iPhone 13', 'iPhone 13 landscape'] : []), ...(part('tablets') ? ['iPad Mini', 'iPad Mini landscape'] : [])];
for (const name of devices) {
  const device = { ...playwright.devices[name] }; delete device.defaultBrowserType;
  const page = await open(name, device), file = name.toLowerCase().replaceAll(' ', '-');
  for (const k of ['Shift', 'H', 'I', 'Space', '1 or !', 'Return']) await page.getByRole('button', { name: k, exact: true }).first().tap();
  await idle(page);
  check(name + ': taps type', await text(page) === 'Hi 1', await text(page));
  check(name + ': taps make sounds', await page.evaluate(() => window.sounds) >= 6, await page.evaluate(() => window.sounds));
  if (name.startsWith('iPhone')) check(name + ': asks to play in Silent Mode', await page.evaluate(() => window.silentWay === 'playback' && navigator.audioSession.type === 'playback'));
  for (const k of ['O', 'K']) await page.getByRole('button', { name: k, exact: true }).tap();
  check(name + ': fits', await fits(page));
  check(name + ': copyright line', await legal(page));
  check(name + ': words fit their buttons', !(await wordsFit(page)).length, await wordsFit(page));
  await page.waitForTimeout(300); await page.screenshot({ path: path.join(out, file + '.png') });
  if (name.startsWith('iPhone')) {
    check(name + ': Silent Mode hint', await page.isVisible('#hint'));
    await page.tap('#hintClose'); await page.reload();
    check(name + ': the hint stays closed', await page.isHidden('#hint'));
  }
  await button(page, 'Time me').tap(); await idle(page); await page.waitForTimeout(300);
  check(name + ': timer fits', await fits(page));
  check(name + ': copyright line with the timer', await legal(page));
  await page.screenshot({ path: path.join(out, file + '-timer.png') });
  await button(page, 'Cancel').tap(); await idle(page);
  await button(page, 'Pull out page').tap(); await page.waitForTimeout(200);
  check(name + ': copyright line under the page', await legal(page));
  check(name + ': page and its buttons fit', await page.evaluate(() => [...document.querySelectorAll('#sheet button, #sheetPicture')].every((b) => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })));
  await page.screenshot({ path: path.join(out, file + '-page.png') });
  await page.context().close();
}

check('no errors on the page', !errors.length, errors);
console.log(`${checks - failures} of ${checks} checks passed (${engine})`);
await browser.close(); server.close();
process.exit(failures ? 1 : 0);
