/**
 * Golf Stats: lets the app read the courses and scorecards in this Google Sheet.
 * It only reads two tabs, Scorecards and Courses. It never changes anything.
 * Anyone with the Web app link can read those two tabs, so share it only with people you golf with.
 * Version 2: sends a short course list first, then each scorecard when the app asks for it.
 * @OnlyCurrentDoc
 */
function doGet(e) {
  const ask = (e && e.parameter) || {}, book = SpreadsheetApp.getActiveSpreadsheet();
  const cards = book.getSheetByName('Scorecards'), places = book.getSheetByName('Courses');
  const rows = function (tab) { return tab && tab.getLastRow() ? tab.getDataRange().getValues() : []; };
  let out;
  if (ask.cards) out = { v: 2, tabs: { Scorecards: cardRows(cards, JSON.parse(ask.cards)) } };
  else if (ask.list) {
    // Making the list takes a few seconds, so it's kept for up to 6 hours. New rows, a change typed in the sheet
    // or a Reload in the app (fresh) make a new one.
    const key = ['list2', cards ? cards.getLastRow() : 0, places ? places.getLastRow() : 0].join('-');
    let text = ask.fresh ? null : kept(key);
    if (!text) { text = JSON.stringify({ app: 'golf-stats-sheet', v: 2, title: book.getName(), list: shortList(rows(cards)), places: rows(places) }); keep(key, text); }
    return json(text);
  } else {   // everything at once, for copies of the app from before version 2
    out = { v: 1, tabs: {} };
    if (cards && cards.getLastRow()) out.tabs.Scorecards = rows(cards);
    if (places && places.getLastRow()) out.tabs.Courses = rows(places);
  }
  out.app = 'golf-stats-sheet'; out.title = book.getName();
  return json(JSON.stringify(out));
}
function json(text) { return ContentService.createTextOutput(text).setMimeType(ContentService.MimeType.JSON); }

// A change typed or pasted in the sheet: forget the kept list.
function onEdit() { CacheService.getScriptCache().remove('list2'); }

function fold(v) { return 'k' + norm(v).toLowerCase().replace(/’/g, '\''); }   // the same name, however it's typed
function norm(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); }
// Where the headings are: { at: their row, col: name -> column }.
function heads(rows) {
  const at = rows.slice(0, 15).findIndex(function (r) { return r.some(function (v) { return norm(v).toLowerCase() === 'course'; }); });
  const col = {}; if (at >= 0) rows[at].forEach(function (v, i) { const k = norm(v).toLowerCase(); if (!(k in col)) col[k] = i; });
  return { at: at, col: col };
}

// One line per card: [course, card, par for 18 holes, last hole with a number, stamp, [[tee, rating, slope, yards], ...]].
// The stamp changes when anything on the card does, so the app knows which saved cards to read again.
function shortList(rows) {
  const h = heads(rows), c = h.col, by = {}, out = []; if (h.at < 0) return out;
  const holes = []; for (let i = 1; i <= 18; i++) holes.push(c[String(i)]);
  const teeCol = 'row' in c ? c.row : c.tee;
  rows.slice(h.at + 1).forEach(function (r) {
    const name = norm(r[c.course]), card = norm(r[c.card]), row = norm(r[teeCol]), what = row.toLowerCase().replace(/’/g, '\'').replace(/^men's /, '');
    if (!name || !row) return;
    const key = fold(name + '|' + card);
    let x = by[key]; if (!x) out.push(x = by[key] = [name, card, null, 0, 5381, []]);
    const text = JSON.stringify(r); for (let i = 0; i < text.length; i++) x[4] = (x[4] * 33 + text.charCodeAt(i)) >>> 0;
    const cells = holes.map(function (i) { return r[i] == null ? '' : r[i]; }), par = what === 'par';
    if (!par && /^((women'?s?|ladies'?) (par|handicap|hcp|hdcp|stroke index|si)|handicap|hcp|hdcp|stroke index|si)$/.test(what)) return;
    if (!par && x[5].some(function (t) { return t[0].toLowerCase() === row.toLowerCase(); })) return;
    const lo = par ? 3 : 30, hi = par ? 6 : 800; let sum = 0;
    cells.forEach(function (v, i) { const n = parseFloat(String(v).replace(/[^\d.\-]/g, '')); if (n >= lo && n <= hi) { sum += Math.round(n); x[3] = Math.max(x[3], i + 1); } });
    if (par) x[2] = cells; else x[5].push([row, r[c.rating], r[c.slope], sum]);
  });
  return out;
}

// The full rows of the named courses, under the headings.
function cardRows(tab, names) {
  if (!tab || !tab.getLastRow()) return [];
  const last = tab.getLastRow(), wide = tab.getLastColumn(), top = tab.getRange(1, 1, Math.min(15, last), wide).getValues(), h = heads(top);
  if (h.at < 0) return [];
  const want = {}; names.slice(0, 40).forEach(function (n) { want[fold(n)] = true; });
  const out = [top[h.at]], col = tab.getRange(1, h.col.course + 1, last, 1).getValues();
  for (let i = h.at + 1; i < last; i++) {
    if (!want[fold(col[i][0])]) continue;
    const from = i; while (i + 1 < last && want[fold(col[i + 1][0])]) i++;
    tab.getRange(from + 1, 1, i - from + 1, wide).getValues().forEach(function (r) { out.push(r); });
  }
  return out;
}

// Google's cache holds 100 KB a piece, so the list is zipped and cut up. Without it, the list is just made again.
function keep(key, text) {
  try {
    const zip = Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(text, 'text/plain')).getBytes()), all = {}, id = String(Date.now()); let n = 0;
    for (let i = 0; i < zip.length; i += 90000) all['list2-' + id + '-' + n++] = zip.slice(i, i + 90000);
    const cache = CacheService.getScriptCache(); cache.putAll(all, 21600); cache.put('list2', JSON.stringify({ key: key, id: id, n: n }), 21600);
  } catch (err) {}
}
function kept(key) {
  try {
    const cache = CacheService.getScriptCache(), head = JSON.parse(cache.get('list2')); if (!head || head.key !== key) return null;
    const keys = []; for (let i = 0; i < head.n; i++) keys.push('list2-' + head.id + '-' + i);
    const got = cache.getAll(keys); if (!keys.every(function (k) { return got[k]; })) return null;
    return Utilities.ungzip(Utilities.newBlob(Utilities.base64Decode(keys.map(function (k) { return got[k]; }).join('')), 'application/x-gzip')).getDataAsString();
  } catch (err) { return null; }
}
