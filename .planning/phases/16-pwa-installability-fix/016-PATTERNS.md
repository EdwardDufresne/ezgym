# Phase 16: PWA Installability Fix — Pattern Map

**Mapped:** 2026-05-20
**Files analyzed:** 6 (3 modified, 2 replaced binary assets, 1 new script)
**Analogs found:** 5 / 6 (tools/generate-icons.py has no close analog — see No Analog Found)

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|---|---|---|---|---|
| `frontend/manifest.json` | config | request-response | `frontend/sw.js` (same PWA layer) | partial |
| `frontend/sw.js` | config/service-worker | event-driven | itself (existing file, targeted edit) | exact |
| `frontend/nginx.conf` | config | request-response | itself (existing file, targeted edit) | exact |
| `frontend/icon-192.png` | static-asset | file-I/O | `frontend/icon-512.png` (same placeholder pattern) | exact |
| `frontend/icon-512.png` | static-asset | file-I/O | `frontend/icon-192.png` (same placeholder pattern) | exact |
| `tools/generate-icons.py` | utility | transform | `.planning/spikes/*/audit.py` / `verify.py` (standalone Python scripts) | partial |

---

## Pattern Assignments

### `frontend/manifest.json` (config, request-response)

**Analog:** `frontend/manifest.json` (existing — targeted additions only)

**Current full content** (lines 1–12):
```json
{
  "name": "J&T 2.0 Tracker",
  "short_name": "JT2",
  "start_url": "/",
  "display": "standalone",
  "background_color": "#111111",
  "theme_color": "#111111",
  "icons": [
    { "src": "/icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "/icon-512.png", "sizes": "512x512", "type": "image/png" }
  ]
}
```

**Changes to apply:**
1. Add `"id": "/"` field after `"start_url"` (PWA identity best practice — D-03 from context).
2. Add a third icons entry for the maskable variant:
```json
{ "src": "/icon-512-maskable.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
```

**Resulting icons array pattern to produce:**
```json
"icons": [
  { "src": "/icon-192.png", "sizes": "192x192", "type": "image/png" },
  { "src": "/icon-512.png", "sizes": "512x512", "type": "image/png" },
  { "src": "/icon-512-maskable.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
]
```

---

### `frontend/sw.js` (config/service-worker, event-driven)

**Analog:** `frontend/sw.js` (existing — targeted additions only)

**CACHE_VERSION line to change** (line 4):
```javascript
// FROM:
const CACHE_VERSION = 'v1';  // Increment on each deploy to bust old cache
// TO:
const CACHE_VERSION = 'v2';  // Increment on each deploy to bust old cache
```

**STATIC_ASSETS array to extend** (lines 7–11):
```javascript
// FROM:
const STATIC_ASSETS = [
  './',
  './index.html',
  './manifest.json',
];

// TO:
const STATIC_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './icon-512-maskable.png',
];
```

No other changes. All other sw.js patterns (install/activate/fetch handlers, skip-waiting, cache-first strategy) remain identical.

---

### `frontend/nginx.conf` (config, request-response)

**Analog:** `frontend/nginx.conf` lines 10–15 — the existing `location = /sw.js` no-cache block.

**Existing no-cache pattern** (lines 10–15 — copy this verbatim, change path):
```nginx
# Phase 4: sw.js must never be cached by nginx or browser.
# Without this, SW updates are never detected after deploy.
location = /sw.js {
    add_header Cache-Control "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0";
    expires off;
}
```

**New block to add immediately after the sw.js block** (insert after line 15, before line 17):
```nginx
# Phase 16: manifest.json must not be cached so icon/config changes deploy promptly.
location = /manifest.json {
    add_header Cache-Control "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0";
    expires off;
}
```

The `add_header` value and `expires off` are copied exactly from the sw.js block — no variation.

---

### `frontend/icon-192.png` and `frontend/icon-512.png` (static-asset, file-I/O)

**Analog:** none in the codebase (binary PNG files; the existing files are 1×1 pixel placeholders).

These files are **outputs** of `tools/generate-icons.py`. They must be committed as static assets in `frontend/`. No code pattern applies — they are replaced by running the generation script.

**Dimensions required:**
- `icon-192.png` — 192×192 px
- `icon-512.png` — 512×512 px
- `icon-512-maskable.png` — 512×512 px, barbell content within inner 80% safe zone (410×410 px centered)

**Design spec (from D-02, D-03):**
- Background: `#111111` (matches `--color-bg` from `frontend/index.html` line 17)
- Foreground: white/light barbell silhouette
- Maskable: same design but barbell scaled to fit within 80% safe zone (15% padding on all sides)

---

### `tools/generate-icons.py` (utility, transform)

**Analog:** `.planning/spikes/002-program-table-corrections/audit.py` and `.planning/spikes/003-drop-weight-rm-linkage/verify.py` (closest match: standalone one-file Python scripts with docstring header and `if __name__ == "__main__"` optional pattern).

**No `tools/` directory exists yet** — must be created. No existing Pillow scripts in the codebase.

**Script structure pattern from spike scripts** (docstring + self-contained execution):
```python
"""Spike 002 — T1_TABLE audit against user spec. Run with: python3 audit.py"""

# ... constants and logic ...

print("Result: ...")
```

**Adapted pattern for generate-icons.py:**
```python
"""Phase 16 — Generate PWA icon PNGs. Run with: python3 tools/generate-icons.py"""

from PIL import Image, ImageDraw
import pathlib

OUTPUT_DIR = pathlib.Path(__file__).parent.parent / "frontend"
BG_COLOR = "#111111"
FG_COLOR = "#ffffff"

# generate icon-192.png, icon-512.png, icon-512-maskable.png
# each: Image.new("RGB", (size, size), BG_COLOR) then draw barbell then save

if __name__ == "__main__":
    # generation calls
    print("Icons written to frontend/")
```

**Key Pillow API calls to use:**
- `Image.new("RGB", (size, size), bg_color)` — create blank image
- `ImageDraw.Draw(image)` — get draw context
- `draw.rectangle([x0, y0, x1, y1], fill=fg_color)` — draw bar and weight plates
- `draw.ellipse([x0, y0, x1, y1], fill=fg_color)` — optional rounded plates
- `image.save(path, "PNG")` — write output

**Barbell geometry hint (from D-02, specifics section):**
- Two rectangular weight plates at each end of a horizontal bar
- Bar: thin horizontal rectangle spanning ~80% of width, centered vertically
- Plates: taller rectangles at each end, thicker than the bar
- Maskable safe zone: all geometry scaled down to fit within 80% of the image area (content within 41px inset on each side of 512px canvas)

---

## Shared Patterns

### No-Cache Header Block (nginx)
**Source:** `frontend/nginx.conf` lines 12–15
**Apply to:** The new `manifest.json` location block
```nginx
add_header Cache-Control "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0";
expires off;
```

### Dark App Theme Colors
**Source:** `frontend/index.html` lines 16–23 (CSS design tokens)
**Apply to:** `tools/generate-icons.py` (background and foreground color constants)
```css
--color-bg: #111111;        /* use as icon background */
--color-text: #f0f0f0;      /* use as barbell foreground (or pure #ffffff) */
--color-accent: #3b82f6;    /* available if accent color is desired — not required */
```

### PWA Icon Entry Structure
**Source:** `frontend/manifest.json` lines 9–10
**Apply to:** New maskable icon entry in manifest.json
```json
{ "src": "/icon-192.png", "sizes": "192x192", "type": "image/png" }
```
Pattern: `src` uses root-relative path (`/icon-*.png`), `sizes` matches actual pixel dimensions, `type` is always `"image/png"`, maskable entries add `"purpose": "maskable"`.

---

## No Analog Found

| File | Role | Data Flow | Reason |
|---|---|---|---|
| `tools/generate-icons.py` | utility | transform | No image-generation or Pillow scripts exist in the codebase; `tools/` directory does not exist. Closest partial analog: spike audit scripts (standalone Python, docstring header). Planner should use Pillow API patterns from research. |

---

## Metadata

**Analog search scope:** `frontend/`, `api/`, `.planning/spikes/`, `.claude/skills/`
**Files scanned:** 6 source files read directly + spike Python scripts for generate-icons.py partial analog
**Pattern extraction date:** 2026-05-20
