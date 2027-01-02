// Hearth app-shell worker. Rules:
// - Only the shell files below are handled. Supabase, Google and every other request goes
//   straight to the network and is never cached (it can hold private household data).
// - Network first, cache only as an offline fallback, so a deploy never leaves an old app running.
const VERSION = 27;
const CACHE = "hearth-shell-v" + VERSION;
const BASE = "/hearth-household-assistant/";
const FILES = ["", "index.html", "styles.css", "app.js", "kitchen.js", "manifest.webmanifest", "icons/icon.svg", "icons/icon-192.png", "icons/ui.svg", "fonts/figtree.woff2",
  ..."tomato onion potato beetroot carrot cucumber banana brinjal cauliflower capsicum lemon ginger garlic cabbage apple".split(" ").map(name => `img/${name}.webp`),
  ..."crate letters three".split(" ").map(name => `img/empty-${name}.svg`)].map(file => BASE + file);

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(FILES.map(url => new Request(url, { cache: "reload" })));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const old = (await caches.keys()).filter(key => key.startsWith("hearth-shell-") && key !== CACHE);
    await Promise.all(old.map(key => caches.delete(key)));
    await self.clients.claim();
    // Workers before v14 were cache-first and pinned browsers to an old app. Reload those pages once.
    if (old.some(key => Number(key.replace("hearth-shell-v", "")) < 14)) {
      reloadOpenPages(); // Not awaited: the reload itself waits for activation to finish.
    }
  })());
});

async function reloadOpenPages() {
  const pages = await self.clients.matchAll({ type: "window" });
  for (const page of pages) {
    const [url, hash = ""] = page.url.split("#");
    // Never interrupt a page that is still handling a Google sign-in response.
    if (!/access_token|error/.test(hash)) page.navigate(url).catch(() => {});
  }
}

// The weekly message. The text comes encrypted from Hearth's own server.
self.addEventListener("push", event => {
  let message = {};
  try { message = event.data?.json() || {}; } catch { /* Shown with the general text below. */ }
  event.waitUntil(self.registration.showNotification(message.title || "Hearth", { body: message.body || "See what to use up and what to buy.", icon: BASE + "icons/icon-192.png", tag: "weekly" }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil((async () => {
    const page = (await self.clients.matchAll({ type: "window" })).find(client => new URL(client.url).pathname.startsWith(BASE));
    return page ? page.focus() : self.clients.openWindow(BASE);
  })());
});

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || !FILES.includes(url.pathname)) return;
  event.respondWith((async () => {
    const key = url.pathname; // Without query or hash, so sign-in parameters are never stored.
    try {
      const response = await fetch(url.origin + url.pathname + url.search, { cache: "no-cache" });
      if (response.ok) {
        const copy = response.clone();
        event.waitUntil(caches.open(CACHE).then(cache => cache.put(key, copy)));
      }
      return response;
    } catch (error) {
      const cached = await caches.match(key);
      if (cached) return cached;
      throw error;
    }
  })());
});
