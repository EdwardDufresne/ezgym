# Phase 13: Supplemental Lift Customization - Context

**Gathered:** 2026-05-19
**Status:** Ready for planning

<domain>
## Phase Boundary

Add T2b (second secondary lift) and T3C (optional third accessory slot) to the workout system, plus mid-block exercise swapping via the Manage Block screen.

Specifically:
- **T2b**: New lift category per training day with RM-find + 3 AMRAP working sets structure. 4 slots (one per day). Free-form work-up section with star-toggle RM row, identical to T1 UI pattern. No TM needed.
- **T3C**: Optional third T3 slot per day. User adds it inline during the workout via "+ Add T3C" button. Uses same MRS prescription as T3A/T3B. Can be saved for future workouts or used once.
- **Mid-block exercise swapping**: All exercise slots (T1, T2a, T2b, T3A, T3B, T3C) can be changed on a live block via a new "Edit Exercises" collapsible section in the Manage Block screen.

Out of scope for Phase 13: additional DB history screen changes, PR board changes (beyond whatever T2b RM tracking provides automatically), T2a TM prescription changes.

</domain>

<decisions>
## Implementation Decisions

### T2b — Prescription Structure
- **D-01:** T2b is fully in scope for Phase 13.
- **D-02:** Week-by-week RM targets: `[15, 12, 10, 8, 6, null, 12, 10, 8, 6, null, 1]` (index 1–12; nulls = rest weeks 6 and 11; week 12 = 1RM test).
- **D-03:** After finding the RM weight for the week's target rep count, user does **3 AMRAP working sets at that same RM weight** (no percentage calculation, no TM).
- **D-04:** No user-set Training Max for T2b — weights are fully free-form. No `t2b_tm_*` columns needed.
- **D-05:** Week 6 = T2b rest (suppress T2b section entirely). Week 11 = T2b rest. Week 12 = T2b 1RM test (work-up section with "1RM TEST" pill; no working sets section).

### T2b — Slots and Workout Placement
- **D-06:** 4 T2b slots — one per training day: squat, bench, deadlift, OHP.
- **D-07:** Workout section order: T1 work-up → T1 drop sets → T2a → **T2b** → T3 (T3A, T3B, T3C optional).
- **D-08:** T2b section title: "T2b — Work Up to NRM" (matches T1 pattern; "1RM TEST" pill on week 12).

### T2b — Work-Up UI
- **D-09:** T2b uses the **same free-form work-up section as T1**: no pre-filled rows, user adds sets manually, one star (★) toggle per row identifies the RM attempt. Reuse the `#section-work-up` pattern wholesale.
- **D-10:** After the user stars their RM row, 3 working-set rows appear (pre-filled with the RM weight; no drop-set percentage calculation — working sets = RM weight).
- **D-11:** Delete confirmation modal required (same centered modal pattern as T1).
- **D-12:** `set_type`: non-starred work-up rows → `'work_up'`; starred row → `'rm_attempt'`; working sets → `'working_set'`. These already exist in the allowlist.

### T3C — Optional Third Accessory Slot
- **D-13:** T3C is **optional per day** — does not appear unless the user explicitly adds it.
- **D-14:** T3C uses the **same MRS prescription structure** as T3A/T3B (week-by-week rep target table, same set count).
- **D-15:** Triggered by a **"+ Add T3C"** button at the bottom of the T3 section in the active workout.
- **D-16:** Tapping "+ Add T3C" shows a prompt: exercise name input, then "Save for all future [Day] workouts? Yes / Just this once."
  - "Just this once" → sets logged to this workout; T3C not persisted to the block record.
  - "Save for future workouts" → exercise name saved to the block (`exercise_t3c_{day}` column); T3C appears automatically in all future workouts for that day.
- **D-17:** T3C exercise slot names: `t3c_squat`, `t3c_bench`, `t3c_deadlift`, `t3c_ohp` (mirrors T3A/T3B naming).

### Mid-Block Exercise Swap — UI
- **D-18:** Exercise customization for a live block lives in the **Manage Block screen** (not Settings, not Home screen).
- **D-19:** UI: collapsible **"Edit Exercises"** section in Manage Block, containing all exercise slots (T1 ×4, T2a ×4, T2b ×4, T3A ×4, T3B ×4, T3C ×4 where configured) as text inputs with datalist autocompletion.
- **D-20:** Save via **"Save exercises"** button — no confirmation modal. Show a success toast on save.
- **D-21:** Backend: a new `PUT /api/v1/blocks/{id}/exercises` endpoint updates the exercise columns on the block row.

### Mid-Block Exercise Swap — History Behavior
- **D-22:** Swap is **forward-only** — sets already logged under the old exercise name are not touched.
- **D-23:** Block summary screen requires **no changes** — it shows whatever exercise name was recorded per set.

### Claude's Discretion
- **T2b PR tracking**: The existing `update_rep_maxes()` in `workouts.py` filters on `set_type == 'rm_attempt'` — T2b RM sets will be captured automatically under the exercise name. Planner should verify this is the desired behavior (T2b PRs appear on PR board under the T2b exercise name).
- **T2b exercise defaults**: No default exercises specified for T2b slots. Planner should decide whether to use empty strings with a placeholder or require the user to set them before the workout is accessible.
- **T3C block creation form**: Whether to expose T3C slots in the block creation "Customize Exercises" form (for users who know upfront what T3C they want) or require in-workout add only. Planner can decide based on form complexity.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### T1 Work-Up Flow (T2b UI reuses this pattern)
- `.claude/skills/spike-findings-ezgym/references/t1-work-up-flow.md` — Full implementation blueprint for the work-up section (star toggle, confirmation modal, set_type values, drop-section linkage). T2b reuses this UI verbatim except working sets are at RM weight, not a percentage.

### Backend Prescription & Schema
- `api/prescription.py` — T2B_TABLE needs to be added (analogous to T1_TABLE). Week 6 and 11 `find_rm: None` pattern already established. `build_prescription()` must be extended for T2b.
- `api/blocks.py` — `create_block()` and `restart_block()` need T2b exercise columns added. New `update_exercises()` function needed for the mid-block swap endpoint.
- `api/db.py` — `EXERCISE_COLUMNS` list needs `exercise_t2b_*` (×4) and `exercise_t3c_*` (×4) columns added. Schema migration via `ALTER TABLE IF NOT EXISTS` pattern already in place.
- `api/workouts.py` — `update_rep_maxes()` filters on `set_type == 'rm_attempt'`; verify T2b RM sets are captured. `VALID_SET_TYPES` allowlist check for any new set_type values.

### Exercise Options
- `api/main.py` — `GET /api/v1/exercise-options` endpoint returns options per slot; extend for T2b and T3C slots.

### T3 Prescription
- `requirements.md` §"T3 prescription by week" — Week-by-week rep target table for T3 MRS structure; T3C follows this same table.

### Frontend Patterns
- `frontend/index.html` — `renderT3Section()` (~line 2720), `makeSetRow()`, `makeAddSetRow()`, `applyGhostRepBehavior()` are all reusable. The `#customize-exercises` collapsible (line 1190) is the pattern for "Edit Exercises" in Manage Block.

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- **Work-up section pattern** (`#section-work-up`, `renderWorkUpSection()`, `makeWorkUpRow()`): T2b reuses this entirely. Change section ID, title, and drop-section linkage (T2b has no drop section — working sets appear instead).
- **`makeAddSetRow()`**: Already exists for the T3 "Add set" button. T3C "+ Add T3C" button is a different affordance (adds a whole sub-block, not just a row) but can borrow the button style.
- **`showConfirmModal()`**: Centered confirmation modal already built for T1 row deletion. T2b row deletion reuses it.
- **`EXERCISE_DEFAULTS` dict** (`prescription.py` ~line 165): T2b and T3C defaults need to be added.
- **`EXERCISE_SLOT_LABELS` dict** (`index.html` ~line 2209): T2b and T3C slot labels need to be added.
- **`loadExerciseOptions()` / `#exercise-selects-container`**: Datalist-backed input pattern for the Manage Block "Edit Exercises" section.

### Established Patterns
- **Schema migration**: `db.py` uses `ALTER TABLE blocks ADD COLUMN IF NOT EXISTS` via the `EXERCISE_COLUMNS` list. Adding new T2b/T3C columns follows this exact pattern — no migration script, just extend the list.
- **Block restart carries exercises**: `blocks.py` `restart_block()` copies all exercise columns from the old block. Must include T2b and T3C columns.
- **`exercise_t*` column naming**: `exercise_{slot}_{day}` — T2b follows `exercise_t2b_{day}`, T3C follows `exercise_t3c_{day}`.
- **`set_type` values**: `'work_up'`, `'rm_attempt'`, `'working_set'`, `'t2a'`, `'t3a'`, `'t3b'` already exist. T2b working sets need a clear `set_type`; `'working_set'` may already cover this or `'t2b'` may be needed. Planner should check `VALID_SET_TYPES`.

### Integration Points
- **Manage Block screen** (`view-progress` in HTML): Add "Edit Exercises" collapsible section here. The screen already has the TM display and the Advance Week / Restart Block buttons.
- **`build_prescription()` response shape** (`prescription.py`): Must add `t2b` key to the returned dict alongside `t1`, `t2a`, `t3a`, `t3b`. Frontend checks this key to render the T2b section.
- **Block creation form** (`#form-create-block`): T2b exercise slots should be added to the "Customize Exercises" collapsible at creation time.
- **Draft recovery**: Active workout draft in localStorage includes T3A/T3B section state. T2b and T3C sections need to be included in draft snapshot/restore logic.

</code_context>

<specifics>
## Specific Ideas

- T2b section header mirrors T1: "T2b — Work Up to NRM" where N is the week's target rep count. Week 12 shows "1RM TEST" pill.
- "+ Add T3C" button appears at the bottom of the T3 section in the active workout. After tapping, user names the exercise (with datalist), then sees "Save for future [Squat Day / Bench Day / ...] workouts? Yes / Just this once."
- "Edit Exercises" in Manage Block is a collapsible (same `<details>` pattern as existing "Customize Exercises" at block creation). Grouped by day for clarity.
- No TM columns for T2b — working set weight = RM weight (frontend sets this directly after star toggle, no backend calculation).

</specifics>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope.

</deferred>

---

*Phase: 013-supplemental-lift-customization*
*Context gathered: 2026-05-19*
