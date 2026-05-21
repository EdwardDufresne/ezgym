# Clear Exercise Slot

## Requirements

- Optional exercise slots (T2b, T3A, T3B, T3C) must be clearable from Edit Exercises — selecting "— none —" suppresses that section from all future workouts.
- T1 and T2a slots are required by the program — no "— none —" option for these tiers.
- Clearing a slot writes `""` (empty string) to the block's DB column.
- T3A and T3B must be independently suppressible (clear T3A without affecting T3B and vice versa).
- DB safety: T3A/T3B default columns are non-blank real exercise names, so blank only occurs when explicitly cleared — safe to use blank as the suppress signal.

## How to Build It

### 1. `makeExerciseField` — add "— none —" for optional slots

Derive clearability from the slot name — no new parameter needed:

```js
function makeExerciseField(slot, exercises, currentValue, idPrefix) {
  const isOptional = slot.startsWith('t2b_') || slot.startsWith('t3a_') ||
                     slot.startsWith('t3b_') || slot.startsWith('t3c_');

  if (!customOnly) {
    const select = document.createElement('select');
    select.dataset.slot = slot;

    // "— none —" first, for optional slots only
    if (isOptional) {
      const noneOpt = document.createElement('option');
      noneOpt.value = '';
      noneOpt.textContent = '— none —';
      select.appendChild(noneOpt);
    }

    // ...predefined options + "Custom…"...
    select.value = currentValue || (isOptional ? '' : (exercises[0] || ''));

    // Style grey/italic when "— none —" is selected
    const updateNoneStyle = () => select.classList.toggle('is-none', select.value === '');
    updateNoneStyle();
    select.addEventListener('change', updateNoneStyle);
  }
}
```

CSS to add (matches existing app variables):
```css
select.is-none { color: var(--color-text-secondary); font-style: italic; }
```

### 2. `renderEditExercisesSection` — fix the save guard

Current code swallows empty values:
```js
// BEFORE — blocks empty string (falsy)
if (val) updates['exercise_' + el.dataset.slot] = val;
```

Replace with an allowlist of required slots:
```js
const REQUIRED_EXERCISE_SLOTS = new Set([
  'exercise_t1_squat', 'exercise_t1_bench', 'exercise_t1_deadlift', 'exercise_t1_ohp',
  'exercise_t2a_rdl', 'exercise_t2a_bss', 'exercise_t2a_db_bench', 'exercise_t2a_db_ohp',
]);

container.querySelectorAll('[data-slot]').forEach(el => {
  const val = el.tagName === 'SELECT' ? getExerciseFieldValue(el) : el.value.trim();
  const key = 'exercise_' + el.dataset.slot;
  // Send always for optional slots (including val=""); skip required if blank
  if (val || !REQUIRED_EXERCISE_SLOTS.has(key)) {
    updates[key] = val;
  }
});
```

`getExerciseFieldValue` already returns `select.value` — which is `""` when "— none —" is selected. No changes to that helper.

### 3. `prescription.py` — T2b: skip when exercise is blank

Current condition (~L415):
```python
if t2b_find_rm is None:
    t2b_payload = {"skip": True}
```

Change to (blank exercise also skips):
```python
t2b_exercise_col = f"exercise_t2b_{lift}"
if t2b_find_rm is None or not block.get(t2b_exercise_col):
    t2b_payload = {"skip": True}
else:
    t2b_payload = {
        "find_rm": t2b_find_rm,
        "exercise": t2b_exercise_col,
        "display_name": block.get(t2b_exercise_col),
    }
```

### 4. `prescription.py` — T3A/T3B: skip-or-set pattern

Current code (~L408-409) always sets display_name with a default fallback — no skip path:
```python
t3["t3a"]["display_name"] = block.get(f"exercise_t3a_{lift}", EXERCISE_DEFAULTS[f"t3a_{lift}"])
t3["t3b"]["display_name"] = block.get(f"exercise_t3b_{lift}", EXERCISE_DEFAULTS[f"t3b_{lift}"])
```

Replace with:
```python
t3a_col = f"exercise_t3a_{lift}"
t3b_col = f"exercise_t3b_{lift}"

if block.get(t3a_col):
    t3["t3a"]["display_name"] = block.get(t3a_col)
else:
    t3["t3a"]["skip"] = True

if block.get(t3b_col):
    t3["t3b"]["display_name"] = block.get(t3b_col)
else:
    t3["t3b"]["skip"] = True
```

### 5. `renderT3Section` — handle skip flags on sub-sections

Add skip checks at the top and per sub-section:

```js
function renderT3Section(t3) {
  const content = document.querySelector('#section-t3 .section-content');
  if (!content) return;
  content.innerHTML = '';

  const t3aSkipped = !t3.t3a || t3.t3a.skip;
  const t3bSkipped = !t3.t3b || t3.t3b.skip;

  if (t3aSkipped && t3bSkipped) {
    document.getElementById('section-t3').style.display = 'none';
    return;
  }
  document.getElementById('section-t3').style.display = '';

  if (!t3aSkipped) {
    // render T3A sub-section (header + set rows) — existing logic unchanged
  }

  if (!t3bSkipped) {
    // render T3B sub-section (header + set rows) — existing logic unchanged
  }
}
```

Also update the outer render guard (~L2614):
```js
// Before:
if (prescription.t3a && prescription.t3a.exercise && !isT3Rest) {

// After — also allow through when only one sub-section is present:
const bothT3Skipped = prescription.t3a?.skip && prescription.t3b?.skip;
if (prescription.t3a && prescription.t3a.exercise && !isT3Rest && !bothT3Skipped) {
```

## What to Avoid

- **Don't change `ExerciseUpdate` model or `update_exercises()`** — empty string `""` already passes the `if v is not None` filter and is written to the DB correctly. No backend model changes needed.
- **Don't add "— none —" to T1 or T2a selects** — these are always required; a blank T1 or T2a exercise breaks the prescription (no non-skip fallback in those paths).
- **Don't use `block.get(col, EXERCISE_DEFAULTS[col])` for T3A/T3B anymore** — the default fallback hides the blank-is-suppress signal. Use the skip-or-set pattern.
- **Don't check `display_name` to determine whether to suppress T2b** — the display_name already had an `or EXERCISE_DEFAULTS` fallback. The correct check is on the raw column value: `block.get(t2b_exercise_col)`.
- **Don't use `val !== undefined` as the save guard** — `undefined` never comes from `select.value`. Use the explicit `REQUIRED_EXERCISE_SLOTS` allowlist.

## Constraints

- **T3C** — stored in `exercise_t3c_{lift}` column with `NULL` default (not `""`). Already treated as optional — NULL already means "no T3C." The "clearable" UX applies; no prescription changes needed since T3C absence is already handled by the existing `t3c_exercise` null check.
- **T2b on rest weeks** — the blank-exercise skip is layered on the existing week-table skip (`find_rm is None`). Both conditions independently produce `skip: True`. No conflict.
- **`appState.block` refresh** — `renderEditExercisesSection` already does `Object.assign(appState.block, updatedBlock)` after save. Suppression takes effect from the next workout page load (prescription is re-fetched on workout open), not the currently-open workout.
- **Partial T3 suppression** — if only T3A is cleared (T3B still set), the `section-t3` wrapper must remain visible. Only hide it when both are skipped.

## Origin

Synthesized from spike: 007
Source files: `sources/007-clear-exercise-slot/`
