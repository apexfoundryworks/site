// Typewriter offline copy. The network comes first, so a new version shows at once; with no signal the saved copy opens.
const CACHE = 'typewriter-1.4';
const V = '?v=1.4';
const FILES = ['./', 'style.css' + V, 'engine.js' + V, 'machine.js' + V, 'app.js' + V, 'manifest.webmanifest', 'fonts/SpecialElite-Regular.ttf', 'fonts/CourierPrime-Regular.ttf', 'icons/icon-192.png', '../assets/back-to-apps.js'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())); });
// Only this app's old caches: the other apps keep theirs on the same address.
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('typewriter-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const open = e.request.mode === 'navigate';
  e.respondWith(fetch(e.request).catch(async () => {
    const cache = await caches.open(CACHE);
    return await cache.match(e.request, { ignoreSearch: open }) || (open && await cache.match('./')) || Response.error();
  }));
});
