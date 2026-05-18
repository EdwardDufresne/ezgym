# Block Restart Flow

## Requirements

- Must pre-populate the restart form with current TMs (user edits from a known baseline — never a blank form)
- Must not be easily accidentally triggered (destructive action — abandons current block)
- Must extend the backend restart endpoint to accept optional new TM values
- Must show updated TMs on home screen immediately after restart
- T2a weights must also be editable on the restart screen (deload scenarios lower both T1 and T2a)
- Exercise selections carry forward from old block silently (not shown on restart screen — too much noise)
- `apiFetch()` (not `apiWrite()`) must be used — restart is an offline-unsafe destructive operation

## How to Build It

### 1. Navigation entry point

Settings → Danger Zone section at the bottom. Only visible when an active block exists.

```html
<!-- In view-settings, after TM display section -->
<div id="settings-danger-zone" class="danger-zone" style="display:none;">
  <p class="danger-zone-desc">Restart the current training cycle from Week 1. ...</p>
  <button id="btn-restart-entry" class="btn-secondary" style="min-height:44px;">
    Restart Training Block
  </button>
</div>
```

Show/hide in `renderSettings()`:
```js
document.getElementById('settings-danger-zone').style.display =
  appState.block ? 'block' : 'none';
```

### 2. Restart view HTML

Register `'restart'` in the VIEWS array. View has:
- Context banner showing what will be abandoned and that history is preserved
- T1 form: 4 labeled `<input type="number">` fields (squat, bench, deadlift, OHP)
- T2a form: 4 labeled `<input type="number">` fields (RDL, BSS, DB Bench, DB OHP)
- "Restart Block at Week 1" (btn-destructive) and "Cancel" (btn-secondary) buttons

### 3. Pre-populate on navigate

```js
function renderRestartScreen() {
  const b = appState.block;
  // T1
  document.getElementById('input-restart-tm-squat').value    = b.tm_squat ?? '';
  document.getElementById('input-restart-tm-bench').value    = b.tm_bench ?? '';
  document.getElementById('input-restart-tm-deadlift').value = b.tm_deadlift ?? '';
  document.getElementById('input-restart-tm-ohp').value      = b.tm_ohp ?? '';
  // T2a
  document.getElementById('input-restart-t2a-rdl').value     = b.t2a_tm_rdl ?? '';
  document.getElementById('input-restart-t2a-bss').value     = b.t2a_tm_bss ?? '';
  document.getElementById('input-restart-t2a-dbbench').value = b.t2a_tm_db_bench ?? '';
  document.getElementById('input-restart-t2a-dbohp').value   = b.t2a_tm_db_ohp ?? '';
}
```

Call `renderRestartScreen()` before `showView('restart')`.

### 4. Confirm dialog

Use `<dialog>` element with `showModal()`. Shows a summary of the NEW TM values the user typed. Two buttons: Cancel (btn-secondary) and "Restart Block" (btn-destructive).

### 5. Validation before opening dialog

```js
const tms = readRestartFormValues();  // parse all 8 inputs
const invalid = Object.values(tms).some(v => isNaN(v) || v <= 0);
if (invalid) { showToast('All training maxes must be positive numbers.'); return; }
document.getElementById('modal-confirm-restart').showModal();
```

### 6. API call on confirm

```js
const payload = {
  tm_squat: tms.squat, tm_bench: tms.bench,
  tm_deadlift: tms.deadlift, tm_ohp: tms.ohp,
  t2a_tm_rdl: tms.rdl, t2a_tm_bss: tms.bss,
  t2a_tm_db_bench: tms.dbbench, t2a_tm_db_ohp: tms.dbohp,
};
const resp = await apiFetch(
  `/api/v1/blocks/${appState.block.id}/restart`, 'POST', payload
);
// then: renderHome() → showView('home') → showToast(...)
```

### 7. Backend (blocks.py / main.py)

`restart_block(block_id, tms: dict)` — requires TMs explicitly. New block uses caller-supplied TMs; exercises copy from old block. No "copy TMs from old block" fallback.

`BlockRestart` Pydantic model with all 8 TM fields, all `Field(gt=0)`.

## What to Avoid

- **Blank restart form** — always pre-populate from `appState.block`. Never let user type from scratch.
- **Single-step confirm** — must require dialog confirmation; the block is immediately abandoned on API call.
- **`apiWrite()` for restart** — restart must fail loudly offline; don't queue it silently.
- **Showing exercise selection on restart screen** — adds noise; exercises carry forward from old block.
- **Optional body with silent TM copy fallback** — explicit TMs required; "silently copy" is a footgun.

## Constraints

- All 8 TM fields required by `BlockRestart` model — frontend must always send all 8, even unchanged ones
- Backend marks old block `abandoned` atomically with creating new one — no partial state possible
- Exercise selections from old block always carry forward (not modifiable on restart screen)

## Origin

Synthesized from spikes: 001, 002
Source files: `sources/001-restart-screen-ux/`, `sources/002-restart-with-new-tms/`
