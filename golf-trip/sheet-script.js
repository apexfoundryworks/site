/**
 * Golf Trip Planner: lets the web app read this sheet's courses, and save the group's votes, notes, filters and day plan.
 * It writes to tabs of its own, which it adds when they are first needed:
 *   Golfers (each golfer's private link), Votes, Day plan, Drive times, Paid back, Price checks, Trip settings, and Saved filters.
 * When the owner adds a course in the app, it also adds one row at the bottom of each course tab.
 * It never changes the courses that are already there.
 * Keep the Golfers tab private: anyone with a golfer's link can vote as that golfer.
 * @OnlyCurrentDoc
 */
const TABS = ['Courses', 'Prices by day', 'Course details', 'Booking policies'];
const MORE = ['Scorecards']; // read too, if the sheet has it
const MINE = {
  'Golfers': ['Golfer', 'Link', 'Owner'],
  'Votes': ['Golfer', 'Course', 'Vote', 'Changed', 'Note'],
  'Day plan': ['Day', 'Time', 'Course', 'Cost', 'Booked', 'Paid by', 'Split between', 'Confirmation', 'Playing', 'Leave by'],
  'Drive times': ['Course', 'Minutes', 'Miles', 'Latitude', 'Longitude', 'From'],
  'Paid back': ['From', 'To', 'Amount'],
  'Price checks': ['Course', 'Checked'],
  'Trip settings': ['Setting', 'Value'],
  'Saved filters': ['Golfer', 'Name', 'Filters', 'My limits']
};
const STAY = 'Where you’re staying';
const SCRIPT = 1.8; // tells the app what this copy of the script can do

function doGet(e) {
  try {
    const p = (e && e.parameter) || {};
    const book = book_(e);
    const answer = state_(book, member_(book, p.key));
    return reply_(p.votes ? answer : list_(book, answer));
  } catch (err) { return fail_(err); }
}
function book_(e) { return SpreadsheetApp.getActiveSpreadsheet(); }
function list_(book, answer) {
  answer.title = book.getName();
  answer.tabs = {};
  TABS.concat(MORE).forEach(function (name) {
    const tab = book.getSheetByName(name);
    if (tab && tab.getLastRow()) answer.tabs[name] = readTab_(tab);
  });
  answer.drives = drives_(book);
  return answer;
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const ask = JSON.parse(e.postData.contents);
    if ('planner' in ask && typeof trips_ === 'function') return reply_(trips_(ask)); // only in the script that looks after many trips
    const book = book_(e);
    // Directions take a while, so they are looked up before the lock
    const routes = 'stay' in ask ? routes_(book, owner_(member_(book, ask.key)), ask.stay) : null;
    lock.waitLock(20000);
    if ('claim' in ask) return reply_(claim_(book, ask));
    const me = member_(book, ask.key);
    let lost = null;
    if (routes) saveRoutes_(book, routes);
    else if ('course' in ask) saveVote_(book, me, ask);
    else if ('set' in ask) saveFilters_(book, me, clean_(ask.set, 40) || no_('Give the filters a name.'), ask.filters, '');
    else if ('limits' in ask) saveFilters_(book, me, 'My limits', ask.limits, 'Yes');
    else if ('newCourse' in ask) { lost = addCourse_(book, owner_(me), ask.newCourse); if (ask.on) try { saveCheck_(book, me, ask.newCourse.course, ask.on); } catch (err) { /* the course is in, which is what matters */ } }
    else if ('plan' in ask) savePlan_(book, owner_(me), ask.plan);
    else if ('paidBack' in ask) savePaidBack_(book, owner_(me), ask.paidBack);
    else if ('checked' in ask) saveCheck_(book, owner_(me), ask.checked, ask.on);
    else if ('voteBy' in ask) saveVoteBy_(book, owner_(me), ask.voteBy);
    else if ('add' in ask) addGolfer_(book, owner_(me), ask);
    else if ('renew' in ask) renewGolfer_(book, owner_(me), ask);
    else if ('remove' in ask) removeGolfer_(book, owner_(me), ask.remove);
    else no_('That was not understood.');
    SpreadsheetApp.flush();
    const answer = state_(book, me);
    if (routes) { answer.drives = drives_(book); answer.left = routes.left; }
    if (lost) { list_(book, answer); answer.lost = lost; }
    return reply_(answer);
  } catch (err) {
    return fail_(err);
  } finally {
    lock.releaseLock();
  }
}

// ---- Golfers: each has a link that ends in a private key ----
function golfers_(book) {
  return rows_(book, 'Golfers').map(function (r, i) {
    return { row: i + 2, name: String(r[0]).trim(), link: String(r[1]).trim(), owner: /^yes$/i.test(String(r[2]).trim()) };
  }).filter(function (g) { return g.name; });
}
function member_(book, key) {
  const all = golfers_(book);
  if (!all.length) no_('This sheet isn’t set up yet. The trip owner connects it first.', 'new');
  const me = /^k[0-9a-f]{32}$/.test(String(key)) && all.find(function (g) { return g.link.slice(-38) === '&key=' + key; });
  return me || no_('This link doesn’t work any more. Ask the trip owner for your own link.', 'key');
}
function owner_(me) { return me.owner ? me : no_('Only the trip owner can change that.'); }
function name_(v) {
  const name = String(v || '').replace(/\s+/g, ' ').trim();
  // Letters first, so that a name can never be read as a formula
  if (!/^[\p{L}][\p{L}\p{M}\p{N} .'’-]{0,29}$/u.test(name)) no_('Please use a name that starts with a letter, up to 30 characters.');
  return name;
}
function link_(ask) {
  if (!/^https?:\/\/[\w.:\/-]{1,150}$/.test(String(ask.page)) || !/^[\w-]{20,200}(\.t[0-9a-f]{12})?$/.test(String(ask.id))) no_('That link was not understood.');
  return ask.page + '#sheet=' + ask.id + '&key=k' + Utilities.getUuid().replace(/-/g, '').toLowerCase();
}
// The first person to connect a new sheet is its owner
function claim_(book, ask) {
  if (golfers_(book).length) no_('This sheet already has an owner. Open your own link instead: it’s in the sheet’s Golfers tab.');
  const name = name_(ask.claim), link = link_(ask);
  if (!courses_(book).length) no_('No courses found. The sheet needs a tab named Courses, with a column headed “Course”.');
  put_(tab_(book, 'Golfers'), 2, [[name, link, 'Yes']]);
  SpreadsheetApp.flush();
  return { v: 2, key: link.slice(-33) };
}
function addGolfer_(book, me, ask) {
  const name = name_(ask.add), all = golfers_(book);
  if (all.some(function (g) { return same_(g.name, name); })) no_(name + ' is already on the list.');
  if (all.length >= 60) no_('That’s the most golfers one sheet can have.');
  const tab = tab_(book, 'Golfers');
  put_(tab, tab.getLastRow() + 1, [[name, link_(ask), '']]);
}
function find_(book, name) {
  return golfers_(book).find(function (g) { return same_(g.name, name); }) || no_('That golfer is no longer on the list.');
}
function renewGolfer_(book, me, ask) {
  const g = find_(book, ask.renew);
  put_(tab_(book, 'Golfers'), g.row, [[g.name, link_(ask), g.owner ? 'Yes' : '']]);
}
function removeGolfer_(book, me, name) {
  const g = find_(book, name);
  if (g.owner) no_('The trip owner can’t be removed.');
  tab_(book, 'Golfers').deleteRow(g.row);
}

// ---- Votes and notes: one row for each golfer and course ----
function saveVote_(book, me, ask) {
  const course = String(ask.course || '').trim();
  if ('vote' in ask && ['Yes', 'Maybe', 'No', ''].indexOf(ask.vote) < 0) no_('That vote was not understood.');
  if (!courses_(book).some(function (c) { return c.course === course; })) no_('That course is no longer in the sheet.');
  const rows = rows_(book, 'Votes');
  const at = rows.findIndex(function (r) { return same_(r[0], me.name) && String(r[1]) === course; });
  const vote = 'vote' in ask ? ask.vote : at < 0 ? '' : String(rows[at][2]);
  const note = 'note' in ask ? clean_(ask.note, 200) : at < 0 ? '' : String(rows[at][4]);
  if (at < 0 && !vote && !note) return;
  if (at < 0 && rows.length >= 5000) no_('The Votes tab is full.');
  put_(tab_(book, 'Votes'), (at < 0 ? rows.length : at) + 2, [[me.name, course, vote, new Date(), note]]);
}

// ---- Saved filters: each golfer's own, and one set as their limits, which the group sees. Without filters, the row goes ----
function saveFilters_(book, me, name, filters, limits) {
  const rows = rows_(book, 'Saved filters'), mine = rows.filter(function (r) { return same_(r[0], me.name); });
  const at = rows.findIndex(function (r) { return same_(r[0], me.name) && String(r[3]) === limits && (limits || same_(r[1], name)); });
  if (filters == null) { if (at >= 0) tab_(book, 'Saved filters').deleteRow(at + 2); return; }
  const text = typeof filters === 'object' && !Array.isArray(filters) ? JSON.stringify(filters) : '';
  if (!text || text.length > 4000) no_('Those filters were not understood.');
  if (at < 0 && mine.length >= 25) no_('That’s the most filters one golfer can save. Delete one first.');
  put_(tab_(book, 'Saved filters'), (at < 0 ? rows.length : at) + 2, [[me.name, name, text, limits]]);
}
function filters_(v) { try { return JSON.parse(v) || {}; } catch (err) { return {}; } }

// ---- The day plan: the owner's app sends all of it each time ----
function savePlan_(book, me, plan) {
  const known = courses_(book).map(function (c) { return c.course; });
  if (!Array.isArray(plan) || plan.length > 40) no_('That plan was not understood.');
  const was = rows_(book, 'Day plan');
  const rows = plan.map(function (r) {
    // An older copy of the app doesn't know the last three, so what's there stays
    if (r.length < 8) r = r.concat(['', '']).slice(0, 7).concat((was.find(function (x) { return String(x[0]) === String(r[0]) && String(x[2]) === String(r[2]); }) || []).slice(7));
    const day = String(r[0]), time = String(r[1] || ''), course = String(r[2]), cost = r[3] === '' || r[3] == null ? '' : Number(r[3]);
    if (!/^[\w][\w -]{0,19}$/.test(day) || !/^(\d\d:\d\d)?$/.test(time) || !(cost === '' || (cost >= 0 && cost < 100000))) no_('That plan was not understood.');
    if (known.indexOf(course) < 0) no_('That course is no longer in the sheet.');
    const payer = String(r[5] || ''), players = String(r[6] || '');
    const playing = String(r[8] || ''), leave = String(r[9] || '');
    if ((payer && !person_(payer)) || (players && !players.split(', ').every(person_)) || (playing && !playing.split(', ').every(person_)) || !/^(\d\d:\d\d)?$/.test(leave)) no_('That plan was not understood.');
    return [day, time, course, cost, r[4] ? 'Yes' : '', payer, payer ? players : '', clean_(r[7], 40), playing, leave];
  });
  const tab = tab_(book, 'Day plan');
  if (tab.getLastRow() > 1) tab.getRange(2, 1, tab.getLastRow() - 1, MINE['Day plan'].length).clearContent();
  if (rows.length) put_(tab, 2, rows);
}
function person_(v) { return /^\p{L}[\p{L}\p{M}\p{N} .'’-]{0,29}$/u.test(v); }

// ---- Money one golfer has paid back to another: the owner's app sends the whole list ----
function savePaidBack_(book, me, list) {
  if (!Array.isArray(list) || list.length > 500) no_('That was not understood.');
  const rows = list.map(function (r) {
    const from = String(r[0]), to = String(r[1]), amount = Number(r[2]);
    if (!person_(from) || !person_(to) || same_(from, to) || !(amount > 0 && amount < 1000000)) no_('That was not understood.');
    return [from, to, amount];
  });
  const tab = tab_(book, 'Paid back');
  if (tab.getLastRow() > 1) tab.getRange(2, 1, tab.getLastRow() - 1, 3).clearContent();
  if (rows.length) put_(tab, 2, rows);
}

// ---- The day a course's price was last checked, and the day votes are due ----
function date_(v) { return /^20\d\d-[01]\d-[0-3]\d$/.test(String(v)) ? String(v) : no_('That date was not understood.'); }
function saveCheck_(book, me, name, on) {
  const course = clean_(name, 80), day = date_(on);
  if (!courses_(book).some(function (c) { return c.course === course; })) no_('That course is no longer in the sheet.');
  keep_(book, 'Price checks', course, day);
}
function saveVoteBy_(book, me, on) { keep_(book, 'Trip settings', 'Vote by', on === '' ? '' : date_(on)); }
function keep_(book, name, what, value) {
  const rows = rows_(book, name), at = rows.findIndex(function (r) { return String(r[0]) === what; });
  put_(tab_(book, name), (at < 0 ? rows.length : at) + 2, [[what, value]]);
}
// Dates are saved as text, but someone may have typed one over
function day_(v) { return v instanceof Date ? Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd') : /^20\d\d-\d\d-\d\d$/.test(String(v)) ? String(v) : ''; }

// ---- A new course: one row at the bottom of each course tab ----
function course_(v) {
  const c = v && typeof v === 'object' ? v : {}, text = function (x, most) { return clean_(x, most); };
  const number = function (x, most, what) {
    if (x === '' || x == null) return '';
    const n = Number(x);
    if (!(n >= 0 && n <= most)) no_('Check the ' + what + '.');
    return n;
  };
  const three = function (l) { return [0, 1, 2].map(function (t) { return number(Array.isArray(l) ? l[t] : '', 9999, 'prices'); }); };
  const o = {
    course: text(c.course, 80), city: text(c.city, 60), state: text(c.state, 40), address: text(c.address, 150), phone: text(c.phone, 30), website: text(c.website, 300),
    access: text(c.access, 20), prepaid: text(c.prepaid, 100), cancellation: text(c.cancellation, 200), why: text(c.why, 200),
    out: number(c.out, 730, 'days ahead'), rating: number(c.rating, 5, 'rating'), holes: number(c.holes, 99, 'holes'), par: number(c.par, 200, 'par'),
    live: !!c.live, prices: three(c.prices), days: {}
  };
  if (!/\p{L}/u.test(o.course) || !o.city) no_('Add the course’s name and city.');
  if (o.website && !/^(https?:\/\/)?[\w-]+(\.[\w-]+)+([\/?#][^\s"<>]*)?$/i.test(o.website)) no_('Check the website.');
  Object.keys(c.days || {}).slice(0, 31).forEach(function (d) { o.days[d.toLowerCase()] = three(c.days[d]); });
  const days = Object.keys(o.days);
  o.low = !o.live || !days.length ? o.prices : [0, 1, 2].map(function (t) {
    const l = days.map(function (d) { return o.days[d][t]; }).filter(function (p) { return p !== ''; });
    return l.length ? Math.min.apply(null, l) : '';
  });
  return o;
}
// What goes under a heading, as [which fact, value]. Headings the app doesn't know are left blank
function fact_(tab, h, c, rank) {
  const time = /morning/.test(h) ? 0 : /noon/.test(h) ? 1 : /after/.test(h) ? 2 : -1;
  if (tab === 'Prices by day' && time >= 0) {
    if (/^estimate/.test(h)) return ['estimate', c.live ? '' : c.prices[time]];
    const d = /^(mon|tue|wed|thu|fri|sat|sun)[a-z]*\.? (\d{1,2}) /.exec(h);
    return d ? ['price', c.live && c.days[d[1] + ' ' + d[2]] ? c.days[d[1] + ' ' + d[2]][time] : ''] : null;
  }
  if (tab === 'Courses') {
    if (h === 'rank') return ['rank', rank];
    if (/^from\b/.test(h) && time >= 0) return ['price', c.low[time]];
    if (h === 'price' || h === 'cost') return ['price', c.low[0]];
    if (/^booking status/.test(h)) return ['status', c.live ? 'Open now' : ''];
  }
  if (h === 'price basis') return ['basis', c.live ? 'Live, your dates' : 'Estimate'];
  if (h === 'golfer rating') return ['rating', c.rating];
  if (h === 'days out to book') return ['out', c.out];
  if (h === 'type') return ['access', c.access];
  if (/^prepaid/.test(h)) return ['prepaid', c.prepaid];
  if (/^why/.test(h)) return ['why', c.why];
  return ['course', 'city', 'state', 'address', 'phone', 'website', 'access', 'rating', 'holes', 'par', 'cancellation'].indexOf(h) < 0 ? null : [h, c[h]];
}
function addCourse_(book, me, v) {
  const c = course_(v), all = courses_(book);
  if (all.some(function (x) { return norm_(x.course) === norm_(c.course); })) no_(c.course + ' is already on the list.');
  if (all.length >= 500) no_('That’s the most courses one sheet can have.');
  const tables = [];
  TABS.forEach(function (name) {
    const tab = book.getSheetByName(name);
    if (!tab || !tab.getLastRow()) return;
    const rows = tab.getDataRange().getValues(), top = heading_(rows);
    if (top < 0) return;
    const heads = rows[top].map(norm_), at = heads.indexOf('course');
    let last = top;
    rows.forEach(function (r, i) { if (i > top && String(r[at]).trim()) last = i; });
    tables.push({ name: name, tab: tab, top: top + 1, last: last + 1, width: heads.length, heads: heads, broken: broken_(rows, top + 1, last + 1) });
  });
  // The same place on every tab, because formulas may point to the same row on another tab
  const place = Math.max.apply(null, tables.map(function (t) { return t.last - t.top; })) + 1;
  const main = tables[0], ranks = main.heads.indexOf('rank') < 0 || main.last === main.top ? [] : main.tab.getRange(main.top + 1, main.heads.indexOf('rank') + 1, main.last - main.top, 1).getValues().map(function (r) { return Number(r[0]) || 0; });
  const rank = Math.max.apply(null, ranks.concat(all.length)) + 1;
  const undo = [], linked = [], kept = {};
  try {
    tables.forEach(function (t) {
      const tab = t.tab, row = t.top + place, more = row - tab.getMaxRows();
      if (more > 0) tab.insertRowsAfter(tab.getMaxRows(), more);
      const full = tab.getRange(row, 1, 1, t.width).getValues()[0].some(function (x) { return x !== ''; });
      if (full) tab.insertRowsBefore(row, 1); // something is written under the list, so it moves down
      undo.push(function () { if (full) tab.deleteRow(row); else tab.getRange(row, 1, 1, t.width).clearContent(); });
      const above = t.last > t.top ? tab.getRange(t.last, 1, 1, t.width) : null, formulas = above ? above.getFormulas()[0] : [];
      if (above) above.copyTo(tab.getRange(row, 1, 1, t.width), SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
      t.heads.forEach(function (h, i) {
        const f = h && t.heads.indexOf(h) === i && fact_(t.name, h, c, rank);
        if (!f) return;
        kept[f[0]] = true;
        const cell = tab.getRange(row, i + 1), copy = points_(formulas[i]) && f[0] !== 'rank' && (f[0] !== 'status' || (!c.live && c.out !== ''));
        if (copy) {
          tab.getRange(t.last, i + 1).copyTo(cell, SpreadsheetApp.CopyPasteType.PASTE_FORMULA, false);
          linked.push({ cell: cell, fact: f[0], value: f[1] });
        } else if (f[1] !== '') write_(cell, f[1]);
      });
    });
    // A copied formula stays only if it gives the right answer. Otherwise the fact itself goes in
    for (let left = linked, bad = linked; bad.length;) {
      SpreadsheetApp.flush();
      bad = left.filter(function (x) {
        const got = x.cell.getValue();
        if (x.fact === 'status') return got === '' || error_(got);
        return typeof x.value === 'number' ? got === '' || !(Math.abs(Number(got) - x.value) < 0.005) : String(got).trim() !== x.value;
      });
      bad.forEach(function (x) { x.cell.clearContent(); if (x.value !== '') write_(x.cell, x.value); });
      left = left.filter(function (x) { return bad.indexOf(x) < 0; });
    }
    SpreadsheetApp.flush();
    tables.forEach(function (t) {
      if (broken_(t.tab.getDataRange().getValues(), t.top, t.last) > t.broken) no_('A formula in your ' + t.name + ' tab is in the way, so nothing was added. Add this course in the sheet instead. Help has the steps.');
    });
  } catch (err) {
    undo.forEach(function (back) { back(); });
    SpreadsheetApp.flush();
    throw err;
  }
  // Facts that no tab has a column for
  return ['city', 'state', 'address', 'phone', 'website', 'access', 'rating', 'holes', 'par', 'out', 'prepaid', 'cancellation', 'why'].filter(function (k) { return c[k] !== '' && !kept[k]; })
    .concat(c.low.join('') !== '' && !kept.price ? ['price'] : []);
}
function write_(cell, v) { if (typeof v === 'string') cell.setNumberFormat('@'); cell.setValue(v); }
// A formula that reads other cells in its own row, not one that is only a link
function points_(f) { return !!f && /(^|[^A-Z0-9$])\$?[A-Z]{1,3}\d/i.test(f.replace(/"[^"]*"/g, '')); }
function error_(v) { return /^#(REF|N\/A|NAME|VALUE|DIV|NUM|NULL|ERROR)/.test(String(v)); }
function broken_(rows, from, to) { return rows.slice(from, to).reduce(function (n, r) { return n + r.filter(error_).length; }, 0); }
function norm_(v) { return String(v).toLowerCase().replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim(); }

// ---- Drive times, from Google Maps, a few courses at a time ----
function routes_(book, me, where) {
  const stay = clean_(where, 150), have = drives_(book), fresh = !have || have.stay.address !== stay, rows = [];
  if (!stay) return { stay: '', fresh: true, rows: rows, left: 0 };
  const todo = courses_(book).filter(function (c) { return fresh || !(c.course in have.to); });
  let home = null;
  todo.slice(0, 10).forEach(function (c) {
    let d;
    try { d = Maps.newDirectionFinder().setOrigin(stay).setDestination(c.address || [c.course, c.city, c.state].filter(String).join(', ')).getDirections(); }
    catch (err) { no_('Google Maps didn’t answer. It allows about 1,000 lookups a day, so try again later.'); }
    const spots = d.geocoded_waypoints || [], leg = d.routes && d.routes[0] && d.routes[0].legs[0];
    if (!leg && fresh && (!spots[0] || spots[0].geocoder_status !== 'OK')) no_('Google Maps couldn’t find that address. Add the city and state.');
    if (leg && !home) home = leg.start_location;
    rows.push(leg ? [c.course, Math.round(leg.duration.value / 60), Math.round(leg.distance.value / 160.9344) / 10, leg.end_location.lat, leg.end_location.lng, stay] : [c.course, '', '', '', '', stay]);
  });
  return { stay: stay, fresh: fresh, home: home, rows: rows, left: Math.max(0, todo.length - 10) };
}
function saveRoutes_(book, r) {
  const tab = tab_(book, 'Drive times');
  if (r.fresh && tab.getLastRow() > 1) tab.getRange(2, 1, tab.getLastRow() - 1, 6).clearContent();
  if (!r.stay) return;
  const rows = r.fresh ? [[STAY, '', '', r.home ? r.home.lat : '', r.home ? r.home.lng : '', r.stay]].concat(r.rows) : r.rows;
  if (rows.length) put_(tab, tab.getLastRow() + 1, rows);
}
function drives_(book) {
  const rows = rows_(book, 'Drive times'), home = rows.find(function (r) { return r[0] === STAY; });
  if (!home) return null;
  const to = {}, n = function (v) { return v === '' ? null : Number(v); };
  rows.forEach(function (r) { if (r[0] && r[0] !== STAY) to[r[0]] = [n(r[1]), n(r[2]), n(r[3]), n(r[4])]; });
  return { stay: { address: String(home[5]), lat: n(home[3]), lng: n(home[4]) }, to: to };
}

// ---- What the app gets back. Links go only to the owner ----
function state_(book, me) {
  const all = golfers_(book), names = {}, saved = rows_(book, 'Saved filters');
  all.forEach(function (g) { names[g.name.toLowerCase()] = g.name; });
  return {
    v: 2,
    script: SCRIPT,
    many: typeof trips_ === 'function', // one script for many trips, or one inside its own sheet
    me: { name: me.name, owner: me.owner },
    golfers: all.map(function (g) { return me.owner ? [g.name, g.owner, g.link] : [g.name, g.owner]; }),
    votes: rows_(book, 'Votes').map(function (r) { return [names[String(r[0]).trim().toLowerCase()], String(r[1]), String(r[2]), String(r[4])]; })
      .filter(function (r) { return r[0] && r[1] && (r[2] || r[3]); }),
    plan: rows_(book, 'Day plan').map(function (r) { return [String(r[0]), String(r[1]), String(r[2]), r[3] === '' ? '' : Number(r[3]), r[4] === 'Yes', String(r[5]), String(r[6]), String(r[7]), String(r[8]), String(r[9])]; })
      .filter(function (r) { return r[0] && r[2]; }),
    paidBack: rows_(book, 'Paid back').map(function (r) { return [String(r[0]), String(r[1]), Number(r[2])]; }).filter(function (r) { return r[0] && r[1] && r[2] > 0; }),
    checks: rows_(book, 'Price checks').map(function (r) { return [String(r[0]), day_(r[1])]; }).filter(function (r) { return r[0] && r[1]; }),
    voteBy: rows_(book, 'Trip settings').reduce(function (v, r) { return same_(r[0], 'Vote by') ? day_(r[1]) : v; }, ''),
    sets: saved.filter(function (r) { return same_(r[0], me.name) && String(r[3]) !== 'Yes'; }).map(function (r) { return [String(r[1]), filters_(r[2])]; }),
    limits: saved.filter(function (r) { return String(r[3]) === 'Yes' && names[String(r[0]).trim().toLowerCase()]; }).map(function (r) { return [names[String(r[0]).trim().toLowerCase()], filters_(r[2])]; })
  };
}

// ---- Tabs ----
function mine_(tab, name) {
  const top = tab.getRange(1, 1, 1, MINE[name].length).getValues()[0];
  return same_(top[0], MINE[name][0]) && top.every(function (v, i) { return v === '' || same_(v, MINE[name][i]); });
}
function rows_(book, name) {
  const tab = book.getSheetByName(name);
  return tab && tab.getLastRow() > 1 && mine_(tab, name) ? tab.getRange(2, 1, tab.getLastRow() - 1, MINE[name].length).getValues() : [];
}
function tab_(book, name) {
  let tab = book.getSheetByName(name);
  if (tab && tab.getLastRow() && !mine_(tab, name)) no_('Your sheet already has a tab named ' + name + ' that the app didn’t make. Rename that tab, then try again.');
  if (!tab) tab = book.insertSheet(name, book.getNumSheets());
  tab.getRange(1, 1, 1, MINE[name].length).setValues([MINE[name]]).setFontWeight('bold');
  tab.setFrozenRows(1);
  return tab;
}
// Everything but numbers and dates is saved as plain text, so Sheets never turns a note or a time into something else
function put_(tab, row, rows) {
  const need = row + rows.length - 1 - tab.getMaxRows();
  if (need > 0) tab.insertRowsAfter(tab.getMaxRows(), need);
  tab.getRange(row, 1, rows.length, rows[0].length).setNumberFormats(rows.map(function (r) {
    return r.map(function (v) { return v instanceof Date ? 'yyyy-mm-dd h:mm' : typeof v === 'number' ? '0.######' : '@'; });
  })).setValues(rows);
}
function clean_(v, most) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s=+\-@']+/, '').trim().slice(0, most);
}
function same_(a, b) { return String(a).trim().toLowerCase() === String(b).trim().toLowerCase(); }

// Every course, with its address when Course details has one
function courses_(book) {
  const where = {};
  table_(book, 'Course details').forEach(function (r) { where[r.course.toLowerCase()] = r.address || ''; });
  return table_(book, 'Courses').map(function (r) {
    return { course: r.course, city: r.city || '', state: r.state || '', address: r.address || where[r.course.toLowerCase()] || '' };
  });
}
function heading_(rows) { return rows.slice(0, 15).findIndex(function (r) { return r.some(function (v) { return same_(v, 'Course'); }); }); }
function table_(book, name) {
  const tab = book.getSheetByName(name);
  if (!tab || !tab.getLastRow()) return [];
  const rows = tab.getDataRange().getValues();
  const top = heading_(rows);
  if (top < 0) return [];
  const heads = rows[top].map(function (v) { return String(v).trim().toLowerCase(); });
  return rows.slice(top + 1).map(function (r) {
    const o = {};
    heads.forEach(function (h, i) { if (h && !(h in o)) o[h] = String(r[i]).trim(); });
    return o;
  }).filter(function (o) { return o.course; });
}

// Each cell is its value, or [value, link] when it is a link
function readTab_(tab) {
  const range = tab.getDataRange();
  const links = range.getRichTextValues();
  const formulas = range.getFormulas();
  return range.getValues().map(function (row, r) {
    return row.map(function (v, c) {
      const typed = /^=HYPERLINK\("([^"]+)"/i.exec(formulas[r][c]);
      const url = typed ? typed[1] : links[r][c] && links[r][c].getLinkUrl();
      const value = v instanceof Date ? Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd') : v;
      return url ? [value, url] : value;
    });
  });
}

// ---- Answers ----
function no_(message, code) { throw { told: message, code: code || '' }; }
function fail_(err) { return reply_(err && err.told ? { v: 2, error: err.told, code: err.code } : { v: 2, error: 'The sheet was busy. Please try again.' }); }
function reply_(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}
