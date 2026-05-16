# Phase 4: Data Resilience & Offline — Research

**Researched:** 2026-05-15
**Domain:** Vanilla JS PWA offline-first architecture — Service Worker, localStorage write queue, draft recovery
**Confidence:** HIGH

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

- **D-01:** `skipWaiting` + `clients.claim` for immediate SW update on deploy. New SW takes over all open clients immediately. Any active workout tab reloads — draft recovery handles state restoration.
- **D-02:** `pendingWrites` queue flushes FIFO on reconnect. Network error (TypeError / no response) = flush stops, wait for next poll. No exponential backoff.
- **D-03:** Server error (4xx/5xx) = flush pauses, persistent error banner appears: "1 write could not be synced — tap to view." Queue does not continue until user acknowledges.
- **D-04:** Transient vs permanent: TypeError / no response = network error. HTTP 4xx/5xx = server error.
- **D-05:** Poll `/api/v1/health` every 10 seconds. Pause when `document.visibilityState === 'hidden'`, resume on `visibilitychange`.
- **D-06:** No exponential backoff on polling — fixed 10-second cycle.
- **D-07:** Draft recovery uses blocking modal overlay. Shows on app load if draft exists within last 24h. Shows lift name, day, time elapsed (e.g., "Unfinished Day 1 · Squat — 2h ago").
- **D-08:** Modal has "Resume" (primary, accent blue) and "Yes, discard" (secondary, destructive). No cancel — user must choose.
- **D-09:** "Resume" restores all logged sets, section states, timer state. "Yes, discard" clears `workoutDraft`, shows home screen.
- **D-10:** Drafts older than 24h silently deleted on app load — no modal.
- **D-11:** `workoutDraft` mirrors real-time on every set change (not debounced). Includes: week, day, lift, all section states, all set data, notes, timer state.
- **D-12:** Timer state exception: persisted every 5 seconds, not every tick. Timer starts paused on resume.
- **D-13:** Draft deleted on successful `POST /api/v1/workouts` (LOG-11 / DATA-13).
- **D-14:** SW uses cache-first for static assets: `index.html`, `manifest.json`, all static files. Cache name includes version string.
- **D-15:** SW does NOT cache API responses. Data freshness managed at app layer via in-memory state.
- **D-16:** Fresh offline load shows "Unable to reach server" with draft recovery option if draft exists.

### Claude's Discretion

- Offline banner exact text and positioning: top of screen, fixed position, dark red/warning background. Show while `pendingWrites.length > 0` or while persistent write error is active.
- SW registration code: inline in `index.html`, register on `DOMContentLoaded`.
- `pendingWrites` entry schema: `{ url, method, body, headers, timestamp }`.
- localStorage key names: `workoutDraft`, `pendingWrites`, `failedWrite`.

### Deferred Ideas (OUT OF SCOPE)

None — discussion stayed within phase scope.

</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| DATA-01 | All workout data persisted in SQLite on server | Already implemented in Phase 1 — no Phase 4 work |
| DATA-02 | Service worker caches `index.html`, `manifest.json`, and static assets on install | SW install event with `cache.addAll()`, versioned cache name |
| DATA-03 | SW uses cache-first for static assets, network-first for API calls | Fetch event interception: check cache first for non-API requests, pass API requests through |
| DATA-04 | If API write (POST/PUT) fails due to network error, serialize request and append to `pendingWrites` in localStorage | try/catch around fetch calls, serialize `{ url, method, body, headers, timestamp }` |
| DATA-05 | Offline banner displayed while queue non-empty | Fixed-position banner driven by `pendingWrites` array length check |
| DATA-06 | App polls `/api/v1/health` every 10 seconds | `setInterval` + `document.visibilityState` pause/resume |
| DATA-07 | On connected, flush `pendingWrites` FIFO one at a time | Loop over queue array, replay each fetch, stop on failure |
| DATA-08 | Read ops use last-fetched in-memory data; fresh offline load shows "Unable to reach server" | Home screen load wraps API call in try/catch; renders error message if fails and no in-memory data |
| DATA-09 | Active workout draft mirrored to localStorage in real-time | Call `saveDraft()` in every set-change handler |
| DATA-10 | Draft includes week/day/lift/all section states/set data/notes/timer state | Draft schema definition; JSON.stringify to localStorage |
| DATA-11 | On app load, if draft exists within 24h, show recovery modal | `DOMContentLoaded` handler checks `localStorage.getItem('workoutDraft')`, compares timestamp |
| DATA-12 | "Resume" restores exact state; "Discard" clears draft | Modal button handlers restore or clear `workoutDraft` |
| DATA-13 | Draft deleted on successful workout completion | `POST /api/v1/workouts` success callback calls `localStorage.removeItem('workoutDraft')` |
| DATA-14 | Timer state persisted every 5 seconds | `setInterval` every 5000ms writes timer state to existing draft object |

</phase_requirements>

---

## Summary

Phase 4 adds an offline-first resilience layer to the existing vanilla JS PWA without introducing any new frameworks, build tools, or npm packages. All work falls into three distinct concerns: (1) service worker registration and static asset caching, (2) write queue for failed POST/PUT requests, and (3) workout draft persistence and recovery.

The critical architectural constraint — discovered during research — is that the service worker script **must be a separate `frontend/sw.js` file** served by nginx. Browser security policy prohibits registering a service worker from a blob URL or inline script content. The registration code (a small `navigator.serviceWorker.register('sw.js')` call) lives inline in `index.html`, but the implementation resides in `sw.js`. This means Phase 4 creates one new file (`frontend/sw.js`) and modifies one existing file (`frontend/index.html`). Nginx requires a `no-cache` header on `sw.js` itself so browsers always fetch the latest version and detect changes.

The write queue and draft persistence layers are entirely in `index.html` inline JS. They use `localStorage` (synchronous, appropriate for small JSON payloads in a single-user personal app), the `visibilitychange` event for poll pausing, and standard `async/await` fetch patterns for queue flushing. `navigator.onLine` is explicitly unreliable for server reachability detection — polling `/api/v1/health` is the correct mechanism per the locked decisions.

**Primary recommendation:** Create `frontend/sw.js` with versioned cache name, install/activate/fetch handlers, and `skipWaiting`+`clients.claim`. Modify `frontend/index.html` to add SW registration, write queue interceptor, draft save/restore, offline banner, draft recovery modal, and timer persistence. Add nginx `no-cache` header for `sw.js`. No package installs required.

---

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Static asset caching | SW (`sw.js`) | nginx (serves the file) | Service worker intercepts fetch; nginx delivers `sw.js` with correct headers |
| SW registration & lifecycle | Browser client (`index.html`) | — | `navigator.serviceWorker.register()` called from main thread |
| Write queue capture | Browser client (`index.html`) | — | try/catch wraps existing fetch calls in app JS |
| Write queue flush | Browser client (`index.html`) | — | Poll-triggered replay logic in app JS |
| Connectivity polling | Browser client (`index.html`) | — | `setInterval` + health endpoint in app JS |
| Draft persistence | Browser client (`index.html`) | — | localStorage writes on every set change |
| Draft recovery UI | Browser client (`index.html`) | — | Blocking modal on `DOMContentLoaded` |
| Offline banner display | Browser client (`index.html`) | — | Reactive UI element driven by queue length |
| API requests (health, workouts) | API tier (`/api/v1/health`) | — | Existing Phase 1 endpoint, no changes needed |
| Data freshness (in-memory) | Browser client (`index.html`) | — | App layer holds last-fetched data; SW does not cache API responses |

---

## Standard Stack

### Core

| Technology | Version | Purpose | Why Standard |
|------------|---------|---------|--------------|
| Service Worker API | Browser built-in | Static asset caching, offline app shell | W3C standard, no library needed |
| Cache API | Browser built-in | Store and serve cached responses | Paired with SW, same origin |
| localStorage API | Browser built-in | Write queue + workout draft storage | Synchronous, appropriate for small JSON payloads in single-user app |
| `document.visibilityState` + `visibilitychange` | Browser built-in | Pause polling when tab hidden | Page Visibility API, widely supported since 2015 |
| `navigator.onLine` | Browser built-in | Supplementary UI hint only — NOT used for server reachability | Unreliable for server connectivity (LAN connected != internet working) |

[CITED: developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers]
[CITED: developer.mozilla.org/en-US/docs/Web/API/Document/visibilityState]
[CITED: developer.mozilla.org/en-US/docs/Web/API/Navigator/onLine]

### Supporting

| Technology | Version | Purpose | When to Use |
|------------|---------|---------|-------------|
| nginx `Cache-Control: no-store` header on `sw.js` | — | Prevent nginx/browser from caching the SW script itself | Required or SW updates will never be detected |
| `cache.addAll()` in SW install | — | Atomic cache population on install | All assets or none — prevents partial cache state |
| `clients.claim()` in SW activate | — | Immediately control all open tabs after SW activates | Combined with `skipWaiting` for zero-wait update |

[CITED: web.dev/articles/service-worker-lifecycle]

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| localStorage for write queue | IndexedDB | IndexedDB is async and accessible from service workers, but overkill for a single-user app with small payloads. localStorage is synchronous (fine on main thread), simpler to implement, and the locked decision specifies it. |
| Custom polling (`setInterval` + fetch) | `navigator.onLine` + online/offline events | `navigator.onLine` is unreliable — a machine connected to LAN but with no internet routes appears online. Polling the actual health endpoint verifies real server reachability. |
| `skipWaiting` + `clients.claim` | Prompt-to-refresh pattern | Prompt-to-refresh is safer for complex SPAs with state. For this solo-user personal app, immediate takeover is acceptable — draft recovery handles the state restoration. |

**Installation:** No packages to install. All technology is browser-native.

---

## Package Legitimacy Audit

No external packages are installed in Phase 4. All implementation uses browser-native APIs (Service Worker, Cache API, localStorage, Fetch API) and existing project infrastructure (nginx, FastAPI). No npm install, no pip install required.

**Packages removed due to slopcheck [SLOP] verdict:** none
**Packages flagged as suspicious [SUS]:** none

---

## Architecture Patterns

### System Architecture Diagram

```
User action (set logged)
        |
        v
  index.html (inline JS)
  ├── saveDraft() ─────────────────────────► localStorage['workoutDraft']
  ├── fetch(POST /api/v1/workouts)
  │       |
  │       ├── SUCCESS ──────────────────────► removeItem('workoutDraft')
  │       └── TypeError (network error)
  │               |
  │               └── pushToQueue() ────────► localStorage['pendingWrites']
  │                                                   |
  │                                                   ▼
  │                                       updateOfflineBanner()
  |
  ▼
setInterval (10s health poll)
  ├── document.visibilityState === 'hidden' ──► clearInterval (pause)
  │
  └── fetch(GET /api/v1/health)
          |
          ├── SUCCESS → isOnline = true → flushPendingWrites()
          │           └── FIFO: replay writes one at a time
          │                   ├── 200 OK → dequeue → next write
          │                   ├── TypeError → stop flush, wait next poll
          │                   └── 4xx/5xx → stop, set localStorage['failedWrite'], show error banner
          │
          └── TypeError → isOnline = false → keep polling

visibilitychange event
  ├── hidden → clearInterval
  └── visible → restart poll interval

DOMContentLoaded
  ├── navigator.serviceWorker.register('sw.js')    [registration inline in index.html]
  ├── checkDraft()
  │       ├── draft exists && age < 24h → showDraftRecoveryModal()
  │       └── draft exists && age >= 24h → localStorage.removeItem('workoutDraft')
  └── loadHomeScreen() (if no modal)
```

```
SW fetch event (sw.js file)
        |
        ├── request.mode === 'navigate' ──► cache.match('./') → serve cached index.html
        ├── /api/* ──────────────────────► pass through to network (no SW caching)
        └── other static assets ──────────► cache first → fallback network → cache.put()
```

### Recommended Project Structure

```
frontend/
├── index.html        # Single-page app — SW registration, write queue, draft, banner, modal (all inline JS)
├── sw.js             # NEW — Service worker implementation (MUST be a separate file)
├── manifest.json     # Already exists (Phase 1/PWA spec)
└── nginx.conf        # Requires update: add Cache-Control: no-store header for sw.js
```

### Pattern 1: Service Worker — Separate File Requirement

**What:** The SW script must be a URL-addressable file served over HTTP/HTTPS. It cannot be a blob URL or inline script. Browser security policy prohibits `navigator.serviceWorker.register()` with anything other than an HTTP/HTTPS URL.

**When to use:** Always — this is a hard browser constraint, not a style preference.

**Example:**

```javascript
// In index.html (inline JS) — registration only:
// Source: developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Tutorials/CycleTracker/Service_workers
document.addEventListener('DOMContentLoaded', () => {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(err => {
      console.error('SW registration failed:', err);
    });
  }
});
```

```javascript
// In frontend/sw.js — full implementation:
// Source: developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Tutorials/CycleTracker/Service_workers
const CACHE_VERSION = 'v1';
const CACHE_NAME = `jt20-${CACHE_VERSION}`;

const STATIC_ASSETS = [
  './',
  './index.html',
  './manifest.json',
];

self.addEventListener('install', (event) => {
  self.skipWaiting();  // D-01: immediate takeover
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(STATIC_ASSETS))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    ).then(() => clients.claim())  // D-01: claim all open tabs
  );
});

self.addEventListener('fetch', (event) => {
  // API calls: pass through, no caching (D-15)
  if (event.request.url.includes('/api/')) return;

  // Navigation: serve cached index.html (SPA shell)
  if (event.request.mode === 'navigate') {
    event.respondWith(caches.match('./'));
    return;
  }

  // Static assets: cache-first (D-14)
  event.respondWith(
    caches.match(event.request).then(cached => cached || fetch(event.request))
  );
});
```

### Pattern 2: nginx `sw.js` No-Cache Header

**What:** nginx must serve `sw.js` with `Cache-Control: no-store` (or `no-cache, must-revalidate`). Without this, the browser caches the SW script file itself, and SW updates are never detected.

**When to use:** Required — a cached SW script defeats the update mechanism.

**Example:**
```nginx
# In frontend/nginx.conf
# Source: h5bp/server-configs-nginx issue #158, thecodeship.com/web-development/guide-service-worker-pitfalls-best-practices/
location = /sw.js {
    add_header Cache-Control "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0";
    expires off;
}
```

### Pattern 3: Write Queue — Intercept, Serialize, Flush

**What:** Wrap every `POST` and `PUT` fetch call in a try/catch. On `TypeError` (network failure), serialize the request to `localStorage['pendingWrites']` and update the offline banner. On reconnect (health poll succeeds), flush the queue FIFO.

**When to use:** Every API write that must survive network loss.

**Example:**
```javascript
// Source: [ASSUMED] — standard offline write queue pattern
async function apiWrite(url, method, body) {
  try {
    const response = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      // Server error (D-04): not a network error, report immediately
      throw new ServerError(response.status, await response.json());
    }
    return response;
  } catch (err) {
    if (err instanceof TypeError) {
      // Network error (D-04): queue for retry
      enqueueWrite({ url, method, body: JSON.stringify(body),
                     headers: { 'Content-Type': 'application/json' },
                     timestamp: Date.now() });
    } else {
      throw err;  // Re-throw server errors for caller
    }
  }
}

function enqueueWrite(entry) {
  const queue = JSON.parse(localStorage.getItem('pendingWrites') || '[]');
  queue.push(entry);
  localStorage.setItem('pendingWrites', JSON.stringify(queue));
  updateOfflineBanner();
}

async function flushPendingWrites() {
  const queue = JSON.parse(localStorage.getItem('pendingWrites') || '[]');
  while (queue.length > 0) {
    const entry = queue[0];  // FIFO: always first
    try {
      const response = await fetch(entry.url, {
        method: entry.method,
        headers: entry.headers,
        body: entry.body,
      });
      if (!response.ok) {
        // Server error (D-03): pause queue, show error banner
        localStorage.setItem('failedWrite', JSON.stringify({ ...entry, status: response.status }));
        updateErrorBanner();
        return;  // Stop flush
      }
      queue.shift();  // Dequeue on success
      localStorage.setItem('pendingWrites', JSON.stringify(queue));
    } catch (err) {
      if (err instanceof TypeError) {
        return;  // Network error (D-02): stop, wait for next poll
      }
    }
  }
  updateOfflineBanner();  // Clear banner when queue is empty
}
```

### Pattern 4: Connectivity Polling with Visibility Pause

**What:** `setInterval` fires every 10 seconds to fetch `/api/v1/health`. Polling is paused when the tab is backgrounded (`document.visibilityState === 'hidden'`) and resumed on the `visibilitychange` event.

**When to use:** The only reliable way to detect actual server reachability (vs. `navigator.onLine` which detects LAN presence, not internet).

**Example:**
```javascript
// Source: [CITED: developer.mozilla.org/en-US/docs/Web/API/Document/visibilityState]
let pollHandle = null;

function startPolling() {
  if (pollHandle) return;  // Already running
  pollHandle = setInterval(async () => {
    try {
      const response = await fetch('/api/v1/health', { cache: 'no-store' });
      if (response.ok) {
        setOnlineState(true);
        await flushPendingWrites();
      }
    } catch {
      setOnlineState(false);
    }
  }, 10_000);
}

function pausePolling() {
  clearInterval(pollHandle);
  pollHandle = null;
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    pausePolling();
  } else {
    startPolling();
  }
});

// Start polling on load
startPolling();
```

### Pattern 5: Draft Persistence and 24h Recovery

**What:** On every set change, serialize the complete workout state to `localStorage['workoutDraft']` including a `savedAt` timestamp. On `DOMContentLoaded`, check if a draft exists and was saved within the last 24h. If so, show the blocking recovery modal before rendering home screen.

**When to use:** Protects against accidental tab close or SW-triggered page reload during active workout.

**Example:**
```javascript
// Source: [ASSUMED] — standard timestamp-based localStorage expiry pattern
const DRAFT_KEY = 'workoutDraft';
const DRAFT_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

function saveDraft(workoutState) {
  const draft = { ...workoutState, savedAt: Date.now() };
  localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
}

function loadDraft() {
  const raw = localStorage.getItem(DRAFT_KEY);
  if (!raw) return null;
  const draft = JSON.parse(raw);
  const age = Date.now() - draft.savedAt;
  if (age >= DRAFT_TTL_MS) {
    localStorage.removeItem(DRAFT_KEY);  // D-10: silently delete stale drafts
    return null;
  }
  return draft;
}

// In DOMContentLoaded handler:
const draft = loadDraft();
if (draft) {
  showDraftRecoveryModal(draft);  // Blocking — home screen not shown until user chooses
} else {
  renderHomeScreen();
}

// Timer state: separate interval (D-12/D-14)
let timerPersistHandle = setInterval(() => {
  const existing = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
  if (existing) {
    existing.timerState = getTimerState();
    localStorage.setItem(DRAFT_KEY, JSON.stringify(existing));
  }
}, 5_000);
```

### Pattern 6: Draft Recovery Modal

**What:** A fixed-position blocking overlay that prevents home screen interaction until the user makes an explicit choice. Two buttons: "Resume" (primary, accent) and "Yes, discard" (secondary, destructive text style).

**When to use:** Draft exists and is less than 24h old.

**Example:**
```javascript
// Source: [ASSUMED] — standard modal overlay pattern
function showDraftRecoveryModal(draft) {
  const elapsed = formatTimeAgo(Date.now() - draft.savedAt);
  const modal = document.createElement('div');
  modal.id = 'draft-recovery-modal';
  modal.innerHTML = `
    <div class="modal-overlay">
      <div class="modal-panel">
        <p class="modal-body">Unfinished ${draft.dayLabel} · ${draft.liftName} — ${elapsed}</p>
        <button id="btn-resume" class="btn-primary">Resume</button>
        <button id="btn-discard" class="btn-text-destructive">Yes, discard</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  document.getElementById('btn-resume').addEventListener('click', () => {
    modal.remove();
    restoreWorkoutFromDraft(draft);  // Navigate to workout screen with restored state
  });

  document.getElementById('btn-discard').addEventListener('click', () => {
    localStorage.removeItem(DRAFT_KEY);
    modal.remove();
    renderHomeScreen();
  });
}
```

### Anti-Patterns to Avoid

- **Registering SW from inline script content / blob URL:** Browser security policy prohibits this. SW must be a URL-addressable file. [VERIFIED: multiple sources including bugzilla.mozilla.org/show_bug.cgi?id=1755166]
- **Caching API responses in the SW:** D-15 locks this out. It would cause stale workout data to be served from cache. Data freshness is the app's responsibility.
- **Using `navigator.onLine` as the connectivity signal for queue flushing:** It detects LAN presence, not server reachability. A machine connected to home WiFi with the server down appears "online". [CITED: developer.mozilla.org/en-US/docs/Web/API/Navigator/onLine]
- **Debouncing draft saves:** D-11 specifies real-time mirroring on every set change. Debouncing could result in missing the last set change before a tab close.
- **Running the poll while tab is hidden:** Wastes CPU/battery when user is not looking at the app. `visibilitychange` handler must pause the interval. [CITED: developer.mozilla.org/en-US/docs/Web/API/Document/visibilityState]
- **Caching sw.js file in nginx:** Without `Cache-Control: no-store` on the SW script, browser caches the old SW indefinitely and updates are never detected.
- **Starting the timer on draft resume:** D-12 specifies timer starts paused. Auto-starting the timer on resume surprises the user mid-lift.
- **Continuing queue flush after server error:** D-03 requires the queue to stop and show an error banner on 4xx/5xx. Continuing silently would process subsequent writes while a failed write sits in the queue.

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| SW update detection | Custom polling/version-check script | Browser's native SW update mechanism (byte-diff check on SW file) | Browser auto-checks SW script on every navigation and every 24h. Incrementing `CACHE_VERSION` in `sw.js` triggers detection automatically. |
| Request serialization | Custom binary format | `JSON.stringify` of `{ url, method, body, headers, timestamp }` | HTTP requests are text-based; JSON covers all needed fields. No binary needed for this payload size. |
| Offline detection | Complex network probing | `/api/v1/health` polling (already built in Phase 1) | The health endpoint exists, is lightweight, and tests actual server connectivity — not just local network. |
| Modal overlay | Third-party modal library | Vanilla HTML div with `position: fixed; inset: 0; z-index: 1000` | No library dependencies allowed. The pattern is 10 lines of CSS. |
| Time formatting ("2h ago") | `moment.js` / `date-fns` | Single inline helper `formatTimeAgo(ms)` | One function. Libraries are overkill. |

**Key insight:** The browser Service Worker API handles the hardest problems (caching, update detection, offline interception) natively. The app layer only needs to manage the queue and draft state — both of which are simple JSON in localStorage.

---

## Common Pitfalls

### Pitfall 1: sw.js Served from Wrong Path / Scope Too Narrow

**What goes wrong:** If `sw.js` is registered as `/js/sw.js`, its default scope is `/js/` — it cannot control requests to `/` or `/api/`. The app shell loads but nothing is cached.

**Why it happens:** SW scope defaults to the directory containing the SW script file.

**How to avoid:** Place `sw.js` at `frontend/sw.js` (served by nginx as `/sw.js` from the root). This gives it scope `/` automatically. Alternatively, add the `Service-Worker-Allowed: /` response header in nginx and specify scope explicitly in `register()`.

**Warning signs:** DevTools Application tab shows SW active but Cache Storage is empty.

### Pitfall 2: sw.js Cached by nginx — Updates Never Deployed

**What goes wrong:** nginx caches `sw.js` using its default cache settings. After a deploy, users still run the old SW because the browser fetches the cached script and sees no byte difference.

**Why it happens:** nginx may add or inherit cache headers that apply to all static files.

**How to avoid:** Explicitly set `Cache-Control: no-store` on `/sw.js` in `nginx.conf`. Verify with DevTools → Network → sw.js → Response Headers.

**Warning signs:** Incrementing `CACHE_VERSION` in sw.js has no effect after redeploy.

### Pitfall 3: `pendingWrites` Not Cleared After Flush

**What goes wrong:** Queue grows without bound, banner stays permanently visible, and writes are replayed multiple times causing duplicate workout records.

**Why it happens:** Forgetting to `queue.shift()` + `localStorage.setItem('pendingWrites', ...)` after a successful replay.

**How to avoid:** Always dequeue (`queue.shift()`) before moving to the next item. Persist the updated queue to localStorage after each successful flush.

**Warning signs:** Offline banner never clears even when server is healthy.

### Pitfall 4: Race Condition Between Draft Save and SW Page Reload

**What goes wrong:** `skipWaiting` + `clients.claim` causes the page to be reloaded by the new SW while the user is mid-workout. If the draft save is async or debounced, the most recent set changes may not be in localStorage when the page reloads.

**Why it happens:** `clients.claim()` takes control of all tabs immediately. If a page reload is triggered and draft saves are not synchronous, the last state may be lost.

**How to avoid:** Draft saves are synchronous (`localStorage.setItem` is synchronous). As long as `saveDraft()` is called synchronously in every set-change handler (not debounced), the state is always in localStorage before a reload can occur.

**Warning signs:** Draft recovery modal shows a workout state that is missing the last 1-2 sets.

### Pitfall 5: Fresh Offline Load Crashes (No In-Memory Data)

**What goes wrong:** Home screen JS assumes API data is available. On a fresh offline load (SW serves `index.html` from cache, but API calls fail), the app crashes with a TypeError when trying to access undefined data.

**Why it happens:** Forgetting that the SW caches the app shell (HTML/CSS/JS) but not API responses (D-15). On first offline load, there is no in-memory data at all.

**How to avoid:** Wrap all home screen API calls in try/catch. If the call fails and no in-memory data is available, render the "Unable to reach server" message (DATA-08/D-16). Never assume API data is present.

**Warning signs:** Console shows TypeError on home screen during offline testing.

### Pitfall 6: `failedWrite` Banner Shown Even After User Clears It

**What goes wrong:** The persistent error banner reappears on next page load even after user acknowledges and resolves the issue.

**Why it happens:** `localStorage['failedWrite']` persists across reloads. If not cleared after user acknowledgment, it is re-read on next `DOMContentLoaded`.

**How to avoid:** Clear `localStorage.removeItem('failedWrite')` when user acknowledges the failed write error (taps the banner to view and then dismisses). Only re-set it when a new server error occurs during flush.

**Warning signs:** Error banner appears even after a full page reload and server is healthy.

### Pitfall 7: Timer Persistence Interval Left Running After Workout Complete

**What goes wrong:** The 5-second timer persistence `setInterval` keeps writing to `localStorage['workoutDraft']` after the user completes the workout and the draft is deleted. If a new draft is created later, it may find stale timer data.

**Why it happens:** The interval is started on workout screen open but never cleared on workout complete.

**How to avoid:** `clearInterval(timerPersistHandle)` in the successful workout submission handler (same place that calls `localStorage.removeItem('workoutDraft')`).

**Warning signs:** localStorage shows `workoutDraft` re-appearing briefly after workout completion.

---

## Code Examples

### Complete sw.js File

```javascript
// Source: [CITED: developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Tutorials/CycleTracker/Service_workers]
// Source: [CITED: web.dev/articles/service-worker-lifecycle]

const CACHE_VERSION = 'v1';  // Increment on each deploy to bust old cache
const CACHE_NAME = `jt20-${CACHE_VERSION}`;

const STATIC_ASSETS = [
  './',
  './index.html',
  './manifest.json',
];

// Install: cache static assets, skip waiting immediately (D-01)
self.addEventListener('install', (event) => {
  self.skipWaiting();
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
      .then(() => clients.claim())
  );
});

// Fetch: cache-first for static assets, pass-through for API (D-14, D-15)
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // API calls: never cache (D-15)
  if (url.pathname.startsWith('/api/')) return;

  // Navigation: serve app shell from cache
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
```

### nginx.conf Addition for sw.js

```nginx
# Source: [CITED: thecodeship.com/web-development/guide-service-worker-pitfalls-best-practices/]
# In the server block, before the general location / block:
location = /sw.js {
    add_header Cache-Control "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0";
    expires off;
}
```

### 24h Draft Expiry Check

```javascript
// Source: [ASSUMED] — standard timestamp-based localStorage TTL pattern
function checkAndLoadDraft() {
  const raw = localStorage.getItem('workoutDraft');
  if (!raw) return null;
  try {
    const draft = JSON.parse(raw);
    const ageMs = Date.now() - (draft.savedAt || 0);
    if (ageMs >= 24 * 60 * 60 * 1000) {
      localStorage.removeItem('workoutDraft');  // D-10: silently discard
      return null;
    }
    return draft;
  } catch {
    localStorage.removeItem('workoutDraft');  // Corrupted data — discard
    return null;
  }
}
```

### Time-Ago Formatter (no library needed)

```javascript
// Source: [ASSUMED] — inline utility, no external library
function formatTimeAgo(ms) {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ago`;
}
```

---

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| navigator.onLine for offline detection | Polling actual server endpoint | Long-standing best practice | navigator.onLine detects LAN, not internet; polling verifies actual server reachability |
| SW registered via blob URL (web workers pattern) | SW must be a URL-addressable file | Browser security policy (pre-2018) | Developers coming from Web Worker patterns expect blob URL support; it does not exist for SW |
| Browser caches SW script file | nginx serves sw.js with Cache-Control: no-store | Best practice | Without no-cache header, SW updates are never detected after deploy |
| IndexedDB for all offline storage | localStorage for small payloads, IndexedDB for large/searchable data | Current guidance | For single-user apps with small JSON payloads, localStorage is simpler and appropriate |

**Deprecated/outdated:**
- **AppCache (application cache):** Replaced by Service Worker API. Do not use.
- **`navigator.onLine` as write-gate:** Unreliable — use health endpoint polling.

---

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | `localStorage` is sufficient for the write queue and draft (vs IndexedDB) | Standard Stack | If queue grows very large (many offline sessions without reconnection), localStorage's ~5MB limit could be hit. Extremely unlikely for a single-user workout app with small JSON payloads. |
| A2 | The write queue intercept pattern (try/catch around existing fetch calls in index.html) can wrap Phase 1-3 fetch calls without refactoring their call sites | Architecture Patterns / Pattern 3 | If existing fetch calls are not structured as async/await (e.g., using raw `.then()` chains in complex nesting), wrapping them may require refactoring. Likely low risk given Phase 2 CONTEXT.md confirms "Async/await for API calls." |
| A3 | `formatTimeAgo` inline helper is sufficient (no i18n needed) | Code Examples | If locale-specific time formatting is required. Not a concern for a solo personal app. |
| A4 | SW scope of `/` is achievable by placing `sw.js` in `frontend/` root (served as `/sw.js` by nginx) | Architecture Patterns / Pattern 1 | If nginx serves frontend files from a subpath (e.g., `/app/`), scope would need explicit `Service-Worker-Allowed` header. Verify nginx.conf from Phase 1 confirms root serving. |

**All other claims in this research were verified via official MDN/web.dev documentation.**

---

## Open Questions (RESOLVED)

1. **nginx.conf exact current state**
   - What we know: requirements.md repo layout shows `frontend/nginx.conf` exists. Phase 1 CONTEXT.md confirms nginx serves `index.html` as SPA fallback and proxies `/api/*` to FastAPI.
   - What's unclear: Whether the existing `nginx.conf` already has `location = /sw.js {}` block (unlikely since Phase 1 did not implement SW) or whether the general `location /` block would inadvertently cache `sw.js`.
   - Recommendation: Planner should include a task to add the `location = /sw.js { Cache-Control: no-store }` block to `nginx.conf` explicitly.
   - RESOLVED: Plan 04-01 Task 2 explicitly adds a `location = /sw.js { add_header Cache-Control no-store; }` exact-match block to `nginx.conf`, with `<read_first>` pointing to the current file. The executor will read the existing config before editing, handling whatever state it's in.

2. **`clients.claim()` and page reload behavior**
   - What we know: `clients.claim()` does NOT force a hard reload of existing tabs — it takes control of them (future fetches go through new SW) without refreshing the page.
   - What's unclear: Whether the app's JS (loaded under old SW) and the new SW's cache (written under new SW) will be in sync immediately. For this app, since the only cached file is `index.html` itself and all logic is inline, this is not an issue — the next navigation will load from the new cache.
   - Recommendation: Document this behavior in the plan so implementer understands "take control" != "force reload."
   - RESOLVED: Plan 04-01 Task 1 (`sw.js`) uses `skipWaiting` + `clients.claim()` and the plan's task note confirms "take control ≠ force reload." The draft-recovery modal (Plan 04-03) handles state restoration for any workout in progress when a SW update fires. No hard reload is expected or required.

3. **`pendingWrites` and `workoutDraft` schema alignment**
   - What we know: CONTEXT.md specifies `pendingWrites` entry schema as `{ url, method, body, headers, timestamp }` and `workoutDraft` includes all workout state plus `savedAt`.
   - What's unclear: The exact structure of `workoutDraft.timerState` — what fields does the timer need (running, remaining seconds, preset)?
   - Recommendation: Planner should define `workoutDraft` schema precisely (or defer to the implementer based on Phase 2 timer state structure).
   - RESOLVED: Plan 04-03 `<interfaces>` block defines `workoutDraft.timerState` as `{ remaining: number, running: false, endTime: null }` — `running` is always `false` on save (timer persists state but resumes paused, per D-12), `endTime` is cleared. The executor reads Phase 2 timer code to confirm field names before writing.

---

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Docker | Running nginx + FastAPI containers | Yes | 29.4.3 | — |
| nginx | Serving `frontend/` static files + `sw.js` | Yes (in Docker) | Runs in container | — |
| FastAPI `/api/v1/health` | Connectivity polling target | Yes (Phase 1 built it) | — | — |
| Browser Service Worker API | Offline caching | Yes (Baseline Widely Available since 2018) | — | Graceful degradation: SW registration in `if ('serviceWorker' in navigator)` guard |
| localStorage | Write queue + draft | Yes (universal browser support) | — | — |
| HTTPS | SW requirement | Yes (Traefik + Let's Encrypt via VPS) | — | localhost works without HTTPS for dev testing |

**Missing dependencies with no fallback:** None.

**Missing dependencies with fallback:** None required — all browser APIs are natively available.

---

## Security Domain

> Security enforcement is not explicitly disabled in config.json (`security_enforcement` key absent = enabled). Phase 4 adds minimal attack surface (all changes are client-side with no new API endpoints), but relevant ASVS categories apply.

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | No | Phase 4 adds no auth paths; HTTP Basic Auth handled by Traefik (existing) |
| V3 Session Management | No | No session tokens in SW scope or localStorage |
| V4 Access Control | No | No new API endpoints |
| V5 Input Validation | Partial | `pendingWrites` replay: requests are serialized from the app's own fetch calls. No external input. Draft recovery: parsed with `JSON.parse` wrapped in try/catch. |
| V6 Cryptography | No | No cryptographic operations |

### Known Threat Patterns for Service Workers + localStorage

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| XSS access to localStorage (read `workoutDraft`, `pendingWrites`) | Information Disclosure | Existing Content Security Policy (if any) + HTTPS. localStorage is same-origin only. For a personal self-hosted app with HTTP Basic Auth at the Traefik layer, XSS risk is minimal. |
| SW serving stale cached content after security patch | Spoofing | Cache versioning (increment `CACHE_VERSION` on security-relevant deploys) + `no-store` on sw.js itself |
| localStorage quota exhaustion (DoS) | Denial of Service | Single-user app — no external attacker. Quota exhaustion from legitimate use is near-impossible with workout JSON payloads. |
| Corrupted localStorage data causing crash | Denial of Service | `try/catch` around all `JSON.parse()` calls; clear corrupted keys and continue |

---

## Sources

### Primary (HIGH confidence)
- [MDN: Using Service Workers](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers) — registration, cache-first, skipWaiting/clients.claim patterns
- [MDN: CycleTracker Service Workers Tutorial](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Tutorials/CycleTracker/Service_workers) — complete sw.js file structure, file placement requirement
- [web.dev: Service Worker Lifecycle](https://web.dev/articles/service-worker-lifecycle) — skipWaiting + clients.claim behavior; tab reload behavior (NOT a forced reload)
- [MDN: Document.visibilityState](https://developer.mozilla.org/en-US/docs/Web/API/Document/visibilityState) — visibilitychange event pattern
- [MDN: Navigator.onLine](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/onLine) — unreliability of navigator.onLine for server connectivity
- [MDN: Cache API](https://developer.mozilla.org/en-US/docs/Web/API/Cache) — cache.addAll, cache.match, cache.put
- [MDN: localStorage](https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage) — setItem, getItem, removeItem, JSON serialization pattern
- [Mozilla Bugzilla #1755166](https://bugzilla.mozilla.org/show_bug.cgi?id=1755166) — Confirmed: SW cannot be registered from blob URL
- [web.dev: Offline Data](https://web.dev/learn/pwa/offline-data/) — localStorage vs IndexedDB guidance for PWAs

### Secondary (MEDIUM confidence)
- [The Code Ship: Service Worker Pitfalls](https://www.thecodeship.com/guide-service-worker-pitfalls-best-practices/) — nginx no-cache header for sw.js
- [GitHub: h5bp/server-configs-nginx issue #158](https://github.com/h5bp/server-configs-nginx/issues/158) — nginx sw.js Cache-Control pattern

### Tertiary (LOW confidence)
- None — all critical claims verified via official sources.

---

## Metadata

**Confidence breakdown:**
- Standard Stack: HIGH — all technology is browser-native, verified via MDN official docs
- Architecture: HIGH — file structure and patterns confirmed via official MDN tutorial
- Pitfalls: HIGH for SW-specific (verified), MEDIUM for app integration pitfalls (based on common patterns)
- localStorage patterns: HIGH — verified via MDN

**Research date:** 2026-05-15
**Valid until:** 2026-08-15 (Service Worker API is stable; browser API changes are rare)
