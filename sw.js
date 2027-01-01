/* Xeron service worker — app shell so the installed app opens fast and works offline for the shell */
const CACHE = 'xeron-shell-v1';
const CORE = ['/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/icon-180.png'];

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).catch(() => {}));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE && k.indexOf('xeron-shell-') === 0).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf('/api/') === 0 || url.pathname.indexOf('/uploads/') === 0 || url.pathname === '/sw.js') return;

  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then(res => {
        try { const copy = res.clone(); caches.open(CACHE).then(c => c.put('/', copy)).catch(() => {}); } catch (err) {}
        return res;
      }).catch(() => caches.match('/').then(r => r || caches.match(req)))
    );
    return;
  }

  e.respondWith(
    caches.match(req).then(hit => hit || fetch(req).then(res => {
      if (res && res.ok && (url.pathname.indexOf('/icon-') === 0 || url.pathname === '/manifest.webmanifest')) {
        try { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {}); } catch (err) {}
      }
      return res;
    }))
  );
});
