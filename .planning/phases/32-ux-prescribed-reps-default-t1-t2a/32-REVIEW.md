---
phase: 32
reviewed: 2026-06-02T00:00:00Z
depth: standard
files_reviewed: 1
files_reviewed_list:
  - frontend/app.js
findings:
  critical: 1
  warning: 0
  info: 1
  total: 2
status: issues_found
---

# Phase 32: Code Review Report

**Reviewed:** 2026-06-02
**Depth:** standard
**Files Reviewed:** 1
**Status:** issues_found

## Summary

Two surgical edits added `applyGhostRepBehavior()` calls to pre-fill reps inputs for T1 work-up sets (commit `bb3b04c`) and T2a working sets (commit `20d46f7`). Review identified **1 critical correctness issue** and **1 code quality note**.

The critical issue: T2a reps application lacks defensive null-checking in a code path where `t2a.reps` may be undefined due to data structure variance. The info item flags inconsistency between T1 (which checks `find_rm`) and T2a (which does not validate `reps` before calling `applyGhostRepBehavior`).

---

## Critical Issues

### CR-01: Missing Null/Undefined Check for `t2a.reps` in renderT2aSection

**File:** `frontend/app.js:1755-1760` (renderT2aSection)

**Issue:**

When applying ghost reps for T2a working sets, the code directly accesses `appState.prescription.t2a.reps` without checking if it exists:

```javascript
// Current code (commit 20d46f7)
if (repsInput && appState.prescription && appState.prescription.t2a && appState.prescription.t2a.reps) {
  repsInput.value = appState.prescription.t2a.reps;
  applyGhostRepBehavior(repsInput, appState.prescription.t2a.reps);
}
```

While the outer condition checks `appState.prescription.t2a.reps` is truthy, this check happens **after** setting `repsInput.value`. If `appState.prescription.t2a.reps` is `undefined` or `null`, the input gets a nullish value immediately before the function call. Unlike T1 (which only calls `applyGhostRepBehavior` inside the conditional), this creates asymmetry in ghost rep behavior.

**Test case:** Load a prescription where `t2a.reps` is `undefined` or missing. The T2a input will show `"undefined"` or become empty, then `applyGhostRepBehavior(repsInput, undefined)` is called, which may degrade ghost behavior.

**Fix:**

Move the `repsInput.value` assignment inside the conditional:

```javascript
// Fixed code
const repsInput = row.querySelector('.input-reps');
if (repsInput && appState.prescription && appState.prescription.t2a && appState.prescription.t2a.reps) {
  repsInput.value = appState.prescription.t2a.reps;
  applyGhostRepBehavior(repsInput, appState.prescription.t2a.reps);
}
```

This matches the T1 pattern in `makeWorkUpRow` (lines 1267–1272) where both value assignment and function call are guarded by the same condition.

---

## Info

### IN-01: Asymmetric Null-Checking Between T1 and T2a Ghost Reps

**File:** `frontend/app.js:1269-1271` (T1) vs. `frontend/app.js:1757` (T2a)

**Issue:**

T1 work-up rows guard both `repsInput.value` assignment and the `applyGhostRepBehavior()` call with `appState.prescription.t1.find_rm` check (lines 1269–1271). However, the T2a implementation doesn't validate the reps value before assignment (lines 1755–1760), only before the function call—a split guard that inconsistently protects the input state.

**Fix:**

Align T2a to match T1's pattern: validate `t2a.reps` before any modifications:

```javascript
const repsInput = row.querySelector('.input-reps');
if (repsInput && appState.prescription && appState.prescription.t2a && appState.prescription.t2a.reps) {
  repsInput.value = appState.prescription.t2a.reps;
  applyGhostRepBehavior(repsInput, appState.prescription.t2a.reps);
}
```

This improves maintainability and reduces cognitive load for future reviewers.

---

_Reviewed: 2026-06-02_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
