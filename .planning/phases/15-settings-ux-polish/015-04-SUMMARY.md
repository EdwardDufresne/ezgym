---
phase: 15-settings-ux-polish
plan: "04"
subsystem: frontend
tags: [settings, view-progress, refactor, block-management, html, js]
dependency_graph:
  requires: [015-03]
  provides: [read-only-view-progress, active-block-settings-section]
  affects: [frontend/index.html]
tech_stack:
  added: []
  patterns: [settings-details-collapsible, fire-and-forget-async]
key_files:
  created: []
  modified:
    - frontend/index.html
decisions:
  - renderSettings() no longer returns early when appState.block is null — Display/About sections work without an active block
  - renderEditExercisesSection called fire-and-forget (no await) from renderSettings(), matching prior showBlockSummary pattern
  - _summaryBlockId and _summaryCurrentWeek set from appState.block in renderSettings() so rewind/restart handlers work when Settings is opened without a prior View Progress visit
metrics:
  duration: "8 minutes"
  completed: "2026-05-20T17:10:00Z"
  tasks_completed: 2
  tasks_total: 2
  files_changed: 1
---

# Phase 15 Plan 04: View Progress Read-Only + Active Block Settings Summary

Refactored View Progress to read-only and moved all block management controls (Edit Exercises, Advance/Rewind/Restart/End) into a new "Active Block" collapsible section in Settings (D-05).

## Tasks Completed

| Task | Name | Commit | Files |
|------|------|--------|-------|
| 1 | Remove #manage-block-section from View Progress HTML and add Active Block section to Settings | f849b8f | frontend/index.html |
| 2 | Update showBlockSummary() and renderSettings() to remove mutation calls and add Active Block wiring | eb24909 | frontend/index.html |

## What Was Built

### Task 1 — HTML changes

**View Progress (#view-block-summary):**
- Deleted entire `#manage-block-section` div (lines 1461–1480 in original): `#edit-exercises-details`, `#manage-block-details`, and all 4 lifecycle buttons removed from View Progress
- View Progress is now a pure read-only view: back button, title, subtitle, T1 Progression table, T2 Progression table, block-summary-footer (Start new block — completion only)

**CSS cleanup:**
- Removed 4 `#manage-block-details` CSS rules (triangle marker rules) — elements no longer exist in DOM

**Settings (#view-settings):**
- Added `<details class="settings-details" id="details-active-block" style="display:none;">` before the "About J&T 2.0" section
- Active Block section contains: nested `#edit-exercises-details` collapsible (with `#edit-exercises-container` and `#btn-save-exercises`), plus 4 lifecycle buttons (`#btn-advance-week`, `#btn-rewind-week`, `#btn-restart-block`, `#btn-restart-cycle`) — all IDs unchanged so existing event listeners continue to fire

### Task 2 — JS changes

**showBlockSummary():**
- Removed the `if (appState.block && appState.block.id === blockId) { renderEditExercisesSection(...) }` block — View Progress no longer calls render mutation functions

**renderSettings():**
- Removed early-return on `!appState.block` — Settings works without an active block (Display, About sections still render)
- When `appState.block` is not null: shows `#details-active-block` (display:''), sets `_summaryBlockId = appState.block.id`, sets `_summaryCurrentWeek = appState.block.current_week`, calls `renderEditExercisesSection(appState.block.id, appState.block)` fire-and-forget
- When `appState.block` is null: hides `#details-active-block` (display:'none')
- Display/toggle settings (fab, autostart) now always populated regardless of block state

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] renderSettings() early-return on null block prevented Display/About rendering**
- **Found during:** Task 2
- **Issue:** Original `renderSettings()` had `if (!appState.block) { showToast('No active block'); return; }` which would prevent Display/toggle sections from rendering when there's no active block. The plan's new null-block handling (show/hide Active Block section) required restructuring the function rather than just appending code after the existing block.
- **Fix:** Restructured renderSettings() to branch on `appState.block` — TM population and Active Block wiring inside `if (appState.block)` block, display/toggle settings moved after the if/else so they always populate.
- **Files modified:** frontend/index.html
- **Commit:** eb24909

## Known Stubs

None — all controls are wired to existing event listeners and API paths.

## Threat Flags

None — entry point for block lifecycle actions moved from View Progress to Settings; mutation paths (PUT restart, PUT advance, PUT rewind) are unchanged.

**Threat mitigations applied:**
- T-15-06 (Active Block visible without active block): `display:none` on `#details-active-block` in HTML; renderSettings() explicitly sets `display:none` when `appState.block` is null
- T-15-07 (Rewind-week using stale _summaryBlockId/_summaryCurrentWeek): renderSettings() sets both from `appState.block` before the Active Block section renders

## Self-Check

Files exist:
- frontend/index.html: FOUND (modified)
- .planning/phases/15-settings-ux-polish/015-04-SUMMARY.md: FOUND (this file)

Commits exist:
- f849b8f: Task 1 commit
- eb24909: Task 2 commit

Verification:
- `grep -c 'manage-block-section'` → 0 (correct)
- `grep -c 'manage-block-details'` → 0 (correct)
- `grep -c 'details-active-block'` → 3 (HTML declaration + 2 display assignments in renderSettings)
- `grep -c 'edit-exercises-details'` → 1 (inside Settings Active Block section)
- `grep -c 'btn-advance-week'` → 2 (Settings HTML + event listener)
- `renderEditExercisesSection` not in showBlockSummary (confirmed via line numbers)
- `_summaryCurrentWeek = appState.block.current_week` in renderSettings (line 4782)

## Self-Check: PASSED
