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

function safeNotificationUrl(value) {
  try {
    if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
      return new URL("/dashboard", self.location.origin).href;
    }
    const url = new URL(value, self.location.origin);
    return url.origin === self.location.origin ? url.href : new URL("/dashboard", self.location.origin).href;
  } catch {
    return new URL("/dashboard", self.location.origin).href;
  }
}

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  if (!data || typeof data !== "object") data = {};
  const title = typeof data.title === "string" && data.title ? data.title : "VECTORA DIGITAL";
  event.waitUntil((async () => {
    await self.registration.showNotification(title, {
      body: typeof data.body === "string" ? data.body : "Vous avez une nouvelle notification.",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: typeof data.tag === "string" ? data.tag : undefined,
      data: { url: safeNotificationUrl(data.url) },
    });
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      client.postMessage({ type: "VECTORA_PUSH" });
    }
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/dashboard", self.location.origin);
  const url = target.origin === self.location.origin
    ? target.href
    : new URL("/dashboard", self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if (new URL(client.url).origin !== self.location.origin) continue;
      try {
        const focused = await client.focus();
        if (focused.url === url) return;
        await focused.navigate(url);
        return;
      } catch {
        // Open a new window if the existing one cannot be navigated.
      }
    }
    await self.clients.openWindow(url);
  })());
});
