// Examenspuls Web-App – Offline-Speicher der App-Schale (Version 0.2.289, Inhalte 71fd663aa285)
const CACHE = 'ep-app-9336581bcc';
const SOUNDS = ["/app/sounds/alarm-f4ac70c2b4.mp3","/app/sounds/ambient-21c755de3f.mp3","/app/sounds/baby-df6395ad51.mp3","/app/sounds/breath-358550ffac.mp3","/app/sounds/charge-a064209dfa.mp3","/app/sounds/cough-9a01d3452c.mp3","/app/sounds/door-4f56ac874b.mp3","/app/sounds/gasp-7e3e9f2f80.mp3","/app/sounds/heart-cf5fbb4852.mp3","/app/sounds/knock-fc7332324d.mp3","/app/sounds/metronom-6b186e46ae.mp3","/app/sounds/ring-0946637cd1.mp3","/app/sounds/scream-365202e54c.mp3","/app/sounds/shock-f38a4565a2.mp3","/app/sounds/siren-ae22aea8ad.mp3","/app/sounds/sting-79b3ae6fa3.mp3"]; // aktuelle Töne; ältere fliegen beim Aktivieren raus
const CORE = ['./', './index.html', './app-bc15f4fa69.js', './app-7fc86124b1.css', './manifest.webmanifest', './icon-192.png', './apple-touch-icon.png', './icon.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('ep-app-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => caches.open('ep-sounds')).then(c => c.keys().then(rs => Promise.all(rs.filter(r => !SOUNDS.includes(new URL(r.url).pathname)).map(r => c.delete(r)))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.pathname.startsWith('/app/')) return;
  if (u.pathname.endsWith('.bin')) return; // Inhaltsdatei: nur übers Netz, Ablage in IndexedDB
  if (e.request.mode === 'navigate') {
    // Netz zuerst (neue Version), aber bei schlechtem Empfang (Zug, Keller, Station) nach 2 s die gespeicherte
    // Seite nehmen – das Netz aktualisiert den Speicher dann im Hintergrund für den nächsten Start.
    // (Die Startseite ist klein: bei normalem Empfang kommt sie deutlich schneller; vorher 3,5 s Wartezeit im Funkloch.)
    const net = fetch(e.request).then(r => { if (r.ok) { const cp = r.clone(); caches.open(CACHE).then(c => c.put('./index.html', cp)); } return r; });
    const slow = new Promise(res => setTimeout(() => caches.match('./index.html').then(c => c && res(c)), 2000));
    e.respondWith(Promise.race([net, slow]).catch(() => caches.match('./index.html')));
    e.waitUntil(net.catch(() => {}));
    return;
  }
  if (u.pathname.startsWith('/app/sounds/')) {
    // Notfall-Töne (Dateiname mit Prüfsumme, ändern sich nie): einmal ganz geladen → offline da. Audio fragt oft nur
    // Teile an (Range) – die werden aus der gespeicherten ganzen Datei geschnitten (206), wie es Safari erwartet.
    e.respondWith(caches.open('ep-sounds').then(async c => {
      let full = await c.match(u.pathname);
      if (!full) {
        try { const r = await fetch(u.pathname); if (r.status !== 200) return r; await c.put(u.pathname, r.clone()); full = r; }
        catch { return fetch(e.request); }
      }
      const range = /^bytes=(\d*)-(\d*)$/.exec(e.request.headers.get('range') || '');
      if (!range) return full;
      const buf = await full.clone().arrayBuffer(), n = buf.byteLength;
      let from = range[1] === '' ? Math.max(0, n - Number(range[2])) : Number(range[1]);
      let to = range[1] !== '' && range[2] !== '' ? Math.min(Number(range[2]), n - 1) : n - 1;
      if (from > to || from >= n) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + n } });
      return new Response(buf.slice(from, to + 1), { status: 206, headers: { 'Content-Type': full.headers.get('Content-Type') || 'audio/mpeg',
        'Content-Range': 'bytes ' + from + '-' + to + '/' + n, 'Content-Length': String(to - from + 1), 'Accept-Ranges': 'bytes' } });
    }));
    return;
  }
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)));
});
