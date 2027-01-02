/* Examenspuls Admin · Service Worker nur für Push-Benachrichtigungen (keine Zwischenspeicherung, kein Abfangen von Abrufen).
 * Inhalt der Nachricht: nur Anzahlen („2 neue Tickets · 1 neue Nachricht von Schülern“), nie Namen oder Texte. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = {}; }
  const title = typeof d.title === 'string' ? d.title.slice(0, 80) : 'Examenspuls Admin';
  const body = typeof d.body === 'string' ? d.body.slice(0, 240) : 'Es gibt Neues.';
  e.waitUntil(self.registration.showNotification(title, {
    body,
    icon: '/admin/touch-192.png',
    badge: '/admin/touch-192.png',
    tag: typeof d.tag === 'string' ? d.tag : 'pt-admin',
    renotify: true,
    data: { url: '/admin/' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL('/admin/', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) if (c.url.startsWith(url) && 'focus' in c) return c.focus();
    return self.clients.openWindow(url);
  }));
});
