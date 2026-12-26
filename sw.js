// Keeps the app and the last data it loaded available with no signal.
const SHELL = 'wahoo-shell-3', DATA = 'wahoo-data-1', FILES = ['./', 'index.html', 'app.js', 'model.js', 'live.js', 'feed.json', 'depth.json', 'structure.json', 'water.png', 'photo.jpg', 'manifest.webmanifest', 'icon-192.png'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES))); });
self.addEventListener('activate', e => e.waitUntil((async () => { for (const k of await caches.keys()) if (![SHELL, DATA].includes(k)) await caches.delete(k); await clients.claim(); })()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith('http')) return;
  const own = new URL(e.request.url).origin === location.origin;
  e.respondWith((async () => {
    const c = await caches.open(own ? SHELL : DATA), saved = await c.match(e.request, { ignoreSearch: own });
    const net = fetch(e.request).then(async r => { if (r.ok) { await c.put(e.request, r.clone()).catch(() => {}); if (!own) { const k = await c.keys(); if (k.length > 60) await c.delete(k[0]); } } return r; });
    if (!saved) return net;
    return Promise.race([net.catch(() => saved), new Promise(r => setTimeout(() => r(saved), 8000))]);
  })());
});
