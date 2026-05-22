---
phase: 21-remove-t2b-exercise-assignment
plan: "03"
subsystem: api
tags: [python, fastapi, prescription, t3a, t3b, skip-flag]

requires:
  - phase: 21-remove-t2b-exercise-assignment
    plan: "01"
    provides: "T2b skip-when-blank logic — establishes pattern used here for T3A/T3B"

provides:
  - "build_prescription() returns t3a/t3b with skip:True when exercise column is blank"
  - "T3A and T3B independently suppressible via blank exercise column"

affects: [21-04, frontend-prescription-rendering]

tech-stack:
  added: []
  patterns: ["skip-or-set pattern for optional exercise slots (blank=suppress, non-blank=display_name)"]

key-files:
  created: []
  modified: [api/prescription.py]

key-decisions:
  - "T3A/T3B skip-or-set pattern mirrors T2b pattern from plan 21-01 — blank column sets skip:True, non-blank sets display_name from column value, no EXERCISE_DEFAULTS fallback"

patterns-established:
  - "skip-or-set: if block.get(col): set display_name else set skip=True — used for T2b (plan 01) and now T3A/T3B (plan 03)"

requirements-completed: []

duration: 5min
completed: 2026-05-22
---

# Phase 21 Plan 03: Remove T2b Exercise Assignment — T3A/T3B Skip Summary

**build_prescription() now returns skip:True for T3A/T3B when their exercise columns are blank, using the same skip-or-set pattern as T2b**

## Performance

- **Duration:** ~5 min
- **Started:** 2026-05-22T23:25:00Z
- **Completed:** 2026-05-22T23:30:00Z
- **Tasks:** 1
- **Files modified:** 1

## Accomplishments

- Replaced EXERCISE_DEFAULTS fallback pattern for T3A/T3B with skip-or-set logic
- Blank `exercise_t3a_{lift}` column now produces `t3["t3a"]["skip"] = True`
- Blank `exercise_t3b_{lift}` column now produces `t3["t3b"]["skip"] = True`
- T3A and T3B suppress independently — clearing one does not affect the other
- 246 prescription regression tests pass

## Task Commits

1. **Task 1: Skip T3A/T3B prescription when exercise column is blank** - `e72ba4a` (feat)

## Files Created/Modified

- `api/prescription.py` — T3A/T3B display_name assignment replaced with skip-or-set pattern (~L406-419)

## Decisions Made

None — followed plan as specified. The skip-or-set pattern was already established by plan 21-01 for T2b; this plan applies the identical pattern to T3A/T3B.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

`python` command not found on this system; used `python3` for verification. All checks passed.

## Known Stubs

None.

## Threat Flags

None — no new network endpoints or auth paths introduced.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Backend T3A/T3B skip-when-blank logic is complete
- Plan 21-04 (frontend skip-flag handler for T3A/T3B) can now proceed
- T3A and T3B sections will render normally for blocks with configured exercises; blank columns require frontend handling (Plan 04) to suppress display

---
*Phase: 21-remove-t2b-exercise-assignment*
*Completed: 2026-05-22*
