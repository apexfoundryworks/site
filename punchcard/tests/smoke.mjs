// Opens the real page at Mac, iPad and iPhone sizes and checks what this site adds around Punch Card, and that
// the app itself works: decks run in every language, a card punched by hand is kept, and it opens with no signal.
//
//   cd punchcard/tests && npm install && npx playwright install chromium
//   npm test                      (BROWSER=webkit for Safari's engine)
//
// Screenshots go to punchcard/tests/out/.
import * as playwright from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const engine = process.env.BROWSER || 'chromium', here = path.dirname(fileURLToPath(import.meta.url)), site = path.resolve(here, '..', '..'), out = path.join(here, 'out');
fs.mkdirSync(out, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  let file = path.join(site, decodeURIComponent(req.url.split('?')[0]));
  if (file.endsWith('/')) file += 'index.html';
  if (!file.startsWith(site)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, body) => { res.writeHead(err ? 404 : 200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'max-age=600' }); res.end(body); });
});
await new Promise((r) => server.listen(0, r));
const home = `http://localhost:${server.address().port}/`, url = home + 'punchcard/';

let checks = 0, failures = 0;
const check = (name, ok, more) => { checks++; if (!ok) { failures++; console.log('FAILED: ' + name + (more === undefined ? '' : ' ' + JSON.stringify(more))); } };
const errors = [];
const browser = await playwright[engine].launch();
async function open(name, options, from = url) {
  const context = await browser.newContext(options), page = await context.newPage();
  page.setDefaultTimeout(15000);
  // Counts sounds, stands in for the iPhone's own setting, and notes what the page asked for.
  await page.addInitScript(() => {
    window.sounds = 0;
    Object.defineProperty(navigator, 'audioSession', { configurable: true, value: { get type() { return window.silentWay || 'auto'; }, set type(v) { window.silentWay = v; } } });
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...a) { window.sounds++; return start.apply(this, a); };
    const play = HTMLMediaElement.prototype.play, pause = HTMLMediaElement.prototype.pause;
    HTMLMediaElement.prototype.play = function () { window.isHeld = true; return play.call(this); };
    HTMLMediaElement.prototype.pause = function () { window.isHeld = false; return pause.call(this); };
  });
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('console', (x) => { if (x.type() === 'error') errors.push(`${name}: ${x.text()}`); });
  await page.goto(from);
  if (from === url) await ready(page);
  return page;
}
const ready = (page) => page.waitForSelector('#app .bar', { timeout: 90000 });
const button = (page, name) => page.getByRole('button', { name, exact: true }).first();
const shot = (page, name) => page.screenshot({ path: path.join(out, `${engine}-${name}.png`) });
// Nothing is wider than the page, and the app ends at the copyright line, which ends at the bottom of the window.
const fits = (page) => page.evaluate(() => { const app = document.querySelector('#app').getBoundingClientRect(), bar = document.querySelector('.apex-back')?.getBoundingClientRect(), legal = document.querySelector('.legal').getBoundingClientRect(); return document.documentElement.scrollWidth <= innerWidth && Math.abs(app.bottom - legal.top) < 1.5 && Math.abs(legal.bottom - innerHeight) < 1.5 && (!bar || Math.abs(bar.bottom - app.top) < 1.5); });
// The copyright line is whole and uncovered on all six screens and in Help, and its links work.
async function legal(page, name) {
  const drawer = page.locator('.drawer'), missing = [];
  for (const screen of ['Read cards', 'Keypunch', 'Run a deck', 'Paper tape', 'Secret message', '3D print', 'Help']) {
    if (await drawer.isVisible()) { await drawer.click(); await page.waitForTimeout(300); }
    await (screen === 'Help' ? button(page, 'Help') : page.locator('.tool', { hasText: screen })).click();
    await page.waitForTimeout(350);
    if (!await page.evaluate(() => {
      const line = document.querySelector('.legal'), box = line.getBoundingClientRect();
      return line.textContent === '© 2026 Apex Foundry Works. All rights reserved. · Terms · Privacy' && line.scrollWidth <= line.clientWidth && box.bottom <= innerHeight + 1
        && [...line.querySelectorAll('a')].every((a) => { const r = a.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === a; });
    })) missing.push(screen);
    await shot(page, `${name}-legal-${screen.toLowerCase().replace(/ /g, '-')}`);
  }
  check(`${name}: the copyright line is on every screen`, !missing.length, missing);
  await button(page, 'Close').click();
  const links = await page.evaluate(async () => Promise.all([...document.querySelectorAll('.legal a')].map(async (a) => { const r = await fetch(a.href), text = await r.text(); return r.ok && (!a.hash || text.includes(`id="${a.hash.slice(1)}"`)); })));
  check(`${name}: Terms and Privacy go somewhere`, links.length === 2 && links.every(Boolean), links);
}
const printed = (page) => page.evaluate(() => [...document.querySelectorAll('.printed')].map((p) => p.textContent.trimEnd()).join('\n'));

// Runs the deck whose name is given, and returns the printout.
async function run(page, name) {
  await page.locator(`.deck button[title="${name}"]`).click();
  await page.keyboard.press('Alt+1'); await page.keyboard.press('Alt+3');
  await page.keyboard.press('Alt+r');
  await page.waitForFunction(() => document.querySelectorAll('.printed').length > 0 && [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Run job' && !b.disabled), null, { timeout: 30000 });
  return printed(page);
}

// A computer
{
  const page = await open('mac', { viewport: { width: 1280, height: 800 } });
  check('the bar goes back to the homepage', await page.locator('.apex-back').textContent() === '‹Apex homepage' && await page.locator('.apex-back').getAttribute('href') === '/');
  check('the app fits under the bar', await fits(page));
  await shot(page, 'mac-keypunch');
  const names = await page.evaluate(() => [...document.querySelectorAll('.deck span')].map((s) => s.textContent));
  const hellos = names.filter((n) => /^Hello/i.test(n));
  check('there is a first deck for each of the ten languages', hellos.length === 10, names);
  for (const name of hellos) { const text = await run(page, name); check(`${name} runs`, /HELLO/i.test(text) && !/ERROR|MACHINE CHECK|TOO MANY/i.test(text), text.slice(0, 300)); }
  check('the last one was C', await page.locator('.titles h1').innerText() === 'Hello C');
  await shot(page, 'mac-run');

  // A card punched on the keyboard is still there after the page is opened again.
  await page.getByRole('button', { name: 'New deck', exact: true }).first().click();
  await page.keyboard.press('Alt+2');
  await page.locator('.bar select').first().selectOption({ label: 'BASIC' }).catch(() => {});
  await page.keyboard.type('10 PRINT "APEX"', { delay: 30 });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1200);
  await page.reload(); await ready(page);
  await page.keyboard.press('Alt+3');
  check('a punched card is kept', (await page.locator('.stack').innerText()).includes('10 PRINT "APEX"'), await page.locator('.stack').innerText());
  await page.keyboard.press('Alt+4'); await page.waitForTimeout(300); await shot(page, 'mac-tape');
  await page.keyboard.press('Alt+6'); await page.waitForTimeout(500); await shot(page, 'mac-3d');

  await legal(page, 'mac');

  // With no signal the saved copy opens.
  if (engine === 'chromium') {
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await page.waitForFunction(async () => !!navigator.serviceWorker.controller && !!await (await caches.open('punchcard-v1')).match('punchcard.wasm'));
    await page.context().setOffline(true);
    await page.reload(); await ready(page);
    check('it opens and runs with no signal', /HELLO/i.test(await run(page, hellos[0])));
    await page.context().setOffline(false);
  }
  await page.context().close();
}

// Phones and tablets
for (const [name, device] of [['iphone', 'iPhone 13'], ['iphone-se', 'iPhone SE'], ['ipad', 'iPad (gen 7)']]) {
  const page = await open(name, { ...playwright.devices[device], defaultBrowserType: undefined });
  check(`${name}: the app fits under the bar`, await fits(page));
  check(`${name}: every key is on the screen`, await page.evaluate(() => [...document.querySelectorAll('.cap')].every((k) => { const r = k.getBoundingClientRect(); return r.width > 20 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })));
  await shot(page, name + '-keypunch');
  // Sound plays in Silent Mode, as in Typewriter and Enigma, and lets go of the phone's sound when it is turned off.
  for (const key of ['A', 'B', 'C']) { await page.locator('.cap', { hasText: new RegExp(`^${key}$`) }).tap(); await page.waitForTimeout(400); }
  check(`${name}: the keys make a sound`, await page.waitForFunction(() => window.sounds > 0, null, { timeout: 8000 }).then(() => true, () => false));
  check(`${name}: asks to play in Silent Mode`, await page.evaluate(() => window.silentWay === 'playback' && window.isHeld));
  const drawer = page.locator('.drawer');
  if (await drawer.isVisible()) { await drawer.click(); await page.waitForTimeout(300); }
  for (const [words, way] of [['Turn sound off', 'auto'], ['Turn sound on', 'playback']]) {
    await page.locator('.wordy').click(); await page.locator('.menu button', { hasText: words }).click();
    check(`${name}: ${words}`, await page.evaluate((way) => window.silentWay === way && window.isHeld === (way === 'playback'), way));
    // Choosing from the menu closes the list on a phone.
    if (await drawer.isVisible() && !await page.locator('.sidebar.shown').count()) { await drawer.click(); await page.waitForTimeout(300); }
  }
  const add = page.locator('#install-spot .a2hs-btn');
  if (engine === 'webkit') {
    check(`${name}: the Add to Home Screen button shows`, await add.isVisible());
    await add.click();
    check(`${name}: its guide opens`, await page.locator('.a2hs-card h2').innerText() === 'Add Punch Card to your Home Screen');
    await shot(page, name + '-guide');
    await page.locator('.a2hs-ok').click();
  }
  await shot(page, name + '-decks');
  await page.locator('.deck button', { hasText: 'Hello FORTRAN' }).first().click();
  if (await drawer.isVisible()) { await drawer.click(); await page.waitForTimeout(300); }
  await page.locator('.tool', { hasText: 'Run a deck' }).click();
  await page.waitForTimeout(300);
  await button(page, 'Run job').click();
  await page.waitForFunction(() => /HELLO/i.test([...document.querySelectorAll('.printed')].map((p) => p.textContent).join()), null, { timeout: 30000 });
  await button(page, 'Run job').waitFor({ timeout: 30000 });
  check(`${name}: still fits after a job`, await fits(page));
  await shot(page, name + '-run');
  // Buttons and menus that share a row are equally tall. Safari makes menus shorter unless told not to.
  const uneven = () => page.evaluate(() => {
    const all = [...document.querySelectorAll('.screen .button, .screen select')].filter((b) => b.offsetParent).map((b) => ({ name: (b.getAttribute('aria-label') || b.textContent).slice(0, 20), box: b.getBoundingClientRect() }));
    const middle = ({ box }) => box.top + box.height / 2;
    return all.flatMap((a) => all.filter((b) => a !== b && Math.abs(middle(a) - middle(b)) < 8 && a.box.height - b.box.height > 1).map((b) => `${b.name} is shorter than ${a.name}`));
  });
  check(`${name}: buttons and menus line up on the printout`, !(await uneven()).length, await uneven());
  const cards = page.locator('.choice button', { hasText: 'Cards (' });
  if (await cards.count()) { await cards.click(); await page.waitForTimeout(200); }
  check(`${name}: buttons and menus line up beside the cards`, !(await uneven()).length, await uneven());
  await shot(page, name + '-cards');
  await legal(page, name);
  await page.context().close();
}

// From the homepage and the app folder
{
  const page = await open('home', { viewport: { width: 1280, height: 800 } }, home);
  check('the homepage links to it three times', await page.locator('a[href="/punchcard/"]').count() >= 3);
  check('its card is with the vintage machines', await page.locator('section[aria-labelledby=vintage] #punchcard').count() === 1);
  check('the homepage no longer says it is coming', await page.locator('.soon-card', { hasText: 'Punch Card' }).count() === 0);
  await page.goto(home + '?view=app');
  await page.locator('.af-app[data-id=punchcard]').click();
  await ready(page);
  check('from the app folder, the bar goes back to the folder', await page.locator('.apex-back').getAttribute('href') === '/?view=app');
  await page.context().close();
}

check('no errors on the page', !errors.length, errors);
await browser.close(); server.close();
console.log(`${engine}: ${checks - failures} of ${checks} checks passed`);
process.exit(failures ? 1 : 0);
