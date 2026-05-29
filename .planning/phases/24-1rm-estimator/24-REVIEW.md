---
phase: 24-1rm-estimator
reviewed: 2026-05-29T00:00:00Z
depth: standard
files_reviewed: 1
files_reviewed_list:
  - frontend/index.html
findings:
  critical: 2
  warning: 3
  info: 1
  total: 6
status: issues_found
---

# Phase 24: 1RM Estimator — Code Review Report

**Reviewed:** 2026-05-29
**Depth:** standard
**Files Reviewed:** 1
**Status:** issues_found

## Summary

Phase 24 adds 1RM estimation to the PR Board (5th column "Proj. 1RM") and the work-up section display. The implementation uses the Epley formula with rep-based guarding, and supports both T1 and T2b work-up sections.

**Critical issues found:**
1. Missing guard for T2b `updateProjRMDisplay()` call — function only updates T1, breaks T2b display.
2. DOM element leak — `#t1-proj-rm` created on every render without removal, accumulates in the DOM.

**Warnings found:**
1. Formula edge case: reps=0 passes the guard but causes NaN in output.
2. Inconsistent rounding in PR Board vs. T1 work-up display.
3. Missing null safety in PR Board cell when record is present but weight unparseable.

---

## Critical Issues

### CR-01: T2b Projected 1RM Not Displayed

**File:** `frontend/index.html:3429-3445`

**Issue:** The `updateProjRMDisplay()` function only updates the `#t1-proj-rm` element (hardcoded in the selector at line 3430). When T2b work-up sets are edited, `updateProjRMDisplay()` is called (line 3011 in `makeT2bWorkUpRow`), but the function has no corresponding `#t2b-proj-rm` element to update. This breaks user feedback in the T2b section.

The T2b section renders a title but never appends a projected 1RM display element (unlike T1 at lines 3962-3968), so the call at line 3011 is a silent no-op.

**Fix:**
1. Create a `#t2b-proj-rm` element in `renderT2bSection()` (after the mark-complete button, line 3108).
2. Modify `updateProjRMDisplay()` to accept an optional section parameter, or create a separate `updateT2bProjRMDisplay()` function.

**Option A (separate function):**
```javascript
function updateT2bProjRMDisplay() {
  const el = document.getElementById('t2b-proj-rm');
  if (!el) return;
  const starredSet = t2bWorkUpSets.find(s => s.isRM);
  if (!starredSet) {
    el.textContent = '';
    return;
  }
  const w = parseFloat(starredSet.weight);
  const r = parseInt(starredSet.reps, 10);
  const proj = estimateOneRM(w, r);
  if (proj === null) {
    el.textContent = '';
  } else {
    el.textContent = 'Projected 1RM: ~' + proj + ' lbs';
  }
}
```

And call it from line 3011:
```javascript
inp.addEventListener('change', () => {
  // ... existing code ...
  updateT2bProjRMDisplay();  // Add this line
});
```

**Option B (parameterized function):**
```javascript
function updateProjRMDisplay(workUpSets = workUpSets, elementId = 't1-proj-rm') {
  const el = document.getElementById(elementId);
  if (!el) return;
  const starredSet = workUpSets.find(s => s.isRM);
  if (!starredSet) {
    el.textContent = '';
    return;
  }
  const w = parseFloat(starredSet.weight);
  const r = parseInt(starredSet.reps, 10);
  const proj = estimateOneRM(w, r);
  if (proj === null) {
    el.textContent = '';
  } else {
    el.textContent = 'Projected 1RM: ~' + proj + ' lbs';
  }
}
```

Then call with: `updateProjRMDisplay(t2bWorkUpSets, 't2b-proj-rm')` at line 3011.

---

### CR-02: DOM Element Leak — #t1-proj-rm Created on Every Render

**File:** `frontend/index.html:3962-3968`

**Issue:** In `renderWorkUpSection()`, a new `#t1-proj-rm` element is created and appended every time the function runs (line 3962-3968). Since `renderWorkUpSection()` is called on every set addition/deletion/re-render (lines 2949, 3031, 3885), the element accumulates in the DOM without being cleaned.

**Evidence:**
- Line 3933: `content.innerHTML = ''` clears the section content, but then line 3962 creates a new `#t1-proj-rm` and appends it.
- Each call to `renderWorkUpSection()` appends another `#t1-proj-rm` element.
- The `updateProjRMDisplay()` function at line 3430 queries by ID: `document.getElementById('t1-proj-rm')` always returns the **first matching element** in the DOM, leaving subsequent duplicates orphaned.

**Consequence:**
- Memory leak: DOM elements accumulate over a long workout session.
- Potential UI glitch if CSS or event handlers reference multiple instances.

**Fix:**
Remove the existing element before appending:
```javascript
// Line 3962, before creating the new element:
const existingProj = document.getElementById('t1-proj-rm');
if (existingProj) existingProj.remove();

const projRMEl = document.createElement('div');
projRMEl.id = 't1-proj-rm';
// ... rest of the code
```

Alternatively, only create it once (move outside the render function into DOM initialization), or check existence:
```javascript
let projRMEl = document.getElementById('t1-proj-rm');
if (!projRMEl) {
  projRMEl = document.createElement('div');
  projRMEl.id = 't1-proj-rm';
  projRMEl.style.color = 'var(--color-text-secondary)';
  projRMEl.style.fontSize = 'var(--font-size-label)';
  projRMEl.style.marginTop = 'var(--space-sm)';
  content.appendChild(projRMEl);
}
updateProjRMDisplay();
```

---

## Warnings

### WR-01: Formula Guard Does Not Block r=0

**File:** `frontend/index.html:3424`

**Issue:** The guard `r > 15` at line 3424 allows `r=0` (zero reps). The Epley formula `w * (1 + r/30)` with `r=0` produces:
```
w * (1 + 0/30) = w * 1 = w
```

While mathematically correct (0 reps = 1RM = weight), this is semantically wrong in strength training context. A user entering 0 reps likely made a mistake, not attempted a true 1RM. The function returns a value instead of null, which may mislead the user.

**Expected behavior:** `r <= 0` should return `null` (invalid), not a weight estimate.

**Fix:**
```javascript
function estimateOneRM(w, r) {
  if (!isFinite(w) || !isFinite(r) || w <= 0 || r <= 0 || r > 15) return null;
  if (r === 1) return Math.round(w);
  return Math.round(w * (1 + r / 30));
}
```

The guard already checks `w <= 0`, so add `r <= 0`:
```javascript
if (!isFinite(w) || !isFinite(r) || w <= 0 || r <= 0 || r > 15) return null;
```

---

### WR-02: Inconsistent Rounding Between PR Board and Work-up Display

**File:** `frontend/index.html:4444 vs. 3439`

**Issue:** PR Board 5th column (line 4444-4445) and work-up display (line 3439-3443) both call `estimateOneRM()`, but rounding differs slightly:

**PR Board:**
```javascript
const proj = estimateOneRM(parseFloat(record.weight), reps);
tdProj.textContent = proj !== null ? proj + ' lbs' : '—';
```
Returns: `340 lbs` (rounded by estimateOneRM)

**Work-up:**
```javascript
const proj = estimateOneRM(w, r);
el.textContent = 'Projected 1RM: ~' + proj + ' lbs';
```
Returns: `Projected 1RM: ~340 lbs` (same rounding, but different label style)

The rounding is consistent, but the **display format differs**:
- Work-up: `"Projected 1RM: ~340 lbs"`
- PR Board: `"340 lbs"`

This is a minor UX inconsistency. The "~" symbol and "Projected 1RM:" label are only in work-up, not PR Board. Users may not realize the PR Board 5th column is estimated.

**Fix:** Add a tooltip or header clarification to the PR Board "Proj. 1RM" column, or keep both displays consistent (both with ~ or both without).

**Current header (line 1471):**
```html
<th>Proj. 1RM</th>
```

Suggested: Keep the header but ensure both displays use "~" to indicate estimation.

---

### WR-03: Null Safety — Missing Check When Record.weight Unparseable

**File:** `frontend/index.html:4441-4446`

**Issue:** In the PR Board table rendering, line 4444 calls:
```javascript
const proj = estimateOneRM(parseFloat(record.weight), reps);
```

If `record.weight` is a non-numeric string (e.g., `"abc"`), `parseFloat()` returns `NaN`. The `estimateOneRM()` function checks `!isFinite(w)` and returns `null` correctly. But the code assumes `proj !== null` before rendering:
```javascript
tdProj.textContent = proj !== null ? proj + ' lbs' : '—';
```

This is **actually safe** because of the guard, but it's fragile. If the API returns a malformed weight string (e.g., from data corruption), the cell displays "—" silently without logging or warning the user.

**Risk:** Silent data quality issue. A null from estimateOneRM hides the underlying malformed record.

**Fix:** Log a warning when weight is unparseable:
```javascript
const w = parseFloat(record.weight);
if (!isFinite(w)) {
  console.warn(`PR record ${record.id} has unparseable weight: ${record.weight}`);
  tdProj.textContent = '—';
} else {
  const proj = estimateOneRM(w, reps);
  tdProj.textContent = proj !== null ? proj + ' lbs' : '—';
}
```

Or add a data-validation layer upstream in the API response.

---

## Info

### IN-01: T2b Work-up Element ID Naming Convention

**File:** `frontend/index.html:3962, 3071-3082`

**Issue:** The T1 projected 1RM element uses ID `t1-proj-rm` (lowercase, hyphenated), but there is no corresponding `t2b-proj-rm` in the T2b section. If a `t2b-proj-rm` is added (per CR-01), the naming is inconsistent with T1's pattern.

**Suggestion:** Standardize naming:
- `t1-proj-rm` (for T1)
- `t2b-proj-rm` (for T2b, consistent prefix style)

Or consider a more generic approach using data attributes:
```javascript
<div data-section="t1" data-display="proj-rm" class="proj-rm-display">
```

This is minor but aids future refactoring and clarity.

---

## Summary of Findings

| ID | Type | Severity | Summary |
|----|------|----------|---------|
| CR-01 | Bug | **CRITICAL** | T2b projected 1RM never displayed (missing element + function update) |
| CR-02 | Bug | **CRITICAL** | `#t1-proj-rm` DOM element leak (created on every render without removal) |
| WR-01 | Logic | **WARNING** | Formula guard allows r=0, producing potentially misleading estimate |
| WR-02 | UX | **WARNING** | Inconsistent display format between PR Board and work-up (missing "~" label) |
| WR-03 | Robustness | **WARNING** | Silent failure if API returns unparseable weight in PR record |
| IN-01 | Style | **INFO** | Inconsistent naming if T2b element ID added (minor) |

---

_Reviewed: 2026-05-29_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
