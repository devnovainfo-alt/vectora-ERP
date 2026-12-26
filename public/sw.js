const CACHE_NAME = "vectora-offline-v1";
const OFFLINE_URL = "/offline";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll([OFFLINE_URL, "/manifest.json", "/icon-192.png"]))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
    ).then(() => self.clients.claim())
  );
});

function isCacheableGet(request) {
  if (request.method !== "GET") return false;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return false;
  if (url.pathname.startsWith("/api/")) return false;
  if (url.pathname.startsWith("/login")) return false;
  return true;
}

const isDesktop = self.navigator && self.navigator.userAgent.includes("VectoraDesktop/");

self.addEventListener("message", (event) => {
  if (!isDesktop || !event.data || event.data.type !== "cache-current-page") return;
  const url = new URL(event.data.url, self.location.origin);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/") ||
      url.pathname.startsWith("/login") || url.pathname === "/offline") return;

  event.waitUntil((async () => {
    try {
      const response = await fetch(url.href, { credentials: "same-origin", headers: { Accept: "text/html" } });
      if (response.ok && !response.redirected &&
          (response.headers.get("content-type") || "").includes("text/html")) {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(url.href, response);
      }
    } catch {
      // Keep previously cached pages when the network is unavailable.
    }
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (!isCacheableGet(request)) return;

  const url = new URL(request.url);
  if (isDesktop && url.pathname.startsWith("/_next/static/")) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);
      if (cached) {
        const control = cached.headers.get("Cache-Control") || "";
        if (control.includes("immutable")) return cached;
      }
      try {
        const response = await fetch(request);
        if (response && response.ok && response.type === "basic") {
          event.waitUntil(cache.put(request, response.clone()).catch(() => undefined));
        }
        return response;
      } catch {
        if (cached) return cached;
        return new Response("Hors connexion", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        });
      }
    })());
    return;
  }

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok && response.type === "basic") {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        if (request.mode === "navigate") {
          const offline = await caches.match(OFFLINE_URL);
          if (offline) return offline;
        }
        return new Response("Hors connexion", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        });
      })
  );
});
