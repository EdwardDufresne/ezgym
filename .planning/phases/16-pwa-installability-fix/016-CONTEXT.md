# Phase 16: PWA Installability Fix — Context

**Gathered:** 2026-05-20
**Status:** Ready for planning

<domain>
## Phase Boundary

Replace the 1×1 pixel placeholder icon files with correctly-dimensioned barbell SVG icons (192×192, 512×512, maskable) so the browser's PWA install criteria are met and the app can be installed as a standalone PWA on mobile. Update sw.js to cache the new icons.

</domain>

<decisions>
## Implementation Decisions

### Root Cause
- **D-01:** `frontend/icon-192.png` and `frontend/icon-512.png` exist as files but are 1×1 pixel PNGs (69 bytes each). The manifest claims `"sizes": "192x192"` and `"sizes": "512x512"` but the actual dimensions fail browser validation — the PWA install prompt never fires.

### Icon Design
- **D-02:** Icon design: barbell/lift SVG shape on dark background (`#111111` — matches app theme), light/white barbell. Exact SVG path for the barbell is Claude's discretion.
- **D-03:** Add a maskable icon variant for Android adaptive icons. Requires extra safe-zone padding (content within 80% of icon area). Third entry in `manifest.json` with `"purpose": "maskable"`. File: `frontend/icon-512-maskable.png`.

### Generation
- **D-04:** Generate icons using a Python Pillow script (`tools/generate-icons.py`) committed to the repo. Output PNGs (`icon-192.png`, `icon-512.png`, `icon-512-maskable.png`) committed as static assets in `frontend/`. Script is a one-time tool — not part of the Docker build.

### Service Worker
- **D-05:** Add all three icon files to `STATIC_ASSETS` in `frontend/sw.js` so icons are cached offline. Update `CACHE_VERSION` from `'v1'` to `'v2'` to bust the old cache on next load.

### Claude's Discretion
- Bump SW `CACHE_VERSION` to force cache refresh on deploy (required for new icon files to be served from updated cache)
- Add `"id": "/"` field to `manifest.json` (PWA identity — best practice for newer browsers, no user-visible change)
- Consider adding `no-cache` headers for `manifest.json` in nginx.conf (mirrors existing sw.js no-cache treatment) so manifest changes deploy promptly

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### PWA files (source of truth)
- `frontend/manifest.json` — Current manifest; needs `id` field + maskable icon entry added
- `frontend/sw.js` — Service worker; needs STATIC_ASSETS updated + CACHE_VERSION bump
- `frontend/nginx.conf` — Nginx config; may need manifest.json cache-control rule added

### Existing icons (broken)
- `frontend/icon-192.png` — 1×1 pixel placeholder; MUST be replaced
- `frontend/icon-512.png` — 1×1 pixel placeholder; MUST be replaced

### App theme reference
- `frontend/index.html` — CSS variables section for color reference: `--color-bg: #111111` (dark background), `--color-accent` (accent color)

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- None — icon generation is a standalone script, no existing JS/Python utilities to reuse

### Established Patterns
- nginx no-cache for SW: `frontend/nginx.conf` lines 10–14 — same `Cache-Control: no-store` pattern can be applied to `manifest.json`
- Static asset deployment: frontend files are served from `./frontend` volume mount; any file added to `frontend/` is immediately served by nginx on container restart

### Integration Points
- `sw.js` `STATIC_ASSETS` array — add `'./icon-192.png'`, `'./icon-512.png'`, `'./icon-512-maskable.png'`
- `manifest.json` `icons` array — add third entry for maskable icon
- `frontend/` directory — output of Python generation script

</code_context>

<specifics>
## Specific Ideas

- Barbell icon: a simple horizontal barbell silhouette (two weight plates + a bar connecting them) — clean and recognizable at small sizes
- Maskable version: same barbell centered with ~15% padding on all sides (safe zone), same dark background

</specifics>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope.

</deferred>

---

*Phase: 16-pwa-installability-fix*
*Context gathered: 2026-05-20*
