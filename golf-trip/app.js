import { readList, readExcel, writeExcel } from './lists.js';
import { sample } from './sample.js';

const $ = s => document.querySelector(s), VOTES = ['Yes', 'Maybe', 'No'], TIMES = ['Morning', 'Noon–2', 'After 2'], TOP = 450;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
const keep = { get(k, d) { try { return JSON.parse(localStorage.getItem('golftrip.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('golftrip.' + k, JSON.stringify(v)); } catch { /* private mode or full */ } } };
const FILTERS = { day: 0, time: 0, max: 200, rate: 0, types: ['Public', 'Resort', 'Semi-private'], flags: [], sort: 'rank:1' };
const S = { list: null, src: null, votes: [], view: 'start', f: { ...FILTERS }, cities: [], state: '', first: '', at: '', me: keep.get('me', ''), err: '', picksort: 'votes:-1' };

// ---- Where the list comes from ----
const scriptUrl = id => `https://script.google.com/macros/s/${id}/exec`;
const sheetId = t => (String(t).match(/^https:\/\/script\.google\.com\/(?:a\/)?macros\/(?:[\w.-]+\/)?s\/([\w-]{20,200})\/exec/) || [])[1];
const cells = tabs => Object.fromEntries(Object.entries(tabs).map(([n, rows]) => [n, rows.map(r => r.map(c => Array.isArray(c) ? { v: c[0], url: c[1] } : { v: c }))]));
async function ask(url, body) {
  const r = await fetch(url, body ? { method: 'POST', body: JSON.stringify(body) } : undefined); // plain text, so the browser sends it straight to the sheet
  const d = JSON.parse(await r.text()); if (d.error) throw Object.assign(new Error(d.error), { told: true }); return d;
}
function use(list, src) {
  const old = keep.get('trip:' + src.key, {});
  Object.assign(S, { list, src, at: '', err: '' });
  const states = [...new Set(list.courses.map(c => c.state))].sort();
  S.state = states.includes(old.state) ? old.state : states[0];
  S.cities = (old.cities || []).filter(c => list.courses.some(x => x.city === c)); if (!S.cities.length) S.cities = cityList().map(c => c[0]);
  S.f = { ...FILTERS, ...old.f }; if (S.f.day > list.days.length) S.f.day = 0;
  S.first = old.first || list.first;
  if (/^day/.test(S.f.sort) && !list.days[+S.f.sort.match(/\d+/)[0]]) S.f.sort = 'rank:1';
  // Votes made while the app still came with a real list (version 1.1 and before) move to the person's own file
  if (src.kind !== 'sheet') S.votes = keep.get('votes:' + src.key, null) || (src.kind === 'file' ? keep.get('votes:starter', []).filter(v => list.courses.some(c => c.name === v[1])) : []);
}
const save = () => keep.set('trip:' + S.src.key, { state: S.state, cities: S.cities, f: S.f, first: S.first });
function openSample() { const d = sample(); use(readList(cells(d.tabs), d.title), { kind: 'sample', key: 'sample', name: d.title }); S.first = S.list.first; keep.set('src', { kind: 'sample' }); }
async function openSheet(id) {
  const d = await ask(scriptUrl(id)); if (!d.tabs) throw new Error('bad answer');
  use(readList(cells(d.tabs), d.title), { kind: 'sheet', key: 'sheet:' + id, id, name: d.title }); S.votes = d.votes || [];
  keep.set('src', { kind: 'sheet', id });
}
function openFileList(list, name) { use(list, { kind: 'file', key: 'file:' + name, name }); keep.set('src', { kind: 'file' }); }

// ---- Votes ----
const voteOf = (c, who = S.me) => who ? (S.votes.find(v => v[1] === c && same(v[0], who)) || [])[2] || '' : '';
const names = (c, v) => S.votes.filter(x => x[1] === c && x[2] === v).map(x => x[0]);
const golfers = () => [...new Map(S.votes.map(v => [v[0].toLowerCase(), v[0]])).values()].sort((a, b) => a.localeCompare(b));
const put = (c, v) => { S.votes = S.votes.filter(x => !(x[1] === c && same(x[0], S.me))); if (v) S.votes.push([S.me, c, v]); };
let waiting = Promise.resolve(), busy = 0;
async function vote(c, v, toggle = true) {
  if (!S.me && !await askName()) return false;
  const was = voteOf(c), to = toggle && was === v ? '' : v, src = S.src, golfer = S.me; put(c, to); draw();
  if (src.kind !== 'sheet') { keep.set('votes:' + src.key, S.votes); return true; }
  busy++;
  waiting = waiting.then(async () => {
    try { const d = await ask(scriptUrl(src.id), { golfer, course: c, vote: to }); if (S.src === src && busy === 1) { S.votes = d.votes; draw(); } }
    catch (e) { if (S.src === src && S.me === golfer && voteOf(c) === to) { put(c, was); draw(); } toast(e.told ? e.message : `Your vote for ${c} didn’t reach the sheet. Check your connection and vote again.`, 7000); }
    finally { busy--; }
  });
  return true;
}
async function refresh() {
  const src = S.src; if (src?.kind !== 'sheet' || busy || document.hidden) return;
  try { const d = await ask(scriptUrl(src.id) + '?votes=1'); if (S.src === src && !busy && JSON.stringify(d.votes) !== JSON.stringify(S.votes)) { S.votes = d.votes; draw(); } } catch { /* the next try may work */ }
}

// ---- Numbers and dates ----
const money = (p, live) => p == null ? '–' : (live ? '' : '~') + '$' + Math.round(p);
const fits = p => p != null && (S.f.max >= TOP || p < S.f.max);
const day = (d, n = 0) => { const [y, m, x] = d.split('-').map(Number); return new Date(y, m - 1, x + n); };
const nice = (d, o = { month: 'short', day: 'numeric' }) => d.toLocaleDateString('en-US', o);
function booking(c) {
  if (c.live) return { text: 'On sale', cls: 'sale', when: 0 };
  if (!S.first || c.out == null) return { text: 'Ask the course', cls: 'later', when: Infinity };
  const on = day(S.first, -c.out), now = new Date();
  return on <= now ? { text: 'Should be open', cls: 'sale', when: 1 } : { text: 'Opens ' + nice(on), cls: 'later', when: +on };
}
const inState = () => S.list.courses.filter(c => c.state === S.state);
const cityList = () => { const m = new Map(); S.list.courses.filter(c => c.state === S.state).forEach(c => m.set(c.city, (m.get(c.city) || 0) + 1)); return [...m].sort((a, b) => a[0].localeCompare(b[0])); };
const FLAGS = { 'On sale now': c => c.live, 'Full-length only': c => !c.short, 'Walking allowed': c => c.walk, 'Driving range': c => c.range };
function matches() {
  const f = S.f;
  return order(inState().filter(c => {
    const p = c.prices.map(d => d[f.time]);
    return S.cities.includes(c.city) && f.types.includes(c.type) && (f.day ? fits(p[f.day - 1]) : f.max >= TOP || p.some(fits))
      && (c.rating || 0) >= f.rate && f.flags.every(k => FLAGS[k](c));
  }), f.sort);
}

// ---- Sorting ---- a sort is 'column:1' (up) or 'column:-1' (down); blanks always go last
const low = l => { const p = l.filter(x => x != null); return p.length ? Math.min(...p) : null; };
const KEYS = {
  rank: c => c.rank, name: c => c.name.toLowerCase(), city: c => c.city.toLowerCase(), rating: c => c.rating, price: c => low(c.prices.map(d => d[S.f.time])), book: c => booking(c).when,
  vote: c => ({ Yes: 3, Maybe: 2, No: 1 }[voteOf(c.name)] ?? null), votes: c => names(c.name, 'Yes').length * 1e4 + names(c.name, 'Maybe').length * 100 - names(c.name, 'No').length, from: c => from(c)[0]
};
const DOWN = ['rating', 'vote', 'votes']; // these start with the highest
const keyOf = k => KEYS[k] || (/^day\d+$/.test(k) && S.list.days[+k.slice(3)] ? c => c.prices[+k.slice(3)][S.f.time] : KEYS.rank);
function order(l, sort) {
  const [k, d] = sort.split(':'), key = keyOf(k);
  return l.map(c => [c, key(c)]).sort(([a, x], [b, y]) => (x == null) - (y == null) || (x == null || x === y ? 0 : (x < y ? -1 : 1) * d) || a.rank - b.rank).map(x => x[0]);
}
const sortHead = (k, t, now, cls = '') => { const [a, d] = now.split(':'), on = a === k; return `<th scope="col"${cls && ` class="${cls}"`}${on ? ` aria-sort="${d > 0 ? 'ascending' : 'descending'}"` : ''}><button type="button" class="sorter" data-act="sort" data-k="${k}">${t}<span aria-hidden="true">${on ? d > 0 ? '▲' : '▼' : '↕'}</span></button></th>`; };
const WORDS = { rank: ['Ranking', 'Ranking, last first'], name: ['Course, A to Z', 'Course, Z to A'], city: ['City, A to Z', 'City, Z to A'], rating: ['Rating, low to high', 'Rating, high to low'], price: ['Price, low to high', 'Price, high to low'], from: ['Price, low to high', 'Price, high to low'], book: ['Opens soonest', 'Opens latest'], vote: ['Your vote, no first', 'Your vote, yes first'], votes: ['Fewest votes', 'Most votes'] };
const sortWord = v => { const [k, d] = v.split(':'), i = d > 0 ? 0 : 1; return WORDS[k]?.[i] || `${S.list.days[+k.slice(3)]?.label} price, ${i ? 'high to low' : 'low to high'}`; };
const sortPick = (now, l) => `<label class="sortby">Sort by <select id="sort">${(l.includes(now) ? l : [...l, now]).map(v => `<option value="${v}"${v === now ? ' selected' : ''}>${esc(sortWord(v))}</option>`).join('')}</select></label>`;
const SORTS = ['rank:1', 'price:1', 'price:-1', 'rating:-1', 'book:1', 'name:1', 'city:1', 'vote:-1'], PICKSORTS = ['votes:-1', 'vote:-1', 'from:1', 'from:-1', 'book:1', 'name:1'];
const from = c => { const p = c.prices.map(d => d[0]).filter(x => x != null); if (p.length) return [Math.min(...p), 'morning']; const q = c.prices.flat().filter(x => x != null); return q.length ? [Math.min(...q), 'later'] : [null, '']; };

// ---- Screens ----
const buttons = c => `<div class="vote" role="group" aria-label="Your vote for ${esc(c.name)}">${VOTES.map(v => `<button type="button" data-act="vote" data-c="${esc(c.name)}" data-v="${v}" aria-pressed="${voteOf(c.name) === v}">${v}</button>`).join('')}</div>`;
const tally = c => VOTES.map(v => [v, names(c.name, v)]).filter(x => x[1].length).map(([v, n]) => `<div><b>${v}:</b> ${esc(n.join(', '))}</div>`).join('') || '<span class="soft">No votes yet</span>';
const views = {
  start() {
    const states = [...new Set(S.list.courses.map(c => c.state))].sort(), list = cityList(), all = S.cities.length === list.length, n = inState().filter(c => S.cities.includes(c.city)).length, k = S.src.kind;
    return `<main class="start"><div><h2 class="title">Where do you want to play?</h2>
<section><h2>Course list</h2><div class="file"><div><b>${esc(S.src.name)}</b><span class="soft">${S.list.courses.length} courses, ${k === 'sheet' ? 'from a Google Sheet' : k === 'file' ? 'from your Excel file' : 'made up, so you can try the app'}</span></div></div>
<div class="source"><label class="btn" tabindex="0" id="pick">Choose an Excel file<input type="file" id="file" accept=".xlsx" hidden></label><button type="button" class="btn" data-act="go" data-to="setup">${k === 'sheet' ? 'Change the Google Sheet' : 'Use a Google Sheet'}</button>${k === 'sample' ? '' : '<button type="button" class="btn" data-act="sample">Use the sample courses</button>'}</div>
${S.err ? `<p class="err" role="alert" style="margin-top:12px">${esc(S.err)}</p>` : ''}
<p class="note">${k === 'sheet' ? 'Votes are saved in the sheet, so everyone with the link sees them.' : (k === 'sample' ? 'Choose your own Excel file or Google Sheet to see real courses. ' : '') + 'Votes stay on this device. To vote as a group, use a Google Sheet.'}</p></section>
<section><h2>Plan a new trip</h2><ol class="steps"><li>Get the starter file, and fill in the city, state and dates.</li><li>Attach it to a chat with Claude, and ask it to build the workbook.</li><li>Choose the Excel file it makes here.</li></ol><div class="acts"><a class="btn" href="golf-trip-starter.xlsx" download="Golf Trip Starter.xlsx">Get the starter file</a><a class="btn" href="how-to.html">Read the directions</a></div></section>
<section><h2><label for="first">First day of the trip</label></h2><input type="date" id="first" value="${esc(S.first)}"><p class="note">Used to work out when each course opens for booking.</p></section></div>
<section class="panel"><label class="state"><b>State</b><select id="state" style="margin-top:6px">${states.map(s => `<option${s === S.state ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select></label>
<div class="row"><h2 style="margin:0">Cities</h2><button type="button" class="btn" data-act="allcities">${all ? 'Clear all' : 'Select all'}</button></div>
<div class="cities">${list.map(([c, x]) => `<button type="button" data-act="city" data-c="${esc(c)}" aria-pressed="${S.cities.includes(c)}">${esc(c)}<span>${x}</span></button>`).join('')}</div>
<div class="row"><p><span class="big">${n}</span> ${n === 1 ? 'course' : 'courses'} to go through</p><button type="button" class="btn go" data-act="go" data-to="list"${n ? '' : ' disabled'}>Show courses</button></div></section></main>`;
  },
  list() {
    const f = S.f, days = S.list.days, tick = (k, v) => `<label><input type="checkbox" data-tick="${k}" value="${esc(v)}"${(k === 'cities' ? S.cities : f[k]).includes(v) ? ' checked' : ''}>${esc(v)}</label>`;
    const seg = (k, l, name) => `<div class="seg" role="group" aria-label="${name}">${l.map((t, i) => `<button type="button" data-act="seg" data-k="${k}" data-i="${i}" aria-pressed="${f[k] === i}">${esc(t)}</button>`).join('')}</div>`;
    return `<main class="narrow"><details class="filters" id="filters"${wide.matches || S.open ? ' open' : ''}><summary>Filters</summary>
<fieldset><legend class="lab">Cities in ${esc(S.state)}</legend><div class="ticks">${cityList().map(c => tick('cities', c[0])).join('')}</div></fieldset>
<fieldset><legend class="lab">Course type</legend><div class="ticks">${['Public', 'Resort', 'Semi-private', 'Private'].map(t => tick('types', t)).join('')}</div></fieldset>
<fieldset><legend class="lab" id="cap">${cap()}</legend><input type="range" id="max" min="50" max="${TOP}" step="10" value="${f.max}" aria-labelledby="cap">${days.length > 1 ? seg('day', ['Any day', ...days.map(d => d.short)], 'Day') : ''}${seg('time', TIMES, 'Time of day')}</fieldset>
<fieldset><label class="lab" for="rate" style="display:block">Golfer rating</label><select id="rate">${[[0, 'Any rating'], [4, '4.0 and up'], [4.3, '4.3 and up'], [4.5, '4.5 and up']].map(([v, t]) => `<option value="${v}"${v === f.rate ? ' selected' : ''}>${t}</option>`).join('')}</select></fieldset>
<fieldset><legend class="lab">Must have</legend><div class="ticks one">${Object.keys(FLAGS).map(t => tick('flags', t)).join('')}</div></fieldset>
<button type="button" class="btn" data-act="reset">Clear filters</button></details><section class="found" id="found">${found()}</section></main>`;
  },
  review() {
    const l = matches(); if (!l.length) return `<main class="picks">${nothing()}</main>`;
    if (!l.some(c => c.name === S.at)) S.at = l[0].name;
    const i = l.findIndex(c => c.name === S.at), c = l[i], b = booking(c), days = S.list.days, link = (u, t) => `<a href="${esc(u)}" target="_blank" rel="noopener">${t}</a>`;
    const fact = (k, v) => v ? `<div><dt>${k}</dt><dd>${v}</dd></div>` : '', done = l.filter(x => voteOf(x.name)).length;
    return `<main class="review"><aside class="stack" aria-label="Courses"><h2>${done} of ${l.length} decided</h2>${sortPick(S.f.sort, SORTS)}${l.map(x => { const v = voteOf(x.name); return `<button type="button" data-act="open" data-c="${esc(x.name)}" class="v-${v}"${x === c ? ' aria-current="true"' : ''}><span>${esc(x.name)}</span><span>${v}</span></button>`; }).join('')}</aside>
<section class="course"><div class="row"><div><p class="soft">${i + 1} of ${l.length}</p><h2 class="title" tabindex="-1" id="course">${esc(c.name)}</h2><p class="soft">${esc(c.city)}, ${esc(c.state)}. ${esc(c.type)}.${c.rating ? ` Rated ${c.rating.toFixed(1)}${c.reviews ? ` by ${c.reviews.toLocaleString('en-US')} golfers` : ''}.` : ''}</p></div><p class="${b.cls}">${b.text}</p></div>
<div class="grid"><table><thead><tr><th scope="col">${c.live ? 'Price' : 'Estimate'}</th>${days.map(d => `<th scope="col">${esc(d.label)}</th>`).join('')}</tr></thead><tbody>${TIMES.map((t, k) => `<tr><th scope="row">${t}</th>${c.prices.map(p => `<td class="${fits(p[k]) ? '' : 'over'}">${money(p[k], c.live)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
${c.why ? `<p>${esc(c.why)}</p>` : ''}
<dl class="facts">${fact('Booking', esc(c.status) + (c.book ? `${c.status ? '<br>' : ''}${link(c.book, 'See tee times')}` : ''))}${fact('Phone', c.phone ? `<a href="tel:${esc(c.phone.replace(/[^\d+]/g, ''))}">${esc(c.phone)}</a>` : '')}${fact('Prepaid', esc(c.prepaid))}${fact('Cancellation', esc(c.cancel))}${fact('Course', [c.holes && c.holes + ' holes', c.par && 'par ' + c.par].filter(Boolean).join(', '))}${fact('Back tees', c.back ? c.back.toLocaleString('en-US') + ' yards' + (c.slope ? ', slope ' + c.slope : '') : '')}${fact('Middle tees', esc(c.mid))}${fact('Cart', esc(c.cart))}${fact('Address', c.address ? link('https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(c.name + ', ' + c.address), esc(c.address)) : '')}${fact('Links', [c.site && link(c.site, 'Website'), c.card && link(c.card, 'Scorecard')].filter(Boolean).join(', '))}${fact('Votes', tally(c))}</dl>
<div class="decide"><button type="button" class="btn" data-act="step" data-n="-1">Back</button>${buttons(c)}<button type="button" class="btn" data-act="step" data-n="1">Skip</button></div></section></main>`;
  },
  picks() {
    const l = order(ranked(), S.picksort), mine = l.filter(c => voteOf(c.name) === 'Yes'), sum = mine.reduce((t, c) => t + (from(c)[0] || 0), 0), g = golfers(), next = l.filter(c => names(c.name, 'Yes').length).map(c => [c, booking(c)]).sort((a, b) => a[1].when - b[1].when).slice(0, 5);
    return `<main class="picks"><div class="row"><div><h2 class="title">${S.src.kind === 'sheet' ? 'Group picks' : 'My picks'}</h2><p class="soft">${g.length ? `Votes from ${esc(g.join(', '))}` : 'Courses with a yes or maybe show up here.'}</p></div>
<div class="acts"><button type="button" class="btn" data-act="invite">Invite golfers</button><button type="button" class="btn" data-act="print"${l.length ? '' : ' disabled'}>Print</button><button type="button" class="btn go" data-act="excel"${l.length ? '' : ' disabled'}>Save to Excel</button></div></div>
${l.length ? `<div>${sortPick(S.picksort, PICKSORTS)}</div><table class="cards"><thead><tr>${sortHead('name', 'Course', S.picksort)}${sortHead('vote', 'Your vote', S.picksort)}${sortHead('votes', 'Everyone', S.picksort)}${sortHead('from', 'From', S.picksort, 'n')}${sortHead('book', 'Booking', S.picksort)}<th scope="col">Cancellation</th><th scope="col">Phone</th></tr></thead><tbody>${l.map(c => { const v = voteOf(c.name), b = booking(c), p = from(c); return `<tr><th scope="row" class="wide"><button type="button" class="name" data-act="see" data-c="${esc(c.name)}">${esc(c.name)}</button><div class="soft" style="font-weight:400">${esc(c.city)}</div></th><td><span class="lab2">Your vote</span>${v ? `<span class="chip v-${v}">${v}</span><button type="button" class="remove" data-act="remove" data-c="${esc(c.name)}" aria-label="Remove your vote for ${esc(c.name)}">Remove</button>` : '–'}</td><td class="mid tally"><span class="lab2">Everyone</span>${tally(c)}</td><td class="n"><span class="lab2">From</span><b>${money(p[0], c.live)}</b><div class="soft">${p[1]}</div></td><td class="mid"><span class="lab2">Booking</span><span class="${b.cls}">${b.text}</span></td><td class="wide"><span class="lab2">Cancellation</span>${esc(c.cancel) || '–'}</td><td class="wide">${c.phone ? `<a href="tel:${esc(c.phone.replace(/[^\d+]/g, ''))}" style="white-space:nowrap">${esc(c.phone)}</a>` : '–'}</td></tr>`; }).join('')}</tbody></table>
<div class="two"><section class="panel"><h2>Cost per golfer</h2>${mine.length ? `<p><span class="big">${mine.every(c => c.live) ? '' : '~'}$${Math.round(sum)}</span> for your ${mine.length} yes ${mine.length === 1 ? 'pick' : 'picks'}, at the lowest price shown</p>` : '<p>Vote yes on a course to see the cost.</p>'}</section>
<section class="panel"><h2>Next to book</h2>${next.length ? `<ul>${next.map(([c, b]) => `<li><b>${esc(c.name)}:</b> ${b.text.replace(/^O/, 'o').replace(/^S/, 's').replace(/^A/, 'a')}</li>`).join('')}</ul>` : '<p>Courses with a yes show up here.</p>'}</section></div>
<p class="note" style="margin:0">~ means an estimate, because that course isn’t selling your dates yet.</p>` : `<div class="empty"><h3>No picks yet</h3><p class="soft">Vote yes or maybe on a course and it lands here.</p><div class="acts"><button type="button" class="btn go" data-act="go" data-to="list">Show courses</button></div></div>`}</main>`;
  },
  setup() {
    return `<main class="setup"><div><h2 class="title">Use a Google Sheet</h2><p class="soft">You set this up once, in about five minutes. Your golfers only open a link.</p></div>
<section class="panel"><h2>1. Add the script to your sheet</h2><ol>
<li>On a computer, open your sheet in Google Sheets. It needs a tab named <b>Courses</b>. If you have an Excel file, upload it to Google Drive, open it with Google Sheets, and choose <b>File</b>, then <b>Save as Google Sheets</b>.</li>
<li>Choose <b>Extensions</b>, then <b>Apps Script</b>.</li>
<li>Delete what’s in the editor, paste the script, and click the save icon.<div class="acts" style="margin-top:8px"><button type="button" class="btn" data-act="copyscript">Copy the script</button><a class="btn" href="sheet-script.js" target="_blank" rel="noopener">Read it first</a></div></li></ol></section>
<section class="panel"><h2>2. Turn it on</h2><ol>
<li>Click <b>Deploy</b>, then <b>New deployment</b>. Click the gear and choose <b>Web app</b>.</li>
<li>Set <b>Execute as</b> to <b>Me</b>, and <b>Who has access</b> to <b>Anyone</b>.</li>
<li>Click <b>Deploy</b> and allow access. Google warns that it hasn’t checked the app, because the script is your own copy. Choose <b>Advanced</b>, then continue.</li>
<li>Copy the <b>Web app</b> link.</li></ol></section>
<section class="panel"><h2><label for="sheet">3. Paste the link here</label></h2><form class="link" id="sheetform"><input type="url" id="sheet" required autocomplete="off" placeholder="https://script.google.com/macros/s/…/exec"><button class="btn go">Connect</button></form><p class="err" id="sheeterr" role="alert"></p></section>
<p class="note" style="margin:0">Anyone with your invite link can see the course tabs and everyone’s votes, and can vote under any name. Your other tabs stay private. The script only writes to a tab named Votes, and your formulas and formatting aren’t touched.</p>
<div><button type="button" class="btn" data-act="go" data-to="start">Back</button></div></main>`;
  }
};
const cap = () => S.f.max >= TOP ? 'Any price' : `Price under $${S.f.max}`;
const nothing = () => '<div class="empty"><h3>No courses match</h3><p class="soft">Try a higher price, another day, or more cities.</p><div class="acts"><button type="button" class="btn" data-act="reset">Clear filters</button></div></div>';
function found() {
  const l = matches(), days = S.list.days, t = S.f.time, est = l.some(c => !c.live);
  return `<div class="row"><h2 class="title" aria-live="polite">${l.length} of ${inState().length} courses match</h2>${l.length ? `<div class="acts">${sortPick(S.f.sort, SORTS)}<button type="button" class="btn go" data-act="go" data-to="review">Go through them</button></div>` : ''}</div>${l.length ? `<table class="cards"><thead><tr>${sortHead('name', 'Course', S.f.sort)}${sortHead('city', 'City', S.f.sort)}${sortHead('rating', 'Rating', S.f.sort, 'n')}${days.map((d, i) => sortHead('day' + i, esc(d.label), S.f.sort, 'n')).join('')}${sortHead('book', 'Booking', S.f.sort)}${sortHead('vote', 'Want to play', S.f.sort)}</tr></thead><tbody>${l.map(c => { const b = booking(c); return `<tr class="${voteOf(c.name)}"><th scope="row" class="wide"><button type="button" class="name" data-act="see" data-c="${esc(c.name)}">${esc(c.name)}</button></th><td>${esc(c.city)}</td><td class="n"><span class="lab2">Rating</span>${c.rating ? c.rating.toFixed(1) : '–'}</td>${c.prices.map((p, i) => `<td class="n ${fits(p[t]) ? 'fits' : 'over'}"><span class="lab2">${esc(days[i].label)}</span>${money(p[t], c.live)}</td>`).join('')}<td style="order:-1"><span class="${b.cls}">${b.text}</span></td><td class="wide">${buttons(c)}</td></tr>`; }).join('')}</tbody></table>
<p class="note">${est ? '~ means an estimate, because that course isn’t selling your dates yet. ' : ''}Gray prices are over your limit. A dash means no price was listed.</p>` : nothing()}`;
}
const ranked = () => S.list.courses.map(c => [c, names(c.name, 'Yes').length, names(c.name, 'Maybe').length, names(c.name, 'No').length]).filter(x => x[1] + x[2]).sort((a, b) => b[1] - a[1] || b[2] - a[2] || a[3] - b[3] || a[0].rank - b[0].rank).map(x => x[0]);

const wide = matchMedia('(min-width: 1121px)');
function draw() {
  const a = document.activeElement, key = a && a !== document.body ? (a.id ? '#' + CSS.escape(a.id) : a.dataset?.act ? '[data-act="' + a.dataset.act + '"]' + ['c', 'v', 'to', 'k', 'i', 'n'].filter(k => a.dataset[k] !== undefined).map(k => `[data-${k}="${CSS.escape(a.dataset[k])}"]`).join('') : a.dataset?.tick ? `[data-tick="${a.dataset.tick}"][value="${CSS.escape(a.value)}"]` : '') : '';
  const stack = $('.stack')?.scrollTop, typed = $('#sheet')?.value;
  $('#view').innerHTML = views[S.view]();
  $('#steps').innerHTML = [['start', 'Location'], ['list', 'Narrow down'], ['review', 'Go through'], ['picks', 'Picks']].map(([k, t]) => `<button type="button" data-act="go" data-to="${k}"${k === S.view ? ' aria-current="page"' : ''}>${t}</button>`).join('');
  $('#who').innerHTML = S.me ? `Voting as <strong>${esc(S.me)}</strong>` : 'Add your name';
  if (stack) $('.stack') && ($('.stack').scrollTop = stack);
  if (typed) $('#sheet') && ($('#sheet').value = typed);
  if (key) $(key)?.focus({ preventScroll: true });
}
let script = ''; // fetched ahead, because Safari only lets a click copy what is already here
function go(v, push = true) {
  if (v === 'setup' && !script) fetch('sheet-script.js').then(r => r.ok ? r.text() : '').then(t => script = t).catch(() => {});
  S.view = views[v] ? v : 'start'; if (v !== 'setup') S.err = ''; draw(); scrollTo(0, 0);
  if (push) history.pushState({ v: S.view }, '', address());
}
const address = () => location.pathname + (S.src?.kind === 'sheet' ? '#sheet=' + S.src.id : '');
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

// ---- What the buttons do ----
const acts = {
  go: d => go(d.to), who: () => askName(), print: () => window.print(),
  city: d => { S.cities = S.cities.includes(d.c) ? S.cities.filter(x => x !== d.c) : [...S.cities, d.c]; save(); draw(); },
  allcities: () => { const l = cityList().map(c => c[0]); S.cities = S.cities.length === l.length ? [] : l; save(); draw(); },
  seg: d => { S.f[d.k] = +d.i; save(); draw(); },
  sort: d => { const now = S.view === 'picks' ? S.picksort : S.f.sort, [k, x] = now.split(':'), to = d.k + ':' + (k === d.k ? -x : DOWN.includes(d.k) ? -1 : 1); setSort(to); },
  reset: () => { S.f = { ...FILTERS, max: TOP, sort: S.f.sort }; S.cities = cityList().map(c => c[0]); save(); draw(); },
  vote: async d => {
    const l = matches(), i = l.findIndex(c => c.name === d.c), on = S.view === 'review';
    if (!await vote(d.c, d.v, !on) || !on) return;
    if (i + 1 < l.length) { S.at = l[i + 1].name; draw(); scrollTo(0, 0); } else { toast('That’s the last one. Here are the picks.'); go('picks'); }
  },
  remove: async d => { const ok = vote(d.c, '', false); toast(`Your vote for ${d.c} is removed.`); await ok; },
  open: d => { S.at = d.c; draw(); scrollTo(0, 0); },
  see: d => { const c = S.list.courses.find(x => x.name === d.c); if (!matches().includes(c)) { S.state = c.state; S.f = { ...FILTERS, max: TOP, sort: S.f.sort, types: [...new Set([...FILTERS.types, c.type])] }; S.cities = cityList().map(x => x[0]); save(); toast('Filters cleared to show this course.'); } S.at = d.c; go('review'); },
  step: d => { const l = matches(), i = l.findIndex(c => c.name === S.at); S.at = l[(i + +d.n + l.length) % l.length].name; draw(); scrollTo(0, 0); },
  sample: () => { openSample(); history.replaceState({ v: 'start' }, '', address()); draw(); },
  copyscript: () => script ? copy(script, 'Script copied. Paste it into Apps Script.') : toast('The script is still loading. Please try again.'),
  invite: async () => {
    if (S.src.kind !== 'sheet') { toast('To vote as a group, connect a Google Sheet first.', 5000); return go('setup'); }
    const url = location.origin + address();
    if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ title: 'Golf trip: vote on courses', url }); } catch { /* closed */ } } else copy(url, 'Invite link copied. Send it to your golfers.');
  },
  excel: () => {
    const g = golfers(), rows = [['Course', 'City', 'State', 'Yes', 'Maybe', 'No', ...g, 'Lowest price', 'Price basis', 'Booking', 'Prepaid?', 'Cancellation', 'Phone', 'Address'],
      ...order(ranked(), S.picksort).map(c => [c.name, c.city, c.state, ...VOTES.map(v => names(c.name, v).length), ...g.map(x => voteOf(c.name, x)), from(c)[0], c.basis, booking(c).text, c.prepaid, c.cancel, c.phone, c.address])];
    const a = document.createElement('a'); a.href = URL.createObjectURL(writeExcel('Picks', rows, [32, 16, 12, 7, 8, 7, ...g.map(() => 12), 12, 18, 16, 24, 40, 15, 42])); a.download = 'Golf trip picks.xlsx'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 9000);
  }
};
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b && !b.disabled) acts[b.dataset.act](b.dataset); });
document.addEventListener('keydown', e => { if (e.target.id === 'pick' && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); $('#file').click(); } });
document.addEventListener('input', e => { if (e.target.id === 'max') { S.f.max = +e.target.value; $('#cap').textContent = cap(); $('#found').innerHTML = found(); save(); } });
document.addEventListener('toggle', e => { if (e.target.id === 'filters') S.open = e.target.open; }, true);
document.addEventListener('change', async e => {
  const t = e.target, k = t.dataset.tick;
  if (k) { const l = k === 'cities' ? S.cities : S.f[k], n = t.checked ? [...l, t.value] : l.filter(x => x !== t.value); if (k === 'cities') S.cities = n; else S.f[k] = n; }
  else if (t.id === 'sort') return setSort(t.value);
  else if (t.id === 'rate') S.f.rate = +t.value;
  else if (t.id === 'first') S.first = t.value;
  else if (t.id === 'state') { S.state = t.value; S.cities = cityList().map(c => c[0]); }
  else if (t.id === 'file' && t.files[0]) {
    const f = t.files[0];
    try { const list = readList(await readExcel(await f.arrayBuffer()), f.name); openFileList(list, f.name); keep.set('file', { list, name: f.name }); history.replaceState({ v: 'start' }, '', address()); toast(`${list.courses.length} courses loaded.`); }
    catch (x) { S.err = /course|Excel/.test(x.message) ? x.message : 'That file couldn’t be read. Save it from Excel as .xlsx and try again.'; draw(); return; }
  } else return;
  save(); draw();
});
document.addEventListener('submit', async e => {
  if (e.target.id !== 'sheetform') return; e.preventDefault();
  const t = $('#sheet').value.trim(), id = sheetId(t), err = m => { const x = $('#sheeterr'); if (x) x.textContent = m; }, b = e.target.querySelector('button');
  if (!id) return err(/docs\.google\.com/.test(t) ? 'That’s the link to the sheet itself. Paste the Web app link from step 2, which starts with script.google.com and ends with /exec.' : 'That isn’t a Web app link. It starts with https://script.google.com and ends with /exec.');
  err(''); b.disabled = true; b.textContent = 'Connecting…';
  try { await openSheet(id); toast(`Connected to ${S.src.name}.`); go('start'); }
  catch (x) { err(/No courses/.test(x.message) ? x.message : 'The sheet didn’t answer. Check that Who has access is set to Anyone, then try again.'); b.disabled = false; b.textContent = 'Connect'; }
});
addEventListener('popstate', e => e.state && go(e.state.v, false));
addEventListener('hashchange', () => { const id = (location.hash.match(/sheet=([\w-]{20,200})/) || [])[1]; if (id && id !== S.src?.id) location.reload(); });
addEventListener('beforeprint', () => { if (S.view !== 'picks') go('picks'); });
wide.addEventListener('change', () => S.list && draw());
setInterval(refresh, 30000); document.addEventListener('visibilitychange', refresh);

// ---- Start: an invite link, then whatever was used last, then the sample courses ----
(async () => {
  const invited = (location.hash.match(/sheet=([\w-]{20,200})/) || [])[1], last = keep.get('src', {}), file = keep.get('file', null), id = invited || (last.kind === 'sheet' && last.id);
  let bad = '';
  try {
    if (id) try { await openSheet(id); } catch { bad = 'The trip’s Google Sheet didn’t answer, so these are sample courses. Reload the page to try again.'; }
    if (!S.list && last.kind === 'file' && file) openFileList(file.list, file.name);
    if (!S.list) { const was = keep.get('src', {}); openSample(); if (bad) keep.set('src', was); }
  } catch { $('#view').innerHTML = '<p class="loading">The course list didn’t load. Check your connection and reload the page.</p>'; return; }
  S.err = bad; draw(); history.replaceState({ v: 'start' }, '', bad && invited ? location.href : address());
  if (invited && !bad && !S.me) askName();
})();
