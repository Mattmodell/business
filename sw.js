self.addEventListener("install", (e) => {
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (e) => {
  // Hálózati kérések továbbítása (API-hívások mindig élő netről mennek)
  e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
});