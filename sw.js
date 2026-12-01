const CACHE_PREFIX = "portable-pdf-reader-";
const CACHE_NAME = "portable-pdf-reader-v124";
const APP_SHELL = [
  "./",
  "./index.html",
  "./styles.css?v=124",
  "./app.js?v=124",
  "./src/constants.js?v=124",
  "./src/epub-appearance.js?v=124",
  "./src/pdf-margins.js?v=124",
  "./src/bookshelf.js?v=124",
  "./src/encryption.js?v=124",
  "./src/encrypted-backups.js?v=124",
  "./src/pdf-sources.js?v=124",
  "./src/pdf-tools.js?v=124",
  "./src/pdf-tools.css?v=124",
  "./src/pdf-navigator.js?v=124",
  "./src/pdf-navigator.css?v=124",
  "./src/pdf-thumbnails.js?v=124",
  "./src/utils.js?v=124",
  "./src/export-blobs.js?v=124",
  "./src/export-worker.js?v=124",
  "./manifest.webmanifest",
  "./icons/icon.svg",
  "./vendor/jszip/jszip.min.js?v=124",
  "./vendor/epubjs/epub.min.js?v=124",
  "./vendor/pdfjs/pdf.min.mjs",
  "./vendor/pdfjs/pdf.worker.mjs?v=124",
  "./vendor/libsodium/libsodium-wrappers.mjs",
  "./vendor/libsodium/libsodium-sumo.mjs",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

async function fetchNavigation(request) {
  let response;
  try {
    response = await fetch(request);
  } catch {
    // A network failure can still use the last working shell.
  }
  if (response?.ok) {
    if (response.headers.get("content-type")?.includes("text/html")) {
      try {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(request, response.clone());
      } catch { /* The live page still works if storage is full. */ }
    }
    return response;
  }
  try {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    if (cached?.ok) return cached;
    const shell = await cache.match("./index.html");
    if (shell?.ok) return shell;
  } catch { /* Return the network result when cache storage is unavailable. */ }
  return response || Response.error();
}

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") {
    return;
  }

  const url = new URL(event.request.url);

  if (url.origin !== self.location.origin || url.pathname.endsWith("/sw.js")) {
    return;
  }

  if (event.request.mode === "navigate" || event.request.destination === "document") {
    event.respondWith(fetchNavigation(event.request));
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) {
        return cached;
      }

      return fetch(event.request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return response;
      });
    }),
  );
});
