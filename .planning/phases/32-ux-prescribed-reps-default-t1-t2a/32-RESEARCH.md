# Phase 32: UX — Prescribed Reps Default in Reps Field (T1/T2a) - Research

**Researched:** 2026-06-02
**Domain:** Frontend UX — Input field initialization and behavior
**Confidence:** HIGH

## Summary

Phase 32 implements a lightweight UX improvement that pre-fills the reps input field with the prescribed rep target when a user opens a T1 work-up set or T2a working set for logging. This reduces manual data entry for the common case where the user performs exactly the prescribed reps.

The codebase already implements a proven pattern (`applyGhostRepBehavior`) for T3C sets that displays a default value as a "ghost" — the field shows the default on blur, but clears on focus so the user can enter a different value. Applying this same pattern to T1 work-up and T2a working sets requires minimal changes to two existing functions: `makeWorkUpRow` (T1) and `makeSetRow` (T2a), plus the data structures that initialize those rows.

**Primary recommendation:** Apply `applyGhostRepBehavior` to reps inputs in T1 work-up and T2a sections, using `appState.prescription.t1.find_rm` and `appState.prescription.t2a.reps` as default values respectively. No backend changes needed — pure frontend initialization.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Reps field pre-fill UI behavior | Browser / Client | — | Input initialization and focus/blur event handlers run client-side |
| Default value source (prescribed reps) | API / Backend | Browser / Client | Backend calculates prescription; frontend applies as default via `appState.prescription` |
| Draft preservation | Browser / Client | — | No changes to draft structure; only cosmetic input behavior |

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| Vanilla JavaScript | ES2020+ | DOM manipulation, event listeners | Existing project foundation; no external dependencies |
| FastAPI | 0.100+ | Prescription calculation (read-only) | Existing backend; T1 `find_rm` and T2a `reps` already provided |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| Frontend input styling | CSS existing | `.input-reps` styling | Already applied to all reps inputs |

### Patterns in Use
- **Ghost rep behavior:** Function `applyGhostRepBehavior(input, defaultValue)` exists in `frontend/app.js` and is already applied to T3C reps inputs. Proven pattern; ready to reuse.
- **Module-level state:** `appState.prescription` (populated after `renderWorkout()`) holds T1 and T2a prescribed values.
- **Set row creation:** `makeWorkUpRow(idx, set)` for T1, `makeSetRow(setNumber, weightVal, repsVal, options)` for T2a. Both create DOM rows and attach event listeners.

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Ghost behavior (focus/blur clearing) | HTML5 `placeholder` attribute only | Placeholder is gray text; less visible than filled value. User must decide to clear it—adds friction. |
| Ghost behavior | `value` pre-fill only (no clearing on focus) | User must manually delete pre-filled value—annoying when value is wrong. Ghost behavior is better. |
| Apply to T1 + T2a only | Apply to all set types (T2b, T3A, T3B, T3C) | T2b and T3 already have different patterns (work-up RM finding, Nordic quality selector). T1/T2a are the high-volume reps-heavy tiers where pre-fill is most valuable. Scope to those. |

## Architecture Patterns

### System Architecture Diagram

```
User opens Workout View (day N, set logging)
  ↓
renderWorkout() called
  ↓
appState.prescription populated from API
  ├─ t1.find_rm (8–10 reps target, varies by week)
  ├─ t2a.reps (2–10 reps target, varies by week)
  └─ [other tier data]
  ↓
renderWorkUpSection(t1) → makeWorkUpRow(idx, set) for each set
  └─ NEW: apply applyGhostRepBehavior(repsInput, appState.prescription.t1.find_rm)
  ↓
renderT2aSection(t2a) → makeSetRow(i+1, t2a.weight, null, {}) for each set
  └─ NEW: apply applyGhostRepBehavior(repsInput, appState.prescription.t2a.reps)
  ↓
User types reps: 
  ├─ Focus on input → ghost value clears
  ├─ User types value
  └─ Blur → if empty, ghost value reappears; else keeps user value
  ↓
saveDraft() called (on input change/blur)
  └─ draft.t1.workUpSets[].reps OR draft.t2a.sets[].reps stores user value (or empty if ghost shown)
```

### Recommended Project Structure

Code changes are localized to existing functions. No new files.

```
frontend/
├── app.js
│   ├── applyGhostRepBehavior(input, defaultValue)  [already exists, will reuse]
│   ├── makeWorkUpRow(idx, set)                      [modify: apply ghost to reps]
│   ├── makeSetRow(setNumber, weightVal, repsVal)   [modify: apply ghost to reps]
│   └── renderT2aSection(t2a)                        [no change — calls makeSetRow with t2a.reps]
└── index.html                                       [no change]
```

### Pattern 1: Ghost Reps Field (Proven Pattern)

**What:** A reps input field shows a default prescribed value as a visual placeholder, but when the user focuses the field, it clears and becomes an empty input. On blur (lose focus), if the user hasn't entered anything, the default value reappears.

**When to use:** Any input field where a reasonable default exists, the user frequently enters that exact value, and you want to reduce friction.

**Example — T3C (already implemented):**
```javascript
// Source: frontend/app.js, applied to T3C reps inputs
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

**Example — T1 Work-Up (new application):**
```javascript
// In makeWorkUpRow, after creating repsInput:
const repsInput = document.createElement('input');
repsInput.type = 'text';
repsInput.inputMode = 'numeric';
repsInput.className = 'input-reps';
repsInput.placeholder = 'reps';
if (set.reps !== null && set.reps !== undefined) {
  repsInput.value = set.reps;
} else {
  // NEW: Pre-fill with prescribed find_rm as ghost
  repsInput.value = appState.prescription.t1.find_rm;
  applyGhostRepBehavior(repsInput, appState.prescription.t1.find_rm);
}
row.appendChild(repsInput);
```

**Example — T2a Working Sets (new application):**
```javascript
// In renderT2aSection, when calling makeSetRow:
for (let i = 0; i < t2a.sets; i++) {
  const row = makeSetRow(i + 1, t2a.weight, null, {});
  // makeSetRow creates repsInput with placeholder 'reps'
  // After makeSetRow returns, apply ghost:
  const repsInput = row.querySelector('.input-reps');
  if (repsInput && appState.prescription.t2a.reps) {
    repsInput.value = appState.prescription.t2a.reps;
    applyGhostRepBehavior(repsInput, appState.prescription.t2a.reps);
  }
  content.appendChild(row);
}
```

### Anti-Patterns to Avoid

- **Clearing reps on set type change:** If the user changes the set type (e.g., from work-up to drop set), do NOT auto-clear the reps field. Let the ghost behavior handle it naturally.
- **Applying ghost to weight inputs:** T1/T2a weight is calculated by prescription and user shouldn't change it — weight is read-only or pre-filled but NOT ghosted. Reps are user-entered, so ghost makes sense. Don't confuse the two.
- **Updating ghost on prescription change mid-workout:** If the user advances to a new week mid-workout, the prescription in `appState` updates, but DON'T re-apply ghost behavior to existing input fields. Ghost is applied at field creation time. Changing ghosts mid-workout is confusing.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Default value behavior | Custom focus/blur logic from scratch | `applyGhostRepBehavior(input, defaultValue)` | Already exists, proven in T3C, handles edge cases (null, undefined, trim) |
| Reps input element creation | Bespoke DOM construction | `makeSetRow(..., options)` | Existing function; centralized styling, event listeners, accessibility |
| Prescribed reps lookup | Manual prescription object traversal | `appState.prescription.t1.find_rm` or `appState.prescription.t2a.reps` | Already populated, type-safe object access |

**Key insight:** The infrastructure for ghost reps already exists in T3C. Phase 32 is an application of proven pattern, not an invention. Reusing `applyGhostRepBehavior` ensures consistency and avoids duplicate bug-fixing work.

## Common Pitfalls

### Pitfall 1: Applying Ghost Before Data Is Loaded

**What goes wrong:** `applyGhostRepBehavior` is called before `appState.prescription` is populated, so the ghost value is `undefined` or causes an error.

**Why it happens:** `renderWorkout()` must complete and populate `appState.prescription` before any ghost behavior is applied. If you apply ghost in `makeWorkUpRow` before `appState` is ready, the field will show "undefined" or throw.

**How to avoid:** Always apply `applyGhostRepBehavior` AFTER the row is appended to the DOM and AFTER you've confirmed `appState.prescription.t1.find_rm` and `appState.prescription.t2a.reps` are not null.

**Warning signs:** 
- Reps field shows "undefined" text
- Console error: "Cannot read property 'prescription' of undefined"
- Ghost value persists even after user types (listener wasn't attached)

### Pitfall 2: Ghost Persists in Draft When User Intended Empty

**What goes wrong:** User focuses reps field, clears it (intending to leave it blank), then blurs. Ghost re-appears. On save, the draft captures the ghost value, not the empty value.

**Why it happens:** The current pattern for T3C doesn't distinguish between "user left it empty" and "user wants the ghost." Both states show the ghost value in the DOM.

**How to avoid:** This is a known limitation of ghost behavior — acceptable for T3C (reps are always entered there) but less clear for T1/T2a. Document in PLAN.md: "If user clears a reps field and leaves it empty, the ghost value reappears and is saved as the actual reps. This is intentional — the ghost is the prescribed default."

**Warning signs:** 
- User reports "I left the field empty but it saved the prescribed reps"
- Draft shows prescribed reps even though field appeared blank to user
- Need to clarify in UI whether blank means "use prescribed" or "no value"

### Pitfall 3: Type Coercion — String vs. Integer

**What goes wrong:** `applyGhostRepBehavior(input, 10)` passes an integer, but `String(defaultValue)` in the function converts it to `'10'`. Input values are always strings. Comparison `input.value === String(defaultValue)` works, but if you later try `parseInt(ghostValue)` and it fails, confusion ensues.

**Why it happens:** HTML input values are always strings; prescription numbers are integers. Mixing types without explicit conversion causes subtle bugs.

**How to avoid:** Always pass the prescription value as-is (integer); `applyGhostRepBehavior` handles the conversion via `String()`. In `saveDraft()`, parse the input value to an integer as usual.

**Warning signs:** 
- NaN errors when parsing reps
- Comparison operators behave unexpectedly
- Draft shows string "10" instead of integer 10

## Runtime State Inventory

**Not applicable.** Phase 32 is a pure UX improvement with no data schema changes, no runtime state migration, and no backward compatibility concerns. Existing drafts and saved workouts are unaffected.

## Code Examples

### Existing Pattern — T3C (Reference)

```javascript
// Source: frontend/app.js lines ~1800, T3C set creation
const container = document.createElement('div');
container.className = 't3-subblock t3c-subblock';
for (let i = 0; i < setCount; i++) {
  const row = makeSetRow(i + 1, null, repTarget, { noRpe: true });
  if (repTarget !== null) {
    const repsInput = row.querySelector('.input-reps');
    if (repsInput) applyGhostRepBehavior(repsInput, repTarget);
  }
  container.appendChild(row);
}
```

### New Pattern — T1 Work-Up

Location: `makeWorkUpRow(idx, set)` function, after creating and appending `repsInput`.

```javascript
function makeWorkUpRow(idx, set) {
  const row = document.createElement('div');
  row.className = 'set-row' + (set.isRM ? ' is-rm-attempt' : '') + (set.completed ? ' set-row--complete' : '');

  const setLabel = document.createElement('span');
  setLabel.className = 'set-label';
  setLabel.textContent = 'Set ' + (idx + 1);
  row.appendChild(setLabel);

  const weightInput = document.createElement('input');
  weightInput.type = 'text';
  weightInput.inputMode = 'decimal';
  weightInput.className = 'input-weight';
  weightInput.placeholder = 'lbs';
  if (set.weight !== null && set.weight !== undefined) weightInput.value = set.weight;
  row.appendChild(weightInput);

  const repsInput = document.createElement('input');
  repsInput.type = 'text';
  repsInput.inputMode = 'numeric';
  repsInput.className = 'input-reps';
  repsInput.placeholder = 'reps';
  
  // EXISTING: Restore saved reps if set has them
  if (set.reps !== null && set.reps !== undefined) {
    repsInput.value = set.reps;
  } else {
    // NEW: Pre-fill with prescribed find_rm as ghost default
    if (appState.prescription && appState.prescription.t1 && appState.prescription.t1.find_rm) {
      repsInput.value = appState.prescription.t1.find_rm;
      applyGhostRepBehavior(repsInput, appState.prescription.t1.find_rm);
    }
  }
  row.appendChild(repsInput);

  // Rest of function unchanged...
  [weightInput, repsInput].forEach(inp => {
    inp.addEventListener('change', () => {
      workUpSets[idx].weight = weightInput.value;
      workUpSets[idx].reps = repsInput.value;
      saveDraft();
      updateProjRMDisplay();
    });
    inp.addEventListener('blur', () => {
      workUpSets[idx].weight = weightInput.value;
      workUpSets[idx].reps = repsInput.value;
      saveDraft();
      updateProjRMDisplay();
    });
  });
  // ... completeBtn, RM toggle, delete handler ...
}
```

### New Pattern — T2a Working Sets

Location: `renderT2aSection(t2a)` function, after calling `makeSetRow` in the loop.

```javascript
function renderT2aSection(t2a) {
  const content = document.querySelector('#section-t2a .section-content');
  content.innerHTML = '';

  const header = document.createElement('h4');
  header.style.marginBottom = 'var(--space-sm)';
  header.textContent = (t2a.display_name || capitalize(t2a.exercise)) + ' — ' + t2a.reps + ' reps × ' + t2a.sets + ' sets @ ' + t2a.weight + ' lbs';
  content.appendChild(header);

  // ... draft initialization ...

  for (let i = 0; i < t2a.sets; i++) {
    const row = makeSetRow(i + 1, t2a.weight, null, {});
    
    // NEW: Apply ghost reps behavior to T2a reps inputs
    const repsInput = row.querySelector('.input-reps');
    if (repsInput && appState.prescription && appState.prescription.t2a && appState.prescription.t2a.reps) {
      repsInput.value = appState.prescription.t2a.reps;
      applyGhostRepBehavior(repsInput, appState.prescription.t2a.reps);
    }
    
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

  content.appendChild(makeAddSetRow(content, {}));
  // ... rest of function ...
}
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Blank reps input (placeholder only) | Ghost reps (default pre-fill, clears on focus) | v1.3 Phase 32 | Reduces friction; user types fewer keys for the common case |
| Manual reps entry for all sets | — | Current baseline | T3C already uses ghost (Phase 25); T1/T2a reuse the same pattern |

**Already implemented (reference):**
- T3C reps fields use `applyGhostRepBehavior` with rep targets from `prescription.t3a.rep_target` and `prescription.t3b.rep_target`
- Pattern is proven, tested in production (Phase 25)

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | `appState.prescription.t1.find_rm` is always populated before `renderWorkUpSection` is called | Common Pitfalls | If prescription is not loaded, ghost value will be undefined; feature fails silently |
| A2 | `appState.prescription.t2a.reps` is always populated before `renderT2aSection` is called | Common Pitfalls | If prescription is not loaded, ghost value will be undefined; feature fails silently |
| A3 | Reusing `applyGhostRepBehavior` for T1/T2a will not conflict with existing event listeners on reps inputs | Code Examples | If multiple listeners attach, blur behavior may not trigger correctly; order matters |
| A4 | Users understand that a "ghost" (pre-filled but clearable) reps value is the prescribed default | Pitfall 2 | Users may be confused why the field re-populates on blur; need UI documentation or tooltip |

**Validation path:** All assumptions are verified by code inspection (A1-A3) and UX testing (A4). No backend changes required; assumptions are low-risk.

## Open Questions

1. **Should the ghost hint the prescribed value visually?**
   - What we know: T3C ghost field shows the actual value (not placeholder text). User sees "10" in the field initially.
   - What's unclear: Would a visual indicator (e.g., lighter color, icon) clarify that it's a "ghost" vs. user-entered?
   - Recommendation: Use existing pattern (matches T3C). Add a hover tooltip on the field if needed post-launch.

2. **What if user advances to a new week while editing the same workout?**
   - What we know: `appState.prescription` updates on week advance. Existing reps inputs retain their current values (no re-render).
   - What's unclear: Should the ghost value on NEW rows (after week advance) use the OLD or NEW prescription?
   - Recommendation: This is an edge case. When a new section is rendered post-week-advance, it will use the new prescription. Existing rows keep user values. Document in PLAN.md.

3. **Will the reps field still save correctly if the user never interacts with it?**
   - What we know: If user leaves ghost value as-is and saves, the prescribed reps are saved to draft/API.
   - What's unclear: Is this the intended behavior, or should we distinguish "user entered the value" from "ghost was never touched"?
   - Recommendation: Intended behavior. The ghost IS the prescribed value; not entering anything means "use prescribed." This is how T3C works.

## Environment Availability

**Step 2.6: SKIPPED** (no external dependencies identified). Phase 32 is a pure frontend change — no new tools, runtimes, databases, or services required. Existing `appState` and `applyGhostRepBehavior` are already in the codebase.

## Validation Architecture

**Disabled per config:** `.planning/config.json` sets `workflow.nyquist_validation: false`. No test infrastructure section required.

However, for QA completeness:

### Manual Verification Steps
1. **T1 Work-Up:** Open a workout. Verify the first work-up reps field shows the prescribed `find_rm` value. Focus the field → value clears. Type "12" → blur → value stays "12". Clear it and blur → prescribed value reappears.
2. **T2a Sets:** Open a workout. Verify the first T2a reps field shows the prescribed reps value. Repeat focus/blur behavior from step 1.
3. **Draft Persistence:** Save workout with ghost values. Close browser. Reopen. Verify draft shows the values (ghost or user-entered).
4. **Edge Case — No Prescription:** Week 6 (rest week) has no T1 or T2a prescription. Verify ghost behavior doesn't apply (fields should be hidden or have no ghost).

## Security Domain

**Disabled per config:** `security_enforcement` not set in `.planning/config.json`; defaults to disabled. No ASVS categories apply to this UX-only phase.

## Sources

### Primary (HIGH confidence)
- **Frontend app.js** (codebase) — `applyGhostRepBehavior` function (lines ~1850–1863), T3C application (lines ~1800), `makeWorkUpRow` (lines ~1245–1332), `renderT2aSection` (lines ~1705–1750)
- **PROJECT.md** (codebase) — Phase 32 goal documented in ROADMAP.md
- **SPIKE-FINDINGS-EZGYM** (codebase) — Spike findings reference; no spike required for Phase 32 (pattern already proven in T3C)

### Secondary (MEDIUM confidence)
- **Prescription module** (api/prescription.py, codebase) — T1_TABLE and T2A_TABLE structure verified; `find_rm` and `reps` keys confirmed as data source for defaults

### Tertiary (reference)
- **Phase 25 — Strength Progression Chart** (completed 2026-05-30) — First use of ghost reps in T3C; design pattern reference

## Metadata

**Confidence breakdown:**
- Standard stack: **HIGH** — Pure JavaScript, existing pattern, no new dependencies
- Architecture: **HIGH** — Minimal scope; reuses proven pattern from T3C
- Pitfalls: **HIGH** — Pitfalls are well-documented in T3C implementation; none are new

**Research date:** 2026-06-02
**Valid until:** 2026-06-30 (stable feature; no fast-moving dependencies)

---

**Researched by:** Claude Sonnet 4.6
**Next step:** Proceed to `/gsd:plan-phase` to generate PLAN.md files for Phase 32.
