---
phase: 13-mid-program-supplemental-lift-customization
plan: "03"
subsystem: frontend
tags: [vanilla-js, workout-view, t2b, t3c, modal, draft, payload-assembler]

# Dependency graph
requires:
  - phase: 13-mid-program-supplemental-lift-customization
    plan: "01"
    provides: "T2B_TABLE, build_prescription() t2b + t3c_exercise keys"
  - phase: 13-mid-program-supplemental-lift-customization
    plan: "02"
    provides: "PUT /api/v1/blocks/{id}/exercises endpoint"
provides:
  - "T2b HTML sections (section-t2b, section-t2b-working) in workout view"
  - "t2bWorkUpSets module variable (T2b analog of workUpSets)"
  - "Draft schema extended with t2b: {workUpSets, workingSets} and t3c: {added, exercise, savedToBlock, sets}"
  - "Both sectionOrder arrays updated (renderWorkout() sectionIds + markSectionComplete() sectionOrder)"
  - "makeT2bWorkUpRow() with showConfirmDialog delete confirmation and aria-pressed on star"
  - "renderT2bSection() with rm-pill on week 12, skip guard, updateT2bWorkingSection() linkage"
  - "updateT2bWorkingSection() with display=none (locked) / display='' (unlocked) — Pitfall 6"
  - "T2b work-up + working sets appended to t1Sets in save-workout payload assembler"
  - "modal-t3c-add dialog HTML with all required button IDs and datalist"
  - "showT3cModal() with datalist population, save-future (PUT /exercises) and just-once paths"
  - "renderT3cSubblock() inserting .t3c-subblock before mark-complete in #section-t3"
  - "T3C conditional in renderT3Section(): render or show + Add T3C button"
  - "T3C sets in t3_sets payload with set_type='rm' (Pitfall 7)"
  - "T3C draft restore in restoreWorkoutFromDraft() via draft.t3c.added check (Pitfall 4)"
affects:
  - "13-04 (Manage Block Edit Exercises — same PUT endpoint, same EXERCISE_SLOT_LABELS pattern)"

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "T2b work-up row pattern: copy makeWorkUpRow(), replace all workUpSets refs with t2bWorkUpSets"
    - "updateT2bWorkingSection uses display=none (locked) so markSectionComplete skips naturally"
    - "T3C subblock insert pattern: remove existing .t3c-subblock + .t3c-divider + .t3c-header, then insertBefore markBtn"
    - "T3C draft restore: check draft.t3c.added in restoreWorkoutFromDraft() — prescription will not include ephemeral T3C"
    - "T3C payload uses set_type='rm' (same as T3A/T3B — Pitfall 7)"
    - "T2b sets appended to t1Sets array (same table — Finding 3, D-12)"

key-files:
  created: []
  modified:
    - "frontend/index.html — all Phase 13 frontend workout-view changes"

key-decisions:
  - "updateT2bWorkingSection hides entire section (display=none) in locked state rather than showing locked message — enables markSectionComplete() skip-when-hidden behavior (Pitfall 6)"
  - "T2b working sets use 3 makeSetRow() rows at RM weight directly (no percentage calc — D-03/D-10)"
  - "showConfirmDialog used for T2b delete (NOT showConfirmModal) — consistent with production implementation (Finding 20)"
  - "T3C save-future path wraps apiWrite in try/catch — non-fatal; T3C still renders for current workout even if PUT fails"
  - "renderT3cSubblock() is idempotent — removes existing .t3c-subblock, .t3c-divider, .t3c-header before re-inserting"
  - "weight input change/blur handlers in makeT2bWorkUpRow call updateT2bWorkingSection so working sets auto-update when weight changes"

requirements-completed: [D-01, D-02, D-03, D-05, D-07, D-08, D-09, D-10, D-11, D-12, D-13, D-14, D-15, D-16]

# Metrics
duration: 45min
completed: 2026-05-19
---

# Phase 13 Plan 03: Frontend T2b Workout Section + T3C Inline Add Flow Summary

**T2b work-up section with star-toggle RM row, 3 working sets at RM weight (display=none locked state), and T3C inline add modal with both ephemeral and persistent save paths**

## Performance

- **Duration:** ~45 min
- **Started:** 2026-05-19T21:00:00Z
- **Completed:** 2026-05-19T21:45:00Z
- **Tasks:** 2
- **Files modified:** 1

## Accomplishments

- Added `section-t2b` and `section-t2b-working` HTML elements positioned between `#section-t2a` and `#section-t3`
- Added `let t2bWorkUpSets = []` module-level variable directly below `workUpSets`
- Extended `appState.draft` with `t2b: { workUpSets: [], workingSets: [] }` and `t3c: { added: false, exercise: null, savedToBlock: false, sets: [] }`
- Updated BOTH `sectionIds` in `renderWorkout()` AND `sectionOrder` in `markSectionComplete()` — Critical Pitfall 3 avoided
- Added `renderWorkout()` conditional block for `prescription.t2b` with `t2bWorkUpSets` initialization
- Added `makeT2bWorkUpRow()` mirroring `makeWorkUpRow()` with `showConfirmDialog` delete confirmation, `aria-pressed` on star
- Added `renderT2bSection()` with rm-pill title on week 12, skip/hide handling, `updateT2bWorkingSection()` linkage
- Added `updateT2bWorkingSection()` using `display='none'` (locked) / `display=''` (unlocked) — allows `markSectionComplete()` to skip locked section naturally (Pitfall 6)
- Extended `handleCompleteWorkout()` to append T2b work-up + working set rows to `t1Sets` array
- Added `modal-t3c-add` dialog HTML with all required element IDs (`t3c-exercise-input`, `dl-t3c-day`, `btn-t3c-save-future`, `btn-t3c-just-once`, `btn-t3c-cancel`)
- Added `showT3cModal()` with datalist population from `getExerciseOptions()`, save-future path calling `PUT /api/v1/blocks/{id}/exercises`, just-once path updating draft only
- Added `renderT3cSubblock()` inserting `.t3c-subblock` div before mark-complete button in `#section-t3` content; uses `makeSetRow()` + `applyGhostRepBehavior()`; idempotent
- Added T3C conditional in `renderT3Section()`: auto-render sub-block if `prescription.t3c_exercise` set, else show `+ Add T3C` button
- Added T3C sets to `t3_sets` payload assembler: `set_type: 'rm'` (Pitfall 7), reads from `.t3c-subblock` DOM rows
- Added T3C draft restore in `restoreWorkoutFromDraft()`: checks `draft.t3c.added` and calls `renderT3cSubblock()` (Pitfall 4)

## Task Commits

Each task was committed atomically:

1. **Task 1: T2b HTML skeleton, module variable, draft schema, sectionOrder updates, rendering functions** - `02339e0` (feat)
2. **Task 2: T2b payload assembler, T3C modal + renderT3cSubblock, T3C payload + draft restore** - `1441335` (feat)

## Files Created/Modified

- `frontend/index.html` — all changes; 420 net new lines across 2 tasks

## Decisions Made

- `updateT2bWorkingSection()` hides the entire `section-t2b-working` element (`display='none'`) in locked state, enabling `markSectionComplete()` to skip it naturally via its existing `display === 'none'` check (Pitfall 6). The locked message ("Star your NRM attempt above...") is NOT shown as visible in-section text — the section is simply absent from DOM flow until unlocked.
- T2b delete uses `showConfirmDialog` (not `showConfirmModal`) — the production codebase uses the shared `<dialog id="modal-confirm-action">` element, not a dynamically-created backdrop (Finding 20, Critical Pitfall 3).
- Weight input `change`/`blur` handlers in `makeT2bWorkUpRow()` call `updateT2bWorkingSection()` so working sets auto-update when user edits a starred row's weight without re-clicking the star.
- T3C `save-future` API call wrapped in `try/catch` — non-fatal failure means T3C is still rendered and included in this workout's payload; user can retry exercise save from Manage Block.
- `renderT3cSubblock()` removes `.t3c-divider` and `.t3c-header` elements (added by the function itself) in addition to `.t3c-subblock` on idempotent re-render.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None.

## User Setup Required

None. Wave 3 frontend changes are purely additive — no server restart needed for HTML changes in the dev workflow.

## Known Stubs

None. All wiring is complete:
- T2b work-up renders from `t2bWorkUpSets` state
- T2b working sets render at `rmWeight` from starred row
- T3C modal wires to real `apiWrite` + `renderT3cSubblock`
- T3C draft restore wires to `renderT3cSubblock`

## Threat Flags

| Flag | File | Description |
|------|------|-------------|
| T-13-06 handled | frontend/index.html | T3C exercise name stored via apiWrite to PUT endpoint; backend validates column allowlist (T-13-03 in 013-02) |

## Self-Check: PASSED

- FOUND: frontend/index.html (modified — 420+ lines added)
- FOUND: section-t2b HTML element
- FOUND: section-t2b-working HTML element
- FOUND: let t2bWorkUpSets = []
- FOUND: t2b and t3c keys in appState.draft
- FOUND: section-t2b in sectionIds (renderWorkout)
- FOUND: section-t2b in sectionOrder (markSectionComplete)
- FOUND: makeT2bWorkUpRow function
- FOUND: renderT2bSection function
- FOUND: updateT2bWorkingSection function
- FOUND: modal-t3c-add dialog
- FOUND: showT3cModal function
- FOUND: renderT3cSubblock function
- FOUND: commit 02339e0 (task 1)
- FOUND: commit 1441335 (task 2)

---
*Phase: 13-mid-program-supplemental-lift-customization*
*Completed: 2026-05-19*
