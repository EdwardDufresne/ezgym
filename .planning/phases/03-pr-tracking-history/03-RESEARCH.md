# Phase 3: PR Tracking & History — Research

**Date:** 2026-05-16
**Phase:** 3 — PR Tracking & History
**Status:** Complete (inline — researcher subagent unavailable)

---

## What already exists (Phase 1 built)

Phase 1 built far more of Phase 3's backend than the roadmap implies. The planner must not re-implement these.

### rep_maxes table (schema.sql)

```
rep_maxes(id, block_id, lift, reps, weight, logged_at, workout_id, is_alltime)
```

Indexes: `idx_rep_maxes_lift_reps(lift, reps, is_alltime)`, `idx_rep_maxes_block(block_id, lift, reps)`.

### workouts.py — fully implemented PR logic

- `update_rep_maxes(conn, workout_id, block_id, lift, t1_sets)` — already called from `save_workout()` inside the SQLite transaction. Evaluates `rm_attempt` sets for {1,2,3,4,5,6,8,10}RM, inserts block PRs, sets/clears `is_alltime`. Returns `[{lift, reps, weight, is_alltime}]`.
- `get_alltime_rm(conn, lift, reps)` — queries `is_alltime=1`, returns float or None.
- `get_block_rm(conn, block_id, lift, reps)` — block-level best, returns float or None.
- `save_workout()` returns `{"workout_id": int, "new_prs": list[dict]}`.

### main.py — PR enrichment already wired

- `POST /api/v1/workouts` already returns `new_prs` (flat list with `is_alltime` flag).
- `GET /api/v1/prescription/{week}/{day}` already populates `rx["t1"]["all_time_rm"]` and `rx["t1"]["block1_target"]` (week ≥ 7 + parent_run_id).
- `PUT /api/v1/blocks/{id}/transition-to-block-2` also returns `week7_prescription` with both fields.

---

## What needs to be built

### Backend gaps

#### 1. Split POST /workouts response (D-04)

Current: `{"workout_id": int, "new_prs": [{lift, reps, weight, is_alltime}]}`  
Required: `{"workout_id": int, "new_alltime_prs": [...], "new_block_prs": [...]}`

**Approach:** In `workouts.py`, split the returned list in `save_workout()` by `is_alltime`:

```python
new_alltime_prs = [p for p in new_prs if p["is_alltime"]]
new_block_prs   = [p for p in new_prs if not p["is_alltime"]]
return {"workout_id": workout_id, "new_alltime_prs": new_alltime_prs, "new_block_prs": new_block_prs}
```

The `post_workouts` handler in `main.py` passes through the dict directly — no handler change needed if `save_workout()` return shape changes. But `update_rep_maxes()` must also include a `logged_at` and `date` field in its return for the PR celebration modal to show dates. Currently it doesn't.

#### 2. GET /api/v1/rep-maxes/{lift} (API-13)

Returns all-time best for each rep target for one lift — up to 8 rows (1/2/3/4/5/6/8/10RM). Add to `main.py`.

Query pattern:
```sql
SELECT rm.reps, rm.weight, rm.logged_at, b.block_number
FROM rep_maxes rm
JOIN blocks b ON b.id = rm.block_id
WHERE rm.lift = ? AND rm.is_alltime = 1
ORDER BY rm.reps ASC
```

Returns `{"lift": str, "records": [{reps, weight, date, block_number}]}`. Missing rep targets return no row (frontend fills "—"). Validate `lift` against allowed values: squat, bench, deadlift, ohp.

#### 3. GET /api/v1/rep-maxes/{lift}/block/{block_id} (API-14)

Best per rep target within a specific block. Same structure but filtered by `block_id`.

```sql
SELECT reps, MAX(weight) as weight, MAX(logged_at) as logged_at
FROM rep_maxes
WHERE lift = ? AND block_id = ?
GROUP BY reps
ORDER BY reps ASC
```

#### 4. GET /api/v1/blocks (new, no API number — needed for block history)

Returns all blocks, newest first, with starting TMs + final 1RMs per lift for completed blocks. The block history screen needs: block_number, started_at, completed_at, starting TMs (from blocks table), and final 1RMs (best `is_alltime=0, block_id=id` from rep_maxes for 1RM per lift).

**Approach:** Query blocks table for all records, then for each completed block query rep_maxes for 1RM best per lift.

```sql
SELECT * FROM blocks ORDER BY id DESC
```

For 1RM per lift per block:
```sql
SELECT lift, MAX(weight) as weight
FROM rep_maxes
WHERE block_id = ? AND reps = 1
GROUP BY lift
```

Response shape per block card:
```json
{
  "id": 1,
  "block_number": 1,
  "started_at": "2026-04-01T...",
  "completed_at": "2026-06-30T...",
  "status": "completed",
  "starting_tms": {"squat": 275, "bench": 185, "deadlift": 315, "ohp": 135},
  "final_1rms": {"squat": 295, "bench": 200, "deadlift": 330, "ohp": 150}
}
```

#### 5. GET /api/v1/blocks/{id}/summary (new, for block summary screen)

Returns full block summary data:
- Block metadata (id, block_number, started_at, completed_at, current_week, status)
- T1 progression: starting TMs, week-6 1RM per lift, week-12 1RM per lift
- T2a progression: starting weights (from blocks.t2a_tm_* fields × week 1 percentage), current/final weights (last t2a_set row per exercise)
- RM performance log: all rep_max rows for this block ordered by logged_at

**T1 progression approach:** Week 6 1RM = best `rep_maxes` record for `reps=1` logged in weeks 1–6; week 12 1RM = best for weeks 7–12. Since `rep_maxes` doesn't store `week`, derive from `logged_at` and `blocks.started_at` — but this is fragile. Better: join rep_maxes → workouts to get `week`.

```sql
SELECT rm.lift, rm.weight, rm.logged_at, w.week
FROM rep_maxes rm
JOIN workouts w ON w.id = rm.workout_id
WHERE rm.block_id = ? AND rm.reps = 1
ORDER BY w.week, rm.weight DESC
```

**T2a progression approach:** Starting weight = `t2a_tm_* × week1_percentage` (from prescription module). Current/final = latest `t2a_sets` weight per exercise for this block.

```sql
SELECT exercise, MAX(weight) as final_weight
FROM t2a_sets
WHERE workout_id IN (SELECT id FROM workouts WHERE block_id = ?)
GROUP BY exercise
```

---

### Frontend gaps

Phase 2 builds `frontend/index.html`. Phase 3 extends it directly (D-05). Assume Phase 2 screen switching uses `data-view` or `id`-based show/hide (e.g., `#view-home`, `#view-workout` pattern). Phase 3 adds:

#### Home screen modifications
- Add `#btn-view-progress` button (accent `#3b82f6`) below day buttons.
- Conditionally hide: check `GET /api/v1/blocks/current` response — if 404, set `display: none`.
- This button already fires on page load (same call Phase 2 uses for current block display).

#### Workout screen T1 RM section modifications
- After `GET /api/v1/prescription/{week}/{day}`, render `rx.t1.all_time_rm` as reference line.
- Show Block 1 target line when `rx.t1.block1_target` is non-null AND `week >= 7 && week <= 11`.
- Both elements inserted between the "Find your NRM today" heading and the weight/reps inputs.

#### PR celebration modal
- Currently Phase 2 has `PR-07` scaffold. Phase 3 wires it to `new_alltime_prs` / `new_block_prs` from POST /workouts response.
- Modal renders: heading "New PRs!", list of PR lines, dismiss button "Nice work" → home screen.

#### New screens (inline in index.html)
- `#view-pr-board` — lift tabs, static table, populated from API-13
- `#view-block-summary` — T1/T2a progression tables, loaded from blocks/{id}/summary
- `#view-block-history` — card list, loaded from GET /api/v1/blocks

---

## Integration Map

| Phase 3 feature | Reads from | Writes to | Approach |
|-----------------|------------|-----------|----------|
| PR detection (already done) | t1_sets | rep_maxes | workouts.update_rep_maxes() |
| POST /workouts response split | new_prs list | response JSON | Split in save_workout() return |
| PR board | API-13 | — | New GET endpoint + frontend table |
| All-time RM reference | prescription endpoint | — | Already wired in Phase 1 |
| Block 1 target-to-beat | prescription endpoint | — | Already wired in Phase 1 |
| Block summary | new blocks/{id}/summary | — | New endpoint |
| Block history | new GET /api/v1/blocks | — | New endpoint |
| PR celebration modal | new_alltime_prs, new_block_prs | — | Extend Phase 2 scaffold |

---

## Key Risks & Pitfalls

### Risk 1: POST /workouts response shape change

`save_workout()` currently returns `{"workout_id": int, "new_prs": list}`. Changing to `new_alltime_prs` + `new_block_prs` breaks any test fixtures that assert on `new_prs`. Phase 1 has 213 tests — find and update all `new_prs` assertions.

Files to check: `api/tests/` — grep for `new_prs`.

### Risk 2: T1 progression — week join

rep_maxes has no `week` column. To derive week-6 vs week-12 1RMs, join through workouts table. The query is straightforward but requires the planner to specify the join path: `rep_maxes.workout_id → workouts.id → workouts.week`.

### Risk 3: Phase 2 screen architecture unknown

Phase 3 adds screens to an index.html built by Phase 2. Phase 2 plans don't exist yet, so Phase 3 must document the integration contract rather than assume specific IDs. Recommendation: Phase 3 uses the same `show(viewId)` function convention Phase 2 establishes. If the function name differs, Phase 3 reads Phase 2 source to match it.

### Risk 4: Block 1 target-to-beat condition (D-06 / UI-SPEC)

Context D-06 says "Block 2 weeks 7–11" and "not shown week 12". The prescription endpoint already sets `block1_target` for `week >= 7` but doesn't filter out week 12. Frontend must apply the `week <= 11` filter. The prescription endpoint's `block1_target` can be non-null at week 12 — frontend hides the element regardless.

### Risk 5: GET /api/v1/blocks list endpoint naming

No API number is assigned for "list all blocks". The requirements only specify API-13 and API-14 for rep-maxes. The block history screen (PR-08) implicitly requires a blocks list. Use `GET /api/v1/blocks` — consistent with REST convention and non-conflicting (existing routes are `/blocks/current` and `/blocks/{id}`).

---

## Validation Architecture

Tests needed for Phase 3:
- `test_post_workouts_new_prs_split` — verify response contains `new_alltime_prs` + `new_block_prs`, not `new_prs`
- `test_get_rep_maxes_by_lift` — all-time records returned correctly; missing rep targets absent from response
- `test_get_rep_maxes_by_lift_and_block` — block-scoped records
- `test_get_blocks_list` — returns all blocks newest-first with `starting_tms` and `final_1rms`
- `test_get_blocks_summary` — T1 progression correct for both in-progress and completed blocks
- Frontend: no unit tests (vanilla JS) — acceptance criteria are behavioral assertions

---

## RESEARCH COMPLETE

Summary:
- Phase 1 already built the core PR detection and most prescription enrichment
- Phase 3 backend work is: response shape change on POST /workouts + 4 new endpoints (API-13, API-14, blocks list, block summary)
- Phase 3 frontend work is: 3 new screens + 2 existing screen modifications + PR modal wiring
- Suggested plan split: Plan 1 (backend), Plan 2 (frontend modifications + modal), Plan 3 (new screens)
