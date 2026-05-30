---
phase: 25-strength-progression-chart
reviewed: 2026-05-29T00:00:00Z
depth: standard
files_reviewed: 1
files_reviewed_list:
  - frontend/index.html
findings:
  critical: 1
  warning: 2
  info: 2
  total: 5
status: issues_found
---

# Phase 25: Code Review Report

**Reviewed:** 2026-05-29
**Depth:** standard
**Files Reviewed:** 1
**Status:** issues_found

## Summary

Phase 25 added an inline SVG progression chart and rep-target pill buttons to the PR Board view. The chart renders historical weight progression across blocks for a selected rep target. Three JavaScript functions were introduced (`getProgressionData`, `renderProgressionChart`, `renderRepTargetPills`) plus two HTML containers and two CSS classes.

One **critical** bug makes the chart permanently invisible: the API endpoint used does not supply the multi-block history that `getProgressionData` requires. Two warnings address a stale-closure capture that breaks pill re-renders after switching lifts, and a null-dereference crash path in `renderProgressionChart`. Two info items cover a DOM ordering issue and a missing `aria-label` on the SVG.

---

## Critical Issues

### CR-01: Chart always shows "Log at least 2 blocks" — wrong API endpoint for progression data

**File:** `frontend/index.html:4506`

**Issue:** `renderProgressionChart` calls `getProgressionData(data.records, repTarget)`, where `data` is the response from `GET /api/v1/rep-maxes/{lift}`. That endpoint returns **only `is_alltime=1` rows** — at most one row per rep count, always from the single best block ever. Confirmed in `api/main.py:833`:

```sql
WHERE rm.lift = ? AND rm.is_alltime = 1
```

`getProgressionData` groups by `block_number` to build a per-block time series. But since the response contains at most **one record per rep count**, the resulting `blockMap` has at most one entry. `progression.length` is therefore always `<= 1`, which always triggers the early-return message and the chart never renders.

The chart requires a **history** endpoint that returns the best weight per block for a given lift+reps combination, not just the all-time champion. The existing `GET /api/v1/rep-maxes/{lift}/block/{block_id}` endpoint only covers a single block and would need to be called for every block, or a new endpoint must expose cross-block history.

**Fix:** Either:

1. Add a new backend endpoint that returns all rep_max rows (not filtered to `is_alltime=1`) grouped by block, e.g. `GET /api/v1/rep-maxes/{lift}/history`:
   ```python
   SELECT rm.reps, rm.weight, rm.logged_at, b.block_number
   FROM rep_maxes rm JOIN blocks b ON b.id = rm.block_id
   WHERE rm.lift = ?
   ORDER BY b.block_number ASC, rm.reps ASC
   ```
   Then call that endpoint instead of `/api/v1/rep-maxes/{lift}` for the chart.

2. Or fetch from the existing `/api/v1/rep-maxes/{lift}/block/{block_id}` across all known block IDs and merge — though this is N+1 calls and not recommended.

The existing PR table data (all-time records) is correct; only the chart data source needs to change.

---

## Warnings

### WR-01: Stale `lift` closure in pill click handlers — chart renders wrong lift after tab switch

**File:** `frontend/index.html:4603-4608`

**Issue:** `renderRepTargetPills(lift, data)` captures `lift` and `data` in the closure for each pill's click handler. When the user switches to a different lift tab, `renderPRBoard` calls `renderRepTargetPills` again with the new lift and fresh data, replacing all pill DOM nodes. However, if for any reason the old pills' handlers survive (e.g. event delegation or reference leak), they would call `renderProgressionChart(lift, repTarget, data)` with the stale `lift` from the original call. This is currently safe because `innerHTML = ''` destroys old nodes and their handlers, but it's fragile.

More importantly: `currentRepTarget` is a **module-level variable** reset to `1` only in `renderPRBoard`. When a user:
1. Switches to bench, selects 5 RM pill (`currentRepTarget = 5`)
2. Switches back to squat

`renderPRBoard` resets `currentRepTarget = 1` (line 4437), then calls `renderRepTargetPills('squat', data)`. The pills render correctly active for 1 RM. This is fine — but the flow is fragile and the module-level state is unnecessary since `renderRepTargetPills` already re-renders all pills on each call.

The actual bug is that `renderProgressionChart` is called with `lift` from the closure but the `lift` parameter is never used inside `renderProgressionChart` (it is accepted but not referenced in the body). This is dead parameter code and confirms the lift parameter serves no purpose in the current implementation — the chart is lift-agnostic beyond what `data` provides.

**Fix:** Remove the unused `lift` parameter from `renderProgressionChart` to eliminate confusion:

```js
// Before:
function renderProgressionChart(lift, repTarget, data) {

// After:
function renderProgressionChart(repTarget, data) {
```

Update all three call sites accordingly. This eliminates the stale-closure risk entirely.

### WR-02: Crash path when `data.records` is undefined or null in `renderProgressionChart`

**File:** `frontend/index.html:4506`

**Issue:** `getProgressionData(data.records, repTarget)` will throw `TypeError: Cannot read properties of undefined (reading 'forEach')` if `data.records` is `undefined` or `null`. The `renderPRBoard` caller guards with `if (prData)` (line 4500) but does not guard `prData.records`. The API contract specifies `records` is always an array, but defensive code should not rely on that.

The same issue exists in `renderProgressionChart` itself — it is a public function that can be called from pill click handlers with `data` passed from the closure at render time (line 4607). If that data object is somehow malformed, the crash surfaces to the user as a blank page with a console error rather than a graceful fallback.

**Fix:** Add a guard in `renderProgressionChart`:

```js
function renderProgressionChart(repTarget, data) {
  const container = document.getElementById('progression-chart-container');
  if (!Array.isArray(data?.records)) {
    container.innerHTML = '<p style="color:var(--color-text-secondary);padding:var(--space-md);text-align:center;">No data available.</p>';
    return;
  }
  const progression = getProgressionData(data.records, repTarget);
  // ...
}
```

---

## Info

### IN-01: `#rep-tabs` rendered after `#progression-chart-container` — visual order is inverted

**File:** `frontend/index.html:1497-1498`

**Issue:** The rep-target pill row (`#rep-tabs`) is placed in the DOM **after** the chart container (`#progression-chart-container`). Visually, users see the chart first and the filter pills below it. The UX convention for a tabbed/filtered chart is to show the filter controls **above** the chart so the user can change the view before seeing the result. On initial render both render simultaneously so there's no broken interaction — but the visual order is counterintuitive.

```html
<!-- Current order (chart first, pills second): -->
<div id="progression-chart-container" ...></div>
<div id="rep-tabs" ...></div>
```

**Fix:** Swap the two divs so pills appear above the chart:

```html
<div id="rep-tabs" style="display: flex; margin-top: var(--space-md); gap: var(--space-xs); flex-wrap: wrap;"></div>
<div id="progression-chart-container" style="margin-top: var(--space-md);"></div>
```

### IN-02: SVG chart has no accessible label — invisible to screen readers

**File:** `frontend/index.html:4531-4535`

**Issue:** The SVG element is created without a `<title>` child or `aria-label` attribute. Screen readers announce it as an unlabelled image. The chart conveys meaningful data (strength progression over time).

**Fix:** Add a descriptive `<title>` element as the SVG's first child:

```js
const svgTitle = document.createElementNS(NS, 'title');
svgTitle.textContent = repTarget + 'RM progression for ' + lift;
svg.appendChild(svgTitle);
```

Also add `role="img"` and `aria-labelledby` pointing to the title's `id` if full accessibility is required.

---

_Reviewed: 2026-05-29_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
