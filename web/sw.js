/* ezgym service worker.
 *
 * App shell: a versioned cache, filled at install, served cache-first. The app launches and works with
 * no network, and a login wall can never block a workout (navigations never touch the network).
 * API GETs: network first, falling back to the last good answer (after a short wait on a weak link).
 * Everything that is not a GET (POST /events above all) goes straight to the network and is never cached.
 *
 * Updates: a new worker installs and then WAITS. It is told to take over by the page, which only does so
 * at a launch with no workout in progress; this file refuses too if IndexedDB says a workout is active.
 * There is no skipWaiting() at install and no reload from here. If the tab is killed and reopened mid-workout
 * and the new worker has taken over (a waiting worker activates once no page is open), it keeps serving the
 * old version's cache to that workout until it ends.
 *
 * The VERSION line is stamped by `node web/tools/stamp.mjs` (a hash of the precached files); the node
 * tests fail if it is stale. Never edit it by hand.
 */
const VERSION = '1.0.0+36e0b0a6';
const SHELL_CACHE = 'ezgym-shell-' + VERSION;
const API_CACHE = 'ezgym-api-v1';
const API_PATH = '/api/v2/';
const API_WAIT_MS = 3500;
const PRECACHE = [
  "index.html",
  "manifest.json",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png",
  "ds/tokens.css",
  "ds/bundle.css",
  "ds/bundle.js",
  "ds/fonts/Archivo-Variable-latin.woff2",
  "src/app.css",
  "src/main.js",
  "src/version.js",
  "src/api.js",
  "src/store.js",
  "src/sync.js",
  "src/platform.js",
  "src/update.js",
  "src/logic/outbox.js",
  "src/logic/session.js",
  "src/logic/rest.js",
  "src/logic/settings.js",
  "src/logic/draft.js",
  "src/logic/back.js",
  "src/logic/update-gate.js",
  "src/logic/plates.js",
  "src/logic/catalog.js",
  "src/logic/results.js",
  "src/logic/dates.js",
  "src/logic/history.js",
  "src/logic/proposals.js",
  "src/logic/program.js",
  "src/logic/print.js",
  "src/swipe.js",
  "src/ui/common.js",
  "src/ui/today.js",
  "src/ui/ring.js",
  "src/ui/cards.js",
  "src/ui/pickers.js",
  "src/ui/history.js",
  "src/ui/program.js",
  "src/ui/complete.js",
  "src/ui/settings.js",
  "src/ui/print.js"
];

self.addEventListener('install', (event) => {
  // No skipWaiting here: the page decides when this version may take over.
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await Promise.all(PRECACHE.map(async (path) => {
      // redirect: 'error' so an expired SSO session can never fill the cache with a login page
      const res = await fetch(new Request(path, { cache: 'reload', redirect: 'error' }));
      if (!res.ok) throw new Error('precache ' + path + ' ' + res.status);
      await cache.put(path, res);
    }));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    await cleanup();
    await self.clients.claim();
  })());
});

/** Read one key of the app's IndexedDB kv store. A missing database or key reads as undefined. */
function kvGet(key) {
  return new Promise((resolve) => {
    let req;
    try { req = indexedDB.open('ezgym'); } catch { return resolve(undefined); }
    req.onupgradeneeded = () => { req.transaction.abort(); };   // the app has not created it yet: do not create an empty one
    req.onerror = () => resolve(undefined);
    req.onsuccess = () => {
      const db = req.result;
      try {
        const get = db.transaction('kv').objectStore('kv').get(key);
        get.onsuccess = () => { db.close(); resolve(get.result); };
        get.onerror = () => { db.close(); resolve(undefined); };
      } catch { db.close(); resolve(undefined); }
    };
  });
}
const workoutActive = async () => (await kvGet('workoutActive')) === true;

/**
 * Which shell cache serves requests. Normally this version's. While a workout is in progress the page
 * keeps running the version it started on, even if the tab was killed and reopened after a new worker
 * took over: the page records that version in IndexedDB ('shellVersion') and we keep serving its cache.
 */
async function shellCacheName() {
  if (await workoutActive()) {
    const pinned = await kvGet('shellVersion');
    if (pinned && pinned !== VERSION && await caches.has('ezgym-shell-' + pinned)) return 'ezgym-shell-' + pinned;
  }
  return SHELL_CACHE;
}

/** Drop old shell caches, except the one a workout in progress is pinned to. */
async function cleanup() {
  const keep = new Set([SHELL_CACHE]);
  if (await workoutActive()) keep.add('ezgym-shell-' + (await kvGet('shellVersion')));
  for (const name of await caches.keys()) if (name.startsWith('ezgym-shell-') && !keep.has(name)) await caches.delete(name);
}

self.addEventListener('message', (event) => {
  const d = event.data || {};
  if (d.type === 'SKIP_WAITING') event.waitUntil(workoutActive().then((active) => { if (!active) return self.skipWaiting(); }));
  else if (d.type === 'VERSION' && event.ports && event.ports[0]) event.ports[0].postMessage({ version: VERSION });
});

const isGoodApi = (res) => res.ok && res.type !== 'opaqueredirect' && /json/i.test(res.headers.get('content-type') || '');

async function apiGet(request) {
  const cache = await caches.open(API_CACHE);
  if (request.headers.get('x-ezgym-fresh')) {
    // the page just changed something on the server and needs the answer to that, never an older cached one
    try {
      const res = await fetch(request);
      if (isGoodApi(res)) cache.put(request.url, res.clone());
      return res;
    } catch { return Response.error(); }
  }
  const cached = await cache.match(request.url);
  const net = fetch(request).then((res) => {
    if (isGoodApi(res) && !request.url.includes('/export')) cache.put(request.url, res.clone());
    return isGoodApi(res) ? res : (cached || res);    // a login page or an error never replaces a good cached answer
  }).catch(() => cached || Response.error());
  if (!cached) return net;
  return Promise.race([net, new Promise((resolve) => setTimeout(() => resolve(cached), API_WAIT_MS))]);
}

async function navigate(request, event) {
  const shell = await caches.open(await shellCacheName());
  event.waitUntil(cleanup());
  const url = new URL(request.url);
  if (url.searchParams.has('signin')) {
    // "Sign in to sync": let the network (and forward-auth) answer. A redirect goes to the login page and comes back here.
    try {
      const res = await fetch(request);
      if (res.type === 'opaqueredirect' || res.status >= 300) return res;
    } catch { /* offline: fall through to the cached shell */ }
  }
  return (await shell.match('index.html')) || fetch(request);
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;                // POSTs are never cached or intercepted
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') return event.respondWith(navigate(request, event));
  if (url.pathname.includes(API_PATH)) return event.respondWith(apiGet(request));
  event.respondWith((async () => {
    const shell = await caches.open(await shellCacheName());
    const rel = url.pathname.slice(new URL(self.registration.scope).pathname.length);
    return (await shell.match(rel)) || fetch(request);
  })());
});
