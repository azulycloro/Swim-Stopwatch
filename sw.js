const CACHE_PREFIX = 'swim-stopwatch-';
const CACHE_NAME = `${CACHE_PREFIX}v5.6`;
const NETWORK_TIMEOUT_MS = 3500;

const ASSETS = [
  './',
  './index.html',
  './manifest.json'
];


function fetchWithTimeout(request, timeoutMs = NETWORK_TIMEOUT_MS) {
  const controller = new AbortController();
  const timerId = setTimeout(() => controller.abort(), timeoutMs);

  return fetch(request, { signal: controller.signal })
    .finally(() => clearTimeout(timerId));
}

function isCacheableResponse(response) {
  return Boolean(response && response.ok && response.type === 'basic');
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(
        ASSETS.map(async (assetUrl) => {
          const freshReq = new Request(assetUrl, { cache: 'reload' });
          const res = await fetch(freshReq);
          if (!res.ok) {
            throw new Error(`No se pudo precachear ${assetUrl} (HTTP ${res.status})`);
          }
          await cache.put(assetUrl, res);
        })
      )
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  if (
    req.method !== 'GET' ||
    url.origin !== self.location.origin ||
    url.pathname.endsWith('/sw.js')
  ) {
    return;
  }

  if (req.mode === 'navigate' || url.pathname.endsWith('.html')) {
    event.respondWith(
      fetchWithTimeout(req)
        .then((networkRes) => {
          if (isCacheableResponse(networkRes)) {
            const copy = networkRes.clone();
            event.waitUntil(
              caches.open(CACHE_NAME).then((cache) => cache.put(req, copy))
            );
          }
          return networkRes;
        })
        .catch(() =>
          caches.match(req)
            .then((cached) => cached || caches.match('./index.html'))
            .then((fallback) => fallback || caches.match('./'))
        )
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cachedRes) => {
      const networkFetch = fetch(req)
        .then((networkRes) => {
          if (isCacheableResponse(networkRes)) {
            const copy = networkRes.clone();
            event.waitUntil(
              caches.open(CACHE_NAME).then((cache) => cache.put(req, copy))
            );
          }
          return networkRes;
        })
        .catch(() => cachedRes);

      return cachedRes || networkFetch;
    })
  );
});
