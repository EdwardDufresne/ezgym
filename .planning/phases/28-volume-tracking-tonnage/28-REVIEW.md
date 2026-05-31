---
phase: 28-volume-tracking-tonnage
reviewed: 2026-05-31T00:00:00Z
depth: standard
files_reviewed: 3
files_reviewed_list:
  - api/main.py
  - frontend/app.js
  - api/tests/test_endpoints.py
findings:
  critical: 1
  warning: 3
  info: 2
  total: 6
status: issues_found
---

# Phase 28: Code Review Report

**Reviewed:** 2026-05-31
**Depth:** standard
**Files Reviewed:** 3
**Status:** issues_found

## Summary

Phase 28 adds tonnage computation (SQL JOINs across `t1_sets`, `t2a_sets`, `t3_sets`) to `GET /api/v1/blocks/{id}/workouts`, exposes it in the Block History card, and back-fills `block_history` into the PR Board endpoint. The core SQL implementation is correct and well-tested. However, three issues degrade correctness or UX, and one is a genuine bug that produces wrong output under a common code path.

---

## Critical Issues

### CR-01: `buildNextWeekPreview` crashes with "nullRM test" on rest weeks (weeks 6 and 12)

**File:** `frontend/app.js:2395`
**Issue:** `T1_TABLE[6]` and `T1_TABLE[12]` are both `null`. `buildNextWeekPreview` reads `t1rm` from this table and concatenates it directly into a string without a null guard:

```js
const t1rm = T1_TABLE[nextWeek];   // null for weeks 6 and 12
addPreviewRow(rows, 'T1 main set', t1rm + 'RM test', true);  // "nullRM test"
```

When the user completes week 5 (or week 11) and the advance dialog opens for week 6 (or 12), the T1 row displays the string `"nullRM test"` instead of "Rest week". This is incorrect output visible to the user every time a rest week is previewed.

Note: This function pre-dates Phase 28 but the Phase 28 test suite added `TestBlockWorkoutsTonnage` that exercises the advance-week flow, increasing the surface coverage expectation. The bug is in a file changed in this phase.

**Fix:**
```js
function buildNextWeekPreview(nextWeek) {
  const rows = document.getElementById('adv-preview-rows');
  rows.innerHTML = '';
  document.getElementById('adv-preview-week').textContent = nextWeek;
  if (nextWeek > 12) {
    const msg = document.createElement('p');
    msg.style.color = 'var(--color-text-secondary)';
    msg.textContent = 'Block complete.';
    rows.appendChild(msg);
    return;
  }
  const t1rm = T1_TABLE[nextWeek];
  const t2a = T2A_TABLE[nextWeek];
  if (t1rm != null) {
    addPreviewRow(rows, 'T1 main set', t1rm + 'RM test', true);
  } else {
    addPreviewRow(rows, 'T1', 'Rest week', true);
  }
  if (t2a) {
    addPreviewRow(rows, 'T2 reps', t2a.reps + ' reps × ' + t2a.sets + ' sets @ ' + Math.round(t2a.pct * 100) + '%', false);
  } else {
    addPreviewRow(rows, 'T2', 'Rest week', false);
  }
}
```

---

## Warnings

### WR-01: Tonnage SQL silently undercounts Nordic-curl (bodyweight) T3 sets

**File:** `api/main.py:827-829`
**Issue:** The schema (`api/schema.sql`) defines `t3_sets.weight` as nullable (`REAL` with no `NOT NULL`). Nordic curl sets and other bodyweight movements are stored with `weight = NULL`. SQLite's `SUM(weight * reps_actual)` returns `NULL` for any row where `weight IS NULL`, and `SUM` skips `NULL` contributions, so bodyweight T3 sets contribute zero tonnage silently. The `COALESCE(t3s.t3_tonnage, 0)` only handles the case where the entire subquery returns no rows — it does not protect against individual NULL-weight rows within the sum.

The same applies to T1 sets that store a NULL weight (edge case — the T1 schema marks weight `NOT NULL`, so this does not apply to T1 sets; T2a weight is also `NOT NULL`). The practical impact is T3 bodyweight-only workouts have their tonnage recorded as 0, which is technically accurate for absolute load but silently inconsistent: a Nordic curl workout that logged 30 reps still shows "0 lbs" on the card.

This is a design decision, not necessarily a bug, but the behavior is undocumented and the frontend suppresses the tonnage line entirely when `tonnage === 0` (`app.js:3797`), so users see no tonnage label for bodyweight-only workouts. This is confusing for days with mixed bodyweight T3 + loaded T1/T2a sets only if all T1/T2a sets also have null weight (unlikely in practice). No test covers this case.

**Fix:** If bodyweight sets should contribute to tonnage, use a non-nullable weight of 0 or document the null-weight exclusion in the query comment. Alternatively, add a test that verifies the behavior when `t3.weight = NULL`.

### WR-02: `formatTMLine` is defined but never called — dead code

**File:** `frontend/app.js:3377-3385`
**Issue:** `formatTMLine(label, tms)` is defined at line 3377 in the Block History module. No call site exists anywhere in `app.js`. The function was likely intended for rendering starting TMs on block history cards, but the current `openBlockHistory` implementation never calls it — the `starting_tms` data returned by `GET /api/v1/blocks` is fetched but the TM line is never rendered on the card. This represents both dead code and a missing UI element.

**Fix:** Either call `formatTMLine` inside `openBlockHistory` after `headerTitle` is built to show starting TMs (matching the endpoint's response shape), or remove the function if the TM display is intentionally omitted from the Block History card.

### WR-03: Duration inline-edit falls back to stale `workout.duration_seconds` on `apiWrite` returning `undefined` (offline case)

**File:** `frontend/app.js:3769-3776`
**Issue:** When the duration save call goes to `apiWrite` and the network is down, `apiWrite` enqueues the write and returns `undefined` (not a Response object). The `saveBtn` handler has:

```js
await apiWrite('/api/v1/workouts/' + workout.id + '/duration', 'PATCH', { duration_seconds });
workout.duration_seconds = duration_seconds;
durationLine.textContent = formatDuration(duration_seconds);
```

There is no `if (resp)` guard here (unlike other `apiWrite` calls throughout the file). The local object update and UI update happen unconditionally, so the card optimistically updates even when the write is queued. This is inconsistent with the rest of the codebase where offline writes show an "offline banner" and do not update UI state until synced. A more significant problem: if the sync later fails (server error), `workout.duration_seconds` in memory is now wrong but no recovery path corrects it.

**Fix:** Wrap the update in the same `if (resp)` guard used elsewhere:
```js
const resp = await apiWrite('/api/v1/workouts/' + workout.id + '/duration', 'PATCH', { duration_seconds });
if (resp) {
  workout.duration_seconds = duration_seconds;
  durationLine.textContent = formatDuration(duration_seconds);
  durationLine.style.cursor = 'pointer';
} else {
  durationLine.textContent = formatDuration(workout.duration_seconds); // restore original
  durationLine.style.cursor = 'pointer';
  showToast('Duration queued for sync.');
}
```

---

## Info

### IN-01: Missing test for `block_history` field added to `GET /api/v1/rep-maxes/{lift}`

**File:** `api/tests/test_endpoints.py:385-426`
**Issue:** Phase 28 added a `block_history` key to the response of `GET /api/v1/rep-maxes/{lift}`. The existing `TestRepMaxesEndpoints.test_get_rep_maxes_by_lift` test (line 385) asserts that `"records"` is present and checks the 10RM record but does not assert `"block_history"` is present in the response dict. The new field is the second major deliverable of Phase 28 (used by the progression chart), but its presence and structure are not verified by any test.

**Fix:** Add an assertion to `test_get_rep_maxes_by_lift`:
```python
assert "block_history" in data
assert isinstance(data["block_history"], list)
```
And add a test that logs workouts across two blocks and verifies `block_history` contains two entries for the tested rep target.

### IN-02: `get_block_workouts` endpoint is not 404-guarded in tests for `TestBlockWorkoutsTonnage`

**File:** `api/tests/test_endpoints.py:1321-1451`
**Issue:** `TestBlockWorkoutsTonnage` has no test verifying that `GET /api/v1/blocks/99999/workouts` returns 404 for an unknown block. The endpoint code does guard (lines 798-800 in `main.py`), but the test class for the new tonnage functionality omits this coverage entirely. This is a minor gap given that the 404 path is not new code, but it reduces confidence that the guard is exercised through the new query path.

**Fix:** Add a test:
```python
def test_get_block_workouts_404_for_unknown_block(self, client):
    r = client.get("/api/v1/blocks/99999/workouts")
    assert r.status_code == 404
```

---

_Reviewed: 2026-05-31_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
