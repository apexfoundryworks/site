// Help: shows the golfers' or the trip owner's topics, searches them all, and opens the one a link points to.
// Without this file every topic is still there, and folds and opens by itself.
(() => {
  const $ = s => document.querySelector(s), topics = [...document.querySelectorAll('.topic')], sides = ['golfers', 'owner'], q = $('#q');
  const saved = k => { try { return JSON.parse(localStorage.getItem('golftrip.' + k)); } catch { return null; } };
  let side = saved('src')?.kind === 'sheet' && saved('role') !== 'owner' ? 'golfers' : 'owner';
  const plain = s => s.toLowerCase().replace(/’/g, "'");
  const text = new Map(topics.map(t => [t, plain(t.dataset.words + ' ' + t.textContent)]));
  function show() {
    const words = plain(q.value).split(/\s+/).filter(Boolean), hits = topics.filter(t => words.every(w => text.get(t).includes(w)));
    for (const t of topics) { t.hidden = !hits.includes(t); if (words.length) t.open = !t.hidden && hits.length <= 2; }
    for (const s of document.querySelectorAll('.topics')) s.hidden = words.length ? ![...s.querySelectorAll('.topic')].some(t => !t.hidden) : sides.includes(s.id) && s.id !== side;
    $('.seg').hidden = words.length > 0; $('#hits').textContent = !words.length ? '' : hits.length ? `${hits.length} ${hits.length === 1 ? 'topic' : 'topics'}` : 'Nothing found. Try another word.';
    for (const b of document.querySelectorAll('[data-for]')) b.setAttribute('aria-pressed', b.dataset.for === side);
  }
  function follow() {
    const t = document.getElementById(location.hash.slice(1)); if (!t) return;
    const group = t.closest('.topics'); if (!group) return; if (sides.includes(group.id)) side = group.id;
    q.value = ''; show(); if (t.matches('.topic')) t.open = true; t.scrollIntoView();
  }
  $('#find').hidden = false; show(); follow();
  q.addEventListener('input', show); addEventListener('hashchange', follow);
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-for]'), a = e.target.closest('a[href^="#"]');
    if (b) { side = b.dataset.for; show(); } else if (a && a.getAttribute('href') === location.hash) follow(); // the same link again
  });
  addEventListener('beforeprint', () => topics.forEach(t => { if (!t.hidden) t.open = true; }));
})();
