# Phase 4: Data Resilience & Offline — Pattern Map

**Mapped:** 2026-05-16
**Files analyzed:** 3 (frontend/sw.js, frontend/index.html, frontend/nginx.conf)
**Analogs found:** 3 / 3

---

## Important Context: No Frontend Directory Yet

The `frontend/` directory does not exist in the repository. Phases 1–3 are API-only work; the
frontend is created as part of Phase 2 execution. Phase 4 builds on the `frontend/index.html`
and `frontend/nginx.conf` that Phase 2 will deliver.

**Implication for pattern sourcing:** All patterns come from planning documents, not from
running code. The analogs below are drawn from:
- `requirements.md` (repo root) — canonical nginx.conf and docker-compose structure
- Phase 2 RESEARCH.md — the authoritative specification for `index.html` structure, JS module
  organization, fetch patterns, localStorage patterns, modal patterns, and timer patterns
- Phase 3 CONTEXT.md — confirms Phase 3 extends `frontend/index.html` with the same patterns
- Phase 4 RESEARCH.md — the SW implementation and write queue patterns

The patterns extracted below are exact specifications, not guesses. Phase 2 will produce
`index.html` precisely as described in 02-RESEARCH.md. Phase 4 adds to that file.

---

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|------|-----------|----------------|---------------|
| `frontend/sw.js` | service | event-driven | Phase 4 RESEARCH.md Pattern 1 + Code Examples | spec-match (no existing SW in codebase) |
| `frontend/index.html` | component + utility | CRUD + event-driven | `frontend/index.html` (Phase 2/3 output) | exact (this file is being modified) |
| `frontend/nginx.conf` | config | request-response | `requirements.md` lines 626-643 | exact (canonical spec exists) |

---

## Pattern Assignments

### `frontend/sw.js` (service, event-driven)

**Analog:** Phase 4 RESEARCH.md Code Examples (lines 588-640) — no existing SW in codebase.
This is the only new file this phase creates from scratch. All patterns come from the locked
decisions (D-01, D-14, D-15) and the research document.

**File placement rule:** `sw.js` MUST be in `frontend/` root (served as `/sw.js` by nginx).
This gives it scope `/` automatically. If placed in a subdirectory like `frontend/js/sw.js`,
its scope is `/js/` and it cannot control `index.html` or `/api/` requests.

**Cache name pattern** (from Phase 4 RESEARCH.md lines 592-594):
```javascript
const CACHE_VERSION = 'v1';  // Increment on each deploy to bust old cache
const CACHE_NAME = `jt20-${CACHE_VERSION}`;

const STATIC_ASSETS = [
  './',
  './index.html',
  './manifest.json',
];
```

**Install event pattern — D-01 skipWaiting + cache population** (RESEARCH.md lines 601-607):
```javascript
self.addEventListener('install', (event) => {
  self.skipWaiting();  // D-01: take over immediately without waiting for old SW to die
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(STATIC_ASSETS))
  );
});
```

**Activate event pattern — D-01 clients.claim + old cache cleanup** (RESEARCH.md lines 609-618):
```javascript
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))
      ))
      .then(() => clients.claim())  // D-01: claim all open tabs immediately
  );
});
```

**Fetch event pattern — D-14 cache-first for static, D-15 pass-through for API** (RESEARCH.md lines 620-639):
```javascript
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
```

**Anti-patterns to avoid in sw.js:**
- Do NOT register from a blob URL (browser security policy prohibits it)
- Do NOT cache `/api/*` responses (D-15 locked)
- Do NOT add `event.waitUntil(self.skipWaiting())` — `skipWaiting()` returns a Promise but
  does not need to be waited on; `event.waitUntil` should wrap the cache.addAll() call

---

### `frontend/index.html` (component + utility, CRUD + event-driven)

**Analog:** Phase 2 RESEARCH.md (lines 1050-1215) — the full structural specification for this
file. Phase 3 CONTEXT.md confirms Phase 3 adds to it using the same pattern. Phase 4 adds
further to the same file.

**Critical rule for Phase 4 modifications:** All Phase 4 additions are *additions to existing
sections*, not rewrites. The Phase 2 file structure (10 CSS sections + 8 JS modules) must be
preserved. Phase 4 inserts new elements and new JS blocks within the existing skeleton.

#### 4a. SW Registration (new — add to BOOT section)

**Analog:** Phase 2 RESEARCH.md BOOT pattern (lines 1206-1211) — existing DOMContentLoaded
handler. Phase 4 adds SW registration inside the same handler.

**Pattern** (Phase 4 RESEARCH.md Pattern 1, lines 219-225):
```javascript
// Add at the top of the existing DOMContentLoaded handler, before renderHome()
document.addEventListener('DOMContentLoaded', async () => {
  // SW registration (Phase 4 addition — first thing in handler)
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(err => {
      console.error('SW registration failed:', err);
    });
  }
  // ... existing Phase 2 BOOT code (generateIcons, replaceState, renderHome) follows
});
```

**Integration point:** The existing BOOT section in Phase 2 has this structure:
```javascript
window.addEventListener('DOMContentLoaded', async () => {
  generateIcons();
  history.replaceState({ view: 'home' }, '', '/');
  window.addEventListener('popstate', (e) => showView(e.state?.view ?? 'home', false));
  await renderHome();
});
```
Phase 4 adds SW registration at the start of this handler, and then adds `checkDraft()` call
before `renderHome()` (see 4c below for the draft check pattern).

#### 4b. Write Queue Module (new JS module — add to `<script>` block)

**Analog:** Phase 2 RESEARCH.md MODULE: API section (lines 1154-1160) — the existing `apiFetch()`
and `postWorkout()` pattern. Phase 4 wraps or extends those calls.

**localStorage keys** (from CONTEXT.md Claude's Discretion):
```javascript
// Constants — add near top of <script> block alongside existing DRAFT_KEY
const PENDING_WRITES_KEY = 'pendingWrites';
const FAILED_WRITE_KEY   = 'failedWrite';
```

**pendingWrites entry schema** (CONTEXT.md Claude's Discretion):
```javascript
// Entry shape for every queued write
// { url: string, method: string, body: string, headers: object, timestamp: number }
```

**Enqueue pattern — called from existing fetch catch blocks** (Phase 4 RESEARCH.md Pattern 3,
lines 312-318):
```javascript
function enqueueWrite(entry) {
  const queue = JSON.parse(localStorage.getItem(PENDING_WRITES_KEY) || '[]');
  queue.push(entry);
  localStorage.setItem(PENDING_WRITES_KEY, JSON.stringify(queue));
  updateOfflineBanner();
}
```

**apiWrite wrapper — wraps existing POST/PUT calls** (Phase 4 RESEARCH.md Pattern 3, lines 296-320):
```javascript
async function apiWrite(url, method, body) {
  try {
    const response = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      // Server error (D-04): HTTP 4xx/5xx — not a network error
      throw new ServerError(response.status, await response.json());
    }
    return response;
  } catch (err) {
    if (err instanceof TypeError) {
      // Network error (D-04): TypeError = no response = queue for retry
      enqueueWrite({
        url, method,
        body: JSON.stringify(body),
        headers: { 'Content-Type': 'application/json' },
        timestamp: Date.now()
      });
    } else {
      throw err;  // Re-throw ServerError for caller
    }
  }
}
```

**Flush pattern — called from health poll on reconnect** (Phase 4 RESEARCH.md Pattern 3,
lines 328-353):
```javascript
async function flushPendingWrites() {
  const queue = JSON.parse(localStorage.getItem(PENDING_WRITES_KEY) || '[]');
  while (queue.length > 0) {
    const entry = queue[0];  // FIFO: always process first item
    try {
      const response = await fetch(entry.url, {
        method: entry.method,
        headers: entry.headers,
        body: entry.body,
      });
      if (!response.ok) {
        // Server error (D-03): pause queue, show error banner, do not continue
        localStorage.setItem(FAILED_WRITE_KEY, JSON.stringify({
          ...entry, status: response.status
        }));
        updateErrorBanner();
        return;
      }
      queue.shift();  // Dequeue on success — MUST also persist to localStorage
      localStorage.setItem(PENDING_WRITES_KEY, JSON.stringify(queue));
    } catch (err) {
      if (err instanceof TypeError) {
        return;  // Network error (D-02): stop flush, wait for next poll cycle
      }
    }
  }
  updateOfflineBanner();  // Clear banner when queue drained
}
```

#### 4c. Connectivity Polling Module (new JS module)

**Analog:** Phase 2 RESEARCH.md MODULE: Timer (lines 1188-1192) — the `setInterval` + 
`visibilitychange` pattern already used for the rest timer. Phase 4 applies the same
`document.visibilityState` pattern to health polling.

**Pattern** (Phase 4 RESEARCH.md Pattern 4, lines 366-396):
```javascript
let pollHandle = null;

function startPolling() {
  if (pollHandle) return;  // Guard: already running
  pollHandle = setInterval(async () => {
    try {
      const response = await fetch('/api/v1/health', { cache: 'no-store' });
      if (response.ok) {
        await flushPendingWrites();
      }
    } catch {
      // Network error — keep polling, do not crash
    }
  }, 10_000);  // D-05: fixed 10-second interval, no backoff (D-06)
}

function pausePolling() {
  clearInterval(pollHandle);
  pollHandle = null;
}

// D-05: pause when tab hidden, resume when visible
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    pausePolling();
  } else {
    startPolling();
  }
});
```

**Integration point:** `startPolling()` is called from the BOOT handler on initial load, after
the draft check. It runs throughout the lifetime of the page. It shares the
`visibilitychange` listener with the existing rest timer (Phase 2 Pattern 5) — both listen
on the same event but manage independent interval handles.

#### 4d. Draft Persistence (modification to existing MODULE: State)

**Analog:** Phase 2 RESEARCH.md MODULE: State + Pattern 10 (lines 1147-1151, 793-829) —
the existing `saveDraft()`, `loadDraft()`, `clearDraft()` functions. Phase 4 modifies
`saveDraft()` to add `savedAt: Date.now()` and updates `loadDraft()` to enforce the 24h TTL.

**Updated saveDraft pattern** (Phase 4 RESEARCH.md Pattern 5, lines 411-414):
```javascript
// Modified version of Phase 2's saveDraft() — add savedAt timestamp
function saveDraft() {
  if (!appState.draft) return;
  try {
    const draft = { ...appState.draft, savedAt: Date.now() };
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch (e) {
    console.warn('Draft save failed:', e);
  }
}
```

**Updated loadDraft / checkAndLoadDraft pattern** (Phase 4 RESEARCH.md Code Examples,
lines 656-673):
```javascript
const DRAFT_TTL_MS = 24 * 60 * 60 * 1000;  // D-10: 24h TTL

function checkAndLoadDraft() {
  const raw = localStorage.getItem(DRAFT_KEY);
  if (!raw) return null;
  try {
    const draft = JSON.parse(raw);
    const ageMs = Date.now() - (draft.savedAt || 0);
    if (ageMs >= DRAFT_TTL_MS) {
      localStorage.removeItem(DRAFT_KEY);  // D-10: silently delete stale drafts
      return null;
    }
    return draft;
  } catch {
    localStorage.removeItem(DRAFT_KEY);  // Corrupted data — discard and continue
    return null;
  }
}
```

**Timer persistence interval** (Phase 4 RESEARCH.md Pattern 5, lines 436-443 and Phase 2
RESEARCH.md Pattern 5, lines 572-584):
```javascript
// D-12: persist timer state every 5 seconds (not every tick)
// Must be cleared on workout completion alongside clearDraft()
let timerPersistHandle = setInterval(() => {
  const existing = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
  if (existing) {
    existing.timerState = {
      remaining: globalTimer.remaining,
      running: false,  // D-12: timer saved as paused — never auto-start on resume
      endTime: null,   // D-12: clear endTime so timer resumes from remaining count
    };
    localStorage.setItem(DRAFT_KEY, JSON.stringify(existing));
  }
}, 5_000);
```

**clearDraft integration** (Phase 4 RESEARCH.md Pitfall 7, lines 572-578):
```javascript
// Modified version of Phase 2's clearDraft() — must also clear timerPersistHandle
function clearDraft() {
  localStorage.removeItem(DRAFT_KEY);
  clearInterval(timerPersistHandle);  // Phase 4 addition: stop timer persistence
  timerPersistHandle = null;
  appState.draft = null;
}
```

#### 4e. Draft Recovery Modal (new HTML element + JS module)

**Analog:** Phase 2 RESEARCH.md Pattern 9 / `<dialog id="modal-pr">` (lines 739-787) — the
existing PR celebration modal pattern. Phase 4 adds a second modal using the same
`<dialog>` element and `.showModal()` / `.close()` pattern.

**HTML element — add to MODALS section of body** (Phase 4 RESEARCH.md Pattern 6,
lines 454-480; Phase 2 RESEARCH.md lines 1140-1142):
```html
<!-- Phase 4 addition — add after existing <dialog id="modal-pr"> -->
<dialog id="modal-draft-recovery">
  <div class="modal-content">
    <p id="draft-recovery-description" class="modal-body"></p>
    <button id="btn-resume-draft" class="btn-primary">Resume</button>
    <button id="btn-discard-draft" class="btn-text-destructive">Yes, discard</button>
  </div>
</dialog>
```

**CSS — add to MODALS section** (reuse Phase 2 dialog styles from lines 774-787):
```css
/* Draft recovery modal inherits all <dialog> base styles from Phase 2.
   Only the destructive text button needs a new style: */
.btn-text-destructive {
  background: none;
  border: none;
  color: #ef4444;   /* red-500 — destructive action */
  font-size: 14px;
  padding: 0.75rem 1rem;
  min-height: 44px;
  cursor: pointer;
}
```

**JS showDraftRecoveryModal function** (Phase 4 RESEARCH.md Pattern 6, lines 455-480):
```javascript
// Add to MODULE: State or a new MODULE: Draft Recovery section
function showDraftRecoveryModal(draft) {
  const elapsed = formatTimeAgo(Date.now() - draft.savedAt);
  const desc = document.getElementById('draft-recovery-description');
  desc.textContent = `Unfinished ${draft.dayLabel} · ${draft.liftName} — ${elapsed}`;

  const modal = document.getElementById('modal-draft-recovery');
  modal.showModal();  // same pattern as Phase 2's modal-pr.showModal()

  document.getElementById('btn-resume-draft').onclick = () => {
    modal.close();
    restoreWorkoutFromDraft(draft);
  };

  document.getElementById('btn-discard-draft').onclick = () => {
    localStorage.removeItem(DRAFT_KEY);
    modal.close();
    renderHomeScreen();
  };
}
```

**formatTimeAgo helper** (Phase 4 RESEARCH.md Code Examples, lines 679-685):
```javascript
function formatTimeAgo(ms) {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ago`;
}
```

**Integration point in BOOT handler** — replace the existing `await renderHome()` call with
a draft check:
```javascript
// Phase 4 modification to BOOT handler (replaces bare renderHome() call):
document.addEventListener('DOMContentLoaded', async () => {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(err => console.error('SW:', err));
  }
  generateIcons();
  history.replaceState({ view: 'home' }, '', '/');
  window.addEventListener('popstate', (e) => showView(e.state?.view ?? 'home', false));

  // Phase 4: check for stale draft before showing home screen (D-07/D-10/D-11)
  const draft = checkAndLoadDraft();
  if (draft) {
    showDraftRecoveryModal(draft);  // Blocking — home screen waits for user choice
  } else {
    await renderHome();
  }

  startPolling();  // Phase 4: start health polling after initial render
});
```

#### 4f. Offline Banner and Error Banner (new HTML elements + CSS)

**Analog:** Phase 2 RESEARCH.md FAB styles (lines 434-464) — the existing `position: fixed`
element pattern. Phase 4 adds two more fixed-position elements using the same pattern.

**HTML elements — add to body, before closing `</body>` tag** (CONTEXT.md Claude's
Discretion):
```html
<!-- Phase 4 addition: offline/pending banner — fixed top, hidden by default -->
<div id="banner-offline" class="banner banner-offline" hidden>
  <span id="banner-offline-text">Syncing queued writes...</span>
</div>

<!-- Phase 4 addition: server error banner — fixed top, hidden by default -->
<div id="banner-error" class="banner banner-error" hidden>
  <span id="banner-error-text">1 write could not be synced — tap to view</span>
</div>
```

**CSS — add to COMPONENT STYLES section** (Phase 2 RESEARCH.md CSS token patterns, lines
426-431):
```css
/* Phase 4: banners — fixed top, full-width, above all content */
.banner {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  z-index: 200;   /* above FAB z-index: 100 */
  padding: 0.75rem 1rem;
  font-size: 14px;
  text-align: center;
  min-height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.banner-offline {
  background-color: #7f1d1d;  /* dark red — warning, not accent blue */
  color: #fca5a5;
}

.banner-error {
  background-color: #7f1d1d;
  color: #fca5a5;
  cursor: pointer;  /* tappable — shows failed write detail (D-03) */
}
```

**Banner update functions** (driven by localStorage state, not inline event handlers per
Phase 2 anti-patterns):
```javascript
function updateOfflineBanner() {
  const queue = JSON.parse(localStorage.getItem(PENDING_WRITES_KEY) || '[]');
  const failedWrite = localStorage.getItem(FAILED_WRITE_KEY);
  const banner = document.getElementById('banner-offline');
  const hasErrorBanner = !!failedWrite;
  // Show offline banner if queue non-empty AND no active error banner
  // (error banner takes precedence when a specific failure needs attention)
  banner.hidden = queue.length === 0 || hasErrorBanner;
  if (!banner.hidden) {
    document.getElementById('banner-offline-text').textContent =
      `${queue.length} write${queue.length === 1 ? '' : 's'} queued — waiting for connection`;
  }
}

function updateErrorBanner() {
  const failedWrite = JSON.parse(localStorage.getItem(FAILED_WRITE_KEY) || 'null');
  const banner = document.getElementById('banner-error');
  banner.hidden = !failedWrite;
  if (failedWrite) {
    document.getElementById('banner-error-text').textContent =
      `1 write could not be synced — tap to view`;
    banner.onclick = () => showFailedWriteDetail(failedWrite);
  }
}
```

---

### `frontend/nginx.conf` (config, request-response)

**Analog:** `requirements.md` lines 626-643 — canonical nginx.conf structure for this project.
This is the exact content specified in the requirements document. Phase 4 adds a single
`location = /sw.js {}` block to the existing structure.

**Existing nginx.conf structure** (requirements.md lines 626-643):
```nginx
server {
    listen 80;
    root /usr/share/nginx/html;
    index index.html;

    location /api/ {
        proxy_pass http://api:8000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }

    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

**Phase 4 addition — `location = /sw.js` block** (Phase 4 RESEARCH.md Pattern 2 + Code
Examples, lines 280-285, 644-651):
```nginx
server {
    listen 80;
    root /usr/share/nginx/html;
    index index.html;

    # Phase 4: sw.js must never be cached by nginx or browser.
    # Without this, SW updates are never detected after deploy.
    # Must appear BEFORE the general location / block (nginx exact-match takes priority).
    location = /sw.js {
        add_header Cache-Control "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0";
        expires off;
    }

    location /api/ {
        proxy_pass http://api:8000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }

    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

**Why `location = /sw.js` (exact match) before `location /` (prefix match):** nginx processes
exact-match locations (`=`) before prefix locations (`/`). Placing the `sw.js` block before
`location /` is belt-and-suspenders — nginx would find it either way due to match priority,
but explicit ordering makes the intent readable. The `=` prefix ensures only `/sw.js` gets
the no-cache header, not any file containing "sw" in its path.

---

## Shared Patterns

### localStorage Access (All Phase 4 JS)

**Source:** Phase 2 RESEARCH.md Pattern 10 (lines 793-831)  
**Apply to:** All localStorage reads and writes in Phase 4

Every localStorage call is wrapped in try/catch. Private browsing throws SecurityError on
setItem. Reads use `|| '[]'` / `|| 'null'` fallbacks to avoid null-parse crashes.

```javascript
// Pattern for all localStorage reads:
const queue = JSON.parse(localStorage.getItem(PENDING_WRITES_KEY) || '[]');

// Pattern for all localStorage writes:
try {
  localStorage.setItem(key, JSON.stringify(value));
} catch (e) {
  console.warn('localStorage write failed:', e);
  // Fail gracefully — do not crash the workout
}

// Pattern for reading potentially corrupted data:
try {
  const val = JSON.parse(localStorage.getItem(key) || 'null');
  // use val
} catch {
  localStorage.removeItem(key);  // Discard corrupted, start fresh
}
```

### setInterval + visibilitychange (Polling and Timer Persistence)

**Source:** Phase 2 RESEARCH.md Pattern 5 (lines 499-570) — rest timer implementation  
**Apply to:** Connectivity polling (Phase 4 startPolling/pausePolling), timer persistence interval

Both intervals follow the same pattern: store handle in a module-level variable, clear on
`visibilityState === 'hidden'`, restart on visible. The existing rest timer already uses
`document.addEventListener('visibilitychange', ...)` — Phase 4 adds a second listener on the
same event for the polling interval. Two separate listeners, two separate interval handles.

```javascript
// The Phase 2 rest timer already does:
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { clearInterval(intervalId); }
  else if (running) { intervalId = setInterval(tick, 1000); tick(); }
});

// Phase 4 adds a second independent visibilitychange listener:
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { pausePolling(); }
  else { startPolling(); }
});
// Multiple listeners on the same event are fine — they run independently.
```

### Modal Pattern (`<dialog>`)

**Source:** Phase 2 RESEARCH.md Pattern 9 (lines 739-787)  
**Apply to:** Draft recovery modal (Phase 4 new element)

All modals use the native `<dialog>` element with `.showModal()` / `.close()`. The existing
`modal-pr` dialog establishes the base styles (`background: #1a1a1a`, border, border-radius,
color, max-width). The draft recovery modal inherits those styles — only the destructive
"Yes, discard" button needs a new `.btn-text-destructive` class.

```css
/* Existing Phase 2 modal base styles (already in index.html): */
dialog::backdrop { background: rgba(0, 0, 0, 0.7); }
dialog {
  background: #1a1a1a;
  border: 1px solid var(--color-border);
  border-radius: 12px;
  color: var(--color-text);
  max-width: min(400px, 90vw);
  padding: 2rem;
}
/* Phase 4 only needs to add .btn-text-destructive */
```

### fetch() API Call Pattern

**Source:** Phase 2 RESEARCH.md MODULE: API (lines 1154-1160) — `apiFetch()` + `postWorkout()`  
**Apply to:** apiWrite() wrapper, flushPendingWrites() queue replay, health polling fetch

All fetch calls use `async/await`. Error distinction:
- `instanceof TypeError` = network failure (no response, connection refused, offline)
- `!response.ok` (HTTP 4xx/5xx) = server error (response received but failed)

```javascript
// Phase 2 establishes this distinction in apiFetch():
async function apiFetch(path, options = {}) {
  // ... fetch call ...
  // response.ok check distinguishes HTTP errors from network errors
}

// Phase 4 extends this pattern in apiWrite():
try {
  const response = await fetch(url, options);
  if (!response.ok) { /* server error — D-04 */ }
} catch (err) {
  if (err instanceof TypeError) { /* network error — D-04 */ }
}
```

---

## No Analog Found

No files are entirely without analog. All three Phase 4 files have clear patterns to follow:

| File | Analog Source | Notes |
|------|---------------|-------|
| `frontend/sw.js` | Phase 4 RESEARCH.md Code Examples (complete file, lines 588-640) | No existing SW in codebase; use research spec verbatim with cache name `jt20-v1` |
| `frontend/index.html` additions | Phase 2 RESEARCH.md (entire document) | Modifying existing file; patterns for every addition exist in the research |
| `frontend/nginx.conf` addition | `requirements.md` lines 626-643 + Phase 4 RESEARCH.md Pattern 2 | Adding single location block to canonical spec |

---

## Key Integration Points (for planner task sequencing)

1. **SW registration depends on nginx.conf change being deployed first.** If nginx.conf
   does not have `no-store` on `/sw.js`, the browser may cache the initial SW script and
   never detect updates. The nginx.conf change must be deployed atomically with `sw.js`.

2. **Draft recovery modal must execute before `renderHome()`** in the BOOT handler.
   The existing `await renderHome()` call in the BOOT handler becomes conditional:
   only called if `checkAndLoadDraft()` returns null.

3. **`clearDraft()` must also clear `timerPersistHandle`.** The Phase 2 `clearDraft()`
   function does not know about the timer persistence interval. Phase 4 modifies `clearDraft()`
   to add `clearInterval(timerPersistHandle)` — this is the same file, same function, safe edit.

4. **`flushPendingWrites()` must clear `failedWrite` before flushing.** If a `failedWrite`
   exists in localStorage (from a prior D-03 server error), the user acknowledged it by
   tapping the banner. The queue flush should only proceed after `failedWrite` is cleared.
   The error banner's click handler must call `localStorage.removeItem(FAILED_WRITE_KEY)`
   and `updateOfflineBanner()` before resuming the queue.

5. **`saveDraft()` is called from Phase 2's set-change handlers.** Phase 4 modifies
   `saveDraft()` to add `savedAt: Date.now()` — this is a backward-compatible addition.
   The Phase 2 `loadDraft()` function's TTL check is updated to use `draft.savedAt`
   instead of `new Date(draft.startedAt).getTime()`.

---

## Metadata

**Analog search scope:** `.planning/` directory (planning documents and existing summaries);
`api/` directory (for established coding patterns). `frontend/` does not exist yet.

**Files scanned:** 10 (04-CONTEXT.md, 04-RESEARCH.md, 02-CONTEXT.md, 02-RESEARCH.md,
03-CONTEXT.md, 03-UI-SPEC.md, 01-CONTEXT.md, 01-01-PLAN.md, requirements.md, api/main.py)

**Pattern extraction date:** 2026-05-16
