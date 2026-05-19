---
phase: 02-workout-logging-ui
plan: 2
subsystem: ui
tags: [html, css, javascript, spa, accordion, workout-logging]

requires:
  - phase: 02-workout-logging-ui/02-01
    provides: SPA scaffold with stub workout view, all JS modules (State, API, Navigation, Home View)

provides:
  - Full workout view HTML with 6 accordion sections (T1 Warmup, T1 RM, T1 Drops stub, T2a, T3 Superset, Notes)
  - renderWorkout, renderWarmupSection, renderRMSection, renderT2aSection, renderT3Section
  - markSectionComplete accordion logic with auto-expand next section
  - handleCompleteWorkout: assembles payload and posts to /api/v1/workouts
  - Nordic quality selector (Slow/Moderate/Fast radio group) with unique name per set row
  - capitalize() utility, makeEditableDefault() stub

affects: [02-03, 02-04]

tech-stack:
  added: []
  patterns:
    - Section accordion using native <details>/<summary> with auto-expand on complete
    - Delegate event pattern for set row interactions (click and input on #workout-sections)
    - Nordic quality selector using CSS :has() for checked state styling
    - makeEditableDefault pattern (stub) for focus-clear/blur-restore inputs

key-files:
  created: []
  modified:
    - frontend/index.html

key-decisions:
  - "capitalize() defined in Workout View module (not globally) — no conflict with Plan 3"
  - "startWorkout stub removed from Home View; async version in Workout View module is canonical"
  - "checkCompleteWorkoutEligibility enables Complete Workout button after RM section complete"
  - "renderDropSection is a stub returning loading placeholder — Plan 3 implements full drop sets"
  - "showPRModal stub just navigates home — Plan 3 wires real modal"
  - "T3 set count reads mrs_count from t3b (matches prescription.t3b.mrs_count = 3)"

patterns-established:
  - "Set row builder: makeSetRow(setNumber, weight, reps, options) returns DOM element"
  - "Section completion: markSectionComplete(sectionId, summaryText) collapses and advances"
  - "Nordic detection: t3a.structure === 'negatives+quality' || t3a.prescribed === false"

requirements-completed: [LOG-02, LOG-03, LOG-04, LOG-07, LOG-08, LOG-09, LOG-10, UI-02, UI-03, UI-04, UI-08, API-15]

duration: 3min
completed: 2026-05-16
---

# Phase 2 Plan 2: Workout Screen Implementation Summary

**Full workout screen with 6-section accordion (T1 Warmup → RM → Drops stub → T2a → T3 Superset with Nordic quality selector → Notes), render functions, section auto-collapse, and Complete Workout payload assembly**

## Performance

- **Duration:** ~3 min
- **Started:** 2026-05-16T23:43:31Z
- **Completed:** 2026-05-16T23:46:27Z
- **Tasks:** 2
- **Files modified:** 1 (frontend/index.html)

## Accomplishments
- Workout view HTML: 6 `<details>` accordion sections replacing the stub placeholder, with Notes section containing inline textarea
- All 5 render functions implemented: renderWarmupSection (pre-filled rows + empty lead-in), renderRMSection (all-time PR reference + RM inputs), renderT2aSection (header + fixed weight rows), renderT3Section (T3A + superset divider + T3B)
- Nordic detection via `t3a.structure === 'negatives+quality' || t3a.prescribed === false` — quality radio selector with unique name per set row prevents cross-row collision
- markSectionComplete: collapses, sets summary text, auto-expands next non-hidden section
- handleCompleteWorkout: assembles full t1_sets/t2a_sets/t3_sets payload, posts to /api/v1/workouts, clears draft

## Task Commits

1. **Task 1: Workout view HTML and CSS** — `0299b31` (feat)
2. **Task 2: Full workout JS module** — `2004fda` (feat)

## Files Created/Modified
- `frontend/index.html` — Added workout section CSS (section 6), full workout view HTML (6 accordion sections), Workout View JS module replacing the stub

## Decisions Made
- Removed the old synchronous `startWorkout` stub from the Home View module — the new async version in the Workout View module is the canonical implementation
- `checkCompleteWorkoutEligibility` enables the Complete Workout button after RM section is marked complete (not after all sections — allows flexible completion order)
- `makeSetRow` helper centralizes set row DOM creation across all section renderers
- T3 set count reads `mrs_count` from the prescription (`t3b.mrs_count`) defaulting to 3

## Deviations from Plan

None — plan executed exactly as written, with one necessary structural change:

**[Rule 1 - Bug] Removed duplicate startWorkout function**
- **Found during:** Task 2
- **Issue:** Plan 1 created a synchronous stub `startWorkout(day)` in the Home View module. Adding the new async version from Workout View module would create two definitions, with the stub shadowing the new one depending on JS hoisting.
- **Fix:** Removed the old stub; the async `startWorkout` in Workout View module is now the only definition.
- **Files modified:** frontend/index.html
- **Verification:** `grep -c "function startWorkout"` returns 1
- **Committed in:** 2004fda

---

**Total deviations:** 1 auto-fixed (Rule 1 - bug / duplicate function definition)
**Impact on plan:** Required for correctness — no scope creep.

## Issues Encountered
None.

## Known Stubs
- `renderDropSection`: returns `<p>Drop sets loading...</p>` — Plan 3 implements full drop set calculation and UI
- `showPRModal`: calls `showView('home'); renderHome()` — Plan 3 implements the PR celebration modal
- `makeEditableDefault`: implemented (focus/blur pattern) — Plan 3 uses it for pre-filled drop set weight fields

## Threat Flags
None — no new network endpoints or trust boundaries added. Exercise names, weights, and reps flow from server prescription enums to DOM via textContent/value assignment; no innerHTML with user-supplied data.

## Next Phase Readiness
- Plan 02-03 can now implement: drop set calculation (renderDropSection), rest timer (FAB + section timer), PR modal wiring
- markSectionComplete and all render functions are in place for Plan 3 to extend
- The accordion section order is established; Plan 3 adds drop sets between RM and T2a

---
*Phase: 02-workout-logging-ui*
*Completed: 2026-05-16*
