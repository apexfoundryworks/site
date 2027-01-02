
// ==== One script for every trip ====
// This part goes after sheet-script.js, in an Apps Script project of its own. It makes a new Google Sheet for each trip,
// so it needs access to Google Sheets in this account. It only opens the sheets it made.
//   trips_   the planner's side: setting up once, and making a trip
//   book_    finds the sheet for the trip a link belongs to
function store_() { return PropertiesService.getScriptProperties(); }
function book_(e) {
  const trip = String((e && e.parameter && e.parameter.trip) || ''), id = /^t[0-9a-f]{12}$/.test(trip) ? store_().getProperty(trip) : '';
  return id && id.indexOf('making') !== 0 ? SpreadsheetApp.openById(id) : no_('That trip wasn’t found. Check the link with the trip owner.', 'trip');
}
function trips_(ask) {
  const lock = LockService.getScriptLock(), store = store_(), locked = function (work) { lock.waitLock(20000); try { return work(); } finally { lock.releaseLock(); } };
  if (ask.planner === 'new') return locked(function () { return first_(store, ask); });
  if (!/^p[0-9a-f]{32}$/.test(String(ask.planner)) || ask.planner !== store.getProperty('planner')) no_('Only the trip planner can do that. Open the planner link from the sheet named My golf trips list.', 'planner');
  if (!ask.newTrip) return { v: 2, script: SCRIPT, many: true };
  const o = trip_(ask);
  // The same trip asked for twice, because an answer got lost on the way, is still one sheet
  const was = locked(function () {
    const id = String(store.getProperty(ask.trip) || ''); if (id && id.indexOf('making') !== 0) return id;
    if (id && Date.now() - Number(id.slice(7)) < 360000) no_('The sheet is still being made. Try again in a minute.', 'wait');
    if (!ask.again && !id && named_(store, o.name)) no_('You already have a trip with that name.', 'twin');
    store.setProperty(ask.trip, 'making ' + Date.now()); return '';
  });
  if (was) { const book = SpreadsheetApp.openById(was), me = golfers_(book).find(function (g) { return g.owner; }); return { v: 2, key: me.link.slice(-33), url: book.getUrl() }; }
  try {
    const book = SpreadsheetApp.create(o.name); fillTrip_(book, o.tabs);
    const got = claim_(book, { claim: o.owner, page: ask.page, id: ask.id });
    store.setProperty(ask.trip, book.getId()); got.url = book.getUrl();
    try { locked(function () { const tab = SpreadsheetApp.openById(store.getProperty('index')).getSheetByName('My trips'); put_(tab, tab.getLastRow() + 1, [[o.name, new Date(), got.url]]); }); } catch (err) { /* only the list of trips, and the trip is made */ }
    return got;
  } catch (err) { store.deleteProperty(ask.trip); throw err; }
}
// The first person to connect this script is its planner. Their key is also kept in a sheet named My golf trips list, in case they change devices
function first_(store, ask) {
  if (store.getProperty('planner')) no_('This script is set up already. In Google Drive, open the sheet named My golf trips list, and open the planner link in it on this device.', 'planner');
  if (!/^https?:\/\/[\w.:\/-]{1,150}$/.test(String(ask.page)) || !/^[\w-]{20,200}$/.test(String(ask.id))) no_('That link was not understood.');
  const key = 'p' + Utilities.getUuid().replace(/-/g, '').toLowerCase(), book = SpreadsheetApp.create('My golf trips list'), tab = book.insertSheet('My trips', 1);
  book.deleteSheet(book.getSheets()[0]);
  put_(tab, 1, [['Planner link', ask.page + '#planner=' + ask.id + '&key=' + key, 'Keep this private. It starts new trips.'], ['', '', ''], ['Trip', 'Made', 'Google Sheet']]);
  store.setProperties({ planner: key, index: book.getId() });
  return { v: 2, planner: key, url: book.getUrl() };
}
// Is a trip with this name in the list already?
function named_(store, name) {
  const same = function (s) { return String(s).replace(/\s+/g, ' ').trim().toLowerCase(); };
  try { return SpreadsheetApp.openById(store.getProperty('index')).getSheetByName('My trips').getDataRange().getValues().slice(3).some(function (r) { return same(r[0]) === same(name); }); } catch (err) { return false; } // the list was moved or deleted
}
// Checks what the app sent before anything is made
function trip_(ask) {
  const t = ask.newTrip, name = clean_(t.name, 60) || no_('Give the trip a name.'), owner = name_(t.owner), tabs = {}, names = Object.keys(t.tabs || {});
  if (!/^t[0-9a-f]{12}$/.test(String(ask.trip)) || String(ask.id).slice(-14) !== '.' + ask.trip) no_('That trip was not understood.');
  link_(ask);
  if (names.length > 15) no_('That file has too many tabs.');
  names.filter(function (n) { return !MINE[n]; }).forEach(function (n) {
    const rows = t.tabs[n]; if (!Array.isArray(rows) || rows.length > 3000 || rows.some(function (r) { return !Array.isArray(r) || r.length > 120; })) no_('The ' + clean_(n, 40) + ' tab is too big.');
    if (rows.length) tabs[clean_(n, 90)] = rows;
  });
  const top = tabs.Courses ? heading_(tabs.Courses.map(function (r) { return r.map(shown_); })) : -1;
  if (top < 0 || tabs.Courses.length < top + 2) no_('No courses found. The file needs a tab named Courses, with a column headed “Course”.');
  return { name: name, owner: owner, tabs: tabs };
}
// A cell is a value, [words, link], or { f: formula, v: what it showed in the file }
function shown_(c) { return c == null ? '' : Array.isArray(c) ? c[0] : typeof c === 'object' ? c.v : c; }
function fillTrip_(book, tabs) {
  const blank = book.getSheets()[0], made = Object.keys(tabs).map(function (n, i) { return { rows: tabs[n], tab: book.insertSheet(n, i + 1) }; });
  book.deleteSheet(blank);
  let check = [];
  made.forEach(function (m, i) {
    const wide = Math.max.apply(null, m.rows.map(function (r) { return r.length; }).concat(1)), tab = m.tab, high = m.rows.length, types = [];
    if (wide > tab.getMaxColumns()) tab.insertColumnsAfter(tab.getMaxColumns(), wide - tab.getMaxColumns());
    if (high > tab.getMaxRows()) tab.insertRowsAfter(tab.getMaxRows(), high - tab.getMaxRows());
    const values = m.rows.map(function (r, y) { const kinds = []; types.push(kinds); return Array.from({ length: wide }, function (_, x) {
      const c = r[x], v = shown_(c) == null ? '' : shown_(c), words = typeof v === 'string' ? v.replace(/^[=+]+/, '') : v;
      if (Array.isArray(c) && /^https?:\/\/[^"\s]{3,500}$/.test(c[1])) { kinds.push('General'); return '=HYPERLINK("' + c[1] + '","' + String(words).replace(/"/g, '""') + '")'; }
      if (c && c.f && !Array.isArray(c) && plainFormula_(c.f)) { kinds.push('General'); check.push({ at: i, tab: tab, y: y + 1, x: x + 1, v: words }); return '=' + c.f; }
      kinds.push(typeof words === 'string' && words ? '@' : 'General'); return words;
    }); });
    tab.getRange(1, 1, high, wide).setNumberFormats(types).setValues(values);
    const top = heading_(values); if (top >= 0) { const head = tab.getRange(top + 1, 1, 1, wide); head.setFontWeight('bold'); head.setBackground('#d9ead3'); tab.setFrozenRows(top + 1); }
  });
  // A formula stays only if it shows what it showed in the file. Otherwise the value goes in
  for (let bad = check; check.length && bad.length;) {
    SpreadsheetApp.flush();
    const now = made.map(function (m) { return m.tab.getDataRange().getValues(); }); // a whole tab at once, because reading cell by cell is slow
    bad = check.filter(function (c) {
      const got = (now[c.at][c.y - 1] || [])[c.x - 1]; if (error_(got)) return true; if (c.v === '') return false;
      return got === '' || got === undefined || (typeof c.v === 'number' ? !(got instanceof Date) && !(Math.abs(Number(got) - c.v) < 0.005) : String(got).trim() !== String(c.v).trim());
    });
    bad.forEach(function (c) { const cell = c.tab.getRange(c.y, c.x); cell.clearContent(); if (c.v !== '') write_(cell, c.v); });
    check = check.filter(function (c) { return bad.indexOf(c) < 0; });
  }
}
// Only formulas that work inside this one workbook: nothing that fetches from the web or from another file
function plainFormula_(f) { return typeof f === 'string' && f.length < 2000 && !/IMPORT|WEBSERVICE|IMAGE|\[|\bQUERY\b/i.test(f.replace(/"[^"]*"/g, '')); }
