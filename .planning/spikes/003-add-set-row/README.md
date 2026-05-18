---
spike: "003"
name: add-set-row
type: standard
validates: "Given a workout section with existing sets, when user taps '+ Add set' at the bottom, then a new set row appears pre-filled with the last set's weight and reps, using visual treatment consistent with existing set rows"
verdict: VALIDATED
related: []
tags: [ux, workout, sets, active-workout]
---

# Spike 003: Add Set Row

## What This Validates

Given a workout section (T1 Drops, T2a, T3) has one or more logged sets, when user taps the "+ Add set" row at the bottom of the section, then:
- A new `makeSetRow` appears above the button, pre-filled with the last set's weight and reps
- The new row has the same edit/delete/complete controls as every other set row
- The button remains at the bottom so you can keep adding more sets
- Visual treatment is consistent: dashed border, secondary text color, matches set row height

## How to Run

```
open .planning/spikes/003-add-set-row/prototype.html
```

## What to Expect

Three sections pre-populated with sets:
1. **T1 Drop Sets** — 3 sets (275/6, 255/8, 225/10). Tap "+ Add set" → new row pre-filled with 225 × 10
2. **T2a (RDL)** — 4 sets all at 225/12 (last row shows 10 reps). Tap "+ Add set" → pre-filled 225 × 10
3. **T3 Superset** — two sub-blocks. Each sub-block has its own "+ Add set"

Toast confirms each add with weight/reps copied.

## Investigation Trail

**Visual treatment chosen: dashed-border button row**

- Same height as a set row (`min-height: 44px`) for tap target consistency
- Dashed border (`border: 1px dashed var(--color-border)`) signals "this is a slot, not a completed item"
- `+` icon aligned to same left margin as the "Set N" label for optical consistency
- Secondary text color (`var(--color-text-secondary)`) keeps it visually subordinate to real set rows
- On hover/focus: border and text shift to `var(--color-accent)` — same as the Mark Complete button's accent

**Behavior on tap:**
- Reads last `.set-row`'s `.input-weight` and `.input-reps` values (even if empty)
- `insertBefore(newRow, addBtn)` keeps the button anchored at the bottom
- Focus lands on the weight input of the new row for immediate editing
- Set numbering does NOT renumber existing rows (new row gets next number)

**T3 complexity:**
- T3 has two sub-blocks (T3a, T3b) separated by a superset divider
- T3a's "+ Add set" scans all set-rows before the Mark Complete button
- T3b's "+ Add set" scans only rows after the divider
- This works because T3a sets are reps-only (noWeight) and T3b sets are also reps-only — both use the same `makeSetRow` signature

**Does not apply to:**
- Warmup section (already has a trailing empty row by prescription)
- RM section (special single-set input, not a set-row list)

## Results

VALIDATED ✓ — User confirmed the prototype feels right.

- Dashed-border button treatment is visually clear without being distracting
- Pre-fill from last set's weight/reps is the correct default behavior
- Scoped T3 sub-block buttons (independent T3a / T3b add rows) feel correct
- Focus-on-weight-input after add is a useful micro-interaction
- `insertBefore(newRow, addBtn)` keeps button anchored at bottom — pattern is solid
- `renumberSets()` on delete works correctly alongside add-set numbering

**Applies to:** T1 Drop Sets, T2a, T3a sub-block, T3b sub-block. Does NOT apply to warmup (trailing empty row by prescription) or RM section (single-set special input).
