/**
 * Golf Trip Planner: lets the web app read this sheet's courses, and save the group's votes, notes and day plan.
 * It only ever writes to four tabs of its own, which it adds when they are first needed:
 *   Golfers (each golfer's private link), Votes, Day plan, and Drive times.
 * Keep the Golfers tab private: anyone with a golfer's link can vote as that golfer.
 * @OnlyCurrentDoc
 */
const TABS = ['Courses', 'Prices by day', 'Course details', 'Booking policies'];
const MINE = {
  'Golfers': ['Golfer', 'Link', 'Owner'],
  'Votes': ['Golfer', 'Course', 'Vote', 'Changed', 'Note'],
  'Day plan': ['Day', 'Time', 'Course', 'Cost', 'Booked'],
  'Drive times': ['Course', 'Minutes', 'Miles', 'Latitude', 'Longitude', 'From']
};
const STAY = 'Where you’re staying';

function doGet(e) {
  try {
    const p = (e && e.parameter) || {};
    const book = SpreadsheetApp.getActiveSpreadsheet();
    const answer = state_(book, member_(book, p.key));
    if (!p.votes) {
      answer.title = book.getName();
      answer.tabs = {};
      TABS.forEach(function (name) {
        const tab = book.getSheetByName(name);
        if (tab && tab.getLastRow()) answer.tabs[name] = readTab_(tab);
      });
      answer.drives = drives_(book);
    }
    return reply_(answer);
  } catch (err) { return fail_(err); }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const ask = JSON.parse(e.postData.contents);
    const book = SpreadsheetApp.getActiveSpreadsheet();
    // Directions take a while, so they are looked up before the lock
    const routes = 'stay' in ask ? routes_(book, owner_(member_(book, ask.key)), ask.stay) : null;
    lock.waitLock(20000);
    if ('claim' in ask) return reply_(claim_(book, ask));
    const me = member_(book, ask.key);
    if (routes) saveRoutes_(book, routes);
    else if ('course' in ask) saveVote_(book, me, ask);
    else if ('plan' in ask) savePlan_(book, owner_(me), ask.plan);
    else if ('add' in ask) addGolfer_(book, owner_(me), ask);
    else if ('renew' in ask) renewGolfer_(book, owner_(me), ask);
    else if ('remove' in ask) removeGolfer_(book, owner_(me), ask.remove);
    else no_('That was not understood.');
    SpreadsheetApp.flush();
    const answer = state_(book, me);
    if (routes) { answer.drives = drives_(book); answer.left = routes.left; }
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
  if (!/^https?:\/\/[\w.:\/-]{1,150}$/.test(String(ask.page)) || !/^[\w-]{20,200}$/.test(String(ask.id))) no_('That link was not understood.');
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

// ---- The day plan: the owner's app sends all of it each time ----
function savePlan_(book, me, plan) {
  const known = courses_(book).map(function (c) { return c.course; });
  if (!Array.isArray(plan) || plan.length > 40) no_('That plan was not understood.');
  const rows = plan.map(function (r) {
    const day = String(r[0]), time = String(r[1] || ''), course = String(r[2]), cost = r[3] === '' || r[3] == null ? '' : Number(r[3]);
    if (!/^[\w][\w -]{0,19}$/.test(day) || !/^(\d\d:\d\d)?$/.test(time) || !(cost === '' || (cost >= 0 && cost < 100000))) no_('That plan was not understood.');
    if (known.indexOf(course) < 0) no_('That course is no longer in the sheet.');
    return [day, time, course, cost, r[4] ? 'Yes' : ''];
  });
  const tab = tab_(book, 'Day plan');
  if (tab.getLastRow() > 1) tab.getRange(2, 1, tab.getLastRow() - 1, 5).clearContent();
  if (rows.length) put_(tab, 2, rows);
}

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
  const all = golfers_(book), names = {};
  all.forEach(function (g) { names[g.name.toLowerCase()] = g.name; });
  return {
    v: 2,
    me: { name: me.name, owner: me.owner },
    golfers: all.map(function (g) { return me.owner ? [g.name, g.owner, g.link] : [g.name, g.owner]; }),
    votes: rows_(book, 'Votes').map(function (r) { return [names[String(r[0]).trim().toLowerCase()], String(r[1]), String(r[2]), String(r[4])]; })
      .filter(function (r) { return r[0] && r[1] && (r[2] || r[3]); }),
    plan: rows_(book, 'Day plan').map(function (r) { return [String(r[0]), String(r[1]), String(r[2]), r[3] === '' ? '' : Number(r[3]), r[4] === 'Yes']; })
      .filter(function (r) { return r[0] && r[2]; })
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
function table_(book, name) {
  const tab = book.getSheetByName(name);
  if (!tab || !tab.getLastRow()) return [];
  const rows = tab.getDataRange().getValues();
  const top = rows.slice(0, 15).findIndex(function (r) { return r.some(function (v) { return same_(v, 'Course'); }); });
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
