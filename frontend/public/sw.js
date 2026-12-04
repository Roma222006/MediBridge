const CACHE_NAME = 'medibridge-emergency-v4';
const OFFLINE_URLS = [
  '/',
  '/emergency',
  '/manifest.json',
  '/icon.svg',
  '/api/v1/emergency/offline-bundle',
  '/locales/en/emergency.json',
  '/locales/ta/emergency.json',
  '/locales/hi/emergency.json',
  '/locales/te/emergency.json',
  '/locales/kn/emergency.json',
  '/locales/ml/emergency.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return Promise.allSettled(
        OFFLINE_URLS.map((url) =>
          fetch(url)
            .then((res) => {
              if (res && res.ok) return cache.put(url, res);
              return null;
            })
            .catch(() => null)
        )
      );
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) return caches.delete(key);
          return null;
        })
      );
    })
  );
  self.clients.claim();
});

async function fetchWithTimeout(request, timeoutMs = 5000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(request, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.includes('/api/v1/emergency')) {
    event.respondWith(
      fetchWithTimeout(event.request, 5000)
        .then((response) => {
          if (response && response.ok) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return response;
        })
        .catch(() => {
          return caches.match(event.request).then((cached) => {
            if (cached) return cached;
            return caches.match('/api/v1/emergency/offline-bundle');
          });
        })
    );
    return;
  }

  if (url.pathname.startsWith('/api/')) return;

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response && response.ok) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return response;
      })
      .catch(() => {
        return caches.match(event.request).then((res) => {
          if (res) return res;
          if (event.request.mode === 'navigate') {
            return caches.match('/emergency').then((em) => em || caches.match('/'));
          }
          return undefined;
        });
      })
  );
});
