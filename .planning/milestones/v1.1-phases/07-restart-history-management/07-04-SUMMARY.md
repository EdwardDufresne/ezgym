---
phase: 07-restart-history-management
plan: "04"
subsystem: frontend
tags: [vanilla-js, index.html, manage-block, restart, rewind]

# Dependency graph
requires:
  - phase: 07-restart-history-management
    plan: "03"
    provides: showConfirmDialog(), _summaryBlockId/_summaryCurrentWeek module vars
provides:
  - #manage-block-section collapsible <details> in block summary — collapsed by default
  - btn-rewind-week: showConfirmDialog → PUT /api/v1/blocks/{id}/rewind-week → renderHome() + showView('home') + toast
  - btn-restart-block: showConfirmDialog → POST /api/v1/blocks/{id}/restart → renderHome() + showView('home') + toast
  - btn-restart-cycle: showConfirmDialog → POST /api/v1/blocks/{id}/restart (same endpoint, D-04) → renderHome() + showView('home') + toast
  - _summaryBlockId / _summaryCurrentWeek module-level vars updated in showBlockSummary()
affects: []

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Module-level _summaryBlockId/_summaryCurrentWeek vars: updated on every showBlockSummary() call; consumed by manage-block button handlers"
    - "renderHome() before showView('home') in success handler — avoids stale block data (Pitfall 1)"
    - "isDestructive: false for restart/rewind (accent btn-primary) — these are non-deleting operations"

key-files:
  created: []
  modified:
    - frontend/index.html

key-decisions:
  - "btn-restart-cycle reuses same POST /api/v1/blocks/{id}/restart endpoint as btn-restart-block — D-04 decision"
  - "_summaryCurrentWeek captured after summary fetch (not at click time) so rewind dialog shows correct target week"

requirements-completed: [D-05, D-10, D-14, D-15]

# Metrics
duration: ~5min (combined commit with Plan 03)
completed: 2026-05-18
---

# Phase 7 Plan 04: Manage Block Section

**Collapsible "Manage this block" <details> section on block summary — Rewind week, Restart block, Restart full program — all confirmation-gated via showConfirmDialog from Plan 03.**

## Accomplishments
- Added `#manage-block-section` HTML with `<details id="manage-block-details">` (collapsed by default — no `open` attribute)
- Separator `<hr>` + three `.btn-secondary` buttons: btn-rewind-week, btn-restart-block, btn-restart-cycle
- Chevron CSS for `#manage-block-details > summary` (::before ▸/▾ pattern matching #customize-exercises)
- Added `_summaryBlockId` and `_summaryCurrentWeek` module-level vars; `showBlockSummary()` sets them on each call
- Wired btn-rewind-week: `showConfirmDialog` (isDestructive: false) → `apiWrite PUT /rewind-week` → `await renderHome(); showView('home'); showToast('Rewound to week N.', 'success')`
- Wired btn-restart-block: `showConfirmDialog` (isDestructive: false) → `apiWrite POST /restart` → `await renderHome(); showView('home'); showToast('Block restarted. Starting week 1.', 'success')`
- Wired btn-restart-cycle: same as restart-block (D-04 — identical backend operation)

## Task Commits
1. **Plans 03 + 04 combined** — `65c6fe8` (feat)

## Files Created/Modified
- `frontend/index.html` — All Plan 04 frontend changes

## Deviations from Plan
None.

## Self-Check
- [x] manage-block-details has no `open` attribute (collapsed by default) — verified
- [x] Three buttons present: btn-rewind-week, btn-restart-block, btn-restart-cycle — verified
- [x] Chevron CSS present for #manage-block-details — verified (lines 425-428)
- [x] Rewind handler calls apiWrite PUT to /rewind-week — verified
- [x] Restart handlers call apiWrite POST to /restart — verified  
- [x] All handlers gated by showConfirmDialog — verified
- [x] Success handlers: await renderHome() → showView('home') → showToast(..., 'success') — verified (lines 3548-3550, 3572-3574, 3596-3598)
- [x] All three dialogs use isDestructive: false — verified

## Self-Check: PASSED

---
*Phase: 07-restart-history-management*
*Completed: 2026-05-18*
