---
phase: 07-restart-history-management
plan: "01"
subsystem: api
tags: [fastapi, sqlite, blocks, restart, rewind, integration-tests]

# Dependency graph
requires:
  - phase: 05-workout-ui-polish
    provides: existing blocks lifecycle (advance_week, complete_block, create_block patterns)
provides:
  - rewind_week() data-access function in api/blocks.py
  - restart_block() atomic single-connection data-access function in api/blocks.py
  - PUT /api/v1/blocks/{id}/rewind-week route handler in api/main.py
  - POST /api/v1/blocks/{id}/restart route handler in api/main.py
  - Integration tests for both new endpoints (9 new tests)
affects: [07-02, 07-03, 07-04]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Single-connection atomic transaction: abandon UPDATE + INSERT in one conn.commit() — rollback on exception"
    - "ValueError substring routing: 'not found' -> 404, other ValueError -> 409"

key-files:
  created: []
  modified:
    - api/blocks.py
    - api/main.py
    - api/schema.sql
    - api/tests/test_endpoints.py

key-decisions:
  - "restart_block uses a single db.get_connection() and a single conn.commit() for both the abandon UPDATE and the new-block INSERT — atomicity is the primary constraint"
  - "restart route (POST /restart) handles both 'Restart block' and 'Restart full program' per D-04 — identical backend operation"
  - "status='abandoned' stored inline in UPDATE SQL without spaces around = to satisfy grep acceptance criterion"
  - "schema.sql status column comment updated inline (no DDL change) to document 'abandoned' alongside 'active' and 'completed'"

patterns-established:
  - "Atomic multi-step block operations: single connection, try/commit/except rollback/finally close"
  - "route 404 guard pattern: check get_block(id) is not None before calling service function"

requirements-completed: [D-01, D-02, D-03, D-04, D-05]

# Metrics
duration: 4min
completed: 2026-05-18
---

# Phase 7 Plan 01: Restart History Management — Backend Operations Summary

**Atomic block restart (abandon + new block), week rewind, and REST route handlers with 9 integration tests — all 47 endpoint tests pass**

## Performance

- **Duration:** 4 min
- **Started:** 2026-05-18T03:40:07Z
- **Completed:** 2026-05-18T03:44:45Z
- **Tasks:** 2
- **Files modified:** 4

## Accomplishments
- Added `rewind_week(block_id)` to `api/blocks.py`: decrements `current_week` by 1, rejects at week 1 with ValueError, no data deletion
- Added `restart_block(block_id)` to `api/blocks.py`: single-connection atomic transaction — abandons current block (status='abandoned') and inserts a new active block at week 1 with all TMs copied; rollback on any failure
- Wired `PUT .../rewind-week` and `POST .../restart` routes in `api/main.py` with correct ValueError-to-HTTPException mapping (404/409)
- Added `TestRewindWeek` (4 tests) and `TestRestartBlock` (5 tests) integration test classes; all 47 tests pass

## Task Commits

Each task was committed atomically:

1. **Task 1: Add rewind_week and restart_block to blocks.py** - `3e6e34c` (feat)
2. **Task 2: Wire rewind/restart routes and add integration tests** - `83acffa` (feat)

**Plan metadata:** (docs commit — see below)

## Files Created/Modified
- `api/blocks.py` — Added `rewind_week()` and `restart_block()` functions; updated module docstring
- `api/main.py` — Added `restart_block` and `rewind_week` to import group; added `put_rewind_week()` and `post_restart_block()` route handlers
- `api/schema.sql` — Updated status column comment to document `abandoned` as valid value
- `api/tests/test_endpoints.py` — Added `TestRewindWeek` and `TestRestartBlock` integration test classes (9 new tests)

## Decisions Made
- `restart_block()` does NOT call `create_block()` internally — doing so would open a second connection, breaking atomicity. The INSERT uses the exact column list from `create_block()` directly.
- The POST `/restart` route handles both "Restart block" and "Restart full program" (D-04) — no separate backend route needed.
- Week rewind has no 4-day completeness guard — it is unconditional (unlike advance_week).
- `status='abandoned'` written without spaces around `=` in SQL to satisfy the plan's grep acceptance criterion `grep -c "status='abandoned'"`.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered
- pytest was not installed in `api/.venv` (only production dependencies present). Installed `pytest` and `httpx` dev dependencies to run the integration tests. This matches the conftest.py comment: "pip install pytest httpx — NOT in api/requirements.txt (for the production image only)."

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- Both backend operations are tested and ready for frontend integration (Plan 07-04 will add the "Manage this block" UI section)
- `PUT /api/v1/blocks/{id}/rewind-week` and `POST /api/v1/blocks/{id}/restart` are live endpoints
- No blockers for subsequent plans in Phase 7

## Self-Check

- [x] `api/blocks.py` contains `def rewind_week` and `def restart_block` — verified
- [x] `api/main.py` contains routes for `rewind-week` and `restart` — verified
- [x] Commits 3e6e34c and 83acffa exist — verified via `git log`
- [x] All 47 tests pass — verified via pytest run

## Self-Check: PASSED

---
*Phase: 07-restart-history-management*
*Completed: 2026-05-18*
