// Offline copy of the Bombe page, with the files it shares with the Enigma page. Change CACHE
// when files are renamed or removed.
const CACHE = 'bombe-v1';
const FILES = ['./', 'style.css', 'app.js', 'solver.js', 'worker.js', 'graph.js', 'examples.js', 'language-data.js', 'icons/icon-192.png', 'manifest.webmanifest',
  ...['bank', 'desk', 'letters', 'drum_I', 'drum_II', 'drum_III', 'drum_IV', 'drum_V'].map(n => `art/${n}.webp`),
  ...['base.css', 'engine.js', 'ui.js', 'words.js', 'words-en.txt', 'words-de.txt', 'fonts/courier-prime-latin-400-normal.woff2',
    'fonts/courier-prime-latin-700-normal.woff2', 'fonts/cutive-latin-400-normal.woff2'].map(f => '../enigma/' + f)];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
// Clear only this page's own old copies: the other apps keep theirs on the same address.
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('bombe-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
// The network first, so that a new version shows up at once, and the copy when there is none.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok && r.status !== 206) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy))); }
    return r;
  }).catch(async () => await caches.match(e.request, { ignoreSearch: true }) || Response.error()));
});
