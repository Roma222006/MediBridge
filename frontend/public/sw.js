const CACHE_NAME = 'medibridge-emergency-v3';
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
  '/locales/ml/emergency.json',
  '/fonts/inter-400-latin.woff2',
  '/fonts/manrope-700-latin.woff2',
  '/fonts/noto-sans-tamil-tamil-400-normal.woff2',
  '/fonts/noto-sans-tamil-tamil-700-normal.woff2',
  '/fonts/noto-sans-devanagari-devanagari-400-normal.woff2',
  '/fonts/noto-sans-devanagari-devanagari-700-normal.woff2',
  '/fonts/noto-sans-telugu-telugu-400-normal.woff2',
  '/fonts/noto-sans-telugu-telugu-700-normal.woff2',
  '/fonts/noto-sans-kannada-kannada-400-normal.woff2',
  '/fonts/noto-sans-kannada-kannada-700-normal.woff2',
  '/fonts/noto-sans-malayalam-malayalam-400-normal.woff2',
  '/fonts/noto-sans-malayalam-malayalam-700-normal.woff2'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(OFFLINE_URLS).catch(() => {});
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
        })
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.url.includes('/api/v1/emergency')) {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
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

  event.respondWith(
    fetch(event.request).catch(() => {
      return caches.match(event.request).then((res) => {
        if (res) return res;
        if (event.request.mode === 'navigate') {
          return caches.match('/emergency');
        }
      });
    })
  );
});
