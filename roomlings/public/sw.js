// Roomlings's offline cache: built files cache-first (their names change with every build), the page network-first.
const CACHE = 'roomlings-v2';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('roomlings-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || !url.href.startsWith(registration.scope) || url.pathname.startsWith('/api/')) return;
  const keep = res => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); } return res; };
  const at = url.pathname.slice(new URL(registration.scope).pathname.length);
  if (/^(assets|models|tex|icons)\//.test(at)) {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(keep)));
  } else {
    e.respondWith(fetch(req).then(keep).catch(() => caches.match(req).then(hit => hit || caches.match(registration.scope))));
  }
});
