---
phase: 26-workout-notes-session-rpe
reviewed: 2026-05-30T00:00:00Z
depth: standard
files_reviewed: 5
files_reviewed_list:
  - api/tests/test_session_rpe.py
  - api/schema.sql
  - api/main.py
  - api/workouts.py
  - frontend/index.html
findings:
  critical: 2
  warning: 2
  info: 1
  total: 5
status: issues_found
---

# Phase 26: Code Review Report

**Reviewed:** 2026-05-30
**Depth:** standard
**Files Reviewed:** 5
**Status:** issues_found

## Summary

Phase 26 adds session RPE (1–10 rating) and workout notes persistence. The backend
schema, model validation, and persistence layer are correctly implemented. The
`GET /api/v1/blocks/{id}/workouts` endpoint correctly exposes both new fields. The
test coverage covers the Pydantic validation layer and the integration round-trip
well.

Two blockers were found:

1. A stale `rpeInput` variable reference in `renderDropSection()` — a leftover from
   the removal of per-set RPE inputs — causes a `ReferenceError` that crashes the drop-set
   section every time a user stars an RM attempt. This is the most severe defect.

2. `get_workout_sets()` in `workouts.py` does not return `session_rpe` or `notes`,
   so the Workout Detail view — which fetches from `GET /api/v1/workouts/{id}/sets` —
   will always show neither field regardless of what was saved.

Two warnings are also present: the CSS variable `--color-bg-secondary` used in the
detail view is undefined (renders transparent), and the RPE button row is never
injected during draft resume (so the user cannot see or change RPE on a resumed workout).

---

## Critical Issues

### CR-01: Stale `rpeInput` reference crashes `renderDropSection()`

**File:** `frontend/index.html:3708`
**Issue:** `renderDropSection()` wires event listeners with:
```javascript
[weightInput, repsInput, rpeInput].forEach(inp => {
  inp.addEventListener('change', saveDraft);
  inp.addEventListener('blur', saveDraft);
});
```
`rpeInput` is never declared or assigned anywhere in the function or outer scope. The
per-set RPE inputs (`.input-rpe`) were removed as part of this phase's cleanup
(D-09), but this array reference was not updated. In JavaScript (non-strict mode)
referencing an undeclared identifier in a `forEach` argument array still throws
`ReferenceError: rpeInput is not defined` at evaluation time. `renderDropSection()`
is called every time the user stars an RM set; the function throws, the drop-set
section never renders, and the user cannot complete a T1 workout that uses drop sets.

**Fix:** Remove `rpeInput` from the array. Drop sets have only weight and reps inputs:
```javascript
// line 3708 — remove rpeInput
[weightInput, repsInput].forEach(inp => {
  inp.addEventListener('change', saveDraft);
  inp.addEventListener('blur', saveDraft);
});
```

---

### CR-02: `get_workout_sets()` omits `session_rpe` and `notes` — Workout Detail view always blank

**File:** `api/workouts.py:397-406`
**Issue:** `get_workout_sets()` returns a fixed set of keys and does not include
`session_rpe` or `notes`:
```python
return {
    "workout_id": workout_id,
    "week": workout["week"],
    "day": workout["day"],
    "lift": workout["lift"],
    "logged_at": workout["logged_at"],
    "t1_sets": [dict(r) for r in t1_rows],
    "t2a_sets": [dict(r) for r in t2a_rows],
    "t3_sets": [dict(r) for r in t3_rows],
}
```
The Workout Detail view (`openWorkoutDetail()` in `frontend/index.html:5078`) fetches
`GET /api/v1/workouts/{id}/sets` which calls this function. The frontend logic at
lines 5097–5113 checks `data.notes` and `data.session_rpe` to conditionally render
the notes/RPE block, but both will always be `undefined` (key absent from response).
Notes and RPE saved with a workout are therefore never visible in the Workout Detail
view, making the feature invisible after the workout is completed.

No test exercises this code path — tests use `GET /api/v1/blocks/{id}/workouts`
(a separate endpoint) to verify the fields are returned; the single-workout detail
endpoint is untested for these fields.

**Fix:** Add `session_rpe` and `notes` to the returned dict in `get_workout_sets()`:
```python
return {
    "workout_id": workout_id,
    "week": workout["week"],
    "day": workout["day"],
    "lift": workout["lift"],
    "logged_at": workout["logged_at"],
    "notes": workout["notes"],
    "session_rpe": workout["session_rpe"],
    "t1_sets": [dict(r) for r in t1_rows],
    "t2a_sets": [dict(r) for r in t2a_rows],
    "t3_sets": [dict(r) for r in t3_rows],
}
```
Also add a test: after posting a workout with `session_rpe=8` and `notes="..."`,
fetch `GET /api/v1/workouts/{id}/sets` and assert both fields are present and correct.

---

## Warnings

### WR-01: `--color-bg-secondary` CSS variable is undefined — notes section renders transparent

**File:** `frontend/index.html:5099`
**Issue:** The Workout Detail notes/RPE block uses:
```javascript
notesSection.style.cssText = 'margin-bottom:var(--space-lg); padding:var(--space-md); background:var(--color-bg-secondary); border-radius:var(--radius-sm);';
```
`--color-bg-secondary` is not defined in `:root` or anywhere in the stylesheet. All
other surface/background tokens are `--color-bg` (`#111111`) and `--color-surface`
(`#1a1a1a`). The unresolved variable resolves to an empty string, causing the
background to be transparent. The notes block is structurally rendered but
indistinguishable from the page background.

**Fix:** Either define the variable in `:root` or replace with an existing token:
```css
/* In :root — add: */
--color-bg-secondary: #222222;
```
Or inline with an existing token:
```javascript
notesSection.style.cssText = '... background:var(--color-surface); ...';
```

---

### WR-02: RPE button row not rendered on draft resume — user cannot select RPE after resuming

**File:** `frontend/index.html:1808-1905` (function `restoreWorkoutFromDraft`)
**Issue:** `restoreWorkoutFromDraft()` restores `appState.selectedRpe` from the
draft (line 1862) and attempts to apply the active class to an existing RPE button
(lines 1866–1870), but `renderRpeRow()` is never called during resume. The RPE
buttons are injected exclusively by `renderRpeRow()` which is called only from
`renderWorkout()` (line 2762). `restoreWorkoutFromDraft()` does not call
`renderWorkout()` — it calls `showView('workout')` directly and restores individual
components. As a result:

- After draft resume, the `#section-notes .section-content` has only the static
  `<textarea>` from the HTML; no RPE button row exists.
- `appState.selectedRpe` is correctly restored (line 1862), but the user sees no
  buttons and cannot select, view, or change the RPE for the resumed workout.
- The fallback at line 1866 (`querySelector(...button[data-rpe=...]...)`) silently
  finds nothing — no error, no RPE row.

**Fix:** Call `renderRpeRow()` inside `restoreWorkoutFromDraft()` after
`showView('workout')`:
```javascript
// After line 1852 (showView('workout')):
renderRpeRow();  // Rebuild RPE buttons — reads appState.selectedRpe for active state
```
This mirrors the path that `renderWorkout()` takes (line 2762) and is idempotent
because `renderRpeRow()` already removes any existing container before rebuilding
(lines 2663–2664).

---

## Info

### IN-01: Frontend sends `notes: ''` instead of `null` when textarea is empty

**File:** `frontend/index.html:3903`
**Issue:** The payload assembly in `handleCompleteWorkout()` sends:
```javascript
notes: notesEl ? notesEl.value : '',
```
When the user leaves the notes textarea blank, `notesEl.value` is `''` (empty
string). This is persisted to the database as an empty string rather than `NULL`.
The schema defines `notes TEXT` (nullable). The display logic at line 5097 uses
`if (data.notes || ...)`, which treats `''` as falsy — so the notes section is
correctly hidden for empty-string notes in the Block History view. However,
`''` and `NULL` have different semantics in SQL, and a blank notes entry is stored
as a non-null row, which can confuse any future query that filters `WHERE notes IS
NULL` or `WHERE notes IS NOT NULL`.

**Fix:** Normalize empty string to null before sending:
```javascript
notes: (notesEl && notesEl.value.trim()) ? notesEl.value.trim() : null,
```

---

_Reviewed: 2026-05-30_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
