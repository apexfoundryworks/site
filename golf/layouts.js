/* Course layouts: draws a course or one hole from its map file (layouts/<course id>.json). No page access, like
   courselist.js; golf.js loads the files and puts the drawings on screen. window.GolfLayouts.
   File: { v, at: [lat, lon], s: [[kind, [x, y, x, y…]]…], m, p, n, h }. x and y are yards east and north of `at`.
   kind: w water, f fairway, g green, t tee, b bunker. m: 1 when another course of the club is on the map too.
   p: 1 when some greens or many fairways are missing.
   h is there when the holes are numbered: { g: [x, y] green, b: line from the back tee (no green end), t: the same for
   each set of tees }. n: 'map' (the map has the numbers) or 'card' (worked out from the scorecard's yards). */
(() => {
  const COLOR = { r: '#cfdfc4', w: '#9fcbe6', f: '#93c07d', g: '#4f9a55', t: '#6fa866', b: '#f3e6b9' };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pairs = a => { const o = []; for (let i = 0; i + 1 < a.length; i += 2) o.push([a[i], a[i + 1]]); return o; };
  const n1 = v => Math.round(v * 10) / 10, far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  // Yards on the map to a spot on screen: turn by ang, k pixels a yard, the map's (ox, oy) at (tx, ty).
  const view = (ang, k, ox, oy, tx, ty) => { const a = Math.cos(ang), b = Math.sin(ang); return ([x, y]) => { const u = x - ox, v = y - oy; return [n1(tx + (u * a - v * b) * k), n1(ty - (u * b + v * a) * k)]; }; };
  const shapes = (L, m) => L.s.map(([k, p]) => `<polygon points="${pairs(p).map(q => m(q).join()).join(' ')}" fill="${COLOR[k]}"${k === 'g' ? ' stroke="#3d8245"' : k === 'b' ? ' stroke="#d9c88e" stroke-width=".8"' : ''}/>`).join('');
  const line = (pts, o) => `<polyline points="${pts.map(q => q.join()).join(' ')}" fill="none" ${o}/>`;
  // The line for a set of tees, green end included. No tees on the map for that color: the line from the back tee.
  const lineOf = (h, tee) => { const t = h.t[tee] && h.t[tee].length ? h.t[tee] : h.b; return t.length ? { pts: pairs(t).concat([h.g]), own: t !== h.b } : null; };
  const tag = (x, y, t, bg, fg) => `<g><rect x="${n1(x - t.length * 3.9 - 5)}" y="${n1(y - 9.5)}" width="${n1(t.length * 7.8 + 10)}" height="19" rx="9.5" fill="${bg}" stroke="#183d2b" stroke-opacity=".25"/><text x="${n1(x)}" y="${n1(y + 4.3)}" text-anchor="middle" font-size="12.5" font-weight="750" fill="${fg}">${t}</text></g>`;

  /* The whole course, turned on its side when that fills the space better. o: { w, h, tee, color, sel, name, act }.
     Each numbered hole is a button with data-act=o.act and data-n. */
  function course(L, o) {
    const pts = L.s.filter(s => s[0] !== 'w').flatMap(s => pairs(s[1])), xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const lo = a => a.reduce((x, y) => Math.min(x, y)), hi = a => a.reduce((x, y) => Math.max(x, y));
    const x0 = lo(xs), x1 = hi(xs), y0 = lo(ys), y1 = hi(ys), turn = (x1 - x0 > y1 - y0) !== (o.w > o.h);
    const k = Math.min((o.w - 44) / (turn ? y1 - y0 : x1 - x0), (o.h - 44) / (turn ? x1 - x0 : y1 - y0)), m = view(turn ? Math.PI / 2 : 0, k, (x0 + x1) / 2, (y0 + y1) / 2, o.w / 2, o.h / 2);
    const r = o.w < 500 ? 11 : 13;
    const spots = (L.h || []).map(h => m(h.g));
    // Two greens close together: push their numbers apart so both can be read and tapped.
    for (let pass = 0; pass < 30; pass++) for (let i = 0; i < spots.length; i++) for (let j = i + 1; j < spots.length; j++) {
      const a = spots[i], b = spots[j], d = far(a, b) || .1, gap = r * 2 + 2 - d; if (gap <= 0) continue;
      const ux = d > .1 ? (b[0] - a[0]) / d : 1, uy = d > .1 ? (b[1] - a[1]) / d : 0; spots[i] = [n1(a[0] - ux * gap / 2), n1(a[1] - uy * gap / 2)]; spots[j] = [n1(b[0] + ux * gap / 2), n1(b[1] + uy * gap / 2)];
    }
    const holes = (L.h || []).map((h, i) => {
      const on = o.sel === i + 1, l = lineOf(h, o.tee), a = l && l.pts.map(m), [x, y] = spots[i];
      return { on, svg: `<g data-act="${o.act}" data-n="${i + 1}" role="button" tabindex="0" aria-label="Hole ${i + 1}"${on ? ' aria-current="true"' : ''}>${a ? line(a, 'stroke="#fff" stroke-opacity="0" stroke-width="24" pointer-events="stroke"') + line(a, on ? 'stroke="#183d2b" stroke-width="3"' : 'stroke="#fff" stroke-width="1.8" stroke-dasharray="4 3"') + `<circle cx="${a[0][0]}" cy="${a[0][1]}" r="3.4" fill="${l.own ? o.color : '#fff'}" stroke="#183d2b"/>` : ''}<circle cx="${x}" cy="${y}" r="${r + 7}" fill="transparent"/><circle cx="${x}" cy="${y}" r="${r}" fill="${on ? '#183d2b' : '#fff'}" stroke="#183d2b" stroke-width="1.5"/><text x="${x}" y="${n1(y + r * .38)}" text-anchor="middle" font-size="${n1(r * 1.1)}" font-weight="800" fill="${on ? '#fff' : '#183d2b'}">${i + 1}</text></g>` };
    }).sort((a, b) => a.on - b.on).map(x => x.svg).join('');
    return `<svg class="laymap" viewBox="0 0 ${o.w} ${o.h}" role="group" aria-label="Map of ${esc(o.name)}"><rect width="100%" height="100%" fill="${COLOR.r}"/>${shapes(L, m)}${holes}<g transform="translate(${o.w - 24} 28) rotate(${turn ? -90 : 0})" aria-hidden="true"><circle r="15" fill="#fff" opacity=".9"/><path d="M0-11 5 3 0 0-5 3z" fill="#183d2b"/><text y="12" text-anchor="middle" font-size="8.5" font-weight="800" fill="#183d2b">N</text></g></svg>`;
  }
  // Bunkers beside the line, as yards from the tee: [near edge, far edge, x, y], nearest first. Only the ones a tee shot can reach.
  function bunkers(L, h, tee) {
    const l = lineOf(h, tee); if (!l) return [];
    const off = p => Math.min(...l.pts.slice(1).map((b, i) => { const a = l.pts[i], d = far(a, b) || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / d / d)); return far(p, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }));
    return L.s.filter(s => s[0] === 'b').map(s => pairs(s[1])).filter(p => p.some(q => off(q) < 45) && !p.some(q => far(q, h.g) < 45)).map(p => { const d = p.map(q => far(q, l.pts[0])); return [Math.round(Math.min(...d)), Math.round(Math.max(...d)), p.reduce((a, q) => a + q[0], 0) / p.length, p.reduce((a, q) => a + q[1], 0) / p.length]; })
      .filter(b => b[0] > 150 && b[0] < 330).sort((a, b) => a[0] - b[0]);
  }
  /* One hole, tee at the bottom and green at the top; side: tee on the left, for the strip on the Play screen.
     o: { w, h, n, par, tee, colors: { tee name: color }, side }. Circles are 100, 150 and 200 yards from the green. */
  let ids = 0;
  function hole(L, o) {
    const h = L.h[o.n - 1], l = lineOf(h, o.tee), g = h.g, a = l ? l.pts[0] : [g[0], g[1] - 200], len = Math.max(60, far(a, g)), dir = Math.atan2(g[1] - a[1], g[0] - a[0]), side = o.side;
    // A dogleg can swing wider than the tee and green: fit the whole line across too.
    const P = l ? l.pts : [a, g], across = Math.max(...P.map(p => Math.abs((p[0] - a[0]) * -Math.sin(dir) + (p[1] - a[1]) * Math.cos(dir))));
    const k = Math.min(((side ? o.w - 54 : o.h - 94)) / len, ((side ? o.h : o.w) / 2 - 20) / Math.max(1, across), side ? .72 : 1.55), m = view((side ? 0 : Math.PI / 2) - dir, k, (a[0] + g[0]) / 2, (a[1] + g[1]) / 2, o.w / 2, o.h / 2);
    const G = m(g), pts = P.map(m), id = 'lay' + (++ids); let over = '';
    if (!side && l) {
      if (o.par > 3) for (const y of [100, 150, 200]) { if (y > len - 130) continue;
        const r = y * k, dx = Math.min(r * .8, o.w - 26 - G[0]); over += `<circle cx="${G[0]}" cy="${G[1]}" r="${n1(r)}" fill="none" stroke="#fff" stroke-width="1.4" stroke-dasharray="2 5"/>` + tag(G[0] + dx, G[1] + Math.sqrt(r * r - dx * dx), String(y), '#fff', '#183d2b'); }
      const used = [];
      if (o.par > 3) for (const b of bunkers(L, h, o.tee)) { const q = m([b[2], b[3]]); if (q[0] < 8 || q[0] > o.w - 8 || used.some(v => Math.abs(v - q[1]) < 26) || used.length > 3) continue; used.push(q[1]);
        const x = q[0] < o.w / 2 ? Math.max(38, q[0] - 44) : Math.min(o.w - 38, q[0] + 44); over += `<line x1="${q[0]}" y1="${q[1]}" x2="${n1(x)}" y2="${q[1]}" stroke="#7a5b00" stroke-width="1.2"/>` + tag(x, q[1], b[0] + '–' + b[1], '#fff6d8', '#5c4500'); }
    }
    const dot = (p, r, c, w) => `<circle cx="${p[0]}" cy="${p[1]}" r="${r}" fill="${c}" stroke="#183d2b" stroke-width="${w}"/>`;
    const others = side ? '' : Object.keys(h.t).filter(t => t !== o.tee && h.t[t].length).map(t => dot(m(h.t[t]), 4, o.colors[t] || '#fff', 1)).join('');
    return `<svg class="holemap" viewBox="0 0 ${o.w} ${o.h}" role="img" aria-label="Map of hole ${o.n}"><defs><clipPath id="${id}"><rect width="${o.w}" height="${o.h}"/></clipPath></defs><g clip-path="url(#${id})"><rect width="${o.w}" height="${o.h}" fill="${COLOR.r}"/>${shapes(L, m)}${l ? line(pts, 'stroke="#fff" stroke-width="2.4"') : ''}${over}${others}${l ? dot(pts[0], side ? 6 : 7.5, l.own ? o.colors[o.tee] || '#fff' : '#fff', 2.4) : ''}<path d="M${G[0]} ${G[1]}v-${side ? 17 : 24}l${side ? 11 : 15} ${side ? 5 : 7}-${side ? 11 : 15} ${side ? 5 : 6}" fill="#b3261e" stroke="#183d2b" stroke-width="1.6" stroke-linejoin="round"/></g></svg>`;
  }
  // Is this a map file we can draw?
  const good = L => !!L && L.v === 1 && Array.isArray(L.s) && L.s.some(s => s[0] === 'g') && (!L.h || L.h.every(h => h.g && h.b && h.t));
  window.GolfLayouts = { course, hole, bunkers, good, ownTee: (L, n, tee) => !!(L.h && L.h[n - 1].t[tee] && L.h[n - 1].t[tee].length) };
})();
