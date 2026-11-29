const CACHE_PREFIX = 'swim-stopwatch-';
const CACHE_NAME = `${CACHE_PREFIX}v5.6`;
const NETWORK_TIMEOUT_MS = 3500;

const ASSETS = [
  './',
  './index.html',
  './manifest.json'
];

function fetchWithTimeout(request, timeoutMs = NETWORK_TIMEOUT_MS, extraInit = {}) {
  const controller = new AbortController();
  const timerId = setTimeout(() => controller.abort(), timeoutMs);

  return fetch(request, Object.assign({ signal: controller.signal }, extraInit))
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
  const scopePath = new URL(self.registration.scope).pathname;

  if (
    req.method !== 'GET' ||
    url.origin !== self.location.origin ||
    !url.pathname.startsWith(scopePath) ||
    url.pathname.endsWith('/sw.js')
  ) {
    return;
  }

  // Navegación y HTML: Network-First con timeout rápido y validación de caché HTTP
  if (req.mode === 'navigate' || url.pathname.endsWith('.html')) {
    event.respondWith(
      fetchWithTimeout(req, NETWORK_TIMEOUT_MS, { cache: 'no-cache' })
        .then((networkRes) => {
          if (isCacheableResponse(networkRes)) {
            const copy = networkRes.clone();
            caches.open(CACHE_NAME)
              .then((cache) => cache.put(req, copy))
              .catch(() => {});
          }
          return networkRes;
        })
        .catch(() =>
          caches.open(CACHE_NAME).then((cache) =>
            cache.match(req, { ignoreSearch: true })
              .then((cached) => cached || cache.match('./index.html'))
              .then((fallback) => fallback || cache.match('./'))
              .then((res) => res || new Response('Sin conexión y sin caché disponible.', { status: 503 }))
          )
        )
    );
    return;
  }

  // Otros recursos locales (manifest.json, etc.): Stale-While-Revalidate seguro
  const cacheUpdatePromise = fetch(req)
    .then((networkRes) => {
      if (isCacheableResponse(networkRes)) {
        const copy = networkRes.clone();
        return caches.open(CACHE_NAME)
          .then((cache) => cache.put(req, copy))
          .then(() => networkRes);
      }
      return networkRes;
    })
    .catch(() => null);

  // Registro síncrono de waitUntil para que la actualización en segundo plano no lance InvalidStateError
  event.waitUntil(cacheUpdatePromise);

  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(req).then((cachedRes) => {
        if (cachedRes) return cachedRes;
        return cacheUpdatePromise.then((networkRes) =>
          networkRes || new Response('', { status: 503, statusText: 'Offline' })
        );
      })
    )
  );
});
