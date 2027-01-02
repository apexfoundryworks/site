import { readList, readExcel, writeExcel } from './lists.js';
import { sample } from './sample.js';
import { MAIN, EXTRA, wrong, load, request } from './request.js';
import { FEATURES } from './features.js';
import { steps, COUNT, LAST } from './once.js';
const VERSION = '1.31'; // the same as data-version for golf-trip on the home page, and VERSION in sw.js

const $ = s => document.querySelector(s), VOTES = ['Yes', 'Maybe', 'No'], TIMES = ['Morning', 'Noon–2', 'After 2'], TOP = 450;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
const keep = { get(k, d) { try { return JSON.parse(localStorage.getItem('golftrip.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('golftrip.' + k, JSON.stringify(v)); } catch { /* private mode or full */ } }, del(k) { try { localStorage.removeItem('golftrip.' + k); } catch { /* private mode */ } } };
const FILTERS = { day: 0, time: 0, max: 200, rate: 0, drive: 0, hard: 0, voter: '', votes: '', fit: '', types: ['Public', 'Resort', 'Semi-private'], flags: [], sort: 'rank:1' };
const GROUP = { golfers: [], owner: false, drives: null, script: 0, many: false, paidBack: [], checks: [], voteBy: '', sets: [], limits: [], orders: [], todo: { list: [], hide: [] }, adding: false, edit: '', away: '', old: false, got: 0 };
const S = { list: null, src: null, votes: [], view: 'start', f: { ...FILTERS }, cities: [], state: '', first: '', at: '', me: keep.get('me', ''), err: '', picksort: 'votes:-1', plan: [], map: false, live: false, cal: keep.get('cal', false), q: '', notes: {}, folds: {}, ...GROUP };

// ---- Where the list comes from ----
// A trip's id is its script's id. When one script looks after many trips, the trip follows after a dot
const scriptUrl = (id, ask = '') => { const [at, trip] = id.split('.'), q = [trip && 'trip=' + trip, ask].filter(Boolean).join('&'); return `https://script.google.com/macros/s/${at}/exec${q ? '?' + q : ''}`; };
const sheetId = t => (String(t).match(/^https:\/\/script\.google\.com\/(?:a\/)?macros\/(?:[\w.-]+\/)?s\/([\w-]{20,200})\/exec/) || [])[1];
const cells = tabs => Object.fromEntries(Object.entries(tabs).map(([n, rows]) => [n, rows.map(r => r.map(c => Array.isArray(c) ? { v: c[0], url: c[1] } : { v: c }))]));
async function ask(url, body) {
  const r = await fetch(url, body ? { method: 'POST', body: body = JSON.stringify(body), keepalive: body.length < 20000 } : undefined); // plain text, so the browser sends it straight to the sheet
  const d = JSON.parse(await r.text()); if (d.error) throw Object.assign(new Error(d.error), { told: true, code: d.code });
  if (d.v !== 2) throw Object.assign(new Error('This sheet has an older script. The trip owner needs to paste in the new one, then choose Deploy, Manage deployments, the pencil, and New version.'), { told: true });
  return d;
}
function use(list, src) {
  const old = keep.get('trip:' + src.key, {});
  Object.assign(S, { list, src, at: '', err: '', notes: {}, ...GROUP, me: keep.get('me', ''), plan: src.kind === 'sheet' ? [] : keep.get('plan:' + src.key, []), sets: src.kind === 'sheet' ? [] : keep.get('sets:' + src.key, []).map(([n, o]) => [n, tidy(o)]), orders: src.kind === 'sheet' ? [] : tidyOrders(keep.get('order:' + src.key, [])), todo: src.kind === 'sheet' ? NONE : tidyTodo(keep.get('todo:' + src.key, {})) });
  const states = [...new Set(list.courses.map(c => c.state))].sort();
  S.state = states.includes(old.state) ? old.state : states[0];
  S.cities = (old.cities || []).filter(c => list.courses.some(x => x.city === c)); if (S.cities.length && old.known && states.includes(old.state)) S.cities.push(...cityList().map(c => c[0]).filter(c => !old.known.includes(c) && !S.cities.includes(c))); // a city added since last time
  if (!S.cities.length) S.cities = cityList().map(c => c[0]);
  S.f = { ...FILTERS, ...old.f }; if (S.f.day > list.days.length) S.f.day = 0;
  S.first = old.first || list.first;
  if (/^day/.test(S.f.sort) && !list.days[+S.f.sort.match(/\d+/)[0]]) S.f.sort = 'rank:1';
  // Votes made while the app still came with a real list (version 1.1 and before) move to the person's own file
  if (src.kind !== 'sheet') S.votes = keep.get('votes:' + src.key, null) || (src.kind === 'file' ? keep.get('votes:starter', []).filter(v => list.courses.some(c => c.name === v[1])) : []);
}
const save = () => keep.set('trip:' + S.src.key, { state: S.state, cities: S.cities, known: cityList().map(c => c[0]), f: S.f, first: S.first });
function openSample() { S.missed = ''; const d = sample(); use(readList(cells(d.tabs), d.title), { kind: 'sample', key: 'sample', name: d.title }); S.first = S.list.first; keep.set('src', { kind: 'sample' }); }
async function openSheet(id, given) {
  const mine = keep.get('key:' + id, ''), key = given || mine, copy = key === mine ? copyOf(id) : null; if (!key) throw Object.assign(new Error('This link is missing the part that says who you are. Ask the trip owner for your own link.'), { told: true });
  const open = d => use(readList(cells(d.tabs), d.title), { kind: 'sheet', key: 'sheet:' + id, id, pass: key, name: d.title });
  const net = ask(scriptUrl(id, 'key=' + key)).then(d => { if (!d.tabs) throw new Error('bad answer'); return d; }); let d = null;
  // With a copy on this device, the sheet gets a few seconds to answer. After that the copy shows, and the answer is used when it comes
  try { d = await (copy ? Promise.race([net, pause(navigator.onLine === false ? 0 : 3500)]) : net); } catch (e) { if (e.code === 'key') forget(id); if (!copy || e.told) throw e; }
  if (!d) {
    open(copy); take(copy, true); S.old = true; S.got = keep.get('copyat:' + id, 0); S.away = navigator.onLine === false ? 'off' : 'wait'; keep.set('src', { kind: 'sheet', id }); const src = S.src; asking = true;
    net.then(d => { if (S.src === src) { catchUp(d); calm(); } }, e => { if (S.src === src) { S.away = 'off'; showAway(); if (e.told) { if (e.code === 'key') forget(id); toast(e.message, 9000); } } }).finally(() => { asking = false; }); return;
  }
  use(readList(cells(d.tabs), d.title), { kind: 'sheet', key: 'sheet:' + id, id, pass: key, name: d.title }); take(d); save(); keep.set('key:' + id, key);
  keep.set('src', { kind: 'sheet', id });
}
function openFileList(list, name) { use(list, { kind: 'file', key: 'file:' + name, name }); keep.set('src', { kind: 'file' }); }

// What the sheet says about the group. The owner also gets everyone's links.
function take(d, copied) { // copied: it's this device's copy, not news from the sheet
  if (!copied) remember(d);
  S.me = d.me.name; S.owner = d.me.owner; S.script = d.script || 0; S.many = !!d.many; keep.set('role', S.owner ? 'owner' : 'golfer'); S.golfers = d.golfers; if (!paying) S.paidBack = d.paidBack || []; S.checks = d.checks || []; S.voteBy = d.voteBy || ''; takeSets(d); S.votes = d.votes; if (!planTimer) S.plan = d.plan; if ('drives' in d) S.drives = d.drives;
  const mine = (d.golfers.find(g => g[0] === d.me.name)?.[2] || '').match(/&key=(\w+)$/); if (mine && mine[1] !== S.src.pass) { S.src.pass = mine[1]; keep.set('key:' + S.src.id, mine[1]); }
}

// ---- Without a signal ---- each device keeps the last answer from the sheet, and opens from it when the sheet can't be reached.
// S.away is '' when up to date, 'wait' while the sheet is still answering, and 'off' without a connection. Nothing can be changed until it's '' again,
// so an old copy never overwrites what's in the sheet. The copy leaves out the other golfers' links
let held = {}, missed = 0, asking = false; const VISIT = 30 * 6e4, pause = ms => new Promise(r => setTimeout(r, ms));
const copyOf = id => { if (held.id !== id) held = { id, d: keep.get('copy:' + id, null) }; return held.d; };
const forget = id => { for (const k of ['copy:', 'copyat:', 'base:']) keep.del(k + id); held = {}; };
function remember(d) {
  const id = S.src.id, old = copyOf(id), at = keep.get('copyat:' + id, 0), now = Date.now(), d2 = { ...old, ...d, golfers: d.golfers.map(g => [g[0], g[1]]) }; delete d2.lost; delete d2.left;
  if (old && !same(old.me.name, d.me.name)) keep.del('base:' + id); else if (old && now - at > VISIT) keep.set('base:' + id, { at, was: snap(old) }); // a new visit: what's new is counted from the end of the last one
  S.away = ''; S.got = now; missed = 0; if (!d2.tabs) return;
  try { if (!old || JSON.stringify(old) !== JSON.stringify(d2)) localStorage.setItem('golftrip.copy:' + id, JSON.stringify(d2)); localStorage.setItem('golftrip.copyat:' + id, now); held = { id, d: d2 }; } catch { forget(id); } // full, or a private window
}
const stamped = at => { const d = new Date(at), t = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); return iso(d) === today() ? t : `${nice(d, { weekday: 'short', month: 'short', day: 'numeric' })}, ${t}`; };
function showAway() { const x = $('#away'); if (x) x.innerHTML = S.src?.kind !== 'sheet' || !S.away ? '' : `<p><b>${S.away === 'wait' ? 'Checking for changes.' : 'No connection.'}</b> This is your trip as of ${stamped(S.got)}.${S.away === 'off' ? ' <button type="button" class="link" data-act="retry">Try again</button>' : ''}</p>`; }
function blocked() {
  if (S.src.kind !== 'sheet' || !S.away) return false;
  toast(S.away === 'wait' ? 'Still checking for changes, so that wasn’t saved. Try again in a moment.' : 'No connection, so that wasn’t saved. Try again when you have a signal.', 5000); refresh(); return true;
}
// The sheet answered after the saved copy was shown. New courses or prices need the whole list read again
function catchUp(d) {
  const id = S.src.id, old = copyOf(id), fresh = JSON.stringify([old?.title, old?.tabs]) !== JSON.stringify([d.title, d.tabs]); if (!fresh) { S.old = false; return take(d); }
  const { at, q, notes, first, adding, edit } = S; use(readList(cells(d.tabs), d.title), { ...S.src, name: d.title }); Object.assign(S, { at, q, notes, adding, edit }); if (first) S.first = first; take(d); save();
}

// ---- What changed since the last visit ---- a visit ends when the app hasn't been looked at for half an hour
const snap = d => ({ votes: d.votes, plan: d.plan, golfers: d.golfers.map(g => g[0]), voteBy: d.voteBy || '', stay: d.drives?.stay?.address || '', limits: (d.limits || []).filter(x => !x[1]?.only), orders: tidyOrders((d.limits || []).map(([n, o]) => [n, o?.order])), courses: d.tabs ? readList(cells(d.tabs), d.title).courses.map(c => c.name) : [] });
// Each one is [what changed, the screen to see it on]. What you did yourself isn't news, and only the owner changes the plan
function whatsNew() {
  const base = S.src.kind === 'sheet' && !S.away && keep.get('base:' + S.src.id, null); if (!base?.was) return null;
  const was = base.was, out = [], add = (t, v) => out.push([t, v]), others = S.golfers.map(g => g[0]).filter(n => !same(n, S.me)), known = n => was.golfers.some(x => same(x, n)), had = v => was.votes.find(x => x[1] === v[1] && same(x[0], v[0])) || [];
  for (const n of others) {
    if (!known(n)) add(`${n} joined the trip`, 'picks');
    const mine = S.votes.filter(v => same(v[0], n)), v = mine.filter(x => x[2] && x[2] !== had(x)[2]), notes = mine.filter(x => x[3] && x[3] !== (had(x)[3] || ''));
    if (v.length === 1) add(`${n} said ${v[0][2].toLowerCase()} to ${v[0][1]}`, 'picks'); else if (v.length) add(`${n} voted on ${v.length} courses`, 'picks');
    if (notes.length === 1) add(`${n} left a note on ${notes[0][1]}: “${notes[0][3]}”`, 'picks'); else if (notes.length) add(`${n} left ${notes.length} notes`, 'picks');
    const lim = l => JSON.stringify(l.find(x => same(x[0], n)) ? limitsOf(l.find(x => same(x[0], n))[1]) : 0); if (lim(S.limits) !== '0' && lim(S.limits) !== lim(was.limits)) add(`${n} ${lim(was.limits) === '0' ? 'set' : 'changed'} their limits`, 'list');
    if (was.orders && JSON.stringify(orderOf(n)) !== JSON.stringify(was.orders.find(x => same(x[0], n))?.[1] || []) && orderOf(n).length) add(`${n} put their yes picks in order`, 'picks');
  }
  if (!S.owner) {
    const on = r => { const d = tripDays().find(x => x.key === r[0]); return d?.on ? nice(day(d.on), { weekday: 'long' }) : r[0]; }, old = [...was.plan], pairs = S.plan.map(r => { let i = old.findIndex(x => x[2] === r[2] && x[0] === r[0]); return [r, i < 0 ? null : old.splice(i, 1)[0]]; }).map(([r, o]) => { const i = o ? -1 : old.findIndex(x => x[2] === r[2] && !S.plan.some(y => y[0] === x[0] && y[2] === x[2])); return [r, o || (i < 0 ? null : old.splice(i, 1)[0])]; });
    for (const [r, o] of pairs) {
      const tee = r[1] ? `, ${clock(r[1])}` : '', me = x => !x[8] || x[8].split(', ').some(n => same(n, S.me));
      if (!o) { add(`${r[2]} is ${r[4] ? 'booked' : 'on the plan'} for ${on(r)}${tee}`, 'plan'); continue; }
      if (o[0] !== r[0]) add(`${r[2]} moved to ${on(r)}${tee}`, 'plan'); else if (r[4] && !o[4]) add(`${r[2]} is booked for ${on(r)}${tee}`, 'plan'); else if (o[4] && !r[4]) add(`${r[2]} on ${on(r)} isn’t booked any more`, 'plan'); else if (r[1] && r[1] !== o[1]) add(`${on(r)}’s tee time at ${r[2]} is ${o[1] ? 'now ' : ''}${clock(r[1])}`, 'plan');
      if (me(r) !== me(o)) add(me(r) ? `You’re now playing ${r[2]} on ${on(r)}` : `You’re no longer playing ${r[2]} on ${on(r)}`, 'plan');
    }
    for (const o of old) add(`${o[2]} is off the plan for ${on(o)}`, 'plan');
    if (S.voteBy && S.voteBy !== was.voteBy) add(`Votes are due ${nice(day(S.voteBy), { weekday: 'long', month: 'short', day: 'numeric' })}`, 'picks');
    if (stay()?.address && stay().address !== was.stay) add('Where you’re staying has changed', 'start');
    const more = was.courses.length ? S.list.courses.filter(c => !was.courses.includes(c.name)) : []; if (more.length) add(more.length === 1 ? `${more[0].name} is new on the list` : `${more.length} new courses are on the list`, 'list');
  }
  if (!out.length) return null; const n = since(iso(new Date(base.at)));
  return { l: out, from: n < 1 ? new Date(base.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : n === 1 ? 'yesterday' : n < 7 ? nice(new Date(base.at), { weekday: 'long' }) : nice(new Date(base.at)) };
}
const NEWSON = ['start', 'today', 'list', 'review', 'picks', 'plan'], SCREEN = { start: 'Location', list: 'Narrow down', picks: 'Picks', plan: 'Day plan' };
function showNews() {
  const x = NEWSON.includes(S.view) ? whatsNew() : null, l = x?.l || [], full = S.newsall || l.length <= 4, to = [...new Set(l.map(i => i[1]))].filter(v => v !== S.view);
  $('#news').innerHTML = !x ? '' : ['start', 'today'].includes(S.view) ? `<section class="panel" aria-labelledby="news-title"><h2 id="news-title">New since ${esc(x.from)}</h2><ul>${(full ? l : l.slice(0, 3)).map(i => `<li>${esc(i[0])}</li>`).join('')}</ul><div class="acts"><button type="button" class="btn go" data-act="gotnews">Got it</button>${full ? '' : `<button type="button" class="link" data-act="allnews">Show all ${l.length}</button>`}${to.map(v => `<button type="button" class="link" data-act="go" data-to="${v}">${SCREEN[v]}</button>`).join('')}</div></section>`
    : `<p><b>${l.length} ${l.length === 1 ? 'change' : 'changes'} since ${esc(x.from)}.</b> <button type="button" class="link" data-act="seenews">See ${l.length === 1 ? 'it' : 'them'}</button></p>`;
}

// ---- My trips ---- each Google Sheet trip opened on this device: what its card shows. The sheets hold everything else
const leftOf = (votes, me) => { const mine = new Set(votes.filter(v => same(v[0], me) && v[2]).map(v => v[1])); return new Set(votes.filter(v => (v[2] === 'Yes' || v[2] === 'Maybe') && !mine.has(v[1])).map(v => v[1])).size; };
const cardOf = d => ({ me: d.me.name, owner: !!d.me.owner, voted: d.votes.some(v => v[2] && same(v[0], d.me.name)), left: leftOf(d.votes, d.me.name), played: [...new Set((d.plan || []).map(r => r[2]))], gone: false });
const listOf = (l, name) => ({ name, first: l.first || '', last: l.last || l.first || '', courses: l.courses.length });
function noteTrip(id, more) { const l = keep.get('trips', []), i = l.findIndex(t => t.id === id), was = i < 0 ? { id } : l[i], now = { ...was, ...more }; if (JSON.stringify(now) === JSON.stringify(was)) return; if (i < 0) l.push(now); else l[i] = now; keep.set('trips', l); }
function myTrips() { // a trip opened before this list existed is known by its saved key
  const l = keep.get('trips', []), ids = []; try { for (let i = 0; i < localStorage.length; i++) { const id = (localStorage.key(i).match(/^golftrip\.key:(.+)$/) || [])[1]; if (id && keep.get('key:' + id, '')) ids.push(id); } } catch { /* private mode */ }
  return [...l, ...ids.filter(id => !l.some(t => t.id === id)).map(id => ({ id }))];
}
async function checkTrips() { // the other trips' votes may have changed
  await Promise.all(myTrips().filter(t => t.id !== S.src.id).map(async t => {
    const key = keep.get('key:' + t.id, ''); if (!key) return;
    try { const d = await ask(scriptUrl(t.id, (t.name ? 'votes=1&' : '') + 'key=' + key)); if (keep.get('key:' + t.id, '')) noteTrip(t.id, { ...(d.tabs && listOf(readList(cells(d.tabs), d.title), d.title)), ...cardOf(d) }); } catch (e) { if (e.code === 'key') noteTrip(t.id, { gone: true }); }
  }));
  if (S.view === 'trips') typing() ? S.stale = true : draw();
}
async function openTrip(id, given, to = 'start') {
  if (S.src.kind === 'sheet' && S.src.id === id && !given) return go(to);
  toast('Opening…', 15000); sendPlan(); await waiting;
  try { await openSheet(id, given); } catch (e) { if (e.code === 'key' && !given) { noteTrip(id, { gone: true }); draw(); } return toast(e.told ? e.message : 'That trip’s Google Sheet didn’t answer. Check your connection and try again.', 6000); }
  S.map = false; S.live = false; S.open = false; go(to === 'start' && onTrip() ? 'today' : to); toast(`You’re voting as ${S.me}.`);
}

// ---- Votes and notes ---- a vote is [golfer, course, vote, note]
const voteOf = (c, who = S.me) => who ? (S.votes.find(v => v[1] === c && same(v[0], who)) || [])[2] || '' : '';
const names = (c, v) => S.votes.filter(x => x[1] === c && x[2] === v).map(x => x[0]);
const noteOf = c => (S.votes.find(v => v[1] === c && S.me && same(v[0], S.me)) || [])[3] || '';
const golfers = () => [...new Map(S.votes.map(v => [v[0].toLowerCase(), v[0]])).values()].sort((a, b) => a.localeCompare(b));
const put = (c, v, note = noteOf(c)) => { S.votes = S.votes.filter(x => !(x[1] === c && same(x[0], S.me))); if (v || note) S.votes.push([S.me, c, v, note]); };
let waiting = Promise.resolve(), busy = 0;
async function vote(c, v, toggle = true) {
  if (!S.me && !await askName() || blocked()) return false;
  const was = voteOf(c), to = toggle && was === v ? '' : v, src = S.src; put(c, to); draw();
  if (src.kind !== 'sheet') { keep.set('votes:' + src.key, S.votes); return true; }
  send({ course: c, vote: to }, () => { if (voteOf(c) === to) put(c, was); }, `Your vote for ${c} didn’t reach the sheet. Check your connection and vote again.`);
  return true;
}
async function saveNote(c, text) {
  if (!S.me && !await askName() || blocked()) { S.notes[c] = text; return draw(); }
  const was = noteOf(c), to = text.replace(/\s+/g, ' ').replace(/^[\s=+\-@']+/, '').trim().slice(0, 200), src = S.src; delete S.notes[c]; put(c, voteOf(c), to); draw(); toast(to ? 'Note saved.' : 'Note removed.');
  if (src.kind !== 'sheet') return keep.set('votes:' + src.key, S.votes);
  send({ course: c, note: to }, () => { if (noteOf(c) === to) put(c, voteOf(c), was); S.notes[c] = text; }, 'Your note didn’t reach the sheet. Check your connection and save it again.');
}
// Changes go to the sheet one at a time. When one fails, the screen goes back to how it was.
function send(body, undo, fail) {
  if (blocked()) { undo?.(); draw(); return Promise.resolve(null); } const src = S.src; busy++;
  return waiting = waiting.then(async () => {
    try { const d = await ask(scriptUrl(src.id), { key: src.pass, ...body }); if (S.src === src && busy === 1) { take(d); calm(); } return d; }
    catch (e) { if (S.src === src) { undo?.(); draw(); } toast(e.told ? e.message : fail, 7000); return null; }
    finally { busy--; }
  });
}
const typing = () => document.activeElement?.matches?.('#view input:not([type=checkbox], [type=range]), #view select');
function calm() { if (typing()) S.stale = true; else draw(); } // never redraw under someone who is typing
async function refresh() {
  const src = S.src; if (src?.kind !== 'sheet' || busy || planTimer || document.hidden || asking) return; asking = true;
  try { const d = await ask(scriptUrl(src.id, (S.old ? '' : 'votes=1&') + 'key=' + src.pass)), now = () => JSON.stringify([S.votes, S.golfers, S.plan, S.paidBack, S.checks, S.voteBy, S.script, S.sets, S.limits, S.orders, S.todo]); if (S.src !== src || busy || planTimer) return; const was = now(), back = S.away || Date.now() - S.got > VISIT; if (S.old) catchUp(d); else take(d); if (back || now() !== was) calm(); } catch (e) { if (S.src !== src) return; if (e.code === 'key') { forget(src.id); toast(e.message, 9000); } else if (!e.told && (++missed > 1 || S.away || navigator.onLine === false)) { S.away = 'off'; showAway(); showNews(); } /* the next try may work */ } finally { asking = false; }
}

// ---- Numbers and dates ----
const money = (p, live) => p == null ? '–' : (live ? '' : '~') + '$' + Math.round(p);
const fits = p => p != null && (S.f.max >= TOP || p < S.f.max);
const day = (d, n = 0) => { const [y, m, x] = d.split('-').map(Number); return new Date(y, m - 1, x + n); };
const nice = (d, o = { month: 'short', day: 'numeric' }) => d.toLocaleDateString('en-US', o);
function booking(c) {
  if (c.live) return { text: 'On sale', cls: 'sale', when: 0 };
  const when = plannedOn(c) || S.first;
  if (!when || c.out == null) return { text: 'Ask the course', cls: 'later', when: Infinity };
  const on = day(when, -c.out), now = new Date();
  return on <= now ? { text: 'Should be open', cls: 'sale', when: 1 } : { text: 'Opens ' + nice(on), cls: 'later', when: +on, on };
}

// How many days ahead the course sells tee times
const daysOut = c => c.out == null ? '' : `<div class="soft drv">${c.out} ${c.out === 1 ? 'day' : 'days'} out</div>`;

// ---- The trip's days, and the plan ---- a planned round is [day, time, course, cost, booked, who paid, who shares it, confirmation number, who's playing (blank is everyone), when to leave if the owner typed it]
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function tripDays() {
  const l = S.list, from = S.first;
  if (l.days.some(d => d.label !== 'Price')) return l.days.map((d, i) => {
    let on = ''; if (from) { on = iso(day(from, i)); for (let n = 0; n < 31; n++) { const x = day(from, n); if (nice(x, { weekday: 'short' }) + ' ' + x.getDate() === d.label) { on = iso(x); break; } } }
    return { key: d.label, on, i };
  });
  if (!from) return [{ key: 'Day 1', on: '', i: 0 }];
  const n = l.first && l.last ? Math.round((day(l.last) - day(l.first)) / 864e5) + 1 : 1;
  return Array.from({ length: Math.min(14, Math.max(1, n || 1)) }, (_, i) => ({ key: iso(day(from, i)), on: iso(day(from, i)), i: 0 }));
}
const dayName = d => d.on ? nice(day(d.on), { weekday: 'long', month: 'short', day: 'numeric' }) : d.key;
const plannedOn = c => { const r = S.plan.find(r => r[2] === c.name); return r ? tripDays().find(d => d.key === r[0])?.on : ''; };
const isBooked = c => S.plan.some(r => r[2] === c.name && r[4]);
// What a round costs: what was typed in, or the list's price for that day and time
function costOf([key, time, name, cost]) {
  const c = S.list.courses.find(x => x.name === name), d = tripDays().find(x => x.key === key); if (cost !== '' && cost != null) return [+cost, true]; if (!c) return [null, true];
  const p = c.prices[d?.i ?? 0] || [], h = parseInt(time); return [time ? p[h < 12 ? 0 : h < 14 ? 1 : 2] ?? null : low(p.slice(0, 1)) ?? low(p), c.live];
}
let planTimer = 0, planWas = null;
function savePlan(next) {
  if (S.src.kind !== 'sheet') { S.plan = next; return keep.set('plan:' + S.src.key, next); }
  if (blocked()) { draw(); return false; } planWas ??= S.plan; S.plan = next; clearTimeout(planTimer); planTimer = setTimeout(sendPlan, 500);
}
function sendPlan() {
  if (!planTimer) return; clearTimeout(planTimer); planTimer = 0; const was = planWas, now = S.plan; planWas = null;
  send({ plan: now.map(r => Array.from({ length: 10 }, (_, i) => r[i] ?? '')) }, () => { if (S.plan === now) S.plan = was; }, 'The day plan didn’t reach the sheet. Check your connection and try again.');
}
// ---- Who owes what ---- rounds one golfer paid for, minus what has been paid back
const NEW = 1.5, newer = () => S.script >= NEW, NEWEST = 1.8, current = () => S.script >= NEWEST, // NEW is enough for everything but scorecards (1.6), the details of a booked round (1.7) and saved filters (1.8)
   sharers = r => (r[6] || '').split(', ').filter(Boolean), dollars = n => '$' + n.toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
// Who's playing a round, and when to leave for it: half an hour there before the tee time, unless the owner typed a time
const players = r => r[8] ? r[8].split(', ') : S.golfers.map(g => g[0]), playing = r => !r[8] || players(r).some(n => same(n, S.me)), EARLY = 30;
function leaveAt(r) {
  if (!r[1]) return ''; const c = S.list.courses.find(x => x.name === r[2]), m = c && drive(c)[0]; if (m == null) return '';
  const [h, n] = r[1].split(':').map(Number), t = Math.floor((h * 60 + n - m - EARLY) / 5) * 5; return t < 0 ? '' : [Math.floor(t / 60), t % 60].map(x => String(x).padStart(2, '0')).join(':');
}
// Blank means everyone, so a golfer added later is in too. Someone has to be playing
function whoPlays(r, n, on) { const all = S.golfers.map(g => g[0]), l = [...new Set([...all, ...players(r)])].filter(x => x === n ? on : players(r).includes(x)); if (!l.length) { toast('Someone has to be playing. To take the round off, click Remove.', 5000); return r[8] || ''; } return all.every(x => l.includes(x)) ? '' : l.join(', '); }
const leaveBy = r => r[1] && r[9] || leaveAt(r), details = () => S.src.kind !== 'sheet' || S.script >= 1.7;
let paying = 0;
function debts() {
  const owe = new Map(), add = (from, to, n) => { const [k, x] = from < to ? [from + '>' + to, n] : [to + '>' + from, -n]; owe.set(k, (owe.get(k) || 0) + x); };
  for (const r of S.plan) if (r[5] && r[3] !== '' && r[3] != null) for (const n of sharers(r)) if (!same(n, r[5])) add(n, r[5], +r[3]);
  for (const [from, to, n] of S.paidBack) add(from, to, -n);
  return [...owe].map(([k, n]) => { const [a, b] = k.split('>'), x = Math.round(n * 100) / 100; return x > 0 ? [a, b, x] : [b, a, -x]; }).filter(x => x[2] >= .01).sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
}
function savePaidBack(next) {
  const was = S.paidBack; S.paidBack = next; paying++; draw();
  send({ paidBack: next }, () => { if (S.paidBack === next) S.paidBack = was; }, 'That didn’t reach the sheet. Check your connection and try again.').finally(() => { paying--; });
}
function owesPanel() {
  if (S.src.kind !== 'sheet' || !newer() || S.golfers.length < 2) return '';
  const l = debts(), you = n => same(n, S.me) ? 'You' : n, paid = S.plan.filter(r => r[5]), blank = paid.filter(r => r[3] === '' || r[3] == null).length;
  return `<section class="panel"><h2>Who owes what</h2>${l.length ? `<ul class="people">${l.map(([a, b, n]) => `<li><div><b>${esc(you(a))}</b> ${same(a, S.me) ? 'owe' : 'owes'} <b>${esc(same(b, S.me) ? 'you' : b)}</b> ${dollars(n)}</div>${S.owner ? `<div class="acts"><button type="button" class="btn" data-act="payback" data-c="${esc(a)}" data-to="${esc(b)}" data-n="${n}">Mark as paid</button></div>` : ''}</li>`).join('')}</ul>` : `<p>${paid.length > blank ? 'Everyone is paid up.' : S.owner ? 'When one golfer pays for the group, choose them under Paid by.' : 'Nothing to pay back yet.'}</p>`}${blank ? `<p class="note">${blank} paid ${blank === 1 ? 'round has' : 'rounds have'} no cost typed in, so ${blank === 1 ? 'it isn’t' : 'they aren’t'} counted.</p>` : ''}${S.paidBack.length ? `<h3 class="sub">Paid back</h3><ul class="people">${S.paidBack.map(([a, b, n], i) => `<li><div>${esc(you(a))} paid ${esc(same(b, S.me) ? 'you' : b)} ${dollars(n)}</div>${S.owner ? `<div class="acts"><button type="button" class="link" data-act="unpay" data-i="${i}">Undo</button></div>` : ''}</li>`).join('')}</ul>` : ''}<p class="note">The app only keeps track. It doesn’t move any money.</p></section>`;
}
// ---- The day itself: weather, sunset and the Today screen ----
// The date and the minute of the day at a course, whatever the phone's own clock is set to
function nowIn(zone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone || undefined, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return { on: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute };
}
const courseOf = r => S.list.courses.find(c => c.name === r[2]), zoneAt = c => c && zoneOf(c) || (S.src.kind === 'sample' ? ZONES.Central : ''), mins = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; }, hhmm = n => `${String(Math.floor(n / 60) % 24).padStart(2, '0')}:${String(Math.floor(n % 60)).padStart(2, '0')}`;
const tripNow = () => nowIn(zoneAt(S.plan.map(courseOf).find(c => c && zoneAt(c)))), lasts = c => c?.holes === 9 ? 135 : 270;
const onTrip = () => { if (!S.list || S.src.kind === 'sample' || !S.plan.length) return false; const { on } = tripNow(); return tripDays().some(d => d.on === on); };
// When the sun sets, in minutes of the day there. Worked out here, so it needs no connection
function sunset(c, on) {
  const p = at(c), zone = zoneAt(c); if (!p || !zone || !on) return null;
  const R = Math.PI / 180, [lat, lng] = p, d = day(on), noon = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), 12), n = Math.round(noon / 864e5 + 2440587.5 - 2451545), j = n - lng / 360, M = (357.5291 + .98560028 * j) % 360;
  const L = (M + 1.9148 * Math.sin(M * R) + .02 * Math.sin(2 * M * R) + 282.9372) % 360, mid = 2451545 + j + .0053 * Math.sin(M * R) - .0069 * Math.sin(2 * L * R), s = Math.sin(L * R) * Math.sin(23.44 * R), w = (Math.sin(-.833 * R) - Math.sin(lat * R) * s) / (Math.cos(lat * R) * Math.cos(Math.asin(s)));
  if (Math.abs(w) > 1) return null; const t = new Date((mid + Math.acos(w) / R / 360 - 2440587.5) * 864e5), x = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(t); return +x.find(y => y.type === 'hour').value * 60 + +x.find(y => y.type === 'minute').value;
}
function sunText(r, d) {
  const c = courseOf(r), s = c && sunset(c, d.on); if (s == null) return ''; const end = r[1] ? mins(r[1]) + lasts(c) : 0;
  return clock(hhmm(s)) + (end > s ? `<span class="later warn">A ${c.holes === 9 ? '2¼' : '4½'}-hour round would end about ${clock(hhmm(Math.round(end / 5) * 5))}, after dark</span>` : '');
}
// The forecast comes from Open-Meteo, which needs no key. It gets a course's rough location and the dates, and nothing else
const AHEAD = 14, wx = keep.get('wx', {}), asked = {}, spot = c => at(c)?.map(x => (+x).toFixed(2)).join(','), until = (on, now = tripNow().on) => Math.round((day(on) - day(now)) / 864e5);
const SKY = c => c >= 95 ? 'thunderstorms' : c >= 85 ? 'snow showers' : c >= 80 ? 'showers' : c >= 71 ? 'snow' : c === 66 || c === 67 || c === 56 || c === 57 ? 'freezing rain' : c >= 61 ? 'rain' : c >= 51 ? 'drizzle' : c >= 45 ? 'fog' : ['clear', 'mostly clear', 'partly cloudy', 'cloudy'][c] || '';
async function forecast() {
  if (S.src.kind === 'sample' || !['today', 'plan'].includes(S.view)) return;
  const now = Date.now(), l = new Map(); for (const r of S.plan) { const c = courseOf(r), d = tripDays().find(x => x.key === r[0]), k = c && spot(c); if (!k || !d?.on) continue; const n = until(d.on); if (n >= 0 && n <= AHEAD) l.set(k, c); }
  const due = [...l].filter(([k]) => now - (wx[k]?.got || 0) > 36e5 && now - (asked[k]?.at || 0) > 3e5); if (!due.length) return;
  await Promise.all(due.map(async ([k, c]) => {
    asked[k] = { at: now, wait: true }; const [lat, lng] = k.split(','), stop = new AbortController(), t = setTimeout(() => stop.abort(), 15000);
    try {
      const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&hourly=temperature_2m,precipitation_probability,weather_code,wind_speed_10m&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=${encodeURIComponent(zoneOf(c) || 'auto')}&forecast_days=${AHEAD + 2}`, { signal: stop.signal, referrerPolicy: 'no-referrer', credentials: 'omit' }), h = r.ok && (await r.json()).hourly;
      if (h?.time?.length) wx[k] = { got: now, time: h.time, temp: h.temperature_2m, rain: h.precipitation_probability, sky: h.weather_code, wind: h.wind_speed_10m };
    } catch { /* no connection: keep the last forecast */ } finally { clearTimeout(t); asked[k].wait = false; }
  }));
  for (const k in wx) if (now - wx[k].got > 3 * 864e5) delete wx[k]; keep.set('wx', wx); if (['today', 'plan'].includes(S.view)) calm();
}
function weather(r, d) {
  const c = courseOf(r); if (!c || !d.on || S.src.kind === 'sample') return ''; const n = until(d.on), k = spot(c); if (n < 0) return '';
  if (!k) return '<span class="soft">This course has no location yet</span>'; if (n > AHEAD) return `<span class="soft">Forecast starts ${nice(day(d.on, -AHEAD))}</span>`;
  const w = wx[k], a = r[1] ? Math.floor(mins(r[1]) / 60) : 8, b = r[1] ? Math.ceil((mins(r[1]) + lasts(c)) / 60) : 17, i = (w?.time || []).map((t, x) => [t, x]).filter(([t]) => t.startsWith(d.on) && +t.slice(11, 13) >= a && +t.slice(11, 13) <= b).map(x => x[1]), of = f => i.map(x => w[f]?.[x]).filter(x => x != null), temp = of('temp');
  if (!temp.length) return `<span class="soft">${!asked[k] || asked[k].wait ? 'Checking the forecast…' : 'The forecast didn’t load'}</span>`;
  const lo = Math.round(Math.min(...temp)), hi = Math.round(Math.max(...temp)), sky = of('sky'), worst = Math.max(...sky), s = SKY(worst >= 45 ? worst : sky[sky.length >> 1]), rain = of('rain'), wind = of('wind'), old = Date.now() - w.got > 108e5;
  return `${lo === hi ? hi : `${lo} to ${hi}`}°F${s && ', ' + s}<span class="wx">${[rain.length && `${Math.max(...rain)}% chance of rain`, wind.length && `wind up to ${Math.round(Math.max(...wind))} mph`].filter(Boolean).join(', ')}${old ? `<br>Checked ${nice(new Date(w.got), { weekday: 'short' })} ${new Date(w.got).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}` : ''}</span>`;
}
const credit = l => S.src.kind !== 'sample' && l.some(r => wx[spot(courseOf(r) || {})]) ? '<p class="note" style="margin:0">Forecasts are from <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a>.</p>' : '';
const inTime = n => { const h = Math.floor(n / 60), m = n % 60; return [h && `${h} hr`, (m || !h) && `${m} min`].filter(Boolean).join(' '); };
// What to do next for a round: [what to say, how it looks, whether it's over]
function nextStep(r, min) {
  if (!r[1]) return ['No tee time yet', 'later', false]; const t = mins(r[1]), l = leaveBy(r) ? mins(leaveBy(r)) : null;
  return min >= t + lasts(courseOf(r)) ? ['This round should be done', 'soft', true] : min >= t ? ['Teed off', 'sale', false] : l != null && min < l ? [`Leave in ${inTime(l - min)}`, 'sale', false] : l != null ? [`Time to go. You tee off in ${inTime(t - min)}`, 'later', false] : [`You tee off in ${inTime(t - min)}`, 'sale', false];
}
const roundsOn = d => S.plan.filter(r => r[0] === d.key).sort((a, b) => days2(a) < days2(b) ? -1 : 1);
// The trip calendar: a card for each day, with the tee times in order
function dayCard(d) {
  const l = S.plan.filter(r => r[0] === d.key).sort((a, b) => days2(a) < days2(b) ? -1 : 1), tees = teeTimes(), row = (t, x) => x ? `<div><dt>${t}</dt><dd>${x}</dd></div>` : '';
  return `<section class="panel day"><h2>${esc(dayName(d))}${d.on === today() ? ' <span class="tag">Today</span>' : ''}</h2>${l.map(r => {
    const c = S.list.courses.find(x => x.name === r[2]), [p, sure] = costOf(r), leave = leaveBy(r), b = c && !r[4] && booking(c);
    return `<div class="round tee"><p class="when${r[1] ? '' : ' none'}">${r[1] ? clock(r[1]) : 'No tee time yet'}<span class="${r[4] ? 'sale' : 'later'}">${r[4] ? 'Booked' : 'Not booked'}</span></p>${c ? `<button type="button" class="name" data-act="see" data-c="${esc(c.name)}">${esc(c.name)}</button>` : `<b>${esc(r[2])}</b><p class="soft">This course is no longer in the list.</p>`}
<dl>${row('Leave by', leave && clock(leave))}${row('Drive', c && [esc(driveText(c)), (c.address || route(c)) && S.src.kind !== 'sample' && `<a href="${esc(route(c) || mapLink(placeOf(c)))}" target="_blank" rel="noopener">${route(c) ? 'Directions' : 'Map'}</a>`].filter(Boolean).join('<br>'))}${row('Playing', S.golfers.length > 1 && (r[8] ? esc(r[8].split(', ').join(', ')) : `All ${S.golfers.length} golfers`))}${row('Confirmation', r[7] && `<b class="code">${esc(r[7])}</b>`)}${row('Weather', weather(r, d))}${row('Sunset', sunText(r, d))}${row('Cost', p == null ? '' : money(p, sure) + ' each')}${row('Paid by', r[5] && `${esc(r[5])} for ${esc(sharers(r).join(', ') || 'nobody yet')}`)}${row('Booking', b && esc(b.text))}</dl>
${tees.includes(r) ? `<div class="acts"><button type="button" class="btn" data-act="tee" data-i="${S.plan.indexOf(r)}">Add to my calendar</button><a class="link" href="${esc(googleEvent(teeEvent(r)))}" target="_blank" rel="noopener">Google Calendar</a></div>` : ''}</div>`;
  }).join('') || '<p class="soft">Nothing planned</p>'}${between(l.map(r => r[2]))}</section>`;
}
// Puts the top courses by votes on the empty days, in the order that costs least
function fillPlan() {
  const empty = tripDays().filter(d => !S.plan.some(r => r[0] === d.key)).slice(0, 14), best = ranked().filter(c => names(c.name, 'Yes').length && !S.plan.some(r => r[2] === c.name)).slice(0, empty.length);
  if (!empty.length || !best.length) return toast(empty.length ? 'No more courses with a yes. Vote yes on a few first.' : 'Every day already has a round.', 5000);
  const cost = best.map(c => empty.map(d => costOf([d.key, '', c.name, ''])[0] ?? 1e4)), seen = new Map();
  const rest = (i, used) => { // the cheapest way to place the courses from i on, when the days in `used` (one bit each) are taken
    if (i === best.length) return [0]; if (seen.has(used)) return seen.get(used); let win = null;
    empty.forEach((d, j) => { if (used & 1 << j) return; const t = cost[i][j] + rest(i + 1, used | 1 << j)[0]; if (!win || t < win[0]) win = [t, j]; });
    seen.set(used, win); return win;
  };
  const got = []; for (let i = 0, used = 0; i < best.length; i++) { const j = rest(i, used)[1]; got.push([empty[j].key, '', best[i].name, '', false]); used |= 1 << j; }
  if (savePlan([...S.plan, ...got]) === false) return; draw(); toast('Filled in from the votes, at the lowest total price.');
}

// ---- Where you're staying, drive times and the map ----
const stay = () => S.drives?.stay || S.list.stay || null;
const drive = c => S.drives ? S.drives.to[c.name] || [] : [c.mins, c.miles, c.lat, c.lng];
const driveText = c => { const [m, mi] = drive(c); return m == null ? '' : `${m} min${mi == null ? '' : `, ${mi < 10 ? mi : Math.round(mi)} miles`}`; };
const at = c => { const [, , a, b] = drive(c); return a == null || b == null ? null : [a, b]; };
const apart = ([a, b], [c, d]) => { const r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 7918 * Math.asin(Math.sqrt(x)); };
const far = n => n < .2 ? 'same place' : n < 1 ? 'under 1 mile' : `${Math.round(n)} ${Math.round(n) === 1 ? 'mile' : 'miles'}`;
const near = c => { const p = at(c); return p ? S.list.courses.filter(x => x !== c && at(x)).map(x => [x, apart(p, at(x))]).filter(x => x[1] <= 8).sort((a, b) => a[1] - b[1]).slice(0, 3) : []; };
const placeOf = c => [c.name, ...(c.address ? [c.address] : [c.city, c.state].filter(x => x !== 'Other'))].join(', '), mapLink = q => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q);
const route = c => { const s = stay()?.address, to = placeOf(c); return s && S.src.kind !== 'sample' ? `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(s)}&destination=${encodeURIComponent(to)}` : ''; };
// The map: Leaflet, kept in leaflet/, over OpenStreetMap's tiles. Without a signal the tiles are missing, and the rings and numbers still show.
// Each course has its own number, the same as in the list. Numbers that would overlap are moved apart, with a line back to the real spot.
const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', M = { at: '', pick: '' };
const homeAt = () => { const s = stay(); return s?.lat != null && s.lng != null ? [s.lat, s.lng] : null; };
const voted = c => voteOf(c.name) || 'none', key4 = ['Yes', 'Maybe', 'No', 'none'];
function mapOf(l) {
  const spots = l.filter(at), h = homeAt(), left = l.length - spots.length; M.l = spots; if (!spots.length) return `<div class="empty"><h3>No map yet</h3><p class="soft">None of these courses has a location in the list. ${S.src.kind === 'sheet' ? 'The trip owner can add one by getting drive times on Location.' : 'With a Google Sheet, the app can look them up for you.'}</p></div>`;
  return `<div class="map"><div class="mapside"><div id="map"></div><div id="mapcard"></div><p class="keys"><span class="soft">Your vote:</span>${key4.map(v => `<span><i class="k-${v}"></i>${v === 'none' ? 'Not yet' : v}</span>`).join('')}${S.src.kind === 'sheet' ? '<span><span class="yeses">2</span>Yes votes in the group</span>' : ''}</p></div>
<ol>${spots.map((c, i) => `<li><span class="num k-${voted(c)}" aria-hidden="true">${i + 1}</span><div><button type="button" class="name" data-act="see" data-c="${esc(c.name)}">${esc(c.name)}</button><span class="soft">${driveText(c) || esc(c.city)}</span></div></li>`).join('')}</ol></div>
<p class="note">${phone.matches ? 'Tap' : 'Click'} a number to see the course${S.src.kind === 'sheet' ? ', who voted for it, and to vote' : ' and vote'}. ${phone.matches ? 'Zoom and move the map with two fingers.' : 'Drag the map to move it.'}${h ? ' Rings show straight-line miles from where you’re staying.' : ''}${left ? ` ${left} ${left === 1 ? 'course has' : 'courses have'} no location in the list, so ${left === 1 ? 'it isn’t' : 'they aren’t'} on the map.` : ''}${S.src.kind === 'sample' ? ' The map is real, but the courses on it are made up.' : ''}</p>`;
}
// Everyone's votes on a course, for the box under the map and what shows when a mouse is over a number
const mapVotes = (c, left) => S.src.kind !== 'sheet' ? [] : [...VOTES.map(v => [v, names(c.name, v).map(n => v === 'Yes' ? withPlace(c.name, n) : n)]), ...(left ? [['Not yet', S.golfers.map(g => g[0]).filter(n => !voteOf(c.name, n))]] : [])].filter(x => x[1].length).map(([v, n]) => `<span><b>${v}:</b> ${esc(n.join(', '))}</span>`);
function mapCard() {
  const x = $('#mapcard'), c = M.l?.find(c => c.name === M.pick); if (!x) return; const [n, when] = c ? from(c) : [], v = c && voteOf(c.name);
  x.innerHTML = c ? `<div class="pincard"><div><b>${M.l.indexOf(c) + 1}. ${esc(c.name)}</b><span class="soft">${[driveText(c) || esc(c.city), n != null && `from ${money(n, c.live)} in the ${when}`.replace('in the twilight', 'at twilight'), S.src.kind !== 'sheet' && (v ? `You voted ${v.toLowerCase()}` : 'You haven’t voted')].filter(Boolean).join(' · ')}</span><div class="mapsay">${mapVotes(c, true).join('')}</div></div><div class="acts">${buttons(c)}<button type="button" class="btn go" data-act="see" data-c="${esc(c.name)}">See course</button><button type="button" class="x" data-act="unpin" aria-label="Close">×</button></div></div>` : '';
  for (const [name, e] of M.pins || []) e.classList.toggle('on', name === M.pick);
}
let leaflet = null;
const getLeaflet = () => leaflet ||= new Promise((ok, no) => {
  const css = document.createElement('link'), js = document.createElement('script'); css.rel = 'stylesheet'; css.href = 'leaflet/leaflet.css'; js.src = 'leaflet/leaflet.js'; css.onload = () => document.head.append(js); css.onerror = js.onerror = () => { leaflet = null; css.remove(); js.remove(); no(new Error('no map')); }; js.onload = () => ok(window.L); document.head.append(css);
});
async function showMap() {
  const spot = $('#map'); if (!spot) return; let L;
  try { L = await getLeaflet(); } catch { if (spot.isConnected) spot.innerHTML = '<p class="soft">The map didn’t load. The list has the same courses.</p>'; return; }
  if (!spot.isConnected) return;
  if (!M.map) {
    M.el = document.createElement('div'); M.el.className = 'mapbox'; spot.append(M.el);
    // One finger scrolls the page past the map. Two fingers, or the buttons, zoom it. A mouse can drag it
    M.map = L.map(M.el, { dragging: !phone.matches, scrollWheelZoom: false, zoomSnap: .25, zoomDelta: 1, maxZoom: 16, attributionControl: false });
    L.control.attribution({ prefix: false }).addTo(M.map); 
    M.tiles = L.tileLayer(TILES, { maxZoom: 19, errorTileUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==', attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' }).addTo(M.map);
    M.things = L.layerGroup().addTo(M.map); M.scale = L.control.scale({ metric: false });
    M.map.on('zoomend', () => M.ready && placePins()); M.map.on('click', e => { // a tap just beside a number counts as that number
      const near = (M.pins || []).map(([n, , ll]) => [n, M.map.latLngToLayerPoint(ll).distanceTo(e.layerPoint)]).sort((a, b) => a[1] - b[1])[0]; M.pick = near?.[1] < 26 ? near[0] : ''; mapCard();
    });
  } else spot.append(M.el);
  M.map.invalidateSize({ animate: false }); const h = homeAt(), all = [...M.l.map(at), ...(h ? [h] : [])], now = JSON.stringify([all, M.el.clientWidth]);
  if (h) M.scale.remove(); else M.scale.addTo(M.map);
  if (M.at !== now) { M.at = now; M.ready = false; M.map.fitBounds(all, { paddingTopLeft: [26, 26], paddingBottomRight: [32, 42], maxZoom: 13, animate: false }); M.ready = true; clearButtons(all); }
  if (!M.l.some(c => c.name === M.pick)) M.pick = ''; placePins();
}
// The zoom buttons go in the corner with the fewest courses
function clearButtons(all) {
  const { x: w, y: h } = M.map.getSize(), p = all.map(q => M.map.latLngToContainerPoint(q)), under = ([a, b]) => p.filter(q => Math.abs(q.x - a) < 50 && Math.abs(q.y - b) < 75).length;
  M.map.zoomControl.setPosition([['topright', [w - 32, 55]], ['topleft', [32, 55]], ['bottomleft', [32, h - 55]], ['bottomright', [w - 32, h - 75]]].map(([n, at]) => [n, under(at)]).sort((a, b) => a[1] - b[1])[0][0]);
}
function placePins() {
  const L = window.L, m = M.map, h = homeAt(); if (!M.things || !$('#map')) return; M.things.clearLayers(); M.pins = [];
  const icon = (cls, html, size) => L.divIcon({ className: cls, html, iconSize: [size, size] }), still = { interactive: false, keyboard: false };
  if (h) {
    const y = m.latLngToContainerPoint(h), px = y.distanceTo(m.latLngToContainerPoint([h[0] + 1 / 69.1, h[1]])), step = [.25, .5, 1, 2, 5, 10, 20, 50, 100, 200].find(n => n * px > 55) || 500;
    for (let n = 1; n <= 5; n++) { L.circle(h, { radius: n * step * 1609.34, className: 'ring', fill: false, interactive: false }).addTo(M.things); L.marker([h[0] + n * step / 69.1, h[1]], { icon: icon('ringt', `${n * step} mi`, 60), ...still }).addTo(M.things); }
    L.marker(h, { icon: icon('stay', '<i></i>Stay', 24), ...still, zIndexOffset: -500 }).addTo(M.things);
  }
  const box = m.getSize(), crowd = M.l.length > box.x / 14, R = crowd ? 22.5 : S.src.kind === 'sheet' ? 31 : 28, home = h && m.latLngToLayerPoint(h), p = M.l.map((c, i) => { const q = m.latLngToLayerPoint(at(c)); return { c, i, q, x: q.x, y: q.y }; });
  for (let k = 0; k < 80; k++) {
    let hit = false; for (const a of p) {
      for (const b of [...p.slice(p.indexOf(a) + 1), ...(home ? [{ x: home.x, y: home.y, fixed: true }] : [])]) { let dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy); if (d >= R) continue; if (d < .5) { dx = Math.cos(a.i * 2.4); dy = Math.sin(a.i * 2.4); d = 1; } hit = true; const s = (R - Math.min(d, R) + .5) / (b.fixed ? 1 : 2); a.x -= dx / d * s; a.y -= dy / d * s; if (!b.fixed) { b.x += dx / d * s; b.y += dy / d * s; } }
    } if (!hit) break;
  }
  M.el.classList.toggle('crowd', crowd); const edge = m.containerPointToLayerPoint([0, 0]), tidyUp = (v, q, lo, size) => q < lo || q > lo + size ? v : Math.min(Math.max(v, lo + R / 2), lo + size - R / 2);
  for (const a of p) { a.x = tidyUp(a.x, a.q.x, edge.x, box.x); a.y = tidyUp(a.y, a.q.y, edge.y, box.y); }
  const corner = a => [['', 1, -1], ['tl', -1, -1], ['br', 1, 1], ['bl', -1, 1]].map(([n, x, y]) => [n, Math.min(40, ...p.filter(b => b !== a).map(b => Math.hypot(b.x - a.x - x * 13, b.y - a.y - y * 13)))]).sort((a, b) => b[1] - a[1])[0][0]; // the count goes where it covers no other number
  for (const a of p) {
    const to = m.layerPointToLatLng([a.x, a.y]), v = voted(a.c), yes = S.src.kind === 'sheet' ? names(a.c.name, 'Yes').length : 0; if (Math.hypot(a.x - a.q.x, a.y - a.q.y) > 9) { L.polyline([at(a.c), to], { className: 'lead', interactive: false }).addTo(M.things); L.circleMarker(at(a.c), { radius: 2.5, className: 'tip', interactive: false }).addTo(M.things); }
    const k = L.marker(to, { icon: icon('pin', `<span class="num k-${v}">${a.i + 1}</span>${yes ? `<span class="yeses ${corner(a)}">${yes}</span>` : ''}`, R), riseOnHover: true }).on('click', () => { M.pick = a.c.name; mapCard(); }).addTo(M.things), e = k.getElement();
    e.addEventListener('keydown', x => { if (x.key === 'Enter' || x.key === ' ') { x.preventDefault(); M.pick = a.c.name; mapCard(); } });
    e.setAttribute('aria-label', `${a.i + 1}, ${a.c.name}. ${v === 'none' ? 'You haven’t voted' : 'You voted ' + v.toLowerCase()}${yes ? `. ${yes} yes ${yes === 1 ? 'vote' : 'votes'}` : ''}`); M.pins.push([a.c.name, e, to]);
    if (!phone.matches) k.bindTooltip(`<b>${esc(a.c.name)}</b>${mapVotes(a.c).join('') || (S.src.kind === 'sheet' ? '<span>No votes yet</span>' : '')}`, { className: 'maptip', direction: 'auto', offset: [R / 2 + 6, 0], opacity: 1 });
  }
  mapCard();
}
addEventListener('online', () => M.tiles?.redraw());

// ---- How old the prices are, and when votes are due ----
const OLD = 21, today = () => iso(new Date()), since = d => Math.round((day(today()) - day(d)) / 864e5);
const checkedOn = c => [S.list.checked || '', (S.checks.find(x => x[0] === c.name) || [])[1] || ''].sort()[1];
const isOld = c => { const d = checkedOn(c); return !!d && since(d) > OLD; };
const ago = d => { const n = since(d); return n < 1 ? 'today' : n === 1 ? 'yesterday' : n < 14 ? `${n} days ago` : `${Math.floor(n / 7)} weeks ago`; };
const checkedText = c => { const d = checkedOn(c); return d ? `<span class="${isOld(c) ? 'later' : 'soft'} age">Price checked ${nice(day(d))}${isOld(c) ? `, ${ago(d)}` : ''}</span>` : ''; };
function voteLine() {
  if (S.src?.kind !== 'sheet' || !S.voteBy || !['start', 'list', 'review', 'picks'].includes(S.view)) return '';
  const n = -since(S.voteBy), on = nice(day(S.voteBy), { weekday: 'long', month: 'short', day: 'numeric' }), left = ranked().filter(c => !voteOf(c.name)).length, mine = S.votes.some(v => v[2] && same(v[0], S.me));
  return `<p><b>${n < 0 ? `Votes were due ${on}.` : n === 0 ? 'Votes are due today.' : `Vote by ${on}.`}</b> ${!mine ? 'You haven’t voted yet.' : left ? `You have ${left} ${left === 1 ? 'pick' : 'picks'} left to vote on.` : 'You’ve voted on every pick.'}${n < 0 && (left || !mine) ? ' You can still vote.' : ''}${mine && left ? ' <button type="button" class="link" data-act="todo">Vote on them</button>' : ''}</p>`;
}

// ---- Tee times, as calendar events ---- in the course's own time zone
const ZONES = { Eastern: 'America/New_York', Central: 'America/Chicago', Mountain: 'America/Denver', Pacific: 'America/Los_Angeles' };
const IN = { Eastern: 'Connecticut,Delaware,District of Columbia,Florida,Georgia,Indiana,Kentucky,Maine,Maryland,Massachusetts,Michigan,New Hampshire,New Jersey,New York,North Carolina,Ohio,Pennsylvania,Rhode Island,South Carolina,Vermont,Virginia,West Virginia', Central: 'Alabama,Arkansas,Illinois,Iowa,Kansas,Louisiana,Minnesota,Mississippi,Missouri,Nebraska,North Dakota,Oklahoma,South Dakota,Tennessee,Texas,Wisconsin', Mountain: 'Colorado,Idaho,Montana,New Mexico,Utah,Wyoming', Pacific: 'California,Nevada,Oregon,Washington' };
function zoneOf(c) {
  const x = drive(c)[3], lat = drive(c)[2], s = c.state; if (s === 'Arizona') return 'America/Phoenix'; if (s === 'Hawaii') return 'Pacific/Honolulu'; if (s === 'Alaska') return 'America/Anchorage';
  const split = { Florida: [-85, 'Central'], Kentucky: [-86, 'Central'], Texas: [-104.9, 'Mountain'], Nebraska: [-101, 'Mountain'], 'South Dakota': [-101, 'Mountain'] }[s]; // states with two zones
  if (split && x != null && x < split[0]) return ZONES[split[1]]; if (s === 'Tennessee' && x > -85.4) return ZONES.Eastern; if (s === 'Idaho' && lat > 45.5) return ZONES.Pacific;
  return ZONES[Object.keys(IN).find(z => IN[z].split(',').includes(s))] || '';
}
const clock = t => new Date(2000, 0, 1, ...t.split(':')).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const teeTimes = () => S.plan.filter(r => r[1] && r[4] && tripDays().some(d => d.key === r[0] && d.on) && S.list.courses.some(c => c.name === r[2])).sort((a, b) => days2(a) < days2(b) ? -1 : 1);
const days2 = r => (tripDays().find(d => d.key === r[0])?.on || '') + (r[1] || '99');
function teeEvent(r) {
  const c = S.list.courses.find(x => x.name === r[2]), on = tripDays().find(d => d.key === r[0]).on, [h, m] = r[1].split(':').map(Number), a = day(on), b = new Date(a.getFullYear(), a.getMonth(), a.getDate(), h, m + (c.holes === 9 ? 135 : 270)), t = d => stamp(d) + 'T' + [d.getHours(), d.getMinutes(), 0].map(x => String(x).padStart(2, '0')).join('');
  return { id: `tee-${stamp(a)}-${r[1].replace(':', '')}`, name: c.name, from: stamp(a) + 'T' + r[1].replace(':', '') + '00', to: t(b), zone: zoneOf(c), where: placeOf(c), title: 'Golf: ' + c.name, text: [`Tee time ${clock(r[1])}, course time.`, leaveBy(r) && `Leave by ${clock(leaveBy(r))}.`, r[7] && `Confirmation: ${r[7]}`, r[8] && `Playing: ${r[8]}`, driveText(c) && `${driveText(c)} from where you’re staying.`, c.phone && 'Phone: ' + c.phone].filter(Boolean).join('\n'), alarms: [['-P1D', 'Tomorrow: '], ['-PT2H', '']] };
}
// The plan as a message for a group chat
function planText() {
  const days = tripDays().map(d => [d, S.plan.filter(r => r[0] === d.key).sort((a, b) => days2(a) < days2(b) ? -1 : 1)]).filter(x => x[1].length);
  return ['Golf trip plan', ...days.map(([d, l]) => [dayName(d), ...l.map(r => { const c = S.list.courses.find(x => x.name === r[2]), [p, sure] = costOf(r); return [r[2], r[1] ? clock(r[1]) : 'no tee time yet', p != null && `${money(p, sure)} each`, r[4] ? 'booked' : 'not booked yet', r[8] && `playing: ${r[8]}`].filter(Boolean).join(', ') + (c?.address ? '\n' + c.address : ''); })].join('\n'))].join('\n\n') + (S.plan.some(r => !costOf(r)[1]) ? '\n\n~ means an estimate.' : '');
}

// ---- Booking reminders, as calendar events on the day a course opens ----
const remind = (c, b) => ({ id: stamp(b.on), name: c.name, from: stamp(b.on) + 'T070000', to: stamp(b.on) + 'T071500', alarms: [['-P1D', 'Tomorrow: '], ['PT0S', '']], title: `Book tee times: ${c.name}`, text: [plannedOn(c) ? `For ${nice(day(plannedOn(c)), { weekday: 'long', month: 'long', day: 'numeric' })}.` : S.first ? `For the trip starting ${nice(day(S.first), { month: 'long', day: 'numeric' })}.` : '', `Times should open today, ${c.out} days ahead. Check with the course.`, c.phone && 'Phone: ' + c.phone, c.book].filter(Boolean).join('\n') });
const stamp = d => iso(d).replace(/-/g, '');
const googleEvent = e => `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(e.title)}&dates=${e.from}/${e.to}&details=${encodeURIComponent(e.text)}${e.where ? '&location=' + encodeURIComponent(e.where) : ''}${e.zone ? '&ctz=' + encodeURIComponent(e.zone) : ''}`;
function calendar(l) {
  const t = s => s.replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n'), enc = new TextEncoder();
  const fold = s => { let o = '', n = 0; for (const c of s) { const b = enc.encode(c).length; if (n + b > 73) { o += '\r\n '; n = 1; } o += c; n += b; } return o; };
  const now = new Date().toISOString().replace(/[-:]|\.\d+/g, ''), alarm = (w, s) => ['BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + t(s), 'TRIGGER:' + w, 'END:VALARM'];
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Apex Foundry Works//Golf Trip Planner//EN', 'CALSCALE:GREGORIAN', ...l.flatMap(e => ['BEGIN:VEVENT', `UID:${e.id}-${[...enc.encode(e.name)].map(x => x.toString(16).padStart(2, '0')).join('').slice(0, 60)}@golf-trip.apexfoundryworks.com`, 'DTSTAMP:' + now, 'DTSTART:' + e.from, 'DTEND:' + e.to, 'SUMMARY:' + t(e.title), ...(e.where ? ['LOCATION:' + t(e.where)] : []), 'DESCRIPTION:' + t(e.text), ...e.alarms.flatMap(([w, s]) => alarm(w, s + e.title)), 'END:VEVENT']), 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}
const download = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 9000); };
function toBook(l) { return l.filter(c => !isBooked(c)).map(c => [c, booking(c)]).sort((a, b) => a[1].when - b[1].when); }
const planned = () => [...new Set(S.plan.map(r => r[2]))].map(n => S.list.courses.find(c => c.name === n)).filter(Boolean);
const nextPanel = (l, none) => { const soon = l.filter(x => x[1].on); return `<section class="panel"><h2>Next to book</h2>${l.length ? `<ul class="next">${l.map(([c, b]) => `<li><div><b>${esc(c.name)}</b><span class="${b.cls}">${b.text}</span></div>${b.on ? `<div class="acts"><button type="button" class="link" data-act="ics" data-c="${esc(c.name)}">Calendar file</button><a class="link" href="${esc(googleEvent(remind(c, b)))}" target="_blank" rel="noopener">Google Calendar</a></div>` : ''}</li>`).join('')}</ul>${soon.length > 1 ? `<button type="button" class="btn" data-act="ics" data-c="*" data-l="${esc(JSON.stringify(soon.map(x => x[0].name)))}">Add ${soon.length > 2 ? 'all ' + soon.length : 'both'} reminders</button>` : ''}${soon.length ? '<p class="note">A reminder goes off at 7 am the day a course opens, and the day before. The file works with Apple Calendar and Outlook.</p>' : ''}` : `<p>${none}</p>`}</section>`; };
const inState = () => S.list.courses.filter(c => c.state === S.state);
const cityList = () => { const m = new Map(); S.list.courses.filter(c => c.state === S.state).forEach(c => m.set(c.city, (m.get(c.city) || 0) + 1)); return [...m].sort((a, b) => a[0].localeCompare(b[0])); };
// Group votes, and how hard a course is: 1 easier, 2 medium, 3 harder, by the slope from the back tees
const VOTED = { yes: c => names(c.name, 'Yes').length > 0, ok: c => !names(c.name, 'No').length, both: c => VOTED.yes(c) && VOTED.ok(c), left: c => !voteOf(c.name) && names(c.name, 'Yes').length + names(c.name, 'Maybe').length > 0 };
// The same for one golfer, chosen by name. Someone taken off the trip no longer counts as chosen
const VOTED1 = { yes: v => v === 'Yes', like: v => v === 'Yes' || v === 'Maybe', no: v => v === 'No', none: v => !v };
const chosen = () => S.golfers.find(g => same(g[0], S.f.voter))?.[0] || '';
const votesFit = c => { const who = chosen(), t = (who ? VOTED1 : VOTED)[S.f.votes]; return !t || S.src.kind !== 'sheet' || t(who ? voteOf(c.name, who) : c); };
const whoVoted = c => S.src.kind !== 'sheet' ? '' : VOTES.map(v => [v, names(c.name, v)]).filter(x => x[1].length).map(([v, n]) => `<span><b>${v}:</b> ${esc((v === 'Yes' ? n.map(x => withPlace(c.name, x)) : n).join(', '))}</span>`).join(' ');
const hardness = c => !c.slope ? 0 : c.slope < 120 ? 1 : c.slope < 135 ? 2 : 3;
// Free to cancel only if the list's own words say so: a set time to cancel by, and nothing about a fee, credit or no refunds.
// What it says about discounted rates is skipped, unless they can be canceled too
function freeCancel(c) {
  let ok = false;
  for (const x of c.cancel.toLowerCase().split(/[;.]\s*/)) {
    const by = /\d+\s*\+?\s*-?(hours?|hrs?|days?)\b/.test(x), no = /\bno (cancel|refund)|non-?refundable|not refundable|can.?t be cancel/.test(x), late = /\b(within|inside|less than|under|after)\b/.test(x);
    if (/discount|hot deal|special|promo/.test(x)) { if (by && no && late) ok = true; continue; }
    if (no && !(by && late)) return false;
    if (/credit|less (a|the|any)\b|minus|rain ?check/.test(x) || (/\bfee\b|\$\d|\d%/.test(x) && !late && !/\bor\b|otherwise/.test(x))) return false;
    if (by || /\bfree\b|any ?time/.test(x)) ok = true;
  }
  return ok;
}
const FLAGS = { 'On sale now': c => c.live, 'Full-length only': c => !c.short, 'Walking allowed': c => c.walk, 'Driving range': c => c.range, 'Free cancellation': freeCancel }, SHORT = { 'Full-length only': 'Full length', 'Walking allowed': 'Walking', 'Free cancellation': 'Free to cancel' };
// ---- Saved filters, and each golfer's limits ---- a set is kept as the filters, the state, and the cities left out, so a city added later counts as in
const KINDS = ['Public', 'Resort', 'Semi-private', 'Private'], sheetSets = () => S.src.kind !== 'sheet' || S.script >= 1.8;
// The sheet can hold anything, so only what the app knows is used
function tidy(o) {
  const x = o && typeof o === 'object' ? o : {}, n = (k, lo, hi, d) => Number.isFinite(x[k]) && x[k] >= lo && x[k] <= hi ? x[k] : d, s = k => typeof x[k] === 'string' ? x[k].slice(0, 60) : '', l = (k, ok, d) => Array.isArray(x[k]) ? x[k].filter(ok) : d;
  return { state: s('state'), skip: l('skip', v => typeof v === 'string', []).slice().sort(), day: Math.round(n('day', 0, 31, 0)), time: Math.round(n('time', 0, 2, 0)), max: n('max', 1, TOP, TOP), rate: n('rate', 0, 5, 0), drive: n('drive', 0, 999, 0), hard: Math.round(n('hard', 0, 3, 0)), voter: s('voter'), votes: s('votes'), fit: s('fit'), types: KINDS.filter(t => l('types', () => true, KINDS).includes(t)), flags: Object.keys(FLAGS).filter(t => l('flags', () => true, []).includes(t)) };
}
const pack = () => tidy({ ...S.f, state: S.state, skip: cityList().map(c => c[0]).filter(c => !S.cities.includes(c)) }), limitsOf = o => tidy({ ...o, day: 0, voter: '', votes: '', fit: '' });
const isOn = (o, now = pack()) => JSON.stringify(tidy(o)) === JSON.stringify(now), myLimits = () => S.limits.find(x => same(x[0], S.me))?.[1];
function useSet(o) {
  const { state, skip, ...f } = tidy(o); if (S.list.courses.some(c => c.state === state)) S.state = state; S.f = { ...FILTERS, ...f, sort: S.f.sort }; if (S.f.day > S.list.days.length) S.f.day = 0;
  const all = cityList().map(c => c[0]); S.cities = all.filter(c => !skip.includes(c)); if (!S.cities.length) S.cities = all; S.q = ''; save(); draw();
}
function takeSets(d) { const mine = (d.sets || []).find(([n, o]) => same(n, TODO) && Array.isArray(o?.todo)); S.todo = mine ? tidyTodo(mine[1]) : NONE; S.sets = (d.sets || []).filter(x => x !== mine).map(([n, o]) => [n, tidy(o)]); S.orders = tidyOrders((d.limits || []).map(([n, o]) => [n, o?.order])); S.limits = (d.limits || []).filter(x => !x[1]?.only).map(([n, o]) => [n, limitsOf(o)]).sort((a, b) => same(b[0], S.me) - same(a[0], S.me) || a[0].localeCompare(b[0])); }
function saveSets(next, body, done) {
  const was = S.sets; S.sets = next; draw(); if (S.src.kind !== 'sheet') { keep.set('sets:' + S.src.key, next); return toast(done); }
  send(body, () => { S.sets = was; }, 'That didn’t reach the sheet. Check your connection and try again.').then(d => d && toast(done));
}
function saveLimits(o) {
  const was = S.limits; S.limits = [...was.filter(x => !same(x[0], S.me)), ...(o ? [[S.me, o]] : [])]; draw();
  send({ limits: shared(o, orderOf()) }, () => { S.limits = was; }, 'Your limits didn’t reach the sheet. Check your connection and try again.').then(d => d && toast(o ? 'Your limits are saved. The group can see them.' : 'Your limits are removed.'));
}
// ---- My order ---- each golfer can put their yes picks in order. It only settles ties between courses with as many yes votes.
// The sheet keeps it with the golfer's limits, because the group sees both, so it needs nothing newer than script 1.8. Without limits, the row says so
const tidyOrders = l => (Array.isArray(l) ? l : []).filter(x => Array.isArray(x?.[1])).map(([n, o]) => [String(n), [...new Set(o.filter(c => typeof c === 'string'))].slice(0, 40)]).filter(x => x[1].length);
const orderOf = (who = S.me) => S.orders.find(x => same(x[0], who))?.[1] || [], shared = (lim, l) => l.length ? { ...(lim || { only: true }), order: l } : lim || null;
const placed = (who = S.me) => orderOf(who).filter(c => voteOf(c, who) === 'Yes'), placeIn = (c, who) => placed(who).indexOf(c) + 1; // a vote changed from yes drops out, and the rest move up
const nth = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'), withPlace = (c, n) => { const p = placeIn(c, n); return n + (p ? ` (${nth(p)})` : ''); };
const meanPlace = c => { const l = names(c, 'Yes').map(n => placeIn(c, n)).filter(Boolean); return l.length ? l.reduce((t, x) => t + x, 0) / l.length : 1e3; };
const myYes = () => { const l = placed(); return [...l, ...ranked().map(c => c.name).filter(c => voteOf(c) === 'Yes' && !l.includes(c))]; };
function saveOrder(l, done) {
  if (!S.me || blocked()) return; const was = S.orders, name = S.me; S.orders = [...was.filter(x => !same(x[0], name)), ...(l.length ? [[name, l.slice(0, 40)]] : [])]; draw();
  if (S.src.kind !== 'sheet') { keep.set('order:' + S.src.key, S.orders); return done && toast(done); }
  const mine = S.orders; send({ limits: shared(myLimits(), l.slice(0, 40)) }, () => { if (S.orders === mine) S.orders = was; }, 'Your order didn’t reach the sheet. Check your connection and try again.').then(d => d && done && toast(done));
}
function orderPanel() {
  const l = myYes(), n = placed().length, group = S.src.kind === 'sheet'; if (l.length < 2) return '';
  if (!sheetSets()) return S.owner ? '<section class="panel"><h2>My order</h2><p>Putting your picks in order needs the sheet’s newest script.</p><div class="acts"><button type="button" class="btn" data-act="go" data-to="update">Update the sheet’s script</button></div></section>' : '';
  return `<section class="panel myorder"><h2>My order</h2><p class="soft">${n ? 'Your yes picks, favorite first.' : 'Which would you most like to play? Put your favorite first.'}${group ? ' Your group can see this. It only settles ties between courses with as many yes votes.' : ''}</p>
<ol>${l.map((c, i) => `<li><span class="num${i < n ? ' k-Yes' : ''}">${i < n ? i + 1 : '–'}</span><div><button type="button" class="name" data-act="see" data-c="${esc(c)}">${esc(c)}</button>${i < n ? '' : '<span class="soft">No place yet</span>'}</div><div class="arrows"><button type="button" data-act="shift" data-c="${esc(c)}" data-n="-1" aria-label="Move ${esc(c)} up"${i ? '' : ' disabled'}>↑</button><button type="button" data-act="shift" data-c="${esc(c)}" data-n="1" aria-label="Move ${esc(c)} down"${i < l.length - 1 ? '' : ' disabled'}>↓</button></div></li>`).join('')}</ol>
<div class="acts">${n < l.length ? '<button type="button" class="btn go" data-act="useorder">Use this order</button>' : ''}${n ? '<button type="button" class="link" data-act="noorder">Clear my order</button>' : ''}</div></section>`;
}
const WHEN = ['in the morning', 'from noon to 2', 'after 2'], HARD = ['', 'easier', 'medium', 'harder'], MUST = { 'On sale now': ['on sale now', 'not on sale yet'], 'Full-length only': ['full length', 'not full length'], 'Walking allowed': ['walking allowed', 'no walking'], 'Driving range': ['driving range', 'no driving range'], 'Free cancellation': ['free to cancel', 'not free to cancel'] };
// A set in words
function inWords(o) {
  const no = KINDS.filter(t => !o.types.includes(t)).map(t => t.toLowerCase()), day = o.day && S.list.days[o.day - 1], who = same(o.voter, S.me) ? 'you' : o.voter;
  const l = [o.max < TOP && `under $${o.max} ${WHEN[o.time]}${day ? ' on ' + day.label : ''}`, o.drive && `up to ${o.drive} min away`, o.rate && `rated ${o.rate.toFixed(1)} and up`, o.hard && `${HARD[o.hard]} courses`, no.length && `no ${no.join(' or ')} courses`, ...o.flags.map(f => MUST[f][0]), o.skip.length && `not in ${o.skip.join(' or ')}`, o.votes && (o.voter ? `${who}: ${({ yes: 'yes', like: 'yes or maybe', no: 'no', none: 'no vote yet' })[o.votes] || ''}` : ({ yes: 'someone said yes', ok: 'nobody said no', both: 'a yes and nobody said no', left: 'left to vote on' })[o.votes]), o.fit && (o.fit === '*' ? 'fits everyone’s limits' : `fits ${o.fit}’s limits`)].filter(Boolean).join(', ');
  return l ? l[0].toUpperCase() + l.slice(1) : 'Any course';
}
// Why a course doesn't fit someone's limits, and what the list doesn't say. A course fits only when both are empty
function against(c, o) {
  const no = [], ask = [], test = (v, bad, why, blank) => { if (v == null || v === '') ask.push(blank); else if (bad(v)) no.push(why); };
  if (o.max < TOP) test(low(c.prices.map(d => d[o.time])), v => v >= o.max, `$${o.max} or more ${WHEN[o.time]}`, `no price ${WHEN[o.time]}`); // the lowest on any day of the trip
  if (o.drive) test(drive(c)[0], v => v > o.drive, `over ${o.drive} min away`, 'no drive time'); if (o.rate) test(c.rating || null, v => v < o.rate, `rated under ${o.rate.toFixed(1)}`, 'no rating');
  if (o.hard) test(hardness(c) || null, v => v !== o.hard, `${HARD[hardness(c)]} course`, 'no slope rating'); if (!o.types.includes(c.type)) no.push(`${c.type.toLowerCase()} course`);
  if (c.state === o.state && o.skip.includes(c.city)) no.push(`in ${c.city}`); for (const f of o.flags) if (!FLAGS[f](c)) no.push(MUST[f][1]);
  return { no, ask, ok: !no.length && !ask.length };
}
const fitOf = () => S.src.kind !== 'sheet' ? '' : S.f.fit === '*' ? S.limits.length ? '*' : '' : S.limits.find(x => same(x[0], S.f.fit))?.[0] || '';
const limitsFit = c => { const who = fitOf(); return !who || S.limits.filter(x => who === '*' || x[0] === who).every(x => against(c, x[1]).ok); };
function whoFits(c) {
  if (S.src.kind !== 'sheet' || !S.limits.length) return ''; const l = S.limits.map(([n, o]) => [same(n, S.me) ? 'You' : n, against(c, o)]), ok = l.filter(x => x[1].ok).length, all = ok === l.length;
  return `<span class="${all ? 'sale' : 'later'}">${l.length === 1 ? `${ok ? 'Fits' : 'Doesn’t fit'} ${l[0][0] === 'You' ? 'your' : esc(l[0][0]) + '’s'} limits` : all ? `Fits all ${ok} golfers` : `Fits ${ok} of ${l.length} golfers`}</span>${l.filter(x => !x[1].ok).map(([n, a]) => `<span><b>${esc(n)}:</b> ${esc([...a.no, ...a.ask].join(', '))}</span>`).join('')}`;
}
const unset = () => S.golfers.map(g => g[0]).filter(n => !S.limits.some(x => same(x[0], n))), listed = l => l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`;
function setsPanel() {
  const now = pack(), my = myLimits(), chip = (on, act, data, t) => `<button type="button" class="chipb" data-act="${act}" ${data} aria-pressed="${on}">${t}</button>`;
  return `<fieldset><legend class="lab">Saved filters</legend>${S.sets.length || my ? `<div class="chips">${my ? chip(isOn(my, now), 'useset', 'data-i="my"', 'My limits') : ''}${S.sets.map(([n, o], i) => chip(isOn(o, now), 'useset', `data-i="${i}"`, esc(n))).join('')}</div>` : ''}<button type="button" class="link" data-act="sets">${S.sets.length || my ? 'Save or change filters' : 'Save these filters'}</button></fieldset>`;
}
function limitsPanel(pick) {
  if (S.src.kind !== 'sheet' || !sheetSets()) return ''; const left = unset(), l = S.limits;
  return `<fieldset><legend class="lab">Group limits</legend>${l.length ? `<div class="tall">${pick('fit', 'Show courses that fit', [['', 'All courses'], ...(l.length > 1 ? [['*', 'Everyone’s limits']] : []), ...l.map(([n]) => [esc(n), same(n, S.me) ? 'My limits' : esc(n) + '’s limits'])])}</div><ul class="limits">${l.map(([n, o]) => `<li><button type="button" class="link" data-act="fit" data-c="${esc(n)}">${same(n, S.me) ? 'You' : esc(n)}</button> <span class="soft">${esc(inWords(o))}</span></li>`).join('')}</ul>${left.length ? `<p class="soft small">${esc(listed(left.map(n => same(n, S.me) ? 'You' : n).sort((a, b) => (b === 'You') - (a === 'You'))))} ${left.length > 1 || same(left[0], S.me) ? 'haven’t' : 'hasn’t'} set limits, so ${left.length > 1 ? 'they aren’t' : same(left[0], S.me) ? 'you aren’t' : 'they aren’t'} counted.</p>` : ''}` : '<p class="soft small">Once golfers save their limits, each course shows who it fits.</p>'}${myLimits() ? '' : '<button type="button" class="link" data-act="sets">Set my limits</button>'}</fieldset>`;
}
// Save filters, set limits, and delete either, in one window
function setsBox(msg = '') {
  const d = $('#ask'), group = S.src.kind === 'sheet', my = myLimits(), now = pack(), ok = sheetSets();
  d.innerHTML = `<h2 id="ask-title">Saved filters</h2>${!ok ? `<p>Saving filters in your Google Sheet needs its newest script. ${S.owner ? 'It takes about two minutes, on a computer.' : 'Ask the trip owner to update it.'}</p><div class="acts">${S.owner ? '<button type="button" class="btn go" data-do="update">Update the sheet’s script</button>' : ''}<button type="button" class="btn" data-do="close">Close</button></div>` : `<p class="soft">Now showing: ${esc(inWords(now))}.</p>
<form><label><b>Save these filters as</b><input type="text" id="setname" maxlength="40" autocomplete="off" placeholder="Close and under $150" style="margin-top:6px"></label><p class="err" role="alert">${esc(msg)}</p><div class="acts"><button class="btn go">Save filters</button><button type="button" class="btn" data-do="close">Close</button></div></form>
${S.sets.length ? `<ul class="people">${S.sets.map(([n, o], i) => `<li><div><b>${esc(n)}</b><div class="soft">${esc(inWords(o))}</div></div><button type="button" class="link" data-do="drop" data-i="${i}" aria-label="Delete ${esc(n)}">Delete</button></li>`).join('')}</ul>` : ''}
<p class="note">${group ? 'In the app, only you see your saved filters. They follow you to your other devices.' : 'These stay in this browser, on this device.'}</p>
${group ? `<div class="mylim"><h3>My limits</h3><p>${my ? `<b>${esc(inWords(my))}</b>` : 'Set your top price, longest drive and anything else that matters, and the app shows which courses fit everyone.'}</p><p class="later">Everyone in the group can see your limits, including your top price.</p>${isOn(limitsOf(now), my || null) ? '' : `<p class="soft">This would save: ${esc(inWords(limitsOf(now)))}.</p>`}<div class="acts">${isOn(limitsOf(now), my || null) ? '' : `<button type="button" class="btn" data-do="limits">${my ? 'Change to the filters showing now' : 'Use the filters showing now'}</button>`}${my ? '<button type="button" class="link" data-do="nolimits">Remove my limits</button>' : ''}</div></div>` : ''}`}`;
  const end = () => { d.onclick = d.onsubmit = d.onclose = null; if (d.open) d.close(); }; d.onclose = end;
  d.onclick = e => { const b = e.target.closest('[data-do]'), what = b?.dataset.do; if (!what) return; if (what === 'close') return end(); if (what === 'update') { end(); return go('update'); }
    if (what === 'drop') { const n = S.sets[+b.dataset.i][0]; saveSets(S.sets.filter((_, i) => i !== +b.dataset.i), { set: n, filters: null }, `${n} deleted.`); return setsBox(); }
    end(); saveLimits(what === 'limits' ? limitsOf(now) : null); };
  d.onsubmit = e => { e.preventDefault(); const n = $('#setname').value.replace(/\s+/g, ' ').replace(/^[\s=+\-@']+/, '').trim().slice(0, 40), at = S.sets.findIndex(x => same(x[0], n)); if (!n) { d.querySelector('.err').textContent = 'Give these filters a name.'; return $('#setname').focus(); } if (same(n, TODO)) { d.querySelector('.err').textContent = 'The app uses that name for your to-do list. Choose another.'; return; } if (at < 0 && S.sets.length >= 20) { d.querySelector('.err').textContent = 'That’s the most you can save. Delete one first.'; return; }
    end(); saveSets(at < 0 ? [...S.sets, [n, now]] : S.sets.map((x, i) => i === at ? [x[0], now] : x), { set: n, filters: now }, `${n} saved.`); };
  if (!d.open) d.showModal();
}
// Showing what fits someone starts from every course, so no other filter hides one that fits
function showFit(who) {
  const was = S.f, at = S.cities.length; S.f = { ...FILTERS, max: TOP, sort: S.f.sort, time: S.f.time, types: who ? KINDS : FILTERS.types, fit: who }; S.cities = cityList().map(c => c[0]); save(); draw();
  const { fit, sort, ...a } = was, { fit: _, sort: __, ...b } = S.f; if (who && (JSON.stringify(a) !== JSON.stringify(b) || at !== S.cities.length)) toast('Other filters are cleared, so you see every course that fits.', 5000);
}
function matches() {
  const f = S.f;
  return order(inState().filter(c => {
    const p = c.prices.map(d => d[f.time]);
    return S.cities.includes(c.city) && f.types.includes(c.type) && (f.day ? fits(p[f.day - 1]) : f.max >= TOP || p.some(fits))
      && (c.rating || 0) >= f.rate && (!f.drive || (drive(c)[0] ?? 1e9) <= f.drive) && (!f.hard || hardness(c) === f.hard) && votesFit(c) && limitsFit(c) && f.flags.every(k => !FLAGS[k] || FLAGS[k](c));
  }), f.sort);
}

// ---- Sorting ---- a sort is 'column:1' (up) or 'column:-1' (down); blanks always go last
const low = l => { const p = l.filter(x => x != null); return p.length ? Math.min(...p) : null; };
const KEYS = {
  rank: c => c.rank, drive: c => drive(c)[0], name: c => c.name.toLowerCase(), city: c => c.city.toLowerCase(), rating: c => c.rating, price: c => low((S.f.day ? [c.prices[S.f.day - 1]] : c.prices).map(d => d[S.f.time])), book: c => booking(c).when,
  vote: c => ({ Yes: 3, Maybe: 2, No: 1 }[voteOf(c.name)] ?? null), votes: c => names(c.name, 'Yes').length * 1e9 + (1e3 - meanPlace(c.name)) * 1e5 + names(c.name, 'Maybe').length * 100 - names(c.name, 'No').length, from: c => from(c)[0]
};
const DOWN = ['rating', 'vote', 'votes']; // these start with the highest
const keyOf = k => KEYS[k] || (/^day\d+$/.test(k) && S.list.days[+k.slice(3)] ? c => c.prices[+k.slice(3)][S.f.time] : KEYS.rank);
function order(l, sort) {
  const [k, d] = sort.split(':'), key = keyOf(k);
  return l.map(c => [c, key(c)]).sort(([a, x], [b, y]) => (x == null) - (y == null) || (x == null || x === y ? 0 : (x < y ? -1 : 1) * d) || a.rank - b.rank).map(x => x[0]);
}
const sortHead = (k, t, now, cls = '') => { const [a, d] = now.split(':'), on = a === k; return `<th scope="col"${cls && ` class="${cls}"`}${on ? ` aria-sort="${d > 0 ? 'ascending' : 'descending'}"` : ''}><button type="button" class="sorter" data-act="sort" data-k="${k}">${t}<span aria-hidden="true">${on ? d > 0 ? '▲' : '▼' : '↕'}</span></button></th>`; };
const WORDS = { drive: ['Shortest drive', 'Longest drive'], rank: ['Ranking', 'Ranking, last first'], name: ['Course, A to Z', 'Course, Z to A'], city: ['City, A to Z', 'City, Z to A'], rating: ['Rating, low to high', 'Rating, high to low'], price: ['Price, low to high', 'Price, high to low'], from: ['Price, low to high', 'Price, high to low'], book: ['Opens soonest', 'Opens latest'], vote: ['Your vote, no first', 'Your vote, yes first'], votes: ['Fewest votes', 'Most votes'] };
const sortWord = v => { const [k, d] = v.split(':'), i = d > 0 ? 0 : 1; return WORDS[k]?.[i] || `${S.list.days[+k.slice(3)]?.label} price, ${i ? 'high to low' : 'low to high'}`; };
const sortPick = (now, l) => `<label class="sortby">Sort by <select id="sort">${(l.includes(now) ? l : [...l, now]).map(v => `<option value="${v}"${v === now ? ' selected' : ''}>${esc(sortWord(v))}</option>`).join('')}</select></label>`;
const SORTS = ['rank:1', 'price:1', 'price:-1', 'rating:-1', 'book:1', 'name:1', 'city:1', 'vote:-1'], sorts = () => [...SORTS.slice(0, 3), ...(long(S.list.days) ? S.list.days.map((d, i) => `day${i}:1`) : []), ...SORTS.slice(3), ...(S.list.courses.some(c => drive(c)[0] != null) ? ['drive:1'] : [])], PICKSORTS = ['votes:-1', 'vote:-1', 'from:1', 'from:-1', 'book:1', 'name:1'];
const from = c => { const p = c.prices.map(d => d[0]).filter(x => x != null); if (p.length) return [Math.min(...p), 'morning']; const q = c.prices.flat().filter(x => x != null); return q.length ? [Math.min(...q), 'later'] : [null, '']; };

// ---- Scorecard ----
const sumOf = l => l.every(x => x != null) ? l.reduce((t, x) => t + x, 0) : null, yards = n => n.toLocaleString('en-US');
function scorecard(c) {
  if (!c.cards.length) return '';
  const card = c.cards.find(x => (x.name || 'Main') === S.card) || c.cards[0], size = t => sumOf(t.yards.slice(0, card.holes)) || 0, aim = card.holes === 9 ? 3100 : 6200;
  const tee = card.tees.find(t => same(t.name, S.tee || '')) || [...card.tees].sort((a, b) => Math.abs(size(a) - aim) - Math.abs(size(b) - aim))[0];
  const all = l => sumOf(l.slice(0, card.holes)), line = (k, full, l, a, cls = '') => l ? `<tr${cls && ` class="${cls}"`}><th scope="row"><abbr title="${full}">${k}</abbr></th>${l.slice(a, a + 9).map(x => `<td>${x ?? '–'}</td>`).join('')}<td class="sum">${/^H/.test(k) ? '' : sumOf(l.slice(a, a + 9)) ?? '–'}</td></tr>` : '';
  const nine = a => `<table><caption>${card.holes === 9 ? 'Nine holes' : a ? 'Back nine' : 'Front nine'}</caption><thead><tr><th scope="col">Hole</th>${Array.from({ length: 9 }, (_, i) => `<th scope="col">${a + i + 1}</th>`).join('')}<th scope="col" class="sum">${a ? 'In' : 'Out'}</th></tr></thead><tbody>${line('Yards', `Yards from ${esc(tee.name)}`, tee.yards, a, 'yds')}${line('Par', 'Par', card.par, a)}${line('Hcp', 'Handicap', card.hcp, a)}${line('W par', 'Women’s par', card.wpar, a)}${line('W hcp', 'Women’s handicap', card.whcp, a)}</tbody></table>`;
  const pick = (act, l, on, name) => `<div class="seg" role="group" aria-label="${name}">${l.map(x => `<button type="button" data-act="${act}" data-c="${esc(x)}" aria-pressed="${x === on}">${esc(x)}</button>`).join('')}</div>`, t = all(tee.yards), p = all(card.par), site = /^https?:/.test(card.source) && new URL(card.source).hostname.replace(/^www\./, '');
  return `<section class="panel scorecard"><h2>Scorecard</h2>${c.cards.length > 1 ? pick('card', c.cards.map(x => x.name || 'Main'), card.name || 'Main', 'Nines') : ''}${card.tees.length > 1 ? pick('tees', card.tees.map(x => x.name), tee.name, 'Tees') : ''}
<p><b>${esc(tee.name)}</b>${[t && ` ${yards(t)} yards`, p && ` par ${p}`, tee.rating && ` rating ${tee.rating.toFixed(1)}`, tee.slope && ` slope ${tee.slope}`].filter(Boolean).map(x => ',' + x).join('').replace(/^,/, ':')}</p>
<div class="nines">${nine(0)}${card.holes === 9 ? '' : nine(9)}</div>${card.source ? `<p class="note">${site ? `From <a href="${esc(card.source)}" target="_blank" rel="noopener">${esc(site)}</a>. Yardages can change, so check the card at the course.` : esc(card.source) + '.'}</p>` : ''}</section>`;
}

// ---- Screens ----
const buttons = c => `<div class="vote" role="group" aria-label="Your vote for ${esc(c.name)}">${VOTES.map(v => `<button type="button" data-act="vote" data-c="${esc(c.name)}" data-v="${v}" aria-pressed="${voteOf(c.name) === v}">${v}</button>`).join('')}</div>`;
const tally = c => VOTES.map(v => [v, names(c.name, v)]).filter(x => x[1].length).map(([v, n]) => `<div><b>${v}:</b> ${esc((v === 'Yes' ? n.map(x => withPlace(c.name, x)) : n).join(', '))}</div>`).join('') + S.votes.filter(v => v[1] === c.name && v[3]).map(v => `<div class="said"><b>${esc(v[0])}:</b> “${esc(v[3])}”</div>`).join('') || '<span class="soft">No votes yet</span>';
// ---- Needs you ---- what each golfer has left to do: worked out from the trip, then the items they type.
// The typed list is private. In the sheet it is kept as one of the golfer's own saved filters, so it needs nothing newer than script 1.8.
// It is { list: [[what, by when, done]], hide: [the trip items they put away] }
const TODO = 'To-do list', NONE = { list: [], hide: [] }, MOST = 30, todoKey = x => x[1] + '|' + x[0], isDay = v => /^20\d\d-\d\d-\d\d$/.test(v) && !isNaN(day(v));
function tidyTodo(o) {
  const l = k => Array.isArray(o?.[k]) ? o[k] : [];
  return { list: l('todo').filter(x => Array.isArray(x) && typeof x[0] === 'string' && x[0].trim()).map(x => [x[0].trim().slice(0, 120), isDay(x[1]) ? x[1] : '', !!x[2]]).slice(0, MOST), hide: l('hide').filter(x => typeof x === 'string').slice(-20) };
}
function saveTodo(next, done) {
  const was = S.todo; S.todo = next; draw();
  const o = { todo: next.list, hide: next.hide.slice(-20) }, none = !next.list.length && !next.hide.length;
  if (S.src.kind !== 'sheet') { keep.set('todo:' + S.src.key, o); return done && toast(done); }
  send({ set: TODO, filters: none ? null : o }, () => { if (S.todo === next) S.todo = was; }, 'Your list didn’t reach the sheet. Check your connection and try again.').then(d => d && done && toast(done));
}
// The last day to cancel free of charge, going by the longest notice the list mentions. Only for policies that clearly allow it
function cancelBy(c, on) {
  if (!on || !freeCancel(c)) return ''; const l = [...c.cancel.toLowerCase().matchAll(/(\d+)\s*\+?\s*-?\s*(hour|hr|day)/g)].map(x => x[2] === 'day' ? +x[1] : Math.ceil(x[1] / 24)); return l.length ? iso(day(on, -Math.max(...l))) : '';
}
// Each one is { id, what, more, on: the day it's for, soon: nothing to do until that day, acts }. An id says enough that a changed item counts as new
function tripNeeds() {
  const out = [], sheet = S.src.kind === 'sheet', can = !sheet || S.owner, now = today(), days = tripDays().filter(d => d.on), last = days.at(-1)?.on, add = (id, what, more, acts, on = '', soon = false) => out.push({ id, what, more, acts, on, soon });
  const to = (t, v) => `<button type="button" class="btn" data-act="go" data-to="${v}">${t}</button>`, on = d => nice(day(d), { weekday: 'long', month: 'short', day: 'numeric' }), set = days.length > 0 && days.every(d => S.plan.some(r => r[0] === d.key && r[4]));
  const remindMe = (c, b) => `<button type="button" class="btn" data-act="ics" data-c="${esc(c.name)}">Remind me</button><a class="link" href="${esc(googleEvent(remind(c, b)))}" target="_blank" rel="noopener">Google Calendar</a>`;
  if (sheet) for (const [a, b, n] of debts()) if (same(a, S.me)) add(`owe:${b}:${n}`, `Pay ${b} ${dollars(n)}`, S.owner ? 'Once you have, choose Mark as paid on Day plan.' : 'Once you have, ask the trip owner to mark it as paid.', to('Day plan', 'plan'));
  if (last && last < now) return out;
  const yes = ranked().filter(c => names(c.name, 'Yes').length && !S.plan.some(r => r[2] === c.name)), free = days.filter(d => d.on >= now && !S.plan.some(r => r[0] === d.key));
  if (sheet && !set) {
    const left = ranked().filter(c => !voteOf(c.name)).length, mine = S.votes.some(v => v[2] && same(v[0], S.me));
    if (!mine) add('vote', 'Vote on the courses', 'Your group is waiting to see what you’d like to play.', to('Vote', 'review'), S.voteBy);
    else if (left) add('vote:' + left, `Vote on ${left} more ${left === 1 ? 'pick' : 'picks'}`, `Someone said yes or maybe to ${left === 1 ? 'it' : 'them'}.`, '<button type="button" class="btn" data-act="todo">Vote</button>', S.voteBy);
    if (sheetSets() && !myLimits()) add('limits', 'Set your limits', 'Add your top price and longest drive, so the group sees which courses fit you.', to('Set limits', 'list'));
  }
  if (!can) return out;
  if (!S.first) add('first', 'Choose the first day of the trip', 'The app uses it to work out when tee times open.', S.view === 'start' ? '' : to('Location', 'start'));
  if (S.owner && !current()) add('script:' + NEWEST, 'Update the sheet’s script', 'Some features need the newest one. It takes about two minutes, on a computer.', to('See the steps', 'update'));
  if (S.owner && S.golfers.length < 2) add('golfers', 'Add your golfers', 'Each one gets a private link to vote with.', to('Golfers', 'group'));
  else if (S.owner && !set) { const l = S.golfers.map(g => g[0]).filter(n => !same(n, S.me) && !S.votes.some(v => v[2] && same(v[0], n))); if (l.length) add('ask:' + l.join(), l.length > 3 ? `Ask ${l.length} golfers to vote` : `Ask ${listed(l)} to vote`, `${l.length > 3 ? listed(l) : 'They'} haven’t voted on anything yet.`, to('Picks', 'picks')); }
  for (const r of S.plan) {
    const c = courseOf(r), d = days.find(x => x.key === r[0]); if (!c || d && d.on < now) continue; const when = d ? `For ${on(d.on)}. ` : '';
    if (!r[4]) {
      const b = booking(c), warn = [isOld(c) && `The price was checked ${ago(checkedOn(c))}, so check it again.`, !c.cancel && 'Your list has no cancellation policy, so ask before you pay.'].filter(Boolean).join(' '), call = c.phone ? `<a class="link" href="tel:${esc(c.phone.replace(/[^\d+]/g, ''))}">Call ${esc(c.phone)}</a>` : '';
      if (b.on) add(`book:${r[0]}:${c.name}`, `Book ${c.name}`, `${when}Tee times open ${on(iso(b.on))}. ${warn}`, remindMe(c, b), iso(b.on), true);
      else add(`book:${r[0]}:${c.name}:${b.when}`, b.when === Infinity ? `Ask ${c.name} when tee times open` : `Book ${c.name}`, `${when}${b.when === 0 ? 'Tee times are on sale. ' : b.when === 1 ? 'Tee times should be open. ' : ''}${warn}`, to('Day plan', 'edit') + call);
      continue;
    }
    const gaps = [!r[1] && 'tee time', details() && !r[7] && 'confirmation number', r[5] && (r[3] === '' || r[3] == null) && 'cost'].filter(Boolean), by = cancelBy(c, d?.on);
    if (gaps.length) add(`gaps:${r[0]}:${c.name}:${gaps.length}`, `Add the ${listed(gaps)} for ${c.name}`, `${when}It’s booked, so your golfers will look for ${gaps.length > 1 ? 'these' : 'this'}.`, to('Day plan', 'edit'));
    if (by && by >= now) add(`cancel:${r[0]}:${c.name}`, `Last day to cancel ${c.name} for free`, `Your list says: “${c.cancel.replace(/[.\s]+$/, '')}.” Check with the course, because your rate may differ.`, '', by, by > now);
  }
  if (free.length && yes.length) {
    const open = yes.slice(0, 3).filter(c => !booking(c).on && booking(c).when < 2).map(c => c.name);
    add(`plan:${free.length}`, S.plan.length ? `Choose a course for ${listed(free.length > 3 ? [`${free.length} days`] : free.map(d => nice(day(d.on), { weekday: 'long' })))}` : 'Make the day plan', `${yes.length} ${yes.length === 1 ? 'course has' : 'courses have'} a yes and ${yes.length === 1 ? 'isn’t' : 'aren’t'} on a day yet.${open.length ? ` Tee times should be open at ${listed(open)}.` : ''}`, to('Day plan', 'edit'));
    for (const c of yes.slice(0, 3)) { const b = booking(c); if (b.on) add(`opens:${c.name}`, `Tee times open at ${c.name}`, 'It has a yes, and it isn’t on the day plan yet.', remindMe(c, b), iso(b.on), true); }
  }
  return out;
}
const byDay = (a, b) => (a.on || '9999').localeCompare(b.on || '9999');
function allNeeds() {
  const now = today(), all = tripNeeds(), trip = all.filter(x => !S.todo.hide.includes(x.id)), mine = S.todo.list.filter(x => !x[2]);
  return { now: trip.filter(x => !x.soon || x.on <= now).sort(byDay), later: trip.filter(x => x.soon && x.on > now).sort(byDay), hidden: all.length - trip.length, mine, due: mine.filter(x => !x[1] || x[1] <= now) };
}
function dueText(on) { if (!on) return ''; const n = -since(on); return `<span class="${n <= 0 ? 'later' : 'soft'}">${n < 0 ? 'Was due ' + nice(day(on)) : n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : nice(day(on), { weekday: 'short', month: 'short', day: 'numeric' })}</span>`; }
function showNeeds() {
  const b = $('#needs'), x = S.src ? allNeeds() : null, n = x ? x.now.length + x.due.length : 0; b.hidden = !n; b.innerHTML = `<span class="as">Needs you</span><b>${n}</b>`; b.title = 'Needs you'; b.setAttribute('aria-label', `Needs you: ${n} ${n === 1 ? 'thing' : 'things'} to do`);
}
function needsPanel() {
  const x = allNeeds(), sheet = S.src.kind === 'sheet', n = x.now.length + x.due.length, ok = sheetSets(), done = S.todo.list.filter(i => i[2]); if (S.src.kind === 'sample' && !n && !x.later.length && !S.todo.list.length) return '';
  const row = i => `<li><div><b>${esc(i.what)}</b>${i.on ? ` ${dueText(i.on)}` : ''}<p class="soft">${esc(i.more.trim())}</p></div><div class="acts">${i.acts}${ok ? `<button type="button" class="link" data-act="hideneed" data-c="${esc(i.id)}" aria-label="Hide: ${esc(i.what)}">Hide</button>` : ''}</div></li>`;
  const item = i => `<li><label class="done"><input type="checkbox" data-todo="${esc(todoKey(i))}"${i[2] ? ' checked' : ''}><span>${i[2] ? `<s>${esc(i[0])}</s>` : esc(i[0])}${i[2] ? '' : ` ${dueText(i[1])}`}</span></label><div class="acts">${i[2] ? '' : `${i[1] > today() ? `<button type="button" class="link" data-act="todoics" data-c="${esc(todoKey(i))}" aria-label="Remind me: ${esc(i[0])}">Remind me</button>` : ''}<button type="button" class="link" data-act="edittodo" data-c="${esc(todoKey(i))}" aria-label="Change: ${esc(i[0])}">Change</button>`}<button type="button" class="link" data-act="droptodo" data-c="${esc(todoKey(i))}" aria-label="Delete: ${esc(i[0])}">Delete</button></div></li>`;
  const top = small.matches ? 3 : 4, first = x.now.slice(0, top), rest = x.now.slice(top), mine = [...x.mine].sort((a, b) => byDay({ on: a[1] }, { on: b[1] })), fold = (k, t, l) => l.length ? `<details data-fold="${k}"${S.folds[k] ? ' open' : ''}><summary>${t}</summary><ul class="todos">${l.join('')}</ul></details>` : '', edit = S.todo.list.find(i => todoKey(i) === S.edit);
  return `<section class="panel needs" id="needspanel" aria-labelledby="needs-title"><h2 id="needs-title" tabindex="-1">Needs you${n ? ` <span class="count">${n}</span>` : ''}</h2><div class="halves"><div><h3>From your trip</h3>${first.length ? `<ul class="todos">${first.map(row).join('')}</ul>` : `<p>${n ? 'Nothing right now.' : 'You’re all caught up.'}</p>`}${fold('rest', `${rest.length} more`, rest.map(row))}${fold('later', `Coming up (${x.later.length})`, x.later.map(row))}${x.hidden ? `<button type="button" class="link" data-act="unhideneeds">Show ${x.hidden} hidden</button>` : ''}</div>
<div><h3>Your list</h3>${!ok ? `<p>Adding your own items needs the sheet’s newest script. ${S.owner ? '<button type="button" class="link" data-act="go" data-to="update">See the steps</button>' : 'Ask the trip owner to update it.'}</p>` : `${mine.length ? `<ul class="todos mine">${mine.map(item).join('')}</ul>` : ''}${fold('done', `Done (${done.length})`, done.map(item))}
${S.adding ? `<form id="todoform"><label>${edit ? 'Change this item' : 'What do you need to do?'}<input type="text" id="todotext" data-keep="todo" maxlength="120" required autocomplete="off" placeholder="Call about cancellation terms" value="${esc(edit?.[0] || '')}"></label><label>By when, if it matters<input type="date" id="tododay" data-keep="todo" value="${esc(edit?.[1] || '')}"></label><p class="err" id="todoerr" role="alert"></p><div class="acts"><button class="btn go">${edit ? 'Save' : 'Add'}</button><button type="button" class="btn" data-act="canceltodo">Cancel</button></div></form>` : '<button type="button" class="btn" data-act="addtodo">Add an item</button>'}<p class="note">${sheet ? 'In the app, only you see your list. It follows you to your other devices.' : 'Your list stays in this browser, on this device.'}</p>`}</div></div></section>`;
}

const views = {
  start() {
    const states = [...new Set(S.list.courses.map(c => c.state))].sort(), list = cityList(), all = S.cities.length === list.length, n = inState().filter(c => S.cities.includes(c.city)).length, k = S.src.kind;
    return `<main class="start">${needsPanel()}<div><h2 class="title">Where do you want to play?</h2>
<section><h2>Course list</h2><div class="file"><div><b>${esc(S.src.name)}</b><span class="soft">${S.list.courses.length} courses, ${k === 'sheet' ? 'from a Google Sheet' : k === 'file' ? 'from your Excel file' : 'made up, so you can try the app'}</span></div></div>
<div class="source">${k === 'sheet' ? '<button type="button" class="btn" data-act="go" data-to="trips">My trips</button>' : ''}${k === 'sheet' ? '' : `<label class="btn" tabindex="0" id="pick">Choose an Excel file<input type="file" id="file" accept=".xlsx" hidden></label>`}${k === 'sheet' && S.owner ? '<button type="button" class="btn" data-act="go" data-to="add">Add a course</button>' : ''}${k === 'sheet' && S.owner && !current() ? '<button type="button" class="btn" data-act="go" data-to="update">Update the sheet’s script</button>' : ''}${k === 'sheet' ? '' : '<button type="button" class="btn" data-act="go" data-to="newtrip">Vote as a group</button>'}${k !== 'file' ? '' : '<button type="button" class="btn" data-act="sample">Use the sample courses</button>'}</div>
${S.err ? `<p class="err" role="alert" style="margin-top:12px">${esc(S.err)}</p>` : ''}
<p class="note">${k === 'sheet' ? 'Votes, notes and the day plan are saved in the sheet, so your whole group sees them. <a href="how-to.html#sheet">Changing the sheet safely</a>' : (k === 'sample' ? 'Choose your own Excel file or Google Sheet to see real courses. ' : '') + 'Votes stay on this device. To vote as a group, use a Google Sheet.'}</p></section>
<section><h2>Plan a new trip</h2><ol class="steps"><li>Answer a few questions here, or fill in the starter file.</li><li>Give it to Claude, which finds the courses and makes an Excel file.</li><li>Choose that Excel file here.</li></ol><div class="acts"><button type="button" class="btn" data-act="go" data-to="request">Answer the questions</button><a class="btn" href="golf-trip-starter.xlsx" download="Golf Trip Starter.xlsx">Get the starter file</a><a class="btn" href="how-to.html">Read the directions</a></div></section>
<section><h2><label for="first">First day of the trip</label></h2><input type="date" id="first" value="${esc(S.first)}"><p class="note">Used to work out when each course opens for booking.</p></section>${stayBox()}</div>
<section class="panel"><label class="state"><b>State</b><select id="state" style="margin-top:6px">${states.map(s => `<option${s === S.state ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select></label>
<div class="row"><h2 style="margin:0">Cities</h2><button type="button" class="btn" data-act="allcities">${all ? 'Clear all' : 'Select all'}</button></div>
<div class="cities">${list.map(([c, x]) => `<button type="button" data-act="city" data-c="${esc(c)}" aria-pressed="${S.cities.includes(c)}">${esc(c)}<span>${x}</span></button>`).join('')}</div>
<div class="row"><p><span class="big">${n}</span> ${n === 1 ? 'course' : 'courses'} to go through</p><button type="button" class="btn go" data-act="go" data-to="list"${n ? '' : ' disabled'}>Show courses</button></div></section></main>`;
  },
  list() {
    const f = S.f, days = S.list.days, tick = (k, v, t = v) => `<label><input type="checkbox" data-tick="${k}" value="${esc(v)}"${(k === 'cities' ? S.cities : f[k]).includes(v) ? ' checked' : ''}>${esc(t)}</label>`;
    const seg = (k, l, name) => `<div class="seg" role="group" aria-label="${name}">${l.map((t, i) => `<button type="button" data-act="seg" data-k="${k}" data-i="${i}" aria-pressed="${f[k] === i}">${esc(t)}</button>`).join('')}</div>`;
    const pick = (k, label, l) => `<div class="pick"><label for="${k}">${label}</label><select id="${k}" data-pick="${k}">${l.map(([v, t]) => `<option value="${v}"${String(f[k]) === String(v) ? ' selected' : ''}>${t}</option>`).join('')}</select></div>`, some = g => S.list.courses.some(c => g(c) != null);
    return `<main class="narrow"><details class="filters" id="filters"${wide.matches || S.open ? ' open' : ''}><summary>Filters</summary><div class="row fhead"><h2>Filters</h2><button type="button" class="link" data-act="reset">Clear filters</button></div>
${setsPanel()}
<fieldset><legend class="lab">Where in ${esc(S.state)}</legend><div class="ticks">${cityList().map(c => tick('cities', c[0])).join('')}</div>${some(c => drive(c)[0]) ? pick('drive', 'Drive', [[0, 'Any distance'], ...[15, 20, 30, 45].map(n => [n, `Up to ${n} min`])]) : ''}</fieldset>
<fieldset><legend class="lab" id="cap">${cap()}</legend><input type="range" id="max" min="50" max="${TOP}" step="10" value="${f.max}" aria-labelledby="cap">${days.length > 4 ? `<div class="seg pick" style="--d:${Math.min(7, days.length)}" role="group" aria-label="Day">${['Any day', ...days.map(d => d.label)].map((t, i) => `<button type="button" data-act="seg" data-k="day" data-i="${i}" aria-pressed="${f.day === i}">${i ? esc(t).replace(' ', '<br>') : t}</button>`).join('')}</div>` : days.length > 1 ? seg('day', ['Any day', ...days.map(d => d.short)], 'Day') : ''}${seg('time', TIMES, 'Time of day')}</fieldset>
<fieldset><legend class="lab">The course</legend><div class="ticks">${['Public', 'Resort', 'Semi-private', 'Private'].map(t => tick('types', t)).join('')}</div>${pick('rate', 'Golfer rating', [[0, 'Any'], [4, '4.0 and up'], [4.3, '4.3 and up'], [4.5, '4.5 and up']])}${some(c => c.slope) ? pick('hard', 'Difficulty', [[0, 'Any'], [1, 'Easier'], [2, 'Medium'], [3, 'Harder']]) : ''}
<details class="what"><summary>What these mean</summary><p><b>Golfer rating</b> is stars out of 5 from golfers who played there, usually on GolfNow. A dash means none was found.</p><p><b>Difficulty</b> is the slope rating from the back tees: easier is under 120, and harder is 135 or more. Middle tees play easier.</p><p><b>Free to cancel</b> means your list says you can cancel by a set time at no charge. Discounted rates often can’t be canceled, so check before you book.</p></details></fieldset>
<fieldset><legend class="lab">Must have</legend><div class="ticks">${Object.keys(FLAGS).map(t => tick('flags', t, SHORT[t])).join('')}</div></fieldset>
${S.src.kind === 'sheet' ? `<fieldset><legend class="lab">Group votes</legend><div class="tall">${pick('voter', 'Whose votes', [['', 'Anyone'], ...S.golfers.map(([n]) => [esc(n), esc(n) + (same(n, S.me) ? ' (you)' : '')])])}${pick('votes', 'Show', chosen() ? [['', 'All courses'], ['yes', 'Said yes'], ['like', 'Said yes or maybe'], ['no', 'Said no'], ['none', 'Hasn’t voted on']] : [['', 'All courses'], ['yes', 'Someone said yes'], ['ok', 'Nobody said no'], ['both', 'A yes, and nobody said no'], ['left', 'Left for me to vote on']])}</div></fieldset>` : ''}${limitsPanel(pick)}</details><section class="found">${searchBox('find', 'Search by course or city', S.q)}<div id="found">${found()}</div></section></main>`;
  },
  review() {
    const l = matches(); if (!l.length) return `<main class="picks">${searchBox('jump', 'Search by course or city')}${nothing()}</main>`;
    if (!l.some(c => c.name === S.at)) S.at = l[0].name;
    const i = l.findIndex(c => c.name === S.at), c = l[i], b = booking(c), days = S.list.days, link = (u, t) => `<a href="${esc(u)}" target="_blank" rel="noopener">${t}</a>`;
    const fact = (k, v) => v ? `<div><dt>${k}</dt><dd>${v}</dd></div>` : '', done = l.filter(x => voteOf(x.name)).length;
    return `<main class="review"><aside class="stack" aria-label="Courses"><h2>${done} of ${l.length} decided</h2>${sortPick(S.f.sort, sorts())}${l.map(x => { const v = voteOf(x.name); return `<button type="button" data-act="open" data-c="${esc(x.name)}" class="v-${v}"${x === c ? ' aria-current="true"' : ''}><span>${esc(x.name)}</span><span>${v}</span></button>`; }).join('')}</aside>
<section class="course">${searchBox('jump', 'Search by course or city')}<div class="row"><div><p class="soft">${i + 1} of ${l.length}</p><h2 class="title" tabindex="-1" id="course">${esc(c.name)}</h2><p class="soft">${esc(c.city)}, ${esc(c.state)}. ${esc(c.type)}.${c.rating ? ` Rated ${c.rating.toFixed(1)}${c.reviews ? ` by ${c.reviews.toLocaleString('en-US')} golfers` : ''}.` : ''}</p>${c.site || c.book ? `<p class="sites">${[c.site && link(c.site, 'Website'), c.book && link(c.book, 'See tee times')].filter(Boolean).join('')}</p>` : ''}</div><div><p class="${b.cls}">${b.text}</p>${daysOut(c)}</div></div>
<div class="grid">${days.length > 4 ? sideways(c, days) : `<table><thead><tr><th scope="col">${c.live ? 'Price' : 'Estimate'}</th>${days.map(d => `<th scope="col">${esc(d.label)}</th>`).join('')}</tr></thead><tbody>${TIMES.map((t, k) => `<tr><th scope="row">${t}</th>${c.prices.map(p => `<td class="${fits(p[k]) ? '' : 'over'}">${money(p[k], c.live)}</td>`).join('')}</tr>`).join('')}</tbody></table>`}${checkedOn(c) || (S.owner && newer()) ? `<div class="row checkrow">${checkedText(c)}${S.owner && newer() && checkedOn(c) !== today() ? `<button type="button" class="link" data-act="checked" data-c="${esc(c.name)}">I checked it today</button>` : ''}</div>` : ''}</div>
${c.why ? `<p>${esc(c.why)}</p>` : ''}
${scorecard(c)}
<dl class="facts">${fact('Booking', esc(c.status) + (c.book ? `${c.status ? '<br>' : ''}${link(c.book, 'See tee times')}` : ''))}${fact('Phone', c.phone ? `<a href="tel:${esc(c.phone.replace(/[^\d+]/g, ''))}">${esc(c.phone)}</a>` : '')}${fact('Prepaid', esc(c.prepaid))}${fact('Cancellation', esc(c.cancel))}${fact('Course', [c.holes && c.holes + ' holes', c.par && 'par ' + c.par].filter(Boolean).join(', '))}${fact('Back tees', c.back ? c.back.toLocaleString('en-US') + ' yards' + (c.slope ? ', slope ' + c.slope : '') : '')}${fact('Middle tees', esc(c.mid))}${fact('Cart', esc(c.cart))}${fact('Address', c.address ? link(mapLink(placeOf(c)), esc(c.address)) : S.src.kind === 'sample' ? '' : link(mapLink(placeOf(c)), 'Find it in Google Maps'))}${fact('Drive', driveText(c) + (route(c) ? `${driveText(c) ? '<br>' : ''}${link(route(c), 'Directions')}` : ''))}${fact('Courses nearby', near(c).map(([x, n]) => `${esc(x.name)} <span class="soft">(${far(n)})</span>`).join('<br>'))}${fact('Scorecard', c.card ? link(c.card, 'See the scorecard') : '')}${fact('Votes', tally(c))}${fact('Group limits', whoFits(c) && `<div class="voted fitline">${whoFits(c)}</div>`)}</dl>
<form class="mynote" id="noteform" data-c="${esc(c.name)}"><label for="note"><b>Your note</b> <span class="soft">${S.src.kind === 'sheet' ? 'Your group sees it.' : 'Only on this device.'}</span></label><input type="text" id="note" data-keep="${esc(c.name)}" maxlength="200" autocomplete="off" placeholder="Too far, or played it and loved it" value="${esc(S.notes[c.name] ?? noteOf(c.name))}"><button class="btn">Save note</button></form>
<div class="decide"><button type="button" class="btn" data-act="step" data-n="-1">Back</button>${buttons(c)}<button type="button" class="btn" data-act="step" data-n="1">Skip</button></div></section></main>`;
  },
  picks() {
    const l = order(ranked(), S.picksort), mine = l.filter(c => voteOf(c.name) === 'Yes'), sum = mine.reduce((t, c) => t + (from(c)[0] || 0), 0), g = S.src.kind === 'sheet' ? [...new Set(S.votes.filter(v => v[2]).map(v => v[0]))].sort() : golfers(), next = toBook(l.filter(c => names(c.name, 'Yes').length));
    return `<main class="picks"><div class="row"><div><h2 class="title">${S.src.kind === 'sheet' ? 'Group picks' : 'My picks'}</h2><p class="soft">${g.length ? `Votes from ${esc(g.join(', '))}` : 'Courses with a yes or maybe show up here.'}</p></div>
<div class="acts">${S.src.kind !== 'sheet' || S.owner ? '<button type="button" class="btn" data-act="invite">Invite golfers</button>' : ''}<button type="button" class="btn" data-act="print"${l.length ? '' : ' disabled'}>Print</button><button type="button" class="btn go" data-act="excel"${l.length ? '' : ' disabled'}>Save to Excel</button></div></div>
${S.src.kind === 'sheet' ? waitingFor(l) : ''}${orderPanel()}
${l.length ? `<div>${sortPick(S.picksort, PICKSORTS)}</div><table class="cards"><thead><tr>${sortHead('name', 'Course', S.picksort)}${sortHead('vote', 'Your vote', S.picksort)}${sortHead('votes', 'Everyone', S.picksort)}${sortHead('from', 'From', S.picksort, 'n')}${sortHead('book', 'Booking', S.picksort)}<th scope="col">Cancellation</th><th scope="col">Phone</th></tr></thead><tbody>${l.map(c => { const v = voteOf(c.name), b = booking(c), p = from(c); return `<tr><th scope="row" class="wide"><button type="button" class="name" data-act="see" data-c="${esc(c.name)}">${esc(c.name)}</button><div class="soft" style="font-weight:400">${esc(c.city)}</div></th><td><span class="lab2">Your vote</span>${v ? `<span class="chip v-${v}">${v}</span><button type="button" class="remove" data-act="remove" data-c="${esc(c.name)}" aria-label="Remove your vote for ${esc(c.name)}">Remove</button>` : '–'}</td><td class="mid tally"><span class="lab2">Everyone</span>${tally(c)}${whoFits(c) ? `<div class="voted fitline">${whoFits(c)}</div>` : ''}</td><td class="n"><span class="lab2">From</span><b>${money(p[0], c.live)}</b><div class="soft">${p[1]}</div>${isOld(c) ? `<div class="later age">Checked ${nice(day(checkedOn(c)))}</div>` : ''}</td><td class="mid"><span class="lab2">Booking</span><span class="${b.cls}">${b.text}</span>${daysOut(c)}</td><td class="wide"><span class="lab2">Cancellation</span>${esc(c.cancel) || '–'}</td><td class="wide">${c.phone ? `<a href="tel:${esc(c.phone.replace(/[^\d+]/g, ''))}" style="white-space:nowrap">${esc(c.phone)}</a>` : '–'}</td></tr>`; }).join('')}</tbody></table>
<div class="two"><section class="panel"><h2>Cost per golfer</h2>${mine.length ? `<p><span class="big">${mine.every(c => c.live) ? '' : '~'}$${Math.round(sum)}</span> for your ${mine.length} yes ${mine.length === 1 ? 'pick' : 'picks'}, at the lowest price shown</p>` : '<p>Vote yes on a course to see the cost.</p>'}</section>
${nextPanel(next, 'Courses with a yes show up here.')}</div>
<div class="acts"><button type="button" class="btn go" data-act="go" data-to="plan">${S.src.kind !== 'sheet' || S.owner ? 'Make the day plan' : 'See the day plan'}</button></div>
<p class="note" style="margin:0">~ means an estimate, because that course isn’t selling your dates yet.</p>` : `<div class="empty"><h3>No picks yet</h3><p class="soft">Vote yes or maybe on a course and it lands here.</p><div class="acts"><button type="button" class="btn go" data-act="go" data-to="list">Show courses</button></div></div>`}</main>`;
  },
  today() {
    const days = tripDays().filter(d => d.on), now = tripNow(), live = days.find(d => d.on === now.on), ahead = days.filter(d => d.on > now.on && roundsOn(d).length), d = live || ahead[0], row = (t, x) => x ? `<div><dt>${t}</dt><dd>${x}</dd></div>` : '', maps = S.src.kind !== 'sample';
    const page = (t, sub, body) => `<main class="picks plan today"><div><h2 class="title">${t}</h2><p class="soft">${sub}</p></div>${body}${needsPanel()}<div class="acts"><button type="button" class="btn" data-act="go" data-to="calendar">See the whole trip</button></div></main>`;
    if (!d) return page('Today', !days.length ? 'Choose the first day of the trip on Location.' : S.plan.length && now.on > days.at(-1).on ? 'This trip is over.' : 'Nothing is planned yet. Rounds show up here once they’re on the day plan.', '');
    const all = roundsOn(d), step = r => live ? nextStep(r, now.min) : null, rank = r => (live && step(r)[2] ? 2 : 0) + (playing(r) ? 0 : 1), l = [...all].sort((a, b) => rank(a) - rank(b)), next = (live ? ahead : ahead.slice(1))[0], wait = until(d.on, now.on);
    return page(live ? 'Today' : wait === 1 ? 'Tomorrow' : 'Your next golf day', esc(dayName(d)) + (live || wait === 1 ? '' : `, in ${wait} days. On the day, this opens first.`), (l.map(r => {
      const c = courseOf(r), s = step(r), leave = leaveBy(r), [p, sure] = costOf(r);
      return `<section class="panel round tee now">${s ? `<p class="step ${s[1]}">${s[0]}</p>` : ''}<p class="when${r[1] ? '' : ' none'}">${r[1] ? clock(r[1]) : 'No tee time yet'}<span class="${r[4] ? 'sale' : 'later'}">${r[4] ? 'Booked' : 'Not booked'}</span></p>${c ? `<button type="button" class="name" data-act="see" data-c="${esc(c.name)}">${esc(c.name)}</button>` : `<b>${esc(r[2])}</b>`}${playing(r) ? '' : '<p class="later">You’re not playing in this round.</p>'}
<div class="acts">${c && maps ? `<a class="btn go" href="https://www.google.com/maps/dir/?api=1&amp;destination=${encodeURIComponent(placeOf(c))}" target="_blank" rel="noopener">Directions</a>` : ''}${c?.phone ? `<a class="btn" href="tel:${esc(c.phone.replace(/[^\d+]/g, ''))}">Call the course</a>` : ''}</div>
<dl>${row('Leave by', leave && clock(leave))}${row('Drive', c && esc(driveText(c)))}${row('Confirmation', r[7] && `<b class="code">${esc(r[7])}</b> <button type="button" class="link" data-act="copycode" data-c="${esc(r[7])}">Copy</button>`)}${row('Playing', S.golfers.length > 1 && (r[8] ? esc(r[8]) : `All ${S.golfers.length} golfers`))}${row('Weather', weather(r, d))}${row('Sunset', sunText(r, d))}${row('Cost', p == null ? '' : money(p, sure) + ' each')}</dl></section>`;
    }).join('') || '<section class="panel"><p>No golf planned today.</p></section>') + (next ? `<section class="panel"><h2>${esc(until(next.on, now.on) === 1 ? 'Tomorrow' : dayName(next))}</h2>${roundsOn(next).map(r => `<div class="then"><b>${r[1] ? clock(r[1]) : 'No tee time yet'}, ${esc(r[2])}</b>${leaveBy(r) ? `<div>Leave by ${clock(leaveBy(r))}</div>` : ''}<div>${weather(r, next)}</div></div>`).join('')}</section>` : '') + credit([...all, ...(next ? roundsOn(next) : [])]));
  },
  plan() {
    const days = tripDays(), can = S.src.kind !== 'sheet' || S.owner, picks = ranked(), rest = S.list.courses.filter(c => !picks.includes(c)).sort((a, b) => a.name.localeCompare(b.name)), opt = (c, on) => `<option value="${esc(c.name)}"${on === c.name ? ' selected' : ''}>${esc(c.name)}</option>`;
    const choose = on => `${picks.length ? `<optgroup label="Picks">${picks.map(c => opt(c, on)).join('')}</optgroup>` : ''}<optgroup label="${picks.length ? 'Other courses' : 'Courses'}">${rest.map(c => opt(c, on)).join('')}</optgroup>`;
    const tees = teeTimes(), cal = r => tees.includes(r) ? `<div class="acts"><button type="button" class="link" data-act="tee" data-i="${S.plan.indexOf(r)}">Calendar file</button><a class="link" href="${esc(googleEvent(teeEvent(r)))}" target="_blank" rel="noopener">Google Calendar</a></div>` : '';
    const split = S.src.kind === 'sheet' && newer() && S.golfers.length > 1, all = r => [...new Set([...S.golfers.map(g => g[0]), ...sharers(r)])];
    const payer = (r, i) => split ? `<label class="payer">Paid by<select data-plan="${i}" data-f="5"><option value="">Everyone pays their own</option>${[...new Set([...S.golfers.map(g => g[0]), r[5]].filter(Boolean))].map(n => `<option${n === r[5] ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>${r[5] ? `<fieldset class="split"><legend>Who it was for</legend>${all(r).map(n => `<label class="done"><input type="checkbox" data-plan="${i}" data-f="6" value="${esc(n)}"${sharers(r).includes(n) ? ' checked' : ''}>${esc(n)}</label>`).join('')}</fieldset>` : ''}` : '';
    const more = (r, i) => !details() ? '' : `<div class="bits"><label>Confirmation number<input type="text" data-plan="${i}" data-f="7" maxlength="40" autocomplete="off" autocapitalize="characters" spellcheck="false" value="${esc(r[7] || '')}"></label><label>Leave by<input type="time" data-plan="${i}" data-f="9" value="${esc(leaveBy(r))}"></label></div>${S.golfers.length > 1 ? `<fieldset class="split"><legend>Who’s playing</legend>${[...new Set([...S.golfers.map(g => g[0]), ...players(r)])].map(n => `<label class="done"><input type="checkbox" data-plan="${i}" data-f="8" value="${esc(n)}"${players(r).includes(n) ? ' checked' : ''}>${esc(n)}</label>`).join('')}</fieldset>` : ''}`;
    const show = !can || S.cal, mine = tees.filter(playing);
    return `<main class="picks plan"><div class="row"><div><h2 class="title">Day plan</h2><p class="soft">${can ? S.src.kind === 'sheet' ? 'Your golfers see this, and only you can change it.' : 'Put your courses on each day, with tee times.' : 'The trip owner sets the plan. Changes show up here.'}</p></div><div class="acts">${S.plan.length ? `<button type="button" class="btn" data-act="share">${phone.matches && navigator.share ? 'Share plan' : 'Copy plan'}</button>` : ''}${show ? '' : '<button type="button" class="btn go" data-act="fill">Fill in from votes</button>'}<button type="button" class="btn" data-act="print"${S.plan.length ? '' : ' disabled'}>Print</button></div></div>
${can ? `<div class="seg planseg" role="group" aria-label="Show the plan as"><button type="button" data-act="planview" data-to="" aria-pressed="${!show}">Edit the plan</button><button type="button" data-act="planview" data-to="1" aria-pressed="${show}">Calendar</button></div>` : ''}
${!show && !details() && S.plan.some(r => r[4]) ? '<p class="note" style="margin:0">Saving a confirmation number and who’s playing needs the newest script. <button type="button" class="link" data-act="go" data-to="update">Update the sheet’s script</button></p>' : ''}
<div class="days">${show ? days.map(dayCard).join('') : days.map(d => { const l = S.plan.map((r, i) => [r, i]).filter(x => x[0][0] === d.key).sort((a, b) => (a[0][1] || '99') < (b[0][1] || '99') ? -1 : 1); return `<section class="panel day"><h2>${esc(dayName(d))}</h2>${l.map(([r, i]) => {
      const c = S.list.courses.find(x => x.name === r[2]), b = c && booking(c), [p, sure] = costOf(r), note = c ? [driveText(c) && driveText(c) + ' from where you’re staying', r[4] ? '' : b.text].filter(Boolean).join('. ') : 'This course is no longer in the list.';
      return `<div class="round"><select data-plan="${i}" data-f="2" aria-label="Course">${c ? '' : `<option selected>${esc(r[2])}</option>`}${choose(r[2])}</select><div class="bits"><label>Tee time<input type="time" data-plan="${i}" data-f="1" value="${esc(r[1])}"></label><label>Cost each<input type="number" min="0" max="9999" step="any" inputmode="decimal" data-plan="${i}" data-f="3" value="${esc(r[3])}" placeholder="${p == null ? '' : money(p, sure)}"></label></div><div class="row"><label class="done"><input type="checkbox" data-plan="${i}" data-f="4" value="on"${r[4] ? ' checked' : ''}>Booked</label><button type="button" class="remove" data-act="unplan" data-i="${i}" aria-label="Remove ${esc(r[2])} from ${esc(dayName(d))}">Remove</button></div>${r[4] ? more(r, i) : ''}${payer(r, i)}<p class="soft">${esc(note)}</p>${cal(r)}</div>`; }).join('')}${between(l.map(x => x[0][2]))}<select data-add="${esc(d.key)}" aria-label="Add a course on ${esc(dayName(d))}"><option value="">${l.length ? 'Add another course' : 'Add a course'}</option>${choose('')}</select></section>`; }).join('')}</div>
${tees.length ? `<div class="acts">${mine.length > 1 ? `<button type="button" class="btn" data-act="tee" data-i="*">Add ${mine.length > 2 ? 'all ' + mine.length : 'both'} tee times to your calendar</button>` : ''}</div>` : S.plan.length ? `<p class="note" style="margin:0">${can ? 'Once a round has a tee time and is marked Booked, each golfer can add it to their calendar.' : 'Once a round is booked, you can add it to your calendar.'}</p>` : ''}
${show ? credit(S.plan) : ''}
${S.plan.length ? '<p class="note" style="margin:0">During the trip, the app opens to that day’s round. <button type="button" class="link" data-act="go" data-to="today">See the Today screen</button></p>' : ''}
<div class="two" id="plansum">${planSum()}</div></main>`;
  },
  group() {
    if (!S.owner) return '<main class="setup"><p>Only the trip owner can invite golfers.</p></main>';
    return `<main class="setup"><div><h2 class="title">Golfers</h2><p class="soft">Each golfer gets their own link, so nobody can vote under another name. Send each link only to that golfer.</p></div>
<section class="panel"><h2><label for="golfer">Add a golfer</label></h2><form class="link" id="golferform"><input type="text" id="golfer" data-keep="golfer" maxlength="30" required autocomplete="off" placeholder="Name"><button class="btn go">Add</button></form><p class="err" id="golfererr" role="alert"></p></section>
<section class="panel"><h2>${S.golfers.length} ${S.golfers.length === 1 ? 'golfer' : 'golfers'}</h2><ul class="people">${S.golfers.map(([n, o]) => `<li><div><b>${esc(n)}</b>${o ? ' <span class="soft">Trip owner. Use your link on your other devices.</span>' : ''}</div><div class="acts"><button type="button" class="btn" data-act="link" data-c="${esc(n)}">${phone.matches && navigator.share ? 'Send link' : 'Copy link'}</button><button type="button" class="btn" data-act="renew" data-c="${esc(n)}">New link</button>${o ? '' : `<button type="button" class="btn" data-act="drop" data-c="${esc(n)}">Remove</button>`}</div></li>`).join('')}</ul></section>
<p class="note" style="margin:0">If a link gets out, choose New link, and the old one stops working. The links are also in the sheet’s Golfers tab, so share the sheet itself only with people you trust.</p>
<section class="panel"><h2>A guide to send with the link</h2><p>One page on voting and following the plan. It has no names or links in it, so you can print it or attach it to an email.</p><div class="acts"><a class="btn" href="golfer-guide.pdf" target="_blank" rel="noopener">Open the guide (PDF)</a></div></section>
<div><button type="button" class="btn" data-act="go" data-to="picks">Back to picks</button></div></main>`;
  },
  update() {
    if (S.src.kind !== 'sheet' || !S.owner) return '<main class="setup"><p>Only the trip owner can update the script.</p></main>';
    if (current()) return '<main class="setup"><div><h2 class="title">Your sheet is up to date</h2><p class="soft">It has the newest script.</p></div><div class="acts"><button type="button" class="btn" data-act="go" data-to="start">Back</button></div></main>';
    return `<main class="setup"><div><h2 class="title">Update your sheet’s script</h2><p class="soft">${S.script >= 1.7 ? 'Saving filters and setting limits needs' : S.script >= 1.6 ? 'Saving filters, limits, confirmation numbers and who’s playing needs' : newer() ? 'Scorecards, saved filters, limits, confirmation numbers and who’s playing need' : 'Scorecards, saved filters, limits, confirmation numbers, adding courses, a vote-by date, price checks and who owes what need'} the newest script in your Google Sheet. It takes about two minutes, on a computer. Your golfers’ links, votes, notes and day plan stay as they are.</p></div>
<section class="panel"><ol><li>Copy the new script.<div class="acts" style="margin-top:8px"><button type="button" class="btn go" data-act="copyscript">Copy the script</button><a class="btn" href="sheet-script.js" target="_blank" rel="noopener">Read it first</a></div></li>
<li>${S.many ? 'Open <a href="https://script.google.com/home" target="_blank" rel="noopener">Apps Script</a>, and then the project you set up for your golf trips. Updating it once covers every trip it made.' : 'Open your sheet in Google Sheets. Choose <b>Extensions</b>, then <b>Apps Script</b>. Google’s script editor opens in a new tab. That’s where you paste it, not in this app.'}</li>
<li>In that tab, replace the old script. Click anywhere in the code, select it all with <b>⌘A</b>, press <b>Delete</b>, then paste with <b>⌘V</b>. On Windows, use Ctrl+A and Ctrl+V. Click the save icon.</li>
<li>Still in that tab, click <b>Deploy</b>, then <b>Manage deployments</b>. Don’t choose New deployment, because that makes a different link.</li>
<li>Click the pencil. Under <b>Version</b>, choose <b>New version</b>, then click <b>Deploy</b>.</li>
<li>Come back here and click <b>I’ve updated it</b>.</li></ol></section>
<div class="acts"><button type="button" class="btn go" data-act="updated">I’ve updated it</button><button type="button" class="btn" data-act="go" data-to="start">Back</button></div></main>`;
  },
  add() {
    if (S.src.kind !== 'sheet' || !S.owner) return `<main class="setup"><p>${S.src.kind === 'sheet' ? 'Only the trip owner can add a course.' : 'To add a course here, use a Google Sheet. <a href="how-to.html#add">Add one to an Excel file</a>'}</p></main>`;
    const back = '<button type="button" class="btn" data-act="go" data-to="start">Back</button>';
    if (!newer()) return views.update();
    const states = [...new Set(S.list.courses.map(c => c.state))], days = S.list.days.filter(d => d.label !== 'Price'), live = S.live && days.length;
    const box = (id, label, more = '', type = 'text') => `<label>${label}<input id="c-${id}" data-keep="add" type="${type}" autocomplete="off" ${type === 'number' ? 'min="0" step="any" inputmode="decimal"' : 'maxlength="200"'} ${more}></label>`;
    const prices = (id, name) => `<fieldset><legend>${name}</legend><div class="three">${TIMES.map((t, i) => box(`${id}-${i}`, t, 'max="9999" placeholder="$"', 'number')).join('')}</div></fieldset>`;
    return `<main class="setup"><div><h2 class="title">Add a course</h2><p class="soft">It goes at the bottom of each course tab in your Google Sheet. Only the name and city are required. Leave out anything you don’t know.</p></div>
<form id="courseform" class="addform"><section class="panel"><div class="pair">${box('course', 'Course name', 'required maxlength="80"')}${box('city', 'City', 'required maxlength="60" list="c-cities"')}<datalist id="c-cities">${[...new Set(S.list.courses.map(c => c.city))].sort().map(c => `<option value="${esc(c)}">`).join('')}</datalist>${states.length > 1 ? box('state', 'State', `maxlength="40" value="${esc(S.state)}"`) : ''}
<label>Course type<select id="c-access" data-keep="add">${['Public', 'Resort', 'Semi-private', 'Private'].map(t => `<option>${t}</option>`).join('')}</select></label>${box('phone', 'Phone', 'maxlength="30"', 'tel')}${box('out', 'Days ahead you can book', 'max="730" step="1" placeholder="14"', 'number')}</div></section>
<section class="panel"><h2>Price for each golfer</h2>${days.length ? `<label class="kind">These prices are<select id="c-live"><option value="">An estimate</option><option value="1"${live ? ' selected' : ''}>On sale now for our dates</option></select></label>` : ''}${live ? days.map((d, i) => prices('d' + i, esc(d.label))).join('') : prices('p', 'Any day')}</section>
<section class="panel"><h2>More details</h2><div class="pair">${box('address', 'Address', 'maxlength="150" placeholder="Street, city, state and ZIP"')}${box('website', 'Website', 'placeholder="example.com"')}${box('rating', 'Golfer rating, out of 5', 'max="5"', 'number')}${box('holes', 'Holes', 'max="99" step="1"', 'number')}${box('par', 'Par', 'max="200" step="1"', 'number')}${box('cancellation', 'Cancellation policy')}</div></section>
<p class="err" id="adderr" role="alert"></p><div class="acts"><button class="btn go">Add course</button>${back}</div></form></main>`;
  },
  trips() {
    const now = today(), k = S.src.kind, file = keep.get('file', null), l = myTrips().map(t => ({ ...t, on: k === 'sheet' && t.id === S.src.id })); if (file) l.push({ file: true, name: file.name.replace(/\.xlsx$/i, ''), ...(({ first, last, courses }) => ({ first, last, courses }))(listOf(file.list, '')), on: k === 'file' });
    const past = t => !!t.last && t.last < now, by = d => (a, b) => (a.first || '9999').localeCompare(b.first || '9999') * d, dates = t => { if (!t.first) return 'Dates not set'; const a = day(t.first), b = day(t.last || t.first), y = ', ' + b.getFullYear(); return +a === +b ? nice(a) + y : a.getMonth() === b.getMonth() ? `${nice(a)}–${b.getDate()}${y}` : `${nice(a)} – ${nice(b)}${y}`; };
    const card = t => `<li class="panel trip${t.on ? ' on' : ''}"><button type="button" class="open" data-act="trip" data-id="${esc(t.id || '')}" data-to="${past(t) ? 'plan' : 'start'}"><b>${esc(t.name || 'Golf trip')}</b>${t.on ? '<span class="tag">Open now</span>' : ''}<span class="soft">${t.name ? `${dates(t)} · ${t.courses} ${t.courses === 1 ? 'course' : 'courses'}` : 'Open it to see the details'}</span>${t.gone ? '<span class="later">Your link stopped working. Ask the trip owner for a new one.</span>' : t.file ? '<span class="soft">Excel file, only on this device</span>' : !t.me ? '' : past(t) ? `<span class="soft">${t.played.length ? 'On the plan: ' + esc(t.played.join(', ')) : 'Nothing on the day plan'}</span>` : `<span>${t.owner ? 'You’re the trip owner. ' : ''}<span class="${t.voted && !t.left ? 'sale' : 'later'}">${!t.voted ? 'You haven’t voted yet' : t.left ? `${t.left} ${t.left === 1 ? 'pick' : 'picks'} left to vote on` : 'You’ve voted on every pick'}</span></span>`}</button>${t.file ? '' : `<button type="button" class="link" data-act="droptrip" data-id="${esc(t.id)}" aria-label="Take ${esc(t.name || 'this trip')} off this list">Take off this list</button>`}</li>`;
    const next = l.filter(t => !past(t)).sort(by(1)), old = l.filter(past).sort(by(-1));
    return `<main class="setup trips"><div class="row"><h2 class="title">My trips</h2><button type="button" class="btn go" data-act="go" data-to="newtrip">Start a new trip</button></div>
${next.length ? `<section><h3>Coming up</h3><ul>${next.map(card).join('')}</ul></section>` : ''}${old.length ? `<section><h3>Past trips</h3><ul>${old.map(card).join('')}</ul></section>` : ''}${l.length ? '' : '<p class="empty">No trips yet. Start one, or paste the link a trip owner sent you.</p>'}
<section class="panel"><h2><label for="triplink">Have a link to another trip?</label></h2><form class="link" id="tripform"><input type="text" id="triplink" data-keep="trip" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste your own link"><button class="btn">Open</button></form><p class="err" id="triperr" role="alert"></p></section>
<p class="note" style="margin:0">This list is only on this device. Open each trip’s link once on your other devices to see it there too. <button type="button" class="link" data-act="sample">See the sample courses</button></p></main>`;
  },
  newtrip() {
    return `<main class="setup"><div><h2 class="title">Start a new trip</h2><p class="soft">Your other trips stay in My trips. Each trip has its own courses, golfers and votes.</p></div>
<section class="panel"><h2>1. Have Claude find the courses</h2><p>Answer a few questions, and the app writes the request for you to paste into Claude.</p><div class="acts"><button type="button" class="btn go" data-act="go" data-to="request">Answer the questions</button></div>
<p style="margin-top:18px"><b>Or use the starter file.</b> Fill in its first tab. At <a href="https://claude.ai" target="_blank" rel="noopener">claude.ai</a>, attach it to a chat and send: <b>Build the golf trip workbook from this file.</b></p><div class="acts"><a class="btn" href="golf-trip-starter.xlsx" download="Golf Trip Starter.xlsx">Get the starter file</a></div></section>
${keep.get('planner', null) ? makePanel() : `<section class="panel"><h2>2. Going with a group?</h2><p>Set up Google once, and the app makes the Google Sheet for every new trip. Everyone then votes from their own link. It takes about ten minutes, on a computer.</p><div class="acts"><button type="button" class="btn go" data-act="go" data-to="once">Set up Google once</button></div><p class="note">Have a sheet of your own already? <button type="button" class="link" data-act="go" data-to="setup">Connect one sheet by hand</button></p></section>`}
<section class="panel"><h2>On your own? Open the Excel file instead</h2><p>Votes stay on this device. The app keeps one Excel file at a time, so a new one takes the place of the last.</p><div class="acts"><label class="btn" tabindex="0" id="pick">Choose an Excel file<input type="file" id="file" accept=".xlsx" hidden></label></div></section>
<div class="acts"><button type="button" class="btn" data-act="go" data-to="trips">Back to My trips</button><a class="btn" href="how-to.html#list">Read the directions</a></div></main>`;
  },
  request() {
    if (!questions) load().then(t => questions = t).catch(() => {});
    const a = keep.get('request', {}), box = ([id, q, usual, hint, kind]) => `<label>${q}${Array.isArray(kind) ? `<select id="r-${id}" data-ask="${id}">${kind.map(o => `<option${(a[id] ?? usual) === o ? ' selected' : ''}>${o}</option>`).join('')}</select>` : `<input id="r-${id}" data-ask="${id}" type="${kind || 'text'}" ${kind === 'number' ? 'min="1" max="99" step="1" inputmode="numeric"' : kind === 'date' ? '' : 'maxlength="300"'} autocomplete="off" placeholder="${hint}" value="${esc(a[id] ?? usual)}"${['city', 'state', 'first', 'last'].includes(id) ? ' required' : ''}>`}</label>`;
    return `<main class="setup"><div><h2 class="title">Ask Claude to find the courses</h2><p class="soft">Answer these, and the app writes the whole request. You paste it into Claude, and get back an Excel file with the courses and prices.</p></div>
<form id="askform" class="addform"><section class="panel"><div class="pair">${MAIN.map(box).join('')}</div></section>
<details class="panel topic" id="askmore"${S.askmore ? ' open' : ''}><summary><h3>More choices</h3></summary><div class="pair">${EXTRA.map(box).join('')}</div></details>
<p class="err" id="askerr" role="alert"></p><div class="acts"><button class="btn go">Copy the request</button><button type="button" class="btn" data-act="clearask">Clear the form</button><button type="button" class="btn" data-act="go" data-to="newtrip">Back</button></div></form>
${S.asked ? `<section class="panel" id="asked"><h2>It’s copied. Now give it to Claude</h2><ol><li>Open Claude and start a new chat.<div class="acts" style="margin-top:8px"><a class="btn go" href="https://claude.ai/new" target="_blank" rel="noopener">Open Claude</a></div></li><li>Paste the request and send it. Because it’s long, it may show up as an attachment. That’s fine.</li><li>Claude looks up every course, so give it time. When it’s done, download the Excel file it made.</li><li>Come back here to <button type="button" class="link" data-act="go" data-to="newtrip">Start a new trip</button> and open that file, or put it in a Google Sheet for your group.</li></ol><p class="note">If Claude says it can’t make files or search the web, turn those on in Claude’s settings. If you change an answer above, copy the request again.</p><details><summary>Read the request</summary><pre>${esc(S.asked)}</pre></details></section>` : ''}
<p class="note" style="margin:0">Your answers are saved only on this device. Claude gets them when you paste the request. You can also use <a href="golf-trip-starter.xlsx" download="Golf Trip Starter.xlsx">the starter file</a>, which asks the same questions.</p></main>`;
  },
  once() {
    const have = keep.get('planner', null);
    const button = x => x.button === 'open' ? '<div class="acts"><a class="btn go" href="https://script.google.com/home" target="_blank" rel="noopener">Open Google’s script page</a></div>' : x.button === 'copy' ? '<div class="acts"><button type="button" class="btn go" data-act="copyscript">Copy the script</button><a class="btn" href="trips-script.js" target="_blank" rel="noopener">Read the part that makes trips</a></div>' : '';
    return `<main class="setup wide"><div><h2 class="title">Set up Google once</h2><p class="soft">Do this one time, in about ten minutes, on a computer. After that, the app makes a Google Sheet for each new trip. Trips you already have stay as they are.</p></div>
${have ? '<section class="panel"><p><b>It’s set up on this device.</b> You can start a trip now.</p><div class="acts"><button type="button" class="btn go" data-act="go" data-to="newtrip">Start a new trip</button></div></section>' : ''}
<section class="panel"><h2>Before you start</h2><p>There are ${COUNT + 1} small steps, and you go back and forth between two tabs. <span class="tab app">Golf tab</span> is this page. <span class="tab google">Google tab</span> is the one you open in step 1. In each picture, the ring shows what to click. Google’s screens are drawings, so yours may look a little different.</p><p class="note">Set it up before, maybe on another device? Don’t do it again. In Google Drive, open the sheet named <b>My golf trips list</b> (or <b>Golf trips</b>), and open the planner link in it here.</p></section>
${steps(button)}
<section class="panel"><h2>Part 5. ${LAST}</h2><p class="where2"><span class="n">${COUNT + 1}</span><span class="tab app">Golf tab</span></p><h3><label for="hub">Paste the Web app link here</label></h3><form class="link" id="hubform"><input type="url" id="hub" required autocomplete="off" data-keep="hub" placeholder="https://script.google.com/macros/s/…/exec"><button class="btn go">Connect</button></form><p class="note">The app also makes a sheet named <b>My golf trips list</b> in your Google Drive. It lists your trips, and has a private planner link for starting trips from another device.</p><p class="err" id="huberr" role="alert"></p></section>
<div><button type="button" class="btn" data-act="go" data-to="newtrip">Back</button></div></main>`;
  },
  setup() {
    return `<main class="setup"><div><h2 class="title">Connect one sheet by hand</h2><p class="soft">This is for a Google Sheet you already have. For a new trip, it’s easier to <button type="button" class="link" data-act="go" data-to="newtrip">let the app make the sheet</button>. It takes about five minutes. Your golfers only open a link. Connected it already? Open your own link instead: it’s in the sheet’s Golfers tab.</p></div>
<section class="panel"><h2>1. Add the script to your sheet</h2><ol>
<li>On a computer, open your sheet in Google Sheets. It needs a tab named <b>Courses</b>. If you have an Excel file, upload it to Google Drive, open it with Google Sheets, and choose <b>File</b>, then <b>Save as Google Sheets</b>.</li>
<li>Copy the script.<div class="acts" style="margin-top:8px"><button type="button" class="btn" data-act="copyscript">Copy the script</button><a class="btn" href="sheet-script.js" target="_blank" rel="noopener">Read it first</a></div></li>
<li>In your sheet, choose <b>Extensions</b>, then <b>Apps Script</b>. Google’s script editor opens in a new tab. That’s where you paste it, not in this app.</li>
<li>In that tab, replace what’s there. Click anywhere in the code, select it all with <b>⌘A</b>, press <b>Delete</b>, then paste with <b>⌘V</b>. On Windows, use Ctrl+A and Ctrl+V. Click the save icon.</li></ol></section>
<section class="panel"><h2>2. Turn it on, in the same tab</h2><ol>
<li>Click <b>Deploy</b>, then <b>New deployment</b>. Click the gear and choose <b>Web app</b>.</li>
<li>Set <b>Execute as</b> to <b>Me</b>, and <b>Who has access</b> to <b>Anyone</b>.</li>
<li>Click <b>Deploy</b> and allow access. Google warns that it hasn’t checked the app, because the script is your own copy. Choose <b>Advanced</b>, then continue.</li>
<li>Copy the <b>Web app</b> link.</li></ol></section>
<section class="panel"><h2><label for="sheet">3. Paste the link here</label></h2><form class="link" id="sheetform"><input type="url" id="sheet" required autocomplete="off" data-keep="sheet" placeholder="https://script.google.com/macros/s/…/exec"><label>Your name<input type="text" id="owner" data-keep="owner" required maxlength="30" autocomplete="given-name" value="${esc(S.src.kind === 'sheet' ? '' : S.me)}"></label><button class="btn go">Connect</button></form><p class="note">You become the trip owner. After this, you add your golfers and send each one a link.</p><p class="err" id="sheeterr" role="alert"></p></section>
<p class="note" style="margin:0">Golfers with a link can see the course tabs, votes, notes, day plan and where you’re staying. Your other tabs stay private. The script writes to its own tabs, named Golfers, Votes, Day plan and Drive times. It adds a few more, such as Paid back and Price checks, when you use those features. When you add a course in the app, it also adds a row at the bottom of each course tab. Courses already in the sheet aren’t changed.</p>
<div><button type="button" class="btn" data-act="go" data-to="start">Back</button></div></main>`;
  }
};
const cap = () => S.f.max >= TOP ? 'Any price' : `Price under $${S.f.max}`;
// ---- Finding a course by its name or city ---- Every word has to be there, in any order; accents, dashes and capitals don't matter
const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f’']/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const findIn = (l, q) => { const w = plain(q).split(' ').filter(Boolean); return !w.length ? l : l.filter(c => { const t = plain(`${c.name} ${c.city}`); return w.every(x => t.includes(x)); }); };
const searchBox = (id, label, value = '') => `<div class="search" role="search"><input type="search" id="${id}" aria-label="${label}" placeholder="${label}" value="${esc(value)}" maxlength="60" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search">${id === 'jump' ? '<div id="jumps"></div>' : ''}</div>`;
// On Go through, the courses found are listed under the box, and choosing one goes to it
function jumps(q) {
  if (!plain(q)) return ''; const all = order(findIn(S.list.courses, q), S.f.sort), l = all.slice(0, 8);
  return `<p class="soft" role="status">${all.length ? `${all.length} ${all.length === 1 ? 'course' : 'courses'} found${all.length > 8 ? '. Keep typing to see fewer.' : ''}` : 'No course has that name or city.'}</p>${l.length ? `<ul>${l.map(c => `<li><button type="button" data-act="see" data-c="${esc(c.name)}"><b>${esc(c.name)}</b><span class="soft">${esc(c.city)}</span></button></li>`).join('')}</ul>` : ''}`;
}
const nothing = () => '<div class="empty"><h3>No courses match</h3><p class="soft">Try a higher price, another day, or more cities.</p><div class="acts"><button type="button" class="btn" data-act="reset">Clear filters</button></div></div>';
// The course page's prices for a longer trip: a row for each day, or one row when they're all the same
function sideways(c, days) {
  const same = c.prices.every(p => p.every((x, k) => x === c.prices[0][k])), rows = same ? [['Every day', c.prices[0]]] : days.map((d, i) => [d.label, c.prices[i]]), best = TIMES.map((_, k) => low(c.prices.map(p => p[k])));
  return `<table class="tall"><thead><tr><th scope="col">${c.live ? 'Price' : 'Estimate'}</th>${TIMES.map(t => `<th scope="col">${t}</th>`).join('')}</tr></thead><tbody>${rows.map(([n, p]) => `<tr><th scope="row">${esc(n)}</th>${p.map((x, k) => `<td class="${fits(x) ? '' : 'over'}"><span class="${!same && x != null && x === best[k] ? 'best' : ''}">${money(x, c.live)}</span></td>`).join('')}</tr>`).join('')}</tbody></table>`;
}
const long = days => days.length > 1;
// Each golfer's own choice, kept on this device: a box for every day on every course, or one price when they're all the same
const boxes = () => keep.get('boxes', 0) === 1;
// The one price heading also shows, and turns around, a sort by a single day from the Sort by menu
const daySort = (now = S.f.sort) => { const m = now.match(/^day(\d+):/); return m && (!S.f.day || S.f.day === +m[1] + 1) ? +m[1] : -1; };
const priceHead = days => { const i = daySort(), one = S.f.day && days[S.f.day - 1].label; return sortHead('price', esc(one || (i < 0 ? 'Price' : `Price, by ${days[i].label}`)), i < 0 ? S.f.sort : 'price:' + S.f.sort.split(':')[1]); };
const priceSwitch = () => `<div class="pswitch"><span id="psw">Prices</span><div class="seg" role="group" aria-labelledby="psw">${['Short', 'Every day'].map((t, i) => `<button type="button" data-act="boxes" data-to="${i}" aria-pressed="${boxes() === !!i}">${t}</button>`).join('')}</div></div>`;
// One price when every day costs the same, or a small box for each day, with the lowest in green
function week(c, days, t) {
  const l = c.prices.map(p => p[t]), lowest = low(l), day = S.f.day;
  const flat = l.every(p => p === l[0]); if (day || lowest == null || flat && !boxes()) { const p = day ? l[day - 1] : l[0]; return `<div class="each"><b class="${fits(p) ? '' : 'over'}">${money(p, c.live)}</b>${p == null ? '' : `<span class="soft">${day ? esc(days[day - 1].label) : 'every day'}</span>`}</div>`; }
  return `<ul class="week${l.length < 5 ? ' few' : ''}" style="--d:${Math.min(7, l.length)}">${l.map((p, i) => `<li class="${p == null ? 'none' : p === lowest && !flat ? 'best' : fits(p) ? '' : 'over'}"><span>${l.length > 7 ? esc(days[i].label).replace(' ', '<br>') : esc(days[i].short)}</span><b>${money(p, c.live)}</b></li>`).join('')}</ul>`;
}
function found() {
  const some = matches(), l = findIn(some, S.q), q = !!plain(S.q), hid = q ? findIn(S.list.courses, S.q).length - l.length : 0, days = S.list.days, t = S.f.time, est = l.some(c => !c.live);
  return `<div class="row"><h2 class="title" aria-live="polite">${q ? `${l.length} ${l.length === 1 ? 'course' : 'courses'} found` : `${l.length} of ${inState().length} courses match`}</h2>${l.length ? `<div class="acts">${long(days) && !S.map && !S.f.day ? priceSwitch() : ''}${sortPick(S.f.sort, sorts())}<button type="button" class="btn" data-act="map" aria-pressed="${S.map}">${S.map ? 'Show list' : 'Show map'}</button>${q ? '' : '<button type="button" class="btn go bigonly" data-act="go" data-to="review">Go through them</button>'}</div>` : ''}</div>${hid ? `<p class="hid">${hid} ${l.length ? 'more ' : ''}${hid === 1 ? 'course matches, but it’s' : 'courses match, but they’re'} hidden by your filters. <button type="button" class="link" data-act="unhide">Show ${hid === 1 ? 'it' : 'them'}</button></p>` : ''}${l.length && S.map ? mapOf(l) : l.length ? `<table class="cards"><thead><tr>${sortHead('name', 'Course', S.f.sort)}${sortHead('city', 'City', S.f.sort)}${sortHead('rating', 'Rating', S.f.sort, 'n')}${long(days) ? priceHead(days) : days.map((d, i) => sortHead('day' + i, esc(d.label), S.f.sort, 'n')).join('')}${sortHead('book', 'Booking', S.f.sort)}${sortHead('vote', 'Want to play', S.f.sort)}</tr></thead><tbody>${l.map(c => { const b = booking(c); return `<tr class="${voteOf(c.name)}" style="--n:${days.length > 4 ? 3 : days.length || 1}"><th scope="row" class="wide"><button type="button" class="name" data-act="see" data-c="${esc(c.name)}">${esc(c.name)}</button><div class="meta">${[esc(c.city), drive(c)[0] != null && drive(c)[0] + ' min drive', c.rating && `Rated ${c.rating.toFixed(1)}`].filter(Boolean).join('<i>·</i>')}</div></th><td class="desk">${esc(c.city)}${drive(c)[0] != null ? `<div class="soft drv">${drive(c)[0]} min drive</div>` : ''}</td><td class="n desk">${c.rating ? c.rating.toFixed(1) : '–'}</td>${long(days) ? `<td class="wide">${week(c, days, t)}</td>` : c.prices.map((p, i) => `<td class="n ${fits(p[t]) ? 'fits' : 'over'}"><span class="lab2">${esc(days[i].label)}</span>${money(p[t], c.live)}</td>`).join('')}<td class="wide opens"><span class="${b.cls}">${b.text}</span>${daysOut(c)}</td><td class="wide">${buttons(c)}${whoVoted(c) ? `<div class="voted">${whoVoted(c)}</div>` : ''}${whoFits(c) ? `<div class="voted fitline">${whoFits(c)}</div>` : ''}</td></tr>`; }).join('')}</tbody></table>
<p class="note">${est ? '~ means an estimate, because that course isn’t selling your dates yet. ' : ''}${long(days) && !S.f.day ? 'A green box is the lowest day. ' : ''}Gray prices are over your limit. A dash means no price was listed.${oldNote(l)}</p>` : hid ? '' : q ? '<div class="empty"><h3>No course has that name or city</h3><p class="soft">Check the spelling, or try part of the name.</p></div>' : nothing()}${S.owner ? '<p class="note">Don’t see a course? <button type="button" class="link" data-act="go" data-to="add">Add a course</button></p>' : ''}`;
}
const oldNote = l => { const n = l.filter(isOld).length; return n ? ` <span class="later age">${n === l.length ? 'These prices were' : n === 1 ? '1 price was' : `${n} prices were`} checked over 3 weeks ago, so check again before you book.</span>` : S.list.checked ? ` Prices were checked ${nice(day(S.list.checked))}${l.some(c => checkedOn(c) > S.list.checked) ? ' or later' : ''}.` : ''; };
const ranked = () => S.list.courses.map(c => [c, names(c.name, 'Yes').length, names(c.name, 'Maybe').length, names(c.name, 'No').length]).filter(x => x[1] + x[2]).sort((a, b) => b[1] - a[1] || meanPlace(a[0].name) - meanPlace(b[0].name) || b[2] - a[2] || a[3] - b[3] || a[0].rank - b[0].rank).map(x => x[0]);

// Two courses on one day: how far apart they are
const between = l => { const p = [...new Set(l)].map(n => S.list.courses.find(c => c.name === n)).filter(c => c && at(c)); return p.length === 2 ? `<p class="note" style="margin:0 0 12px">These two are ${far(apart(at(p[0]), at(p[1])))}${apart(at(p[0]), at(p[1])) < .2 ? '' : ' apart, in a straight line'}.</p>` : ''; };
function planSum() {
  const all = S.plan.filter(r => tripDays().some(d => d.key === r[0])), some = all.some(r => r[8]), l = all.filter(playing), c = l.map(costOf), sum = c.reduce((t, x) => t + (x[0] || 0), 0), n = S.golfers.length, group = all.reduce((t, r) => t + (costOf(r)[0] || 0) * players(r).length, 0), gaps = c.filter(x => x[0] == null).length, about = c.every(x => x[1]) ? '' : '~';
  return `<section class="panel"><h2>${some ? 'Your cost' : 'Cost per golfer'}</h2>${l.length ? `<p><span class="big">${about}$${Math.round(sum)}</span> for ${l.length} ${l.length === 1 ? 'round' : 'rounds'}${n > 1 ? `, or ${about}$${Math.round(group).toLocaleString('en-US')} for ${some ? 'the whole group' : `all ${n} golfers`}` : ''}</p>${gaps ? `<p class="note">${gaps} ${gaps === 1 ? 'round has' : 'rounds have'} no price yet.</p>` : ''}<p class="note">${about ? '~ means an estimate. ' : ''}Type in the real cost once you book.</p>` : `<p>${all.length ? 'You aren’t playing any of these rounds.' : 'Add a course to see the cost.'}</p>`}</section>${nextPanel(toBook(planned()), S.plan.length ? 'Everything in the plan is booked.' : 'Courses in the plan show up here.')}${owesPanel()}`;
}
function waitingFor(l) {
  const left = n => l.filter(c => !voteOf(c.name, n)).length, has = n => S.votes.some(v => v[0] === n && v[2]);
  return `<section class="panel"><h2>Who still has to vote</h2><ul class="people">${S.golfers.map(([n]) => { const x = left(n); return `<li><div><b>${esc(n)}</b>${same(n, S.me) ? ' (you)' : ''}</div><div class="acts"><span class="${x || !has(n) ? 'later' : 'sale'}">${!has(n) ? 'Hasn’t voted yet' : x ? `${x} of ${l.length} picks left` : l.length ? `Voted on all ${l.length} picks` : 'Has voted'}</span>${same(n, S.me) && x ? '<button type="button" class="link" data-act="todo">Vote on them</button>' : ''}</div></li>`; }).join('')}</ul><p class="note">Picks are the courses with a yes or maybe from anyone.</p>${S.owner && newer() ? `<label class="due">Vote by <input type="date" id="voteby" value="${esc(S.voteBy)}"></label><p class="note" style="margin-top:6px">Your golfers see this date in the app. Clear it to take it away.</p>` : ''}${S.owner && !newer() ? '<p class="note">A vote-by date, who owes what and adding courses need the newest script. <button type="button" class="link" data-act="go" data-to="add">Update your sheet’s script</button></p>' : ''}</section>`;
}
function stayBox() {
  const s = stay(), group = S.src.kind === 'sheet', see = s?.address ? `<p><a class="link" href="${esc(mapLink(s.address))}" target="_blank" rel="noopener">See it in Google Maps</a></p>` : '', got = S.list.courses.filter(c => drive(c)[0] != null).length;
  if (group && S.owner) return `<section><h2><label for="stay">Where you’re staying</label></h2><form class="link" id="stayform"><input type="text" id="stay" data-keep="stay" maxlength="150" autocomplete="off" placeholder="Address, or hotel and city" value="${esc(s?.address || '')}"><button class="btn"${S.driving ? ' disabled' : ''}>${S.driving || 'Get drive times'}</button></form>${see}<p class="note">${S.drives ? `${got} of ${S.list.courses.length} courses have a drive time. ` : ''}Google Maps works out the drive to each course. Your golfers can see this address.</p></section>`;
  return s || group ? `<section><h2>Where you’re staying</h2><p>${s ? esc(s.address) : 'The trip owner hasn’t added it yet.'}</p>${S.src.kind === 'sample' ? '' : see}</section>` : '';
}

const wide = matchMedia('(min-width: 1121px)'), small = matchMedia('(max-width: 619px)'), phone = matchMedia('(pointer: coarse)');
function draw() {
  const a = document.activeElement, key = a && a !== document.body ? (a.id ? '#' + CSS.escape(a.id) : a.dataset?.act ? '[data-act="' + a.dataset.act + '"]' + ['c', 'v', 'to', 'k', 'i', 'n'].filter(k => a.dataset[k] !== undefined).map(k => `[data-${k}="${CSS.escape(a.dataset[k])}"]`).join('') : a.dataset?.plan ? `[data-plan="${a.dataset.plan}"][data-f="${a.dataset.f}"]${a.type === 'checkbox' ? `[value="${CSS.escape(a.value)}"]` : ''}` : a.dataset?.add ? `[data-add="${CSS.escape(a.dataset.add)}"]` : a.dataset?.tick ? `[data-tick="${a.dataset.tick}"][value="${CSS.escape(a.value)}"]` : '') : '';
  const stack = $('.stack')?.scrollTop, typed = [...document.querySelectorAll('[data-keep]')].filter(x => x.value !== x.defaultValue).map(x => [x.id, x.dataset.keep, x.value]); S.stale = false;
  if (S.src.kind === 'sheet' && S.list) noteTrip(S.src.id, { ...listOf(S.list, S.src.name), ...cardOf({ me: { name: S.me, owner: S.owner }, votes: S.votes, plan: S.plan }) });
  $('#help').href = 'how-to.html#' + helpFor();
  $('#view').innerHTML = views[S.view]() + `<p class="version">Golf Trip Planner, version ${VERSION}</p><p class="legal">© 2026 Apex Foundry Works. All rights reserved. · <a href="/terms/" target="_blank" rel="noopener">Terms</a> · <a href="how-to.html#privacy">Privacy</a></p>`; showDue(); showHome(); showNeeds(); showAway(); showNews();
  const trip = onTrip() || S.view === 'today'; $('#steps').classList.toggle('six', trip); // on a phone Today takes Location's place, which is still in Features
  $('#steps').innerHTML = [...(trip ? [['today', 'Today']] : []), ['start', 'Location'], ['list', 'Narrow down'], ['review', 'Go through'], ['picks', 'Picks'], ['plan', 'Day plan']].map(([k, t]) => `<button type="button" data-act="go" data-to="${k}"${k === S.view ? ' aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${TABS[k]}"/></svg>${t}</button>`).join('');
  $('#who').innerHTML = S.me ? `<span class="as">Voting as </span><strong>${esc(S.me)}</strong>` : 'Add your name';
  $('#morename').textContent = S.me || 'Menu'; $('#more').setAttribute('aria-label', S.me ? `Menu, voting as ${S.me}` : 'Menu');
  if (stack) $('.stack') && ($('.stack').scrollTop = stack);
  for (const [id, k, v] of typed) { const x = document.getElementById(id); if (x?.dataset.keep === k) x.value = v; }
  if (key) $(key)?.focus({ preventScroll: true });
  forecast(); if (S.view === 'list' && S.map) showMap();
}
// On a phone the five screens are a row of icons along the bottom, and Features, Help and the name are behind one button
const TABS = { today: 'M7 21V3l11 4.500L7 12M4 21h9', start: 'M12 21s7-6.2 7-11.5a7 7 0 0 0-14 0C5 14.800 12 21 12 21zM12 12a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z', list: 'M4 6h16M7 12h10M10 18h4', review: 'M5 4h14v16H5zM9 12.500l2.200 2.200L15.500 10', picks: 'M12 4l2.400 5 5.600.700-4.100 3.800 1.100 5.500-5-2.700L7 19l1.100-5.500L4 9.700 9.600 9z', plan: 'M4 6h16v14H4zM4 10.500h16M8.500 3.500v4M15.500 3.500v4' };
function more(on) { $('#tools').classList.toggle('open', on); $('#more').setAttribute('aria-expanded', on); }
document.addEventListener('click', e => e.target.closest('#more') || more(false));
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#tools.open')) { more(false); $('#more').focus(); } });
// The Help topic that fits this screen
const helpFor = () => { const g = S.src.kind === 'sheet', golfer = g && !S.owner; return { start: golfer ? 'link' : g ? 'group' : 'list', list: 'narrow', review: golfer ? 'link' : 'narrow', picks: golfer ? 'link' : g ? 'after' : 'narrow', plan: golfer ? 'plan' : 'days', today: 'today', add: newer() ? 'add' : 'update', update: 'update', trips: 'trips', newtrip: 'list', request: 'list', once: 'once' }[S.view] || 'group'; };
const showDue = () => { const x = $('#due'); if (x) x.innerHTML = S.src?.kind === 'sample' ? `<p><b>These are sample courses${S.missed ? ', not your trip' : ''}.</b> ${S.missed ? `${esc(S.missed)}${S.retry ? ' <button type="button" class="link" data-act="reload">Try again</button>' : ''}` : ICON ? 'Looking for your trip? Paste your own link into the box on Location.' : 'Looking for your trip? Open your own link, from the message it came in.'}</p>` : voteLine(); };
let questions = null; // the starter file, for the same reason as the script
let script = '', trips = ''; // fetched ahead, because Safari only lets a click copy what is already here
function go(v, push = true) {
  if (['setup', 'add', 'update', 'once'].includes(v)) loadScripts(v === 'once');
  if (v === 'trips') checkTrips();
  if (v === 'calendar' || v === 'edit') { S.cal = v === 'calendar'; keep.set('cal', S.cal); v = 'plan'; }
  S.view = views[v] ? v : 'start'; if (v !== 'setup') S.err = ''; draw(); scrollTo(0, 0);
  if (push) endAdding(), history.pushState({ v: S.view }, '', address());
}
// A link that couldn't be opened stays in the address, so Try again and a reload still have it
const address = () => S.missed && S.src?.kind === 'sample' ? location.pathname + location.hash : location.pathname + (S.src?.kind === 'sheet' ? '#sheet=' + S.src.id + (!adding && keep.get('key:' + S.src.id, '') ? '' : '&key=' + S.src.pass) : '');
let timer; function toast(t, ms = 3500) { clearTimeout(timer); $('#toast').textContent = t; timer = setTimeout(() => $('#toast').textContent = '', ms); }

// ---- Your name ----
const GOOD = /^\p{L}[\p{L}\p{M}\p{N} .'’-]{0,29}$/u;
function askName() {
  const d = $('#ask'), g = golfers().filter(x => !same(x, S.me));
  d.innerHTML = `<h2 id="ask-title">Who’s voting?</h2><p class="soft">${S.src.kind === 'sheet' ? 'Your group sees this name next to your votes.' : 'Your votes go under this name.'}</p>${g.length ? `<div class="acts" style="margin-top:14px">${g.map(x => `<button type="button" class="btn" data-name="${esc(x)}">${esc(x)}</button>`).join('')}</div>` : ''}<form><label><b>${g.length ? 'Or add your name' : 'Your name'}</b><input type="text" maxlength="30" autocomplete="given-name" value="${esc(S.me)}" style="margin-top:6px"></label><p class="err" role="alert"></p><div class="acts"><button class="btn go">Save name</button><button type="button" class="btn" data-close>Cancel</button></div></form>`;
  return new Promise(done => {
    const end = n => { d.onclick = d.onsubmit = d.onclose = null; if (d.open) d.close(); if (n) { S.me = n; keep.set('me', n); draw(); } done(!!n); };
    d.onclick = e => { const b = e.target.closest('button'); if (b?.dataset.name) end(b.dataset.name); else if (b && 'close' in b.dataset) end(''); };
    d.onsubmit = e => { e.preventDefault(); const n = d.querySelector('input').value.replace(/\s+/g, ' ').trim(); if (GOOD.test(n)) end(n); else d.querySelector('.err').textContent = 'Start with a letter, and use only letters, numbers and spaces.'; };
    d.onclose = () => end(''); d.showModal(); d.querySelector('input').focus();
  });
}
async function copy(t, done) { try { await navigator.clipboard.writeText(t); toast(done); } catch { prompt('Copy this:', t); } }

function setSort(v) { if (S.view === 'picks') S.picksort = v; else { S.f.sort = v; save(); } draw(); }

// ---- Features ---- a list of everything the app does, and a card with a picture for each. What's in it is in features.js
const canUse = f => S.src.kind !== 'sheet' ? !f.sheet : S.owner || !f.owner, screenOf = (v, f) => f.to && (!f.owner || canUse(f) || f.to === 'setup' && S.src.kind !== 'sheet') && !(f.to === 'edit' && !canUse(f)) ? f.to : v;
const ALL = FEATURES.flatMap(([v, t, l]) => l.map(f => ({ ...f, view: v, part: t }))), opened = () => keep.get('seen', []), isNew = f => !!f.since && !opened().includes(f.id);
const tags = f => `${isNew(f) ? '<span class="tag new">New</span>' : ''}${f.owner ? '<span class="tag">Trip owner</span>' : ''}${f.sheet && S.src.kind !== 'sheet' ? '<span class="tag">Google Sheet</span>' : ''}`;
let newOnly = false;
function features(back) {
  const d = $('#menu'), item = f => `<button type="button" data-act="feature" data-c="${f.id}"><b>${f.name}</b>${tags(f)}<span class="soft">${f.what}</span></button>`, since = [...new Set(ALL.map(f => f.since).filter(Boolean))].sort((a, b) => b - a);
  d.innerHTML = `<div class="row"><h2 id="menu-title">Features</h2><button type="button" class="btn" data-act="close">Close</button></div><p class="soft">Choose one to see a picture of it. <a href="how-to.html">Help</a> has the directions, and <a href="how-to.html#privacy">what’s private</a>. This is version ${VERSION}.</p><div class="seg newseg" role="group" aria-label="Which features"><button type="button" data-act="newonly" data-to="" aria-pressed="${!newOnly}">All features</button><button type="button" data-act="newonly" data-to="1" aria-pressed="${newOnly}">What’s new</button></div>
<div class="feats">${newOnly ? since.map(v => `<section><h3>Version ${v.toFixed(2)}</h3>${ALL.filter(f => f.since === v).map(item).join('')}</section>`).join('') : FEATURES.map(([v, t]) => `<section><h3>${t}</h3>${ALL.filter(f => f.view === v).map(item).join('')}</section>`).join('')}</div>`;
  if (!d.open) d.showModal(); d.scrollTop = typeof back === 'number' ? back : 0;
}
// One feature: its picture, or a few to swipe through, for the kind of device this is. They load only when they're asked for
const PHONEONLY = id => /^home/.test(id), picture = (id, alt) => { const kind = small.matches || PHONEONLY(id) ? 'phone' : 'mac', [w, h] = kind === 'phone' ? [780, 1040] : [1695, 1020]; return `<img class="pic ${kind}" src="pictures/${id}-${kind}.webp?v=${VERSION}" width="${w}" height="${h}" alt="${esc(alt)}">`; };
let wasAt = 0;
function showFeature(id) {
  const d = $('#menu'), f = ALL.find(x => x.id === id); if (d.querySelector('.feats')) wasAt = d.scrollTop; const t = tags(f); keep.set('seen', [...new Set([...opened(), id])]);
  const text = s => s.replace(/<[^>]+>/g, ''), stop = canUse(f) ? '' : S.src.kind === 'sheet' ? 'Only the trip owner can use this.' : 'This needs a Google Sheet.';
  d.innerHTML = `<div class="row"><button type="button" class="btn" data-act="features" data-to="back">All features</button><button type="button" class="btn" data-act="close">Close</button></div><div class="card"><h2 id="menu-title" tabindex="-1">${f.name}</h2><p class="soft where">On ${f.part}${t}</p><p>${f.what}. ${f.more}</p>
${f.steps ? `<ol class="slides" tabindex="0" aria-label="Steps">${f.steps.map(([p, say], i) => `<li><p><b>${i + 1} of ${f.steps.length}.</b> ${say}</p>${picture(p, text(say))}</li>`).join('')}</ol><div class="slidebar"><button type="button" class="btn" data-act="slide" data-n="-1" disabled>Back</button><span role="status">Step 1 of ${f.steps.length}</span><button type="button" class="btn" data-act="slide" data-n="1">Next step</button></div>` : picture(f.id, `${f.name}: ${f.what}`)}
<div class="acts">${stop ? `<p class="soft">${stop}</p>` : `<button type="button" class="btn go" data-act="take" data-to="${screenOf(f.view, f)}">Take me there</button>`}<a class="btn" href="how-to.html#${f.help}">Directions in Help</a></div></div>`;
  d.scrollTop = 0; $('#menu-title').focus({ preventScroll: true });
  const l = d.querySelector('.slides'); l?.addEventListener('scroll', () => slid(l), { passive: true });
}
$('#menu').addEventListener('close', e => { if (!e.target.open) e.target.innerHTML = ''; });
const slideAt = l => Math.round(l.scrollLeft / l.clientWidth);
function slid(l) { const i = slideAt(l), n = l.children.length, [a, s, b] = l.nextElementSibling.children; if (s.textContent !== `Step ${i + 1} of ${n}`) s.textContent = `Step ${i + 1} of ${n}`; a.disabled = !i; b.disabled = i === n - 1; }

// ---- Help, in a window ---- It's the directions page's own text, in a shadow root so its ids and the app's don't mix
let helping;
async function openHelp(id) {
  const d = $('#helpbox'), page = 'how-to.html' + (id ? '#' + id : ''); $('#menu').close();
  try {
    helping ||= (async () => {
      const [{ help }, html] = await Promise.all([import('./help.js?v=' + VERSION), fetch('how-to.html?v=' + VERSION).then(r => r.ok ? r.text() : Promise.reject(r))]);
      const main = new DOMParser().parseFromString(html, 'text/html').querySelector('main.guide'), root = $('#helpin').attachShadow({ mode: 'open' }), css = document.createElement('link');
      main.querySelectorAll('[data-page]').forEach(x => x.remove()); main.classList.add('inapp'); const styled = new Promise(done => { css.onload = css.onerror = done; }); css.rel = 'stylesheet'; css.href = 'style.css'; root.append(css, document.adoptNode(main)); await styled;
      root.addEventListener('click', e => { const to = e.target.closest('[data-go]')?.dataset.go; if (to) { e.preventDefault(); $('#helpbox').close(); return go(fromHelp(to)); } const a = e.target.closest('a[href^="#"]'); if (a) { e.preventDefault(); showTopic(h, a.hash.slice(1), true); } }); const h = help(root); return h;
    })();
    const h = await helping; h.fresh(); if (!d.open) d.showModal(); d.scrollTop = 0; showTopic(h, id);
  } catch { helping = null; location.href = page; } // no connection, or an old browser: the page itself
}
// Connecting a sheet is done once. After that, its button goes to the golfers
const fromHelp = v => v === 'setup' && S.src.kind === 'sheet' && S.owner ? 'group' : v;
// A topic that starts near the top stays where it is, under the search box. Any other is scrolled to
function showTopic(h, id, jump) { const t = h.follow(id), d = $('#helpbox'); if (!t) return; const y = t.getBoundingClientRect().top - d.getBoundingClientRect().top; if (jump || y > d.clientHeight * .6) d.scrollTop += y - $('#helpbox .row').offsetHeight - 8; }
document.addEventListener('click', e => { const a = e.target.closest('a[href^="how-to.html"]:not([target])'); if (a && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) { e.preventDefault(); openHelp(a.hash.slice(1)); } });

// ---- The request for Claude ----
function copyRequest() {
  const a = keep.get('request', {}), bad = wrong(a); $('#askerr').textContent = bad; if (bad) return;
  if (!questions) { load().then(t => questions = t).catch(() => {}); return toast('The questions are still loading. Please try again.'); }
  S.asked = request(a, questions); copy(S.asked, 'Request copied. Next, paste it into Claude.'); draw(); $('#asked').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
document.addEventListener('input', e => { const k = e.target.dataset?.ask; if (!k) return; keep.set('request', { ...keep.get('request', {}), [k]: e.target.value }); $('#askerr').textContent = ''; });

// ---- A Home Screen icon. /assets/install.js adds the button and shows the steps ----
// An iPhone or iPad icon opens the address it was made from and can't see Safari's memory, so the golfer's own link goes back
// in the address while they add it: for five minutes, or until they change screens. The part after # is never sent to a website.
const APPLE = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const ICON = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
let adding = 0; const canon = $('link[rel=canonical]');
function startAdding() {
  if (!APPLE || S.src?.kind !== 'sheet') return;
  clearTimeout(adding); adding = setTimeout(endAdding, 3e5); canon?.remove(); // Safari's Share can use the canonical address instead
  history.replaceState({ v: S.view }, '', address()); showHome();
}
function endAdding() { if (!adding) return; clearTimeout(adding); adding = 0; if (canon) document.head.append(canon); history.replaceState(history.state, '', address()); showHome(); }
function showHome() {
  const on = S.view === 'start', k = S.src.kind, p = $('#paste'), ask = on && ICON && k === 'sample'; $('#home').hidden = ICON || !(adding || (on && !keep.get('nohome', 0))); $('#nohome').hidden = !!adding; $('#home').classList.toggle('adding', !!adding);
  $('#homesay').textContent = adding ? 'Your own link is in this page’s address for 5 minutes, so the icon can keep it. Don’t send this page to anyone until then.'
    : APPLE && k === 'sheet' ? `Opens as ${S.me}, like an app.`
    : APPLE && k === 'file' ? 'Open your Excel file there again.' : 'Opens like an app.';
  if (!ask) p.innerHTML = ''; else if (!p.innerHTML) p.innerHTML = '<form id="pasteform"><label for="mylink">Voting with a group? Paste your own link here.</label><div><input id="mylink" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://…"><button class="btn">Open</button></div><p class="err" id="linkerr" role="alert"></p></form>';
}
document.addEventListener('click', e => e.target.closest('.a2hs-btn') && startAdding(), true);
document.addEventListener('submit', e => {
  if (e.target.id !== 'tripform') return; e.preventDefault(); const [id, key] = fromHash($('#triplink').value);
  if (!id || !key) { $('#triperr').textContent = 'That isn’t a golfer’s link. Copy the whole link the trip owner sent you.'; return; } $('#triplink').value = ''; openTrip(id, key);
});
$('#paste').addEventListener('submit', e => {
  e.preventDefault(); const t = $('#mylink').value, [id, key] = fromHash(t); if (!id || !key) { $('#linkerr').textContent = 'That isn’t a golfer’s link. Copy the whole link the trip owner sent you.'; return; }
  try { sessionStorage.setItem('golftrip.pasted', '1'); keep.set('icontrip', id); } catch { /* private mode */ }
  history.replaceState(history.state, '', `${location.pathname}#sheet=${id}&key=${key}`); location.reload();
});

// ---- What the buttons do ----
const acts = {
  reload: () => location.reload(),
  renewapp: async () => { sendPlan(); await waiting; toast('Getting the new version…', 20000); await newFiles(true); await Promise.all(FILES.map(f => fetch(f, { cache: 'reload' }).catch(() => {}))); location.reload(); },
  more: () => more(!$('#tools.open')), nohome: () => { keep.set('nohome', 1); showHome(); },
  features: d => features(d.to === 'back' && wasAt), newonly: d => { newOnly = !!d.to; features(); }, slide: d => { const l = $('.slides'); l.scrollTo({ left: (slideAt(l) + +d.n) * l.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' }); }, take: d => { $('#menu').close(); go(d.to); }, close: () => $('#menu').close(), closehelp: () => $('#helpbox').close(), clearask: () => { keep.del('request'); S.asked = ''; draw(); $('#r-city').focus(); }, feature: d => showFeature(d.c),
  go: d => go(d.to), who: () => S.src.kind === 'sheet' ? toast(`Your link votes as ${S.me}. Not you? Ask the trip owner for your own link.`, 6000) : askName(),
  shift: d => { const l = myYes(), i = l.indexOf(d.c), j = i + +d.n; if (i < 0 || j < 0 || j >= l.length) return; [l[i], l[j]] = [l[j], l[i]]; saveOrder(l); const b = $(`.arrows [data-c="${CSS.escape(d.c)}"][data-n="${d.n}"]`); (b?.disabled ? b.parentNode.querySelector(':not(:disabled)') : b)?.focus({ preventScroll: true }); },
  useorder: () => saveOrder(myYes(), 'Your order is saved.'), noorder: () => saveOrder([], 'Your order is cleared. Your votes stay.'),
  boxes: d => { keep.set('boxes', +d.to); draw(); }, map: () => { S.map = !S.map; M.at = M.pick = ''; draw(); }, unpin: () => { M.pick = ''; mapCard(); }, fill: () => fillPlan(),
  unplan: d => { savePlan(S.plan.filter((_, i) => i !== +d.i)); draw(); },
  tee: d => { const l = (d.i === '*' ? teeTimes().filter(playing) : [S.plan[+d.i]]).map(teeEvent); download(new Blob([calendar(l)], { type: 'text/calendar' }), l.length === 1 ? `Tee time ${l[0].name}.ics`.replace(/[\\/:*?"<>|]/g, '-') : 'Golf tee times.ics'); toast('Open the file to add it to your calendar.', 5000); },
  retry: () => { toast('Checking…'); refresh().then(() => toast(S.away ? 'Still no connection.' : 'You’re up to date.')); },
  gotnews: () => { keep.set('base:' + S.src.id, null); S.newsall = false; showNews(); }, allnews: () => { S.newsall = true; showNews(); }, seenews: () => { go(onTrip() ? 'today' : 'start'); $('#news').scrollIntoView({ block: 'center' }); },
  needs: () => { const v = onTrip() ? 'today' : 'start'; if (S.view !== v) go(v); const x = $('#needspanel'); x?.scrollIntoView({ block: 'start' }); $('#needs-title')?.focus({ preventScroll: true }); },
  hideneed: d => saveTodo({ ...S.todo, hide: [...S.todo.hide, d.c] }), unhideneeds: () => saveTodo({ ...S.todo, hide: [] }),
  addtodo: () => { S.adding = true; S.edit = ''; draw(); $('#todotext').focus(); }, edittodo: d => { S.adding = true; S.edit = d.c; draw(); $('#todotext').value = $('#todotext').defaultValue; $('#tododay').value = $('#tododay').defaultValue; $('#todotext').focus(); }, canceltodo: () => { S.adding = false; S.edit = ''; draw(); $('[data-act="addtodo"]').focus(); },
  droptodo: d => saveTodo({ ...S.todo, list: S.todo.list.filter(x => todoKey(x) !== d.c) }, 'Deleted.'),
  todoics: d => { const x = S.todo.list.find(i => todoKey(i) === d.c); if (!x) return; const s = stamp(day(x[1])); download(new Blob([calendar([{ id: 'todo-' + s, name: x[0], from: s + 'T090000', to: s + 'T091500', title: x[0], text: 'From your list in the Golf Trip Planner.', alarms: [['PT0S', '']] }])], { type: 'text/calendar' }), 'Golf trip reminder.ics'); toast('Open the file to add it to your calendar. It reminds you at 9 am that day.', 5000); },
  share: async () => { const text = planText(); if (navigator.share && phone.matches) { try { await navigator.share({ text }); } catch { /* closed */ } } else copy(text, 'Plan copied. Paste it into your group chat.'); },
  payback: d => savePaidBack([...S.paidBack, [d.c, d.to, +d.n]]), unpay: d => savePaidBack(S.paidBack.filter((_, i) => i !== +d.i)),
  sets: () => setsBox(),
  useset: d => useSet(d.i === 'my' ? myLimits() : S.sets[+d.i][1]),
  fit: d => showFit(d.c),
  copycode: d => copy(d.c, 'Confirmation number copied.'),
  planview: d => { S.cal = !!d.to; keep.set('cal', S.cal); draw(); },
  tees: d => { S.tee = d.c; draw(); }, card: d => { S.card = d.c; draw(); },
  checked: d => { const was = S.checks; S.checks = [...was.filter(x => x[0] !== d.c), [d.c, today()]]; draw(); send({ checked: d.c, on: today() }, () => { S.checks = was; }, 'That didn’t reach the sheet. Check your connection and try again.'); },
  ics: d => { const l = d.c === '*' ? JSON.parse(d.l) : [d.c], e = l.map(n => S.list.courses.find(c => c.name === n)).map(c => [c, booking(c)]).filter(x => x[1].on).map(x => remind(...x)); download(new Blob([calendar(e)], { type: 'text/calendar' }), e.length === 1 ? `Book ${e[0].name}.ics`.replace(/[\\/:*?"<>|]/g, '-') : 'Golf booking reminders.ics'); toast('Open the file to add it to your calendar.', 5000); },
  todo: () => { const c = ranked().find(x => !voteOf(x.name)); if (!c) return; S.state = c.state; S.f = { ...FILTERS, max: TOP, sort: S.f.sort, types: ['Public', 'Resort', 'Semi-private', 'Private'], votes: 'left' }; S.cities = cityList().map(x => x[0]); S.at = ''; save(); go('review'); toast('Showing only the picks you haven’t voted on. Clear filters to see the rest.', 6000); },
  link: async d => { const url = S.golfers.find(g => g[0] === d.c)?.[2]; if (!url) return; if (navigator.share && phone.matches) { try { await navigator.share({ title: 'Golf trip: vote on courses', text: `${d.c}, this is your own link to vote. Keep it, and don’t share it.`, url }); } catch { /* closed */ } } else copy(url, `${d.c}’s link copied. Send it only to ${d.c}.`); },
  renew: d => { if (confirm(`Make a new link for ${d.c}? The old link stops working.`)) send({ renew: d.c, ...here() }, null, 'That didn’t reach the sheet. Check your connection and try again.').then(x => x && toast(`${d.c} has a new link. Send it to them.`)); },
  drop: d => { if (confirm(`Remove ${d.c}? Their link stops working and their votes are hidden.`)) send({ remove: d.c }, null, 'That didn’t reach the sheet. Check your connection and try again.').then(x => x && toast(`${d.c} is removed.`)); }, print: () => window.print(),
  city: d => { S.cities = S.cities.includes(d.c) ? S.cities.filter(x => x !== d.c) : [...S.cities, d.c]; save(); draw(); },
  allcities: () => { const l = cityList().map(c => c[0]); S.cities = S.cities.length === l.length ? [] : l; save(); draw(); },
  seg: d => { S.f[d.k] = +d.i; save(); draw(); },
  sort: d => { const now = S.view === 'picks' ? S.picksort : S.f.sort, [k, x] = now.split(':'), to = d.k === 'price' && daySort(now) >= 0 ? k + ':' + -x : d.k + ':' + (k === d.k ? -x : DOWN.includes(d.k) ? -1 : 1); setSort(to); },
  reset: () => { S.q = ''; S.f = { ...FILTERS, max: TOP, sort: S.f.sort }; S.cities = cityList().map(c => c[0]); save(); draw(); },
  vote: async d => {
    const l = matches(), i = l.findIndex(c => c.name === d.c), on = S.view === 'review';
    if (!await vote(d.c, d.v, !on) || !on) return;
    if (i + 1 < l.length) { S.at = l[i + 1].name; draw(); scrollTo(0, 0); } else { toast('That’s the last one. Here are the picks.'); go('picks'); }
  },
  remove: async d => { const ok = vote(d.c, '', false); toast(`Your vote for ${d.c} is removed.`); await ok; },
  open: d => { S.at = d.c; draw(); scrollTo(0, 0); },
  unhide: () => { const l = findIn(S.list.courses, S.q); if (!l.some(c => c.state === S.state)) S.state = l[0].state; else if (l.every(c => c.state !== S.state || matches().includes(c))) S.state = l.find(c => c.state !== S.state).state; S.f = { ...FILTERS, max: TOP, sort: S.f.sort, types: ['Public', 'Resort', 'Semi-private', 'Private'] }; S.cities = cityList().map(c => c[0]); save(); draw(); },
  see: d => { const c = S.list.courses.find(x => x.name === d.c); if (!matches().includes(c)) { S.state = c.state; S.f = { ...FILTERS, max: TOP, sort: S.f.sort, types: [...new Set([...FILTERS.types, c.type])] }; S.cities = cityList().map(x => x[0]); save(); toast('Filters cleared to show this course.'); } S.at = d.c; go('review'); },
  step: d => { const l = matches(), i = l.findIndex(c => c.name === S.at); S.at = l[(i + +d.n + l.length) % l.length].name; draw(); scrollTo(0, 0); },
  trip: d => d.id ? openTrip(d.id, '', d.to) : S.src.kind === 'file' ? go(d.to) : (async () => { const f = keep.get('file', null); if (!f) return; sendPlan(); await waiting; openFileList(f.list, f.name); go(d.to); })(),
  droptrip: d => {
    const t = myTrips().find(x => x.id === d.id) || {}; if (!confirm(`Take ${t.name || 'this trip'} off this list? Nothing changes in its Google Sheet, and your votes stay. To get it back, open your own link again.${t.owner ? ' Yours is in the sheet’s Golfers tab.' : ''}`)) return;
    (async () => { const on = S.src.kind === 'sheet' && S.src.id === d.id; if (on) { sendPlan(); await waiting; openSample(); } keep.set('trips', keep.get('trips', []).filter(x => x.id !== d.id)); keep.del('key:' + d.id); forget(d.id); keep.del('trip:sheet:' + d.id); if (on) history.replaceState({ v: 'trips' }, '', address()); draw(); toast('It’s off your list.'); })();
  },
  sample: () => { openSample(); S.view = 'start'; history.replaceState({ v: 'start' }, '', address()); draw(); scrollTo(0, 0); },
  again: () => { S.made.again = sameName($('#tripname').value); makeTrip(); }, unmake: () => { S.made = null; draw(); }, practice: () => { const d = sample(); ready(cells(d.tabs), 'Practice trip'); },
  copyscript: () => (S.view === 'once' || S.many) ? script && trips ? copy(manyScript(), 'Script copied. Next, paste it into your Apps Script project.') : (loadScripts(S.view === 'once'), toast('The script is still loading. Please try again.')) : script ? copy(script, 'Script copied. Next, open Apps Script from your Google Sheet and paste it there.') : (loadScripts(S.view === 'once'), toast('The script is still loading. Please try again.')),
  updated: async () => { const src = S.src; toast('Checking…'); try { const d = await ask(scriptUrl(src.id, 'votes=1&key=' + src.pass)); if (S.src !== src) return; take(d); if (current()) { const v = S.view; await openSheet(src.id); S.view = v === 'update' ? 'start' : v; } draw(); toast(current() ? 'Your sheet is up to date.' : 'Your sheet still has the older script. Check that you chose New version, then Deploy.', 7000); } catch (e) { toast(e.told ? e.message : 'The sheet didn’t answer. Please try again.', 7000); } },
  invite: () => {
    if (S.src.kind !== 'sheet') { toast('To vote as a group, connect a Google Sheet first.', 5000); return go('newtrip'); }
    if (S.owner) go('group'); else toast('The trip owner sends the links. Ask them to add your golfer.', 5000);
  },
  excel: () => {
    const g = golfers(), rows = [['Course', 'City', 'State', 'Yes', 'Maybe', 'No', ...g, 'Notes', 'Lowest price', 'Price basis', 'Booking', 'Prepaid?', 'Cancellation', 'Phone', 'Address'],
      ...order(ranked(), S.picksort).map(c => [c.name, c.city, c.state, ...VOTES.map(v => names(c.name, v).length), ...g.map(x => voteOf(c.name, x) + (placeIn(c.name, x) ? ` (${nth(placeIn(c.name, x))})` : '')), S.votes.filter(v => v[1] === c.name && v[3]).map(v => `${v[0]}: ${v[3]}`).join('\n'), from(c)[0], c.basis, booking(c).text, c.prepaid, c.cancel, c.phone, c.address])];
    download(writeExcel('Picks', rows, [32, 16, 12, 7, 8, 7, ...g.map(() => 12), 40, 12, 18, 16, 24, 40, 15, 42]), 'Golf trip picks.xlsx');
  }
};
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b && !b.disabled) acts[b.dataset.act](b.dataset); });
document.addEventListener('keydown', e => { if (/^pick(trip)?$/.test(e.target.id) && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.target.querySelector('input').click(); } });
document.addEventListener('input', e => { if (e.target.id === 'tripname' && S.made?.twin) { S.made.twin = ''; $('#twin')?.remove(); } });
document.addEventListener('input', e => { if (e.target.id === 'find') { S.q = e.target.value; $('#found').innerHTML = found(); } else if (e.target.id === 'jump') $('#jumps').innerHTML = jumps(e.target.value); });
document.addEventListener('keydown', e => {
  if (!['find', 'jump'].includes(e.target.id)) return; if (e.key === 'Enter') { if (e.target.id === 'jump') $('#jumps button')?.click(); else e.target.blur(); }
  if (e.key === 'Escape' && e.target.value) { e.preventDefault(); e.target.value = ''; e.target.dispatchEvent(new Event('input', { bubbles: true })); }
});
document.addEventListener('input', e => { if (e.target.id === 'max') { S.f.max = +e.target.value; $('#cap').textContent = cap(); $('#found').innerHTML = found(); save(); } });
document.addEventListener('toggle', e => { if (e.target.id === 'filters') S.open = e.target.open; if (e.target.id === 'askmore') S.askmore = e.target.open; if (e.target.dataset?.fold) S.folds[e.target.dataset.fold] = e.target.open; }, true);
document.addEventListener('change', async e => {
  const t = e.target, k = t.dataset.tick;
  if (t.dataset.plan) {
    const f = +t.dataset.f, v = f === 4 ? t.checked : f === 3 ? (t.value === '' || !t.validity.valid ? '' : +t.value) : t.value; savePlan(S.plan.map((r, i) => i !== +t.dataset.plan ? r : Object.assign([...r.slice(0, 5), ...[5, 6, 7, 8, 9].map(n => r[n] || '')], f === 1 ? { 1: v, 9: '' } : f === 7 ? { 7: v.replace(/\s+/g, ' ').trim() } : f === 8 ? { 8: whoPlays(r, v, t.checked) } : f === 9 ? { 9: v === leaveAt(r) ? '' : v } : f === 5 ? { 5: v, 6: v ? r[6] || players(r).join(', ') : '' } : f === 6 ? { 6: [...sharers(r).filter(n => n !== v), ...(t.checked ? [v] : [])].join(', ') } : { [f]: v })));
    if ([2, 4, 5, 8].includes(f)) return draw(); if (f === 1) { const x = $(`[data-plan="${t.dataset.plan}"][data-f="9"]`); if (x) x.value = leaveBy(S.plan[+t.dataset.plan]); } $('#plansum').innerHTML = planSum(); showNeeds(); return; // leave the boxes alone while someone types
  }
  if (t.dataset.todo) { const at = S.todo.list.findIndex(x => todoKey(x) === t.dataset.todo); if (at >= 0) saveTodo({ ...S.todo, list: S.todo.list.map((x, i) => i === at ? [x[0], x[1], t.checked] : x) }); return; }
  if (t.dataset.add) { if (t.value) { savePlan([...S.plan, [t.dataset.add, '', t.value, '', false]]); draw(); } return; }
  if (t.id === 'voteby') { const was = S.voteBy, to = t.value; if (to === was || (to && !/^20\d\d/.test(to))) return; S.voteBy = to; showDue(); send({ voteBy: to }, () => { S.voteBy = was; }, 'The date didn’t reach the sheet. Check your connection and try again.'); return; }
  if (t.id === 'c-live') { S.live = !!t.value; return draw(); }
  if (k) { const l = k === 'cities' ? S.cities : S.f[k], n = t.checked ? [...l, t.value] : l.filter(x => x !== t.value); if (k === 'cities') S.cities = n; else S.f[k] = n; }
  else if (t.id === 'sort') return setSort(t.value);
  else if (t.id === 'fit') return showFit(t.value);
  else if (t.dataset.pick) { S.f[t.dataset.pick] = ['voter', 'votes'].includes(t.dataset.pick) ? t.value : +t.value; if (t.id === 'voter') { const all = t.value ? VOTED1 : VOTED; if (!all[S.f.votes]) S.f.votes = t.value ? 'yes' : ''; } }
  else if (t.id === 'first') S.first = t.value;
  else if (t.id === 'state') { S.state = t.value; S.cities = cityList().map(c => c[0]); }
  else if (t.id === 'tripfile' && t.files[0]) { const f = t.files[0]; try { ready(await readExcel(await f.arrayBuffer()), f.name); } catch (x) { S.makeErr = /Excel/.test(x.message) ? x.message : 'That file couldn’t be read. Save it from Excel as .xlsx and try again.'; draw(); } }
  else if (t.id === 'file' && t.files[0]) {
    const f = t.files[0];
    try { const list = readList(await readExcel(await f.arrayBuffer()), f.name); openFileList(list, f.name); keep.set('file', { list, name: f.name }); S.view = 'start'; history.replaceState({ v: 'start' }, '', address()); toast(`${list.courses.length} courses loaded.`); }
    catch (x) { S.err = /course|Excel/.test(x.message) ? x.message : 'That file couldn’t be read. Save it from Excel as .xlsx and try again.'; draw(); return; }
  } else return;
  save(); draw();
});
const here = () => ({ page: location.origin + location.pathname, id: S.src.id });
// Google Maps answers for ten courses at a time
async function findDrives(where, quiet) {
  const src = S.src, show = quiet ? calm : draw; if (S.driving) return; if (!quiet) $('#stay').defaultValue = $('#stay').value; S.driving = 'Working…'; show(); let d, n = 0;
  do { d = await send({ stay: where }, null, 'That didn’t reach the sheet. Check your connection and try again.'); if (S.src !== src) break; if (d?.left) { S.driving = `${d.left} to go…`; show(); } } while (d?.left && ++n < 60);
  S.driving = ''; if (S.src === src) { show(); if (d && !quiet) toast(where ? 'Drive times are ready.' : 'Drive times are removed.'); }
}
// A new course goes to the sheet, and the list comes back with it
const LOST = { city: 'city', state: 'state', address: 'address', phone: 'phone', website: 'website', access: 'course type', rating: 'rating', holes: 'holes', par: 'par', out: 'days ahead', prepaid: 'prepaid', cancellation: 'cancellation', why: 'reason', price: 'prices' };
async function addCourse(form) {
  const v = id => ($('#c-' + id)?.value || '').replace(/\s+/g, ' ').trim(), three = id => [0, 1, 2].map(t => v(`${id}-${t}`)).map(x => x === '' ? '' : +x), src = S.src, days = S.list.days.filter(d => d.label !== 'Price'), live = S.live && days.length > 0;
  const c = { live, ...Object.fromEntries(['course', 'city', 'state', 'address', 'phone', 'website', 'access', 'rating', 'holes', 'par', 'out', 'cancellation'].map(k => [k, v(k)])), prices: live ? [] : three('p'), days: live ? Object.fromEntries(days.map((d, i) => [d.label, three('d' + i)])) : {} };
  if (!c.state && S.state !== 'Other') c.state = S.state;
  const typed = v('state'), err = m => { const x = $('#adderr'); if (x) x.textContent = m; }, same1 = s => s.toLowerCase().replace(/[–—]/g, '-');
  if (S.list.courses.some(x => same1(x.name) === same1(c.course))) return err(`${c.course} is already on the list.`);
  if (live && !Object.values(c.days).flat().some(x => x !== '')) return err('Add at least one price, or change the prices to an estimate.');
  err(''); const b = form.querySelector('button'); b.disabled = true; b.textContent = 'Adding…';
  const fail = m => { err(m); if (b.isConnected) { b.disabled = false; b.textContent = 'Add course'; } };
  let d; busy++; const turn = waiting; let done; waiting = new Promise(r => done = r); await turn;
  try { d = await ask(scriptUrl(src.id), { key: src.pass, newCourse: c, on: today() }); } catch (x) { return fail(x.told ? x.message : 'The sheet didn’t answer. The course may still have been added, so reload the app before you try again.'); } finally { busy--; done(); }
  if (S.src !== src || !d.tabs) return;
  const gone = (d.lost || []).filter(k => k !== 'state' || typed), old = S.list.courses.map(x => x.name); S.list = readList(cells(d.tabs), d.title); take(d); S.live = false;
  const now = S.list.courses.find(x => !old.includes(x.name)); if (!now) return fail('The sheet saved the course, but it isn’t in the list. Check the bottom of the Courses tab.');
  acts.see({ c: now.name }); save(); toast(`${now.name} is added. Your golfers see it when they reload the app.${gone.length ? ` Your sheet has no column for: ${gone.map(k => LOST[k] || k).join(', ')}.` : ''}`, 7000);
  if (S.drives?.stay?.address) findDrives(S.drives.stay.address, true);
}
document.addEventListener('submit', e => {
  if (e.target.id !== 'todoform') return; e.preventDefault(); const bad = t => { $('#todoerr').textContent = t; }, x = [$('#todotext').value.replace(/\s+/g, ' ').trim().slice(0, 120), $('#tododay').value, false], was = S.edit; if (!x[0]) return bad('Type what you need to do.');
  if (x[1] && !isDay(x[1])) return bad('Check the date.'); const others = S.todo.list.filter(i => todoKey(i) !== was); if (others.some(i => todoKey(i) === todoKey(x))) return bad('That’s already on your list.');
  let list = was && others.length < S.todo.list.length ? S.todo.list.map(i => todoKey(i) === was ? x : i) : [...S.todo.list, x]; const fits = () => list.length <= MOST && JSON.stringify({ todo: list, hide: S.todo.hide }).length < 3900; // what one row of the sheet holds
  while (!fits() && list.some(i => i[2])) list.splice(list.findIndex(i => i[2]), 1); if (!fits()) return bad('Your list is full. Delete an item first.');
  S.adding = false; S.edit = ''; document.activeElement?.blur(); for (const i of ['#todotext', '#tododay']) $(i).value = $(i).defaultValue; saveTodo({ ...S.todo, list }, was ? 'Saved.' : 'Added to your list.'); $('[data-act="addtodo"]')?.focus();
});
document.addEventListener('submit', async e => {
  if (e.target.id === 'ask' || e.target.closest('#ask')) return; e.preventDefault();
  if (e.target.id === 'noteform') { const x = $('#note'), text = x.value; x.value = x.defaultValue; x.blur(); return saveNote(e.target.dataset.c, text); }
  if (e.target.id === 'golferform') {
    const x = $('#golfer'), n = x.value.replace(/\s+/g, ' ').trim(); if (!GOOD.test(n)) return $('#golfererr').textContent = 'Start with a letter, and use only letters, numbers and spaces.';
    const b = e.target.querySelector('button'); b.disabled = true; const d = await send({ add: n, ...here() }, null, 'That didn’t reach the sheet. Check your connection and try again.'); if (d && $('#golfer')) { $('#golfer').value = ''; draw(); toast(`${n} is added. Send them their link.`); } else if (b.isConnected) b.disabled = false; return;
  }
  if (e.target.id === 'hubform') return connectHub();
  if (e.target.id === 'makeform') return makeTrip();
  if (e.target.id === 'askform') return copyRequest();
  if (e.target.id === 'courseform') return addCourse(e.target);
  if (e.target.id === 'stayform') return findDrives($('#stay').value.trim());
  if (e.target.id !== 'sheetform') return;
  const t = $('#sheet').value.trim(), id = sheetId(t), err = m => { const x = $('#sheeterr'); if (x) x.textContent = m; }, b = e.target.querySelector('button');
  if (!id) return err(/docs\.google\.com/.test(t) ? 'That’s the link to the sheet itself. Paste the Web app link from step 2, which starts with script.google.com and ends with /exec.' : 'That isn’t a Web app link. It starts with https://script.google.com and ends with /exec.');
  const me = $('#owner').value.replace(/\s+/g, ' ').trim(); if (!GOOD.test(me)) return err('Start your name with a letter, and use only letters, numbers and spaces.');
  err(''); b.disabled = true; b.textContent = 'Connecting…';
  try { const { key } = await ask(scriptUrl(id), { claim: me, page: here().page, id }); keep.set('key:' + id, key); await openSheet(id, key); toast(`Connected to ${S.src.name}. Add your golfers next.`, 6000); go('group'); }
  catch (x) { err(x.told || /No courses/.test(x.message) ? x.message : 'The sheet didn’t answer. Check that Who has access is set to Anyone, then try again.'); b.disabled = false; b.textContent = 'Connect'; }
});
addEventListener('popstate', e => { $('#menu').close(); $('#helpbox').close(); if (e.state) go(e.state.v, false); });
addEventListener('hashchange', () => { if (plannerIn() || location.hash === '#practice') return location.reload(); const [id, key] = fromHash(); if (id && (id !== S.src?.id || key)) location.reload(); });
addEventListener('beforeprint', () => { if (!['picks', 'plan', 'today'].includes(S.view)) go('picks'); });
for (const m of [wide, small]) m.addEventListener('change', () => S.list && draw());
document.addEventListener('focusout', () => setTimeout(() => { if (S.stale && !typing()) draw(); }, 400));
setInterval(refresh, 30000); document.addEventListener('visibilitychange', () => { if (document.hidden) sendPlan(); refresh(); });

// The Today screen keeps its own time, and comes up first each new day of the trip, even if the app was left open overnight
let seen = today(); setInterval(() => { if (S.view === 'today' && !document.hidden) calm(); }, 30000);
document.addEventListener('visibilitychange', () => { if (document.hidden || seen === today()) return; seen = today(); if (onTrip() && !typing() && !$('dialog[open]')) go('today'); });

// ---- One Google setup for every trip: the app makes each trip's sheet through the planner's own script ----
const loadScripts = many => { const get = f => fetch(f).then(r => r.ok ? r.text() : ''); if (!script) get('sheet-script.js').then(t => script = t).catch(() => {}); if (!trips && (many || S.many)) get('trips-script.js').then(t => trips = t).catch(() => {}); };
const manyScript = () => script.replace(/^ \* @OnlyCurrentDoc\n/m, '') + trips;
const plannerIn = (t = location.hash) => { const m = t.match(/planner=([\w-]{20,200})&key=(p[0-9a-f]{32})\b/); return m && { id: m[1], key: m[2] }; };
const madeDates = l => { if (!l.first) return ''; const a = day(l.first), b = day(l.last || l.first); return ', ' + (+a === +b ? nice(a) : a.getMonth() === b.getMonth() ? `${nice(a)}–${b.getDate()}` : `${nice(a)} – ${nice(b)}`); };
function makePanel() {
  const m = S.made, n = m?.list.courses.length, twin = m?.twin && !m.busy;
  return `<section class="panel"><h2>2. Going with a group?</h2>${m ? `<div class="file"><div><b>${esc(m.file)}</b><span class="soft">${n} ${n === 1 ? 'course' : 'courses'}${madeDates(m.list)}</span></div></div>
<form id="makeform" class="addform" style="margin-top:14px"><div class="pair"><label>Trip name<input type="text" id="tripname" data-keep="${m.trip}" required maxlength="60" autocomplete="off" value="${esc(m.name)}"${m.busy ? ' disabled' : ''}></label><label>Your name<input type="text" id="tripowner" data-keep="${m.trip}" required maxlength="30" autocomplete="given-name" value="${esc(m.owner)}"${m.busy ? ' disabled' : ''}></label></div>
${twin ? `<div class="twin" id="twin" role="alert"><p><b>You already have a trip named ${esc(m.twin)}.</b> Change the name above, so you can tell them apart. Your other trip stays as it is either way.</p><button type="button" class="btn" data-act="again">Use the same name anyway</button></div>` : ''}<p class="err" id="makeerr" role="alert">${esc(m.err || '')}</p><div class="acts" style="margin-top:12px"><button class="btn go"${m.busy ? ' disabled' : ''}>${m.busy ? 'Making the sheet…' : 'Make the group’s sheet'}</button>${m.busy ? '' : '<button type="button" class="btn" data-act="unmake">Choose another file</button>'}</div></form><p class="note" role="status">${m.busy ? 'This can take a minute. Keep this page open.' : 'The app makes a Google Sheet in your account with these courses, and you become the trip owner.'}</p>`
    : `<p>Choose the Excel file Claude made. The app makes the Google Sheet for your group and connects it.</p><div class="acts"><label class="btn go" tabindex="0" id="picktrip">Choose the Excel file<input type="file" id="tripfile" accept=".xlsx" hidden></label><button type="button" class="btn" data-act="practice">Practice with made-up courses</button></div><p class="err" id="makeerr" role="alert">${esc(S.makeErr || '')}</p><p class="note">Google is set up on this device. <button type="button" class="link" data-act="go" data-to="once">See the setup steps</button>, or <button type="button" class="link" data-act="go" data-to="setup">connect one sheet by hand</button>.</p>`}</section>`;
}
// The tabs as the script takes them. The planner tab stays behind, because the app does its work
function toSend(tabs) {
  const k = s => s.trim().toLowerCase(), want = ['Courses', 'Prices by day', 'Course details', 'Booking policies', 'Scorecards'], out = {}, main = Object.keys(tabs).find(n => k(n) === 'courses') || Object.keys(tabs).find(n => tabs[n].slice(0, 15).some(r => r.some(c => k(String(c?.v ?? '')) === 'course')));
  for (const [n, rows] of Object.entries(tabs)) { if (/^(my planner|fill this in|instructions for claude|column guide)$/.test(k(n)) || !rows.length) continue; out[n === main ? 'Courses' : want.find(w => k(w) === k(n)) || n] = rows.map(r => r.map(c => c?.url ? [c.v ?? '', c.url] : c?.f ? { f: c.f, v: c.v ?? '' } : c?.v ?? '')); }
  return out;
}
const hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(x => x.toString(16).padStart(2, '0')).join('');
function ready(tabs, file) { S.makeErr = ''; try { S.made = { file, tabs, list: readList(tabs, file), name: file.replace(/\.xlsx$/i, '').slice(0, 60), owner: S.src.kind === 'sheet' && !S.me ? '' : S.me || '', trip: 't' + hex(6) }; } catch (e) { S.made = null; S.makeErr = e.message; } if (S.view === 'newtrip') draw(); }
const sameName = s => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
function warnTwin() { const m = S.made; m.twin = m.name; if (S.view !== 'newtrip') return toast(`You already have a trip named ${m.name}. Go back to Start a new trip to change the name.`, 7000); draw(); $('#tripname').focus(); $('#tripname').select(); }
async function makeTrip() {
  const m = S.made, p = keep.get('planner', null), at = p.id + '.' + m.trip; m.name = $('#tripname').value.trim(); m.owner = $('#tripowner').value.replace(/\s+/g, ' ').trim(); m.err = GOOD.test(m.owner) ? '' : 'Start your name with a letter, and use only letters, numbers and spaces.'; if (m.err) return draw();
  m.twin = ''; const again = m.again === sameName(m.name); if (!again && keep.get('trips', []).some(t => sameName(t.name) === sameName(m.name))) return warnTwin();
  m.busy = true; draw(); sendPlan(); await waiting;
  try {
    const { key } = await ask(scriptUrl(p.id), { planner: p.key, trip: m.trip, id: at, page: here().page, again, newTrip: { name: m.name, owner: m.owner, tabs: toSend(m.tabs) } });
    keep.set('key:' + at, key); await openSheet(at, key); S.made = null; S.map = S.live = S.open = false; go('group'); toast(`${S.src.name} is ready. Add your golfers next.`, 6000);
  } catch (e) { m.busy = false; if (e.code === 'twin') return warnTwin(); m.err = e.told ? e.message : 'Google didn’t answer. Try again. If the sheet was already made, the app uses that one.'; if (S.view === 'newtrip') draw(); else toast(m.err, 7000); }
}
async function connectHub() {
  const t = $('#hub').value.trim(), id = sheetId(t), err = m => { const x = $('#huberr'); if (x) x.textContent = m; }, b = $('#hubform button'); if (!id) return err('That isn’t a Web app link. It starts with https://script.google.com and ends with /exec.');
  err(''); b.disabled = true; b.textContent = 'Connecting…';
  try { const d = await ask(scriptUrl(id), { planner: 'new', page: here().page, id }); if (!d.planner) throw new Error('old'); keep.set('planner', { id, key: d.planner }); go('newtrip'); toast('Google is set up. Now start a trip.', 6000); }
  catch (e) { err(e.code === 'planner' ? e.message : e.told ? 'That link is for a script inside one sheet. Copy the script on this page, and put it in a new project.' : 'Google didn’t answer. Check that Who has access is set to Anyone, then try again.'); if (b.isConnected) { b.disabled = false; b.textContent = 'Connect'; } }
}

// ---- A newer version: a browser can keep an old copy, so the app looks at the site's own and offers to reload ----
const FILES = ['./', 'app.js', 'lists.js', 'sample.js', 'style.css', 'sheet-script.js', 'trips-script.js', 'how-to.html', 'help.js', 'request.js', 'features.js', 'once.js', 'leaflet/leaflet.js', 'leaflet/leaflet.css', 'golf-trip-starter.xlsx'];
let looked = 0, newest = '';
async function lookForNew() {
  if (document.hidden || Date.now() - looked < 6e5) return; looked = Date.now();
  try {
    const r = await fetch('app.js?now', { cache: 'no-cache' }), v = r.ok && ((await r.text()).match(/^const VERSION = '([\d.]+)'/m) || [])[1]; if (!v) return;
    const n = x => x.split('.').reduce((t, p) => t * 1000 + +p, 0), x = $('#new'); newest = v; if (n(v) > n(VERSION)) newFiles(); if (x) x.innerHTML = n(v) > n(VERSION) ? `<p><b>Version ${v} is ready.</b> <button type="button" class="link" data-act="renewapp">Reload</button></p>` : '';
  } catch { /* offline: look again later */ }
}
// The saved copy of the app is sw.js's work. It fetches a new version whole. If it can't, the saved copy goes, and the page comes from the site
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => {});
async function newFiles(must) {
  const r = await navigator.serviceWorker?.getRegistration().catch(() => null); if (!r) return; const was = r.active;
  try { await r.update(); const w = r.installing || r.waiting; if (w) await Promise.race([new Promise(ok => { w.onstatechange = () => /activated|redundant/.test(w.state) && ok(); }), pause(15000)]); } catch { /* no connection */ }
  if (must && r.active === was && navigator.onLine !== false && !await caches.has('golf-trip-' + newest)) { for (const k of await caches.keys()) if (k.startsWith('golf-trip-')) await caches.delete(k); await r.unregister(); }
}
addEventListener('online', () => refresh()); addEventListener('offline', () => { if (S.src?.kind === 'sheet' && !S.away) { S.away = 'off'; showAway(); showNews(); } });
document.addEventListener('visibilitychange', lookForNew); setInterval(lookForNew, 6e5);

// ---- Start: an invite link, then whatever was used last, then the sample courses ----
const fromHash = (t = location.hash) => [(t.match(/sheet=([\w-]{20,200}(?:\.t[0-9a-f]{12}(?![\w-]))?)/) || [])[1], (t.match(/[&#;]key=(k[0-9a-f]{32})\b/) || [])[1]];
(async () => {
  const planner = plannerIn(), practice = location.hash === '#practice'; if (planner) keep.set('planner', planner);
  const last = keep.get('src', {}); let [invited, key] = fromHash(), pasted = ''; try { pasted = sessionStorage.getItem('golftrip.pasted'); sessionStorage.removeItem('golftrip.pasted'); } catch { /* private mode */ }
  // An icon opens its first link every time, so it always opens the trip it was made for. A newer key it has been given since wins
  if (ICON && key && !pasted) { if (keep.get('icon', '') !== key) keep.set('icon', key); else { const id = keep.get('icontrip', '') || invited; if (keep.get('key:' + id, '')) { invited = id; key = undefined; } } }
  const file = keep.get('file', null), id = invited || (last.kind === 'sheet' && last.id);
  let bad = '';
  try {
    if (id) try { await openSheet(id, invited && key); } catch (e) { S.retry = !e.told; bad = e.told ? e.message : 'The trip’s Google Sheet didn’t answer, so it can’t be shown yet.'; }
    if (!S.list && last.kind === 'file' && file) openFileList(file.list, file.name);
    if (!S.list) { const was = keep.get('src', {}); openSample(); if (bad) keep.set('src', was); }
  } catch { $('#view').innerHTML = '<p class="loading">The course list didn’t load. Check your connection and reload the page.</p>'; return; }
  const back = history.state?.v; if (!bad && !key && ['list', 'review', 'picks', 'plan', 'today', 'trips', 'newtrip', 'request', 'once'].includes(back)) S.view = back; else if (!bad && onTrip()) S.view = 'today'; // back from Help, or reloaded
  if (planner || practice) S.view = 'newtrip';
  if (S.view === 'once') loadScripts(true);
  S.missed = bad; draw(); lookForNew(); history.replaceState({ v: S.view }, '', bad && invited ? location.href : address());
  try { const to = sessionStorage.getItem('golftrip.go'); sessionStorage.removeItem('golftrip.go'); if (to && !bad) go(fromHelp(to)); } catch { /* private mode */ }
  if (planner) toast('This device can start trips now.', 6000);
  if (key && !bad) toast(`Welcome, ${S.me}. Votes from this link go under your name.`, 6000);
})();
