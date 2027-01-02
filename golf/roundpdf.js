// Golf Stats: the one-page PDF that Email round sends, with no library and no page access (window.GolfPdf).
// page(d) lays the page out once as a list of shapes. pdf() writes them as a PDF file and draw() puts the same
// shapes on a canvas for the preview, so what you see is what goes out.
//   d: { course, sub, date, tee, teeColors: [hex], player, others: [names], fin, parts: { card, stats }, st: stats(holes),
//        holes: [{ n, par, yards, hcp, done, strokes, putts, fw, gir, ps: [scores] }] }
window.GolfPdf = (() => {
  const W = 612, H = 792, M = 36, CW = W - 2 * M; // US Letter, in points
  const C = { dark: '#24603f', mid: '#2f7a50', deep: '#183d2b', ink: '#183d2b', mute: '#5b7264', line: '#d8d3c0', par: '#e3eee5', tot: '#f2ecdc', cream: '#fbf8f0', white: '#ffffff', red: '#b3261e', gold: '#a86b00', blue: '#2c5f8a', miss: '#a86b00', bar: '#e3eee5' };

  /* ---------- Text: the PDF's built-in Helvetica, so no font file is needed ---------- */
  // Character widths (per 1000) for codes 32 to 255, regular then bold.
  const WIDTHS = ['278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584 333 556 1000 222 556 333 1000 556 556 333 1000 667 333 1000 1000 611 1000 1000 222 222 333 333 350 556 1000 333 1000 500 333 944 1000 500 667 278 333 556 556 556 556 260 556 333 737 370 556 584 333 737 552 400 549 333 333 333 576 537 333 333 333 365 556 834 834 834 611 667 667 667 667 667 667 1000 722 667 667 667 667 278 278 278 278 722 722 778 778 778 778 778 584 778 722 722 722 722 667 667 611 556 556 556 556 556 556 889 500 556 556 556 556 278 278 278 278 556 556 556 556 556 556 556 549 611 556 556 556 556 500 556 500', '278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584 333 556 1000 278 556 500 1000 556 556 333 1000 667 333 1000 1000 611 1000 1000 278 278 500 500 350 556 1000 333 1000 556 333 944 1000 500 667 278 333 556 556 556 556 280 556 333 737 370 556 584 333 737 552 400 549 333 333 333 576 556 333 333 333 365 556 834 834 834 611 722 722 722 722 722 722 1000 722 667 667 667 667 278 278 278 278 722 722 778 778 778 778 778 584 778 722 722 722 722 667 667 611 556 556 556 556 556 556 889 556 556 556 556 556 278 278 278 278 611 611 611 611 611 611 611 549 611 611 611 611 611 556 611 556'].map(s => s.split(' ').map(Number));
  const EXTRA = { '€': 128, '…': 133, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151, '™': 153, 'Š': 138, 'š': 154, 'Ž': 142, 'ž': 158, 'Œ': 140, 'œ': 156, 'Ÿ': 159, '−': 45 };
  const code = ch => { const c = ch.codePointAt(0); return (c >= 32 && c < 127) || (c >= 160 && c < 256) ? c : EXTRA[ch] || 0; };
  // Helvetica has Western letters only: others lose their accent when that helps, or become "?".
  const PLAIN = { 'Ł': 'L', 'ł': 'l', 'Đ': 'D', 'đ': 'd', 'ı': 'i' };
  const clean = s => Array.from(String(s == null ? '' : s).replace(/[ŁłĐđı]/g, ch => PLAIN[ch]).normalize('NFC').replace(/\s/g, ' ')).map(ch => code(ch) ? ch : Array.from(ch.normalize('NFD')).find(code) || (/[\u200d\ufe0f]/.test(ch) ? '' : '?')).join('');
  const width = (s, size, bold) => Array.from(s).reduce((a, ch) => a + WIDTHS[bold ? 1 : 0][code(ch) - 32], 0) * size / 1000;
  const fit = (s, size, bold, max) => { s = clean(s); if (width(s, size, bold) <= max) return s; const a = Array.from(s); while (a.length > 1 && width(a.join('') + '…', size, bold) > max) a.pop(); return a.join('').trim() + '…'; };

  /* ---------- Layout ---------- */
  function page(d) {
    const ops = [], st = d.st, sgn = n => n === 0 ? 'E' : n > 0 ? '+' + n : String(n), pct = (a, b) => b ? Math.round(100 * a / b) : 0;
    const rect = (x, y, w, h, fill, stroke, lw) => ops.push({ k: 'r', x, y, w, h, fill, stroke, lw: lw || 1 });
    const circ = (x, y, r, fill, stroke, lw) => ops.push({ k: 'c', x, y, r, fill, stroke, lw: lw || 1 });
    const line = (pts, color, lw) => ops.push({ k: 'l', pts, color, lw: lw || 1 });
    // y is the baseline. al: l, c or r. max: cut with … past this width.
    const text = (s, x, y, size, o = {}) => { const t = o.max ? fit(s, size, o.b, o.max) : clean(s); if (!t) return; const w = width(t, size, o.b);
      ops.push({ k: 't', t, x: o.al === 'c' ? x - w / 2 : o.al === 'r' ? x - w : x, y, w, size, b: !!o.b, color: o.color || C.ink }); };
    const mark = (v, x, y, t, r) => { // a score the way a printed card shows it: circles under par, squares over
      const mid = y + r * 0.44, sq = (a, f, s) => rect(x - a, y - a, 2 * a, 2 * a, f, s, 1.1);
      if (v === -1) circ(x, y, r, null, C.red, 1.1);
      if (v <= -2) { circ(x, y, r, null, C.gold, 1); circ(x, y, r - 2, null, C.gold, 1); }
      if (v === 1) sq(r - 0.5, null, C.blue);
      if (v >= 2) sq(r - 0.5, C.blue, C.blue);
      text(t, x, mid, r * 1.22, { al: 'c', b: true, color: v <= -2 ? C.gold : v === -1 ? C.red : v === 1 ? C.blue : v >= 2 ? C.white : C.ink }); };
    const fwMark = (f, x, y) => { const L = (...p) => line(p.map(([a, b]) => [x + a, y + b]), f === 'hit' ? C.dark : C.miss, 1.3);
      if (f === 'hit') L([-3, 0], [-1, 2.4], [3, -2.6]);
      if (f === 'left') { L([3.5, 0], [-3.5, 0]); L([-0.8, -2.6], [-3.5, 0], [-0.8, 2.6]); }
      if (f === 'right') { L([-3.5, 0], [3.5, 0]); L([0.8, -2.6], [3.5, 0], [0.8, 2.6]); }
      if (f === 'short') { L([0, -3.5], [0, 3.5]); L([-2.6, 0.8], [0, 3.5], [2.6, 0.8]); } };

    text('Golf Stats', M, 48, 15, { b: true }); text([d.date, d.player].filter(Boolean).join(' · '), W - M, 48, 10, { al: 'r', max: 330 });
    rect(M, 56, CW, 1.5, C.dark);
    let y = 68;
    rect(M, y, CW, 54, C.dark);
    text(d.parts.card ? 'SCORECARD' : 'ROUND STATS', M + 12, y + 15, 7.5, { b: true, color: '#cfe2d2' });
    const chip = d.tee ? Math.min(150, width(clean(d.tee), 9, true)) + 28 : 0;
    text(d.course, M + 12, y + 31, 14, { b: true, color: C.white, max: CW - 36 - chip });
    text(d.sub, M + 12, y + 45, 9, { color: C.white, max: CW - 24 });
    if (chip) { const x = W - M - 12 - chip; rect(x, y + 9, chip, 18, C.white);
      const cs = d.teeColors && d.teeColors.length ? d.teeColors : ['#c9cfc9']; cs.forEach((c, i) => rect(x + 7 + i * 9 / cs.length, y + 13.5, 9 / cs.length, 9, c)); rect(x + 7, y + 13.5, 9, 9, null, '#9aa79e', 0.6);
      text(d.tee, x + 21, y + 21.2, 9, { b: true, max: 150 }); }
    y += 54;

    if (d.parts.card) {
      const two = d.holes.length > 9, parts = two ? [d.holes.slice(0, 9), d.holes.slice(9)] : [d.holes];
      const names = two ? ['Out', 'In'] : [d.holes[0] && d.holes[0].n === 10 ? 'In' : 'Out'];
      const lab = 64, tw = 48, cw = (CW - lab - tw * (two ? 2 : 1)) / 9, rh = d.others.length ? 15.5 : 18, sh = d.others.length ? 18 : 22;
      const sum = (hs, f) => hs.reduce((a, h) => a + (f(h) || 0), 0), played = (hs, f) => hs.some(h => h.done) ? sum(hs.filter(h => h.done), f) : '';
      const fw = hs => hs.filter(h => h.done && h.par >= 4 && h.fw), fwT = hs => fw(hs).length ? fw(hs).filter(h => h.fw === 'hit').length + '/' + fw(hs).length : '', girs = hs => played(hs, h => h.gir ? 1 : 0);
      const rows = [['Hole', h => h.n, null, 'head']];
      if (d.holes.some(h => h.yards)) rows.push([d.tee || 'Yards', h => h.yards || '', hs => sum(hs, h => h.yards) || '', 'yds']);
      if (d.holes.some(h => h.hcp)) rows.push(['Hcp', h => h.hcp || '', () => '', 'hcp']);
      rows.push(['Par', h => h.par, hs => sum(hs, h => h.par), 'par'], [d.others.length ? d.player || 'You' : 'Score', h => h.strokes, hs => played(hs, h => h.strokes), 'score']);
      d.others.forEach((n, k) => rows.push([n, h => h.ps[k], hs => played(hs, h => h.ps[k]), 'score']));
      // Like the card in the app, these fill in once the round is finished.
      if (d.fin) rows.push(['Fwy', h => h.par < 4 ? '–' : h.fw, fwT, 'fw'], ['GIR', h => h.gir, girs, 'gir'], ['Putts', h => h.putts, hs => played(hs, h => h.putts), 'putts']);
      parts.forEach((hs, pi) => {
        if (pi) y += 7;
        rows.forEach(([name, cell, tot, kind]) => { const h = kind === 'score' ? sh : rh, head = kind === 'head', base = y + h / 2 + 3.2;
          rect(M, y, CW, h, head ? C.mid : kind === 'par' ? C.par : C.white);
          const tx = M + lab + 9 * cw; rect(tx, y, W - M - tx, h, head ? C.deep : C.tot);
          text(name, M + 7, base, 8, { b: true, color: head ? C.white : kind === 'score' ? C.ink : C.mute, max: lab - 11 });
          hs.forEach((o, i) => { const x = M + lab + cw * (i + 0.5), my = y + h / 2;
            if (head) return text(cell(o), x, base, 9.5, { al: 'c', b: true, color: C.white });
            if (['yds', 'hcp', 'par'].includes(kind)) return text(cell(o), x, base, kind === 'hcp' ? 7.5 : 9, { al: 'c', b: kind !== 'hcp', color: kind === 'hcp' ? C.mute : C.ink });
            if (!o.done) return;
            if (kind === 'score') return mark(cell(o) - o.par, x, my, cell(o), d.others.length ? 7.2 : 8.4);
            if (kind === 'fw') return o.par < 4 ? text('–', x, base, 9, { al: 'c', color: C.mute }) : fwMark(o.fw, x, my);
            if (kind === 'gir') return circ(x, my, 3, o.gir ? C.dark : null, o.gir ? C.dark : '#b9c4bc', 0.9);
            text(cell(o), x, base, 9.5, { al: 'c' }); });
          const T = (v, i) => text(v, tx + tw * (i + 0.5), base, 9.5, { al: 'c', b: true, color: head ? C.white : C.ink });
          T(head ? names[pi] : tot(hs), 0); if (two && pi) T(head ? 'Tot' : tot(d.holes), 1);
          for (let i = 0; i <= 9 + (two ? 1 : 0); i++) { const x = i <= 9 ? M + lab + i * cw : tx + tw; line([[x, y], [x, y + h]], head ? C.dark : C.line, 0.5); }
          line([[M, y + h], [W - M, y + h]], C.line, 0.5); y += h; });
      });
      const tiles = [[st.n ? st.strokes : '–', d.fin || st.n === d.holes.length ? 'TOTAL' : 'THRU ' + st.n], [st.n ? sgn(st.toPar) : '–', 'TO PAR']];
      if (d.fin) tiles.push([st.fwN ? st.fwHit + '/' + st.fwN : '–', 'FAIRWAYS'], [st.n ? st.gir + '/' + st.n : '–', 'GIR'], [st.n ? st.putts : '–', 'PUTTS']);
      rect(M, y, CW, 60, C.cream);
      tiles.forEach(([v, k], i) => { const w = CW / tiles.length, x = M + w * (i + 0.5); text(v, x, y + 17, 12.5, { al: 'c', b: true }); text(k, x, y + 29, 6.5, { al: 'c', b: true, color: C.mute }); if (i) line([[M + w * i, y], [M + w * i, y + 34]], C.line, 0.6); });
      let x = M + 14; const ky = y + 47, say = s => { text(s, x, ky + 2.8, 8, { color: C.mute }); x += width(clean(s), 8) + 15; };
      [[-1, 3, 'Birdie'], [-2, 2, 'Eagle or better'], [1, 5, 'Bogey'], [2, 6, 'Double+']].forEach(([v, n, s]) => { mark(v, x, ky, n, 6.5); x += 11; say(s); });
      if (d.fin) { fwMark('hit', x, ky); x += 8; say('fairway hit'); fwMark('left', x, ky); fwMark('right', x + 10, ky); fwMark('short', x + 19, ky); x += 27; say('missed'); circ(x, ky, 3, C.dark, C.dark); x += 7; say('green in reg.'); }
      y += 60;
    } else {
      rect(M, y, CW, 46, C.cream); text(st.n ? st.strokes : '–', M + 12, y + 33, 28, { b: true }); const x = M + 20 + width(String(st.n ? st.strokes : '–'), 28, true);
      text(st.n ? sgn(st.toPar) : '', x, y + 22, 12, { b: true }); text(st.n === d.holes.length ? d.holes.length + ' holes' : 'Thru ' + st.n, x, y + 35, 9, { color: C.mute }); y += 46;
    }

    if (d.parts.stats) {
      y += 24; const top = y, gap = 22, w = (CW - 2 * gap) / 3, X = i => M + i * (w + gap), f = (a, b) => b ? a + ' / ' + b : '–';
      const head = (s, i) => text(s, X(i), top, 11.5, { b: true });
      const stat = (k, v, i, yy) => { text(k, X(i), yy, 9); text(v, X(i) + w, yy, 9, { al: 'r', b: true }); line([[X(i), yy + 5], [X(i) + w, yy + 5]], '#e6ece7', 0.5); };
      const bar = (k, v, share, i, yy) => { text(k, X(i), yy, 9); rect(X(i) + 46, yy - 7, w - 46 - 32, 7.5, C.bar); if (share) rect(X(i) + 46, yy - 7, (w - 78) * share, 7.5, C.mid); text(v, X(i) + w, yy, 9, { al: 'r', b: true }); };
      head('Round stats', 0);
      [['Fairways hit', f(st.fwHit, st.fwN)], ['Greens in regulation', f(st.gir, st.n)], ['Putts', st.n ? st.putts : '–'], ['Putts per GIR', st.gir ? (st.puttsGir / st.gir).toFixed(2) : '–'], ['Scrambling', f(st.scrY, st.scrN)], ['Sand saves', f(st.sandY, st.sandN)], ['3-putts', st.three], ['Penalties', st.pen]].forEach(([k, v], i) => stat(k, v, 0, top + 18 + i * 16));
      head('Scoring', 1); let yy = top + 18;
      [3, 4, 5].forEach(p => { const b = st.byPar[p]; if (b[0]) { stat('Par ' + p + 's', (p + b[1] / b[0]).toFixed(2), 1, yy); yy += 16; } });
      yy += 6; text('SCORE MIX', X(1), yy, 7.5, { b: true, color: C.mute });
      [['Eagle+', st.dist.eagle], ['Birdie', st.dist.birdie], ['Par', st.dist.par], ['Bogey', st.dist.bogey], ['Double+', st.dist.dbl]].forEach(([k, v], i) => bar(k, v, st.n ? v / st.n : 0, 1, yy + 15 + i * 14));
      head('Tee shots', 2);
      if (st.fwN) [['Hit', st.fwHit], ['Left', st.fwL], ['Right', st.fwR], ['Short', st.fwS]].forEach(([k, v], i) => bar(k, pct(v, st.fwN) + '%', v / st.fwN, 2, top + 18 + i * 14));
      else text('No fairways recorded.', X(2), top + 18, 9, { color: C.mute });
      y = Math.max(top + 18 + 8 * 16, yy + 15 + 5 * 14);
    }
    text('apexfoundryworks.com/golf', M, H - 26, 8, { color: C.mute });
    return { ops, bottom: y };
  }

  /* ---------- The same shapes as a PDF file, or on a canvas ---------- */
  const num = v => String(Math.round(v * 100) / 100), rgb = h => [1, 3, 5].map(i => num(parseInt(h.slice(i, i + 2), 16) / 255)).join(' ');
  const paint = o => (o.stroke ? rgb(o.stroke) + ' RG ' + num(o.lw) + ' w ' : '') + (o.fill ? rgb(o.fill) + ' rg ' : ''), end = o => o.fill && o.stroke ? 'B' : o.fill ? 'f' : 'S';
  const lit = s => '(' + Array.from(s).map(ch => { const c = code(ch); return c === 40 || c === 41 || c === 92 ? '\\' + String.fromCharCode(c) : c < 127 ? String.fromCharCode(c) : '\\' + c.toString(8); }).join('') + ')';
  function pdf(d) {
    const Y = y => num(H - y), body = page(d).ops.map(o => {
      if (o.k === 'r') return `${paint(o)}${num(o.x)} ${Y(o.y + o.h)} ${num(o.w)} ${num(o.h)} re ${end(o)}`;
      if (o.k === 'l') return `${rgb(o.color)} RG ${num(o.lw)} w ${o.pts.map(([x, y], i) => num(x) + ' ' + Y(y) + (i ? ' l' : ' m')).join(' ')} S`;
      if (o.k === 't') return `BT ${rgb(o.color)} rg /${o.b ? 'F2' : 'F1'} ${num(o.size)} Tf ${num(o.x)} ${Y(o.y)} Td ${lit(o.t)} Tj ET`;
      const { x, y, r } = o, k = r * 0.5523, p = (a, b) => num(x + a) + ' ' + Y(y + b);
      return `${paint(o)}${p(r, 0)} m ${p(r, k)} ${p(k, r)} ${p(0, r)} c ${p(-k, r)} ${p(-r, k)} ${p(-r, 0)} c ${p(-r, -k)} ${p(-k, -r)} ${p(0, -r)} c ${p(k, -r)} ${p(r, -k)} ${p(r, 0)} c h ${end(o)}`;
    }).join('\n');
    const font = n => `<< /Type /Font /Subtype /Type1 /BaseFont /${n} /Encoding /WinAnsiEncoding >>`;
    const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>`, font('Helvetica'), font('Helvetica-Bold'), `<< /Length ${body.length} >>\nstream\n${body}\nendstream`, `<< /Title ${lit(clean(d.course + ', ' + d.date))} /Creator (Golf Stats) >>`];
    let s = '%PDF-1.4\n'; const at = objs.map((o, i) => { const a = s.length; s += `${i + 1} 0 obj\n${o}\nendobj\n`; return a; }), x = s.length;
    s += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map(a => String(a).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${x}\n%%EOF\n`;
    return Uint8Array.from(s, ch => ch.charCodeAt(0)); // everything above is plain ASCII, so characters are bytes
  }
  function draw(canvas, d, scale = 1.5) {
    canvas.width = W * scale; canvas.height = H * scale; const g = canvas.getContext('2d'); g.scale(scale, scale); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    const fin = o => { if (o.fill) { g.fillStyle = o.fill; g.fill(); } if (o.stroke) { g.strokeStyle = o.stroke; g.lineWidth = o.lw; g.stroke(); } };
    page(d).ops.forEach(o => { g.beginPath();
      if (o.k === 'r') { g.rect(o.x, o.y, o.w, o.h); fin(o); }
      else if (o.k === 'c') { g.arc(o.x, o.y, o.r, 0, Math.PI * 2); fin(o); }
      else if (o.k === 'l') { o.pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.strokeStyle = o.color; g.lineWidth = o.lw; g.stroke(); }
      else { g.fillStyle = o.color; g.font = `${o.b ? '700' : '400'} ${o.size}px Helvetica, Arial, sans-serif`; g.fillText(o.t, o.x, o.y, o.w + 1); } });
    return canvas;
  }
  return { page, pdf, draw, W, H };
})();
