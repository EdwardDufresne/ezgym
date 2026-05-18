---
phase: 07-restart-history-management
plan: "02"
subsystem: api
tags: [fastapi, sqlite, workouts, rep-maxes, pr-recalculation, integration-tests]

# Dependency graph
requires:
  - phase: 07-restart-history-management
    plan: "01"
    provides: rewind_week, restart_block patterns (single-connection transaction, ValueError routing)
provides:
  - get_workout_sets() — returns workout metadata + t1/t2a/t3 sets for Workout Detail view
  - _recalculate_rep_maxes(conn, block_id, lift, reps) — full delete+rescan PR rebuild (caller's conn)
  - _refresh_alltime(conn, lift, reps) — re-derives is_alltime when all-time holder removed
  - update_set(set_type, set_id, weight, reps_actual) — updates set row; triggers PR recalc if t1
  - delete_set(set_type, set_id) — deletes set row; triggers PR recalc if t1 (pre-delete capture)
  - delete_workout(workout_id) — deletes workout+children; recalculates PRs per reps target
  - GET /api/v1/workouts/{id}/sets — read endpoint for Workout Detail view
  - PUT /api/v1/sets/{type}/{id} — set edit endpoint with VALID_SET_TYPES allowlist
  - DELETE /api/v1/sets/{type}/{id} — set delete endpoint with VALID_SET_TYPES allowlist
  - DELETE /api/v1/workouts/{id} — workout delete endpoint
  - SetUpdate Pydantic model (weight: float Field(gt=0), reps_actual: int Field(gt=0))
  - 18 new integration tests covering PR recalculation, 422 invalid type, 404 not-found
affects: [07-03, 07-04]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Full delete+rescan PR recalculation: DELETE rep_maxes for block+lift+reps, re-derive from surviving t1_sets, re-insert with is_alltime correctly computed"
    - "Caller-owned connection for in-transaction helpers: _recalculate_rep_maxes(conn, ...) uses conn.execute() only, never commits or closes"
    - "Read-before-delete: SELECT set row to capture reps_actual/workout_id BEFORE DELETE in delete_set"
    - "VALID_SET_TYPES allowlist at both route and data layer: double validation gate for dynamic table names"
    - "FK-safe workout delete: _recalculate_rep_maxes clears rep_maxes FK references before deleting workouts row"

key-files:
  created: []
  modified:
    - api/workouts.py
    - api/main.py
    - api/tests/test_endpoints.py

key-decisions:
  - "delete_workout calls _recalculate_rep_maxes BEFORE deleting the workouts row — rep_maxes has an FK to workouts(id), so recalculation must clear those references first"
  - "_refresh_alltime is a sub-function of _recalculate_rep_maxes: when no surviving t1_set exists for a block+lift+reps, re-derives is_alltime across remaining blocks rather than leaving stale flags"
  - "VALID_SET_TYPES defined independently at both layers (workouts.py dict, main.py set) — data layer maps to table names, route layer validates path param"

patterns-established:
  - "Full-rescan PR rebuild: always DELETE+re-derive (never incremental delta) for correctness on both edit and delete paths"
  - "In-transaction recalculation: helper accepts caller's conn, caller owns single commit"

requirements-completed: [D-06, D-07, D-11, D-12, D-13]

# Metrics
duration: 4min
completed: 2026-05-18
---

# Phase 7 Plan 02: Set/Workout History Management API

**Full delete+rescan PR recalculation on caller's connection, per-set edit/delete endpoints with VALID_SET_TYPES allowlist, Workout Detail fetch endpoint, and 18 integration tests — all 65 tests pass**

## Performance

- **Duration:** 4 min
- **Started:** 2026-05-18T03:47:23Z
- **Completed:** 2026-05-18T03:52:05Z
- **Tasks:** 2
- **Files modified:** 3

## Accomplishments
- Added `VALID_SET_TYPES = {'t1': 't1_sets', 't2a': 't2a_sets', 't3': 't3_sets'}` at module level in workouts.py — all dynamic table names come only from this dict, never raw user input (T-07-04)
- Added `get_workout_sets(workout_id)`: returns workout metadata (week, day, lift, logged_at) + all three set tiers ordered by set_number/id for the Workout Detail view (D-07)
- Added `_recalculate_rep_maxes(conn, block_id, lift, reps)`: full delete+rescan pattern — deletes rep_maxes for block+lift+reps, re-queries surviving t1_sets rm_attempt rows, re-inserts one row with is_alltime correctly computed (D-11, D-13)
- Added `_refresh_alltime(conn, lift, reps)`: sub-function called when no surviving t1_sets exist for a block — re-derives is_alltime across remaining rep_maxes rows for that lift+reps across all blocks
- Added `update_set(set_type, set_id, weight, reps_actual)`: validates set_type via allowlist, updates row, triggers _recalculate_rep_maxes if t1 (D-12), commits once
- Added `delete_set(set_type, set_id)`: reads reps_actual from set row BEFORE DELETE (Pitfall 6 mitigated), triggers _recalculate_rep_maxes if t1 (D-13), commits once
- Added `delete_workout(workout_id)`: collects distinct reps_actual targets BEFORE deleting child sets, calls _recalculate_rep_maxes per reps target, clears FK references before deleting workouts row
- Wired four route handlers in main.py: GET sets, PUT set, DELETE set, DELETE workout — all with ValueError→HTTPException mapping and VALID_SET_TYPES allowlist at route level (422)
- Added SetUpdate Pydantic model (weight: float Field(gt=0), reps_actual: int Field(gt=0)) — T-07-05 mitigation
- Added 18 new integration tests across 4 test classes; all 65 endpoint tests pass

## Task Commits

1. **Task 1: Add set/workout history management functions to workouts.py** - `3ca5639` (feat)
2. **Task 2: Wire set/workout routes and add integration tests** - `3d601ea` (feat)

**Plan metadata:** (docs commit — see below)

## Files Created/Modified
- `api/workouts.py` — Added VALID_SET_TYPES, get_workout_sets, _recalculate_rep_maxes, _refresh_alltime, update_set, delete_set, delete_workout
- `api/main.py` — Added VALID_SET_TYPES set, SetUpdate model, extended workouts import group, wired 4 new route handlers
- `api/tests/test_endpoints.py` — Added TestGetWorkoutSets, TestUpdateSet, TestDeleteSet, TestDeleteWorkout test classes (18 new tests)

## Decisions Made
- `delete_workout` calls `_recalculate_rep_maxes` **before** deleting the workouts row — SQLite foreign key constraint: `rep_maxes.workout_id REFERENCES workouts(id)`. Recalculation deletes the rep_maxes row for this workout and re-inserts with the surviving workout's id, clearing the FK reference before the workouts DELETE.
- Added a `_refresh_alltime` sub-function separate from `_recalculate_rep_maxes` — when no surviving t1_sets exist for a block+lift+reps, the all-time flag must be re-derived from other blocks. This is distinct from the main recalculation path and calling it separately keeps the code clear.
- `VALID_SET_TYPES` defined at both layers with different shapes: workouts.py uses a dict (maps to table names for SQL), main.py uses a set (validates path param before calling workouts layer) — defense in depth for T-07-04.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed FK constraint error in delete_workout**
- **Found during:** Task 2 (integration tests — TestDeleteWorkout::test_delete_workout_returns_200_deleted_true)
- **Issue:** `sqlite3.IntegrityError: FOREIGN KEY constraint failed` — the workouts row was being deleted before rep_maxes rows referencing it were cleared. `_recalculate_rep_maxes` deletes the old rep_maxes row and re-inserts with a different workout_id (the surviving max), but it must run before the workouts DELETE.
- **Fix:** Reordered delete_workout to: (1) delete child sets, (2) call _recalculate_rep_maxes per reps target (clears FK refs), (3) delete any remaining rep_maxes via workout_id safety guard, (4) delete the workouts row.
- **Files modified:** api/workouts.py
- **Verification:** All 65 tests pass including TestDeleteWorkout; no FK constraint errors
- **Committed in:** 3d601ea (Task 2 commit — fix was part of the implementation iteration)

---

**Total deviations:** 1 auto-fixed (Rule 1 — bug)
**Impact on plan:** Auto-fix was necessary for correctness. The plan's ordering didn't account for the FK from rep_maxes to workouts. No scope creep.

## Issues Encountered
None beyond the FK constraint fixed above.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- All four history management endpoints are live and tested
- Workout Detail view (Plan 03) can consume GET /workouts/{id}/sets for its set list and title
- PR recalculation is fully correct: edit and delete both produce accurate rep_maxes state
- No blockers for subsequent plans in Phase 7

## Self-Check

- [x] api/workouts.py contains `VALID_SET_TYPES`, `get_workout_sets`, `_recalculate_rep_maxes`, `update_set`, `delete_set`, `delete_workout` — verified
- [x] api/main.py contains routes for `workouts/{id}/sets`, `sets/{type}/{id}` (PUT, DELETE), `workouts/{id}` (DELETE) — verified
- [x] api/main.py contains `class SetUpdate(BaseModel)` with `weight` and `reps_actual` — verified
- [x] Commits 3ca5639 and 3d601ea exist — verified via `git log`
- [x] All 65 tests pass — verified via pytest run

## Self-Check: PASSED

---
*Phase: 07-restart-history-management*
*Completed: 2026-05-18*
