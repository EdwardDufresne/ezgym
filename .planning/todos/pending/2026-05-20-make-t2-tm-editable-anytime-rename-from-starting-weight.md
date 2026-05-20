---
created: 2026-05-20T00:00:00.000Z
title: Make T2 TM editable at any time + rename from "Starting Weight" to "T2 TM"
area: ui
files:
  - frontend/index.html
  - api/main.py
  - api/blocks.py
---

## Problem

T2a training maxes are currently only editable at block creation and via the post-week-6
transition prompt (`transition_to_block_2`). There is no way to update them mid-block if
the user discovers the starting weight was wrong. They should be editable at any point and
apply forward to all remaining workouts (same behaviour as T1 TMs already have).

The label "T2 Starting Weights" is also misleading once a block is underway — it's a
training max, not a one-time starting value.

## Solution

**1. Rename everywhere:**
- `frontend/index.html` line 1194: `"T2 Starting Weights"` → `"T2 TM"`
- `frontend/index.html` line 1333: `<h3>T2 Starting Weights</h3>` → `<h3>T2 TM</h3>`
- `frontend/index.html` line 1438 column header: `"Starting Weight"` → `"TM"`
- Any other "T2 Starting Weight" / "starting weight" label in the T2 context

**2. Expose T2 TM edit UI in Settings (active block section):**
- As part of the View Progress → Settings refactor (see todo
  `2026-05-20-view-progress-read-only-settings-refactor.md`), add a "T2 TM" group
  to the Settings active-block section alongside or just below the T1 TM inputs
- Pre-populate from `appState.block.t2a_tm_rdl` / `t2a_tm_bss` / `t2a_tm_db_bench` / `t2a_tm_db_ohp`
- Save button calls existing `PUT /api/v1/blocks/{id}/t2a-tms` endpoint (`put_t2a_tms` in
  `api/main.py` line 444) with `T2aTmUpdate` body — backend already supports this
- On success: update `appState.block` with response; show toast "T2 TM updated"
- Changes apply to all future prescription lookups because `build_prescription()` reads
  TMs from the live block row at request time

**3. Keep week-6 update prompt:**
- The `transition_to_block_2` / post-week-6 reminder flow should still fire — it prompts
  the user to re-test and update, which is correct program behaviour
- The prompt text can stay as-is or be updated to say "Update T2 TM" instead of
  "Update Starting Weights"

## Backend notes
- `PUT /api/v1/blocks/{id}/t2a-tms` (`put_t2a_tms`) already exists and calls
  `update_t2a_tms()` in `blocks.py` line 478 — no backend changes needed
- `T2aTmUpdate` model in `main.py` line 120 validates all four fields as `float gt=0`
- Frontend `putT2aTMs(blockId, payload)` helper already exists (line 1813) — wire it
  to the new Settings form
