---
created: 2026-05-19T23:59:49.135Z
title: Show T3C slots in Edit Exercises so user can add T3C to block
area: ui
files:
  - frontend/index.html
  - api/main.py
---

## Problem

Currently `renderEditExercisesSection()` only shows a T3C slot for a given day when `blockData['exercise_t3c_{day}']` is already truthy — i.e. T3C was previously set via the in-workout modal. If a user wants to add T3C to a day from the Manage Block screen (outside of an active workout), there is no UI for it.

The in-workout `+ Add T3C` button handles the ephemeral/save-future paths during workouts. But there is no way to pre-configure T3C for a day before starting that workout, or to add T3C mid-block without being in an active workout.

## Solution

In `renderEditExercisesSection()`, always show T3C slots for all four days (squat, bench, deadlift, ohp) — not conditionally. Show them either:
- **Option A (simpler):** Always include all 4 T3C slots in the Edit Exercises form, pre-populated if configured, blank if not. When saved with a non-empty value, the PUT endpoint persists it. When blank, skip (don't overwrite existing with empty). Display label as "Squat Day — T3C (optional)".
- **Option B (cleaner UX):** Show T3C slots only when the user expands a "Configure T3C" sub-section or toggles a "Add T3C for this day" button inline in the Edit Exercises form.

Option A is simpler and consistent with the existing form-group pattern. Blank T3C slots should not send an empty string to the backend (PUT would overwrite with empty). The save handler already filters `if (val)` before including in updates — so blank T3C inputs are automatically skipped. This makes Option A safe to implement.

Backend impact: none — `PUT /api/v1/blocks/{id}/exercises` with `exercise_t3c_squat: "Cable crunch"` already works correctly from plan 013-02.

Implementation: in `renderEditExercisesSection()`, change the T3C conditional from:
  `if (blockData['exercise_t3c_' + dayGroup.day]) slotsForDay.push('t3c_' + dayGroup.day);`
to:
  `slotsForDay.push('t3c_' + dayGroup.day);`
and update the EXERCISE_SLOT_LABELS to show "optional" or use a lighter label style for T3C entries.
