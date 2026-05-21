# T1 Work-Up Flow

## Requirements

- The T1 section is **two sections**, not three: "T1 — Work Up to NRM" and "T1 Drop/Working Sets".
  The old three-section model (Warm-Up / RM Attempt / Drop Sets) is replaced entirely.
- The work-up section is **fully free-form**: user adds as many sets as they want (no pre-filled warmup rows).
- The **★ star toggle** on each row identifies the RM attempt. Exactly one row can be starred at a time.
- The starred row's weight feeds the drop-set auto-calculation (Block 2 weeks).
- **Delete requires a centered confirmation modal** (Cancel / Remove) before any row is removed.
- **Week 6 must suppress all T1 and T2a sections** — pure T3 rest week. No work-up section appears.
- **Week 12** shows the work-up section with a "1RM TEST" pill; no drop section appears.
- Pre-filled warmup rows (40/55/70% TM) are **dropped entirely** — user enters weights manually.
- `set_type: 'work_up'` is the new value for non-starred work-up rows. `'rm_attempt'` stays for the starred row. Both coexist with historical `'warmup'` rows — no migration needed.

## How to Build It

### 1. T1_TABLE fix (prescription.py — do this first)

Week 6 `find_rm` must be `None`, not `1`:

```python
# api/prescription.py line ~40
6:  {"find_rm": None, "drop_set_basis": None, "drop_set_pct": None,
     "reps_per_set": None, "sets": None, "last_set_amrap": False},
```

`build_prescription()` must guard on `find_rm is None` to skip T1 assembly for week 6:

```python
def build_prescription(week, day, block):
    ...
    t1 = get_t1_prescription(week)
    if t1["find_rm"] is None:
        # Week 6 — pure rest, no T1 section
        t1_payload = {"skip": True}
    else:
        # Normal T1 assembly
        ...
    return {"t1": t1_payload, "t2a": t2a, "t3a": ..., "t3b": ...}
```

### 2. HTML structure — replace old three sections with two

Remove `#section-warmup` and `#section-rm`. Replace with `#section-work-up`.
Keep `#section-drops` (rename title to "T1 Drop/Working Sets").

```html
<!-- REMOVE these: -->
<!-- <details id="section-warmup"> ... </details> -->
<!-- <details id="section-rm"> ... </details> -->

<!-- ADD this: -->
<details id="section-work-up" class="workout-section" open>
  <summary class="section-header">
    <span class="section-title" id="work-up-title">T1 — Work Up to RM</span>
    <span class="section-summary" id="work-up-summary"></span>
    <span class="section-chevron">&#9662;</span>
  </summary>
  <div class="section-content" id="work-up-content"></div>
</details>

<!-- Keep, but update title: -->
<details id="section-drops" class="workout-section">
  <summary class="section-header">
    <span class="section-title">T1 Drop/Working Sets</span>
    ...
  </summary>
  <div class="section-content"></div>
</details>
```

### 3. Work-up section renderer

```js
function renderWorkUpSection(t1) {
  if (t1.skip) {
    // Week 6 — hide entire T1 section
    document.getElementById('section-work-up').style.display = 'none';
    document.getElementById('section-drops').style.display = 'none';
    return;
  }

  const title = document.getElementById('work-up-title');
  title.innerHTML = `T1 — Work Up to ${t1.find_rm}RM` +
    (t1.find_rm === 1 ? ' <span class="rm-pill">1RM TEST</span>' : '');

  // Render existing work-up rows (from draft/saved state)
  // Then the add-set button
  renderWorkUpRows();

  // Hide drop section for week 12 (no drops on 1RM test day)
  if (t1.drop_set_basis === null) {
    document.getElementById('section-drops').style.display = 'none';
  }
}
```

### 4. Work-up set row — star + delete

Each row is a 5-column grid: `[set-num] [weight] [reps] [★ star] [✕ delete]`

```js
function makeWorkUpRow(idx, set) {
  const row = document.createElement('div');
  row.className = 'set-row' + (set.isRM ? ' is-rm-attempt' : '');
  // grid-template-columns: 28px 1fr 1fr 36px 36px

  // ... weight input, reps input (same as existing makeSetRow) ...

  // Star button — marks this row as the RM attempt
  const starBtn = document.createElement('button');
  starBtn.className = 'btn-star' + (set.isRM ? ' active' : '');
  starBtn.textContent = '★';
  starBtn.addEventListener('click', () => {
    const wasRM = workUpSets[idx].isRM;
    workUpSets.forEach(s => s.isRM = false);      // clear all
    if (!wasRM) workUpSets[idx].isRM = true;       // toggle
    renderWorkUpSection(appState.prescription.t1);
    updateDropSection();
  });

  // Delete button — requires confirmation modal
  const delBtn = document.createElement('button');
  delBtn.className = 'btn-delete-set';
  delBtn.textContent = '✕';
  delBtn.addEventListener('click', () => {
    showConfirmModal(`Remove set ${idx + 1}?`, 'Remove', () => {
      workUpSets.splice(idx, 1);
      renderWorkUpSection(appState.prescription.t1);
    });
  });

  row.append(/* ... num, weight, reps, */, starBtn, delBtn);
  return row;
}
```

### 5. Confirmation modal (centered, not bottom sheet)

```js
function showConfirmModal(message, confirmLabel, onConfirm) {
  const backdrop = document.createElement('div');
  backdrop.style.cssText = `
    position:fixed; inset:0; background:rgba(0,0,0,0.6);
    z-index:200; display:flex; align-items:center; justify-content:center;
    padding:var(--space-md);`;

  backdrop.innerHTML = `
    <div style="background:var(--color-surface); border:1px solid var(--color-border);
      border-radius:var(--radius-md); padding:var(--space-lg) var(--space-md);
      width:100%; max-width:320px;">
      <p style="font-weight:600; text-align:center; margin-bottom:var(--space-md);">${message}</p>
      <div style="display:flex; gap:var(--space-sm);">
        <button class="btn-cancel-confirm" style="flex:1; min-height:44px; ..." >Cancel</button>
        <button class="btn-ok-confirm"     style="flex:1; min-height:44px; background:var(--color-destructive); color:white; ...">${confirmLabel}</button>
      </div>
    </div>`;

  backdrop.querySelector('.btn-cancel-confirm').addEventListener('click', () => backdrop.remove());
  backdrop.querySelector('.btn-ok-confirm').addEventListener('click', () => {
    backdrop.remove();
    onConfirm();
  });
  backdrop.addEventListener('click', e => { if (e.target === backdrop) backdrop.remove(); });
  document.body.appendChild(backdrop);
  backdrop.querySelector('.btn-ok-confirm').focus();
}
```

### 6. Drop section — auto-calculate from starred row

```js
function updateDropSection() {
  const t1 = appState.prescription.t1;
  if (!t1 || t1.skip || t1.drop_set_basis === null) return;

  const starredSet = workUpSets.find(s => s.isRM);
  const rmWeight = starredSet?.weight ?? null;

  let dropWeight;
  if (t1.drop_set_basis === 'rm') {
    if (rmWeight === null) {
      showDropSectionLocked('Enter your RM weight above to unlock drop sets.');
      return;
    }
    dropWeight = roundToNearest5(rmWeight * t1.drop_set_pct);
  } else {
    // tm-based — no RM needed; unlocks as soon as any set is starred
    if (!starredSet) {
      showDropSectionLocked(`Star your ${t1.find_rm}RM attempt above to unlock drop sets.`);
      return;
    }
    dropWeight = roundToNearest5(t1.tm * t1.drop_set_pct);
  }

  renderDropSets(dropWeight, t1.reps_per_set, t1.sets, t1.last_set_amrap);
}
```

### 7. Payload assembly — set_type values

When saving the workout, map work-up rows to `set_type`:
- Starred row → `'rm_attempt'`
- All other work-up rows → `'work_up'`

```js
const t1Sets = workUpSets.map((s, i) => ({
  set_type:    s.isRM ? 'rm_attempt' : 'work_up',
  set_number:  i + 1,
  weight:      s.weight,
  reps_target: s.isRM ? t1.find_rm : null,
  reps_actual: s.reps,
  is_amrap:    0,
  drop_set_basis: null,
}));
// ... append drop set rows with set_type: 'working_set' or 'drop_set'
```

`update_rep_maxes()` in workouts.py already filters `set_type == 'rm_attempt'` — no backend change needed.

### 8. Client-side T1_TABLE constant — update week 6

The frontend mirrors prescription.py's T1_TABLE for the advance-week preview. Update week 6:

```js
// index.html (search for "Client-side mirrors of prescription.py")
const T1_TABLE = {
  1:10, 2:8, 3:6, 4:4, 5:2,
  6: null,   // ← was 1; week 6 is pure rest — no T1 RM
  7:6, 8:4, 9:2, 10:5, 11:3, 12:1
};
```

The advance-week preview builder already handles `null` values — just ensure the week-6 branch shows "Rest Week" for T1 (not "1RM test").

## What to Avoid

- **Pre-filling warmup weights** — the old 40/55/70% TM warmup rows are gone. Start the section empty and let the user add sets manually.
- **Auto-detecting the RM set** (e.g. heaviest weight or last set) — fails for failed attempts, multiple heavy sets, or post-RM cooldown sets. Explicit star is required.
- **Showing the work-up section for week 6** — `find_rm: None` means no T1 at all. Hide both `#section-work-up` and `#section-drops`.
- **Using `find_rm` as the rep count for drop-set PR tracking** — use `reps_actual` from the starred row. A user targeting 6RM but getting 4 reps has set a 4RM PR at that weight.
- **Allowing multiple starred rows** — clear all `isRM` flags before setting the new one.
- **Skipping the delete confirmation** — always show the centered modal before removing a row.

## Constraints

- `set_type: 'work_up'` is a new value — must be added to `VALID_SET_TYPES` in workouts.py if any endpoint validates set_type on write. Currently `VALID_SET_TYPES` only guards the update/delete endpoints (set_type='t1'/'t2a'/'t3' mapping to table names) — `work_up` in the t1_sets table is fine without touching that allowlist.
- Rounding: `round(value / 5) * 5` for all drop weights. Python's `calculate_t2a_weight()` uses banker's rounding at the 5lb boundary — use the same function for drop weights if calling from the backend, or `Math.round(v / 5) * 5` on the frontend (standard rounding, differs only at the exact 2.5lb midpoint — acceptable).
- Week 6 T2A_TABLE already returns `{"rest": True}` — no backend change needed for T2a on week 6.

## Origin

Synthesized from spikes: 001-work-up-rm-ux, 002-program-table-corrections, 003-drop-weight-rm-linkage
Source files: `sources/001-work-up-rm-ux/`, `sources/002-program-table-corrections/`, `sources/003-drop-weight-rm-linkage/`
