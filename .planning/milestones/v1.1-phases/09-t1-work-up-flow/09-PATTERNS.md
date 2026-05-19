# Phase 9: T1 Work-Up Flow — Pattern Map

**Mapped:** 2026-05-18
**Files analyzed:** 2 (1 backend, 1 frontend)
**Analogs found:** 2 / 2 (both files are modified in-place; analogs are the existing code being replaced)

---

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|---|---|---|---|---|
| `api/prescription.py` | service/config | transform | Self (existing `T1_TABLE` + `build_prescription()`) | exact — in-place edit |
| `frontend/index.html` | component/utility | request-response + event-driven | Self (existing `#section-warmup`, `#section-rm`, `renderWarmupSection()`, `renderRMSection()`, `renderDropSection()`) | exact — in-place replacement |

---

## Pattern Assignments

### `api/prescription.py` — T1_TABLE week 6 fix + `build_prescription()` guard

**Target:** Lines 40 and 344–360

#### Current week 6 row (line 40) — REPLACE:

```python
6:  {"find_rm":  1, "drop_set_basis": None,  "drop_set_pct": None,  "reps_per_set": None, "sets": None, "last_set_amrap": False},
```

**New value:**

```python
6:  {"find_rm": None, "drop_set_basis": None, "drop_set_pct": None,  "reps_per_set": None, "sets": None, "last_set_amrap": False},
```

#### Current `build_prescription()` T1 assembly block (lines 344–360) — ADD guard:

```python
# --- T1 prescription ---
t1 = get_t1_prescription(week)
t1["lift"] = lift
t1["t1_name"] = day_row["t1_name"]
t1["tm"] = t1_tm
t1["display_name"] = block.get(f"exercise_t1_{lift}", EXERCISE_DEFAULTS[f"t1_{lift}"])

# Warm-up sets: 40%, 55%, 70% of T1 TM, rounded to nearest 5 lbs
warmup_pcts = [0.40, 0.55, 0.70]
warmup_reps = [5, 3, 1]
t1["warmup"] = [
    {
        "weight": calculate_t2a_weight(t1_tm, pct, 5.0),
        "reps": reps,
    }
    for pct, reps in zip(warmup_pcts, warmup_reps)
]
```

The `t1["warmup"]` block must be **removed entirely** (pre-filled warmup rows are dropped — D-03).
A `find_rm is None` guard must be added so week 6 returns `{"skip": True, ...}` instead of
assembling T1 prescription data. Pattern from `get_t2a_prescription()` (lines 253–255):

```python
# Analog guard pattern — get_t2a_prescription() lines 253-255
row = T2A_TABLE[week]
if row["pct"] is None:
    return {"rest": True}
```

Apply the same guard in `build_prescription()` after `t1 = get_t1_prescription(week)`:

```python
t1 = get_t1_prescription(week)
if t1["find_rm"] is None:
    t1_payload = {"skip": True, "lift": lift, "t1_name": day_row["t1_name"], "tm": t1_tm,
                  "display_name": block.get(f"exercise_t1_{lift}", EXERCISE_DEFAULTS[f"t1_{lift}"])}
else:
    t1["lift"] = lift
    t1["t1_name"] = day_row["t1_name"]
    t1["tm"] = t1_tm
    t1["display_name"] = block.get(f"exercise_t1_{lift}", EXERCISE_DEFAULTS[f"t1_{lift}"])
    t1_payload = t1
```

---

### `frontend/index.html` — HTML section replacement (lines 1178–1203)

**Target:** Replace `#section-warmup` (lines 1178–1185) and `#section-rm` (lines 1187–1194).
Keep `#section-drops` (lines 1196–1203) — update title text only.

#### Current HTML being REMOVED:

```html
<!-- lines 1178-1185 -->
<details id="section-warmup" class="workout-section" open>
  <summary class="section-header">
    <span class="section-title">T1 Warm-Up</span>
    <span class="section-summary"></span>
    <span class="section-chevron">&#9662;</span>
  </summary>
  <div class="section-content"></div>
</details>

<!-- lines 1187-1194 -->
<details id="section-rm" class="workout-section">
  <summary class="section-header">
    <span class="section-title">T1 RM Attempt</span>
    <span class="section-summary"></span>
    <span class="section-chevron">&#9662;</span>
  </summary>
  <div class="section-content"></div>
</details>
```

#### Replacement `#section-work-up` — copy `<details>` structure from existing sections:

```html
<!-- NEW — replaces both sections above -->
<details id="section-work-up" class="workout-section" open>
  <summary class="section-header">
    <span class="section-title" id="work-up-title">T1 — Work Up to RM</span>
    <span class="section-summary" id="work-up-summary"></span>
    <span class="section-chevron">&#9662;</span>
  </summary>
  <div class="section-content" id="work-up-content"></div>
</details>
```

#### `#section-drops` title update (line 1198):

```html
<!-- BEFORE (line 1198): -->
<span class="section-title">T1 Drop Sets</span>
<!-- AFTER: -->
<span class="section-title">T1 Drop/Working Sets</span>
```

---

### `frontend/index.html` — Client-side T1_TABLE constant (line 1528)

**Target:** Line 1528 — single-line constant.

```js
// BEFORE (line 1528):
const T1_TABLE = { 1:10, 2:8, 3:6, 4:4, 5:2, 6:1, 7:6, 8:4, 9:2, 10:5, 11:3, 12:1 };

// AFTER (week 6: 1 → null):
const T1_TABLE = { 1:10, 2:8, 3:6, 4:4, 5:2, 6:null, 7:6, 8:4, 9:2, 10:5, 11:3, 12:1 };
```

---

### `frontend/index.html` — `renderWarmupSection()` and `renderRMSection()` (lines 2505–2598)

**Target:** Both functions are DELETED and replaced by `renderWorkUpSection()`.

#### Current `renderWarmupSection()` (lines 2505–2524) — DELETE entirely:

```js
function renderWarmupSection(warmupSets) {
  const content = document.querySelector('#section-warmup .section-content');
  content.innerHTML = '';
  warmupSets.forEach((set, i) => {
    const row = makeSetRow(i + 1, set.weight, set.reps, { noRpe: true });
    content.appendChild(row);
  });
  // Empty row for RM lead-in
  const emptyRow = makeSetRow(warmupSets.length + 1, null, null, { noRpe: true });
  content.appendChild(emptyRow);
  const markBtn = document.createElement('button');
  markBtn.className = 'btn-mark-complete';
  markBtn.dataset.section = 'warmup';
  markBtn.textContent = 'Mark Complete';
  markBtn.addEventListener('mousedown', e => e.preventDefault());
  content.appendChild(markBtn);
}
```

#### Current `renderRMSection()` (lines 2526–2598) — DELETE entirely.

#### Replacement `renderWorkUpSection(t1)` — new function, no pre-fills, uses `makeWorkUpRow()`:

Key patterns to copy from the deleted functions:
- Section content selector: `document.querySelector('#section-work-up .section-content')`
- `content.innerHTML = ''` to clear on re-render
- `makeAddSetRow(content, opts)` call (line 2915 pattern — see `renderDropSection()`) placed before the mark-complete button
- `markBtn.dataset.section = 'work-up'` for `markSectionComplete()` routing
- `markBtn.addEventListener('mousedown', e => e.preventDefault())` (prevents focus loss on tap)
- Section hide pattern: `document.getElementById('section-work-up').style.display = 'none'`

---

### `frontend/index.html` — `makeWorkUpRow()` new factory function

**Closest analog:** `makeSetRow()` (lines 2372–2481) — copy the weight/reps input construction pattern.

#### `makeSetRow()` input construction to copy (lines 2382–2444):

```js
// Weight input pattern (lines 2382-2392):
const weightInput = document.createElement('input');
weightInput.type = 'text';
weightInput.inputMode = 'decimal';
weightInput.className = 'input-weight';
weightInput.placeholder = 'lbs';
if (weightVal !== null && weightVal !== undefined) {
  weightInput.value = weightVal;
}
row.appendChild(weightInput);

// Reps input pattern (lines 2427-2435):
const repsInput = document.createElement('input');
repsInput.type = 'text';
repsInput.inputMode = 'numeric';
repsInput.className = 'input-reps';
repsInput.placeholder = 'reps';
if (repsVal !== null && repsVal !== undefined) {
  repsInput.value = repsVal;
}
row.appendChild(repsInput);
```

#### Delete button pattern from `makeSetRow()` (lines 2461–2477) — MODIFIED for confirmation modal:

```js
// Current delete in makeSetRow (lines 2461-2477) — no confirm, direct DOM remove:
const deleteBtn = document.createElement('button');
deleteBtn.className = 'btn-delete-set';
deleteBtn.setAttribute('aria-label', 'Remove set');
deleteBtn.textContent = '✕';
deleteBtn.addEventListener('click', () => {
  const parent = row.parentElement;
  row.remove();
  if (parent) {
    parent.querySelectorAll('.set-row').forEach((r, idx) => {
      const lbl = r.querySelector('.set-label');
      if (lbl && lbl.textContent.startsWith('Set ')) {
        lbl.textContent = 'Set ' + (idx + 1);
      }
    });
  }
  saveDraft();
});
```

In `makeWorkUpRow()`, the delete button click must call `showConfirmDialog()` (not direct DOM remove) — see D-04. Use the existing reusable dialog `#modal-confirm-action`.

#### Star button — new pattern (no existing analog in codebase):

```js
// New button element — follow btn-complete-set class naming convention (line 2447):
const starBtn = document.createElement('button');
starBtn.className = 'btn-star' + (set.isRM ? ' active' : '');
starBtn.setAttribute('aria-label', 'Mark as RM attempt');
starBtn.textContent = '★';
starBtn.addEventListener('click', () => {
  // Toggle: clear all isRM flags, then set this one if it wasn't already starred
  // Then re-render and call updateDropSection()
});
```

---

### `frontend/index.html` — `renderDropSection()` replacement: `updateDropSection()` (lines 2785–2917)

**Target:** `renderDropSection()` currently takes `(rmWeight, t1Presc)` — called only from `onRMLogged()`.
Phase 9 replaces this call path: drop weight now derives from the starred work-up row.

#### Current `renderDropSection()` weight-calc pattern (lines 2790–2792) — keep this logic, change source of `rmWeight`:

```js
const dropWeight = basis === 'rm'
  ? roundToNearest5(rmWeight * t1Presc.drop_set_pct)
  : roundToNearest5(t1Presc.tm * t1Presc.drop_set_pct);
```

The new `updateDropSection()` reads `rmWeight` from the starred row in `workUpSets[]` instead of from `draft.t1.rmWeight`. Everything below line 2794 (content clear, row loop, markBtn, AMRAP gate) can be reused unchanged.

#### `roundToNearest5()` utility (lines 2692–2694) — unchanged, use as-is:

```js
function roundToNearest5(weight) {
  return Math.round(weight / 5) * 5;
}
```

#### `makeEditableDefault()` utility (lines 2696–2719) — use for drop-set weight inputs, same as current `renderDropSection()`:

```js
const editable = makeEditableDefault(weightInput);
editable.setDefault(dropWeight);
```

---

### `frontend/index.html` — `showConfirmDialog()` (lines 3750–3764) — USE AS-IS for delete confirmation

**No changes needed.** `makeWorkUpRow()` delete handler calls this existing function (D-04).

```js
// Existing reusable confirm dialog (lines 3750-3764):
function showConfirmDialog({ title, body, confirmLabel, isDestructive, onConfirm }) {
  document.getElementById('modal-confirm-title').textContent = title;
  document.getElementById('modal-confirm-body-text').textContent = body;
  const btn = document.getElementById('btn-modal-confirm-action');
  btn.textContent = confirmLabel;
  btn.className = isDestructive ? 'btn-destructive' : 'btn-primary';
  btn.onclick = () => {
    document.getElementById('modal-confirm-action').close();
    onConfirm();
  };
  document.getElementById('btn-modal-cancel-action').onclick = () => {
    document.getElementById('modal-confirm-action').close();
  };
  document.getElementById('modal-confirm-action').showModal();
}
```

Call pattern for delete (D-04):

```js
showConfirmDialog({
  title: 'Remove set?',
  body: 'This set will be deleted.',
  confirmLabel: 'Remove',
  isDestructive: true,
  onConfirm: () => {
    workUpSets.splice(idx, 1);
    renderWorkUpSection(appState.prescription.t1);
  }
});
```

---

### `frontend/index.html` — `renderWorkout()` and `sectionOrder` references (lines 2330–2370, 2730–2737)

**Target:** Multiple references to `'section-warmup'` and `'section-rm'` must be updated to `'section-work-up'`.

#### Occurrences to update:

| Location | Current | Replace with |
|---|---|---|
| Line 2337 | `renderWarmupSection(prescription.t1.warmup)` | `renderWorkUpSection(prescription.t1)` |
| Line 2338 | `renderRMSection(prescription.t1)` | *(delete — merged into renderWorkUpSection)* |
| Line 2355 | `sectionIds` array contains `'section-warmup'`, `'section-rm'` | Replace both with `'section-work-up'` |
| Line 2359 | `if (id === 'section-warmup')` | `if (id === 'section-work-up')` |
| Line 2731 | `sectionOrder` contains `'section-warmup'`, `'section-rm'` | Replace both with `'section-work-up'` |
| Line 2756 | `const rmSection = document.getElementById('section-rm')` | `const workUpSection = document.getElementById('section-work-up')` |
| Line 2757 | `rmSection.dataset.complete === 'true'` | `workUpSection.dataset.complete === 'true'` |

#### `sectionOrder` after update (currently lines 2730–2736):

```js
// BEFORE:
const sectionOrder = [
  'section-warmup',
  'section-rm',
  'section-drops',
  'section-t2a',
  'section-t3',
  'section-notes'
];

// AFTER:
const sectionOrder = [
  'section-work-up',
  'section-drops',
  'section-t2a',
  'section-t3',
  'section-notes'
];
```

---

### `frontend/index.html` — `appState.draft.t1` shape (line 2310)

**Target:** Line 2310 initializes the draft T1 state:

```js
// BEFORE (line 2310):
t1: { warmup: [], rmWeight: null, rmReps: null, dropSets: [] },

// AFTER — replace warmup/rm fields with workUpSets array:
t1: { workUpSets: [], dropSets: [] },
```

---

### `frontend/index.html` — `handleCompleteWorkout()` T1 set assembly (lines 2929–2961)

**Target:** The warmup row scrape (lines 2930–2948) and RM push (lines 2951–2961) are replaced.

#### Current pattern being REPLACED (lines 2929–2961):

```js
// Assemble t1_sets from warmup rows
const t1Sets = [];
const warmupContent = document.querySelector('#section-warmup .section-content');
const warmupRows = warmupContent.querySelectorAll('.set-row');
warmupRows.forEach((row, i) => {
  const weightEl = row.querySelector('.input-weight');
  const repsEl = row.querySelector('.input-reps');
  const weight = weightEl ? parseFloat(weightEl.value) : null;
  const reps = repsEl ? parseInt(repsEl.value, 10) : null;
  if (weight && reps) {
    t1Sets.push({
      set_type: 'warmup', set_number: i + 1, weight, reps_actual: reps,
      is_amrap: 0, drop_set_basis: null, reps_target: null
    });
  }
});

// RM attempt set
if (draft.t1.rmWeight && draft.t1.rmReps) {
  t1Sets.push({
    set_type: 'rm_attempt', set_number: t1Sets.length + 1,
    weight: draft.t1.rmWeight, reps_actual: draft.t1.rmReps,
    is_amrap: 0, drop_set_basis: null,
    reps_target: appState.prescription.t1.find_rm
  });
}
```

#### Replacement pattern (from spike reference — `set_type` mapping):

```js
// Assemble t1_sets from workUpSets state array
const t1Sets = workUpSets.map((s, i) => ({
  set_type:       s.isRM ? 'rm_attempt' : 'work_up',
  set_number:     i + 1,
  weight:         s.weight,
  reps_target:    s.isRM ? appState.prescription.t1.find_rm : null,
  reps_actual:    s.reps,
  is_amrap:       0,
  drop_set_basis: null,
}));
// ... then append drop set rows (unchanged from current pattern)
```

---

## Shared Patterns

### Section show/hide pattern
**Source:** `frontend/index.html` line 2341, 2351
**Apply to:** `renderWorkUpSection()` week 6 hide, week 12 no-drops hide
```js
document.getElementById('section-work-up').style.display = 'none';
document.getElementById('section-drops').style.display = 'none';
// Restore:
document.getElementById('section-drops').style.display = '';
```

### `saveDraft()` wire-up pattern
**Source:** `frontend/index.html` lines 2872–2876 (drop section inputs)
**Apply to:** All inputs in `makeWorkUpRow()` weight/reps fields
```js
[weightInput, repsInput].forEach(inp => {
  inp.addEventListener('change', saveDraft);
  inp.addEventListener('blur', saveDraft);
});
```

### Mark-complete button pattern
**Source:** `frontend/index.html` lines 2882–2887 (renderDropSection mark button)
**Apply to:** Work-up section mark-complete button
```js
const markBtn = document.createElement('button');
markBtn.className = 'btn-mark-complete';
markBtn.dataset.section = 'work-up';      // matches sectionOrder entry
markBtn.textContent = 'Mark Complete';
markBtn.addEventListener('mousedown', e => e.preventDefault());
```

### `makeAddSetRow()` pattern
**Source:** `frontend/index.html` lines 2483–2503
**Apply to:** Work-up section (call `makeAddSetRow(content, { noRpe: true })` — no RPE column on work-up rows)
```js
// Place before markBtn, same as renderDropSection() line 2915:
content.appendChild(makeAddSetRow(content, { noRpe: true }));
content.appendChild(markBtn);
```

Note: `makeAddSetRow()` creates a generic `makeSetRow()` row on click. For `makeWorkUpRow()` (which has star/delete instead of complete/delete), the add button must instead create a `makeWorkUpRow()` row — so `makeAddSetRow()` cannot be used directly; a new inline button or adapted factory is needed.

---

## No Analog Found

| File | Role | Data Flow | Reason |
|---|---|---|---|
| `btn-star` CSS class | style | n/a | No star-toggle button exists in the codebase yet |
| `is-rm-attempt` CSS class | style | n/a | New modifier class for highlighted work-up row |
| `rm-pill` CSS class | style | n/a | New inline badge for "1RM TEST" week-12 label |
| `workUpSets` module-level state array | state | event-driven | New state variable; closest analog is the implicit per-section row state |

For the new CSS classes, copy the visual pattern from existing button classes (`btn-complete-set`, `btn-delete-set`) and pill/badge patterns in the file.

---

## Metadata

**Analog search scope:** `api/prescription.py`, `frontend/index.html`
**Files scanned:** 2
**Pattern extraction date:** 2026-05-18
