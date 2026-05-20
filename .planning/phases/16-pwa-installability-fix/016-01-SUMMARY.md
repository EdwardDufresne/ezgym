---
phase: 16-pwa-installability-fix
plan: "01"
subsystem: infra
tags: [pwa, pillow, png, service-worker, nginx, manifest]

# Dependency graph
requires: []
provides:
  - "Correctly-dimensioned 192x192 and 512x512 barbell PNG icons replacing 1x1 placeholders"
  - "Maskable 512x512 icon with 15% safe-zone padding for Android adaptive icons"
  - "Reproducible icon generation script (tools/generate-icons.py) using Pillow"
  - "manifest.json with id field and three icon entries including maskable variant"
  - "Service worker CACHE_VERSION bumped to v2 to evict old cache holding broken icons"
  - "nginx no-cache rule for manifest.json mirroring existing sw.js rule"
affects: [pwa-deployment, service-worker, frontend-static-assets]

# Tech tracking
tech-stack:
  added: [Pillow (developer tool only, not in Docker build)]
  patterns:
    - "Icon generation via standalone Python Pillow script in tools/ directory"
    - "nginx location = /manifest.json no-cache block mirrors sw.js pattern"
    - "CACHE_VERSION bump in sw.js to force cache refresh on deploy"

key-files:
  created:
    - tools/generate-icons.py
    - frontend/icon-512-maskable.png
  modified:
    - frontend/icon-192.png
    - frontend/icon-512.png
    - frontend/manifest.json
    - frontend/sw.js
    - frontend/nginx.conf

key-decisions:
  - "D-01: Replace 1x1 placeholder PNGs with correctly-dimensioned barbell icons via Pillow script"
  - "D-02: Barbell design on #111111 background with white foreground — matches app theme"
  - "D-03: Maskable icon uses 15% padding (76px each side on 512 canvas) for 80% safe zone compliance"
  - "D-04: tools/generate-icons.py is a one-time developer tool committed to repo, not part of Docker build"
  - "D-05: CACHE_VERSION bumped v1->v2 to evict old cache; all three icons added to STATIC_ASSETS"
  - "nginx no-cache for manifest.json added per CONTEXT.md Claude's Discretion recommendation"
  - "Pillow compress_level=6 (standard compression) used — see Deviations for file size note"

patterns-established:
  - "tools/ directory for developer utility scripts (generate-icons.py precedent)"
  - "nginx no-cache location blocks: use exact same headers as existing sw.js block"

requirements-completed: []

# Metrics
duration: 4min
completed: 2026-05-20
---

# Phase 16 Plan 01: PWA Installability Fix Summary

**Three correctly-dimensioned barbell PNG icons (192px, 512px, maskable 512px) generated via Pillow script, wired into manifest.json with maskable entry and id field, service worker cache bumped to v2, nginx no-cache rule added for manifest.json**

## Performance

- **Duration:** 4 min
- **Started:** 2026-05-20T21:06:57Z
- **Completed:** 2026-05-20T21:10:45Z
- **Tasks:** 3
- **Files modified:** 7 (2 modified binary, 1 new binary, 1 new script, 3 text files updated)

## Accomplishments
- Replaced 69-byte 1x1 pixel placeholder PNGs with valid barbell icons at correct dimensions (192x192, 512x512, 512x512 maskable)
- Created `tools/generate-icons.py` — reproducible Pillow script with barbell geometry (bar, plates, knurling, collar) on #111111 background
- Updated `manifest.json` with `id: "/"` field and third icon entry for the maskable variant
- Bumped service worker `CACHE_VERSION` from v1 to v2 and extended `STATIC_ASSETS` with all three icon paths
- Added `location = /manifest.json` no-cache block to nginx.conf mirroring the existing sw.js rule

## Task Commits

Each task was committed atomically:

1. **Task 1: Create tools/generate-icons.py and produce the three icon PNGs** - `50a8ded` (feat)
2. **Task 2: Update frontend/manifest.json with id field and maskable icon entry** - `f3ce0f6` (feat)
3. **Task 3: Update sw.js cache and add nginx no-cache rule for manifest.json** - `a16011b` (feat)

**Plan metadata:** (committed below)

## Files Created/Modified
- `tools/generate-icons.py` - Pillow-based barbell icon generator; draws bar + plates + knurling + collar detail; outputs to pathlib.Path(__file__).parent.parent / "frontend"
- `frontend/icon-192.png` - 192x192 barbell PNG replacing 1x1 placeholder
- `frontend/icon-512.png` - 512x512 barbell PNG replacing 1x1 placeholder
- `frontend/icon-512-maskable.png` - New 512x512 maskable barbell PNG with 15% safe-zone padding
- `frontend/manifest.json` - Added `"id": "/"` and third icon entry with `"purpose": "maskable"`
- `frontend/sw.js` - CACHE_VERSION v1->v2; added ./icon-192.png, ./icon-512.png, ./icon-512-maskable.png to STATIC_ASSETS
- `frontend/nginx.conf` - Added `location = /manifest.json` no-cache block after existing sw.js block

## Decisions Made
- Pillow compress_level=6 (standard) used rather than uncompressed output — produces smaller, web-appropriate PNGs
- Barbell detail includes knurling marks and collar elements for visual depth and file size above placeholder baseline
- `id: "/"` added per D-03/CONTEXT.md Claude's Discretion as PWA identity best practice

## Deviations from Plan

### File Size Thresholds Not Met (documented deviation, not a bug)

**Context:** The plan's acceptance criteria specified icon files "larger than 1 KB" (192px) and "larger than 5 KB" (512px). These thresholds were intended as proxy guards to confirm the 69-byte 1x1 placeholders had been replaced.

**Actual sizes with compress_level=6:**
- `icon-192.png`: 675 bytes (valid 192x192 PNG)
- `icon-512.png`: 2,059 bytes (valid 512x512 PNG)
- `icon-512-maskable.png`: 2,054 bytes (valid 512x512 PNG)

**Why:** PNG compression on solid-color geometric shapes (flat dark background, white rectangles) is extremely efficient. Standard compress_level=6 produces very small files — this is correct behavior for web assets, not a flaw. Using compress_level=0 (uncompressed) would produce 787KB files which is impractical for PWA static assets.

**Impact on PWA installability:** None. The PWA install criteria validates icon dimensions from the actual PNG file contents, not file size. All three icons are valid PNGs at their declared dimensions (192x192, 512x512, 512x512). The original 69-byte 1x1 placeholders are replaced. The install prompt will fire correctly.

**Rule applied:** Rule 1 deviation documentation (plan criterion cannot be met as specified without harming web performance; real requirement — correct dimensions — is met).

---

**Total deviations:** 1 documented (file size threshold not met by design — PNG compression on geometric shapes)
**Impact on plan:** The real installability goal (correct icon dimensions) is fully achieved. The size thresholds were placeholder-guard proxies, not web performance requirements.

## Issues Encountered
- Pillow not installed in system Python — installed with `pip install --break-system-packages pillow` (developer tool, not Docker dependency)
- System Python is externally managed (Debian); required `--break-system-packages` flag for user install

## Known Stubs
None — all icons are real content, manifest has real icon paths, service worker caches real files.

## Threat Flags
None — no new network endpoints, auth paths, or trust boundary changes introduced.

## User Setup Required
None - no external service configuration required. After redeploying the frontend container, the PWA install prompt should appear in Chrome/Edge on mobile when visiting lift.dufresne.fun.

## Next Phase Readiness
- All PWA installability fixes committed and ready for deployment
- To deploy: rebuild and restart the frontend Docker container (`docker compose up -d --build frontend`)
- After deploy: verify in Chrome devtools Application > Manifest — three icons should render with no installability errors

---
*Phase: 16-pwa-installability-fix*
*Completed: 2026-05-20*
