// Help: shows the golfers' or the trip owner's topics, searches them, and opens the one a link points to.
// A golfer who opened their own link gets only their part, until they ask for the trip owner's too.
// It runs on the directions page, and in the app's Help window. Without it every topic is still there, and folds and opens by itself.
export function help(root) {
  const $ = s => root.querySelector(s), topics = [...root.querySelectorAll('.topic')], sides = ['golfers', 'owner'], q = $('#q');
  const saved = k => { try { return JSON.parse(localStorage.getItem('golftrip.' + k)); } catch { return null; } };
  const golfer = () => saved('src')?.kind === 'sheet' && saved('role') !== 'owner';
  let side = 'owner', all = false; // all: a golfer asked for everything
  const plain = s => s.toLowerCase().replace(/’/g, "'");
  const text = new Map(topics.map(t => [t, plain(t.dataset.words + ' ' + t.textContent)]));
  function show() {
    const words = plain(q.value).split(/\s+/).filter(Boolean), found = topics.filter(t => words.every(w => text.get(t).includes(w))), mine = golfer() && !all, hits = mine ? found.filter(t => !t.closest('#owner')) : found, rest = found.length - hits.length;
    for (const t of topics) { t.hidden = !hits.includes(t); if (words.length) { t.open = !t.hidden && hits.length <= 2; for (const m of t.querySelectorAll('.more')) m.open = t.open && words.every(w => plain(m.textContent).includes(w)); } }
    for (const s of root.querySelectorAll('.topics')) s.hidden = words.length ? ![...s.querySelectorAll('.topic')].some(t => !t.hidden) : sides.includes(s.id) && s.id !== side;
    $('.seg').hidden = words.length > 0 || mine; $('#everything').hidden = !mine || (words.length > 0 && !rest); $('#everything').textContent = words.length ? `Show ${rest} more for the trip owner` : 'Show the trip owner’s topics too'; $('#hits').textContent = !words.length ? '' : hits.length ? `${hits.length} ${hits.length === 1 ? 'topic' : 'topics'}` : 'Nothing found. Try another word.';
    for (const b of root.querySelectorAll('[data-for]')) b.setAttribute('aria-pressed', b.dataset.for === side);
  }
  // Opens one topic and returns it
  function follow(id) {
    const t = id && root.getElementById(id), group = t && t.closest('.topics'); if (!group) return null; if (sides.includes(group.id)) side = group.id; if (group.id === 'owner') all = true;
    q.value = ''; show(); if (t.matches('.topic')) t.open = true; return t;
  }
  function fresh() { side = golfer() ? 'golfers' : 'owner'; all = false; for (const m of root.querySelectorAll('.more')) m.open = false; q.value = ''; for (const t of topics) t.open = false; show(); }
  $('#find').hidden = false; fresh();
  q.addEventListener('input', show); $('#everything').addEventListener('click', () => { all = true; if (!q.value) side = 'owner'; show(); q.focus(); });
  root.addEventListener('click', e => { const b = e.target.closest('[data-for]'); if (b) { side = b.dataset.for; show(); } });
  return { follow, fresh, topics };
}
// On the directions page
if (document.querySelector('.guide')) {
  const { follow, topics } = help(document), here = () => follow(location.hash.slice(1))?.scrollIntoView();
  here(); addEventListener('hashchange', here);
  document.addEventListener('click', e => { const a = e.target.closest('a[href^="#"]'); if (a && a.getAttribute('href') === location.hash) here(); }); // the same link again
  addEventListener('beforeprint', () => topics.forEach(t => { if (!t.hidden) for (const x of [t, ...t.querySelectorAll('.more')]) x.open = true; }));
  // Take me there: the app reads this when it opens
  document.addEventListener('click', e => { const a = e.target.closest('[data-go]'); if (a) try { sessionStorage.setItem('golftrip.go', a.dataset.go); } catch { /* private mode: the app opens where it was */ } });
}
