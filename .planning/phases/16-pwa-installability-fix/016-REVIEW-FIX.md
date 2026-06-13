---
phase: 16
fixed_at: 2026-05-20T00:00:00Z
review_path: .planning/phases/16-pwa-installability-fix/16-REVIEW.md
iteration: 1
findings_in_scope: 5
fixed: 5
skipped: 0
status: all_fixed
---

# Phase 16: Code Review Fix Report

**Fixed at:** 2026-05-20
**Source review:** .planning/phases/16-pwa-installability-fix/16-REVIEW.md
**Iteration:** 1

**Summary:**
- Findings in scope: 5 (CR-01, CR-02, WR-01, WR-02, WR-03)
- Fixed: 5
- Skipped: 0

## Fixed Issues

### CR-01: nginx `add_header` inheritance — CSP stripped on `/sw.js` and `/manifest.json` responses

**Files modified:** `frontend/nginx.conf`
**Commit:** 28dd7db
**Applied fix:** Added explicit `add_header Content-Security-Policy ...` directive inside both the `/sw.js` and `/manifest.json` location blocks to restore the CSP header that nginx child blocks otherwise discard.

### CR-02: Service worker install — `skipWaiting()` called before cache is populated

**Files modified:** `frontend/sw.js`
**Commit:** 7ad440d
**Applied fix:** Moved `self.skipWaiting()` inside the `.then()` chain so it fires only after `cache.addAll(STATIC_ASSETS)` resolves, ensuring the cache is fully warm before the new service worker takes over.

### WR-01: Service worker fetch handler — network failures are unhandled (offline breakage)

**Files modified:** `frontend/sw.js`
**Commit:** 7ad440d
**Applied fix:** Added `.catch(() => new Response('', { status: 503, statusText: 'Offline' }))` to both the navigation fallback branch and the static-asset cache-miss branch in the fetch handler.

### WR-02: `generate-icons.py` — `import os` inside function body (deferred import anti-pattern)

**Files modified:** `tools/generate-icons.py`
**Commit:** 6421b85
**Applied fix:** Removed `import os` from inside `generate_icon()` and added it at the top of the file with the other module-level imports.

### WR-03: `generate-icons.py` — `ImageFilter` imported but never used

**Files modified:** `tools/generate-icons.py`
**Commit:** 6421b85
**Applied fix:** Changed `from PIL import Image, ImageDraw, ImageFilter` to `from PIL import Image, ImageDraw`, removing the unused `ImageFilter` name.

## Skipped Issues

None — all findings were fixed.

---

_Fixed: 2026-05-20_
_Fixer: Claude (gsd-code-fixer)_
_Iteration: 1_
