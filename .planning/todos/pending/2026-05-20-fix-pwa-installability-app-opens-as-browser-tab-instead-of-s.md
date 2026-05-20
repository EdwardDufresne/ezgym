---
created: 2026-05-20T14:04:18.529Z
title: Fix PWA installability — app opens as browser tab instead of standalone
area: ui
files: []
---

## Problem

The app cannot be installed as a PWA ("Add to Home Screen" installs properly on some platforms, but when launched it opens as a regular browser tab rather than in standalone/fullscreen mode). The PWA install banner or native install prompt may also be absent.

Reference: Arcane (https://github.com/getarcaneapp/arcane) works correctly — investigate what manifest/service worker config they use to satisfy PWA installability criteria.

Likely causes to check:
- `manifest.json` / `manifest.webmanifest` missing or not linked in `<head>`
- `display` field not set to `"standalone"` or `"fullscreen"`
- Missing or unregistered service worker (required by browsers for installability)
- Insufficient icon sizes (browsers typically require at least 192×192 and 512×512 maskable icons)
- `start_url` not set correctly

## Solution

1. Audit `manifest.json` — ensure `display: "standalone"`, correct `start_url`, and required icon sizes
2. Verify service worker is registered (check browser DevTools > Application tab)
3. Run Lighthouse PWA audit to surface exact missing criteria
4. Compare against Arcane's manifest and SW setup as a working reference
