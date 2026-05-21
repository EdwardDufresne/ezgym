---
phase: 20-workout-timer
plan: "01"
subsystem: api
tags: [fastapi, sqlite, pydantic, pytest, migration]

# Dependency graph
requires: []
provides:
  - "duration_seconds INTEGER column on workouts table (fresh and migrated DBs)"
  - "_migrate_workouts_columns() additive migration in db.py"
  - "WorkoutCreate.duration_seconds Optional[int] field in POST /api/v1/workouts"
  - "duration_seconds included in GET /api/v1/blocks/{id}/workouts response"
  - "PATCH /api/v1/workouts/{id}/duration endpoint (204 / 404)"
affects: [20-02, 20-03]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "_migrate_workouts_columns pattern: single-column additive migration with try/except sqlite3.OperationalError"
    - "PATCH endpoint with 404 guard via SELECT id before UPDATE, try/finally conn.close()"
    - "Response(status_code=204) for no-content PATCH responses"

key-files:
  created: []
  modified:
    - api/schema.sql
    - api/db.py
    - api/main.py
    - api/workouts.py
    - api/tests/test_endpoints.py

key-decisions:
  - "duration_seconds is nullable INTEGER (NULL = no duration recorded, per D-11)"
  - "Migration uses ALTER TABLE ... ADD COLUMN with OperationalError catch for idempotency"
  - "PATCH returns 204 No Content (no body needed)"
  - "All SQL uses ? parameterized binding — no user input interpolated into SQL (T-20-02)"

patterns-established:
  - "_migrate_workouts_columns: template for future single-column workouts migrations"
  - "PATCH endpoint with 404 guard: SELECT id WHERE id=? before UPDATE pattern"

requirements-completed: [D-10, D-11, D-12, D-13]

# Metrics
duration: 4min
completed: 2026-05-21
---

# Phase 20 Plan 01: Workout Timer Backend Summary

**Nullable `duration_seconds` column added to workouts table with additive migration, persisted through POST /api/v1/workouts, returned in GET block workouts, and editable via new PATCH /api/v1/workouts/{id}/duration endpoint**

## Performance

- **Duration:** ~4 min
- **Started:** 2026-05-21T19:01:32Z
- **Completed:** 2026-05-21T19:05:02Z
- **Tasks:** 3 (TDD: 6 commits — 3 RED + 3 GREEN)
- **Files modified:** 5

## Accomplishments
- Fresh and pre-existing databases both get a nullable `duration_seconds INTEGER` column via schema change + idempotent `ALTER TABLE` migration
- `POST /api/v1/workouts` accepts optional `duration_seconds` (None by default) and persists it on both INSERT and UPDATE (overwrite) paths
- `GET /api/v1/blocks/{id}/workouts` now returns `duration_seconds` per workout entry (null for old workouts without it)
- New `PATCH /api/v1/workouts/{id}/duration` endpoint: updates duration on an existing workout (204), returns 404 with "workout not found" for unknown ids
- All 312 tests pass (233 prescription + 79 endpoint tests including 10 new ones)

## Task Commits

Each task was committed atomically with RED then GREEN phases:

1. **Task 1 RED: Schema + migration tests** - `20b773d` (test)
2. **Task 1 GREEN: schema.sql + db.py migration** - `879628d` (feat)
3. **Task 2 RED: Persistence + GET response tests** - `273d3e7` (test)
4. **Task 2 GREEN: WorkoutCreate field + save_workout + get_block_workouts** - `706e9f4` (feat)
5. **Task 3 RED: PATCH endpoint tests** - `b086fe5` (test)
6. **Task 3 GREEN: WorkoutDurationUpdate model + patch_workout_duration** - `f19864d` (feat)

## Files Created/Modified
- `api/schema.sql` - Added `duration_seconds INTEGER` (nullable) to workouts CREATE TABLE
- `api/db.py` - Added `_migrate_workouts_columns()` function and call from `init_db()`
- `api/main.py` - Added `duration_seconds` to `WorkoutCreate`, updated `get_block_workouts` SELECT, imported `Response`, added `WorkoutDurationUpdate` model and `patch_workout_duration` endpoint
- `api/workouts.py` - Added `duration_seconds` to `save_workout` INSERT column list, values tuple, and UPDATE SET clause
- `api/tests/test_endpoints.py` - Added `TestDurationSecondsSchema` (4 tests), `TestDurationSecondsPersistence` (3 tests), `TestPatchWorkoutDuration` (3 tests)

## Decisions Made
- `duration_seconds` is nullable with no default (NULL = no duration, per D-11) — not 0, because 0 would be ambiguous
- Migration uses the established `_migrate_exercise_columns` pattern exactly: single try/except sqlite3.OperationalError per column
- PATCH endpoint follows the `put_set` endpoint pattern: open conn, try/finally close, 404 guard before UPDATE, return Response(status_code=204)

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Backend persistence layer fully implemented for workout duration
- Plan 02 (frontend timer UI) can now POST `duration_seconds` with workout payloads
- Plan 03 (Block History inline edit) can now call `PATCH /api/v1/workouts/{id}/duration`

## Known Stubs

None - all endpoints are fully wired with real DB persistence.

## Threat Flags

No new threat surface beyond what was documented in the plan's threat model (T-20-01 through T-20-SC). Parameterized queries used throughout; id typed as int (FastAPI 422 on non-int).

## Self-Check: PASSED

- `api/schema.sql` contains `duration_seconds INTEGER` - confirmed
- `api/db.py` contains `def _migrate_workouts_columns(` - confirmed
- `api/main.py` contains `class WorkoutDurationUpdate` and `def patch_workout_duration(` - confirmed
- `api/workouts.py` references `duration_seconds` in INSERT and UPDATE paths - confirmed
- `api/tests/test_endpoints.py` contains all three test classes - confirmed
- Commits 20b773d, 879628d, 273d3e7, 706e9f4, b086fe5, f19864d all exist in git log

---
*Phase: 20-workout-timer*
*Completed: 2026-05-21*
