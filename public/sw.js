// BBCC SKILL HUB — Service Worker: app-shell caching, offline fallback, push notifications
const CACHE = 'bbcc-shell-v18';
const PRECACHE = ['/offline', '/icons/icon-192.png', '/icons/icon-512.png', '/manifest.json'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

// Pages: network first (always fresh), offline page if the network is down.
// Same-origin images/fonts/icons: cache first. APIs, uploads and non-GET requests are never touched.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/') || url.pathname.startsWith('/data/') && url.pathname.endsWith('.json')) return;

  if (req.mode === 'navigate') {
    event.respondWith(fetch(req).catch(() => caches.match('/offline')));
    return;
  }
  if (/\.(png|jpe?g|svg|webp|ico|woff2?)$/i.test(url.pathname)) {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      }).catch(() => hit))
    );
  }
});

// ============================================================
// WEB PUSH NOTIFICATION RECEIVER & CLICK HANDLER
// ============================================================
self.addEventListener('push', (event) => {
  let data = {
    title: 'BBCC SKILL HUB',
    body: 'नया अपडेट उपलब्ध है। देखने के लिए टैप करें।',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    url: '/'
  };

  if (event.data) {
    try {
      data = Object.assign(data, event.data.json());
    } catch (e) {
      data.body = event.data.text();
    }
  }

  const isCall = (data.url && (data.url.includes('/call') || data.url.includes('call.html')));

  const options = {
    body: data.body,
    icon: data.icon || '/icons/icon-192.png',
    badge: data.badge || '/icons/icon-192.png',
    vibrate: data.vibrate || (isCall ? [500, 250, 500, 250, 500, 250, 500] : [200, 100, 200]),
    tag: isCall ? 'bbcc-live-call' : 'bbcc-notification',
    renotify: true,
    requireInteraction: isCall ? true : false,
    data: {
      url: data.url || '/'
    },
    actions: isCall ? [
      { action: 'open', title: 'कॉल उठाएं 📞' },
      { action: 'close', title: 'काटें ✕' }
    ] : [
      { action: 'open', title: 'देखें 📖' },
      { action: 'close', title: 'बंद करें ✕' }
    ]
  };

  event.waitUntil(
    self.registration.showNotification(data.title, options)
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  if (event.action === 'close') return;

  const targetUrl = (event.notification.data && event.notification.data.url) ? event.notification.data.url : '/';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.includes(self.location.origin) && 'focus' in client) {
          try { client.postMessage({ type: 'PUSH_NAV', url: targetUrl }); } catch (e) {}
          if ('navigate' in client) client.navigate(targetUrl).catch(() => {});
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});
