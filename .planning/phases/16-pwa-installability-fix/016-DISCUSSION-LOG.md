# Phase 16: PWA Installability Fix — Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-05-20
**Phase:** 16-pwa-installability-fix
**Areas discussed:** Icon design, Maskable icon, Generation approach

---

## Icon Design

| Option | Description | Selected |
|--------|-------------|----------|
| Simple text icon | Dark background + white 'JT' or 'JT2' text, programmatic | |
| Barbell / lift icon | SVG barbell shape on dark background, thematic | ✓ |
| I'll provide the icon | User supplies PNG, resize to 192×192 and 512×512 | |

**User's choice:** Barbell / lift icon
**Notes:** Matches app purpose (strength training tracker). Programmatically generated — no external design tools needed.

---

## Maskable Icon

| Option | Description | Selected |
|--------|-------------|----------|
| Yes — add maskable | Android adaptive icons; safe zone at 80%; third manifest entry | ✓ |
| No — skip it | Regular icons work on iOS and most Android; maskable is nice-to-have | |

**User's choice:** Yes — add maskable
**Notes:** Better Android home screen integration.

---

## Generation Approach

| Option | Description | Selected |
|--------|-------------|----------|
| Python script (Recommended) | Pillow script, one-time run, PNGs committed as static assets | ✓ |
| Pure SVG served directly | Reference .svg in manifest; simpler but inconsistent Android support | |

**User's choice:** Python script
**Notes:** Consistent with existing Python toolchain. Script committed to `tools/generate-icons.py` for reproducibility.

---

## Claude's Discretion

- Bump SW `CACHE_VERSION` to `'v2'` to force cache refresh on deploy
- Add `"id": "/"` to `manifest.json` for PWA identity (newer browser best practice)
- Consider adding `no-cache` headers for `manifest.json` in nginx.conf (mirrors sw.js treatment)

## Deferred Ideas

None — discussion stayed within phase scope.
