---
phase: 13-mid-program-supplemental-lift-customization
plan: "02"
subsystem: api
tags: [fastapi, sqlite, pydantic, blocks, exercise-columns, t2b, t3c, partial-update]

# Dependency graph
requires:
  - phase: 13-mid-program-supplemental-lift-customization
    plan: "01"
    provides: "8 new exercise columns in db.py/_EXERCISE_COLUMNS and schema.sql"
provides:
  - "create_block() persists 8 new exercise columns (T2b x4 empty-string, T3C x4 NULL)"
  - "restart_block() carries T2b and T3C exercise columns forward from abandoned block"
  - "update_exercises() function with db._EXERCISE_COLUMNS allowlist guard (SQL injection protection)"
  - "BlockCreate Pydantic model with 4 T2b exercise fields (str = empty-string default)"
  - "ExerciseUpdate Pydantic model with all 24 exercise slots as Optional[str] = None"
  - "PUT /api/v1/blocks/{id}/exercises endpoint for mid-block exercise swap (D-21)"
  - "_save_custom_exercises() extended with T2b slots for custom exercise persistence"
  - "T3C custom exercise names persisted to custom_exercises table via PUT endpoint (D-16)"
affects:
  - "13-03 (frontend workout view — PUT endpoint available for T3C 'Save for future' path)"
  - "13-04 (manage-block Edit Exercises collapsible — PUT endpoint wired and ready)"

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Partial-update pattern: ExerciseUpdate all Optional[str] = None; filter None before DB write"
    - "Allowlist guard for dynamic SET clause: {col for col, _ in db._EXERCISE_COLUMNS} before f-string interpolation"
    - "T3C custom exercise persist inline in PUT endpoint (INSERT OR IGNORE pattern from _save_custom_exercises)"
    - "str.removeprefix() to derive tier_key from column name: 'exercise_t3c_squat' → 't3c_squat'"

key-files:
  created: []
  modified:
    - "api/blocks.py — create_block() INSERT extended (+8 cols), restart_block() INSERT extended (+8 cols), update_exercises() added"
    - "api/main.py — BlockCreate +4 T2b fields, ExerciseUpdate model added (24 fields), _save_custom_exercises() +4 T2b slots, update_exercises imported, PUT endpoint added"

key-decisions:
  - "BlockCreate does NOT include T3C fields — T3C is workout-time add-only per D-13"
  - "ExerciseUpdate includes T3C fields — needed for 'Save for future' PUT path (D-16)"
  - "T3C custom exercise persist is inline in put_exercises() (not a second call to _save_custom_exercises) to avoid mismatched body types"
  - "update_exercises() returns get_block(block_id) unchanged when exercises dict is empty or all keys filtered — no-op is safe"
  - "noqa: S608 comment documents that the f-string SET clause is safe (col names come exclusively from allowlist)"

patterns-established:
  - "Dynamic parameterized UPDATE: build SET clause from allowlist-filtered dict keys; noqa: S608 comment required"
  - "T3C persist: iterate exercise_t3c_* keys in updates; strip 'exercise_' prefix for tier_key; INSERT OR IGNORE"

requirements-completed: [D-04, D-06, D-11, D-17, D-21, D-22]

# Metrics
duration: 12min
completed: 2026-05-19
---

# Phase 13 Plan 02: Backend Block/Exercise API Layer Summary

**PUT /api/v1/blocks/{id}/exercises with allowlist-guarded partial UPDATE, ExerciseUpdate model covering all 24 slots, and T3C custom exercise persistence via INSERT OR IGNORE**

## Performance

- **Duration:** ~12 min
- **Started:** 2026-05-19T20:45:00Z
- **Completed:** 2026-05-19T20:57:00Z
- **Tasks:** 2
- **Files modified:** 2

## Accomplishments
- Extended `create_block()` and `restart_block()` in `api/blocks.py` with all 8 new exercise columns — both INSERT statements now include T2b (empty-string default) and T3C (NULL default) columns
- Added `update_exercises()` to `api/blocks.py` with dynamic parameterized SET clause built from `db._EXERCISE_COLUMNS` allowlist — SQL injection via column name is structurally impossible
- Added `ExerciseUpdate` Pydantic model (24 optional fields) and `PUT /api/v1/blocks/{id}/exercises` endpoint to `api/main.py`
- Extended `BlockCreate` with 4 T2b slots and `_save_custom_exercises()` with corresponding T2b entries
- Inline T3C custom exercise persistence in `put_exercises()` ensures "Save for future" path populates future datalist suggestions

## Task Commits

Each task was committed atomically:

1. **Task 1: Extend create_block(), restart_block(), add update_exercises() in blocks.py** - `474406d` (feat)
2. **Task 2: Extend BlockCreate, add ExerciseUpdate model + PUT endpoint in main.py** - `8f60134` (feat)

**Plan metadata:** (committed after SUMMARY creation)

## Files Created/Modified
- `api/blocks.py` — `create_block()` INSERT: +8 columns and +8 `?` placeholders; `restart_block()` INSERT: same +8 columns, values from `old.get()`; `update_exercises()` function appended at end of file
- `api/main.py` — `BlockCreate`: +4 T2b fields (str = ""); `ExerciseUpdate` model: 24 Optional[str] fields; `_save_custom_exercises()`: +4 T2b entries in exercise_fields dict; `update_exercises` added to imports; `PUT /api/v1/blocks/{id}/exercises` endpoint added after `put_t2a_tms()`

## Decisions Made
- T3C fields are in `ExerciseUpdate` but NOT in `BlockCreate` — consistent with D-13 (T3C is in-workout add-only); the PUT endpoint handles T3C updates for the "Save for future" path
- Inline T3C persistence in `put_exercises()` rather than calling `_save_custom_exercises()` — the helper takes a `BlockCreate` body type; reusing it would require type gymnastics; inline loop is cleaner
- `str.removeprefix("exercise_")` used to derive `tier_key` from column name — Python 3.9+ method, matches existing codebase Python version

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered
None

## User Setup Required
None - no external service configuration required. Server restart applies schema migration automatically via `_migrate_exercise_columns()`.

## Next Phase Readiness
- Wave 3 (013-03) can proceed: `PUT /api/v1/blocks/{id}/exercises` endpoint is live; `get_exercise_options` already returns T2b/T3C keys from prescription.py (completed in 013-01)
- Wave 4 (013-04) Manage Block "Edit Exercises" collapsible calls the same PUT endpoint
- Both `create_block()` and `restart_block()` correctly persist all 24 exercise columns

## Self-Check: PASSED
- FOUND: api/blocks.py (modified)
- FOUND: api/main.py (modified)
- FOUND: commit 474406d (task 1)
- FOUND: commit 8f60134 (task 2)

---
*Phase: 13-mid-program-supplemental-lift-customization*
*Completed: 2026-05-19*
