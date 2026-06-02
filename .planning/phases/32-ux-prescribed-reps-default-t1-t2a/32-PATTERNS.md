# Phase 32: UX — Prescribed Reps Default in Reps Field (T1/T2a) - Pattern Map

**Mapped:** 2026-06-02
**Files analyzed:** 1 (modification only)
**Analogs found:** 1 / 1

## File Classification

| File | Role | Data Flow | Closest Analog | Match Quality |
|------|------|-----------|----------------|---------------|
| `frontend/app.js` | UI/View | event-driven | `frontend/app.js` (T3C ghost reps pattern) | exact |

## Pattern Assignments

### `frontend/app.js` (UI/View, event-driven) — Modifications to Two Existing Functions

**Primary Analog:** `frontend/app.js` — T3C ghost reps pattern (already implemented and proven)

#### Pattern 1: Ghost Reps Behavior Function (Reuse as-is)

**Source:** `frontend/app.js` lines 1743–1754

The `applyGhostRepBehavior` function is already implemented and will be reused without modification:

```javascript
function applyGhostRepBehavior(input, defaultValue) {
  input.addEventListener('focus', () => {
    if (input.value === String(defaultValue)) {
      input.value = '';
    }
  });
  input.addEventListener('blur', () => {
    if (input.value.trim() === '') {
      input.value = defaultValue;
    }
  });
}
```

**Key characteristics:**
- Converts `defaultValue` to string for comparison (handles type coercion)
- Clears field on focus if it contains the default value
- Restores default on blur if field is empty

---

#### Pattern 2: Modification to `makeWorkUpRow` Function

**Source:** `frontend/app.js` lines 1245–1333

**Location to modify:** After line 1267 (after the conditional that restores saved reps)

**Existing code (lines 1262–1268):**
```javascript
const repsInput = document.createElement('input');
repsInput.type = 'text';
repsInput.inputMode = 'numeric';
repsInput.className = 'input-reps';
repsInput.placeholder = 'reps';
if (set.reps !== null && set.reps !== undefined) repsInput.value = set.reps;
row.appendChild(repsInput);
```

**What to add:** Insert ghost behavior application after the reps input is appended (before line 1270):

```javascript
// NEW: Apply ghost reps behavior for T1 work-up (Phase 32)
if (!set.reps && appState.prescription && appState.prescription.t1 && appState.prescription.t1.find_rm) {
  repsInput.value = appState.prescription.t1.find_rm;
  applyGhostRepBehavior(repsInput, appState.prescription.t1.find_rm);
}
```

**Inline context (what the modified section will look like):**
```javascript
const repsInput = document.createElement('input');
repsInput.type = 'text';
repsInput.inputMode = 'numeric';
repsInput.className = 'input-reps';
repsInput.placeholder = 'reps';
if (set.reps !== null && set.reps !== undefined) repsInput.value = set.reps;
else {
  // NEW: Apply ghost reps behavior for T1 work-up (Phase 32)
  if (appState.prescription && appState.prescription.t1 && appState.prescription.t1.find_rm) {
    repsInput.value = appState.prescription.t1.find_rm;
    applyGhostRepBehavior(repsInput, appState.prescription.t1.find_rm);
  }
}
row.appendChild(repsInput);
```

**Safety checks:**
- Only apply ghost if set has no saved reps (`!set.reps`)
- Guard against undefined `appState.prescription.t1.find_rm` with multiple null checks
- Preserves existing saved reps (does not overwrite with ghost)

---

#### Pattern 3: Modification to `renderT2aSection` Function

**Source:** `frontend/app.js` lines 1705–1741

**Location to modify:** After line 1721 (after `content.appendChild(row)` in the loop)

**Existing code (lines 1719–1731):**
```javascript
for (let i = 0; i < t2a.sets; i++) {
  const row = makeSetRow(i + 1, t2a.weight, null, {});
  content.appendChild(row);

  if (appState.draft && appState.draft.t2a) {
    appState.draft.t2a.sets.push({
      setNumber: i + 1,
      repsTarget: t2a.reps,
      repsActual: null,
      completed: false
    });
  }
}
```

**What to add:** After `content.appendChild(row)` but before the draft initialization:

```javascript
// NEW: Apply ghost reps behavior for T2a working sets (Phase 32)
const repsInput = row.querySelector('.input-reps');
if (repsInput && appState.prescription && appState.prescription.t2a && appState.prescription.t2a.reps) {
  repsInput.value = appState.prescription.t2a.reps;
  applyGhostRepBehavior(repsInput, appState.prescription.t2a.reps);
}
```

**Inline context (what the modified section will look like):**
```javascript
for (let i = 0; i < t2a.sets; i++) {
  const row = makeSetRow(i + 1, t2a.weight, null, {});
  content.appendChild(row);

  // NEW: Apply ghost reps behavior for T2a working sets (Phase 32)
  const repsInput = row.querySelector('.input-reps');
  if (repsInput && appState.prescription && appState.prescription.t2a && appState.prescription.t2a.reps) {
    repsInput.value = appState.prescription.t2a.reps;
    applyGhostRepBehavior(repsInput, appState.prescription.t2a.reps);
  }

  if (appState.draft && appState.draft.t2a) {
    appState.draft.t2a.sets.push({
      setNumber: i + 1,
      repsTarget: t2a.reps,
      repsActual: null,
      completed: false
    });
  }
}
```

**Safety checks:**
- Query selector `.input-reps` returns the reps input created by `makeSetRow`
- Guard against undefined `appState.prescription.t2a.reps` with multiple null checks
- Apply after row is appended (DOM is ready for event listener attachment)

---

## Shared Patterns

### Data Binding (Module-Level State)
**Source:** `frontend/app.js` lines 7–11

The `appState` object holds prescription data populated by `renderWorkout()`:

```javascript
const appState = {
  block: null,
  prescription: null,
  draft: null
};
```

**Apply to:** Both T1 and T2a modifications
- `appState.prescription.t1.find_rm` — T1 prescribed reps (varies by week)
- `appState.prescription.t2a.reps` — T2a prescribed reps (varies by week)

These are populated before `renderWorkUpSection` and `renderT2aSection` are called.

### Event Listener Pattern (Focus/Blur)
**Source:** `frontend/app.js` lines 1270–1282 (existing change listeners in `makeWorkUpRow`)

The project uses a common pattern for input fields:
- `addEventListener('change', ...)` for value changes
- `addEventListener('blur', ...)` for end-of-edit actions (save draft, update displays)

**Important:** The ghost reps listener is attached via `applyGhostRepBehavior` and will not interfere with existing listeners. Multiple listeners on the same event work in call order.

### DOM Manipulation Pattern
**Source:** `frontend/app.js` lines 1106–1175 (entire `makeSetRow` function)

Standard pattern used throughout:
```javascript
const element = document.createElement('tagName');
element.className = 'css-class-names';
element.textContent = 'content';
element.addEventListener('event', callback);
row.appendChild(element);
```

**Apply to:** Both modifications reuse `makeSetRow` (no changes to it), which already handles DOM creation correctly.

---

## No Analog Found

None. Phase 32 reuses the proven `applyGhostRepBehavior` pattern from T3C (Phase 25). No new architectural patterns are required.

---

## Metadata

**Analog search scope:** 
- Searched `frontend/app.js` for event-driven UI patterns
- Found exact match: T3C ghost reps implementation (lines 1682–1688)
- Analogs ranked by: role match (UI/View) + data flow match (event-driven) + existing code reuse

**Files scanned:** 1 (`frontend/app.js`)

**Pattern extraction date:** 2026-06-02

**Validation against RESEARCH.md:**
- All patterns from RESEARCH.md Code Examples section (lines 227–327) are confirmed in codebase
- `applyGhostRepBehavior` function signature (line 1743) matches example usage
- `makeWorkUpRow` and `renderT2aSection` function signatures and call sites verified
- `appState.prescription` structure (lines 7–11, populated by `renderWorkout`) confirmed as data source
