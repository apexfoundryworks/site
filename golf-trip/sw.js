// Keeps the app on each device, so it opens without a signal. app.js keeps the trip itself.
// Each version has a cache of its own, filled all at once, so a page never gets a mix of two versions.
// VERSION must match the one in app.js: a new number here is what makes devices fetch the new files.
const VERSION = '1.29', CACHE = 'golf-trip-' + VERSION;
const FILES = ['./', 'app.js', 'lists.js', 'sample.js', 'style.css', 'sheet-script.js', 'trips-script.js', 'how-to.html', 'help.js', 'request.js', 'features.js', 'once.js', 'leaflet/leaflet.js', 'leaflet/leaflet.css', 'golf-trip-starter.xlsx', 'manifest.webmanifest',
  'fonts/barlow-latin-400-normal.woff2', 'fonts/barlow-latin-600-normal.woff2', 'fonts/barlow-latin-700-normal.woff2', 'fonts/barlow-condensed-latin-700-normal.woff2', 'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png'];
const SHARED = ['/assets/back-to-apps.js', '/assets/install.js']; // every app's, so they change without a new version here
const HOME = new URL('./', location).pathname;

self.addEventListener('install', e => e.waitUntil((async () => {
  const got = await Promise.all([...FILES, ...SHARED].map(async f => { const r = await fetch(f, { cache: 'reload' }); if (!r.ok) throw new Error(f); return [f, r]; }));
  // Just after a release, the site can still hand out the old app. Then this fails, and the browser tries again later
  if (!(await got.find(x => x[0] === 'app.js')[1].clone().text()).includes(`const VERSION = '${VERSION}'`)) throw new Error('not out yet');
  const c = await caches.open(CACHE); await Promise.all(got.map(([f, r]) => c.put(f, r))); await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('golf-trip-') && k !== CACHE) await caches.delete(k); // the other apps keep theirs on the same address
  await self.clients.claim();
})()));

self.addEventListener('fetch', e => {
  const q = e.request, url = new URL(q.url), shared = SHARED.includes(url.pathname); if (q.method !== 'GET' || url.origin !== location.origin || !(shared || url.pathname.startsWith(HOME))) return;
  if (url.search === '?now') return; // the app is asking the site itself for its version
  const key = url.pathname === HOME + 'index.html' ? HOME : url.pathname; // what comes after ? and # doesn't matter
  e.respondWith((async () => {
    const c = await caches.open(CACHE), had = await c.match(key), get = async () => { const r = await fetch(q); if (r.ok && (shared || key.startsWith(HOME + 'pictures/'))) await c.put(key, r.clone()); return r; };
    if (!had) return get(); if (shared) e.waitUntil(get().catch(() => {})); return had;
  })());
});
