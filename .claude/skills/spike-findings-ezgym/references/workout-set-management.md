# Workout Set Management — Add Set Row

## Requirements

_(Spike 003 is PENDING — pattern validated by prototype but not yet confirmed for production. Treat as strong design signal, verify before final implementation.)_

- New row must be pre-filled with last set's weight and reps (editing from a known baseline)
- New row must use the same `makeSetRow` visual treatment as all other set rows
- "+ Add set" button must remain anchored at the bottom after each insertion
- Focus must land on the weight input of the new row for immediate editing
- Must work for all sections: T1 Drops, T2a, T3a, T3b (each independently)
- Must NOT apply to: Warmup section (has trailing empty row by prescription), RM section (single special input)

## How to Build It

### 1. "+ Add set" button HTML per section

At the bottom of each section's set list, after the last `.set-row`:

```html
<button class="btn-add-set" data-section="t1-drops" style="
  display:flex; align-items:center; gap:var(--space-sm);
  width:100%; min-height:44px;
  background:transparent; color:var(--color-text-secondary);
  border:1px dashed var(--color-border); border-radius:var(--radius-sm);
  padding:var(--space-sm) var(--space-md); margin-top:var(--space-sm);
  font-size:14px; cursor:pointer;">
  <span style="font-weight:600;">+</span> Add set
</button>
```

On hover/focus: shift border and text to `var(--color-accent)`.

### 2. Insert new row logic

```js
function handleAddSetRow(btn) {
  const section = document.getElementById('section-' + btn.dataset.section);
  const setRows = section.querySelectorAll('.set-row');
  const lastRow = setRows[setRows.length - 1];

  // Copy last row's values (default empty if no rows yet)
  const lastWeight = lastRow ? lastRow.querySelector('.input-weight')?.value ?? '' : '';
  const lastReps   = lastRow ? lastRow.querySelector('.input-reps')?.value ?? '' : '';

  const nextNum = setRows.length + 1;
  const newRow = makeSetRow(nextNum, lastWeight, lastReps);  // existing factory function

  // Insert BEFORE the add button so button stays at bottom
  section.insertBefore(newRow, btn);

  // Focus weight input for immediate editing
  const weightInput = newRow.querySelector('.input-weight');
  if (weightInput) weightInput.focus();
}
```

### 3. T3 superset complexity

T3 has two sub-blocks (T3a, T3b) separated by a superset divider. Each has its own "+ Add set" button. The copy-last-row logic must scope to its own sub-block:

```js
// For T3a: only scan rows before the divider
// For T3b: only scan rows after the divider
// The easiest implementation: give each sub-block its own container div with the button inside it
```

Structure T3 as two `<div class="t3-subblock">` elements, each containing its own set rows and its own add button. `handleAddSetRow` scans only within the parent `.t3-subblock`.

### 4. Set numbering

New rows get the next sequential number (`setRows.length + 1`). Existing rows are NOT renumbered when a new row is inserted. This simplicity is intentional — renumbering causes focus loss and visual disruption.

### 5. Visual treatment details

- Dashed border: `border: 1px dashed var(--color-border)` — signals "this is a slot"
- `+` icon at same left margin as "Set N" label for optical alignment
- Secondary text color: `var(--color-text-secondary)` — subordinate to real set rows
- Min height 44px: matches tap target requirement

## What to Avoid

- **Renumbering existing rows on insert** — causes focus loss and visual churn
- **Applying to Warmup or RM sections** — warmup has a prescribed trailing empty row; RM is a single special input
- **Global `.set-row` querySelector** — scope to the section container or sub-block; T3 has two independent add zones
- **Pre-filling from prescribed weight (not last-logged weight)** — copy from actual logged input, not the prescribed value; user may have deviated

## Constraints

- The `makeSetRow(num, weight, reps)` factory must accept pre-fill values for weight and reps as optional args — verify signature before using
- T3a rows are typically reps-only (no weight input) — check if `input-weight` exists before reading it; fall back to reps-only copy
- Spike 003 verdict is PENDING — interaction confirmed in prototype but not user-verified in the real app context

## Origin

Synthesized from spike: 003
Source files: `sources/003-add-set-row/`
