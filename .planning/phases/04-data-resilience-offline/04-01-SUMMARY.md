---
plan: 04-01
phase: 04-data-resilience-offline
status: complete
completed: 2026-05-17
subsystem: frontend/pwa
tags: [service-worker, offline, nginx, pwa, cache-api]
dependency_graph:
  requires: []
  provides: [offline-app-shell, sw-cache-jt20-v1, sw-registration]
  affects: [frontend/sw.js, frontend/nginx.conf, frontend/index.html]
tech_stack:
  added: [Service Worker API, Cache API]
  patterns: [cache-first static assets, API pass-through, skipWaiting+clients.claim, versioned cache]
key_files:
  created: [frontend/sw.js]
  modified: [frontend/nginx.conf, frontend/index.html]
decisions:
  - skipWaiting called directly (not inside event.waitUntil) per D-01 locked decision
  - API requests (/api/*) pass through SW with no respondWith per D-15 locked decision
  - CACHE_NAME jt20-v1 derived from CACHE_VERSION constant for deploy-time cache busting
  - location = /sw.js block placed before location /api/ in nginx.conf
metrics:
  duration: 10m
  tasks_completed: 3
  files_modified: 3
---

# Phase 4 Plan 01: Service Worker Layer Summary

## One-liner

Versioned service worker (jt20-v1) with skipWaiting+clients.claim, cache-first static assets, API pass-through, nginx no-store header for sw.js, and BOOT registration guard.

## What was built

Created `frontend/sw.js` implementing the full service worker lifecycle: install caches `./`, `./index.html`, and `./manifest.json` under versioned cache name `jt20-v1`; activate deletes all non-current caches and calls `clients.claim()`; fetch passes API requests through untouched, serves navigation requests from the cached app shell, and uses cache-first for all other static assets.

Added a `location = /sw.js` exact-match block to `frontend/nginx.conf` with `Cache-Control: no-store` so the browser always re-fetches the SW script on every navigation, enabling update detection after deploys.

Added SW registration as the first statement inside the `DOMContentLoaded` BOOT handler in `frontend/index.html`, guarded by `if ('serviceWorker' in navigator)` with a `.catch` that logs failures without crashing the app.

## Tasks completed

- [x] Task 1: Create frontend/sw.js service worker
- [x] Task 2: Add no-store header for /sw.js in nginx.conf
- [x] Task 3: Register the service worker in the BOOT handler

## Files modified

- `frontend/sw.js` (created) — 51 lines, full SW implementation
- `frontend/nginx.conf` (modified) — added 7-line `location = /sw.js` block before `location /api/`
- `frontend/index.html` (modified) — added 3-line SW registration block as first BOOT statement

## Commits

- `b3b5b58` feat(04-01): add service worker with install/activate/fetch handlers
- `c20a193` feat(04-01): configure nginx no-store header for sw.js
- `389b248` feat(04-01): register service worker in BOOT handler

## Verification

All three automated verify commands passed:

**Task 1:**
```
test -f frontend/sw.js && grep -q "self.addEventListener('install'" frontend/sw.js && grep -q "self.addEventListener('activate'" frontend/sw.js && grep -q "self.addEventListener('fetch'" frontend/sw.js && grep -q "skipWaiting" frontend/sw.js && grep -q "clients.claim" frontend/sw.js && grep -q "cache.addAll" frontend/sw.js && grep -qE "/api/" frontend/sw.js && node --check frontend/sw.js && echo PASS
=> PASS
```

**Task 2:**
```
grep -q "location = /sw.js" frontend/nginx.conf && grep -A3 "location = /sw.js" frontend/nginx.conf | grep -q "no-store" && grep -q "location /api/" frontend/nginx.conf && grep -q "try_files" frontend/nginx.conf && echo PASS
=> PASS
```

**Task 3:**
```
grep -q "navigator.serviceWorker.register('/sw.js')" frontend/index.html && grep -q "'serviceWorker' in navigator" frontend/index.html && echo PASS
=> PASS
```

## Deviations from Plan

None — plan executed exactly as written.

## Known Stubs

None. All three files implement complete functionality with no placeholder values, hardcoded empty data, or TODO markers.

## Threat Flags

No new security surface beyond what the plan's threat model covers. All mitigations implemented:
- T-04-01: Versioned CACHE_NAME (jt20-v1) + activate handler deletes all non-current caches
- T-04-02: `Cache-Control: no-store` on `/sw.js` via nginx exact-match location block

## Notes

- `self.skipWaiting()` is called directly in the install handler (not wrapped in `event.waitUntil`) per the anti-pattern noted in 04-PATTERNS.md — `skipWaiting()` returns a Promise that does not need to be awaited by the event lifecycle.
- The `location = /sw.js` nginx block is placed before `location /api/` (which is before `location /`). Nginx exact-match (`=`) locations take priority regardless of ordering, but explicit placement before the general blocks makes the intent clear.
- DATA-02 and DATA-03 requirements are fully satisfied by this plan.

## Self-Check: PASSED

- [x] frontend/sw.js exists and passes node --check
- [x] frontend/nginx.conf contains location = /sw.js with no-store
- [x] frontend/index.html contains serviceWorker registration in BOOT handler
- [x] Commits b3b5b58, c20a193, 389b248 verified in git log
