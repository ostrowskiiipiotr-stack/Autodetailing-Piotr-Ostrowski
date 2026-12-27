// Network first: visitors always get the current page, the cache is only used offline.
const CACHE = 'site-v1';
const FILES = ['/', '/impressum.html', '/datenschutz.html', '/legal.css', '/fonts/fonts.css', '/icons/icon.svg',
  '/fonts/montserrat-latin-wght-normal.woff2', '/fonts/montserrat-latin-ext-wght-normal.woff2',
  '/fonts/cormorant-garamond-latin-300-normal.woff2', '/fonts/cormorant-garamond-latin-ext-300-normal.woff2'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(res => {
    if (res.ok) {
      const copy = res.clone();
      e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy)));
    }
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(hit => hit || Response.error())));
});
