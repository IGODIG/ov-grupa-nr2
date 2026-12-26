const CACHE = "ov-grupa-nr2-v48";
const ASSETS = ["./", "./index.html", "./manifest.webmanifest", "./ov-grupa-icon.svg","./ov-grupa-icon-192.png","./ov-grupa-icon-512.png"];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(key => key.startsWith("ov-grupa-nr2-") && key !== CACHE).map(key => caches.delete(key)))
    )
  );
  self.clients.claim();
});

// Push payloads must contain only non-sensitive event information.
self.addEventListener("push", event => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; }
  catch { payload = { title: "OV – Grupa Nr. 2", body: event.data ? event.data.text() : "Ai o notificare nouă." }; }

  const title = payload.title || "OV – Grupa Nr. 2";
  const options = {
    body: payload.body || "Există o noutate pentru grupă.",
    icon: new URL("ov-grupa-icon-192.png", self.registration.scope).href,
    tag: payload.tag || "ov-grupa-notification",
    renotify: Boolean(payload.renotify),
    data: { url: payload.url || "./" }
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  // Adresa se socotește față de folderul aplicației, nu față de rădăcina site-ului.
  const target = new URL(event.notification.data?.url || "./", self.registration.scope).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if (client.url.startsWith(self.registration.scope) && "focus" in client) {
        await client.focus();
        if ("navigate" in client && client.url !== target) await client.navigate(target);
        return;
      }
    }
    if (self.clients.openWindow) await self.clients.openWindow(target);
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);

  if (request.method !== "GET") return;
  if (url.origin !== self.location.origin || url.pathname.includes("/api/")) return;

  // Pagina și modulele JS se iau întâi din rețea, ca o versiune nouă să ajungă imediat.
  if (request.mode === "navigate" || url.pathname.endsWith(".html") || url.pathname.endsWith(".js") || url.pathname === "/ov-grupa-nr2/") {
    event.respondWith(
      fetch(request).then(response => {
        if (response.ok) caches.open(CACHE).then(cache => cache.put(request, response.clone()));
        return response;
      }).catch(() => caches.match(request).then(cached => cached || caches.match("./index.html")))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then(cached => cached || fetch(request).then(response => {
      if (response.ok) caches.open(CACHE).then(cache => cache.put(request, response.clone()));
      return response;
    }))
  );
});
