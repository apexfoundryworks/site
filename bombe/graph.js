// Lays out the menu: spreads the letters so that linked ones sit about equally far apart, with
// few crossings. Returns edges with their steps, and a point from 0 to 1 for every letter.

export function layOut(crib) {
  const edges = [];
  for (const l of crib.links) {
    const a = Math.min(l.a, l.b), b = Math.max(l.a, l.b), e = edges.find(e => e.a === a && e.b === b);
    if (e) { e.steps.push(l.step); e.loop = true; } else edges.push({ a, b, steps: [l.step], loop: false });
  }
  const names = [...new Set(edges.flatMap(e => [e.a, e.b]))].sort((a, b) => a - b), n = names.length;
  const links = edges.map(e => [names.indexOf(e.a), names.indexOf(e.b)]);
  const distances = skip => {
    const d = names.map((_, i) => names.map((_, j) => i === j ? 0 : 99));
    links.forEach(([a, b], k) => { if (k !== skip) d[a][b] = d[b][a] = 1; });
    for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) d[i][j] = Math.min(d[i][j], d[i][k] + d[k][j]);
    return d;
  };
  links.forEach(([a, b], k) => { if (distances(k)[a][b] < 99) edges[k].loop = true; });
  const d = distances().map(row => row.map(x => x > 90 ? 3.2 : x));

  let seed = 7;   // the same menu always gives the same drawing
  const random = () => (seed = seed * 48271 % 2147483647) / 2147483647;
  const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) > (b[1] - a[1]) * (c[0] - a[0]);
  let best = Infinity, chosen = [];
  for (let attempt = 0; attempt < 24; attempt++) {
    let p = names.map(() => [random() * 5, random() * 3]);
    for (let round = 0; round < 120; round++) p = p.map(([px, py], i) => {
      let x = 0, y = 0, w = 0;
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const dx = px - p[j][0], dy = py - p[j][1], len = Math.max(.01, Math.hypot(dx, dy)), k = 1 / d[i][j] ** 2;
        x += k * (p[j][0] + d[i][j] * dx / len); y += k * (p[j][1] + d[i][j] * dy / len); w += k;
      }
      return w ? [x / w, y / w] : [px, py];
    });
    // Fill the sheet, turning the drawing on its side if it is tall.
    const span = k => { const v = p.map(q => q[k]); return [Math.min(...v), Math.max(.01, Math.max(...v) - Math.min(...v))]; };
    if (span(1)[1] > span(0)[1]) p = p.map(([x, y]) => [y, x]);
    const [x0, sx] = span(0), [y0, sy] = span(1);
    p = p.map(([x, y]) => [(x - x0) / sx * 1.7, (y - y0) / sy]);
    let cost = 0;
    links.forEach(([i, j], k) => {
      const a = p[i], b = p[j];
      for (const [u, v] of links.slice(k + 1)) {
        if (new Set([i, j, u, v]).size === 4 && side(a, b, p[u]) !== side(a, b, p[v]) && side(p[u], p[v], a) !== side(p[u], p[v], b)) cost++;
      }
      p.forEach(([x, y], m) => {      // letters sitting on a line
        if (m === i || m === j) return;
        const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / Math.max(1e-6, dx * dx + dy * dy)));
        if (Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy) < .09) cost += 1.5;
      });
    });
    for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) if (Math.hypot(p[i][0] - p[j][0], p[i][1] - p[j][1]) < .17) cost += 3;
    if (cost < best) { best = cost; chosen = p; }
  }
  return { edges, points: new Map(names.map((a, i) => [a, [chosen[i][0] / 1.7, chosen[i][1]]])) };
}
