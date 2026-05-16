---
phase: 01-prescription-engine
plan: "04"
subsystem: backend-api
tags: [fastapi, sqlite, workouts, rep-maxes, prescription-endpoint, block-transition]
dependency_graph:
  requires: [01-01, 01-02, 01-03]
  provides: [workout-persistence, rep-max-tracking, prescription-endpoint, t2a-weights-endpoint, block2-transition]
  affects: [01-05, phase-02]
tech_stack:
  added: []
  patterns: [single-transaction-multi-table-insert, is-alltime-flip, optional-query-param-block-context, atomic-block-transition]
key_files:
  created:
    - api/workouts.py
  modified:
    - api/main.py
    - api/blocks.py
decisions:
  - "Prescription endpoint defaults to current active block; optional ?block_id=N honors historical-prescription lookups (RESEARCH.md A3)"
  - "block1_target in Block 2 prescription reads from same block's Block 1 rep_maxes (no parent_run_id set at transition yet)"
  - "transition_to_block_2 helper placed in blocks.py for clean separation; main.py calls it and catches ValueError -> 409"
  - "update_rep_maxes only records a block PR if weight >= existing block best (prevents noise from reps at same weight)"
  - "rep_maxes overwrite on workout re-save: DELETE existing rep_maxes WHERE workout_id before re-inserting (prevents double-counting)"
metrics:
  duration_minutes: 4
  completed_date: "2026-05-16"
  tasks_completed: 2
  files_created: 1
  files_modified: 2
---

# Phase 01 Plan 04: Data-Facing Endpoints Summary

**One-liner:** Prescription, T2a-weights, workout-logging, and atomic Block 1→2 transition endpoints backed by a new workouts.py data-access module with single-transaction multi-table inserts and is_alltime-flip rep-max tracking.

## What Was Built

The final API surface for Phase 1: four endpoints that wire the pure prescription layer (plan 02) and block lifecycle layer (plan 03) into user-facing routes. A new `workouts.py` module handles all workout and rep-max persistence.

### Files Created

| File | Purpose |
|------|---------|
| `api/workouts.py` | Workout persistence and rep-max data-access: save_workout, update_rep_maxes, get_alltime_rm, get_block_rm (333 lines) |

### Files Modified

| File | Changes |
|------|---------|
| `api/main.py` | Added WorkoutCreate and Block2Transition Pydantic models; four new routes (GET prescription, GET t2a-weights, POST workouts, PUT transition-to-block-2); imports from workouts.py and prescription.py |
| `api/blocks.py` | Added transition_to_block_2() helper for atomic block_number/current_week/T2a TM update |

## Verification Results

All verification checks passed via FastAPI TestClient:

- `GET /api/v1/prescription/3/1` returns 200 with `t1`, `t2a`, `t3a`, `t3b` sections; `t1.find_rm = 6`
- `GET /api/v1/prescription/13/1` returns 422 (week out-of-range, T-1-07 mitigated)
- `GET /api/v1/prescription/1/5` returns 422 (day out-of-range, T-1-07 mitigated)
- `GET /api/v1/blocks/{id}/t2a-weights` returns 200 with `week` and `weights` dict covering all four exercises
- `POST /api/v1/workouts` returns 201 with `workout_id` and `new_prs` list (squat 10RM=300 registered as all-time PR)
- `PUT /api/v1/blocks/{id}/transition-to-block-2` returns 200 with `block.block_number=2`, `block.current_week=7`, and `week7_prescription.t1.drop_set_basis="rm"` (PROG-09 automatic via T1_TABLE[7])
- Re-running transition-to-block-2 returns 409 (T-1-08 mitigated)

## Decisions Made

1. **Prescription endpoint block context**: Defaults to `get_current_block()`, accepts optional `?block_id=N` query parameter. This satisfies RESEARCH.md Assumption A3 while leaving room for future historical-prescription lookups without a breaking change.

2. **block1_target resolution at transition**: At the moment of Block 1→2 transition, the block hasn't yet tracked a `parent_run_id`. The week 7 prescription's `block1_target` is sourced from `get_block_rm(conn, block_id, lift, find_rm)` — rep_maxes logged during Block 1 already live on the same `block_id`. This is correct because Block 1 and Block 2 share a block row (the transition updates the same row, not a new one).

3. **Block PR threshold**: `update_rep_maxes` only inserts a rep_max row if the new weight is >= the current block best. Equal weights count as a block PR (first time logging that weight), which is intentionally permissive — the frontend will surface it.

4. **rep_maxes cleanup on re-save**: When a workout is overwritten (workout_id present in payload), existing rep_maxes rows for that workout_id are deleted before re-inserting, preventing double-counting of PRs on the same workout.

5. **transition_to_block_2 in blocks.py**: The multi-field atomic UPDATE fits naturally alongside other block mutation functions. The endpoint handler catches `ValueError("already block 2")` and returns HTTP 409 (T-1-08).

## Commits

| Task | Commit | Description |
|------|--------|-------------|
| Task 1 | dfaaf31 | feat(01-04): add workout persistence and rep-max data-access layer |
| Task 2 | 1623476 | feat(01-04): wire prescription, t2a-weights, workouts, and Block 2 transition endpoints |

## Deviations from Plan

None — plan executed exactly as written.

## Known Stubs

None — all four endpoints return real data from SQLite. No hardcoded placeholders or TODO markers.

## Threat Flags

No new threat surface beyond what is declared in the plan's threat model:
- T-1-06 mitigated: all SQL in workouts.py uses `?` parameterized placeholders
- T-1-07 mitigated: prescription endpoint validates week in [1,12] and day in [1,4]; returns 422 on out-of-range
- T-1-08 mitigated: transition_to_block_2 guards block_number==1; returns 409 if already Block 2
- T-1-09 accepted: workout overwrite path trusts user input per CONTEXT.md Decision 2

## Self-Check: PASSED

| Item | Expected | Found |
|------|----------|-------|
| api/workouts.py exists | yes | yes (dfaaf31) |
| api/workouts.py >= 90 lines | yes | 333 lines |
| api/main.py modified | yes | yes (1623476) |
| api/blocks.py modified | yes | yes (1623476) |
| Commits exist | dfaaf31, 1623476 | confirmed in git log |
| GET prescription 200 | yes | passed |
| GET prescription 422 out-of-range | yes | passed |
| GET t2a-weights 200 | yes | passed |
| POST workouts 201+new_prs | yes | passed |
| PUT transition-to-block-2 200 | yes | passed |
| transition block_number=2 current_week=7 | yes | confirmed |
| week7_prescription drop_set_basis=rm | yes | confirmed |
| 409 on re-transition | yes | confirmed |
