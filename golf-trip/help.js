// Help: shows the golfers' or the trip owner's topics, searches them all, and opens the one a link points to.
// It runs on the directions page, and in the app's Help window. Without it every topic is still there, and folds and opens by itself.
export function help(root) {
  const $ = s => root.querySelector(s), topics = [...root.querySelectorAll('.topic')], sides = ['golfers', 'owner'], q = $('#q');
  const saved = k => { try { return JSON.parse(localStorage.getItem('golftrip.' + k)); } catch { return null; } };
  let side = 'owner';
  const plain = s => s.toLowerCase().replace(/’/g, "'");
  const text = new Map(topics.map(t => [t, plain(t.dataset.words + ' ' + t.textContent)]));
  function show() {
    const words = plain(q.value).split(/\s+/).filter(Boolean), hits = topics.filter(t => words.every(w => text.get(t).includes(w)));
    for (const t of topics) { t.hidden = !hits.includes(t); if (words.length) t.open = !t.hidden && hits.length <= 2; }
    for (const s of root.querySelectorAll('.topics')) s.hidden = words.length ? ![...s.querySelectorAll('.topic')].some(t => !t.hidden) : sides.includes(s.id) && s.id !== side;
    $('.seg').hidden = words.length > 0; $('#hits').textContent = !words.length ? '' : hits.length ? `${hits.length} ${hits.length === 1 ? 'topic' : 'topics'}` : 'Nothing found. Try another word.';
    for (const b of root.querySelectorAll('[data-for]')) b.setAttribute('aria-pressed', b.dataset.for === side);
  }
  // Opens one topic and returns it
  function follow(id) {
    const t = id && root.getElementById(id), group = t && t.closest('.topics'); if (!group) return null; if (sides.includes(group.id)) side = group.id;
    q.value = ''; show(); if (t.matches('.topic')) t.open = true; return t;
  }
  function fresh() { side = saved('src')?.kind === 'sheet' && saved('role') !== 'owner' ? 'golfers' : 'owner'; q.value = ''; for (const t of topics) t.open = false; show(); }
  $('#find').hidden = false; fresh();
  q.addEventListener('input', show);
  root.addEventListener('click', e => { const b = e.target.closest('[data-for]'); if (b) { side = b.dataset.for; show(); } });
  return { follow, fresh, topics };
}
// On the directions page
if (document.querySelector('.guide')) {
  const { follow, topics } = help(document), here = () => follow(location.hash.slice(1))?.scrollIntoView();
  here(); addEventListener('hashchange', here);
  document.addEventListener('click', e => { const a = e.target.closest('a[href^="#"]'); if (a && a.getAttribute('href') === location.hash) here(); }); // the same link again
  addEventListener('beforeprint', () => topics.forEach(t => { if (!t.hidden) t.open = true; }));
}
