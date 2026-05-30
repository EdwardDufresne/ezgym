---
phase: 26-workout-notes-session-rpe
plan: "01"
subsystem: backend
tags: [session-rpe, api, validation, sqlite, tdd]
dependency_graph:
  requires: []
  provides:
    - api/schema.sql workouts.session_rpe column
    - WorkoutCreate.session_rpe field with 1-10 validator
    - save_workout INSERT/UPDATE with session_rpe
    - get_block_workouts SELECT includes notes and session_rpe
  affects:
    - POST /api/v1/workouts (accepts session_rpe)
    - GET /api/v1/blocks/{id}/workouts (returns notes, session_rpe)
tech_stack:
  added: []
  patterns:
    - pydantic @field_validator for range-bounded Optional[int]
    - SQLite ALTER TABLE ADD COLUMN migration pattern (same as Phase 20)
    - FastAPI 422 via Pydantic ValidationError
key_files:
  created:
    - api/tests/test_session_rpe.py
  modified:
    - api/schema.sql
    - api/main.py
    - api/workouts.py
decisions:
  - session_rpe stored as nullable INTEGER (NULL when unrated — matches existing workouts)
  - field_validator raises ValueError; FastAPI converts to HTTP 422 automatically
  - notes added to get_block_workouts SELECT (D-03 from CONTEXT.md)
metrics:
  duration: "4m 21s"
  completed: "2026-05-30"
  tasks_completed: 2
  files_modified: 4
---

# Phase 26 Plan 01: Backend session_rpe Persistence Summary

**One-liner:** session_rpe INTEGER column added to workouts table, validated 1–10 via Pydantic @field_validator, persisted through save_workout INSERT/UPDATE, and returned by get_block_workouts SELECT alongside notes.

## Tasks Completed

| Task | Name | Commit | Files |
|------|------|--------|-------|
| RED | Failing tests for session_rpe | a51c528 | api/tests/test_session_rpe.py |
| 1 (GREEN) | DB migration + schema.sql + WorkoutCreate model | b1d4b5b | api/schema.sql, api/main.py |
| 2 | save_workout INSERT/UPDATE + get_block_workouts SELECT | 0705d72 | api/workouts.py, api/main.py, api/tests/test_session_rpe.py |

## What Was Built

### DB Layer (api/schema.sql)
- Added `session_rpe INTEGER` column to `CREATE TABLE IF NOT EXISTS workouts` definition
- Ran `ALTER TABLE workouts ADD COLUMN session_rpe INTEGER` migration on `/home/edward/git_repos/ezgym/data/jt20.db` — existing workouts now have `session_rpe = NULL`, no data loss

### API Model (api/main.py)
- Added `field_validator` to the pydantic import
- Added `session_rpe: Optional[int] = None` field to `WorkoutCreate` after `duration_seconds`
- Added `@field_validator('session_rpe')` classmethod that raises `ValueError` for values outside 1–10; Pydantic converts to HTTP 422

### SELECT Expansion (api/main.py)
- Updated `get_block_workouts()` SELECT from `"SELECT id, week, day, lift, logged_at, duration_seconds"` to include `notes, session_rpe` — fulfills D-03 (notes returned in block workouts list)

### Persistence (api/workouts.py)
- Extracted `session_rpe = payload.get("session_rpe")` after `duration_seconds`
- Updated UPDATE query SET clause: `session_rpe = ?` added between `duration_seconds` and `logged_at`
- Updated INSERT column list and VALUES tuple: `session_rpe` as final column/value

### Tests (api/tests/test_session_rpe.py)
- 18 new tests: 9 unit tests for `WorkoutCreate` model validation, 6 integration tests for POST /api/v1/workouts, 3 integration tests for GET /api/v1/blocks/{id}/workouts
- All 330 tests pass (312 pre-existing + 18 new)

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed test status code assertions for POST /api/v1/blocks and POST /api/v1/workouts**
- **Found during:** GREEN phase test run
- **Issue:** Tests asserted `status_code == 200` for `POST /api/v1/blocks` and `POST /api/v1/workouts`, but both endpoints return HTTP 201 Created
- **Fix:** Changed assertions to `status_code in (200, 201)` to match actual API behavior
- **Files modified:** api/tests/test_session_rpe.py
- **Commit:** 0705d72

## TDD Gate Compliance

| Gate | Status | Commit |
|------|--------|--------|
| RED (failing tests) | PASSED — 18 tests fail before implementation | a51c528 |
| GREEN (passing tests) | PASSED — 18 tests pass after implementation | b1d4b5b, 0705d72 |
| REFACTOR | Not needed — code is clean as-is | — |

## Verification Results

All plan success criteria met:
- `WorkoutCreate(session_rpe=5)` instantiates without error
- `WorkoutCreate(session_rpe=0)` raises `pydantic.ValidationError`
- `WorkoutCreate(session_rpe=11)` raises `pydantic.ValidationError`
- `WorkoutCreate(session_rpe=None)` instantiates without error
- `grep "session_rpe" api/schema.sql` — shows column definition
- `grep "session_rpe" api/workouts.py | wc -l` — returns 5 (exceeds required 3)
- `grep "session_rpe" api/main.py | wc -l` — returns 6 (exceeds required 2)
- Saving workout with `session_rpe=8` and re-fetching returns `session_rpe: 8` (test passes)
- Workouts without `session_rpe` return `session_rpe: null` (test passes)
- `notes` field also returned by `get_block_workouts` (D-03 fulfilled)

## Known Stubs

None — all backend layers are fully implemented. Frontend Plan 026-02 will consume the `session_rpe` and `notes` fields exposed by this plan.

## Threat Flags

No new security surface beyond what the plan's threat model covers:
- T-26-01 mitigated: `@field_validator('session_rpe')` enforces 1–10 or None
- T-26-02 accepted: parameterized queries throughout
- T-26-03 accepted: single-user app, notes displayed only to same user

## Self-Check: PASSED

Files exist:
- FOUND: api/tests/test_session_rpe.py
- FOUND: api/schema.sql (modified)
- FOUND: api/main.py (modified)
- FOUND: api/workouts.py (modified)

Commits exist:
- a51c528: test(26-01): add failing tests for session_rpe field validation and persistence
- b1d4b5b: feat(26-01): add session_rpe field to WorkoutCreate model and schema.sql
- 0705d72: feat(26-01): save_workout and get_block_workouts include session_rpe
