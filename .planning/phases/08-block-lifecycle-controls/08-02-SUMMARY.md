---
phase: 08-block-lifecycle-controls
plan: "02"
subsystem: ui
tags: [vanilla-js, dialog, advance-week, auto-modal, week-progression]

# Dependency graph
requires:
  - phase: 08-01
    provides: view-restart, dialog-restart-confirm, VIEWS array with restart entry
provides:
  - dialog-advance-week HTML with full preview UI (adv-badge, adv-title, adv-subtitle, adv-force-warning, adv-preview-rows)
  - T1_TABLE and T2A_TABLE client-side constants (mirrors of prescription.py)
  - openAdvanceWeekDialog(force) function with force-warning display
  - buildNextWeekPreview(nextWeek) with addPreviewRow helper
  - Auto-trigger in handleCompleteWorkout after 4th workout (300ms delay)
  - PR modal chaining: btn-dismiss-pr now async, checks completedDays and chains advance dialog
  - btn-advance-week in Manage Block (force=true path)
  - btn-confirm-advance: apiWrite PUT /advance-week?force=true (offline-queueable)
  - btn-cancel-advance: closes dialog with no side effects
affects:
  - 08-03
  - handleCompleteWorkout flow
  - Manage Block collapsible

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Auto-modal after workout save: navigate home first to refresh appState.block, then check completedDays.length >= 4, then setTimeout 300ms for dialog"
    - "PR modal chaining: showPRModal fires first, btn-dismiss-pr handler chains advance dialog after home re-renders"
    - "Force-mode advance: always sends ?force=true from Manage Block; shows warning banner when days < 4 but never blocks"
    - "Client-side program tables: T1_TABLE/T2A_TABLE static constants, no API call needed for preview"

key-files:
  created: []
  modified:
    - frontend/index.html

key-decisions:
  - "Always send ?force=true to PUT /advance-week (idempotent, safe); simplifies confirm handler logic"
  - "renderHome() must run BEFORE openAdvanceWeekDialog so appState.block.completed_days is fresh"
  - "Use setTimeout 300ms for advance dialog to give home view time to render before modal appears"
  - "PR modal and advance dialog are sequenced, never simultaneous: PR shows first, advance fires from btn-dismiss-pr"

requirements-completed:
  - D-08
  - D-09
  - D-10
  - D-11
  - D-12

# Metrics
duration: 18min
completed: 2026-05-18
---

# Phase 8 Plan 2: Advance Week Auto-Modal Summary

**Advance-week dialog auto-fires after the 4th workout via setTimeout(300ms), chains after PR modal via async btn-dismiss-pr, and is force-accessible from Manage Block — all preview data derived client-side from T1_TABLE/T2A_TABLE constants**

## Performance

- **Duration:** 18 min
- **Started:** 2026-05-18T21:26:00Z
- **Completed:** 2026-05-18T21:44:21Z
- **Tasks:** 2
- **Files modified:** 1

## Accomplishments

- Added dialog-advance-week DOM with week badge, title, subtitle, force-warning banner, next-week preview container, and confirm/cancel buttons
- Added btn-advance-week as the first button in Manage Block collapsible (before Rewind week)
- Wired full JavaScript: T1_TABLE + T2A_TABLE constants, addPreviewRow, buildNextWeekPreview, openAdvanceWeekDialog, confirm/cancel handlers
- Updated handleCompleteWorkout to always navigate home + renderHome first, then trigger advance dialog (or PR modal) based on completedDays
- Made btn-dismiss-pr handler async; it now chains the advance dialog after rendering home when completedDays >= 4
- btn-advance-week in Manage Block always opens dialog in force=true mode

## Task Commits

Both tasks were committed together after both passed verification:

1. **Task 1: Add dialog-advance-week HTML and btn-advance-week to Manage Block** - `91b054e` (feat)
2. **Task 2: Wire T1_TABLE/T2A_TABLE constants, openAdvanceWeekDialog, buildNextWeekPreview, confirm handler, auto-trigger, Manage Block button** - `91b054e` (feat)

## Files Created/Modified

- `frontend/index.html` - Added dialog-advance-week HTML (25 lines), btn-advance-week in Manage Block, T1_TABLE/T2A_TABLE constants, openAdvanceWeekDialog/buildNextWeekPreview/addPreviewRow functions, confirm/cancel handlers, updated handleCompleteWorkout and btn-dismiss-pr handler, added btn-advance-week event listener (127 lines net added)

## Decisions Made

- Always send `?force=true` to the advance-week endpoint — the backend is idempotent (advancing an already-advanced week is a no-op), so forcing from all paths simplifies the handler
- renderHome() is always called before openAdvanceWeekDialog to ensure appState.block.completed_days is fresh
- 300ms setTimeout before showing advance dialog prevents it from feeling jarring immediately after home view renders
- PR modal and advance dialog are mutually exclusive per call (PR shows on PR path, advance shows after PR dismissed or directly if no PRs)

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None - all acceptance criteria passed on first attempt.

## User Setup Required

None - no external service configuration required.

## Self-Check

- `frontend/index.html` exists: FOUND (4260 lines)
- Commit `91b054e` exists: FOUND
- `grep -c 'id="dialog-advance-week"' frontend/index.html` returns 1: PASS
- `grep -c "function openAdvanceWeekDialog" frontend/index.html` returns 1: PASS
- `grep -c "const T1_TABLE" frontend/index.html` returns 1: PASS
- `grep -c "const T2A_TABLE" frontend/index.html` returns 1: PASS
- `grep -n "apiWrite" frontend/index.html | grep advance-week` shows advance-week call: PASS
- `grep -c "completedDays.*length.*>=.*4" frontend/index.html` returns 2: PASS
- `grep -c 'id="btn-advance-week"' frontend/index.html` returns 1: PASS

## Self-Check: PASSED

## Next Phase Readiness

- advance-week dialog and all JavaScript wiring is complete
- Ready for 08-03: any remaining block lifecycle control plans
- No blockers

---
*Phase: 08-block-lifecycle-controls*
*Completed: 2026-05-18*
