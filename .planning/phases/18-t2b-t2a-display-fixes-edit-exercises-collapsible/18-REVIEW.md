---
phase: 18-t2b-t2a-display-fixes-edit-exercises-collapsible
reviewed: 2026-05-21T00:00:00Z
depth: standard
files_reviewed: 2
files_reviewed_list:
  - api/prescription.py
  - frontend/index.html
findings:
  critical: 3
  warning: 6
  info: 4
  total: 13
status: issues_found
---

# Phase 18: Code Review Report

**Reviewed:** 2026-05-21
**Depth:** standard
**Files Reviewed:** 2
**Status:** issues_found

## Summary

Two files reviewed: `api/prescription.py` (pure prescription calculation module) and `frontend/index.html` (5147-line vanilla JS SPA). The Python module is well-structured and has no serious defects. The frontend has several logic bugs, one security-relevant pattern, and several quality issues that could cause silent data corruption or confusing UX. The most serious findings are: a stale client-side T2A_TABLE diverging from the canonical server-side table (producing wrong week-advance previews for Block 2), a `result` null-check bypass in the complete-workout path that silently loses PR data on queued writes, and missing `aria-pressed` update in the T1 star-toggle (the T2b analog has it but T1 does not, creating an inconsistency that breaks keyboard/screen-reader UX).

---

## Critical Issues

### CR-01: Client-side T2A_TABLE is wrong for Block 2 (weeks 7–11) — advance-week preview shows incorrect data

**File:** `frontend/index.html:1681-1688`

**Issue:** The client-side `T2A_TABLE` used by `buildNextWeekPreview()` mirrors Block 1 percentages for weeks 7–11 instead of the Block 2 values from `prescription.py`. Specifically:

| Week | Client value (`pct`) | Server value (`pct`) |
|------|---------------------|---------------------|
| 7 | 0.50 | 0.70 |
| 8 | 0.60 | 0.75 |
| 9 | 0.70 | 0.80 |
| 10 | 0.75 | 0.825 |
| 11 | 0.80 | 0.85 |

The reps and sets are also wrong: weeks 7–11 client-side have `{reps:10,sets:4}`, `{reps:8,sets:4}`, etc. (Block 1 values), while the server correctly has `{reps:6,sets:5}`, `{reps:5,sets:5}`, etc. (Block 2 values).

A user advancing from week 6→7 (start of Block 2) will see a completely wrong "next week preview" (wrong exercise volume and wrong %). This is a data correctness bug visible on every Block 2 advance.

**Fix:**
```js
const T2A_TABLE = {
  1:{reps:10,sets:4,pct:0.50}, 2:{reps:8,sets:4,pct:0.60},
  3:{reps:6,sets:4,pct:0.70},  4:{reps:4,sets:5,pct:0.75},
  5:{reps:2,sets:7,pct:0.80},  6:null,
  7:{reps:6,sets:5,pct:0.70},  8:{reps:5,sets:5,pct:0.75},
  9:{reps:4,sets:5,pct:0.80},  10:{reps:3,sets:6,pct:0.825},
  11:{reps:2,sets:7,pct:0.85}, 12:null,
};
```
(Cross-referenced against `api/prescription.py` lines 59–72.)

---

### CR-02: `handleCompleteWorkout` reads PRs from `result` without guarding for null (queued-write path silently loses PR modal)

**File:** `frontend/index.html:3734-3746`

**Issue:** `postWorkout()` returns `null` when the write was queued offline (network failure path). The code immediately dereferences `result` without a null guard:

```js
const result = await postWorkout(payload);
clearDraft();
// ...
const alltimePrs = Array.isArray(result.new_alltime_prs) ? result.new_alltime_prs : [];
const blockPrs   = Array.isArray(result.new_block_prs)  ? result.new_block_prs  : [];
```

When `result` is `null` (queued write), `result.new_alltime_prs` throws `TypeError: Cannot read properties of null`. This crashes the completion handler mid-flight: `clearDraft()` has already been called so the draft is gone, but the navigation to home and the advance-week check do not run. The user is stuck on the workout view with the "Saving…" button and must reload.

**Fix:**
```js
const result = await postWorkout(payload);
clearDraft();
workoutTimer.stop();
const pauseBtn = document.getElementById('btn-workout-timer-pause');
if (pauseBtn) pauseBtn.textContent = 'Pause';

// Guard: result is null when write was queued offline
const alltimePrs = Array.isArray(result?.new_alltime_prs) ? result.new_alltime_prs : [];
const blockPrs   = Array.isArray(result?.new_block_prs)  ? result.new_block_prs  : [];
```

---

### CR-03: `buildNextWeekPreview` renders `nullRM test` when T1_TABLE returns null (week 6 or week 12 rest week preview)

**File:** `frontend/index.html:3805-3812`

**Issue:** When `nextWeek` is 6 or 12, `T1_TABLE[nextWeek]` is `null`. The code unconditionally builds the preview string as `t1rm + 'RM test'`, which produces `"nullRM test"` in the UI:

```js
const t1rm = T1_TABLE[nextWeek];
const t2a  = T2A_TABLE[nextWeek];
addPreviewRow(rows, 'T1 main set', t1rm + 'RM test', true);  // "nullRM test" when t1rm is null
```

This surfaces to the user when advancing from week 5→6 or week 11→12.

**Fix:**
```js
const t1rm = T1_TABLE[nextWeek];
const t2a  = T2A_TABLE[nextWeek];
if (t1rm != null) {
  addPreviewRow(rows, 'T1 main set', t1rm + 'RM test', true);
} else {
  addPreviewRow(rows, 'T1 main set', 'Rest week', false);
}
if (t2a) {
  addPreviewRow(rows, 'T2 reps', t2a.reps + ' reps × ' + t2a.sets + ' sets @ ' + Math.round(t2a.pct * 100) + '%', false);
} else {
  addPreviewRow(rows, 'T2', 'Rest week', false);
}
```

---

## Warnings

### WR-01: T1 work-up star button does not update `aria-pressed` — T2b analog does, T1 does not

**File:** `frontend/index.html:2811-2822`

**Issue:** `makeWorkUpRow` creates the T1 star button but never sets `aria-pressed`. The T2b equivalent (`makeT2bWorkUpRow`, line 2950) correctly sets `aria-pressed` on creation and could be expected to update it too. The T1 path has neither. When the star is toggled, `aria-pressed` is never updated on either version (the entire section re-renders, but T1 never initializes `aria-pressed`). Screen-reader users cannot determine which set is the RM attempt.

**Fix:** Add to `makeWorkUpRow` at the `starBtn` creation:
```js
starBtn.setAttribute('aria-pressed', set.isRM ? 'true' : 'false');
```

---

### WR-02: `renderT3Section` set count for T3A uses fragile fallback operator precedence

**File:** `frontend/index.html:3273`

**Issue:**
```js
const t3aSetCount = t3.t3a.mrs_count || t3.t3b && t3.t3b.mrs_count || 3;
```

Due to JavaScript operator precedence, `&&` binds tighter than `||`, so this evaluates as:
```js
t3.t3a.mrs_count || (t3.t3b && t3.t3b.mrs_count) || 3
```

This is accidentally correct as written, but the intent is ambiguous and fragile. If `t3.t3a.mrs_count` is `0` (a falsy number), this silently falls through to the T3b value. In practice `mrs_count` is always 3 (from `T3_TABLE`), so this does not currently trigger, but the logic is brittle.

**Fix:**
```js
const t3aSetCount = t3.t3a.mrs_count ?? (t3.t3b?.mrs_count ?? 3);
```

---

### WR-03: `handleCompleteWorkout` reads T3 sets using a divider-traversal heuristic that breaks when T3C is pre-configured (divider count mismatch)

**File:** `frontend/index.html:3653-3665`

**Issue:** The T3 set assembly traverses DOM children, splitting T3a from T3b rows by toggling `pastDivider` when it hits a `.t3-divider`. When T3C is pre-configured (i.e., `prescription.t3c_exercise` is non-null), `renderT3cSubblock` inserts an additional `.t3c-divider` into the same content area. The traversal loop sets `pastDivider = true` on the first `.t3-divider` (the T3A/T3B separator), so T3B rows and T3C rows are all bundled into `t3bRows`. The code below also separately scrapes `.t3c-subblock` rows (lines 3699–3714), causing T3C rows to be double-submitted in the payload when T3C is pre-configured.

**Fix:** Scope T3A/T3B traversal to only the `.t3-subblock` containers, not the full `t3Content`:
```js
const t3aContainer = t3Content.querySelectorAll('.t3-subblock')[0];
const t3bContainer = t3Content.querySelectorAll('.t3-subblock')[1];
const t3aRows = t3aContainer ? Array.from(t3aContainer.querySelectorAll('.set-row')) : [];
const t3bRows = t3bContainer ? Array.from(t3bContainer.querySelectorAll('.set-row')) : [];
```
Then keep the existing T3C scrape for the `.t3c-subblock` separately.

---

### WR-04: `openBlockHistory` uses `apiFetch` (not `apiWrite`) for the block-history delete — bypasses the write queue

**File:** `frontend/index.html:4996`

**Issue:** The delete workout button in block history calls:
```js
await apiFetch('/api/v1/workouts/' + workout.id, { method: 'DELETE' });
```

`apiFetch` does not queue writes on network failure; it throws directly. `apiWrite` is the correct wrapper for mutations so they are queued when offline. The duplicate delete in `openWorkoutDetail` (line 4879) correctly uses `apiWrite`. This inconsistency means the block-history delete will hard-fail offline instead of queuing.

**Fix:**
```js
const resp = await apiWrite('/api/v1/workouts/' + workout.id, 'DELETE', null);
if (resp) {
  showToast('Workout entry deleted.', 'success');
  openBlockHistory();
} else {
  showToast('Delete queued — will sync when online.', 'success');
  openBlockHistory();
}
```

---

### WR-05: `btn-restart-cycle` sends to the same endpoint as `btn-restart-block` — "Restart full program" and "Restart block" are functionally identical

**File:** `frontend/index.html:3599-3628`

**Issue:** Both `btn-restart-block` and `btn-restart-cycle` handlers POST to `/api/v1/blocks/${_summaryBlockId}/restart` with the same payload and show the same toast. A user choosing "Restart full program" gets the same result as "Restart block". If the intent is for "Restart full program" to do something distinct (e.g., a different endpoint, reset block number, or wipe history), it is silently wrong. If they are intentionally the same action, one button should be removed.

**Fix:** Determine the correct endpoint for "Restart full program" (e.g., `/api/v1/blocks/${_summaryBlockId}/restart-cycle`) and route to it, or remove the duplicate button if it is unneeded.

---

### WR-06: `renderEditExercisesSection` always re-registers `saveBtn.onclick` — multiple Settings opens stack the handler

**File:** `frontend/index.html:4507-4531`

**Issue:** `renderSettings()` calls `renderEditExercisesSection()` on every navigation to Settings. `saveBtn.onclick` is assigned inside that function, so each visit replaces the previous handler. Since `onclick` is reassigned (not `addEventListener`), this does not stack handlers — it is not a double-fire bug. However, the `saveBtn` itself is retrieved inside the render function every time, and the `container.querySelectorAll('[data-slot]')` capture in the handler closes over the `container` reference at the time of the assignment. If the container is rebuilt between the handler registration and its invocation, stale elements could be queried. This is a low-probability race but warrants note.

More concretely: `saveBtn.onclick` is assigned inside `renderEditExercisesSection`, but the function is `async` and also awaits `getExerciseOptions()`. If the user opens Settings twice rapidly before the first `getExerciseOptions()` resolves, `container.innerHTML = ''` is called a second time while the first invocation is still building the DOM, leaving `container` empty when the first invocation tries to `appendChild`. The result is a partially rendered or empty exercise list.

**Fix:** Add a guard to abort the in-flight render if container is cleared before it finishes:
```js
async function renderEditExercisesSection(blockId, blockData) {
  const container = document.getElementById('edit-exercises-container');
  if (!container) return;
  const renderToken = Symbol();
  container._renderToken = renderToken;

  let options;
  try {
    options = await getExerciseOptions();
  } catch { /* ... */ return; }

  if (container._renderToken !== renderToken) return; // stale render — abort
  container.innerHTML = '';
  // ... rest of function
}
```

---

## Info

### IN-01: `prescription.py` — `get_t2a_prescription` raises `KeyError` for unknown `exercise` arg; no guard or descriptive error

**File:** `api/prescription.py:293`

**Issue:** `T2A_ROUNDING[exercise]` raises `KeyError` if `exercise` is not one of `rdl`, `bss`, `db_bench`, `db_ohp`. The error propagates as an unhandled exception. A descriptive `ValueError` would be easier to diagnose.

**Fix:**
```python
if exercise not in T2A_ROUNDING:
    raise ValueError(f"Unknown T2a exercise: {exercise!r}. Valid keys: {list(T2A_ROUNDING)}")
precision = T2A_ROUNDING[exercise]
```

---

### IN-02: `t2b_payload` sets `exercise` key to the column name string, not the exercise value

**File:** `api/prescription.py:419`

**Issue:**
```python
t2b_payload = {
    "find_rm": t2b_find_rm,
    "exercise": t2b_exercise_col,          # e.g. "exercise_t2b_squat" — column name, not value
    "display_name": block.get(t2b_exercise_col) or EXERCISE_DEFAULTS.get(f"t2b_{lift}", ""),
}
```

The `exercise` field in the returned payload is set to `t2b_exercise_col` (e.g., `"exercise_t2b_squat"`) — a DB column name. The frontend never appears to use `t2b.exercise` for display (it uses `t2b.display_name`), so this is not currently visible, but the payload is misleading and could cause bugs if a future consumer reads `t2b.exercise` expecting a human-readable value like `"squat"`.

**Fix:** Either set to the lift name (`lift`) or to the resolved exercise value:
```python
"exercise": block.get(t2b_exercise_col) or EXERCISE_DEFAULTS.get(f"t2b_{lift}", ""),
```

---

### IN-03: `makeEditableDefault` blur handler checks `this.value === null` — always false for input elements

**File:** `frontend/index.html:3351`

**Issue:**
```js
if (this.value === '' || this.value === null) {
```
`input.value` is always a string and never `null`. The `=== null` branch is dead code.

**Fix:**
```js
if (this.value === '') {
```

---

### IN-04: `formatBlockRange` is defined but `formatBlockDate` (defined separately at line 4319) is also called from the same context — two nearly identical date formatters

**File:** `frontend/index.html:4633-4639` and `4319-4323`

**Issue:** `formatBlockRange` defines a nested `fmt()` function that is identical in logic to the module-level `formatBlockDate`. `formatBlockRange` does not call `formatBlockDate`; it duplicates the same logic. This is dead duplication — if a bug or locale change is needed it must be fixed in two places.

**Fix:** Refactor `formatBlockRange` to use the existing `formatBlockDate`:
```js
function formatBlockRange(startedAt, completedAt) {
  return formatBlockDate(startedAt) + ' – ' + formatBlockDate(completedAt);
}
```

---

_Reviewed: 2026-05-21_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
