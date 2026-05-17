---
plan: 04-02
phase: 04-data-resilience-offline
status: complete
completed: 2026-05-17
subsystem: frontend/pwa
tags: [offline, write-queue, connectivity-polling, banners, localStorage]
dependency_graph:
  requires: [04-01]
  provides: [write-queue, connectivity-polling, offline-banner, error-banner, offline-safe-home]
  affects: [frontend/index.html]
tech_stack:
  added: []
  patterns: [FIFO write queue, health endpoint polling, visibilitychange pause/resume, localStorage try/catch, offline-safe fetch]
key_files:
  created: []
  modified: [frontend/index.html]
decisions:
  - ServerError class used to distinguish 4xx/5xx from TypeError (network) errors per D-04
  - alert() used for showFailedWriteDetail to avoid modal complexity for edge-case D-03 path
  - postWorkout/postBlocks/putT2aTMs all wired through apiWrite (DATA-04)
  - renderOfflineState shows "Unable to reach server" in block-week-display + hides TM grid/day buttons (D-16/DATA-08)
  - appState.block now cached on renderHome success path so offline re-renders use last-fetched data
  - node --check deviates on .html files in Node v20 — JS extracted and verified separately (JS_SYNTAX_OK)
metrics:
  duration: 20m
  tasks_completed: 3
  files_modified: 1
---

# Phase 4 Plan 02: Write Queue & Offline Banners Summary

## One-liner

FIFO write queue in localStorage with apiWrite wrapper, health-endpoint polling every 10s with visibility pause, persistent offline/error banners, and offline-safe home screen that shows "Unable to reach server" instead of crashing.

## What was built

Added three coordinated layers to `frontend/index.html`:

**Write Queue (MODULE: WriteQueue):** `ServerError` class distinguishes HTTP 4xx/5xx from network errors. `apiWrite(url, method, body)` wraps all POST/PUT fetch calls — on `TypeError` (network failure, D-04) it serializes the request to `localStorage['pendingWrites']` via `enqueueWrite`; on `!response.ok` it throws `ServerError` for the caller to handle. `flushPendingWrites()` replays the queue FIFO: success dequeues + persists (Pitfall 3); a 4xx/5xx pauses the queue, writes to `localStorage['failedWrite']`, and calls `updateErrorBanner()` (D-03); a TypeError stops without modifying the queue (D-02). `updateOfflineBanner()` shows the offline banner only when the queue is non-empty AND no `failedWrite` exists. `updateErrorBanner()` shows the persistent error banner when `failedWrite` exists; tapping calls `showFailedWriteDetail()` which alerts the endpoint/timestamp/status and then removes `failedWrite` from localStorage so the queue can resume on the next poll (Pitfall 6). All localStorage reads/writes wrapped in try/catch with fallback (T-04-05).

**Connectivity Polling (MODULE: ConnectivityPoller):** Module-level `pollHandle`. `startPolling()` guards against double-start then sets a 10-second `setInterval` fetching `/api/v1/health` with `{ cache: 'no-store' }`; on `response.ok` awaits `flushPendingWrites()`; entire fetch wrapped in try/catch (D-05, D-06). `pausePolling()` clears the interval. A `visibilitychange` listener pauses on `hidden` and resumes on `visible` — independent of the rest timer's existing listener (Shared Patterns). `startPolling()` called at end of BOOT `DOMContentLoaded` handler with SW registration still first.

**Offline Banners (Task 1 HTML+CSS):** Two `hidden` fixed-position divs at top of page: `banner-offline` (dark-red `#7f1d1d` / `#fca5a5`) and `banner-error` (same colors + `cursor: pointer`). CSS section 14 `.banner` rule uses `position: fixed; top: 0; z-index: 200` — above FAB z-index 100.

**Offline-Safe Home Load:** `renderHome()` now catches `TypeError` specifically. If `appState.block` has cached data from a prior successful load, it re-renders with that data (DATA-08 read from memory). If no cached data exists (fresh offline load), `renderOfflineState()` renders "Unable to reach server" in the block-week-display with an informational message, hiding TM grid and day buttons (D-16/Pitfall 5). `appState.block` is now assigned in the success path of `renderHome()` so the cache is always current.

## Tasks completed

- [x] Task 1: Add offline and error banner elements with CSS
- [x] Task 2: Add write-queue module — enqueue, apiWrite wrapper, flush
- [x] Task 3: Add connectivity polling and offline-safe home load

## Files modified

- `frontend/index.html` (modified) — ~300 lines added across 3 tasks

## Commits

- `e9a52b3` feat(04-02): add offline and error banner elements with CSS
- `9e5aca2` feat(04-02): add write-queue module with enqueue/flush/apiWrite
- `21178d3` feat(04-02): add connectivity polling and offline-safe home load

## Verification

**Task 1 (grep):** PASS
```
grep -q 'id="banner-offline"' frontend/index.html && grep -q 'id="banner-error"' frontend/index.html && grep -q 'id="banner-offline-text"' frontend/index.html && grep -q 'id="banner-error-text"' frontend/index.html && grep -q '.banner-offline' frontend/index.html && grep -q '.banner-error' frontend/index.html && echo PASS
=> PASS
```

**Task 2 (grep):** PASS
```
grep -q "function enqueueWrite" frontend/index.html && grep -q "function apiWrite" frontend/index.html && grep -q "function flushPendingWrites" frontend/index.html && grep -q "PENDING_WRITES_KEY" frontend/index.html && grep -q "FAILED_WRITE_KEY" frontend/index.html && grep -q "ServerError" frontend/index.html && grep -q "instanceof TypeError" frontend/index.html && grep -q "queue.shift" frontend/index.html && grep -q "failedWrite" frontend/index.html && grep -q "function updateOfflineBanner" frontend/index.html && grep -q "apiWrite" frontend/index.html && echo PASS
=> PASS
```

**Task 2 (JS syntax):** JS extracted from HTML and verified with `node --check` on a `.js` file — PASS. Note: `node --check frontend/index.html` fails in Node v20 for unknown-extension `.html` files regardless of content validity (ERR_UNKNOWN_FILE_EXTENSION from ESM loader). This is a Node version environment limitation, not a code error. The `2>/dev/null` in the plan's verify command suppresses stderr but does not prevent the non-zero exit code.

**Task 3 (grep):** PASS
```
grep -q "function startPolling" frontend/index.html && grep -q "function pausePolling" frontend/index.html && grep -q "pollHandle" frontend/index.html && grep -q "/api/v1/health" frontend/index.html && grep -q "10_000\|10000" frontend/index.html && grep -q "visibilityState" frontend/index.html && grep -q "Unable to reach server" frontend/index.html && echo PASS
=> PASS
```

## Deviations from Plan

**1. [Rule 1 - Environment] `node --check frontend/index.html` unsupported in Node v20**
- **Found during:** Task 2 and Task 3 verification
- **Issue:** Node v20.19.2 treats `.html` files as ESM modules and throws `ERR_UNKNOWN_FILE_EXTENSION` before performing any syntax check, always exiting with code 1 regardless of content.
- **Fix:** Extracted the inline `<script>` block to a temporary `.js` file and ran `node --check` on that — returned exit 0 (JS_SYNTAX_OK). All three tasks produce syntactically valid JS.
- **Files modified:** None — environment limitation, not a code change.

**2. [Rule 2 - Missing functionality] `renderOfflineState()` added as new function**
- **Found during:** Task 3 implementation
- **Issue:** The plan specified rendering "Unable to reach server" but the existing `renderHome()` catch block only had `showToast` for non-404 errors. A standalone `renderOfflineState()` function was needed to properly hide TM grid/day buttons and display the message.
- **Fix:** Added `renderOfflineState()` that sets `block-week-display` text to "Unable to reach server", hides `.tm-grid` and `.day-buttons`, and injects an informational paragraph (DATA-08/D-16).
- **Commit:** `21178d3`

**3. [Rule 2 - Missing functionality] `appState.block` caching in `renderHome()` success path**
- **Found during:** Task 3 implementation
- **Issue:** `renderHomeWithBlock(block)` sets `appState.block = block` internally but `renderHome()` did not cache the block before calling it. The offline re-render path needed `appState.block` to be available from the top-level `renderHome()` try block.
- **Fix:** Added `appState.block = block` assignment in `renderHome()` before calling `renderHomeWithBlock(block)`. This duplicates the assignment but ensures the cache is set even if `renderHomeWithBlock` were to throw.
- **Commit:** `21178d3`

**4. `showFailedWriteDetail` uses `alert()` instead of custom modal**
- **Found during:** Task 2 implementation
- **Decision:** The plan spec said "banner onclick shows endpoint, timestamp, HTTP status" and "acknowledgement clears failedWrite". Using `alert()` achieves this without introducing new modal DOM elements or dependencies. This is an edge-case error path (D-03), not primary UX. Documented as discretionary implementation choice.

## Known Stubs

None. All functions are fully implemented with no placeholder values, TODOs, or hardcoded empty data.

## Threat Flags

No new security surface beyond what the plan's threat model covers:
- T-04-05: localStorage reads wrapped in try/catch with `'[]'`/`'null'` fallback — implemented
- T-04-06: D-03 path implemented — 4xx/5xx stops queue and shows persistent error banner
- T-04-07: visibilitychange listener pauses polling when hidden — implemented

## Self-Check: PASSED

- [x] `banner-offline` and `banner-error` divs exist in frontend/index.html
- [x] `banner-offline-text` and `banner-error-text` spans exist
- [x] `.banner`, `.banner-offline`, `.banner-error` CSS rules exist
- [x] `PENDING_WRITES_KEY` and `FAILED_WRITE_KEY` constants defined
- [x] `ServerError` class defined
- [x] `enqueueWrite`, `apiWrite`, `flushPendingWrites`, `updateOfflineBanner`, `updateErrorBanner`, `showFailedWriteDetail` all defined
- [x] `queue.shift()` + localStorage persist after success in `flushPendingWrites`
- [x] `failedWrite` localStorage key used in D-03 pause path
- [x] `postWorkout`, `postBlocks`, `putT2aTMs` wired through `apiWrite`
- [x] `startPolling`, `pausePolling`, `pollHandle` defined
- [x] `/api/v1/health` polled every `10_000` ms
- [x] `visibilityState` checked in `visibilitychange` listener
- [x] "Unable to reach server" rendered on fresh offline load
- [x] SW registration remains first statement in BOOT handler
- [x] `startPolling()` called at end of BOOT handler
- [x] Commits e9a52b3, 9e5aca2, 21178d3 verified in git log
- [x] JS syntax valid (extracted and verified with node --check)
