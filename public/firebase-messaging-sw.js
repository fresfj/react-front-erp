/* Firebase Cloud Messaging worker for staff table alerts. */
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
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
