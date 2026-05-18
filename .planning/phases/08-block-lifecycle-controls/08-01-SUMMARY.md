---
phase: 08-block-lifecycle-controls
plan: "01"
subsystem: ui
tags: [vanilla-js, spa, dialog, apiFetch, training-block]

# Dependency graph
requires:
  - phase: 07-workout-history
    provides: frontend/index.html SPA foundation, apiFetch, showView, renderHome, showToast patterns
provides:
  - view-restart DOM with 8 editable TM inputs (T1 + T2a)
  - settings-danger-zone section with btn-danger-restart entry point
  - dialog-restart-confirm with summary display and destructive confirm
  - renderRestartScreen() function pre-populating from appState.block
  - Full event handler wiring: navigation, validation, apiFetch POST /restart, post-restart home render
affects: [08-02-advance-week, future block management plans]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Danger Zone pattern: settings section, display:none by default, shown via renderSettings() when appState.block exists"
    - "Two-step destructive confirm: validation toast gate → confirm dialog with TM summary → apiFetch POST"
    - "renderXxxScreen() pattern: guard !appState.block → populate inputs from b = appState.block"
    - "showView branch: if (name === 'restart') renderRestartScreen() added alongside settings branch"

key-files:
  created: []
  modified:
    - frontend/index.html

key-decisions:
  - "D-01: Danger Zone entry point in settings, not home screen — reduces accidental triggering"
  - "D-02: view-restart registered in VIEWS array, shown via showView('restart') + renderRestartScreen()"
  - "D-03: Pre-populate all 8 TM fields from appState.block on every navigate to restart view"
  - "D-04: Two-step confirm dialog shows TM summary before committing destructive action"
  - "D-05: apiFetch (not apiWrite) used for restart — destructive operation must fail loudly offline"
  - "D-06: Frontend validates all 8 fields > 0 before opening confirm dialog; toast blocks dialog"
  - "D-07: Post-restart: await renderHome() → showView('home') → showToast success"

patterns-established:
  - "Danger Zone pattern: HTML div with display:none, shown in renderSettings() via appState.block check"
  - "Two-step destructive confirm: validation → dialog with human-readable TM summary → apiFetch"

requirements-completed: [D-01, D-02, D-03, D-04, D-05, D-06, D-07]

# Metrics
duration: 3min
completed: 2026-05-18
---

# Phase 08 Plan 01: Restart Training Block Flow Summary

**Danger Zone entry in settings + dedicated restart view with 8 editable TM fields, two-step confirm dialog, and apiFetch POST /restart with post-restart home navigation**

## Performance

- **Duration:** 3 min
- **Started:** 2026-05-18T21:35:37Z
- **Completed:** 2026-05-18T21:38:34Z
- **Tasks:** 2
- **Files modified:** 1

## Accomplishments
- Added settings-danger-zone section (hidden by default, shown when block active) with btn-danger-restart navigating to restart view
- Added view-restart with 8 pre-populated number inputs (4 T1 TMs: squat/bench/deadlift/OHP, 4 T2a: RDL/BSS/DB Bench/DB OHP) and btn-restart-review (destructive), btn-restart-cancel-view (secondary)
- Added dialog-restart-confirm with human-readable TM summary paragraph, btn-restart-do-it (destructive), btn-restart-dialog-cancel
- Wired renderRestartScreen() function pre-populating all 8 inputs from appState.block, with guard redirecting to home if no block
- Wired all 6 event handlers: navigation (back/cancel), validation toast gate, confirm dialog open, apiFetch POST /restart, post-restart renderHome + showView('home') + success toast
- Registered 'restart' in VIEWS array and added showView branch

## Task Commits

Each task was committed atomically:

1. **Task 1: Add view-restart DOM, dialog-restart-confirm, and Danger Zone to settings** - `4984d03` (feat)
2. **Task 2: Wire renderRestartScreen(), VIEWS registration, showView branch, Danger Zone visibility, and all event handlers** - `25213c2` (feat)

**Plan metadata:** (docs commit follows)

## Files Created/Modified
- `frontend/index.html` - 3 DOM insertions (settings-danger-zone, view-restart, dialog-restart-confirm) + 4 JS changes (VIEWS array, showView branch, renderSettings danger-zone visibility, renderRestartScreen function + 6 event handlers)

## Decisions Made
- Used `apiFetch` (not `apiWrite`) per D-05 — restart is a destructive operation that must fail loudly offline, not be silently queued
- Danger zone starts `display:none` in HTML, visibility toggled at the end of `renderSettings()` based on `appState.block` — keeps the element hidden until settings is rendered with an active block
- `renderRestartScreen()` guards with `showView('home')` redirect if no block (not a toast), consistent with the navigation context
- Validation uses `Object.values(vals).every(v => !isNaN(v) && v > 0)` — covers NaN from empty inputs and the > 0 constraint matching BlockRestart's `Field(gt=0)`

## Deviations from Plan

None — plan executed exactly as written.

## Verification Results

```
id="view-restart" count: 1 ✓
function renderRestartScreen count: 1 ✓
'restart' in VIEWS: yes ✓
id="settings-danger-zone" count: 1 ✓
id="dialog-restart-confirm" count: 1 ✓
apiFetch restart call: line 4100 — apiFetch('/api/v1/blocks/' + appState.block.id + '/restart') ✓
All 18 DOM element IDs present and unique ✓
```

## Issues Encountered

None.

## User Setup Required

None — no external service configuration required. Backend POST /api/v1/blocks/{id}/restart already implemented.

## Next Phase Readiness

- Restart Training Block flow fully wired and ready for manual QA
- Phase 08-02 (Advance Week flow) can proceed — no dependencies on restart flow
- Backend BlockRestart model and restart_block() function already exist (verified in PATTERNS.md)

---
*Phase: 08-block-lifecycle-controls*
*Completed: 2026-05-18*
