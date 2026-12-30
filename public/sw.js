/* Lightweight PWA Service Worker for installability ("Use web apps - Computer" & Mobile) */
const CACHE_NAME = 'erp-pwa-shell-v1';

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache.addAll(['/favicon/site.webmanifest', '/favicon/android-chrome-192x192.png']).catch(() => {})
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  // Nunca interceptar chamadas externas (Firebase, Mapbox, APIs)
  if (url.origin !== self.location.origin) return;

  // Network-first para navegação SPA (mantém sempre a versão mais recente do app)
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() => caches.match('/index.html'))
    );
  }
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = {};
  }

  const notification = payload.notification || {};
  const data = payload.data || {};
  const title = notification.title || data.title || 'Chamado de mesa';
  const body = notification.body || data.body || 'Uma mesa precisa de atendimento.';
  const tableId = data.tableId || '';
  const url = data.url || (tableId
    ? `/dashboard/pos/tables?tableId=${encodeURIComponent(tableId)}`
    : '/dashboard/pos/tables');

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/favicon/android-chrome-192x192.png',
      badge: '/favicon/android-chrome-192x192.png',
      tag: data.alertId || 'table-alert',
      renotify: true,
      requireInteraction: true,
      vibrate: [220, 80, 220, 80, 420],
      data: { url, tableId },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url || '/dashboard/pos/tables';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      const existing = clients.find((client) => 'focus' in client);
      if (existing) {
        existing.focus();
        if ('navigate' in existing) {
          return existing.navigate(url);
        }
        return undefined;
      }
      return self.clients.openWindow(url);
    })
  );
});
