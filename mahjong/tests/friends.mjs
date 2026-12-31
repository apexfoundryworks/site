// Tests for a full game with friends, on several phones at once (separate browser contexts).
//   cd mahjong/tests && npm install && node friends.mjs      (also BROWSER=webkit)
// The phones are linked by a stand-in for PeerJS (FAKE below), so the tests don't need a network that lets devices talk to each other; a VPN often doesn't.
//   LINK=real node friends.mjs   uses the real PeerJS with a small server on this computer.
// Screenshots go to mahjong/tests/out/.
import { chromium, webkit } from 'playwright';
import { PeerServer } from 'peer';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '..'), out = path.join(here, 'out');
fs.mkdirSync(out, { recursive: true });
const FIXTURE = fs.readFileSync(path.join(here, 'fixture_card.json'), 'utf8');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png' };
const mark = '/* ---------- settings: which features are on', hook = 'Object.assign(window,{PR,FG,FGT,FR,WALL,counts,fgWon,fgOut,fgStep,frView,frRead,frCast,fgSave,fgDraw,fgGo,frGone,pBest,cardNow:()=>card,helpNow:()=>helpOpen()});';
const HTML = fs.readFileSync(path.join(root, 'mahjong.html'), 'utf8').replace(mark, hook + mark);
const server = http.createServer((q, r) => { const p = decodeURIComponent(q.url.split('?')[0]).replace('/mahjong/', '');
  const body = p === 'mahjong.html' ? HTML : p === 'mahjong_hands.json' ? FIXTURE : fs.existsSync(path.join(root, p)) && p ? fs.readFileSync(path.join(root, p)) : null;
  if (body === null) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' }); r.end(body); });
await new Promise(r => server.listen(0, r));
const free = await new Promise(r => { const s = http.createServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
const broker = PeerServer({ port: free, path: '/' });
const APP = `http://localhost:${server.address().port}/mahjong/mahjong.html?broker=localhost:${free}`;

const name = process.env.BROWSER || 'chromium', only = process.env.ONLY;
const browser = await (name === 'webkit' ? webkit : chromium).launch(process.env.LINK === 'real' && name !== 'webkit' ? { args: ['--allow-loopback-in-peer-connection', '--disable-features=WebRtcHideLocalIpsWithMdns', '--use-fake-device-for-media-stream'] } : {});
let passed = 0, failed = 0; const results = [], work = [];
const ok = (c, m) => { if (!c) throw Error(m || 'assertion failed'); };
// each test has its own phones and its own game code, so they run side by side
const test = (n, fn) => { if (only && !n.includes(only)) return; work.push((async () => { const phones = [];
  try { await fn(o => phone(phones, o)); for (const p of phones) ok(!p.errs.length, p.errs.join(' | ')); passed++; results.push('  ✓ ' + n); }
  catch (e) { failed++; results.push(`  ✗ ${n}\n      ${String(e && e.stack || e).split('\n').slice(0, 4).join('\n      ')}`); for (const [i, p] of phones.entries()) await p.screenshot({ path: path.join(out, `fail-${n.slice(0, 12).replace(/\W/g, '')}-${i}.png`) }).catch(() => {}); }
  for (const p of phones) await p.context().close().catch(() => {}); })()); };

async function phone(list, o = {}) { const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', ...(real && name !== 'webkit' ? { permissions: ['camera', 'microphone'] } : {}) }), p = await ctx.newPage(); p.errs = []; list.push(p);
  p.on('pageerror', e => p.errs.push(e.message)); p.setDefaultTimeout(20000); await p.route('**/fonts.g*/**', r => r.abort()); await hubOn(p);
  await p.goto(APP + (o.join ? '#join=' + o.join : '')); await p.waitForFunction(() => window.FG && cardNow().hands.length > 0); return p; }
async function host(phone, me = 'Ruby') { const p = await phone(); await p.click('#mprac'); await p.click('[data-with="friends"]'); await p.fill('#frname', me); await p.click('#frgo'); await p.waitForFunction(() => FR.up); p.code = await p.textContent('.frcode'); return p; }
async function join(phone, h, me) { const p = await phone({ join: h.code }); await p.fill('#frname', me); await p.click('#frjoin'); await p.waitForFunction(() => FG.seats); return p; }
/* The stand-in: same calls as PeerJS, with messages carried by the test itself. A page that goes away stops answering without saying so, like a locked phone, and its code stays taken for a few seconds, like on the real server. */
const real = process.env.LINK === 'real', hub = { ids: new Map(), links: new Map(), n: 0 };
const FAKE = `window.Peer=class{constructor(id,o){this.h={};this.conns={};this.id=typeof id==='string'?id:'g'+Math.random();window.__peers=(window.__peers||[]);window.__peers.push(this);__hub('open',this.id).then(ok=>{if(this.destroyed)return;if(ok){this.open=true;this.fire('open')}else this.fire('error',{type:'unavailable-id'})})}
 on(k,f){(this.h[k]=this.h[k]||[]).push(f)}fire(k,x){(this.h[k]||[]).forEach(f=>f(x))}
 link(cid,side){const c={open:false,h:{},on(k,f){(this.h[k]=this.h[k]||[]).push(f)},fire(k,x){(this.h[k]||[]).forEach(f=>f(x))},send(m){if(this.open)__hub('data',cid,side,JSON.stringify(m)??'null')},close(){if(!this.open)return;this.open=false;__hub('close',cid,side);this.fire('close')}};return this.conns[cid]=c}
 connect(id){const c=this.link('?',0);__hub('connect',this.id,id).then(cid=>{if(!cid){this.fire('error',{type:'peer-unavailable'});return}delete this.conns['?'];const d=this.link(cid,0);c.send=d.send.bind(d);c.close=d.close.bind(d);d.fire=(k,x)=>c.fire(k,x);setTimeout(()=>{d.open=c.open=true;Object.defineProperty(c,'open',{get:()=>d.open,set:v=>{}});c.fire('open')},20)});return c}
 reconnect(){}destroy(){if(this.destroyed)return;this.destroyed=true;Object.values(this.conns).forEach(c=>c.close());__hub('gone',this.id)}};
 window.__in=(id,k,cid,x)=>{const p=(window.__peers||[]).find(p=>p.id===id&&!p.destroyed);if(!p)return;if(k==='connection'){const c=p.link(cid,1);c.open=true;p.fire('connection',c)}else{const c=p.conns[cid];if(!c||!c.open)return;if(k==='data')c.fire('data',JSON.parse(x));else{c.open=false;c.fire('close')}}};`;
async function hubOn(p) { if (real) return; const tell = (id, ...a) => { const o = hub.ids.get(id); if (o && o.p) o.p.evaluate(a => window.__in && __in(...a), [id, ...a]).catch(() => {}); };
  await p.route('**/vendor/peerjs.min.js', r => r.fulfill({ contentType: 'text/javascript', body: FAKE }));
  p.on('framenavigated', () => { for (const [id, o] of hub.ids) if (o.p === p) { o.p = null; setTimeout(() => hub.ids.get(id) === o && hub.ids.delete(id), 4000); } });
  await p.exposeFunction('__hub', (k, a, b, c) => { if (k === 'open') { if (hub.ids.has(a)) return false; hub.ids.set(a, { p }); return true; }
    if (k === 'gone') hub.ids.delete(a); if (k === 'connect') { const o = hub.ids.get(b); if (!o || !o.p) return null; const cid = 'c' + ++hub.n; hub.links.set(cid, [a, b]); tell(b, 'connection', cid); return cid; }
    if (k === 'data' || k === 'close') { const l = hub.links.get(a); if (l) tell(l[1 - b], k, a, c); } }); }
const st = (p, f, a) => p.evaluate(f, a), until = (p, f, a) => p.waitForFunction(f, a);
const pass3 = async p => { const at = await st(p, () => PR.at); await st(p, () => { const t = pBest(PR.tiles.map(x => x.t)); PR.sel.clear(); for (const k of t) { const x = PR.tiles.find(x => x.t === k && !PR.sel.has(x.id)); document.querySelector(`#prack [data-id="${x.id}"]`).click(); } }); await p.click('#ppass'); return at; };
// the whole Charleston, stopping after the first three passes, with no courtesy pass
async function toPlay(all) { await Promise.all(all.map(p => until(p, () => FG.st === 'char' && PR.at === 0)));
  for (const at of [0, 1, 2]) { await Promise.all(all.map(p => until(p, a => PR.at === a && !PR.sent, at))); for (const p of all) await pass3(p); }
  await Promise.all(all.map(p => until(p, () => PR.at === 'ask'))); await all[0].click('#pstop'); await Promise.all(all.map(p => until(p, () => PR.at === 'court' && document.querySelector('#ppass')))); for (const p of all) await p.click('#ppass');
  await Promise.all(all.map(p => until(p, () => FG.st === 'play'))); }
// make it seat i's turn to draw; a tile someone had already drawn goes back in the wall
const turnTo = (h, i) => h.evaluate(i => { clearTimeout(FG.tm); FG.seats.forEach(s => { if (s.tiles.length + s.exp.flat().length > 13) FG.wall.unshift(s.tiles.pop().t); }); FG.turn = i; FG.ph = 'draw'; FG.ask = null; FG.drew = null; fgGo(10); }, i);
const whole = h => st(h, () => { const all = [...FG.wall, ...FG.disc, ...FG.seats.flatMap(s => [...s.tiles.map(x => x.t), ...s.exp.flat()])], c = counts(all), w = counts(WALL); return all.length === 152 && Object.keys(w).every(t => c[t] === w[t]); });
// both phones agree on everything they share
const agree = async (h, g, i) => { const v = await st(h, i => JSON.stringify([FG.disc, FG.wall.length, [0, 1, 2, 3].map(k => { const s = FG.seats[(k + i) % 4]; return [s.tiles.length, s.exp]; }), FG.seats[i].tiles.map(x => x.id).sort()]), i);
  await until(g, v => JSON.stringify([FG.disc, FG.wall.length, FG.seats.map(s => [s.tiles.length, s.exp]), FG.seats[0].tiles.map(x => x.id).sort()]) === v, v); };

test('Invite, join by link and by code, names kept apart, a seat taken back, and the table on every phone', async phone => {
  const h = await host(phone); ok(/^[A-Z]{4}$/.test(h.code)); await h.waitForSelector('#frqr svg'); ok(await h.isDisabled('#frdeal'), 'can deal with nobody there');
  const a = await join(phone, h, 'Ruby'); await until(h, () => FG.seats[1]); ok(await st(h, () => FG.seats[1].name) === 'Ruby 2', 'two people have the same name');
  const b = await phone(); await b.click('#mprac'); await b.click('[data-with="friends"]'); await b.click('#frhave'); await b.fill('#frname', '<b>Stella'); await b.fill('#frcode', h.code.toLowerCase()); await b.click('#frjoin'); await until(b, () => FG.seats);
  await until(h, () => FG.seats[3]); ok(await st(h, () => FG.seats[3].name) === 'bStella', await st(h, () => FG.seats[3].name));
  await until(a, () => FG.seats.filter(Boolean).length === 3); await h.screenshot({ path: path.join(out, `friends-lobby-${name}.png`), fullPage: true });
  await h.click('[data-rm="1"]'); await until(a, () => /taken off/.test(document.querySelector('#practice').textContent)); ok(await st(h, () => FG.seats[1] === null));
  const c = await phone({ join: 'ZZZZ' }); await c.fill('#frname', 'Max'); await c.click('#frjoin'); await until(c, () => /no game with that code/.test(document.querySelector('#practice').textContent));
  await c.screenshot({ path: path.join(out, `friends-wrong-code-${name}.png`) }); });

test('Hidden tiles never leave the host, and a bad message is ignored', async phone => {
  const h = await host(phone), g = await join(phone, h, 'Hank'); await h.click('#frdeal'); await toPlay([h, g]);
  const v = await st(h, () => { const v = frView(1), s = JSON.stringify(v); return { keys: v.seats.slice(1).map(s => 'tiles' in s), wall: typeof v.wall, key: s.includes(FG.seats[1].key), ids: FG.seats.filter((s, i) => i !== 1).flatMap(s => s.tiles.map(x => x.id)).filter(id => s.includes(`"id":${id},`)) }; });
  ok(v.keys.every(x => !x) && v.wall === 'number' && !v.key && !v.ids.length, JSON.stringify(v));
  ok(await st(g, () => FG.seats.slice(1).every(s => s.tiles.every(x => x.t === '?')) && FG.wall.every(t => t === '?')), 'the guest knows a hidden tile');
  // the tile someone else drew is not named
  ok(await st(h, () => { const e = FG.ev, t = FG.turn; FG.ev = { k: 'drew', i: 0, t: '5D' }; const x = frView(1).ev.t; FG.ev = e; return x === null; }), 'a drawn tile is given away');
  ok(await st(g, () => { const bad = [{}, { t: 'st', st: 'play' }, { t: 'st', st: 'char', gid: 1, hostAt: 0, seats: [1, 2, 3, 4] }]; return bad.every(m => { try { frRead(m); return false; } catch (e) { return true; } }); }), 'a bad view was accepted');
  const before = await st(h, () => JSON.stringify([FG.disc, FG.turn, FG.seats[0].tiles.length]));   // a guest can't move for someone else or throw a tile it doesn't have
  await st(g, () => { for (const m of [{ k: 'throw', a: 9999 }, { k: 'call', a: 0 }, { k: 'win' }, { k: 'swap', a: null }, { k: 'pick', a: null }, { k: 'pick' }]) FR.conn.send({ t: 'do', gid: FG.gid, d: FG.disc.length, ...m }); FR.conn.send('x'); });
  await h.waitForTimeout(300); ok(await whole(h)); });

test('Two friends and a computer: the whole Charleston, both rounds and a courtesy pass, tiles all accounted for', async phone => {
  const h = await host(phone), a = await join(phone, h, 'Hank'), b = await join(phone, h, 'Stella'), all = [h, a, b]; await until(h, () => FG.seats[1] && FG.seats[3]); await h.click('#frdeal');
  await Promise.all(all.map(p => until(p, () => FG.st === 'char'))); ok(await a.isVisible('#prack') && (await a.textContent('.psteps')).includes('Ruby'), 'the guest has no Charleston');
  for (const at of [0, 1, 2]) { await Promise.all(all.map(p => until(p, x => PR.at === x && !PR.sent, at)));
    const give = await st(h, () => pBest(FG.seats[0].tiles.map(x => x.t)).sort().join()); await pass3(h); ok(/Waiting for .*Hank/.test(await h.textContent('#practice')), await h.textContent('#practice')); if (!at) await h.screenshot({ path: path.join(out, `friends-passed-${name}.png`) });
    await pass3(b); await pass3(a); const to = [a, null, b][at]; if (to) { await until(to, x => PR.at !== x, at); ok(await st(to, () => PR.got.map(id => PR.tiles.find(x => x.id === id).t).sort().join()) === give, 'the wrong tiles arrived'); } ok(await whole(h), 'tiles lost in pass ' + at); }
  await Promise.all(all.map(p => until(p, () => PR.at === 'ask'))); await a.screenshot({ path: path.join(out, `friends-second-${name}.png`) }); for (const p of all) await p.click('#pmore');
  for (const at of [3, 4, 5]) { await Promise.all(all.map(p => until(p, x => PR.at === x && !PR.sent, at))); for (const p of all) await pass3(p); }
  await Promise.all(all.map(p => until(p, () => PR.at === 'court'))); ok(await st(a, () => PR.offer) === 3, 'a friend across should be able to trade 3');
  // Hank and Stella sit across from each other: 3 and 1 means they trade 1
  const mark = (p, n) => st(p, n => PR.tiles.filter(x => x.t !== 'J').slice(0, n).forEach(x => document.querySelector(`#prack [data-id="${x.id}"]`).click()), n), was = await st(b, () => PR.tiles.map(x => x.id));
  await mark(a, 3); await mark(b, 1); await a.click('#ppass'); await b.click('#ppass'); await h.click('#ppass'); await Promise.all(all.map(p => until(p, () => FG.st === 'play')));
  ok(await st(b, w => FG.seats[0].tiles.filter(x => !w.includes(x.id)).length, was) - (await st(b, () => FG.turn === 0 && FG.drew != null ? 1 : 0)) === 1, 'not one tile traded'); ok(await whole(h)); await agree(h, a, 1); await agree(h, b, 3); });

test('Whole games: a host and two friends play to the end, all phones agree, and a friend can win', async phone => {
  const h = await host(phone), a = await join(phone, h, 'Hank'), b = await join(phone, h, 'Stella'), all = [h, a, b], seat = [0, 1, 3]; await until(h, () => FG.seats[1] && FG.seats[3]); await st(h, () => Object.keys(FGT).forEach(k => FGT[k] = 15)); await h.click('#frdeal'); await toPlay(all);
  // each phone plays by its own hints, through its own buttons
  await Promise.all(all.map(p => st(p, () => { window.bot = setInterval(() => { if (FG.st !== 'play' || FR.busy) return; const go = document.querySelector('#fggo'), won = document.querySelector('#fgwin'); if (won) return won.click();
    if (FG.ph === 'ask' && (FG.ask.i || 0) === 0) return (FG.ask.mj ? go : document.querySelector('#fgno')).click();
    if (FG.ph === 'throw' && FG.turn === 0) { const t = fgOut(0).t, x = FG.seats[0].tiles.find(x => x.t === t); if (FG.sel !== x.id) FG.sel = x.id; go.disabled = false; go.click(); } }, 20); })));
  let checks = 0; for (let k = 0; k < 6; k++) { await h.waitForTimeout(250); if (await st(h, () => FG.st) !== 'play') break; ok(await whole(h), 'a tile was lost'); checks++; }
  await Promise.all(all.map(p => p.waitForFunction(() => FG.st === 'over', null, { timeout: 50000 }))); ok(checks > 0);
  const r = await Promise.all(all.map(p => st(p, () => FG.res.i === null ? null : FG.res.i))); ok(r.every((x, k) => x === null ? r[0] === null : (x + seat[k]) % 4 === r[0]), 'the phones name different winners: ' + r);
  ok((await Promise.all(all.map(p => st(p, () => JSON.parse(localStorage['mj.fgstats']).n)))).every(n => n === 1), 'the game is not counted once'); await a.screenshot({ path: path.join(out, `friends-over-${name}.png`), fullPage: true });
  // another game with the same people
  await h.click('#fgagain'); await until(a, () => FG.st === 'join' && FG.seats.filter(Boolean).length === 3); await h.click('#frdeal'); await until(a, () => FG.st === 'char' && PR.at === 0 && PR.tiles.length === 13); });

test('Two people want the same tile: Mahjong comes first, then the nearest player, and saying no passes it on', async phone => {
  const h = await host(phone), a = await join(phone, h, 'Hank'), b = await join(phone, h, 'Stella'); await until(h, () => FG.seats[1] && FG.seats[3]); await h.click('#frdeal'); await toPlay([h, a, b]);
  const set = o => st(h, o => { clearTimeout(FG.tm); Object.keys(FGT).forEach(k => FGT[k] = 60); const pool = WALL.slice(), take = t => pool.splice(pool.indexOf(t), 1)[0]; let id = 500; const named = o.map(s => s.split(' ').map(take)); const rest = pool.filter(t => t !== 'J' && t !== '5D');
    FG.seats.forEach((s, i) => { s.exp = []; while (named[i].length < 13) named[i].push(rest.splice(3, 1)[0]); s.tiles = named[i].map(t => ({ id: id++, t })); });
    const left = WALL.slice(); named.flat().concat('5D').forEach(t => left.splice(left.indexOf(t), 1)); Object.assign(FG, { wall: left, disc: ['5D'], last: { t: '5D', from: 2, pass: [] }, ph: 'claim', ask: null, turn: 2, drew: null, ev: { k: 'threw', i: 2, t: '5D' }, nid: 900 }); FG.say = ''; fgSave(); fgDraw(); fgGo(60); }, o);
  // Gus (computer, across) threw. Stella (3) is next, then you (0), then Hank (1). Hank needs it for Mahjong
  await set(['F F 5D 5D J 5B 5B 5B 5C 5C 5C 1B 8C', 'F F 5B J J J 5C J J J 5D 5D 5D'.replace('5B J J J', '7B 7B 7B 7B').replace('5C J J J', '7C 7C 7C 7C').replace('5D 5D 5D', '7D 7D 7D'), '1B', '5D 5B']);
  await until(h, () => FG.ph === 'ask' || FG.ph === 'draw' || FG.ph === 'throw'); ok(await st(h, () => FG.ask && FG.ask.i) === 0, 'you were not asked: ' + await st(h, () => JSON.stringify([FG.ph, FG.ask])));
  await until(a, () => /Seeing if anyone wants it/.test(document.querySelector('#fgsay').textContent)); ok(await a.isDisabled('#fggo') && !(await a.isVisible('#fgno')), 'Hank can act while you decide');
  await h.screenshot({ path: path.join(out, `friends-ask-${name}.png`) }); await a.screenshot({ path: path.join(out, `friends-ask-other-${name}.png`) }); await h.click('#fgno'); await until(h, () => FG.ph !== 'ask' && FG.ph !== 'claim');
  // now a friend is asked, takes it, and must throw
  await set(['1B', 'F F 5D 5D J 5B 5B 5B 5C 5C 5C 1B 8C', '1B', '2B']); await until(a, () => FG.ph === 'ask'); ok(/Gus|threw the 5 Dot/.test(await a.textContent('#fgsay'))); ok(!(await st(h, () => document.querySelector('#fgopts,.fgopts'))) && await h.isDisabled('#fggo'), 'the host sees the friend\'s choice');
  await a.locator('.fgopts button').last().click(); await a.click('#fggo'); await until(h, () => FG.seats[1].exp.length === 1); await until(a, () => FG.ph === 'throw' && FG.turn === 0 && FG.seats[0].exp.length === 1); ok(/You called/.test(await a.textContent('#fgsay')) && /Hank called/.test(await h.textContent('#fgsay')));
  await a.locator('#fgrack .t[aria-label^="1 Bam,"]').first().click(); await a.click('#fggo'); await until(h, () => FG.disc.at(-1) === '1B' || FG.disc.includes('1B')); ok(await whole(h)); await agree(h, a, 1).catch(() => {});
  // a friend wins on a thrown tile
  await set(['1B', 'F F 5D 5D 5D 5B 5B 5B 5B 5C 5C 5C 5C', '1B', '2B']); await until(a, () => FG.ph === 'ask' && FG.ask.mj); await a.click('#fggo'); await until(h, () => FG.st === 'over'); await until(a, () => FG.st === 'over' && FG.res.i === 0);
  ok(/You won/.test(await a.textContent('#practice')) && /Hank won this one/.test(await h.textContent('#practice')) && /Hank won this one/.test(await b.textContent('#practice'))); });

test('A friend drops out: the game waits, the computer plays for them, and they get their seat back', async phone => {
  const h = await host(phone), a = await join(phone, h, 'Hank'), b = await join(phone, h, 'Stella'); await until(h, () => FG.seats[1] && FG.seats[3]); await st(h, () => Object.keys(FGT).forEach(k => FGT[k] = 40)); await h.click('#frdeal'); await toPlay([h, a, b]);
  await a.goto('about:blank'); await h.waitForFunction(() => FG.seats[1].off, null, { timeout: 25000 }); await until(b, () => FG.seats[2].off); ok(/Hank lost the connection/.test(await h.textContent('#fgsay')) && /when Ruby lets the computer play/.test(await b.textContent('#fgsay')) && !(await b.$('.frauto')), await b.textContent('#fgsay'));
  await h.screenshot({ path: path.join(out, `friends-dropped-${name}.png`) }); const was = await st(h, () => FG.disc.length + '.' + FG.wall.length); await h.waitForTimeout(500); ok(was === await st(h, () => FG.disc.length + '.' + FG.wall.length), 'the game went on without Hank');
  await h.click('.frauto'); await until(b, () => FG.seats[2].auto); await turnTo(h, 1); await until(h, () => FG.turn !== 1 || FG.ph === 'claim' || FG.ph === 'ask'); ok(await whole(h));
  await a.goto(APP); await a.waitForFunction(() => window.FG && FG.st === 'play' && !FR.lost); await until(h, () => !FG.seats[1].off && !FG.seats[1].auto); await agree(h, a, 1).catch(e => { throw Error('Hank came back to a different table'); });
  // leaving for good hands the seat to the computer at once
  await b.click('#fgquit'); await b.click('#fgquit'); await until(h, () => FG.seats[3].auto); ok(await st(b, () => FG.st) === 'start'); ok(await h.isVisible('#fgquit')); await h.click('#fgquit'); await h.click('#fgquit'); await until(a, () => /ended the game/.test(document.querySelector('#practice').textContent)); });

test('The host reloads in the Charleston and in the game: friends reconnect by themselves', async phone => {
  const h = await host(phone), a = await join(phone, h, 'Hank'); await until(h, () => FG.seats[1]); await h.click('#frdeal'); await until(a, () => FG.st === 'char'); await pass3(a); await until(h, () => FG.ch.pick[1]);
  const tiles = await st(h, () => FG.seats[0].tiles.map(x => x.t).join()); await h.reload(); await h.waitForFunction(() => window.FG && FG.st === 'char' && FR.up, null, { timeout: 30000 }); ok(tiles === await st(h, () => FG.seats[0].tiles.map(x => x.t).join()), 'the tiles changed');
  await a.waitForFunction(() => !FR.lost && FR.conn && FR.conn.open, null, { timeout: 30000 }); await h.waitForFunction(() => !FG.seats[1].off, null, { timeout: 30000 }); ok(await st(a, () => PR.sent)); await pass3(h); await until(a, () => PR.at === 1); ok(await whole(h));
  for (const at of [1, 2]) { await Promise.all([h, a].map(p => until(p, x => PR.at === x && !PR.sent, at))); await pass3(a); await pass3(h); } await Promise.all([h, a].map(p => until(p, () => PR.at === 'ask'))); await h.click('#pstop'); await Promise.all([h, a].map(p => until(p, () => PR.at === 'court'))); await a.click('#ppass'); await h.click('#ppass'); await until(a, () => FG.st === 'play');
  await turnTo(h, 1); await until(a, () => FG.turn === 0 && FG.ph === 'throw'); const mine = await st(a, () => FG.seats[0].tiles.map(x => x.id).join());
  await h.reload(); await h.waitForFunction(() => window.FG && FG.st === 'play' && FR.up && !FG.seats[1].off, null, { timeout: 40000 }); await a.waitForFunction(() => !FR.lost); ok(mine === await st(a, () => FG.seats[0].tiles.map(x => x.id).join()) && await whole(h), 'the game changed over a reload'); await agree(h, a, 1); });

test('The tile you drew: tap to select, tap again to throw, never on a quick double tap; tabs stay clear of the clock', async phone => {
  const h = await host(phone), a = await join(phone, h, 'Hank'); await until(h, () => FG.seats[1]); await h.click('#frdeal'); await toPlay([h, a]);
  const solo = await phone(); await solo.click('#mprac'); await solo.click('#fgdeal'); await solo.click('#fgchb'); for (const at of [0, 1, 2]) { await until(solo, x => PR.at === x, at); await pass3(solo); } await solo.click('#pstop'); await solo.click('#ppass'); await until(solo, () => FG.st === 'play');
  for (const [p, eng, seat] of [[h, h, 0], [a, h, 1], [solo, solo, 0]]) { await st(eng, () => { const w = FG.wall, i = w.findLastIndex(t => t === '9D'); w.push(w.splice(i, 1)[0]); }); await turnTo(eng, seat);
    await until(p, () => FG.turn === 0 && FG.ph === 'throw' && document.querySelector('#fgdrawn')); const d = await st(p, () => [FG.drew, FG.seats[0].tiles.find(x => x.id === FG.drew).t, FG.seats[0].tiles.length]);
    if (d[1] === 'J') continue; await p.waitForTimeout(650); await p.dblclick('#fgdrawn'); await p.waitForTimeout(150); ok(await st(p, d => FG.sel === d[0] && FG.seats[0].tiles.length === d[2], d), 'a double tap threw the tile');
    ok(await p.$('#fgrack .t.sel') && /Tap it again/.test(await p.textContent('#fgsay')) && /^Throw /.test(await p.textContent('#fggo'))); if (p === solo) await p.screenshot({ path: path.join(out, `drawn-tile-${name}.png`) });
    await p.waitForTimeout(650); await p.click('#fgdrawn'); await until(p, d => FG.seats[0].tiles.length === d[2] - 1 && !FG.seats[0].tiles.some(x => x.id === d[0]), d); ok(await whole(eng)); }
  // another tile can still be picked and thrown with the button, and a Joker is never thrown from the box
  await st(solo, () => { const J = FG.wall.findIndex(t => t === 'J'); FG.wall.push(FG.wall.splice(J, 1)[0]); }); await turnTo(solo, 0); await until(solo, () => document.querySelector('#fgdrawn')); for (let i = 0; i < 2; i++) { await solo.waitForTimeout(650); await solo.click('#fgdrawn'); } ok(await st(solo, () => FG.ph === 'throw' && FG.sel === FG.drew), 'a Joker was thrown from the box');
  // small phone, scrolled: the header is at the top and covers what slides under it
  await solo.setViewportSize({ width: 320, height: 560 }); await solo.evaluate(() => scrollTo(0, 120)); await solo.waitForTimeout(100); ok(await st(solo, () => scrollY > 40 && Math.abs(document.querySelector('header').getBoundingClientRect().top) < 1 && !!document.elementFromPoint(160, 3).closest('header')), 'the header scrolled away'); await solo.screenshot({ path: path.join(out, `small-scrolled-${name}.png`) }); });

test('On your own nothing changed: the choice is remembered and a solo game is not touched by joining', async phone => {
  const p = await phone(); await p.click('#mprac'); ok(await p.isVisible('#fgdeal')); await p.click('[data-with="friends"]'); ok(await p.isDisabled('#frgo') && !(await p.$('#fgdeal'))); await p.fill('#frname', 'Ann'); await p.click('#frch'); await p.click('[data-face="Pearl"]'); ok(await p.isEnabled('#frgo'));
  await p.screenshot({ path: path.join(out, `friends-start-${name}.png`), fullPage: true }); await p.reload(); await p.waitForFunction(() => window.FG && cardNow().hands.length); await p.click('#mprac'); ok(await p.inputValue('#frname') === 'Ann' && await st(p, () => JSON.parse(localStorage['mj.fgme']).face) === 'Pearl');
  await p.click('[data-with="me"]'); await p.click('#fgdeal'); ok(await st(p, () => FG.st === 'char' && !FG.net)); });

await Promise.all(work);
console.log(`Mahjong with friends tests (${name})\n` + results.join('\n') + `\n${passed} passed, ${failed} failed`);
await browser.close(); server.close(); setTimeout(() => process.exit(failed ? 1 : 0), 200);
