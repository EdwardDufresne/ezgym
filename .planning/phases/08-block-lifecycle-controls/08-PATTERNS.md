# Phase 8: Block Lifecycle Controls — Pattern Map

**Mapped:** 2026-05-18
**Files analyzed:** 3 (frontend/index.html — 3 feature areas; api/main.py; api/blocks.py — read-only)
**Analogs found:** All patterns sourced from existing codebase — no missing analogs

---

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|------|-----------|----------------|---------------|
| `frontend/index.html` — restart view + DOM | component / view | request-response | existing `view-settings` + `view-block-summary` DOM | exact |
| `frontend/index.html` — VIEWS array | config | — | line 1876: `const VIEWS = [...]` | exact |
| `frontend/index.html` — `renderRestartScreen()` | component / render fn | request-response | `renderSettings()` lines 3922–3937 | exact |
| `frontend/index.html` — restart `apiFetch` call | service call | request-response | `btn-restart-block` handler lines 3486–3515 | exact |
| `frontend/index.html` — `<dialog id="dialog-advance-week">` | component / dialog | event-driven | `<dialog id="modal-pr">` lines 1416–1424 | exact |
| `frontend/index.html` — `openAdvanceWeekDialog()` | utility | event-driven | `showPRModal()` lines 2971–2992 | exact |
| `frontend/index.html` — advance-week trigger in `handleCompleteWorkout` | controller | event-driven | PR modal trigger lines 2956–2963 | exact |
| `frontend/index.html` — "Advance week" button in Manage Block | component | event-driven | `btn-rewind-week` / `btn-restart-block` lines 1356–1358 | exact |
| `frontend/index.html` — `makeAddSetRow(contentEl, opts)` | utility / factory | event-driven | `makeSetRow()` lines 2313–2422 | role-match |
| `frontend/index.html` — add-set wiring in `renderT2aSection`, `renderT3Section`, `renderDropSetsSection` | component | event-driven | existing section render fns lines 2520–2599, 2703+ | exact |
| `api/main.py` — `POST /api/v1/blocks/{id}/restart` | route | request-response | already exists at line 383 — **no new code** | — |
| `api/blocks.py` — `restart_block()` | service | CRUD | already exists at line 284 — **no new code** | — |

---

## Pattern Assignments

### VIEWS Array — where to insert 'restart'

**Source:** `frontend/index.html` line 1876

```javascript
const VIEWS = ['home', 'workout', 'settings', 'pr-board', 'block-summary', 'block-history', 'workout-detail'];
```

**Action:** Append `'restart'` to this array. It must also have a matching `<div id="view-restart" class="view">` in the DOM. Insert the view `<div>` after `view-settings` (line 1279) and before the PR Board view (line 1281).

**`showView` function** (lines 1880–1901) — iterates VIEWS to add/remove `.active` class, then calls `renderSettings()` only for `'settings'`. Add a parallel branch for `'restart'`:

```javascript
if (name === 'settings') renderSettings();
// ADD:
if (name === 'restart') renderRestartScreen();
```

---

### `renderRestartScreen()` — settings analog

**Analog:** `renderSettings()` at lines 3922–3937

```javascript
function renderSettings() {
  if (!appState.block) { showToast('No active block'); return; }
  const b = appState.block;
  document.getElementById('settings-tm-squat').value = b.tm_squat;
  document.getElementById('settings-tm-bench').value = b.tm_bench;
  document.getElementById('settings-tm-deadlift').value = b.tm_deadlift;
  document.getElementById('settings-tm-ohp').value = b.tm_ohp;
  // ...read-only T2a display...
}
```

**Pattern for `renderRestartScreen()`:** Same guard (`if (!appState.block) return`), then populate all 8 `<input type="number">` fields from `appState.block`:

```javascript
function renderRestartScreen() {
  if (!appState.block) { showView('home'); return; }
  const b = appState.block;
  document.getElementById('restart-tm-squat').value = b.tm_squat;
  document.getElementById('restart-tm-bench').value = b.tm_bench;
  document.getElementById('restart-tm-deadlift').value = b.tm_deadlift;
  document.getElementById('restart-tm-ohp').value = b.tm_ohp;
  document.getElementById('restart-t2a-rdl').value = b.t2a_tm_rdl;
  document.getElementById('restart-t2a-bss').value = b.t2a_tm_bss;
  document.getElementById('restart-t2a-db-bench').value = b.t2a_tm_db_bench;
  document.getElementById('restart-t2a-db-ohp').value = b.t2a_tm_db_ohp;
}
```

---

### Settings View DOM — where Danger Zone is inserted

**Source:** `frontend/index.html` lines 1219–1279

Structure of `view-settings`:
```
<div id="view-settings" class="view">
  <div class="container">
    <div class="settings-header"> ... </div>
    <div class="settings-section"> T1 TMs </div>
    <div class="settings-section"> T2a Starting Weights </div>
    <div class="settings-section"> Display </div>
    <button id="btn-save-tms" ...>Save TM</button>
    ← INSERT Danger Zone <div> here (after btn-save-tms, before closing </div>)
  </div>
</div>
```

**Danger Zone pattern:** Red-bordered box, only rendered when `appState.block` is non-null. Visibility is toggled at render time by `renderSettings()` calling `el.style.display = appState.block ? 'block' : 'none'`.

**Button that navigates to restart view (D-01):**
```html
<div id="settings-danger-zone" class="settings-section danger-zone" style="border:1px solid var(--color-destructive); border-radius:var(--radius-md); padding:var(--space-md);">
  <h3 style="color:var(--color-destructive);">Danger Zone</h3>
  <p class="rm-reference">Starting a new block will abandon this one. History is preserved.</p>
  <button id="btn-danger-restart" class="btn-secondary" style="min-height:44px; width:100%;">Restart Training Block</button>
</div>
```

Event wiring analog — copy from `btn-settings` handler (line 2176):
```javascript
document.getElementById('btn-settings').addEventListener('click', () => {
  showView('settings');
});
// Pattern for Danger Zone button:
document.getElementById('btn-danger-restart').addEventListener('click', () => {
  renderRestartScreen();
  showView('restart');
});
```

---

### Restart view DOM structure

**Analog:** `view-settings` DOM at lines 1219–1279, plus `modal-confirm-action` at lines 1448–1457.

The restart view follows `view-settings` HTML structure with `.settings-header` back button and `.settings-section` field groups. The confirm dialog follows the `modal-confirm-action` pattern.

**Restart confirm dialog** — copy `modal-confirm-action` pattern but with a new `id`:

```html
<dialog id="dialog-restart-confirm">
  <div class="modal-content">
    <h2>Restart Training Block?</h2>
    <p id="restart-confirm-summary" style="color:var(--color-text-secondary);"></p>
    <div class="modal-actions">
      <button id="btn-restart-confirm" class="btn-destructive">Restart Block</button>
      <button id="btn-restart-cancel" class="btn-secondary">Cancel</button>
    </div>
  </div>
</dialog>
```

**Dialog open/close pattern** (from `showConfirmDialog`, lines 3573–3587):
```javascript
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

---

### Restart API call — `apiFetch` not `apiWrite` (D-05)

**Source:** `apiFetch` definition at lines 1613–1623; existing restart call at lines 3500–3513.

**`apiFetch` signature:**
```javascript
async function apiFetch(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.detail || `HTTP ${res.status}`);
  }
  return res.json();
}
```

**Pattern for restart call** (D-05 — use `apiFetch`, not `apiWrite`):
```javascript
// Validate all 8 fields > 0 before opening dialog
const vals = collectRestartTMs(); // read the 8 inputs
if (vals === null) { showToast('All TM fields must be greater than 0.'); return; }
// Show summary in dialog, then on confirm:
const newBlock = await apiFetch(
  `/api/v1/blocks/${appState.block.id}/restart`,
  { method: 'POST', body: JSON.stringify(vals) }
);
await renderHome();
showView('home');
showToast('Block restarted. Starting week 1.', 'success');
```

**Post-restart pattern** (D-07) — analog is `btn-restart-block` handler at lines 3501–3513:
```javascript
const resp = await apiWrite('/api/v1/blocks/' + _summaryBlockId + '/restart', 'POST', payload);
if (resp) {
  await renderHome();
  showView('home');
  showToast('Block restarted. Starting week 1.', 'success');
}
```

---

### Backend: `BlockRestart` Pydantic model — ALREADY EXISTS

**Source:** `api/main.py` lines 143–159

```python
class BlockRestart(BaseModel):
    """Request body for POST /api/v1/blocks/{id}/restart (D-01/D-04)."""
    tm_squat: int = Field(gt=0)
    tm_bench: int = Field(gt=0)
    tm_deadlift: int = Field(gt=0)
    tm_ohp: int = Field(gt=0)
    t2a_tm_rdl: float = Field(gt=0)
    t2a_tm_bss: float = Field(gt=0)
    t2a_tm_db_bench: float = Field(gt=0)
    t2a_tm_db_ohp: float = Field(gt=0)
```

**Route:** `api/main.py` lines 383–395 — `POST /api/v1/blocks/{id}/restart` already registered and calls `restart_block(id, body.model_dump())`.

**`restart_block()` function:** `api/blocks.py` lines 284–388 — complete, single-transaction, carries forward exercise selections. **No backend changes needed.**

---

### Backend: advance-week endpoint — `?force=true` ALREADY WORKS

**Source:** `api/main.py` lines 333–350

```python
@app.put(f"{API_PREFIX}/blocks/{{id}}/advance-week")
def put_advance_week(id: int, force: bool = False) -> dict:
    try:
        return advance_week(id, force=force)
    except ValueError as exc:
        if "not found" in str(exc):
            raise HTTPException(status_code=404, detail="block not found") from exc
        raise HTTPException(status_code=409, ...) from exc
```

**`advance_week` function:** `api/blocks.py` lines 168–212 — `force=False` param, skips 4-day guard when `force=True`. **No backend changes needed.**

---

### Manage Block section — where "Advance week" button is inserted

**Source:** `frontend/index.html` lines 1351–1361

```html
<div id="manage-block-section" style="margin-top:var(--space-xl);">
  <hr style="border-color:var(--color-border); margin-bottom:var(--space-lg);">
  <details id="manage-block-details">
    <summary class="form-section-title" style="cursor:pointer; list-style:none; padding:var(--space-sm) 0;">Manage this block</summary>
    <div style="display:flex; flex-direction:column; gap:var(--space-sm); margin-top:var(--space-md);">
      <button id="btn-rewind-week" class="btn-secondary" style="min-height:44px;">Rewind week</button>
      <button id="btn-restart-block" class="btn-secondary" style="min-height:44px;">Restart block</button>
      <button id="btn-restart-cycle" class="btn-secondary" style="min-height:44px;">Restart full program</button>
    </div>
  </details>
</div>
```

**Insert "Advance week" button as the first button** in the flex column (above Rewind week), matching the same `btn-secondary` styling and `min-height:44px`:
```html
<button id="btn-advance-week" class="btn-secondary" style="min-height:44px;">Advance week</button>
```

**Event wiring analog** — copy `btn-rewind-week` handler pattern (lines 3461–3484), but call `openAdvanceWeekDialog(true)` (force mode per D-11):
```javascript
document.getElementById('btn-advance-week').addEventListener('click', () => {
  if (!appState.block) return;
  openAdvanceWeekDialog(true); // always force from Manage Block
});
```

---

### `<dialog id="dialog-advance-week">` — PR modal analog

**Analog:** `<dialog id="modal-pr">` at lines 1416–1424

```html
<dialog id="modal-pr" style="max-width:min(360px,90vw);padding:var(--space-lg);">
  <div class="modal-content">
    <h2>New PRs!</h2>
    <ul id="pr-list"></ul>
    <div class="modal-actions">
      <button id="btn-dismiss-pr" class="btn-primary" style="min-height:48px;">Nice work</button>
    </div>
  </div>
</dialog>
```

**Pattern for advance-week dialog** (D-09):
```html
<dialog id="dialog-advance-week" style="max-width:min(360px,90vw);padding:var(--space-lg);">
  <div class="modal-content">
    <div id="advance-week-badge"></div>
    <h2 id="advance-week-title"></h2>
    <p id="advance-week-subtitle" style="color:var(--color-text-secondary);"></p>
    <div id="advance-week-force-warning" style="display:none; color:var(--color-text-secondary);"></div>
    <div id="advance-week-preview" class="settings-section"></div>
    <div class="modal-actions">
      <button id="btn-advance-week-confirm" class="btn-primary" style="min-height:48px;">Advance to Week N</button>
      <button id="btn-advance-week-cancel" class="btn-secondary">Not yet</button>
    </div>
  </div>
</dialog>
```

---

### `openAdvanceWeekDialog()` — `showPRModal` analog

**Analog:** `showPRModal()` at lines 2971–2992 for DOM population + `.showModal()`.
**Analog:** PR modal dismiss handler at lines 2204–2216 for close + navigate pattern.

```javascript
function showPRModal(alltimePrs, blockPrs) {
  // populate list ...
  document.getElementById('modal-pr').showModal();
}

document.getElementById('btn-dismiss-pr').addEventListener('click', () => {
  document.getElementById('modal-pr').close();
  showView('home');
  renderHome();
});

// Prevent PR modal from closing via Escape key or backdrop tap
const prModal = document.getElementById('modal-pr');
prModal.addEventListener('cancel', (e) => e.preventDefault());
prModal.addEventListener('click', (e) => {
  if (e.target === prModal) e.preventDefault();
});
```

**Pattern for `openAdvanceWeekDialog(force = false)`:**
```javascript
function openAdvanceWeekDialog(force = false) {
  const block = appState.block;
  if (!block) return;
  // populate title, preview (from T1_TABLE / T2A_TABLE client-side constants, D-10)
  document.getElementById('advance-week-force-warning').style.display = force ? 'block' : 'none';
  document.getElementById('dialog-advance-week').showModal();
}
```

**Advance API call uses `apiWrite` (D-12):**
```javascript
const resp = await apiWrite(
  `/api/v1/blocks/${appState.block.id}/advance-week?force=true`,
  'PUT',
  null
);
if (resp) {
  document.getElementById('dialog-advance-week').close();
  await renderHome();
  showToast('Week advanced.', 'success');
}
```

---

### Advance-week auto-modal trigger in `handleCompleteWorkout` (D-08)

**Source:** `handleCompleteWorkout` at lines 2827–2969, PR show branch at lines 2956–2963.

**Existing PR trigger pattern:**
```javascript
const result = await postWorkout(payload);
clearDraft();

const alltimePrs = Array.isArray(result.new_alltime_prs) ? result.new_alltime_prs : [];
const blockPrs = Array.isArray(result.new_block_prs) ? result.new_block_prs : [];
if (alltimePrs.length > 0 || blockPrs.length > 0) {
  showPRModal(alltimePrs, blockPrs);
} else {
  showView('home');
  await renderHome();
}
```

**Extended pattern for advance-week chaining (D-08):**
```javascript
const result = await postWorkout(payload);
clearDraft();

const alltimePrs = Array.isArray(result.new_alltime_prs) ? result.new_alltime_prs : [];
const blockPrs = Array.isArray(result.new_block_prs) ? result.new_block_prs : [];

showView('home');
await renderHome();

// Check if week is now complete (4 days logged)
const completedDays = Array.isArray(appState.block?.completed_days)
  ? appState.block.completed_days : [];

if (alltimePrs.length > 0 || blockPrs.length > 0) {
  showPRModal(alltimePrs, blockPrs);
  // PR modal dismiss handler chains advance-week dialog if week complete
} else if (completedDays.length >= 4) {
  setTimeout(() => openAdvanceWeekDialog(false), 300);
}
```

**PR modal dismiss — chain advance dialog:**
The existing `btn-dismiss-pr` handler (lines 2204–2208) closes the modal, navigates home, and calls `renderHome()`. After `renderHome()`, check `appState.block.completed_days.length >= 4` and open advance dialog with `setTimeout`.

---

### `makeSetRow` function signature

**Source:** `frontend/index.html` lines 2313–2314

```javascript
function makeSetRow(setNumber, weightVal, repsVal, options) {
  // options: { weightReadonly, noWeight, noRpe, isNordic, setIndex }
```

- `setNumber` — integer, displayed as "Set N" label
- `weightVal` — number or null (null renders empty placeholder)
- `repsVal` — number or null
- `options` — object with flags: `noWeight`, `noRpe`, `isNordic`, `setIndex`, `weightReadonly`
- Returns a `.set-row` div with `.input-weight`, `.input-reps` (optionally `.input-rpe`), `.btn-complete-set`, `.btn-delete-set`

---

### `makeAddSetRow(contentEl, opts)` — factory function (D-15)

**Analog:** `makeSetRow` (lines 2313–2422), existing delete button renumber pattern (lines 2406–2417), `insertBefore` is standard DOM.

**Pattern to copy for the button creation:**
```javascript
// Pattern from makeSetRow delete button — how new rows interact with the container:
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

**`makeAddSetRow` implementation pattern (D-15, D-17):**
```javascript
function makeAddSetRow(contentEl, opts) {
  const btn = document.createElement('button');
  btn.className = 'btn-add-set';          // dashed border, D-14 visual
  btn.textContent = '+ Add set';
  btn.addEventListener('click', () => {
    const setRows = contentEl.querySelectorAll('.set-row');
    const lastRow = setRows[setRows.length - 1];
    const lastWeight = lastRow?.querySelector('.input-weight')?.value ?? null;
    const lastReps   = lastRow?.querySelector('.input-reps')?.value ?? null;
    const nextNum = setRows.length + 1;   // D-17: no renumber on insert
    const newRow = makeSetRow(nextNum, lastWeight, lastReps, opts);
    contentEl.insertBefore(newRow, btn);
    // Focus weight input (or reps if noWeight)
    const focusEl = opts.noWeight
      ? newRow.querySelector('.input-reps')
      : newRow.querySelector('.input-weight');
    focusEl?.focus();
    saveDraft();
  });
  return btn;
}
```

---

### Add-set wiring in section render functions (D-18)

**D-18 scope:** T1 Drop Sets (`#section-drops`), T2a (`#section-t2a`), T3a sub-block, T3b sub-block. NOT Warmup, NOT RM.

**T2a render analog** — `renderT2aSection` ends at line 2552 (after last `makeSetRow` call, before `markBtn`). Insert `makeAddSetRow(content, {})` after the set loop, before `markBtn`:

```javascript
// After for-loop that creates set rows (line 2533-2545):
content.appendChild(makeAddSetRow(content, {}));

const markBtn = document.createElement('button');
// ...
```

**T3 render analog** — T3a and T3b are rendered inline in `renderT3Section` (lines 2555–2598). Per D-16, each sub-block needs a scoped container div:

```javascript
// T3A sub-block (replaces bare content.appendChild calls):
const t3aContainer = document.createElement('div');
t3aContainer.className = 't3-subblock';
// append T3A rows to t3aContainer, then:
t3aContainer.appendChild(makeAddSetRow(t3aContainer, { isNordic: isNordic, noRpe: isNordic }));
content.appendChild(t3aContainer);

// divider appended to content as before...

// T3B sub-block:
const t3bContainer = document.createElement('div');
t3bContainer.className = 't3-subblock';
// append T3B rows to t3bContainer, then:
t3bContainer.appendChild(makeAddSetRow(t3bContainer, { noRpe: true }));
content.appendChild(t3bContainer);
```

**T1 Drop Sets analog** — `renderDropSetsSection` uses inline DOM construction (lines 2703+). The section-content container is `const content = document.querySelector('#section-drops .section-content')`. After the drop-set for-loop closes, before any `markBtn`:

```javascript
content.appendChild(makeAddSetRow(content, {}));
```

---

## Shared Patterns

### `apiWrite` — queueable POST/PUT (use for advance-week, D-12)

**Source:** `frontend/index.html` lines 1699–1729

```javascript
async function apiWrite(url, method, body) {
  try {
    const response = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body !== null && body !== undefined ? JSON.stringify(body) : undefined,
    });
    if (!response.ok) {
      let detail;
      try { detail = (await response.json()).detail; } catch {}
      throw new ServerError(response.status, detail);
    }
    return response;
  } catch (err) {
    if (err instanceof TypeError) {
      enqueueWrite({ url, method, body: JSON.stringify(body), ... });
      // Return undefined — caller checks for undefined/null
    } else {
      throw err; // ServerError — re-throw for caller
    }
  }
}
```

**Apply to:** advance-week confirm button, Manage Block "Advance week" button handler.

### `apiFetch` — non-queueable destructive fetch (use for restart, D-05)

**Source:** `frontend/index.html` lines 1613–1623

```javascript
async function apiFetch(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.detail || `HTTP ${res.status}`);
  }
  return res.json();
}
```

**Apply to:** restart confirm button handler only.

### Error handling pattern

**Source:** `btn-rewind-week` handler lines 3469–3483 (representative)

```javascript
try {
  const resp = await apiWrite('/api/v1/blocks/...', 'PUT', null);
  if (resp) {
    await renderHome();
    showView('home');
    showToast('...', 'success');
  } else {
    showToast('Failed. Check connection and try again.');
  }
} catch {
  showToast('Failed. Check connection and try again.');
}
```

**Apply to:** all three feature areas' API call sites.

### Toast pattern

**Source:** `frontend/index.html` lines 1658–1666

```javascript
function showToast(msg, type = 'error') {
  const toast = document.createElement('div');
  toast.className = 'toast' + (type === 'error' ? ' toast-error' : '');
  toast.textContent = msg;
  document.body.appendChild(toast);
  setTimeout(() => {
    if (toast.parentNode) toast.parentNode.removeChild(toast);
  }, 4000);
}
```

**Apply to:** all three feature areas. Success toasts use `showToast('...', 'success')`.

### `saveDraft()` call after DOM mutation

Every set-row interaction that modifies the workout DOM calls `saveDraft()`. The `makeAddSetRow` click handler must call `saveDraft()` after inserting the new row (same as delete button at line 2417).

---

## No Analog Found

None — all Phase 8 patterns have close analogs in the existing codebase. The backend (`BlockRestart` model, `restart_block()`, `advance_week(force=)`, `POST /restart`, `PUT /advance-week`) is fully implemented already.

---

## Metadata

**Analog search scope:** `frontend/index.html` (3,986 lines), `api/main.py` (921 lines), `api/blocks.py` (495 lines)
**Files scanned:** 3 source files + CONTEXT.md + SKILL.md
**Pattern extraction date:** 2026-05-18
