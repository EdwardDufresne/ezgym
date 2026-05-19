# Phase 13: Mid-Program Supplemental Lift Customization — Research

**Researched:** 2026-05-19
**Domain:** Vanilla JS SPA + FastAPI + SQLite — workout section rendering, prescription engine, block schema, draft persistence
**Confidence:** HIGH

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

- **D-01:** T2b is fully in scope for Phase 13.
- **D-02:** T2b week-by-week RM targets: `[15, 12, 10, 8, 6, null, 12, 10, 8, 6, null, 1]` (index 1–12; nulls = rest weeks 6 and 11; week 12 = 1RM test).
- **D-03:** After finding the RM weight, user does 3 AMRAP working sets at that same RM weight (no percentage calculation, no TM).
- **D-04:** No T2b Training Max — weights fully free-form. No `t2b_tm_*` columns needed.
- **D-05:** Week 6 = T2b rest (suppress section entirely). Week 11 = T2b rest. Week 12 = T2b 1RM test (work-up section with "1RM TEST" pill; no working sets section).
- **D-06:** 4 T2b slots — one per training day: squat, bench, deadlift, OHP.
- **D-07:** Workout section order: T1 work-up → T1 drop sets → T2a → T2b → T3 (T3A, T3B, T3C optional).
- **D-08:** T2b section title: "T2b — Work Up to NRM" (matches T1 pattern; "1RM TEST" pill on week 12).
- **D-09:** T2b uses the same free-form work-up section as T1; reuse `#section-work-up` pattern wholesale.
- **D-10:** After star, 3 working-set rows appear pre-filled at RM weight (no drop-set percentage calculation).
- **D-11:** Delete confirmation modal required (same centered modal pattern as T1).
- **D-12:** set_type: non-starred work-up rows → `'work_up'`; starred row → `'rm_attempt'`; working sets → `'working_set'`. These already exist in the allowlist.
- **D-13:** T3C is optional per day — does not appear unless user explicitly adds it.
- **D-14:** T3C uses the same MRS prescription structure as T3A/T3B (week-by-week rep target table, same set count).
- **D-15:** Triggered by a "+ Add T3C" button at the bottom of the T3 section in the active workout.
- **D-16:** Tapping "+ Add T3C" shows a prompt: exercise name input, then "Save for all future [Day] workouts? Yes / Just this once." — "Just this once" logs sets without persisting to block; "Save for future" persists exercise name to block record.
- **D-17:** T3C exercise slot names: `t3c_squat`, `t3c_bench`, `t3c_deadlift`, `t3c_ohp`.
- **D-18:** Exercise customization for a live block lives in the Manage Block screen (not Settings, not Home screen).
- **D-19:** UI: collapsible "Edit Exercises" section in Manage Block, containing all exercise slots as text inputs with datalist autocompletion.
- **D-20:** Save via "Save exercises" button — no confirmation modal. Show a success toast on save.
- **D-21:** Backend: a new `PUT /api/v1/blocks/{id}/exercises` endpoint updates the exercise columns on the block row.
- **D-22:** Swap is forward-only — sets already logged under the old exercise name are not touched.
- **D-23:** Block summary screen requires no changes.

### Claude's Discretion

- T2b PR tracking: `update_rep_maxes()` filters on `set_type == 'rm_attempt'` — T2b RM sets will be captured automatically under the exercise name. Planner should verify this is the desired behavior.
- T2b exercise defaults: No default exercises specified. Planner should decide whether to use empty strings with placeholder or require user to set them before workout access.
- T3C block creation form: Whether to expose T3C slots in the "Customize Exercises" collapsible at block creation. UI-SPEC says no (T3C is workout-time add-only per D-13).

### Deferred Ideas (OUT OF SCOPE)

None — discussion stayed within phase scope.
</user_constraints>

---

## Summary

Phase 13 adds T2b and T3C to the workout system and adds mid-block exercise swapping. All three features have clear implementation patterns in the existing codebase. T2b reuses `makeWorkUpRow()`/`renderWorkUpSection()` verbatim from the T1 work-up flow — the only behavioral difference is that the linked secondary section renders 3 working sets at RM weight instead of percentage-calculated drop sets. T3C adds an inline modal-driven sub-block within the existing T3 section, with two persistence paths (ephemeral vs. saved-to-block). The "Edit Exercises" Manage Block feature replicates the existing `#customize-exercises` collapsible exactly, backed by a new `PUT /api/v1/blocks/{id}/exercises` endpoint.

The highest-complexity implementation tasks are (1) the `workUpSets`-analogue module-level state variable for T2b (since `workUpSets` is a module-level JS variable, T2b needs its own `t2bWorkUpSets` variable), (2) extending the `sectionOrder` array in `markSectionComplete` to include `section-t2b` and `section-t2b-working`, (3) wiring T2b and T3C sets into the save-workout payload assembler, and (4) extending `create_block()` and `restart_block()` in `blocks.py` to include the 8 new exercise columns without breaking the existing explicit INSERT column list.

**Primary recommendation:** Implement in four sequential waves: (1) DB schema + backend data layer (prescription table, columns, `blocks.py`, new endpoint), (2) backend API surface (prescription endpoint extension, exercise-options extension, new exercises endpoint), (3) frontend workout view (T2b section, T3C button and modal), (4) Manage Block "Edit Exercises" collapsible + block creation form T2b slots.

---

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| T2b prescription table | API/Backend (`prescription.py`) | — | All program constants live in prescription.py per existing pattern; no DB storage |
| T2b workout section rendering | Browser/Client (`index.html`) | — | Vanilla JS SPA renders all sections client-side from prescription response |
| T2b state (work-up sets) | Browser/Client (module-level JS var) | Draft (localStorage) | Mirrors `workUpSets` pattern; persisted via `saveDraft()` |
| T2b PR tracking | API/Backend (`workouts.py`) | — | `update_rep_maxes()` filters `rm_attempt` set_type; T2b RM sets land in `t1_sets` table |
| T3C prescription | API/Backend (`prescription.py`) | — | Reuses `get_t3_prescription()` / T3_TABLE — no new table needed |
| T3C inline rendering | Browser/Client | Draft (localStorage) | Ephemeral or persistent path determined by user modal choice |
| T3C persistence decision | Browser/Client | API/Backend (PUT endpoint) | "Save for future" calls `PUT /api/v1/blocks/{id}/exercises` |
| Mid-block exercise swap | API/Backend (new PUT endpoint) | Browser/Client (Manage Block) | Existing block columns updated; no set-level changes |
| Block schema migration | API/Backend (`db.py`) | `schema.sql` | Additive `ALTER TABLE` migration via `_EXERCISE_COLUMNS` list |

---

## Standard Stack

### Core (no new packages — vanilla stack only)

| Component | Version | Purpose | Why Standard |
|-----------|---------|---------|--------------|
| FastAPI | existing | New PUT endpoint, exercise-options extension | Already the API layer |
| SQLite | existing | 8 new `ALTER TABLE ADD COLUMN` additions | Existing additive migration pattern |
| Vanilla JS | existing | T2b section, T3C modal, Edit Exercises collapsible | No build system; project constraint |
| Pydantic | existing | New `ExerciseUpdate` request model | Used for all existing request bodies |

**No new packages introduced in this phase.** [VERIFIED: UI-SPEC registry safety table confirms "no npm packages introduced"]

---

## Package Legitimacy Audit

Not applicable — no new packages installed in this phase.

---

## Architecture Patterns

### System Architecture Diagram

```
User tap "Day N"
       |
       v
GET /api/v1/prescription/{week}/{day}
       |
       v
build_prescription()           ← pure fn — T1, T2a, T3 + NEW T2b
       |
       v
renderWorkout(prescription)    ← client-side
       |
       +-- renderWorkUpSection(t1)       ← existing, unchanged
       +-- renderT2aSection(t2a)         ← existing, unchanged
       +-- renderT2bSection(t2b)         ← NEW — mirrors T1 work-up
       +-- renderT3Section(t3)           ← existing + "+ Add T3C" button
       |
       v
User stars RM row (T2b)
       |
       v
updateT2bWorkingSection()      ← NEW — replaces drop-section update; no % calc

User taps "+ Add T3C"
       |
       v
showT3cModal(day)              ← NEW — name input + save/once choice
       |
       +-- "Just this once": render T3C inline; draft.t3c.savedToBlock=false
       +-- "Save for future": PUT /api/v1/blocks/{id}/exercises → then render inline

User taps "Save exercises" (Manage Block)
       |
       v
PUT /api/v1/blocks/{id}/exercises   ← NEW endpoint
       |
       v
update_exercises() in blocks.py    ← NEW fn — parameterized UPDATE
       |
       v
showToast('Exercises saved', 'success')
```

### Recommended Project Structure

No new files needed — all changes are modifications to existing files:

```
api/
├── prescription.py   — add T2B_TABLE, extend EXERCISE_OPTIONS/DEFAULTS, extend build_prescription()
├── db.py             — extend _EXERCISE_COLUMNS (8 new entries), extend _migrate_exercise_columns
├── schema.sql        — add 8 exercise columns to CREATE TABLE (for fresh DBs)
├── blocks.py         — extend create_block(), restart_block(); add update_exercises()
└── main.py           — add ExerciseUpdate model, add PUT /blocks/{id}/exercises endpoint
frontend/
└── index.html        — all frontend changes (~300-400 new lines)
```

---

## Critical Technical Findings

### Finding 1: T2B_TABLE structure [VERIFIED: codebase + D-02]

The existing T1_TABLE uses a `find_rm` key for the week's RM target rep count, with `None` for rest weeks. T2B_TABLE follows the identical pattern:

```python
T2B_TABLE: dict[int, dict] = {
    1:  {"find_rm": 15},
    2:  {"find_rm": 12},
    3:  {"find_rm": 10},
    4:  {"find_rm":  8},
    5:  {"find_rm":  6},
    6:  {"find_rm": None},   # Rest week — suppress T2b entirely
    7:  {"find_rm": 12},
    8:  {"find_rm": 10},
    9:  {"find_rm":  8},
    10: {"find_rm":  6},
    11: {"find_rm": None},   # Rest week — suppress T2b entirely
    12: {"find_rm":  1},     # 1RM test — work-up only, no working sets
}
```

T2b does not need `drop_set_basis`, `drop_set_pct`, `reps_per_set`, `sets`, or `last_set_amrap` keys because working sets are always 3 sets at RM weight (no percentage, no TM). [VERIFIED: D-02, D-03, D-04, D-05]

### Finding 2: `build_prescription()` return shape extension [VERIFIED: codebase]

Current return shape: `{"t1": ..., "t2a": ..., "t3a": ..., "t3b": ...}`

T2b adds a fifth key. The frontend checks for the key's existence to conditionally render the section:

```python
return {
    "t1": t1_payload,
    "t2a": t2a,
    "t3a": t3["t3a"],
    "t3b": t3["t3b"],
    "t2b": t2b_payload,     # NEW
}
```

T2b payload structure:
- Rest week (6/11): `{"skip": True}`
- Active week: `{"find_rm": N, "exercise": "...", "display_name": "..."}`

T2b does NOT need `lift` or `tm` keys because there is no TM and working sets are set directly to RM weight by the frontend. [VERIFIED: D-04, codebase pattern from T1 payload]

### Finding 3: `set_type` values and VALID_SET_TYPES [VERIFIED: codebase]

`VALID_SET_TYPES` in `workouts.py` (line 29) is:
```python
VALID_SET_TYPES = {'t1': 't1_sets', 't2a': 't2a_sets', 't3': 't3_sets'}
```

This dict maps **endpoint path parameters** to table names for the `update_set()` / `delete_set()` endpoints — it is NOT used to validate `set_type` column values on INSERT. T2b work-up rows go into `t1_sets` with `set_type='work_up'` and `set_type='rm_attempt'`, and T2b working sets go in with `set_type='working_set'`. All three values are already used in the system:

- `'work_up'` — T1 work-up rows (line 3022 in index.html)
- `'rm_attempt'` — T1 RM starred row
- `'working_set'` — T1 drop sets (confirmed by looking at `renderDropSection` which uses these)

**T2b working sets stored in `t1_sets` table with `set_type='working_set'`** — no new table, no new `set_type` values needed. [VERIFIED: codebase, D-12]

The `update_set()` / `delete_set()` VALID_SET_TYPES dict does NOT need changing for T2b because those endpoints work by set `id`, not by filtering `set_type`. The `'t1'` path parameter already maps to `t1_sets` which contains all T2b rows. [VERIFIED: codebase lines 519-643]

### Finding 4: `update_rep_maxes()` captures T2b PRs automatically [VERIFIED: codebase]

`update_rep_maxes()` in `workouts.py` (line 87) processes all sets from `t1_sets` passed as the `t1_sets` argument. It filters for `set_type == 'rm_attempt'`. Because T2b RM rows are stored in `t1_sets` with `set_type='rm_attempt'`, they will be processed here.

The `lift` parameter passed to `update_rep_maxes()` comes from `payload["lift"]` which is the T1 lift name (squat/bench/deadlift/ohp). **T2b PRs will be stored under the T1 lift name, not the T2b exercise name.** [ASSUMED — this is the current behavior; it may or may not be intended for T2b, per Claude's Discretion note in D-12]

The planner needs to decide: if T2b RM sets should be tracked as PRs under the exercise name (e.g., "Romanian deadlift 12RM") rather than the lift name ("squat 12RM"), the `save_workout()` call or `update_rep_maxes()` call would need modification. For now, the simpler path is to let the existing mechanism capture T2b RM attempts under the T1 lift name.

### Finding 5: `makeWorkUpRow()` is already implemented [VERIFIED: codebase line 2551]

The T1 work-up flow **has already been implemented**. `makeWorkUpRow()` exists at line 2551 with full star toggle, delete confirmation (using `showConfirmDialog()`), and draft integration. `renderWorkUpSection()` exists at line 2626.

Key observation: the delete button uses `showConfirmDialog()` (a modal backed by `<dialog id="modal-confirm-action">` in the HTML), NOT the inline `showConfirmModal()` described in the spike blueprint. The production implementation uses the shared dialog element, not a dynamically-created backdrop. T2b must use the same `showConfirmDialog()` function. [VERIFIED: codebase lines 2603-2620, 3818-3832]

### Finding 6: `workUpSets` is a module-level variable — T2b needs its own [VERIFIED: codebase line 1549]

```js
let workUpSets = [];
```

This is a single module-level variable used exclusively by T1. T2b requires a parallel variable:

```js
let t2bWorkUpSets = [];
```

The T2b renderer, star handler, delete handler, and draft save/restore all reference `t2bWorkUpSets`. The existing `workUpSets` is never shared. [VERIFIED: codebase]

### Finding 7: `markSectionComplete` sectionOrder must be extended [VERIFIED: codebase lines 2822-2838]

Current sectionOrder:
```js
const sectionOrder = [
    'section-work-up',
    'section-drops',
    'section-t2a',
    'section-t3',
    'section-notes'
];
```

T2b inserts two new section IDs between `section-t2a` and `section-t3`:

```js
const sectionOrder = [
    'section-work-up',
    'section-drops',
    'section-t2a',
    'section-t2b',           // NEW
    'section-t2b-working',   // NEW
    'section-t3',
    'section-notes'
];
```

The `markSectionComplete()` function already handles `display === 'none'` sections by skipping them (line 2835), so T2b rest weeks (6/11) and week 12 (no working sets) are handled automatically. [VERIFIED: codebase]

### Finding 8: Draft schema currently has `t1`, `t2a`, `t3a`, `t3b` keys [VERIFIED: codebase line 2345]

```js
appState.draft = {
    week: ..., day: ..., lift: ..., dayLabel: ..., liftName: ...,
    t1: { workUpSets: [], dropSets: [] },
    t2a: { exercise: ..., weight: ..., sets: [] },
    t3a: { exercise: ..., sets: [] },
    t3b: { exercise: ..., sets: [] },
    notes: '',
    timerState: { remaining: 0, running: false, endTime: null }
};
```

**T2b and T3C additions required:**

```js
t2b: {
    workUpSets: [],      // mirrors t1.workUpSets
    workingSets: []      // 3 pre-filled sets once RM is starred
},
t3c: {
    added: false,
    exercise: null,
    savedToBlock: false,
    sets: []
}
```

`restoreWorkoutFromDraft()` currently does not explicitly restore section content — it restores `appState.draft` and then `checkCompleteWorkoutEligibility()` (lines 1649-1697). The prescription is NOT re-fetched from the draft; the draft is set and the UI is expected to reconstruct from it. The T2b section must check `draft.t2b.workUpSets` on render. [VERIFIED: codebase]

### Finding 9: `_EXERCISE_COLUMNS` in `db.py` — additive migration pattern [VERIFIED: codebase lines 25-52]

The migration uses `ALTER TABLE blocks ADD COLUMN IF NOT EXISTS` via a try/except (OperationalError on duplicate). The 8 new columns to add:

```python
("exercise_t2b_squat",      "TEXT DEFAULT ''"),
("exercise_t2b_bench",      "TEXT DEFAULT ''"),
("exercise_t2b_deadlift",   "TEXT DEFAULT ''"),
("exercise_t2b_ohp",        "TEXT DEFAULT ''"),
("exercise_t3c_squat",      "TEXT DEFAULT NULL"),
("exercise_t3c_bench",      "TEXT DEFAULT NULL"),
("exercise_t3c_deadlift",   "TEXT DEFAULT NULL"),
("exercise_t3c_ohp",        "TEXT DEFAULT NULL"),
```

T2b defaults empty string (no default exercise; user must set). T3C defaults NULL (absent until added). [ASSUMED — empty string vs. NULL for T2b is a planner discretion call]

`schema.sql` also needs updating for fresh DB creation with the 8 new columns. [VERIFIED: codebase — schema.sql and `_EXERCISE_COLUMNS` must stay in sync]

### Finding 10: `create_block()` and `restart_block()` use explicit column lists [VERIFIED: codebase lines 48-99, 332-374]

**Critical:** Both functions have hardcoded INSERT column lists. Adding 8 new T2b/T3C exercise columns requires updating both functions' INSERT statements and parameter tuples. The `restart_block()` function copies exercises from the old block using `old["exercise_t3b_ohp"]` etc. — the 8 new columns must be added to its SELECT and INSERT as well.

Pattern in `create_block()`:
```python
tms.get("exercise_t2b_squat", ""),
tms.get("exercise_t2b_bench", ""),
# ... etc.
tms.get("exercise_t3c_squat", None),  # T3C defaults NULL
# ... etc.
```

Pattern in `restart_block()`:
```python
old.get("exercise_t2b_squat", ""),
# ... etc.
old.get("exercise_t3c_squat"),  # May be None — carry forward
```

### Finding 11: `BlockCreate` Pydantic model must be extended [VERIFIED: codebase lines 74-110]

Current `BlockCreate` has explicit exercise fields for T1, T2a, T3A, T3B. Must add T2b slots:

```python
exercise_t2b_squat:    str = ""
exercise_t2b_bench:    str = ""
exercise_t2b_deadlift: str = ""
exercise_t2b_ohp:      str = ""
```

T3C slots are NOT added to `BlockCreate` because T3C is workout-time add-only per D-13 and UI-SPEC §Block Creation Form. [VERIFIED: 13-UI-SPEC.md line 338]

The `_save_custom_exercises()` helper in `main.py` must also include T2b slots in its `exercise_fields` dict.

### Finding 12: New `ExerciseUpdate` Pydantic model and `update_exercises()` function [VERIFIED: codebase pattern]

New request model for `PUT /api/v1/blocks/{id}/exercises`:

```python
class ExerciseUpdate(BaseModel):
    """Request body for PUT /api/v1/blocks/{id}/exercises (D-21).
    All fields optional — only provided fields are updated."""
    exercise_t1_squat:      Optional[str] = None
    exercise_t1_bench:      Optional[str] = None
    # ... all 24 exercise slots (T1×4, T2a×4, T2b×4, T3A×4, T3B×4, T3C×4)
    # T3C slots nullable to allow clearing
```

The `update_exercises()` function in `blocks.py` builds a dynamic UPDATE from the non-None fields. Pattern already used by the project for optional updates. [ASSUMED — exact implementation approach]

### Finding 13: `renderT3Section()` T3C button placement [VERIFIED: codebase line 2776-2781]

`renderT3Section()` currently appends a `btn-mark-complete` button at the end. The "+ Add T3C" button is inserted before this mark-complete button, after T3B content. T3C section (when added) is inserted between "+ Add T3C" button and mark-complete, OR the mark-complete moves to after T3C. The cleanest pattern is to append T3C after it's created and keep mark-complete at the bottom.

The `markSectionComplete('section-t3', ...)` call in the existing code covers all T3 content (T3A + T3B + T3C) — no separate section-t3c is needed since T3C is a sub-block of the T3 section. [VERIFIED: codebase, UI-SPEC §7]

### Finding 14: T3C save path calls new exercise endpoint directly [VERIFIED: D-16, D-21]

"Save for future" taps `PUT /api/v1/blocks/{id}/exercises` with only `{ exercise_t3c_{day}: name }`. This is a partial update — hence `ExerciseUpdate` must have all fields Optional. Custom exercises entered here should also be saved to `custom_exercises` table (consistent with `_save_custom_exercises()` pattern). [ASSUMED — planner decision on whether to call save_custom_exercises from new endpoint]

### Finding 15: T3C "just this once" draft conflict risk [VERIFIED: codebase analysis]

When "just this once" is chosen, T3C sets are added to the in-memory workout state and will be included in the `t3_sets` payload when the workout is saved. The `t3_sets` table stores `exercise` (the exercise name) per row — so sets are recorded correctly even without the block column being set. No backend change needed to support ephemeral T3C. [VERIFIED: codebase workouts.py line 314-331, schema.sql t3_sets]

The T3C exercise is stored in `draft.t3c.exercise` in localStorage. If the app crashes mid-workout, draft recovery will see `t3c.added=true` and can re-render the T3C section from the draft. However, the prescription response from the API will NOT include T3C (since it was ephemeral) — the frontend must check `draft.t3c.added` and render from draft state rather than from prescription. [VERIFIED: codebase restoreWorkoutFromDraft — prescription is NOT re-fetched; draft is the source of truth on resume]

### Finding 16: `exercise-options` API extension [VERIFIED: codebase lines 264-282]

`GET /api/v1/exercise-options` returns `prescription.EXERCISE_OPTIONS` merged with `custom_exercises` table rows. To support T2b and T3C datalists:

1. Add T2b and T3C keys to `EXERCISE_OPTIONS` in `prescription.py`:
   ```python
   "t2b_squat":    ["Barbell back squat", "Front squat", ...],
   "t2b_bench":    ["Barbell bench press", ...],
   # etc.
   "t3c_squat":    [],   # No predefined options — user enters freely
   # etc.
   ```
2. The endpoint returns these new keys automatically.
3. The frontend `loadExerciseOptions()` and the new Edit Exercises form use `dl-{slot}` datalists by slot name — works automatically once `EXERCISE_OPTIONS` and `EXERCISE_SLOT_LABELS` are extended.

[VERIFIED: codebase, UI-SPEC §8]

### Finding 17: `EXERCISE_SLOT_LABELS` extension in frontend [VERIFIED: codebase lines 2204-2213]

Current dict (lines 2204-2213) covers T1, T2a, T3A, T3B slots. Must add T2b and T3C labels per UI-SPEC §8. These labels are used in both `loadExerciseOptions()` (block creation form) and will be reused by the new Edit Exercises form.

### Finding 18: `renderWorkout()` sectionIds collapse/expand list [VERIFIED: codebase lines 2393-2402]

```js
const sectionIds = ['section-work-up', 'section-drops', 'section-t2a', 'section-t3', 'section-notes'];
```

Must add `'section-t2b'` and `'section-t2b-working'` — they should start collapsed like all other non-work-up sections. [VERIFIED: codebase]

### Finding 19: T2b sets in save-workout payload [VERIFIED: codebase lines 3021-3029]

T2b work-up and working sets both go into `t1_sets` in the payload (same table, different `set_type`). The existing payload assembler builds `t1Sets` from `workUpSets` only. T2b sets must be appended to the same `t1Sets` array:

```js
const t2bSets = [
    ...t2bWorkUpSets.map((s, i) => ({
        set_type: s.isRM ? 'rm_attempt' : 'work_up',
        set_number: workUpSets.length + i + 1,   // or use independent numbering?
        weight: parseFloat(s.weight) || null,
        reps_target: s.isRM ? appState.prescription.t2b.find_rm : null,
        reps_actual: parseInt(s.reps, 10) || 0,
        is_amrap: 0,
        drop_set_basis: null,
    })),
    // 3 working sets after RM starred
    ...t2bWorkingSets.map((s, i) => ({
        set_type: 'working_set',
        set_number: ...,
        weight: parseFloat(s.weight) || null,
        reps_target: null,
        reps_actual: parseInt(s.reps, 10) || 0,
        is_amrap: 0,
        drop_set_basis: null,
    })),
];
const payload = { ..., t1_sets: [...t1Sets, ...t2bSets], ... };
```

**Important:** Because all T2b sets share the `t1_sets` table, the `update_rep_maxes()` call in `save_workout()` receives all T2b RM rows too and will record them under the T1 lift name. This is the current automatic behavior per Finding 4. [VERIFIED: codebase, workouts.py lines 333-334]

### Finding 20: `showConfirmDialog` vs `showConfirmModal` naming [VERIFIED: codebase line 3818]

The spike blueprint describes `showConfirmModal()` but the production implementation uses `showConfirmDialog()`. This is a shared `<dialog>` element (`modal-confirm-action`) rather than a dynamically-created backdrop. All new confirmation flows (T2b row delete, T3C cancel) must use `showConfirmDialog()`. [VERIFIED: codebase lines 3818-3832]

### Finding 21: `manage-block-section` HTML structure [VERIFIED: codebase lines 1406-1417]

```html
<div id="manage-block-section" style="margin-top:var(--space-xl);">
  <hr ...>
  <details id="manage-block-details">
    <summary class="form-section-title" ...>Manage this block</summary>
    <div ...>
      <!-- advance/rewind/restart buttons -->
    </div>
  </details>
</div>
```

The new "Edit Exercises" collapsible (`<details id="edit-exercises-details">`) is inserted into `#manage-block-section` above `#manage-block-details`, per UI-SPEC §8. This is inside the View Progress screen (`view-progress`), which is rendered by `showBlockSummary()`. [VERIFIED: codebase]

The Edit Exercises form renders dynamically (like the block creation form's customize-exercises), calling `GET /api/v1/exercise-options` and pre-populating inputs from the current block's exercise columns returned by `GET /api/v1/blocks/{id}`. [VERIFIED: codebase pattern from `loadExerciseOptions()`]

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| T2b work-up section | New work-up renderer | `makeWorkUpRow()` + `renderWorkUpSection()` pattern | Already fully built for T1; T2b is identical except ID and title |
| T2b delete confirmation | Custom backdrop | `showConfirmDialog()` | Existing shared `<dialog>` element; same UX contract |
| T2b 1RM TEST pill | New CSS class | `.rm-pill` (line 541) | Already exists; UI-SPEC confirms reuse verbatim |
| T3C MRS structure | New set-row template | `makeSetRow()` + `applyGhostRepBehavior()` | T3A/T3B use these exactly; T3C is the same |
| T3C rep target | Custom calculation | `T3_TABLE[week]` | T3C follows identical prescription to T3A/T3B per D-14 |
| Edit Exercises datalist | Custom autocomplete | `loadExerciseOptions()` + `dl-{slot}` pattern | Exact pattern already exists in `#customize-exercises` |
| Schema migration | Custom ALTER script | `_EXERCISE_COLUMNS` list + `_migrate_exercise_columns()` | Additive migration via existing try/except pattern |
| Exercise default lookup | Custom dict | `EXERCISE_DEFAULTS` + `EXERCISE_OPTIONS` | Already the standard pattern in `prescription.py` |
| Success toast | Custom notification | `showToast(msg, 'success')` | Already built and used throughout |

---

## Common Pitfalls

### Pitfall 1: Forgetting `restart_block()` must copy T2b and T3C columns
**What goes wrong:** `restart_block()` hardcodes column names (lines 332-374). If the 8 new columns aren't added to the INSERT, restarted blocks lose all T2b/T3C exercise customizations.
**Why it happens:** Both `create_block()` and `restart_block()` hardcode their INSERT column lists — `SELECT *` is not used.
**How to avoid:** Update BOTH functions simultaneously with all 8 new columns. Use a code review checklist.
**Warning signs:** Restarted block has empty T2b exercise slots even though the original block had them.

### Pitfall 2: T2b RM sets stored in `t1_sets` under T1 lift name in `rep_maxes`
**What goes wrong:** When saving, `update_rep_maxes(conn, workout_id, block_id, lift, t1_sets)` is called with `lift` = the T1 lift (e.g. "squat") and `t1_sets` containing ALL rows from the `t1_sets` table (including T2b). T2b RM records are saved in `rep_maxes` under "squat" (or whichever T1 lift), not under the T2b exercise name.
**Why it happens:** `save_workout()` was designed before T2b existed; it passes the workout's `lift` field to `update_rep_maxes()`.
**How to avoid:** Accept this behavior for now (per Claude's Discretion) OR pass T2b RM sets separately with a different lift/exercise name. The planner should decide and document the choice.
**Warning signs:** PR board shows unexpected 15RM records for "squat" that came from a T2b Bulgarian split squat workout.

### Pitfall 3: `sectionOrder` array in `markSectionComplete` has two instances
**What goes wrong:** The `sectionOrder` array appears in `markSectionComplete()` (line 2822) AND in `renderWorkout()` (line 2393). Both must be updated with T2b section IDs.
**Why it happens:** The code has two separate places where section ordering is defined.
**How to avoid:** Update both in the same task. Consider extracting to a module-level constant.
**Warning signs:** Completing T2b work-up section doesn't auto-expand T2b working sets; or T2b section opens while T2b is hidden (rest week).

### Pitfall 4: T3C "just this once" draft collision on resume
**What goes wrong:** If the user starts a workout, adds T3C (just this once), then the app reloads from draft — the prescription response does NOT include T3C data. The T3C section must be reconstructed from `draft.t3c` rather than `appState.prescription`.
**Why it happens:** `restoreWorkoutFromDraft()` re-renders the workout but the prescription stored in `appState.prescription` comes from the API, not the draft. T3C was added ephemerally and the block column was not saved.
**How to avoid:** In the workout render/restore path, check `draft.t3c.added === true` after prescription render and call `renderT3cSection(draft.t3c.exercise)` if so.
**Warning signs:** Resumed workout is missing T3C section even though user added it before the reload.

### Pitfall 5: `exercise-options` endpoint returns new T2b/T3C slots only after server restart
**What goes wrong:** `EXERCISE_OPTIONS` is a module-level constant in `prescription.py`. The new T2b/T3C keys are available immediately once the module is updated — no migration needed for this. But `_save_custom_exercises()` in `main.py` must include the T2b slots to persist custom entries.
**Why it happens:** `_save_custom_exercises()` (lines 230-262) has a hardcoded `exercise_fields` dict that mirrors `BlockCreate`.
**How to avoid:** Update `exercise_fields` in `_save_custom_exercises()` when T2b slots are added to `BlockCreate`.
**Warning signs:** User enters a custom T2b exercise at block creation, then it doesn't appear in future datalist suggestions.

### Pitfall 6: T2b working sets section ID collision with section order auto-expand
**What goes wrong:** `section-t2b-working` must be shown/hidden conditionally (hidden on weeks 6/11 rest, hidden on week 12 1RM test until starred), but the auto-expand logic in `markSectionComplete` will try to open it when `section-t2b` is marked complete.
**Why it happens:** `markSectionComplete` opens the next non-hidden section. If `section-t2b-working` is in the sectionOrder but has `display='none'`, the code skips it correctly (line 2835). But it must be `display='none'` AND not accidentally opened by some other path.
**How to avoid:** The locked-state (no star yet) for T2b working sets should use `display='none'` rather than a visible "waiting" message, OR use a separate mechanism to prevent it from being included in the section order when it's in locked state.
**Warning signs:** T2b working sets section opens prematurely before user stars their RM row.

### Pitfall 7: T3C sets in `t3_sets` payload use `set_type='rm'` (existing T3 pattern)
**What goes wrong:** Looking at the save-workout assembler (lines 3076-3099), existing T3 rows use `set_type: 'rm'` as a hardcoded string. T3C rows must use the same value. Using a different value would create a new de-facto set type that isn't handled by the workout detail view.
**Why it happens:** T3 `set_type` values are not validated by `VALID_SET_TYPES` (that dict is only for the update/delete endpoints). But workout detail queries filter by `set_type` semantics.
**How to avoid:** T3C rows use `set_type: 'rm'` identical to T3A/T3B rows. The only distinction from T3A/T3B is the `exercise` field value.
**Warning signs:** T3C sets don't appear in workout detail view, or get filtered out somewhere.

---

## Code Examples

### T2B_TABLE definition (prescription.py)
```python
# Source: D-02, analogous to T1_TABLE
T2B_TABLE: dict[int, dict] = {
    1:  {"find_rm": 15},
    2:  {"find_rm": 12},
    3:  {"find_rm": 10},
    4:  {"find_rm":  8},
    5:  {"find_rm":  6},
    6:  {"find_rm": None},  # Rest week
    7:  {"find_rm": 12},
    8:  {"find_rm": 10},
    9:  {"find_rm":  8},
    10: {"find_rm":  6},
    11: {"find_rm": None},  # Rest week
    12: {"find_rm":  1},    # 1RM test
}
```

### T2b prescription assembly in `build_prescription()`
```python
# Source: analogous to T1 guard pattern in build_prescription()
t2b_row = T2B_TABLE[week]
t2b_find_rm = t2b_row["find_rm"]
lift = day_row["lift"]
t2b_exercise_col = f"exercise_t2b_{lift}"
if t2b_find_rm is None:
    t2b_payload = {"skip": True}
else:
    t2b_payload = {
        "find_rm": t2b_find_rm,
        "exercise": t2b_exercise_col,
        "display_name": block.get(t2b_exercise_col, ""),
    }
return {"t1": t1_payload, "t2a": t2a, "t3a": t3["t3a"], "t3b": t3["t3b"], "t2b": t2b_payload}
```

### T2b section render in frontend
```js
// Source: mirrors renderWorkUpSection() pattern, codebase line 2626
function renderT2bSection(t2b) {
    const t2bEl = document.getElementById('section-t2b');
    const workingEl = document.getElementById('section-t2b-working');
    if (t2b.skip) {
        t2bEl.style.display = 'none';
        workingEl.style.display = 'none';
        return;
    }
    t2bEl.style.display = '';
    const titleEl = document.getElementById('t2b-title');
    titleEl.innerHTML = 'T2b — Work Up to ' + t2b.find_rm + 'RM' +
        (t2b.find_rm === 1 ? ' <span class="rm-pill">1RM TEST</span>' : '');

    const content = document.querySelector('#section-t2b .section-content');
    content.innerHTML = '';
    t2bWorkUpSets.forEach((set, idx) => content.appendChild(makeT2bWorkUpRow(idx, set)));
    // ... Add set button, Mark Complete button

    // Hide working sets section on week 12 (1RM test — no working sets)
    const isWeek12 = t2b.find_rm === 1;
    workingEl.style.display = isWeek12 ? 'none' : '';
    updateT2bWorkingSection();
}
```

### `update_exercises()` in blocks.py
```python
# Source: analogous to update_t2a_tms() pattern, codebase line 456
def update_exercises(block_id: int, exercises: dict) -> dict:
    """Update exercise selection columns on a block row.
    Only columns present in `exercises` dict are updated (partial update).
    """
    if not exercises:
        return get_block(block_id)
    # Build parameterized SET clause from non-None values only
    allowed_cols = {col for col, _ in _EXERCISE_COLUMNS}
    updates = {k: v for k, v in exercises.items() if k in allowed_cols}
    if not updates:
        return get_block(block_id)
    set_clause = ', '.join(f"{col} = ?" for col in updates)
    params = list(updates.values()) + [block_id]
    conn = db.get_connection()
    try:
        conn.execute(f"UPDATE blocks SET {set_clause} WHERE id = ?", params)  # noqa: S608 — col names from allowlist
        conn.commit()
        row = conn.execute("SELECT * FROM blocks WHERE id = ?", (block_id,)).fetchone()
        return row_to_dict(row)
    finally:
        conn.close()
```

### Edit Exercises section rendered in `showBlockSummary()`
```js
// Source: mirrors loadExerciseOptions() pattern, codebase line 2215
async function renderEditExercisesSection(blockId, blockData) {
    const container = document.getElementById('edit-exercises-details');
    if (!container) return;
    const options = await getExerciseOptions();
    // Build grouped form inputs, pre-populated from blockData exercise columns
    // Use same form-group / datalist pattern as loadExerciseOptions()
    // Save button calls PUT /api/v1/blocks/{id}/exercises
}
```

---

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Separate warmup + RM sections | Single work-up section with star toggle | Phase 13 T1 flow (PENDING) | T2b can directly adopt the new pattern |
| T3 is always 2 sub-blocks | T3 has optional T3C third sub-block | Phase 13 (this phase) | Draft schema must extend for t3c |

**Pending (T1 work-up flow):** The spike blueprint for T1 work-up is marked `○ PENDING` in the SKILL.md. `makeWorkUpRow()` and `renderWorkUpSection()` ARE already implemented in `index.html` (confirmed by codebase reading). The T1 work-up flow implementation is complete in the frontend. [VERIFIED: codebase lines 2551-2667]

---

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | T2b RM sets stored in `t1_sets` are recorded as PRs under the T1 lift name (not T2b exercise name) via the existing `update_rep_maxes()` path | Finding 4 | T2b PRs appear on PR board under squat/bench/etc. rather than T2b exercise — may be surprising to user |
| A2 | T2b exercise columns default to empty string (`""`) on new and restarted blocks | Finding 9 | If NULL is used instead, frontend datalist inputs need NULL handling vs. empty string |
| A3 | T3C rows in `t3_sets` use `set_type: 'rm'` consistent with T3A/T3B | Pitfall 7 | Using a different value could break workout detail display |
| A4 | T3C entering via "Save for future" should also call `_save_custom_exercises` equivalent to persist custom exercise names | Finding 14 | Custom T3C exercises won't appear in future datalist suggestions |
| A5 | `update_exercises()` in blocks.py validates column names against `_EXERCISE_COLUMNS` allowlist (not raw user input) | Finding 12 | SQL injection risk if column names are passed directly from user |
| A6 | Independent set numbering for T2b rows (starting from 1) rather than continuing T1 set numbers | Finding 19 | Set numbers in `t1_sets` would overlap between T1 and T2b — but `set_number` is display-only, not a unique key |

**If this table is empty:** All other claims in this research were verified from codebase.

---

## Open Questions (RESOLVED)

1. **T2b RM PR tracking lift dimension** (RESOLVED: Accept current behavior)

   - What we know: `update_rep_maxes()` stores PRs under `lift` (the T1 lift name). T2b RM attempts land in `t1_sets`.
   - What's unclear: Should T2b PRs be recorded as a separate "exercise" dimension (e.g., "rdl 12RM") or is tracking under the T1 lift name (e.g., "squat 12RM") acceptable?
   - Recommendation: Accept current behavior for Phase 13 simplicity. Phase 14 could add per-exercise PR tracking if needed.

2. **T2b exercise default — empty string or require set-before-workout-start** (RESOLVED: empty string + placeholder)
   - What we know: D-04 says no TM needed; no default exercises specified in CONTEXT.md.
   - What's unclear: Should the app show a warning or block workout start if `exercise_t2b_{lift}` is empty?
   - Recommendation: Use empty string default. Show placeholder "e.g. Bulgarian split squat" in the datalist input. Do NOT block workout start — empty exercise name is acceptable (sets are still logged).

3. **T2b set numbering in `t1_sets`** (RESOLVED: restart from 1)
   - What we know: Both T1 and T2b rows go into `t1_sets`. `set_number` is used for display.
   - What's unclear: Should T2b set numbering restart from 1, or continue from T1's last set number?
   - Recommendation: Restart from 1 for T2b. Set numbers are display-only within a section; there is no uniqueness constraint on `(workout_id, set_number)` in `t1_sets`.

---

## Environment Availability

Step 2.6: SKIPPED — no new external dependencies. All changes are to existing files with no new runtimes, services, or CLI tools.

---

## Validation Architecture

Step 4: SKIPPED — `workflow.nyquist_validation` is explicitly `false` in `.planning/config.json`.

---

## Security Domain

All security-relevant patterns follow existing project conventions:

| Concern | Standard Control |
|---------|-----------------|
| SQL column names in `update_exercises()` | Must come from `_EXERCISE_COLUMNS` allowlist — never from raw user input. Mirror the `VALID_SET_TYPES` pattern. |
| T3C exercise name input | Stored via parameterized INSERT to `custom_exercises` — existing pattern. No new risk. |
| `PUT /api/v1/blocks/{id}/exercises` body | Validated by `ExerciseUpdate` Pydantic model with Optional[str] fields — no integer/float injection risk. |

---

## Sources

### Primary (HIGH confidence)
- `api/prescription.py` — full T1_TABLE, T2A_TABLE, T3_TABLE, EXERCISE_OPTIONS, build_prescription() verified
- `api/db.py` — `_EXERCISE_COLUMNS`, migration pattern verified
- `api/blocks.py` — `create_block()`, `restart_block()` column lists verified
- `api/workouts.py` — `VALID_SET_TYPES`, `update_rep_maxes()`, `save_workout()` payload handling verified
- `api/main.py` — `BlockCreate` model, `_save_custom_exercises()`, exercise-options endpoint verified
- `api/schema.sql` — current blocks table schema verified
- `frontend/index.html` — `workUpSets`, `makeWorkUpRow()`, `renderWorkUpSection()`, `markSectionComplete()`, `sectionOrder`, `saveDraft()`, draft shape, `showConfirmDialog()`, `renderT3Section()`, `EXERCISE_SLOT_LABELS`, `renderWorkout()` all verified
- `.planning/phases/13-mid-program-supplemental-lift-customization/013-CONTEXT.md` — all 23 decisions
- `.planning/phases/13-mid-program-supplemental-lift-customization/13-UI-SPEC.md` — full component inventory
- `.claude/skills/spike-findings-ezgym/references/t1-work-up-flow.md` — T1 work-up blueprint

### Secondary (MEDIUM confidence)
- `.claude/skills/spike-findings-ezgym/SKILL.md` — implementation status; confirms T1 work-up is `○ PENDING` per status column but codebase reading confirms it IS implemented

### Tertiary (LOW confidence)
- None

---

## Metadata

**Confidence breakdown:**
- Standard Stack: HIGH — no new packages; all existing
- Architecture: HIGH — verified from codebase line-by-line
- Pitfalls: HIGH — derived from direct codebase reading of affected code paths
- T2B_TABLE values: HIGH — verified against D-02 locked decision

**Research date:** 2026-05-19
**Valid until:** 2026-06-19 (stable codebase; no dependency churn)
