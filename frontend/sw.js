// Source: developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Tutorials/CycleTracker/Service_workers
// Source: web.dev/articles/service-worker-lifecycle

const CACHE_VERSION = 'v8';  // Increment on each deploy to bust old cache
const CACHE_NAME = `jt20-${CACHE_VERSION}`;

const STATIC_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './icon-512-maskable.png',
];

// Install: cache static assets, then skip waiting (D-01)
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(STATIC_ASSETS))
      .then(() => self.skipWaiting())  // D-01: take over only after cache is populated
  );
});

// Activate: delete old caches, claim clients, then notify open windows so they
// can reload at a safe point (prevents forcibly reloading a tab mid-workout).
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))
      ))
      .then(() => clients.claim())
      .then(() => self.clients.matchAll({ type: 'window' }))
      .then(windowClients => windowClients.forEach(c => c.postMessage({ type: 'SW_UPDATED' })))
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
      caches.match('./').then(r => r || fetch(event.request).catch(() => {
        return new Response('', { status: 503, statusText: 'Offline' });
      }))
    );
    return;
  }

  // Static assets: cache-first (D-14)
  event.respondWith(
    caches.match(event.request).then(r => r || fetch(event.request).catch(() => {
      return new Response('', { status: 503, statusText: 'Offline' });
    }))
  );
});
