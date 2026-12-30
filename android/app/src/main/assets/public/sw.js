// BBCC SKILL HUB — Service Worker: offline-first app shell, PDF cache, push notifications
const CACHE = 'bbcc-shell-v139';
const PDF_CACHE = 'bbcc-pdfs-v1';
const PRECACHE = [
  '/',
  '/index.html',
  '/omr-generator.html',
  '/app.js',
  '/app.css',
  '/pwa.js',
  '/manifest.json',
  '/offline',
  '/icons/icon-192.png?v=3',
  '/icons/icon-512.png?v=3'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== PDF_CACHE).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

// Offline-first strategy:
// - Pages (navigate): network-first, fallback to cached app shell ('/' or '/index.html') so app opens offline!
// - PDFs & /api/files/* (excluding /link) & pdf.js CDN: cached into PDF_CACHE so opened PDFs work offline.
// - app.js / app.css / pwa.js / manifest.json: network-first, fallback to cache.
// - Images/icons/fonts: cache-first.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Cache pdf.js CDN library for offline PDF rendering
  if (url.hostname === 'cdnjs.cloudflare.com' && url.pathname.includes('/pdf.js/')) {
    event.respondWith(
      caches.open(PDF_CACHE).then((cache) =>
        cache.match(req).then((hit) => hit || fetch(req).then((res) => {
          if (res.ok) cache.put(req, res.clone());
          return res;
        }).catch(() => hit))
      )
    );
    return;
  }

  if (url.origin !== self.location.origin) return;

  // Cache binary PDF / file downloads (never cache auth/mutation APIs or /link endpoints)
  const isPdfFile = /\.pdf(\?|$)/i.test(url.pathname + url.search) ||
    (url.pathname.startsWith('/api/files/') && !url.pathname.endsWith('/link'));
  if (isPdfFile) {
    event.respondWith(
      caches.open(PDF_CACHE).then((cache) =>
        cache.match(req).then((hit) =>
          fetch(req).then((res) => {
            if (res.ok) cache.put(req, res.clone());
            return res;
          }).catch(() => hit || new Response('Offline PDF not cached yet', { status: 503 }))
        )
      )
    );
    return;
  }

  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/') || (url.pathname.startsWith('/data/') && url.pathname.endsWith('.json'))) return;

  if (/^\/(about|about-us|terms|terms-and-conditions|privacy|privacy-policy)\/?$/i.test(url.pathname)) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('/', copy)); }
        return res;
      }).catch(() => caches.match('/').then((h) => h || caches.match('/index.html')).then((h) => h || caches.match('/offline')))
    );
    return;
  }

  if (/\.(js|css|json)$/i.test(url.pathname)) {
    event.respondWith(
      fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      }).catch(() => caches.match(req))
    );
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
    icon: '/icons/icon-192.png?v=3',
    badge: '/icons/icon-192.png?v=3',
    url: '/'
  };

  if (event.data) {
    try {
      const raw = event.data.json();
      if (raw.notification && typeof raw.notification === 'object') {
        if (raw.notification.title) data.title = raw.notification.title;
        if (raw.notification.body) data.body = raw.notification.body;
        if (raw.notification.icon) data.icon = raw.notification.icon;
      }
      if (raw.data && typeof raw.data === 'object') {
        data = Object.assign(data, raw.data);
      }
      data = Object.assign(data, raw);
      if (raw.fcmOptions && raw.fcmOptions.link) data.url = raw.fcmOptions.link;
    } catch (e) {
      data.body = event.data.text();
    }
  }

  const targetUrl = String(data.url || '/');
  const isHighUrgent = targetUrl.includes('/call') || targetUrl.includes('call.html') || targetUrl.includes('joinLive=1') || targetUrl.includes('openChat=');

  const normIcon = (!data.icon || data.icon === '/icons/icon-192.png' || data.icon === '/icons/icon-192.png?v=2') ? '/icons/icon-192.png?v=3' : data.icon;
  const normBadge = (!data.badge || data.badge.includes('badge-96.png') || data.badge === '/icons/icon-192.png' || data.badge === '/icons/icon-192.png?v=2') ? '/icons/icon-192.png?v=3' : data.badge;
  const options = {
    body: data.body,
    icon: normIcon,
    badge: normBadge,
    vibrate: data.vibrate || (isHighUrgent ? [500, 200, 500, 200, 500] : [200, 100, 200]),
    tag: isHighUrgent ? ('bbcc-urgent-' + Date.now()) : (data.tag || 'bbcc-notification'),
    renotify: true,
    requireInteraction: isHighUrgent,
    data: {
      url: targetUrl
    },
    actions: targetUrl.includes('joinLive=1') ? [
      { action: 'open', title: '📺 View Live' },
      { action: 'close', title: 'बंद करें ✕' }
    ] : (targetUrl.includes('/call') ? [
      { action: 'open', title: 'कॉल उठाएं 📞' },
      { action: 'close', title: 'काटें ✕' }
    ] : [
      { action: 'open', title: 'देखें 📖' },
      { action: 'close', title: 'बंद करें ✕' }
    ])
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

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil((async () => {
    try {
      const reg = self.registration;
      const pkRes = await fetch('/api/push/key');
      const { publicKey } = await pkRes.json();
      if (!publicKey) return;
      const pad = '='.repeat((4 - (publicKey.length % 4)) % 4);
      const raw = atob(String(publicKey).replace(/-/g, '+').replace(/_/g, '/') + pad);
      const keyBytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) keyBytes[i] = raw.charCodeAt(i);
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes });
      await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscription: sub.toJSON() })
      });
    } catch (e) {}
  })());
});
