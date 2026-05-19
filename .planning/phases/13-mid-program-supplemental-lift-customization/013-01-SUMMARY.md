---
phase: 13-mid-program-supplemental-lift-customization
plan: "01"
subsystem: database, api
tags: [sqlite, prescription, t2b, t3c, exercise-columns, migration]

# Dependency graph
requires: []
provides:
  - "8 new exercise columns in blocks table (T2b x4 empty-string default, T3C x4 NULL default)"
  - "T2B_TABLE dict with 12-week find_rm schedule (rest weeks 6/11 return None)"
  - "EXERCISE_OPTIONS and EXERCISE_DEFAULTS extended for T2b and T3C slots"
  - "build_prescription() returns 't2b' and 't3c_exercise' keys in all responses"
  - "schema.sql updated for fresh DB creation with all 24 exercise columns"
affects:
  - "13-02 (blocks.py/main.py — needs columns in create_block/restart_block INSERT lists)"
  - "13-03 (frontend — needs t2b and t3c_exercise keys from prescription endpoint)"
  - "13-04 (manage-block Edit Exercises — needs all 24 columns in blocks table)"

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "T2B_TABLE follows T1_TABLE structure but with find_rm-only keys (no TM, no drop sets)"
    - "T3C slots in EXERCISE_OPTIONS use empty lists; EXERCISE_DEFAULTS guards against empty lists with 'if v'"
    - "build_prescription() T2b block: None find_rm => skip payload, else find_rm + exercise + display_name"
    - "T3C lookup: block.get(exercise_t3c_{lift}) returns None when column is SQL NULL"

key-files:
  created: []
  modified:
    - "api/db.py — _EXERCISE_COLUMNS extended with 8 new tuples (T2b x4, T3C x4)"
    - "api/schema.sql — CREATE TABLE blocks extended with 8 new columns matching db.py defaults"
    - "api/prescription.py — T2B_TABLE added, EXERCISE_OPTIONS/DEFAULTS extended, build_prescription() extended"

key-decisions:
  - "T2b columns default to empty string (not NULL) — user must set exercise at block creation; empty string is valid and does not block workout start"
  - "T3C columns default to NULL — absent until user explicitly adds in-workout (D-13)"
  - "EXERCISE_DEFAULTS computation guarded with 'if v' to skip T3C empty-list slots rather than raising KeyError"
  - "T2b prescription has find_rm key only (no drop_set keys) — working sets are 3 sets at RM weight, no TM or percentage needed"
  - "T3C prescription reuses T3_TABLE via existing get_t3_prescription() — no new prescription table"

patterns-established:
  - "Prescription table pattern: T2B_TABLE follows T1_TABLE dict[int, dict] structure"
  - "Rest-week guard: if find_rm is None: return {'skip': True}"
  - "EXERCISE_OPTIONS empty-list guard: EXERCISE_DEFAULTS uses 'if v' comprehension filter"

requirements-completed: [D-01, D-02, D-03, D-04, D-05, D-06, D-09, D-12, D-14, D-17]

# Metrics
duration: 18min
completed: 2026-05-19
---

# Phase 13 Plan 01: Supplemental Lift DB + Prescription Foundation Summary

**T2B_TABLE with 12-week find_rm schedule, 8 new exercise columns (T2b/T3C), and build_prescription() extended to return t2b and t3c_exercise keys in all responses**

## Performance

- **Duration:** ~18 min
- **Started:** 2026-05-19T20:27:00Z
- **Completed:** 2026-05-19T20:45:41Z
- **Tasks:** 2
- **Files modified:** 3

## Accomplishments
- Extended `_EXERCISE_COLUMNS` list in `api/db.py` with 8 new tuples; `_migrate_exercise_columns()` loop handles migration automatically on next server startup
- Synced `api/schema.sql` CREATE TABLE blocks with the same 8 columns for fresh DB creation
- Added `T2B_TABLE` to `api/prescription.py` with correct 12-week find_rm progression (15, 12, 10, 8, 6, rest, 12, 10, 8, 6, rest, 1RM)
- Extended `EXERCISE_OPTIONS` with 4 T2b curated-alternatives slots and 4 T3C empty-list slots
- Fixed `EXERCISE_DEFAULTS` to use `if v` guard (prevents KeyError on T3C empty lists)
- Extended `build_prescription()` to return `"t2b"` and `"t3c_exercise"` keys in all responses

## Task Commits

Each task was committed atomically:

1. **Task 1: Extend _EXERCISE_COLUMNS and schema.sql with 8 new columns** - `032a57e` (feat)
2. **Task 2: Add T2B_TABLE and extend EXERCISE_OPTIONS/DEFAULTS and build_prescription()** - `54af7d2` (feat)

## Files Created/Modified
- `api/db.py` - _EXERCISE_COLUMNS extended: 4 T2b tuples (DEFAULT '') + 4 T3C tuples (DEFAULT NULL); total 24 tuples
- `api/schema.sql` - CREATE TABLE blocks: 8 new columns added matching db.py (T2b NOT NULL DEFAULT '', T3C NULL)
- `api/prescription.py` - T2B_TABLE added after T2A_TABLE; EXERCISE_OPTIONS/DEFAULTS extended; build_prescription() returns t2b + t3c_exercise

## Decisions Made
- T2b columns default to empty string per D-06 (user sets exercise at block creation; empty string acceptable for workout start)
- T3C columns default to NULL per D-13/D-17 (added in-workout only; NULL distinguishes "not configured" from "empty")
- EXERCISE_DEFAULTS uses `if v` guard — T3C slots excluded from defaults (no sensible default exists for user-entered exercises)
- T2B_TABLE has only `find_rm` key — no TM, no drop-set percentage keys per D-04 (working sets are at RM weight)
- T3C prescription reuses T3_TABLE via existing `get_t3_prescription()` — no new T3C_TABLE needed per D-14

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered
None

## User Setup Required
None - no external service configuration required. Existing blocks gain the 8 new columns automatically on next server restart via `_migrate_exercise_columns()`.

## Next Phase Readiness
- Wave 2 (013-02) can now proceed: `create_block()` and `restart_block()` in `blocks.py` need the 8 new columns added to their explicit INSERT lists
- Wave 3+ frontend work can use the `t2b` and `t3c_exercise` keys from the prescription endpoint
- `GET /api/v1/prescription/{week}/{day}` already returns correct data; no endpoint registration change needed (function is pure)

## Self-Check: PASSED
- FOUND: api/db.py
- FOUND: api/schema.sql
- FOUND: api/prescription.py
- FOUND: commit 032a57e (task 1)
- FOUND: commit 54af7d2 (task 2)

---
*Phase: 13-mid-program-supplemental-lift-customization*
*Completed: 2026-05-19*
