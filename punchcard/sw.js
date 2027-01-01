// Offline copy of Punch Card. Change CACHE when files are renamed or removed.
const CACHE = 'punchcard-v1';
const FILES = ['./', 'style.css', 'app.js', 'cards.js', 'draw.js', 'engine.js', 'files.js', 'help.js', 'job.js', 'keypunch.js', 'pictures.js', 'print.js', 'read.js', 'run.js', 'secret.js',
  'sheets.js', 'site.js', 'sound.js', 'store.js', 'tape.js', 'ui.js', 'wasi.js', 'worker.js', 'vendor/preact-htm.js', 'punchcard.wasm', 'manifest.webmanifest', 'icons/icon-192.png', '/assets/back-to-apps.js', '/assets/install.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
// Clear only this page's own old copies: the other apps keep theirs on the same address.
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('punchcard-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
// The network first, so that a new version shows up at once, and the copy when there is none.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok && r.status !== 206) { const copy = r.clone(); e.waitUntil(keep(e.request, copy)); }
    return r;
  }).catch(async () => await (await caches.open(CACHE)).match(e.request, { ignoreSearch: true }) || Response.error()));
});
// The engine is 15 MB, so a copy that has not changed is not written again.
async function keep(request, response) {
  const cache = await caches.open(CACHE), old = await cache.match(request), tag = response.headers.get('etag');
  if (old && tag && old.headers.get('etag') === tag) return response.body?.cancel();
  await cache.put(request, response);
}
