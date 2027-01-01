// Offline copy of the Enigma page. Change CACHE when files are renamed or removed.
const CACHE = 'enigma-v1';
const FILES = ['./', 'base.css', 'style.css', 'app.js', 'engine.js', 'ui.js', 'words.js', 'help.js', 'words-en.txt', 'words-de.txt', 'art/layout.json',
  'fonts/courier-prime-latin-400-normal.woff2', 'fonts/courier-prime-latin-700-normal.woff2', 'fonts/cutive-latin-400-normal.woff2',
  ...[0, 1, 2, 3, 4, 5, 6].flatMap(n => [`art/view${n}.webp`, `art/pieces${n}.webp`]), 'icons/icon-192.png', 'manifest.webmanifest'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
// Clear only this page's own old copies: the other apps keep theirs on the same address.
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('enigma-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
// The network first, so that a new version shows up at once, and the copy when there is none.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok && r.status !== 206) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy))); }
    return r;
  }).catch(async () => await caches.match(e.request, { ignoreSearch: true }) || Response.error()));
});
