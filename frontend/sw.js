// Source: developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Tutorials/CycleTracker/Service_workers
// Source: web.dev/articles/service-worker-lifecycle

const CACHE_VERSION = 'v2';  // Increment on each deploy to bust old cache
const CACHE_NAME = `jt20-${CACHE_VERSION}`;

const STATIC_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './icon-512-maskable.png',
];

// Install: cache static assets, skip waiting immediately (D-01)
self.addEventListener('install', (event) => {
  self.skipWaiting();  // D-01: take over immediately without waiting for old SW to die
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(STATIC_ASSETS))
  );
});

// Activate: delete old caches, claim all clients (D-01)
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))
      ))
      .then(() => clients.claim())  // D-01: claim all open tabs immediately
  );
});

// Fetch: cache-first for static assets, pass-through for API (D-14, D-15)
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // API calls: never cache (D-15) — data freshness managed at app layer
  if (url.pathname.startsWith('/api/')) return;

  // Navigation requests: serve app shell from cache (SPA pattern)
  if (event.request.mode === 'navigate') {
    event.respondWith(
      caches.match('./').then(r => r || fetch(event.request))
    );
    return;
  }

  // Static assets: cache-first (D-14)
  event.respondWith(
    caches.match(event.request).then(r => r || fetch(event.request))
  );
});
