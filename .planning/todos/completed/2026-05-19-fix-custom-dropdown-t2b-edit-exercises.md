---
created: 2026-05-19T23:59:49.135Z
title: Fix Custom… dropdown in Edit Exercises (T2b — no text input appears)
area: ui
files:
  - frontend/index.html
---

## Problem

When a user selects "Custom…" from a T2b exercise dropdown in the Edit Exercises collapsible (Manage Block screen) or the block creation Customize Exercises form, the custom text input that should appear below the select does not appear. The `change` event listener on the select sets `customInput.style.display = ''` when `value === '__custom__'`, but the input stays hidden.

Likely cause: the `makeExerciseField()` helper (added in the exercise select refactor commit `6cf124a`) creates the `customInput` element with `style.display = 'none'` initially and relies on a `change` event listener to show it. This works for T1/T2a/T3 slots that already have curated option lists, but for T2b slots the options list from the backend may be empty or the slot key naming may differ between what `loadExerciseOptions()` iterates and what the backend `/api/v1/exercise-options` returns — resulting in the select having only "Custom…" with nothing to toggle to/from, or the event not firing correctly.

## Solution

1. Debug by logging `options[slot]` for t2b slots in `loadExerciseOptions()` to confirm the backend is returning T2b options under the expected keys (`t2b_squat`, `t2b_bench`, etc.).
2. Verify the `change` event listener is attached on the correct element and `customInput` is a sibling in the same `.form-group` (not detached from DOM).
3. If T2b option lists are empty (`[]`), the select only has the "Custom…" option — the select never changes, so the event never fires. Fix by defaulting to showing the custom input when the options list is empty.
4. Check that `.exercise-custom-input { display: none }` is not being overridden by `.form-group input { ... }` CSS specificity in a way that blocks `style.display = ''`.
