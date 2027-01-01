/* Typewriter: draws the two machines on a canvas, and ink on paper for the screen, the printer and PDFs.
   The stage is 1280 wide and 408 high, the same numbers as MachineView.swift in the Mac app. */
(function () {
'use strict';
const TW = window.TW;
const FONTS = { lever: { name: 'Special Elite', file: 'fonts/SpecialElite-Regular.ttf' }, ball: { name: 'Courier Prime', file: 'fonts/CourierPrime-Regular.ttf' } };
const INK = { lever: '#2A3033', ball: '#111417' }, RED = '#B3261E', PAPER = '#FBFBF7';
const UI = '600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
/* A whole US Letter sheet: 85 columns by 55 rows, with the typing in the middle. */
const SHEET = { width: 850, height: 1100, left: 125, first: 66 };

/* ---------- Ink ---------- */
/* Where one letter lands, and how crooked. Type bars never land twice in quite the same place. The ball always does. */
function place(strike, row, kind, left, first) {
  const code = strike.letter.charCodeAt(0);
  const wobble = (m) => (kind === 'lever' ? ((strike.column * 37 + row * 53 + code * 11) % m) / (m - 1) - 0.5 : 0);
  return { x: left + 10 * (strike.column + 0.5) + wobble(5) * 0.7, y: first + 20 * row + wobble(7) * 1.7, turn: wobble(9) * 3 };
}
function startInk(c, kind) { c.font = `17px "${FONTS[kind].name}", "Courier New", monospace`; c.textAlign = 'center'; c.textBaseline = 'alphabetic'; }
function drawStrike(c, strike, row, kind, left, first) {
  const p = place(strike, row, kind, left, first);
  c.fillStyle = strike.red ? RED : INK[kind];
  if (!p.turn) { c.fillText(strike.letter, p.x, p.y); return; }
  c.save(); c.translate(p.x, p.y); c.rotate(p.turn * Math.PI / 180); c.fillText(strike.letter, 0, 0); c.restore();
}
/* The whole sheet on its own canvas, `width` CSS pixels wide. */
function drawSheet(canvas, page, kind, width) {
  const dpr = Math.min(window.devicePixelRatio || 1, 3), k = width * dpr / SHEET.width;
  canvas.width = Math.round(SHEET.width * k); canvas.height = Math.round(SHEET.height * k);
  const c = canvas.getContext('2d');
  c.fillStyle = PAPER; c.fillRect(0, 0, canvas.width, canvas.height);
  c.scale(k, k); startInk(c, kind);
  page.lines.forEach((line, r) => line.forEach((s) => drawStrike(c, s, r, kind, SHEET.left, SHEET.first)));
}

/* The paper in the machine is kept as a picture, and each new letter is added to it. Redrawing 3,000 letters
   for every frame is too slow on a phone. */
class InkCache {
  constructor() { this.canvas = document.createElement('canvas'); this.page = null; }
  forget() { this.page = null; }
  sync(page, kind, scale) {
    const c = this.canvas.getContext('2d');
    if (this.page !== page || this.lifts !== page.lifts || this.kind !== kind || this.scale !== scale) {
      Object.assign(this, { page, lifts: page.lifts, kind, scale, done: page.lines.map(() => 0) });
      this.canvas.width = Math.ceil(700 * scale); this.canvas.height = Math.ceil(1120 * scale);
    }
    c.setTransform(scale, 0, 0, scale, 0, 0);
    startInk(c, kind);
    page.lines.forEach((line, r) => {
      for (let i = this.done[r]; i < line.length; i++) drawStrike(c, line[i], r, kind, 50, 60);
      this.done[r] = line.length;
    });
    return this.canvas;
  }
}

/* ---------- Shapes ---------- */
const P = (d) => new Path2D(d);
const SHAPES = {
  leverShadow: P('M238 212H186Q158 212 148 236L136 266'), lever: P('M238 210H186Q157 210 146 235L135 262'),
  leverShell: P('M60 409V338Q60 296 104 296H1176Q1220 296 1220 338V409Z'), leverShine: P('M66 340Q66 301 106 301H1174Q1214 301 1214 340'),
  well: P('M404 409Q404 288 512 288H768Q876 288 876 409Z'), hub: P('M-19 0H19M0 -19V19'),
  guides: P('M618 288V246L629 240V288ZM662 288V246L651 240V288Z'),
  segment: P('M560 292A80 32 0 0 0 720 292'), segmentShine: P('M560 290A80 32 0 0 0 720 290'),
  carrier: P('M-70 306Q-70 298 -62 298H62Q70 298 70 306V346H-70Z'), latch: P('M-10 -22Q0 -28 10 -22'),
  ballShell: P('M60 409V292Q60 250 102 250H206V346H1074V250H1178Q1220 250 1220 292V409Z'),
  ballShine: P('M66 294Q66 256 104 256H200M1080 256H1176Q1214 256 1214 294'),
  ticks: (() => { let d = ''; for (let i = 0; i < 60; i++) if (i % 10 !== 9) d += `M${345 + 10 * i} 262V${i % 5 === 4 ? 271 : 267}`; return P(d); })(),
};
function barPoint(i, k) {
  const a = Math.PI * (0.05 + 0.9 * i / (TW.BARS.length - 1));
  return [640 - Math.cos(a) * (80 + 128 * k), 292 + Math.sin(a) * (32 + 72 * k)];
}

/* ---------- The machines ---------- */
class MachinePainter {
  constructor(canvas) { this.canvas = canvas; this.c = canvas.getContext('2d'); this.ink = new InkCache(); this.view = { width: 0, height: 0, compact: false }; }

  /* compact: a phone shows a close-up that follows the typing, because the whole machine would be too small to read. */
  resize(width, height, compact) {
    this.dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.view = { width, height, compact };
    this.canvas.width = Math.round(width * this.dpr); this.canvas.height = Math.round(height * this.dpr);
  }

  rect(x, y, w, h, fill) { this.c.fillStyle = fill; this.c.fillRect(x, y, w, h); }
  round(x, y, w, h, r, fill) {
    const c = this.c;
    c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
    c.fillStyle = fill; c.fill();
  }
  disc(x, y, r, fill) { const c = this.c; c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = fill; c.fill(); }
  fill(path, style) { this.c.fillStyle = style; this.c.fill(path); }
  stroke(path, style, width, cap = 'butt', join = 'miter') { const c = this.c; c.strokeStyle = style; c.lineWidth = width; c.lineCap = cap; c.lineJoin = join; c.stroke(path); }
  line(points, style, width, cap = 'butt', join = 'miter') { this.stroke(P('M' + points.map((p) => p.join(' ')).join('L')), style, width, cap, join); }
  down(top, bottom, stops) { const g = this.c.createLinearGradient(0, top, 0, bottom); stops.forEach(([at, color]) => g.addColorStop(at, color)); return g; }
  chrome(top, bottom) { return this.down(top, bottom, [[0, '#F4F7F7'], [0.5, '#AEBABD'], [1, '#6C7A7E']]); }

  draw(m, time) {
    const { c, view } = this, now = {
      kind: m.kind, page: m.page, travel: 10 * m.travel.at(time), paperY: m.pull.at(time) - 20 * m.feed.at(time),
      leverTurn: m.leverTurn.at(time), basket: m.basket.at(time), spool: m.spool.at(time), lastKey: m.lastKey, lastWasShifted: m.lastWasShifted,
      swings: m.swings.map((s) => ({ key: s.key, reach: TW.reach(s, time) })).filter((s) => s.reach > 0),
    };
    let scale, x, y;
    if (view.compact) {
      // About 40 columns across on a phone, with the typing point right of the middle so you can read back.
      scale = Math.min(Math.max(view.width / 1280, Math.min(view.width / 430, 1.15)), view.height / 250);
      const across = view.width / scale, point = now.kind === 'lever' ? 640 : 345 + now.travel;
      const left = across >= 1280 ? 640 - across / 2 : Math.min(Math.max(point - across * 0.6, 60), 1220 - across);
      x = -left * scale; y = view.height - 406 * scale;
    } else {
      scale = Math.min(view.width / 1280, view.height / 408);
      x = (view.width - 1280 * scale) / 2; y = view.height - 408 * scale;
    }
    const k = scale * this.dpr;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    c.setTransform(k, 0, 0, k, x * this.dpr, y * this.dpr);
    if (now.kind === 'lever') {
      // The type stays put and the carriage walks past it.
      c.save(); c.translate(295 - now.travel, 0); this.leverArm(now); this.carriage(now, k); c.restore();
      this.leverBody(now);
    } else {
      this.rect(200, 236, 880, 112, '#14161A');
      this.carriage(now, k); this.ball(now); this.ballBody();
    }
  }

  carriage(now, k) {
    const c = this.c;
    for (const x of [222, 1028]) { this.round(x, 204, 30, 50, 6, '#171C1E'); for (let y = 212; y <= 244; y += 8) this.rect(x + 5, y - 1, 20, 2, '#4A5558'); }
    this.rect(250, 194, 780, 70, this.down(194, 264, [[0, '#4B5355'], [0.35, '#23292B'], [1, '#0F1314']]));
    c.save();
    // A tall window shows more of the page, so the paper may go well above the stage.
    c.beginPath(); c.rect(0, -2000, 1280, 2262); c.clip();
    c.save(); c.translate(0, now.paperY);
    this.rect(294, 180, 700, 1120, 'rgba(0,0,0,.28)'); this.rect(290, 176, 700, 1120, PAPER);
    c.drawImage(this.ink.sync(now.page, now.kind, k), 290, 176, Math.ceil(700 * k) / k, Math.ceil(1120 * k) / k);
    c.restore();
    this.rect(290, 194, 700, 68, this.down(194, 262, [[0, 'rgba(26,36,34,0)'], [1, 'rgba(26,36,34,.26)']]));
    c.restore();
    this.rect(262, 180, 756, 4, this.chrome(180, 184));
    for (const x of [296, 952]) this.round(x, 173, 32, 17, 4, '#23292B');
    this.round(326, 262, 628, 21, 2, '#D9E0E1');
    this.stroke(SHAPES.ticks, '#37464C', 1);
    // The margin stops.
    for (const x of [now.page.left, now.page.right].map((n) => 340 + 10 * n)) this.fill(P(`M${x} 272L${x - 6} 261H${x + 6}Z`), RED);
    c.font = UI; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#2B383D';
    for (let n = 10; n <= 60; n += 10) c.fillText(n, n === 60 ? 930 : 335 + 10 * n, 276);
  }

  leverArm(now) {
    const c = this.c;
    this.round(236, 246, 808, 42, 6, '#5E8574');
    c.save(); c.translate(238, 212); c.rotate(-16 * now.leverTurn * Math.PI / 180); c.translate(-238, -212);
    this.stroke(SHAPES.leverShadow, '#596669', 13, 'round'); this.stroke(SHAPES.lever, '#DDE4E5', 6, 'round');
    c.restore();
  }

  leverBody(now) {
    const c = this.c;
    this.fill(SHAPES.leverShell, '#9CC3B1'); this.stroke(SHAPES.leverShine, '#C9E1D6', 3); this.fill(SHAPES.well, '#14201D');
    for (const x of [322, 958]) {
      this.disc(x, 352, 42, '#31544A'); this.disc(x, 352, 33, '#1B2422');
      c.save(); c.translate(x, 352); c.rotate(now.spool * Math.PI / 180); this.stroke(SHAPES.hub, '#B9C6C7', 4, 'round'); c.restore();
    }
    c.save(); c.translate(0, now.basket);
    const busy = new Set(now.swings.map((s) => s.key));
    let bars = '', heads = '';
    TW.BARS.forEach((key, i) => {
      if (busy.has(key)) return;
      bars += `M${barPoint(i, 0)}L${barPoint(i, 0.92)}`; heads += `M${barPoint(i, 0.86)}L${barPoint(i, 1)}`;
    });
    this.stroke(P(bars), '#93A3A3', 2.4); this.stroke(P(heads), '#E3EAEA', 6);
    this.stroke(SHAPES.segment, '#6F8080', 13); this.stroke(SHAPES.segmentShine, '#C2CDCE', 3);
    c.restore();
    // The ribbon jumps up between the type and the paper.
    const y = 270 - 32 * Math.max(0, ...now.swings.map((s) => s.reach));
    for (const [off, width, color] of [[-3, 8, '#111618'], [4, 6, RED]]) this.line([[350, 330 + off], [600, y + off], [680, y + off], [930, 330 + off]], color, width, 'butt', 'round');
    this.fill(SHAPES.guides, this.chrome(240, 288)); this.stroke(SHAPES.guides, '#5B696D', 1);
    for (const s of now.swings) {
      const i = TW.BARS.indexOf(s.key), mix = (a, b) => a + (b - a) * s.reach;
      const rest = barPoint(i, 1), neck = barPoint(i, 0.86), tip = [mix(rest[0], 640), mix(rest[1], 230)], base = [mix(neck[0], 640), mix(neck[1], 252)];
      this.line([barPoint(i, 0), base], '#DDE5E5', mix(2.4, 5), 'round'); this.line([base, tip], '#F7FAFA', mix(6, 13));
    }
  }

  ball(now) {
    const c = this.c;
    for (const y of [312, 330]) this.rect(206, y, 868, 6, this.chrome(y, y + 6));
    const hit = Math.max(0, ...now.swings.map((s) => s.reach)), at = TW.ballPosition(now.lastKey), tape = 292 - 46 * hit;
    c.save(); c.translate(345 + now.travel, 0);
    this.fill(SHAPES.carrier, '#30343B'); this.rect(-64, 302, 128, 2, '#59606A');
    this.line([[-60, 300], [-33, tape], [33, tape], [60, 300]], '#0B0D10', 7, 'butt', 'round');
    c.translate(0, 279 - 28 * hit); c.rotate((at.column - 5) * 3 * hit * Math.PI / 180);
    this.rect(-7, 17, 14, 18, '#7D898E');
    const shine = c.createRadialGradient(-7, -10, 0, -7, -10, 40);
    shine.addColorStop(0, '#FFFFFF'); shine.addColorStop(0.45, '#C3CCD0'); shine.addColorStop(1, '#5D696F');
    this.disc(0, 0, 25, shine); c.strokeStyle = '#424C51'; c.lineWidth = 1; c.stroke();
    // The letters on a type ball are backwards, like a rubber stamp.
    c.save(); c.scale(-1, 1);
    c.font = '700 11px ui-monospace, Menlo, Consolas, monospace'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#1E262A';
    for (const [r, y] of [[-1, -12], [0, 0], [1, 12]]) {
      const line = TW.BALL[(at.row + r + 4) % 4];
      for (let d = -2; d <= 2; d++) { const key = line[(at.column + d + line.length * 2) % line.length]; c.fillText(now.lastWasShifted ? TW.upper(key) : key, d * (r ? 7.5 : 9), y); }
    }
    c.restore();
    this.stroke(SHAPES.latch, '#2A3237', 4, 'round');
    c.restore();
  }
  ballBody() {
    this.fill(SHAPES.ballShell, '#B7372C'); this.stroke(SHAPES.ballShine, '#DB6A5C', 3);
    this.rect(206, 347, 868, 3, '#DB6A5C'); this.round(100, 372, 1080, 8, 4, '#7E2219');
  }
}

/* ---------- Printing and PDF ---------- */
/* Pages come out on US Letter paper at ten letters to the inch, as typed. Sheets are [{ page, kind }]. */
const escapeXml = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function sheetSvg(page, kind) {
  let out = '';
  page.lines.forEach((line, r) => line.forEach((s) => {
    const p = place(s, r, kind, SHEET.left, SHEET.first), x = p.x.toFixed(2), y = p.y.toFixed(2);
    out += `<text x="${x}" y="${y}"${p.turn ? ` transform="rotate(${p.turn.toFixed(2)} ${x} ${y})"` : ''}${s.red ? ` fill="${RED}"` : ''}>${escapeXml(s.letter)}</text>`;
  }));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SHEET.width} ${SHEET.height}" font-family="'${FONTS[kind].name}','Courier New',monospace" font-size="17" text-anchor="middle" fill="${INK[kind]}">${out}</svg>`;
}

const fontFiles = {};
async function fontFile(kind) {
  if (!fontFiles[kind]) {
    const answer = await fetch(FONTS[kind].file);
    if (!answer.ok) throw new Error('The typeface did not load.');
    fontFiles[kind] = new Uint8Array(await answer.arrayBuffer());
  }
  return fontFiles[kind];
}
async function squeeze(bytes) {
  if (typeof CompressionStream === 'undefined') return null;
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
}

/* A small PDF writer: real text in the two typefaces, so it prints sharply and can be searched. */
async function makePdf(sheets) {
  const parts = [], offsets = [], encoder = new TextEncoder(); let size = 0;
  const put = (data) => { const bytes = typeof data === 'string' ? encoder.encode(data) : data; parts.push(bytes); size += bytes.length; };
  const object = (n, body) => { offsets[n] = size; put(`${n} 0 obj\n`); put(body); put('\nendobj\n'); };
  const stream = async (n, bytes, extra = '') => {
    const small = await squeeze(bytes), data = small || bytes;
    offsets[n] = size;
    put(`${n} 0 obj\n<< /Length ${data.length}${small ? ' /Filter /FlateDecode' : ''}${extra} >>\nstream\n`); put(data); put('\nendstream\nendobj\n');
  };
  const rgb = (hex) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ');
  const measure = document.createElement('canvas').getContext('2d');
  // Objects 1 and 2 are the catalog and the page list, then three for each typeface, then two for each page.
  const kinds = ['lever', 'ball'].filter((k) => sheets.some((s) => s.kind === k)), fontAt = (k) => 3 + 3 * kinds.indexOf(k), firstPage = 3 + 3 * kinds.length;
  const widths = {};
  for (const kind of kinds) {
    await document.fonts.load(`17px "${FONTS[kind].name}"`);
    measure.font = `1000px "${FONTS[kind].name}"`;
    widths[kind] = Array.from({ length: 224 }, (_, i) => (i < 95 || i === 130 ? Math.round(measure.measureText(String.fromCharCode(32 + i)).width) : 0));
  }
  put('%PDF-1.4\n'); put(new Uint8Array([37, 226, 227, 207, 211, 10]));
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, `<< /Type /Pages /Count ${sheets.length} /Kids [${sheets.map((_, i) => `${firstPage + 2 * i} 0 R`).join(' ')}] >>`);
  for (const kind of kinds) {
    const n = fontAt(kind), name = FONTS[kind].name.replace(' ', ''), file = await fontFile(kind);
    object(n, `<< /Type /Font /Subtype /TrueType /BaseFont /${name} /Encoding /WinAnsiEncoding /FirstChar 32 /LastChar 255 /Widths [${widths[kind].join(' ')}] /FontDescriptor ${n + 1} 0 R >>`);
    object(n + 1, `<< /Type /FontDescriptor /FontName /${name} /Flags 32 /FontBBox [-200 -300 1000 1000] /ItalicAngle 0 /Ascent 800 /Descent -250 /CapHeight 650 /StemV 80 /FontFile2 ${n + 2} 0 R >>`);
    await stream(n + 2, file, ` /Length1 ${file.length}`);
  }
  for (let i = 0; i < sheets.length; i++) {
    const { page, kind } = sheets[i], n = firstPage + 2 * i, k = 612 / SHEET.width;
    let body = `BT /F 1 Tf\n`, red = null;
    page.lines.forEach((line, r) => line.forEach((s) => {
      const code = s.letter.charCodeAt(0), p = place(s, r, kind, SHEET.left, SHEET.first), a = -p.turn * Math.PI / 180;
      const half = widths[kind][code - 32] / 1000 * 17 / 2, em = 17 * k, cos = Math.cos(a), sin = Math.sin(a);
      if (s.red !== red) { red = s.red; body += `${rgb(red ? RED : INK[kind])} rg\n`; }
      const x = (p.x - half * cos) * k, y = 792 - (p.y + half * sin) * k;
      body += `${[em * cos, em * sin, -em * sin, em * cos, x, y].map((v) => v.toFixed(3)).join(' ')} Tm <${code.toString(16).padStart(2, '0')}> Tj\n`;
    }));
    object(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F ${fontAt(kind)} 0 R >> >> /Contents ${n + 1} 0 R >>`);
    await stream(n + 1, encoder.encode(body + 'ET'));
  }
  const count = firstPage + 2 * sheets.length, table = size;
  let xref = `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let i = 1; i < count; i++) xref += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  put(`${xref}trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

Object.assign(TW, { FONTS, SHEET, MachinePainter, drawSheet, sheetSvg, makePdf });
})();
