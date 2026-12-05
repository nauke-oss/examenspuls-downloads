// Examenspuls Web-App – Offline-Speicher der App-Schale (Version 0.1.0, Inhalte 308a3f10756a)
const CACHE = 'ep-app-ba0e111bb1';
const CORE = ['./', './index.html', './app-50f7a260f9.js', './app-53f8f26516.css', './manifest.webmanifest', './icon-192.png', './apple-touch-icon.png', './icon.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('ep-app-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.pathname.startsWith('/app/')) return;
  if (u.pathname.endsWith('.bin')) return; // Inhaltsdatei: nur übers Netz, Ablage in IndexedDB
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).then(r => { const cp = r.clone(); caches.open(CACHE).then(c => c.put('./index.html', cp)); return r; })
      .catch(() => caches.match('./index.html')));
    return;
  }
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)));
});
