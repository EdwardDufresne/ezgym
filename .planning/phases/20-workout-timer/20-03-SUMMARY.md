---
phase: 20-workout-timer
plan: "03"
subsystem: ui
tags: [vanilla-js, dialog, modal, block-history, inline-edit, duration, apiWrite]

requires:
  - "20-01: PATCH /api/v1/workouts/{id}/duration endpoint (204), duration_seconds in GET block workouts"
  - "20-02: workoutTimer.elapsedSeconds, formatDuration() utility"

provides:
  - "Complete Workout confirmation modal (dialog-complete-workout) with editable minutes input"
  - "handleCompleteWorkout integration: modal opens before postWorkout(), duration_seconds threaded into POST payload"
  - "Block History duration line under date — shown only when duration_seconds != null"
  - "Tap-to-edit inline duration edit in Block History backed by apiWrite PATCH /api/v1/workouts/{id}/duration"

affects:
  - "Any future plan touching handleCompleteWorkout or Block History card render"

tech-stack:
  added: []
  patterns:
    - "Promise-wrapping a modal: resolve on confirm, reject('cancelled') on cancel — eliminates callback spaghetti"
    - ".onclick assignment for dialog buttons — prevents duplicate listener accumulation across repeated opens"
    - "textContent-only duration rendering — no innerHTML, no XSS surface (T-20-09)"
    - "Inline edit pattern: click handler replaces p content with input+Save+Cancel; on Save calls apiWrite PATCH"

key-files:
  created: []
  modified:
    - "frontend/index.html — dialog-complete-workout markup, handleCompleteWorkout modal integration, Block History duration line + inline edit"

key-decisions:
  - "Modal step uses Promise-wrapping: postWorkout awaits resolve; cancel path throws 'cancelled' which catch block handles without toast"
  - "Cancel in the Complete Workout modal re-enables the button and returns user to workout — no save, no error"
  - "Empty/non-numeric duration input falls back to Math.round(elapsedSeconds / 60) * 60 (D-09)"
  - "Duration line uses textContent not innerHTML — sole XSS mitigation per T-20-09 (formatDuration returns numeric strings)"
  - "apiWrite (not raw fetch) for PATCH so offline write queue handles it — per T-20-10"

# Metrics
duration: ~5min
completed: 2026-05-21
---

# Phase 20 Plan 03: Duration Modal and Block History Summary

**Complete Workout confirmation modal with editable duration input threading confirmed seconds into POST payload; tap-to-edit duration line in Block History backed by PATCH endpoint**

## Performance

- **Duration:** ~5 min
- **Completed:** 2026-05-21
- **Tasks:** 3 auto + 1 checkpoint (Tasks 1–3 complete; Task 4 awaiting human verification)
- **Files modified:** 1

## Accomplishments

- Added `<dialog id="dialog-complete-workout">` with title, formatted duration display, editable minutes `<input type="number">`, Confirm and Cancel buttons — modeled on `dialog-advance-week` markup pattern
- Inserted modal step into `handleCompleteWorkout()` between payload assembly and `postWorkout()`: populates display with `formatDuration(elapsedSeconds)`, pre-fills minutes input, shows modal via `showModal()`
- On confirm: computes `duration_seconds = minutes * 60`, sets `payload.duration_seconds`, proceeds with `postWorkout(payload)`
- On cancel: re-enables "Complete Workout" button silently — no toast, no save
- Added duration line to Block History workout card render: only when `workout.duration_seconds != null`; text via `textContent` + `formatDuration()`
- Tap-to-edit: click converts `<p>` to `<input type="number">` + Save + Cancel inline; Save calls `apiWrite('/api/v1/workouts/' + id + '/duration', 'PATCH', { duration_seconds })`, updates in-memory `workout.duration_seconds`, restores display

## Task Commits

1. **Task 1: Complete Workout modal dialog element** — `44f052c` (feat)
2. **Task 2: Wire modal into handleCompleteWorkout + duration_seconds payload** — `b6e839e` (feat)
3. **Task 3: Block History duration line + tap-to-edit inline PATCH** — `69d9665` (feat)

## Files Created/Modified

- `frontend/index.html` — 100 lines added across 3 commits: modal markup (16 lines), modal wiring (35 lines), Block History duration line + inline edit (52 lines)

## Decisions Made

- Promise-wrapping the modal (`new Promise((resolve, reject)`) keeps the linear `async` flow of `handleCompleteWorkout` intact without nested callbacks
- `.onclick` assignment instead of `addEventListener` prevents duplicate handlers when the function is called multiple times
- Cancel rejection checked by `err.message === 'cancelled'` — clean separation from real errors in catch block
- `workout.duration_seconds` updated in memory on PATCH success so the display refreshes without re-fetching block history

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Cancel path must not show error toast**
- **Found during:** Task 2 implementation
- **Issue:** The existing catch block called `showToast('Workout could not be saved...')` for all errors, but the cancel rejection is not an error — it's a deliberate user action
- **Fix:** Added check `if (err && err.message === 'cancelled')` in catch block — cancels re-enable button only; real errors still show the toast
- **Files modified:** frontend/index.html
- **Committed in:** `b6e839e` (Task 2 commit)

## Threat Coverage

All threat mitigations from the plan's threat model were applied:
- **T-20-08:** Both duration inputs (`input-duration-minutes` in modal, inline input in card) use `type="number"`; values parsed to `parseInt` then multiplied by 60 before send
- **T-20-09:** All duration rendering uses `textContent` — no `innerHTML` anywhere in new code
- **T-20-10:** PATCH call routed through `apiWrite` (offline queue) — not a raw `fetch`
- **T-20-SC:** No new packages — vanilla JS edits only

## Known Stubs

None — all paths are fully wired with real API calls.

## Threat Flags

No new threat surface beyond what was documented in the plan's threat model.

## Checkpoint Review Note

During the checkpoint human-verify review, the cancel-error-toast bug was flagged for fixing. On inspection the fix was already present in `b6e839e` — the catch block at line ~3794 already checks `err && err.message === 'cancelled'` before showing the toast (documented in Deviations above). No additional code change was needed.

## Self-Check: PASSED

- `dialog-complete-workout` present in frontend/index.html: FOUND
- `btn-confirm-complete-workout` and `btn-cancel-complete-workout`: FOUND
- `input-duration-minutes` type=number: FOUND
- `duration_seconds` in payload threading: FOUND
- `formatDuration` used in Block History card render: FOUND
- `/duration` PATCH URL in apiWrite call: FOUND
- `apiWrite` used (not raw fetch): FOUND
- No innerHTML for duration text: CONFIRMED (textContent used throughout)
- Commits 44f052c, b6e839e, 69d9665: all present in git log

---
*Phase: 20-workout-timer*
*Completed: 2026-05-21*
