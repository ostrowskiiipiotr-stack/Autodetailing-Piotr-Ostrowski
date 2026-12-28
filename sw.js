// Network first: visitors always get the current page, the cache is only used offline.
const CACHE = 'site-v14';
const FILES = ['/', '/pl/', '/en/', '/site.css', '/site.js', '/impressum.html', '/datenschutz.html', '/legal.css', '/fonts/fonts.css', '/icons/icon.svg',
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
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  e.respondWith(fetch(e.request).then(res => {
    if (res.ok) {
      const copy = res.clone();
      e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy)));
    }
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(hit => hit || Response.error())));
});

// Owner's notifications: the push itself is empty, the text comes from the panel's API
self.addEventListener('push', e => {
  e.waitUntil(fetch('/api/admin/notice').then(r => (r.ok ? r.json() : null)).catch(() => null).then(n => self.registration.showNotification(
    n?.title || 'Detailing Panel', { body: n?.body || 'Masz nowe powiadomienie w panelu.', icon: '/icons/icon-192.png', badge: '/icons/badge.png', tag: String(n?.at || 'notice'), data: n?.url || '/panel/' })));
});

// Asks an open page whether it runs as an installed app
const isApp = client => new Promise(resolve => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = e => resolve(e.data === true);
  setTimeout(resolve, 500, false);
  client.postMessage('is-app', [port2]);
});

// Opens the panel in the app. A panel left open in a browser tab is not used.
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    const panels = (await self.clients.matchAll({ type: 'window' })).filter(c => new URL(c.url).pathname.startsWith('/panel'));
    const apps = await Promise.all(panels.map(isApp));
    const app = panels[apps.indexOf(true)];
    if (app) app.postMessage({ open: e.notification.data });
    return app ? app.focus() : self.clients.openWindow(e.notification.data);
  })());
});
