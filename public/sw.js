const CACHE_NAME = "ducat-app-shell-v2";
const SHELL_KEY = "/index.html";
// Written by the build: every versioned script, stylesheet and font, including
// the chunks of pages loaded on demand.
const ASSET_LIST = "/sw-assets.json";
// Unversioned files outside /assets/ that the shell needs (icons, manifest, theme init).
const STATIC_FILES = new Set(["/manifest.json", "/theme-init.js", "/icon-32.png", "/icon-192.png", "/icon-512.png"]);

// Cache only the application shell and versioned static assets. Account data
// never goes through this cache: the app keeps its own offline copy
// (src/utils/offlineCache.js), in plain localStorage for standard accounts and
// only inside the encrypted archive for encrypted ones, and clears it at sign-out.
const saveShell = async (response) => {
  if (!response.ok || new URL(response.url).origin !== self.location.origin || !response.headers.get("content-type")?.includes("text/html")) return response;
  const html = await response.clone().text();
  const urls = [...html.matchAll(/(?:src|href)="(\/assets\/[^"?#]+)"/g)].map((match) => match[1]);
  // Static pages outside the SPA (e.g. /support/) have no /assets/ bundle tags
  // and must never overwrite the cached application shell.
  if (!urls.length) return response;
  const cache = await caches.open(CACHE_NAME);
  try {
    await Promise.all(urls.map(async (url) => {
      if (await cache.match(url)) return;
      const asset = await fetch(url);
      if (!asset.ok) throw new Error("Application asset unavailable");
      await cache.put(url, asset);
    }));
    await cache.put(SHELL_KEY, response.clone());
  } catch {
    // Keep the previous complete shell if a deployment is still in progress.
  }
  return response;
};

/** Downloads the chunks of every page in bounded batches so install does not saturate the connection. */
const precacheAssets = async () => {
  const response = await fetch(ASSET_LIST, { cache: "no-store" });
  if (!response.ok) return null;
  const urls = (await response.json()).map((path) => `/${path}`);
  const cache = await caches.open(CACHE_NAME);
  const CONCURRENCY = 8;
  for (let offset = 0; offset < urls.length; offset += CONCURRENCY) {
    await Promise.allSettled(urls.slice(offset, offset + CONCURRENCY).map(async (url) => {
      if (await cache.match(url)) return;
      const asset = await fetch(url);
      if (asset.ok) await cache.put(url, asset);
    }));
  }
  return new Set(urls);
};

/** Drops the assets of previous deployments once the current list is known. */
const pruneAssets = async (current) => {
  if (!current) return;
  const cache = await caches.open(CACHE_NAME);
  const keys = await cache.keys();
  await Promise.all(keys.map((request) => {
    const { pathname } = new URL(request.url);
    return pathname.startsWith("/assets/") && !current.has(pathname) ? cache.delete(request) : null;
  }));
};

const syncAssets = async () => {
  const current = await precacheAssets().catch(() => null);
  await pruneAssets(current).catch(() => {});
};

const warmCache = async () => {
  await fetch("/").then(saveShell).catch(() => {});
  await precacheAssets().catch(() => null);
  const cache = await caches.open(CACHE_NAME);
  await Promise.allSettled([...STATIC_FILES].map((url) => cache.add(url)));
};

self.addEventListener("install", (event) => {
  event.waitUntil(warmCache().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name !== CACHE_NAME).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

const offlineResponse = () => new Response("", { status: 503, statusText: "Offline" });

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(fetch(request).then(saveShell).then((response) => {
      // A new deployment ships new chunks: fetch them while the page starts.
      if (response.ok) event.waitUntil(syncAssets());
      return response;
    }).catch(async () => (
      (await (await caches.open(CACHE_NAME)).match(SHELL_KEY)) ?? offlineResponse()
    )));
    return;
  }

  // Icons and manifest: served from the cache at once and refreshed behind it,
  // so a flaky connection never leaves the logo broken.
  if (STATIC_FILES.has(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(url.pathname);
      const network = fetch(request).then(async (response) => {
        if (response.ok) await cache.put(url.pathname, response.clone());
        return response;
      });
      if (cached) {
        event.waitUntil(network.catch(() => {}));
        return cached;
      }
      return network.catch(offlineResponse);
    })());
    return;
  }

  if (!url.pathname.startsWith("/assets/")) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    if (cached) return cached;
    try {
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone());
      return response;
    } catch {
      // The page retries the import; a rejection here only adds console noise.
      return offlineResponse();
    }
  })());
});
