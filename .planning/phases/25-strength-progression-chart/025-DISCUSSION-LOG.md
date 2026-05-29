# Phase 25: Strength Progression Chart — Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-05-29
**Phase:** 25-strength-progression-chart
**Areas discussed:** Chart placement, Rendering approach, What to chart, Rep target scope

---

## Chart Placement

**Q1: Where should the chart live?**

| Option | Description | Selected |
|--------|-------------|----------|
| Inside PR Board view | Chart appears below rep-max table, same lift tabs | ✓ |
| New dedicated view | Separate 'Strength Chart' view with own nav | |
| Button in PR Board → expands chart | Toggle button, chart panel expands/collapses | |

**User's choice:** Inside PR Board view
**Notes:** Reuses existing lift tabs, no new nav entry needed.

---

**Q2: Where in PR Board?**

| Option | Description | Selected |
|--------|-------------|----------|
| Below table (always visible) | Renders directly below rep-max table | ✓ |
| Below table (toggled via button) | Show/hide button, hidden by default | |
| Above the table | Chart as hero element | |

**User's choice:** Below table, always visible

---

## Rendering Approach

**Q1: How to render?**

| Option | Description | Selected |
|--------|-------------|----------|
| Pure SVG (no library) | Hand-rolled SVG, no deps, zero-dependency philosophy | ✓ |
| Chart.js from CDN | ~50kb script tag, standard API, external dep | |
| HTML Canvas (no library) | Canvas 2D API, flexible but complex | |

**User's choice:** Pure SVG

---

**Q2: How much visual detail?**

| Option | Description | Selected |
|--------|-------------|----------|
| Simple line + dots | No gridlines | |
| Line + dots + gridlines | Horizontal gridlines, no tooltips | ✓ |
| Line + dots + gridlines + value labels | Values above/below each dot | |

**User's choice:** Line + dots + gridlines

---

## What to Chart

**Q1: Y-axis data?**

| Option | Description | Selected |
|--------|-------------|----------|
| Projected 1RM per block | Epley formula applied to best set per block | |
| Best logged weight per rep target | Actual logged PR at chosen rep target per block | ✓ |
| Starting TM per block | Training max at block start | |

**User's choice:** Best logged weight per chosen rep target

---

**Q2: Gap handling?**

| Option | Description | Selected |
|--------|-------------|----------|
| Skip (gap in line) | Visual break when rep target not logged in a block | |
| Connect across gap | Line connects surrounding points, skips missing block | ✓ |

**User's choice:** Connect across gap

---

## Rep Target Scope

**Q1: How to select rep target?**

| Option | Description | Selected |
|--------|-------------|----------|
| Inline pill/tab row under chart | Row of rep buttons below chart, same visual as lift tabs | ✓ |
| Dropdown selector | `<select>` above/below chart | |
| All rep targets on one chart | Multi-line, color-coded, legend | |

**User's choice:** Inline pill/tab row under chart

---

**Q2: Which rep targets available?**

| Option | Description | Selected |
|--------|-------------|----------|
| All PR_REP_TARGETS (1,2,3,4,5,6,8,10) | Matches PR Board table rows exactly | ✓ |
| Common subset (1,3,5,8,10) | Skip less common rep counts | |
| Just 1RM and 5RM | Minimal, clear purpose | |

**User's choice:** All PR_REP_TARGETS (1, 2, 3, 4, 5, 6, 8, 10)

---

## Claude's Discretion

- SVG dimensions / responsive sizing (viewBox vs. fixed)
- Whether to create dedicated `renderProgressionChart()` or inline in `renderPRBoard()`
- Y-axis label count and rounding strategy
- Dot radius and line stroke width
- Whether to reuse data from existing `renderPRBoard` fetch or make separate `apiFetch` call

## Deferred Ideas

- Projected 1RM trend overlay (Epley estimated line) — future enhancement
- Starting TM per block chart — separate purpose, separate phase
- Interactive tooltips (tap to see value + date) — future enhancement
