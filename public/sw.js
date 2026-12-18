// BBCC SKILL HUB — Service Worker: app-shell caching, offline fallback, push notifications
const CACHE = 'bbcc-shell-v23';
const PRECACHE = ['/offline', '/icons/icon-192.png?v=3', '/icons/icon-512.png?v=3', '/manifest.json'];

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
