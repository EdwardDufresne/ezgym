---
spike: "007"
name: clear-exercise-slot
type: standard
validates: "Given an exercise slot set to a value, when the user selects '— none —' in Edit Exercises and saves, then the slot is written as '' to the DB and future prescriptions suppress that section from the workout"
verdict: VALIDATED
related: []
tags: [edit-exercises, prescription, t2b, t3a, t3b, ux, frontend, backend]
---

# Spike 007: Clear Exercise Slot

## What This Validates

Given any optional exercise slot (T2b, T3A, T3B, T3C) currently set to an exercise, when the user selects "— none —" from the Edit Exercises dropdown and saves, then:
- `""` is written to the block row in the DB
- The next prescription call returns `skip: True` for that section
- The section is absent from the workout page for all future workouts

## Research

No external dependencies — pure codebase analysis.

| Approach | What | Pros | Cons |
|---|---|---|---|
| "— none —" first select option | `<option value="">— none —</option>` | Maps directly to `""` DB value; consistent with `__custom__` pattern | Requires save guard update |
| X / clear button | Separate DOM element | Explicit UX | More complex state tracking |
| Sentinel `__none__` option | Map to `""` before sending | Matches `__custom__` pattern closely | Extra mapping step |

**Chosen approach:** "— none —" as first `<option value="">` for optional slots + update save guard.

## How to Run

```bash
# Demo (UX)
python3 -m http.server 8099 --directory .planning/spikes/007-clear-exercise-slot
# Open http://localhost:8099/demo.html

# Verification (data-flow + prescription logic)
python3 .planning/spikes/007-clear-exercise-slot/verify.py
```

## What to Expect

**Demo:** Edit Exercises panel with "— none —" as the first option on all optional slots (T2b, T3A, T3B, T3C). Selecting it greys out the field. Workout preview panel updates in real time — affected sections go grey with strikethrough. PUT payload panel shows `""` highlighted in amber for cleared slots.

**Verify script:** 8 tests. T1–4 document current behavior (blank T2b still shows with default name). T5–8 simulate the proposed fix and confirm suppression works, including independent per-section T3A/T3B suppression.

## Investigation Trail

**Initial finding:** Frontend `if (val) updates[...] = val` guard blocks empty string — blank values are never sent to the backend. This is the primary blocker for all tiers.

**Backend data-flow:** `ExerciseUpdate` model uses `Optional[str] = None`; filter is `if v is not None`. Empty string `""` is not None, so it passes through and `update_exercises()` writes it correctly. No backend change needed.

**T3A/T3B safety check:** DB column defaults are real exercise names (`"Nordic curl negatives"`, `"Sissy squat"`, etc.) — not `""`. Blank only occurs when the user explicitly clears a field. Safe to treat blank as suppress.

**Partial suppression confirmed:** T3A and T3B can be suppressed independently. Verified with mock block where T3A is blank but T3B has a value — prescription returns `t3a.skip: True`, `t3b` active with display_name.

**T1/T2a:** Cannot suppress. T1 is always required. T2a has a fixed exercise key from `DAY_EXERCISES` (not user-settable for suppression). No "— none —" option for these tiers.

## Results

**Verdict: VALIDATED**

The full chain works with the proposed fixes applied. Four targeted code changes are needed:

1. **`prescription.py` — T2b skip condition:** `if t2b_find_rm is None or not block.get(t2b_exercise_col):`
2. **`prescription.py` — T3A/T3B skip-or-set:** Replace `block.get(col, default)` with `if block.get(col): set display_name; else: set skip: True`
3. **`frontend/index.html` — `makeExerciseField`:** Add `<option value="">— none —</option>` as first option for optional slots
4. **`frontend/index.html` — `renderEditExercisesSection` save guard:** Send `""` explicitly for optional slots; current `if (val)` check must allow empty through
5. **`frontend/index.html` — `renderT3Section`:** Check `t3a.skip` / `t3b.skip` and omit those sub-sections; hide outer `section-t3` wrapper if both skipped

No changes to `ExerciseUpdate` model or `update_exercises()` — they already handle empty string correctly.
