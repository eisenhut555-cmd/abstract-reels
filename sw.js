// Service Worker: App startet schnell und auch ohne Netz (Programmdateien im Zwischenspeicher, immer aktualisiert)
const C = "abstract-reels-v1";
self.addEventListener("install", (e) => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  // erst Netz (neueste Version), sonst Zwischenspeicher
  e.respondWith(fetch(e.request).then((r) => { const c = r.clone(); caches.open(C).then((ca) => ca.put(e.request, c)); return r; })
    .catch(() => caches.match(e.request)));
});
