// Reads a course list (an Excel file, or the tabs the sheet script sends) into one shape, and writes an Excel file.
// A tab is rows of cells; a cell is {v: value, url?: link}. Columns are found by their heading, so their order doesn't matter.
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const STATES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming' };
const norm = s => String(s ?? '').toLowerCase().replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();
const web = u => /^https?:\/\//i.test(u || '') ? u : '';

function table(rows) {
  const at = (rows || []).slice(0, 15).findIndex(r => r.some(c => norm(c?.v) === 'course'));
  if (at < 0) return null;
  const heads = rows[at].map(c => norm(c?.v));
  const list = [];
  for (const r of rows.slice(at + 1)) {
    const name = String(r[heads.indexOf('course')]?.v ?? '').trim();
    if (name) list.push({ name, get: (...keys) => { for (const k of keys) { const i = heads.findIndex(h => typeof k === 'string' ? h === k : k.test(h)); if (i >= 0) return r[i] || {}; } return {}; }, r });
  }
  return { heads, list };
}
const text = c => String(c?.v ?? '').trim();
const num = c => { const v = c?.v; if (typeof v === 'number') return v; const m = String(v ?? '').replace(/[$,]/g, '').match(/^\s*(\d+(\.\d+)?)/); return m ? +m[1] : null; };

// The Scorecards tab: a line for par, for handicap and for each tee. A course with three nines has a card for each pair
function scorecards(t) {
  const out = new Map(); if (!t) return out;
  for (const r of t.list) {
    const row = text(r.get('row', 'tee')), what = norm(row), name = text(r.get('card')), holes = Array.from({ length: 18 }, (_, i) => num(r.get(String(i + 1)))); if (!row || holes.every(x => x == null)) continue;
    const k = norm(r.name), l = out.get(k) || out.set(k, []).get(k); let c = l.find(x => norm(x.name) === norm(name)); if (!c) l.push(c = { name, par: null, hcp: null, wpar: null, whcp: null, tees: [], source: '' });
    const src = r.get('source'); c.source ||= web(src.url) || text(src); const key = { par: 'par', handicap: 'hcp', 'women\'s par': 'wpar', 'women\'s handicap': 'whcp' }[what.replace(/’/g, "'")];
    if (key) c[key] = holes; else c.tees.push({ name: row, yards: holes, rating: num(r.get('rating')), slope: num(r.get('slope')) });
  }
  for (const [k, l] of out) { const ok = l.filter(c => c.par && c.tees.length); for (const c of ok) c.holes = [c.par, ...c.tees.map(t => t.yards)].every(x => x.slice(9).every(y => y == null)) ? 9 : 18; out.set(k, ok); }
  return out;
}

const spot = (c, most) => { const n = parseFloat(c?.v); return Math.abs(n) <= most && n !== 0 ? n : null; };

export function readList(tabs, title) {
  const find = n => { const k = Object.keys(tabs).find(x => norm(x) === n); return k ? table(tabs[k]) : null; };
  const main = find('courses') || Object.values(tabs).map(table).find(Boolean);
  if (!main || !main.list.length) throw new Error('No courses found. The list needs a column headed “Course”.');
  const join = t => new Map((t?.list || []).map(r => [norm(r.name), r]));
  const pt = find('prices by day'), prices = join(pt), details = join(find('course details')), rules = join(find('booking policies')), cards = scorecards(find('scorecards'));
  const none = { get: () => ({}) };

  // "Wed 24 morning" style headings give the days
  const days = [], TIMES = [/morning$/, /noon/, /after/];
  (pt?.heads || []).forEach((h, i) => {
    const m = h.match(/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*\.? (\d{1,2}) (.+)$/); if (!m) return;
    const label = m[1][0].toUpperCase() + m[1].slice(1) + ' ' + m[2], t = TIMES.findIndex(x => x.test(m[3])); if (t < 0) return;
    let d = days.find(x => x.label === label); if (!d) days.push(d = { label, short: label.slice(0, 3), cols: [] });
    d.cols[t] = i;
  });
  let first = '', last = '', stay = null;
  for (const rows of Object.values(tabs)) for (const r of rows.slice(0, 6)) for (const c of r) {
    const m = !first && String(c?.v ?? '').match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* (\d{1,2}) ?[–—-] ?(?:([A-Z][a-z]{2})[a-z]* )?(\d{1,2}),? (20\d\d)/);
    const s = !stay && String(c?.v ?? '').match(/^\s*Staying at:\s*([^<(]{3,150}?)\s*(?:\((-?[\d.]+),\s*(-?[\d.]+)\))?\s*$/i);
    if (s) stay = { address: s[1], lat: spot({ v: s[2] }, 90), lng: spot({ v: s[3] }, 180) };
    if (m) last = `${m[5]}-${String(MONTHS.indexOf((m[3] || m[1]).toLowerCase()) + 1).padStart(2, '0')}-${m[4].padStart(2, '0')}`;
    if (m) first = `${m[5] - (MONTHS.indexOf((m[3] || '').toLowerCase()) >= 0 && MONTHS.indexOf(m[3].toLowerCase()) < MONTHS.indexOf(m[1].toLowerCase()) ? 1 : 0)}-${String(MONTHS.indexOf(m[1].toLowerCase()) + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  }
  // "Checked Jan 1, 2027" above the prices says how old they are
  let checked = '';
  for (const k of ['prices by day', 'courses']) for (const r of (tabs[Object.keys(tabs).find(x => norm(x) === k)] || []).slice(0, 3)) for (const c of r) {
    const m = !checked && String(c?.v ?? '').match(/\b(?:found|checked|as of)[: ]+(?:on )?(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? (\d{1,2}),? (20\d\d)/i);
    if (m) checked = `${m[3]}-${String(MONTHS.indexOf(m[1].toLowerCase()) + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  }
  const seen = new Set();
  const courses = main.list.filter(r => !seen.has(norm(r.name)) && seen.add(norm(r.name))).map((r, i) => {
    const k = norm(r.name), d = details.get(k) || none, p = prices.get(k), b = rules.get(k) || none, any = (...q) => { const a = r.get(...q); return a.v != null && a.v !== '' ? a : d.get(...q); };
    const basis = text(r.get('price basis')), live = /^live/i.test(basis), address = text(any('address'));
    const avg = [num(r.get(/morning/, 'price', 'cost')), num(r.get(/noon/)), num(r.get(/after 2/))];
    const acc = norm(any('access', 'type').v), phone = text(any('phone')), site = any('website'), stateCode = text(any('state')).toUpperCase() || (address.match(/\b([A-Z]{2}) \d{5}/) || [])[1] || '';
    const back = num(any('back tee yards', 'yards'));
    return {
      name: r.name, cards: cards.get(k) || [], rank: num(r.get('rank')) ?? i + 1, city: text(any('city')) || 'Other', state: STATES[stateCode] || Object.values(STATES).find(s => s.toUpperCase() === stateCode) || text(any('state')) || 'Other',
      rating: num(r.get('golfer rating', 'rating')), reviews: num(r.get('reviews')), live, basis, status: text(r.get(/^booking status/)), phone, out: num(r.get('days out to book')),
      book: web(r.get('book').url || r.get('book').v), card: web(r.get('scorecard').url || r.get('scorecard').v), why: text(r.get(/^why/)),
      site: web(site.url) || (/^[\w.-]+\.[a-z]{2,}$/i.test(text(site)) ? 'https://' + text(site) : web(text(site))), address,
      type: /semi/.test(acc) ? 'Semi-private' : /private/.test(acc) ? 'Private' : /^resort/.test(acc) ? 'Resort' : 'Public',
      holes: num(any('holes')), par: num(any('par')), back, slope: num(any('back tee slope', 'slope')), mid: text(any('middle tees')), cart: text(any('cart')),
      walk: /^yes/i.test(text(any('walking allowed'))), range: /^yes/i.test(text(any('driving range'))),
      short: (num(any('par')) ?? 72) < 62 || num(any('holes')) === 9, prepaid: text(b.get(/^prepaid/)) || text(r.get(/^prepaid/)), cancel: text(b.get('cancellation')) || text(r.get('cancellation')),
      mins: num(any('drive minutes')), miles: num(any('drive miles')), lat: spot(any('latitude'), 90), lng: spot(any('longitude'), 180),
      prices: days.length ? days.map(x => x.cols && [0, 1, 2].map(t => live ? num(p?.r[x.cols[t]]) : avg[t])) : [avg]
    };
  });
  // A course added without a state belongs with the rest when they're all in one state
  const states = [...new Set(courses.map(c => c.state))].filter(s => s !== 'Other');
  if (states.length === 1) for (const c of courses) c.state = states[0];
  return { title, first, last, stay, checked, days: days.length ? days.map(({ label, short }) => ({ label, short })) : [{ label: 'Price', short: 'Price' }], courses };
}

// ---- Excel in ----
async function unzip(buf) {
  const v = new DataView(buf), files = {}; let e = buf.byteLength - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('That isn’t an Excel .xlsx file.');
  let p = v.getUint32(e + 16, true);
  for (let n = v.getUint16(e + 10, true); n--;) {
    const how = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(buf, p + 46, nl)), s = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true);
    files[name] = async () => { const b = new Blob([new Uint8Array(buf, s, size)]); return how ? new Response(b.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text() : b.text(); };
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return files;
}
const col = ref => [...ref.match(/^[A-Z]+/)[0]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
export async function readExcel(buf) {
  const files = await unzip(buf), xml = async n => files[n] ? new DOMParser().parseFromString(await files[n](), 'application/xml') : null;
  const els = (d, t) => d ? [...d.getElementsByTagNameNS('*', t)] : [];
  const rid = e => e.getAttribute('r:id') || e.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
  const say = e => els(e, 't').filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join('');
  const book = await xml('xl/workbook.xml'); if (!book) throw new Error('That isn’t an Excel .xlsx file.');
  const rels = new Map(els(await xml('xl/_rels/workbook.xml.rels'), 'Relationship').map(r => [r.getAttribute('Id'), r.getAttribute('Target')]));
  const shared = els(await xml('xl/sharedStrings.xml'), 'si').map(say), tabs = {};
  for (const s of els(book, 'sheet')) {
    const t = rels.get(rid(s)) || '', path = t.startsWith('/') ? t.slice(1) : 'xl/' + t, doc = await xml(path); if (!doc) continue;
    const links = new Map(els(await xml(path.replace(/([^/]+)$/, '_rels/$1.rels')), 'Relationship').map(r => [r.getAttribute('Id'), r.getAttribute('Target')]));
    const rows = [];
    for (const c of els(doc, 'c')) {
      const ref = c.getAttribute('r'), r = +ref.match(/\d+/)[0] - 1, type = c.getAttribute('t'), val = els(c, 'v')[0]?.textContent;
      const v = type === 'inlineStr' ? say(c) : val === undefined ? '' : type === 's' ? shared[+val] : type === 'str' ? val : type === 'e' ? '' : type === 'b' ? val === '1' : +val;
      const fx = els(c, 'f')[0], f = fx && fx.getAttribute('t') !== 'array' ? fx.textContent.replace(/_xlfn\.|_xlws\./g, '').trim() : '';
      (rows[r] ||= [])[col(ref)] = f ? { v, f } : { v };
    }
    for (const h of els(doc, 'hyperlink')) { const ref = h.getAttribute('ref').split(':')[0], c = rows[+ref.match(/\d+/)[0] - 1]?.[col(ref)], u = links.get(rid(h)); if (c && u) c.url = u; }
    tabs[s.getAttribute('name')] = Array.from(rows, r => Array.from(r || [], c => c || {}));
  }
  return tabs;
}

// ---- Excel out ---- rows of plain values; the first row is the heading
export function writeExcel(name, rows, widths) {
  const esc = s => String(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const A = i => (i > 25 ? String.fromCharCode(64 + Math.floor(i / 26)) : '') + String.fromCharCode(65 + i % 26), H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', M = 'http://schemas.openxmlformats.org/', S = M + 'spreadsheetml/2006/main', O = M + 'officeDocument/2006/relationships', CT = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
  const cells = rows.map((r, y) => `<row r="${y + 1}">` + r.map((v, x) => v === null || v === '' || v === undefined ? '' : typeof v === 'number' ? `<c r="${A(x)}${y + 1}" s="2"><v>${v}</v></c>` : `<c r="${A(x)}${y + 1}" s="${y ? 2 : 1}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`).join('') + '</row>').join('');
  const files = {
    '[Content_Types].xml': `${H}<Types xmlns="${M}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${CT}sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${CT}worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${CT}styles+xml"/></Types>`,
    '_rels/.rels': `${H}<Relationships xmlns="${M}package/2006/relationships"><Relationship Id="r1" Type="${O}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${H}<workbook xmlns="${S}" xmlns:r="${O}"><sheets><sheet name="${esc(name)}" sheetId="1" r:id="r1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${H}<Relationships xmlns="${M}package/2006/relationships"><Relationship Id="r1" Type="${O}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="r2" Type="${O}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `${H}<styleSheet xmlns="${S}"><fonts count="2"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF17402F"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf/><xf fontId="1" fillId="2" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf applyAlignment="1"><alignment horizontal="left" vertical="top" wrapText="1"/></xf></cellXfs></styleSheet>`,
    'xl/worksheets/sheet1.xml': `${H}<worksheet xmlns="${S}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${cells}</sheetData><pageSetup orientation="landscape" fitToHeight="0"/></worksheet>`
  };
  const enc = new TextEncoder(), parts = [], dir = []; let at = 0;
  const crc = b => { let c = -1; for (const x of b) { c ^= x; for (let k = 8; k--;) c = c & 1 ? c >>> 1 ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; };
  const le = (...f) => { const b = new DataView(new ArrayBuffer(f.reduce((n, x) => n + x[1], 0))); let p = 0; for (const [v, n] of f) { n === 2 ? b.setUint16(p, v, true) : b.setUint32(p, v, true); p += n; } return new Uint8Array(b.buffer); };
  for (const [n, s] of Object.entries(files)) {
    const nm = enc.encode(n), b = enc.encode(s), same = [[20, 2], [0x800, 2], [0, 2], [0, 2], [0x21, 2], [crc(b), 4], [b.length, 4], [b.length, 4], [nm.length, 2], [0, 2]];
    const head = le([0x04034b50, 4], ...same); parts.push(head, nm, b);
    dir.push(le([0x02014b50, 4], [20, 2], ...same, [0, 2], [0, 2], [0, 2], [0, 4], [at, 4]), nm); at += head.length + nm.length + b.length;
  }
  const size = dir.reduce((n, x) => n + x.length, 0), count = Object.keys(files).length;
  return new Blob([...parts, ...dir, le([0x06054b50, 4], [0, 2], [0, 2], [count, 2], [count, 2], [size, 4], [at, 4], [0, 2])], { type: CT + 'sheet' });
}
