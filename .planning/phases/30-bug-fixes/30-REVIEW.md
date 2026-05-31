---
phase: 30-bug-fixes
reviewed: 2026-05-30T00:00:00Z
depth: standard
files_reviewed: 6
files_reviewed_list:
  - api/main.py
  - api/prescription.py
  - docker-compose.yml
  - frontend/app.js
  - frontend/index.html
  - frontend/nginx.conf
findings:
  critical: 1
  warning: 2
  info: 0
  total: 3
status: issues_found
---

# Phase 30: Code Review Report

**Reviewed:** 2026-05-30
**Depth:** standard
**Files Reviewed:** 6
**Status:** issues_found

## Summary

Phase 30 introduced five targeted bug fixes. Four of the five fixes are implemented
correctly:

- **030-03** (prescription.py T2b payload): `block.get(t2b_exercise_col)` is correct and
  the fix is sound.
- **030-04** (CSP / JS extraction): All inline JS moved to `app.js`; `script-src 'self'`
  in nginx.conf has no `unsafe-inline`; no residual inline event handlers found in
  index.html.
- **030-05** (healthcheck timeout): `urlopen(..., timeout=5)` matches Docker's
  `timeout: 5s`. Both are consistent.

The remaining two fixes introduce or expose defects:

- **030-01 / 030-02 interact**: `handleSaveT1TMs` was fixed to call `response.json()`
  (030-01 correct), but the same function still uses `parseFloat()` while the API model
  was simultaneously changed to `int` (030-02). A user entering a fractional TM value
  (decimal input is permitted by the HTML `inputmode="decimal"`) causes a Pydantic 422
  rejection.
- The offline-path optimistic state update in `handleSaveT1TMs` is always followed by a
  success toast regardless of whether the write succeeded or was queued — inconsistent
  with the T2 TM path.

---

## Critical Issues

### CR-01: `handleSaveT1TMs` sends float to int API endpoint — 422 on decimal input

**File:** `frontend/app.js:3882-3893`

**Issue:** `handleSaveT1TMs` reads TM input values with `parseFloat()`. The API endpoint
`PUT /api/v1/blocks/{id}/tms` accepts a `T1TmUpdate` Pydantic model where all four TM
fields are declared as `int = Field(gt=0)` (changed by fix 030-02). Pydantic v2 coerces
whole-number floats (e.g. `225.0`) to `int`, but rejects fractional floats (e.g. `225.5`)
with a 422 error (`int_from_float` validation error). The HTML inputs use
`inputmode="decimal"` which explicitly invites decimal entry, so a user who types `225.5`
hits a 422 and sees the generic "Failed to save T1 TMs" message. The offline fallback at
line 3899 also stores floats into `appState.block`, diverging from the int values the
server would return.

This is a direct interaction bug between fixes 030-01 and 030-02.

**Fix:** Replace `parseFloat()` with `parseInt(..., 10)` for T1 TM inputs (T1 TMs are
always whole-number pounds). Optionally also change the input `inputmode` to `numeric`
to guide mobile users away from decimal entry:

```javascript
// frontend/app.js:3882-3885
const squat    = parseInt(document.getElementById('settings-tm-squat').value, 10);
const bench    = parseInt(document.getElementById('settings-tm-bench').value, 10);
const deadlift = parseInt(document.getElementById('settings-tm-deadlift').value, 10);
const ohp      = parseInt(document.getElementById('settings-tm-ohp').value, 10);
```

And in `frontend/index.html` (lines 1378-1391), change `inputmode="decimal"` to
`inputmode="numeric"` for the four T1 TM settings inputs, consistent with how T1 TM
inputs work in the block-creation form (lines 1233-1247 already use `inputmode="numeric"`).

---

## Warnings

### WR-01: Offline-queued T1 TM save always shows success toast

**File:** `frontend/app.js:3894-3901`

**Issue:** When `apiWrite` queues the write due to a network error (TypeErrors), it
returns `undefined`. The check at line 3895 (`if (response)`) is false so the code
falls into the else-branch at line 3899 (optimistic state update). Execution then falls
through to line 3901 unconditionally: `showToast('T1 TMs saved', 'success')`. This
means a user who is offline sees "T1 TMs saved" even though the write was only queued —
the banner-offline indicator appears simultaneously, giving contradictory feedback.

By contrast, `handleSaveT2TMs` (line 3922-3928) uses the `putT2aTMs` wrapper which
returns `null` on queue, and shows an error toast in that branch. The two paths are
inconsistent.

**Fix:** Gate the success toast on a confirmed network response:

```javascript
// frontend/app.js:3894-3901
const response = await apiWrite('/api/v1/blocks/' + appState.block.id + '/tms', 'PUT', payload);
if (response) {
  const updatedBlock = await response.json();
  Object.assign(appState.block, updatedBlock);
  showToast('T1 TMs saved', 'success');
} else {
  // queued — apply optimistic update, show queued message
  Object.assign(appState.block, payload);
  showToast('Offline — TMs queued for sync', 'info');
}
```

---

### WR-02: `handleSaveT1TMs` accesses `appState.block.id` without null-guard

**File:** `frontend/app.js:3894`

**Issue:** The Settings view's T1 TM section (`details-settings-t1` in index.html
line 1372) is always rendered in the DOM and is not conditionally hidden when no active
block exists. Only the `details-active-block` and `details-edit-exercises` sections are
hidden when `appState.block` is null (lines 3861-3862). A user in the no-block empty
state can navigate to Settings and press "Save T1 TM", causing a TypeError at line 3894
(`Cannot read properties of null (reading 'id')`).

The catch block at line 3902 will catch this TypeError and show the generic "Failed to
save T1 TMs" error, but the root cause is the missing guard rather than a real save
failure. The T2 TM path has the same gap.

**Fix:** Add an early return if no block is loaded:

```javascript
async function handleSaveT1TMs() {
  if (!appState.block) {
    showToast('No active block', 'error');
    return;
  }
  // ... rest of function
```

Alternatively, hide `details-settings-t1` when no block exists (alongside the existing
hide logic for `details-active-block` at line 3861):

```javascript
// frontend/app.js:3861
document.getElementById('details-settings-t1').style.display = 'none';
```

---

_Reviewed: 2026-05-30_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
