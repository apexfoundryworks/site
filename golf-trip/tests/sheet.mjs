// A pretend Google Sheet, and a pretend Google Drive that makes them, for the sheet script: cells hold a value, [value, link], or a formula that starts with "="
const FN = { HYPERLINK: (u, t) => t, IF: (a, b, c) => a ? b : c, COUNT: (...l) => l.flat(9).filter(x => typeof x === 'number').length, MIN: (...l) => Math.min(...l.flat(9).filter(x => typeof x === 'number')), DATE: (y, m, d) => Date.UTC(y, m - 1, d) / 864e5, TEXT: v => new Date(v * 864e5).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }),
  MATCH: (v, l) => { const i = l.flat().indexOf(v); if (i < 0) throw Error('#N/A'); return i + 1; }, INDEX: (l, i) => l[i - 1][0] };
const num = s => [...s].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0), abc = n => (n > 26 ? abc(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + (n - 1) % 26);
const REF = /(?:('[^']+'|[A-Za-z]+)!)?(\$?)([A-Z]{1,2})(\$?)(\d+)/g, parts = f => f.split(/("(?:[^"]|"")*")/); // text in quotes is left alone
export function pretendSheet(tabs, title = 'Our trip') {
  const sheets = {};
  const value = (name, y, x) => {
    const c = sheets[name]?.rows[y - 1]?.[x - 1], v = Array.isArray(c) ? c[0] : c; if (typeof v !== 'string' || v[0] !== '=' || v.length < 2) return v ?? '';
    const cell = (t, x1, y1) => value(t, y1, num(x1)), area = (t, a, b, c1, d) => Array.from({ length: d - b + 1 }, (_, i) => Array.from({ length: num(c1) - num(a) + 1 }, (_, j) => value(t, b + i, num(a) + j)));
    const js = parts(v.slice(1)).map((p, i) => i % 2 ? `"${p.slice(1, -1).replace(/""/g, '\\"')}"` : p.replace(/(?:('[^']+'|[A-Za-z]+)!)?\$?([A-Z]{1,2})\$?(\d+):\$?([A-Z]{1,2})\$?(\d+)|(?:('[^']+'|[A-Za-z]+)!)?\$?\b([A-Z]{1,2})\$?(\d+)\b|=|&/g, (m, t, a, b, c1, d, t2, e, g) => { const q = s => JSON.stringify((s || name).replace(/'/g, '')); return m === '=' ? '===' : m === '&' ? '+' : a ? `area(${q(t)},"${a}",${b},"${c1}",${d})` : `cell(${q(t2)},"${e}",${g})`; })).join('');
    try { return new Function('cell', 'area', ...Object.keys(FN), 'return ' + js)(cell, area, ...Object.values(FN)) ?? ''; } catch (e) { return /^#/.test(e.message) ? e.message : '#ERROR! ' + js; }
  };
  const mk = (name, rows) => sheets[name] = { rows,
    getLastRow: () => rows.findLastIndex(r => r?.some(v => v !== '' && v != null)) + 1, getMaxRows: () => 1000, setFrozenRows() {}, getMaxColumns: () => 26, insertColumnsAfter() {}, deleteRow(y) { rows.splice(y - 1, 1); }, insertRowsBefore(y, n) { rows.splice(y - 1, 0, ...Array.from({ length: n }, () => [])); }, insertRowsAfter() {},
    getDataRange() { return this.getRange(1, 1, this.getLastRow(), Math.max(...rows.map(r => r?.length || 0))); },
    getRange: (y, x, h = 1, w = 1) => { const all = f => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => f(y + i, x + j))), set = (i, j, v) => { while (rows.length < i) rows.push([]); rows[i - 1][j - 1] = v; }, raw = (i, j) => rows[i - 1]?.[j - 1]; return { rows, y, x,
      getValues: () => all((i, j) => value(name, i, j)), getValue: () => value(name, y, x), getFormulas: () => all((i, j) => typeof raw(i, j) === 'string' && raw(i, j)[0] === '=' ? raw(i, j) : ''),
      getRichTextValues: () => all((i, j) => typeof raw(i, j) === 'number' ? null : { getLinkUrl: () => Array.isArray(raw(i, j)) ? raw(i, j)[1] : null }),
      setValues(v) { v.forEach((r, i) => r.forEach((c, j) => set(y + i, x + j, c))); return this; }, setValue(v) { set(y, x, v); return this; }, setNumberFormat() { return this; }, setNumberFormats(f) { if (f.length !== h || f[0].length !== w) throw Error('wrong size'); return this; }, clearContent() { all((i, j) => raw(i, j) != null && set(i, j, '')); }, setFontWeight() {}, setBackground() {},
      copyTo(to, type) { if (type !== 'formula') return; set(to.y, to.x, parts(raw(y, x)).map((p, i) => i % 2 ? p : p.replace(REF, (m, t, a, c, b, r) => (t ? t + '!' : '') + a + (a ? c : abc(num(c) + to.x - x)) + b + (b ? r : +r + to.y - y))).join('')); } }; } };
  for (const [n, r] of Object.entries(tabs)) mk(n, r.map(x => [...x]));
  const book = { getName: () => title, getSheetByName: n => sheets[n] || null, getNumSheets: () => 9, insertSheet: n => mk(n, []), getSheets: () => Object.values(sheets), deleteSheet: t => { delete sheets[Object.keys(sheets).find(k => sheets[k] === t)]; } };
  return { sheets, mk, value, google: { SpreadsheetApp: { getActiveSpreadsheet: () => book, flush() {}, CopyPasteType: { PASTE_FORMULA: 'formula', PASTE_FORMAT: 'format' } }, LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }, ContentService: { createTextOutput: t => ({ setMimeType: () => t }), MimeType: {} }, Utilities: { getUuid: () => crypto.randomUUID() }, Session: { getScriptTimeZone: () => 'UTC' } } };
}

// A pretend Google account for the script that looks after many trips
export function pretendDrive() {
  const books = {}, props = {}, { google } = pretendSheet({}), full = n => books[n].book; let n = 0;
  return { books, props, google: { ...google, PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty(k, v) { if (String(v).length > 9000) throw Error('too long'); props[k] = String(v); }, setProperties(o) { Object.assign(props, o); }, deleteProperty(k) { delete props[k]; } }) },
    SpreadsheetApp: { ...google.SpreadsheetApp, getActiveSpreadsheet: () => null, create(title) { const p = pretendSheet({ Sheet1: [] }, title), id = 'book' + ++n, book = p.google.SpreadsheetApp.getActiveSpreadsheet(); Object.assign(book, { getId: () => id, getUrl: () => 'https://docs.google.com/spreadsheets/d/' + id }); books[id] = { ...p, book, title }; return book; }, openById: id => full(id) } } };
}
