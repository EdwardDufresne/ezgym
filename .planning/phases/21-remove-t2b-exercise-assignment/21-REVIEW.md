---
phase: 21-remove-t2b-exercise-assignment
reviewed: 2026-05-22T00:00:00Z
depth: standard
files_reviewed: 2
files_reviewed_list:
  - api/prescription.py
  - frontend/index.html
findings:
  critical: 2
  warning: 1
  info: 1
  total: 4
status: issues_found
---

# Phase 21: Code Review Report

**Reviewed:** 2026-05-22
**Depth:** standard
**Files Reviewed:** 2
**Status:** issues_found

## Summary

Phase 21 introduced optional T2b/T3A/T3B exercise slots with clearable "— none —" UX, a `REQUIRED_EXERCISE_SLOTS` save guard, and a `renderT3Section` skip-guard pattern. The prescription table changes in `api/prescription.py` are structurally correct, but contain one copy-paste error in the T2b payload construction. The frontend changes introduced two logic bugs: optional slots in the block-creation form are pre-populated instead of defaulting to "— none —", and the T3 section render guard completely suppresses T3C when both T3A and T3B are skipped.

---

## Critical Issues

### CR-01: T2b payload carries column name as `exercise` value instead of the resolved exercise name

**File:** `api/prescription.py:430`

**Issue:** `t2b_exercise_col` is the column name string (e.g. `"exercise_t2b_squat"`), not the exercise value. The `exercise` field in the returned T2b payload is set to `t2b_exercise_col` (the variable itself) rather than `block.get(t2b_exercise_col)` (the value). The `display_name` on line 431 is correct. This means any downstream consumer reading `t2b.exercise` from the prescription JSON receives a DB column identifier, not the exercise name.

The current frontend uses `t2b.display_name` for display (line 3053–3056) so the visible UI is unaffected today. However the field is part of the API contract, and the wrong value is a data integrity defect that will cause silent breakage if `t2b.exercise` is ever read (e.g., workout logging enrichment, analytics, or test assertions against the prescription payload).

```python
# WRONG — sets exercise to the column name string "exercise_t2b_squat"
t2b_payload = {
    "find_rm": t2b_find_rm,
    "exercise": t2b_exercise_col,           # BUG: this is the column name
    "display_name": block.get(t2b_exercise_col),
}

# FIX — resolve the value the same way display_name does
t2b_payload = {
    "find_rm": t2b_find_rm,
    "exercise": block.get(t2b_exercise_col),  # correct: resolved exercise name
    "display_name": block.get(t2b_exercise_col),
}
```

---

### CR-02: T3C is inaccessible when both T3A and T3B are cleared

**File:** `frontend/index.html:2634–2640`

**Issue:** The outer render guard short-circuits when both T3A and T3B have `skip=True`, hiding `section-t3` and never calling `renderT3Section`. T3C is rendered exclusively inside `renderT3Section` (line 3374–3384), so it becomes completely unreachable — both the pre-configured T3C sub-block and the "+ Add T3C" button are suppressed. A user who clears both T3A and T3B but has (or wants to add) a T3C exercise loses access to T3C for that workout.

```javascript
// CURRENT — T3C is unreachable when both T3A+T3B are skipped
const bothT3Skipped = prescription.t3a?.skip && prescription.t3b?.skip;
if ((prescription.t3a || prescription.t3b) && !isT3Rest && !bothT3Skipped) {
  document.getElementById('section-t3').style.display = '';
  renderT3Section({ t3a: prescription.t3a, t3b: prescription.t3b });
} else {
  document.getElementById('section-t3').style.display = 'none';  // T3C also hidden
}

// FIX — always call renderT3Section when not a rest week; let it handle the empty T3A/T3B case
const hasAnyT3 = prescription.t3a || prescription.t3b || prescription.t3c_exercise != null;
if (hasAnyT3 && !isT3Rest) {
  document.getElementById('section-t3').style.display = '';
  renderT3Section({ t3a: prescription.t3a, t3b: prescription.t3b });
} else {
  document.getElementById('section-t3').style.display = 'none';
}
```

`renderT3Section` already has its own both-skipped early-exit guard (line 3310–3312) but correctly proceeds to render T3C after it (lines 3374–3384), so the inner function handles this correctly once it is actually called.

---

## Warnings

### WR-01: Block-creation form pre-selects first exercise for optional T2b/T3A/T3B slots instead of defaulting to "— none —"

**File:** `frontend/index.html:2481`

**Issue:** `loadExerciseOptions()` calls `makeExerciseField(slot, exercises, exercises[0] || '', ...)` for every slot unconditionally. For optional slots (`t2b_*`, `t3a_*`, `t3b_*`), `exercises[0]` is a real exercise name (e.g. `"Bulgarian split squat"`), so `currentValue` is truthy. Inside `makeExerciseField`, when `currentValue` is truthy the `effectiveValue` is set to that exercise — the "— none —" option is added to the dropdown but a real exercise is pre-selected.

A new user must notice the "— none —" option and deliberately select it to leave a slot unconfigured. If they overlook this, the block is created with all optional slots populated, defeating the feature intent. The `renderEditExercisesSection` path (line 4586) correctly uses `blockData['exercise_' + slot] || ''`, which resolves to `''` for null/unset columns.

```javascript
// WRONG — passes exercises[0] for all slots, overriding optional-slot defaulting
container.appendChild(makeExerciseField(slot, exercises, exercises[0] || '', 'exercise-'));

// FIX — pass empty string as default for optional slots
const isOptionalSlot = slot.startsWith('t2b_') || slot.startsWith('t3a_') || slot.startsWith('t3b_');
const defaultValue = isOptionalSlot ? '' : (exercises[0] || '');
container.appendChild(makeExerciseField(slot, exercises, defaultValue, 'exercise-'));
```

---

## Info

### IN-01: Existing tests do not cover the T2b/T3A skip logic in `build_prescription`

**File:** `api/tests/test_prescription.py:32–41` (SAMPLE_BLOCK definition)

**Issue:** `SAMPLE_BLOCK` has no `exercise_t2b_*`, `exercise_t3a_*`, or `exercise_t3b_*` keys. Every `build_prescription` test therefore exercises only the skip path (all optional slots resolve to `None`). The non-skip path — a block row with exercises assigned — is untested. The CR-01 bug (wrong `exercise` value) would not be caught by the existing suite.

**Fix:** Add `build_prescription` test cases using a block dict that includes at least one assigned optional exercise, and assert both `exercise` and `display_name` fields contain the resolved exercise name (not the column name string).

---

_Reviewed: 2026-05-22_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
