# Advance Week

## Requirements

- Advance week dialog must auto-appear after the 4th workout of a week is saved (matches existing PR modal flow timing)
- Dialog must show next week's T1 RM target and T2a reps/sets/pct as a preview before confirming
- "Advance week" button must also live in Manage Block collapsible, accessible at any time (force path)
- Force-advance (skip-day case) uses `?force=true` query param on the existing endpoint; UI shows a warning text but does not block the action

## How to Build It

### 1. Trigger point — after workout save

In `handleCompleteWorkout()`, after `postWorkout(payload)` returns `result`:

```js
const result = await postWorkout(payload);
clearDraft();

const completedDays = Array.isArray(result.completed_days) ? result.completed_days : [];
const alltimePrs = Array.isArray(result.new_alltime_prs) ? result.new_alltime_prs : [];
const blockPrs = Array.isArray(result.new_block_prs) ? result.new_block_prs : [];

if (alltimePrs.length > 0 || blockPrs.length > 0) {
  showPRModal(alltimePrs, blockPrs);
  // advance dialog fires after PR modal closes (see PR modal close handler)
} else if (completedDays.length >= 4) {
  showView('home');
  await renderHome();
  setTimeout(() => openAdvanceWeekDialog(false), 300);
} else {
  showView('home');
  await renderHome();
}
```

When PRs exist AND week is complete, chain them: show PR modal first, then on PR modal close check if week is also complete and open advance dialog.

### 2. Dialog HTML

Add to the page (reuses existing `<dialog>` pattern):

```html
<dialog id="dialog-advance-week">
  <div class="dialog-header">
    <div class="week-complete-badge" id="adv-badge"></div>
    <h2 id="adv-title"></h2>
    <p id="adv-subtitle" style="color:var(--color-text-secondary);font-size:14px;"></p>
  </div>

  <div id="adv-force-warning" style="display:none;
    background:rgba(239,68,68,0.08); border:1px solid rgba(239,68,68,0.25);
    border-radius:var(--radius-sm); padding:var(--space-sm) var(--space-md);
    margin-bottom:var(--space-lg); font-size:14px; color:var(--color-destructive);">
    Not all days are logged for this week. You can still advance — any skipped days stay in history.
  </div>

  <div style="background:var(--color-bg); border:1px solid var(--color-border);
    border-radius:var(--radius-md); padding:var(--space-md); margin-bottom:var(--space-lg);">
    <div style="font-size:14px; color:var(--color-text-secondary);
      text-transform:uppercase; letter-spacing:0.05em; margin-bottom:var(--space-sm);">
      Week <span id="adv-preview-week"></span> preview
    </div>
    <div id="adv-preview-rows"></div>
  </div>

  <div style="display:flex; flex-direction:column; gap:var(--space-sm);">
    <button id="btn-confirm-advance" class="btn-primary"></button>
    <button id="btn-cancel-advance" class="btn-secondary"></button>
  </div>
</dialog>
```

### 3. Open dialog function

```js
function openAdvanceWeekDialog(forceMode) {
  const currentWeek = appState.block.current_week;
  const nextWeek = currentWeek + 1;
  const completedDays = appState.block.completed_days || [];

  document.getElementById('adv-badge').textContent = `✓ Week ${currentWeek} complete`;
  document.getElementById('adv-title').textContent = nextWeek <= 12
    ? `Advance to Week ${nextWeek}?` : 'Week 12 complete';
  document.getElementById('adv-subtitle').textContent = forceMode
    ? `Currently on Week ${currentWeek}.` : 'All 4 workouts done.';

  const warning = document.getElementById('adv-force-warning');
  warning.style.display = (forceMode && completedDays.length < 4) ? 'block' : 'none';

  buildNextWeekPreview(nextWeek);

  document.getElementById('btn-confirm-advance').textContent =
    nextWeek <= 12 ? `Advance to Week ${nextWeek}` : 'Complete Block';
  document.getElementById('btn-cancel-advance').textContent =
    `Not yet, stay on Week ${currentWeek}`;

  document.getElementById('dialog-advance-week').showModal();
}
```

### 4. Next-week preview builder (client-side, no API call)

The T1 and T2a tables are static program constants — derive the preview entirely client-side:

```js
// Mirror of prescription.py T1_TABLE (find_rm by week)
const T1_TABLE = {
  1:10, 2:8, 3:6, 4:4, 5:2,
  6: null,  // week 6 = pure rest — no T1 RM (corrected per spike 002-program-table-corrections)
  7:6, 8:4, 9:2, 10:5, 11:3, 12:1
};
// Mirror of prescription.py T2A_TABLE
const T2A_TABLE = {
  1:{reps:10,sets:4,pct:0.50}, 2:{reps:8,sets:4,pct:0.60},
  3:{reps:6,sets:4,pct:0.70},  4:{reps:4,sets:5,pct:0.75},
  5:{reps:2,sets:7,pct:0.80},  6:null,
  7:{reps:10,sets:4,pct:0.50}, 8:{reps:8,sets:4,pct:0.60},
  9:{reps:6,sets:4,pct:0.70},  10:{reps:4,sets:5,pct:0.75},
  11:{reps:2,sets:7,pct:0.80}, 12:null,
};

function buildNextWeekPreview(nextWeek) {
  const rows = document.getElementById('adv-preview-rows');
  rows.innerHTML = '';
  document.getElementById('adv-preview-week').textContent = nextWeek;

  if (nextWeek > 12) {
    rows.innerHTML = '<span style="color:var(--color-text-secondary);font-size:14px;">Block complete.</span>';
    return;
  }

  const isRest = (nextWeek === 6 || nextWeek === 12);
  const t1rm = T1_TABLE[nextWeek];
  const t2a = T2A_TABLE[nextWeek];

  addPreviewRow(rows, 'T1 main set', `${t1rm}RM test`, true);
  if (t2a) {
    addPreviewRow(rows, 'T2a reps',
      `${t2a.reps} reps × ${t2a.sets} sets @ ${Math.round(t2a.pct * 100)}%`, false);
  } else {
    addPreviewRow(rows, 'T2a', 'Rest week', false);
  }
}

function addPreviewRow(container, label, value, highlight) {
  const row = document.createElement('div');
  row.style.cssText = 'display:flex;justify-content:space-between;align-items:baseline;margin-bottom:4px;';
  row.innerHTML = `
    <span style="font-size:14px;color:var(--color-text-secondary);">${label}</span>
    <span style="font-weight:600;${highlight ? 'color:var(--color-accent);' : ''}">${value}</span>
  `;
  container.appendChild(row);
}
```

### 5. Confirm handler

```js
document.getElementById('btn-confirm-advance').addEventListener('click', async () => {
  const isForce = document.getElementById('adv-force-warning').style.display !== 'none';
  document.getElementById('dialog-advance-week').close();
  const url = `/api/v1/blocks/${appState.block.id}/advance-week` +
    (isForce ? '?force=true' : '');
  try {
    const resp = await apiWrite(url, 'PUT', null);
    if (resp) {
      await renderHome();
      showToast(`Advanced to Week ${resp.current_week}.`, 'success');
    }
  } catch {
    showToast('Failed to advance. Check connection and try again.');
  }
});

document.getElementById('btn-cancel-advance').addEventListener('click', () => {
  document.getElementById('dialog-advance-week').close();
});
```

### 6. Manage Block "Advance week" button

In the `manage-block-section`, add the advance button alongside the existing rewind button:

```html
<button id="btn-advance-week" class="btn-secondary" style="min-height:44px;">Advance week</button>
```

Wire up:
```js
document.getElementById('btn-advance-week').addEventListener('click', () => {
  if (!_summaryBlockId || !_summaryCurrentWeek) return;
  openAdvanceWeekDialog(true);  // always force=true from Manage Block
});
```

Note: `openAdvanceWeekDialog(true)` reads from `appState.block` so ensure `_summaryBlockId` is set and appState is synced when entering block summary.

### 7. Backend — `?force=true` query param (already implemented)

`api/blocks.py` — `advance_week(block_id, force=False)`: guard is `if not force and len(completed_days) < 4`.

`api/main.py` — `put_advance_week(id, force=False)`: FastAPI auto-parses `?force=true` as Python bool.

No further backend changes needed.

## What to Avoid

- **Showing advance dialog before home re-renders** — call `renderHome()` first (updates `appState.block.completed_days`), then `setTimeout(openAdvanceWeekDialog, 300)`.
- **Using `apiFetch` for advance-week** — use `apiWrite` so it queues on offline; advancing a week is safe to retry (idempotent if week is already advanced).
- **Opening advance dialog when PRs also fired** — sequence them: PR modal first, advance dialog after PR modal closes, not simultaneously.
- **Calling prescription endpoint for the preview** — pure client-side from static tables; no API call needed.
- **Blocking the force path** — Manage Block advance button should ALWAYS open the dialog regardless of days completed; only show the warning, never block.

## Constraints

- `completed_days` is only populated on the active block response (`GET /blocks/current`) — not on the advance-week response directly. After calling advance-week, call `renderHome()` to re-fetch the block with updated week + fresh `completed_days = []`.
- Week 12 advance is the end of the block — the dialog should say "Complete Block" not "Advance to Week 13"
- `apiWrite` queues writes for offline retry; ensure the queue deduplicate/idempotent concern is acceptable for week advance (it is — advancing an already-advanced week is a no-op at week 12)

## Origin

Synthesized from spikes: 004, 005
Source files: `sources/004-advance-week-auto-modal/`, `sources/005-force-advance-api/`
