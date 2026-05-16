---
phase: 01-prescription-engine
plan: "03"
subsystem: backend-api
tags: [fastapi, sqlite, blocks, lifecycle, endpoints]
dependency_graph:
  requires: [01-01]
  provides: [block-lifecycle-api, block-data-access]
  affects: [01-02, 01-04, 01-05]
tech_stack:
  added: []
  patterns: [per-request-sqlite-connection, pydantic-gt0-validation, derived-completed-days]
key_files:
  created:
    - api/blocks.py
  modified:
    - api/main.py
decisions:
  - "get_completed_days derives logged days via SELECT DISTINCT from workouts — never stored as a counter"
  - "advance_week raises ValueError (not HTTPException) — endpoint layer maps to HTTP 409; data layer stays HTTP-free"
  - "BlockCreate and T2aTmUpdate use Field(gt=0) for structural TM bounds — distinct from permissive RM weight validation"
  - "/blocks/current registered before /blocks/{id} to prevent 'current' being parsed as int path param"
  - "complete_block sets both status='completed' and completed_at for dual-field redundancy; get_current_block filters on status='active'"
metrics:
  duration_minutes: 3
  completed_date: "2026-05-16"
  tasks_completed: 2
  files_created: 1
  files_modified: 1
---

# Phase 01 Plan 03: Block Lifecycle API Summary

**One-liner:** Block CRUD and lifecycle endpoints (create/fetch/advance-week/complete/update-T2a-TMs) backed by a parameterized SQLite data-access layer with a server-side 4-day week advancement guard.

## What Was Built

The block management backbone for Phase 1: six API endpoints covering the full block lifecycle (API-02/03/04/06/07/09), a dedicated `blocks.py` data-access module with per-request SQLite connections and parameterized queries throughout, and Pydantic request models with `gt=0` TM field validation.

### Files Created

| File | Purpose |
|------|---------|
| `api/blocks.py` | Block lifecycle data-access: create_block, get_block, get_current_block, get_completed_days, advance_week, complete_block, update_t2a_tms, row_to_dict |

### Files Modified

| File | Changes |
|------|---------|
| `api/main.py` | Added BlockCreate and T2aTmUpdate Pydantic models; six block routes (POST /blocks, GET /blocks/current, GET /blocks/{id}, PUT /advance-week, PUT /complete, PUT /t2a-tms); imports from blocks.py |

## Verification Results

All verification checks passed:

- `POST /api/v1/blocks` returns 201 with week=1, block_number=1, status=active, ISO started_at
- `GET /api/v1/blocks/current` returns active block with `completed_days=[]` when no workouts logged
- `GET /api/v1/blocks/{id}` returns 200 for existing block, 404 for non-existent
- `PUT /api/v1/blocks/{id}/advance-week` returns 409 when fewer than 4 days logged
- `PUT /api/v1/blocks/{id}/complete` returns block with status='completed' and completed_at set
- `POST /api/v1/blocks` with negative TM returns 422 (Pydantic gt=0 guard)
- `GET /api/v1/blocks/current` returns 404 with detail="no active block" after all blocks completed
- `/blocks/current` route index (6) precedes `/blocks/{id}` route index (7) — correct ordering
- `blocks.py` is 255 lines (min 90 required)
- All SQL uses `?` parameterized placeholders (T-1-11)

## Decisions Made

1. **Data layer raises ValueError, not HTTPException**: `advance_week` and `get_block` (when not found) raise `ValueError`. The FastAPI endpoint handler catches it and converts to HTTPException. This keeps the data-access layer free of HTTP concerns and independently testable.

2. **get_completed_days is derived, never stored**: Days logged for the week are always computed via `SELECT DISTINCT day FROM workouts WHERE block_id=? AND week=?`. This is the RESEARCH.md Days-Logged Tracking pattern — derived from source-of-truth data, not a counter that could drift.

3. **Dual-field block completion**: `complete_block` sets both `status='completed'` and `completed_at=now`. `get_current_block` filters on `status='active' ORDER BY id DESC LIMIT 1` (T-1-14). This ensures stale completed blocks are never returned even if `completed_at` is somehow null.

4. **Route registration order explicit**: `/blocks/current` is registered first in `main.py` with a comment documenting why. This prevents FastAPI from matching `"current"` as an integer path parameter and returning 422.

5. **`model_dump()` over `.dict()`**: Used Pydantic v2 `model_dump()` instead of deprecated `.dict()` to convert BlockCreate to a plain dict for `create_block()`.

## Commits

| Task | Commit | Description |
|------|--------|-------------|
| Task 1 | 398f1b4 | feat(01-03): add block data-access layer |
| Task 2 | 600f9bf | feat(01-03): wire six block endpoints into FastAPI |

## Deviations from Plan

None — plan executed exactly as written.

## Known Stubs

None — all implemented functionality is wired and functional. All six endpoints return real data from SQLite.

## Threat Flags

No new threat surface beyond what is declared in the plan's threat model:
- T-1-11 mitigated: all SQL in blocks.py uses `?` parameterized placeholders
- T-1-12 mitigated: BlockCreate and T2aTmUpdate have `Field(gt=0)` on all TM fields
- T-1-13 mitigated: advance_week counts DISTINCT logged days; raises ValueError(<4) → HTTP 409
- T-1-14 mitigated: get_current_block uses `status='active' ORDER BY id DESC LIMIT 1`

## Self-Check: PASSED

| Item | Expected | Found |
|------|----------|-------|
| api/blocks.py exists | yes | yes (398f1b4) |
| api/main.py modified | yes | yes (600f9bf) |
| api/blocks.py >= 90 lines | yes | 255 lines |
| Commits exist | 398f1b4, 600f9bf | confirmed in git log |
| All 6 endpoints respond | yes | all assertions passed |
