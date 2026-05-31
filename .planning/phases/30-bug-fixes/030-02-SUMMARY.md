---
phase: 30-bug-fixes
plan: "02"
subsystem: api
tags: [pydantic, fastapi, validation, t1-tms]

# Dependency graph
requires:
  - phase: 30-bug-fixes
    provides: bug fix foundation for phase 30
provides:
  - T1TmUpdate Pydantic model with int-typed TM fields
  - API boundary rejects fractional T1 TM values (422)
affects: [settings-ux, tms-endpoint]

# Tech tracking
tech-stack:
  added: []
  patterns: ["int = Field(gt=0) for T1 TM fields — consistent with BlockCreate and BlockRestart"]

key-files:
  created: []
  modified:
    - api/main.py

key-decisions:
  - "T1 TM fields use int (not float) — T1 training maxes are always whole numbers (plates to nearest 5 lbs)"
  - "T2aTmUpdate float fields unchanged — dumbbell/BSS weights can legitimately be fractional"

patterns-established:
  - "T1 TM fields: int = Field(gt=0) across BlockCreate, BlockRestart, and T1TmUpdate"
  - "T2a TM fields: float = Field(gt=0) — fractional weights permitted for dumbbell movements"

requirements-completed: [BUG-030-02]

# Metrics
duration: 3min
completed: 2026-05-31
---

# Phase 30 Plan 02: T1TmUpdate Float-to-Int Fix Summary

**T1TmUpdate Pydantic model corrected to int fields, enforcing integer-only T1 training maxes at the API boundary with 422 rejection of fractional values**

## Performance

- **Duration:** 3 min
- **Started:** 2026-05-31T01:57:00Z
- **Completed:** 2026-05-31T01:59:57Z
- **Tasks:** 1
- **Files modified:** 1

## Accomplishments
- Changed all four T1TmUpdate TM fields (tm_squat, tm_bench, tm_deadlift, tm_ohp) from `float` to `int`
- API boundary now rejects fractional T1 TM values (e.g., 227.5) with HTTP 422
- T1TmUpdate is now consistent with BlockCreate and BlockRestart which already used `int = Field(gt=0)`

## Task Commits

Each task was committed atomically:

1. **Task 1: Change T1TmUpdate TM fields from float to int** - `ed142b6` (fix)

**Plan metadata:** (docs commit below)

## Files Created/Modified
- `api/main.py` - T1TmUpdate class: tm_squat/tm_bench/tm_deadlift/tm_ohp changed from float to int

## Decisions Made
- T2aTmUpdate float fields left unchanged — T2a TMs cover dumbbell and BSS movements where fractional weights (e.g., 42.5 lbs) are legitimate

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered
None

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- T1TmUpdate API boundary is now type-safe; PUT /api/v1/blocks/{id}/tms rejects floats
- No follow-on work needed for this fix

---
*Phase: 30-bug-fixes*
*Completed: 2026-05-31*
