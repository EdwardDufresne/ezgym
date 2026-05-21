---
phase: 20-workout-timer
plan: "02"
subsystem: ui
tags: [vanilla-js, timer, localStorage, draft-persistence, sticky-bar]

requires:
  - phase: 20-workout-timer
    provides: "Phase context and patterns for workout timer mechanics (20-PATTERNS.md, 20-CONTEXT.md)"

provides:
  - "createElapsedTimer() count-up factory with pause/resume/restore and visibilitychange backgrounding"
  - "formatDuration() utility returning '47m' or '1h 23m' format"
  - "Sticky #workout-timer-bar with 0:00 display and Pause/Resume button at top of workout view"
  - "T1 work-up row visual-only checkmark button (btn-complete-set) left of star"
  - "workoutTimer module-scope instance wired to first set-complete tap across all sections"
  - "Draft persistence of workoutTimerStartedAt, workoutTimerPausedAccumulatedMs, workoutTimerRunning"
  - "workoutTimer.restore() call in restoreWorkoutFromDraft for refresh-survival"

affects:
  - "20-03 (Complete Workout modal consumes workoutTimer.elapsedSeconds for duration pre-fill)"
  - "Any future plan touching makeSetRow, makeWorkUpRow, or workout view render"

tech-stack:
  added: []
  patterns:
    - "createElapsedTimer factory — same closure shape as createTimer but counts UP with accumulatedMs + startedAt"
    - "Patch-after-create pattern — workoutTimer.start/pause/resume patched to auto-call saveWorkoutTimerToDraft()"
    - "Draft timer fields — workoutTimerStartedAt/accumulatedMs/running persist elapsed state across refresh"

key-files:
  created: []
  modified:
    - "frontend/index.html — createElapsedTimer, formatDuration, sticky timer bar HTML/CSS, work-up checkmark, timer wiring"

key-decisions:
  - "workoutTimer display uses formatTime(elapsed) not formatDuration — shows MM:SS live; formatDuration used for Block History summary"
  - "First-tap detection: !workoutTimer.running && elapsedSeconds === 0 && accumulatedMs === 0 — avoids restart on subsequent taps"
  - "workoutTimer.stop() resets to 0 on workout completion and fresh workout start to prevent stale timer"
  - "Pause button label synced on restore from draft (shows Resume if timer was paused)"
  - "Drop sets (renderDropSection) also get workoutTimer.start() trigger — T1 drop set completion counts as a valid first tap"

patterns-established:
  - "createElapsedTimer: closure factory with accumulatedMs + startedAt for accurate elapsed across backgrounding"
  - "save*ToDraft helpers: write timer fields into appState.draft then call saveDraft() — used by all state changes"

requirements-completed: [D-01, D-02, D-03, D-04, D-05, D-06, D-07]

duration: 4min
completed: "2026-05-21"
---

# Phase 20 Plan 02: Workout Timer Mechanics Summary

**Sticky count-up timer bar in workout view with createElapsedTimer factory, first-tap auto-start across all set rows, pause/resume, and localStorage draft survival**

## Performance

- **Duration:** 4 min
- **Started:** 2026-05-21T19:01:59Z
- **Completed:** 2026-05-21T19:05:30Z
- **Tasks:** 3 (Tasks 1–3 complete; Task 4 is checkpoint:human-verify)
- **Files modified:** 1

## Accomplishments

- Added `createElapsedTimer(updateDisplay)` count-up factory with `start/pause/resume/restore/stop` and verbatim `visibilitychange` backgrounding handler from `createTimer`
- Added `formatDuration(seconds)` utility returning "47m" / "1h 23m" format
- Added `#workout-timer-bar` sticky HTML element (before `#workout-sections`) with `#workout-timer-display` (0:00) and `#btn-workout-timer-pause`; CSS uses `position: sticky; top: 0; z-index: 50` with `--color-bg` background and `--color-accent` pause button
- Added visual-only `[✓]` button (reusing `btn-complete-set` CSS) to `makeWorkUpRow()` left of star button; handler toggles `set-row--complete` with no fetch/apiWrite
- Added `workoutTimerStartedAt`, `workoutTimerPausedAccumulatedMs`, `workoutTimerRunning` fields to `appState.draft` init
- Created module-scope `workoutTimer` instance; patched start/pause/resume to auto-persist draft fields via `saveWorkoutTimerToDraft()`
- Wired first-tap start trigger in `makeSetRow`, `makeWorkUpRow`, and `renderDropSection` (all set-complete buttons across T1 work-up, T1 drop, T2a, T3)
- Wired pause/resume button toggle with label flip ("Pause" ↔ "Resume")
- Added `workoutTimer.restore()` call in `restoreWorkoutFromDraft` with pause button label sync
- Reset timer on workout completion (`clearDraft()` path) and on fresh workout start

## Task Commits

1. **Task 1: createElapsedTimer factory, formatDuration, draft timer fields** — `e5973d5` (feat)
2. **Task 2: Sticky timer bar HTML/CSS and work-up row checkmark** — `28c77c6` (feat)
3. **Task 3: Wire timer lifecycle — start trigger, pause/resume, draft restore** — `1dd2e62` (feat)
4. **Task 4 fix: Hide pause/resume button until timer starts** — `68dd7bd` (fix)

## Files Created/Modified

- `frontend/index.html` — createElapsedTimer factory (101 lines), formatDuration utility, sticky timer bar HTML/CSS (37 lines), work-up checkmark button, workoutTimer instance + wiring (75 lines)

## Decisions Made

- Timer live display uses `formatTime(elapsed)` (MM:SS) not `formatDuration` — live counting needs seconds precision; `formatDuration` used for the Complete Workout modal and Block History (Plan 03)
- First-tap detection condition: `!workoutTimer.running && elapsedSeconds === 0 && accumulatedMs === 0` — correctly distinguishes unstarted from paused
- `workoutTimer.restore()` on draft resume: adds elapsed time since last `startedAt` to `accumulatedMs` before restarting interval — correct elapsed calculation even for long background gaps
- Patch-after-create approach for auto-persist: wraps the factory-returned methods rather than modifying `createElapsedTimer` internals — keeps factory pure and reusable

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing Critical] Added workoutTimer.start() trigger to renderDropSection**
- **Found during:** Task 3 review of all set-complete button sites
- **Issue:** Plan specified "T1 work-up, T2a, T3 sets" but T1 drop sets also have `[✓]` buttons in `renderDropSection` — omitting them would mean the first T1 drop-set tap would not start the timer
- **Fix:** Added the `!workoutTimer.running && elapsedSeconds === 0 && accumulatedMs === 0` guard and `workoutTimer.start()` call to the `renderDropSection` complete button handler
- **Files modified:** frontend/index.html
- **Verification:** grep confirms 3 `workoutTimer.start()` call sites (makeSetRow, makeWorkUpRow, renderDropSection)
- **Committed in:** `1dd2e62` (Task 3 commit)

---

**Total deviations:** 2 auto-fixed (Rule 2 - missing critical functionality; Rule 1 - user-reported UX fix at checkpoint)
**Impact on plan:** Both necessary for correct behavior. No scope creep.

---

**2. [Checkpoint Fix] Hide pause/resume button until timer starts**
- **Found during:** Task 4 user verification
- **Issue:** Pause button was visible at 0:00 before the timer had ever started, which was confusing UX
- **Fix:** Added `display: none` to `#btn-workout-timer-pause` CSS; patched `workoutTimer.start()` to reveal it on first tap; `restore()` reveals it when `accumulatedMs > 0 || startedAt` (timer was previously used)
- **Files modified:** frontend/index.html
- **Commit:** `68dd7bd`

## Issues Encountered

None — implementation followed patterns from 20-PATTERNS.md directly.

## User Setup Required

None — vanilla JS edits to a single HTML file; no new packages, no environment variables.

## Next Phase Readiness

- `workoutTimer` module-scope instance is available for Plan 03's Complete Workout modal to read `workoutTimer.elapsedSeconds` for pre-fill
- `formatDuration()` is available for Block History duration display (Plan 03)
- Pause button and timer bar are functional; browser verification (Task 4 checkpoint) confirms full behavior

---

## Self-Check: PASSED

- frontend/index.html: FOUND
- 20-02-SUMMARY.md: FOUND
- Commit e5973d5: FOUND
- Commit 28c77c6: FOUND
- Commit 1dd2e62: FOUND

*Phase: 20-workout-timer*
*Completed: 2026-05-21*
