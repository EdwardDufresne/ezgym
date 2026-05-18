---
spike: "005"
name: force-advance-api
type: standard
validates: "Given fewer than 4 days logged for the current week, when PUT /advance-week?force=true is called, then current_week increments without a 409 — while the standard guard still fires without the flag"
verdict: VALIDATED
related: ["004-advance-week-auto-modal"]
tags: [backend, api, week-advance, force]
---

# Spike 005: Force Advance Week API

## What This Validates

Given a block with fewer than 4 days logged for the current week, when the user intentionally wants to skip a day and advance anyway, then `PUT /api/v1/blocks/{id}/advance-week?force=true` advances the week without the 409 guard — while the standard call (no flag) continues to enforce the 4-day requirement.

## Research

The existing `advance_week(block_id)` in `blocks.py` raises `ValueError("week not complete")` when `completed_days < 4`. This maps to HTTP 409 in the endpoint.

**Approach: `force` query param** — cleanest for a REST endpoint. Alternatives considered:

| Approach | Pros | Cons |
|----------|------|------|
| `?force=true` query param | Simple, explicit in URL, easy to document | None meaningful |
| Separate `/advance-week-force` endpoint | Cleaner routing | Duplicates logic |
| Request body `{"force": true}` | Works for POST, not PUT semantics | Awkward for a state-change toggle |

Chosen: `?force=true` query param on the existing endpoint.

## How to Run

```bash
cd /home/edward/git_repos/ezgym
python3 -m pytest api/tests/test_endpoints.py -k "advance_week" -v
```

## What to Expect

```
PASSED  test_advance_week_returns_409_when_no_days_logged
PASSED  test_advance_week_force_bypasses_guard
PASSED  test_advance_week_without_force_still_requires_4_days
```

## Investigation Trail

### Iteration 1 — Implementation

Modified two files:

**`api/blocks.py`** — `advance_week(block_id, force=False)`:
- Added `force: bool = False` parameter
- Changed guard to `if not force and len(completed_days) < 4`

**`api/main.py`** — `put_advance_week(id, force=False)`:
- Added `force: bool = False` FastAPI query parameter
- Passes `force=force` to `advance_week()`

FastAPI automatically parses `?force=true` as a Python `bool` via Pydantic — no additional handling needed.

Added 2 new tests to `api/tests/test_endpoints.py`:
- `test_advance_week_force_bypasses_guard` — 0 days logged, force=true → 200 + current_week=2
- `test_advance_week_without_force_still_requires_4_days` — 2 days logged, no force → 409

## Results

VALIDATED ✓ — 69/69 tests pass including 3 advance-week tests. The `?force=true` param cleanly bypasses the guard while the standard path remains protected. Implementation is minimal (4-line change across 2 files).
