# Phase 7: Restart History Management — Pattern Map

**Mapped:** 2026-05-17
**Files analyzed:** 6 (2 modified backend files, 1 modified frontend file, plus main.py route wiring)
**Analogs found:** 6 / 6

---

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|------|-----------|----------------|---------------|
| `api/blocks.py` (add `rewind_week`, `restart_block`) | service | CRUD / request-response | `api/blocks.py` `complete_block()` + `advance_week()` | exact — same file, same pattern |
| `api/workouts.py` (add `get_workout_sets`, `update_set`, `delete_set`, `_recalculate_rep_maxes`) | service | CRUD / request-response | `api/workouts.py` `save_workout()` + `update_rep_maxes()` | exact — same file, same pattern |
| `api/main.py` (add 5 new route handlers + Pydantic models) | controller | request-response | `api/main.py` `put_advance_week()`, `put_complete_block()` | exact — same file, same pattern |
| `frontend/index.html` — `#view-workout-detail` new div | component | request-response | `frontend/index.html` `#view-block-history` div | exact — same view system |
| `frontend/index.html` — `#manage-block-section` in block summary | component | event-driven | `frontend/index.html` `#customize-exercises` `<details>` + `modal-confirm-day` | role-match |
| `frontend/index.html` — `openBlockHistory()` augmentation + new JS modules | component | request-response | `frontend/index.html` `openBlockHistory()` + `showBlockSummary()` | exact — same navigation pattern |

---

## Pattern Assignments

### `api/blocks.py` — `rewind_week(block_id)` (service, CRUD)

**Analog:** `api/blocks.py` `advance_week()` (lines 166–208)

**Imports pattern** (lines 1–17 + 19–21):
```python
"""Block lifecycle data-access layer..."""
from datetime import datetime, timezone
import db
```

**Core pattern — `advance_week()` to mirror as `rewind_week()`** (lines 186–208):
```python
def advance_week(block_id: int) -> dict:
    block = get_block(block_id)
    if block is None:
        raise ValueError(f"block {block_id} not found")

    current_week = block["current_week"]
    # ... guard check ...
    new_week = min(current_week + 1, 12)
    conn = db.get_connection()
    try:
        conn.execute(
            "UPDATE blocks SET current_week = ? WHERE id = ?",
            (new_week, block_id),
        )
        conn.commit()
        row = conn.execute(
            "SELECT * FROM blocks WHERE id = ?", (block_id,)
        ).fetchone()
        return row_to_dict(row)
    finally:
        conn.close()
```
**Phase 7 adaptation:** `new_week = max(current_week - 1, 1)` with guard `if block["current_week"] <= 1: raise ValueError("already at week 1")`. No 4-day completeness check needed — rewind is unconditional.

**Core pattern — `complete_block()` to mirror as `restart_block()` abandon step** (lines 211–237):
```python
def complete_block(block_id: int) -> dict:
    completed_at = datetime.now(timezone.utc).isoformat()
    conn = db.get_connection()
    try:
        conn.execute(
            """
            UPDATE blocks
            SET status = 'completed', completed_at = ?
            WHERE id = ?
            """,
            (completed_at, block_id),
        )
        conn.commit()
        row = conn.execute(
            "SELECT * FROM blocks WHERE id = ?", (block_id,)
        ).fetchone()
        return row_to_dict(row)
    finally:
        conn.close()
```
**Phase 7 adaptation for `restart_block()`:** Use `status = 'abandoned'` instead of `'completed'`. Then within the SAME connection (before `conn.close()`), copy the old block's TM and exercise fields and `conn.execute(INSERT INTO blocks ...)` using the `create_block()` column list (lines 49–89). Commit once for atomicity. Do NOT call `create_block()` — it opens its own connection, breaking atomicity.

**Core pattern — `create_block()` INSERT column list to copy** (lines 43–97):
```python
started_at = datetime.now(timezone.utc).isoformat()
cursor = conn.execute(
    """
    INSERT INTO blocks (
        started_at, completed_at, current_week, block_number,
        parent_run_id, status,
        tm_squat, tm_bench, tm_deadlift, tm_ohp,
        t2a_tm_rdl, t2a_tm_bss, t2a_tm_db_bench, t2a_tm_db_ohp,
        exercise_t1_squat, exercise_t1_bench, exercise_t1_deadlift, exercise_t1_ohp,
        exercise_t2a_rdl, exercise_t2a_bss, exercise_t2a_db_bench, exercise_t2a_db_ohp,
        exercise_t3a_squat, exercise_t3b_squat,
        exercise_t3a_bench, exercise_t3b_bench,
        exercise_t3a_deadlift, exercise_t3b_deadlift,
        exercise_t3a_ohp, exercise_t3b_ohp
    ) VALUES (?, NULL, 1, 1, NULL, 'active', ?, ?, ?, ?, ?, ?, ?, ?,
              ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """,
    (started_at, tms["tm_squat"], ...)
)
conn.commit()
block_id = cursor.lastrowid
```
**Phase 7 note:** For `restart_block()`, `parent_run_id` should be set to the abandoned block's `id` so future prescription lookups (Block 1 target) work. All TM and exercise fields are copied verbatim from the old block row.

---

### `api/workouts.py` — `get_workout_sets`, `update_set`, `delete_set`, `_recalculate_rep_maxes` (service, CRUD)

**Analog:** `api/workouts.py` `save_workout()` + `update_rep_maxes()` (lines 186–341 and 78–183)

**Imports pattern** (lines 1–20):
```python
"""Workout persistence and rep-max data-access layer..."""
from datetime import datetime, timezone
import db

_RM_REPS = {1, 2, 3, 4, 5, 6, 8, 10}
```

**Core pattern — caller-owned connection for in-transaction helpers** (`update_rep_maxes`, lines 78–183):
```python
def update_rep_maxes(
    conn,          # ← caller passes open connection; function does NOT commit or close
    workout_id: int,
    block_id: int,
    lift: str,
    t1_sets: list[dict],
) -> list[dict]:
    # Uses conn.execute() only; no conn.commit() / conn.close()
    conn.execute("INSERT INTO rep_maxes (...) VALUES (...)", (...))
```
**Phase 7 adaptation:** `_recalculate_rep_maxes(conn, block_id, lift, reps)` follows the exact same signature convention — accepts the caller's open connection, uses `conn.execute()` only, never commits or closes. The caller (`delete_set` / `update_set`) owns the transaction boundary.

**Core pattern — single-connection transaction with rollback** (`save_workout`, lines 228–340):
```python
conn = db.get_connection()
try:
    # ... all mutations via conn.execute() ...
    conn.commit()
    return {...}
except Exception:
    conn.rollback()
    raise
finally:
    conn.close()
```
**Phase 7 adaptation:** `delete_set()` and `update_set()` use this identical structure:
1. Open one connection
2. Fetch the row first (to capture `reps_actual`, `workout_id` before delete)
3. Execute the mutation (UPDATE or DELETE)
4. JOIN `workouts` to get `lift` and `block_id`
5. Call `_recalculate_rep_maxes(conn, block_id, lift, reps_actual)` if type == 't1'
6. Single `conn.commit()`

**Core pattern — `update_rep_maxes` append-only logic to NOT reuse** (lines 127–183):
```python
# Only inserts new PRs; never deletes old ones
existing_block_best = conn.execute(
    "SELECT weight FROM rep_maxes WHERE block_id=? AND lift=? AND reps=? ORDER BY weight DESC LIMIT 1",
    (block_id, lift, reps_actual)
).fetchone()
if existing_best_weight is not None and weight < existing_best_weight:
    continue  # not a PR — skip (APPEND-ONLY, does not demote)
```
**Phase 7:** `_recalculate_rep_maxes` MUST NOT use this pattern. It must DELETE existing `rep_maxes` rows for the block/lift/reps first, then re-evaluate all surviving t1_sets (see RESEARCH.md Pattern 3 for the full pseudocode).

**Table name allowlist (new — Phase 7):**
```python
VALID_SET_TYPES = {'t1': 't1_sets', 't2a': 't2a_sets', 't3': 't3_sets'}
# In update_set() and delete_set(): validate type before any SQL
if type not in VALID_SET_TYPES:
    raise ValueError(f"invalid set type: {type}")
table = VALID_SET_TYPES[type]
```

---

### `api/main.py` — 5 new route handlers + Pydantic models (controller, request-response)

**Analog:** `api/main.py` `put_advance_week()` (lines 289–305) and `put_complete_block()` (lines 308–318)

**Imports pattern to extend** (lines 27–46):
```python
from fastapi import FastAPI, HTTPException, Query
from pydantic import BaseModel, Field
from blocks import (
    advance_week,
    complete_block,
    create_block,
    ...
)
from workouts import get_alltime_rm, save_workout
```
**Phase 7 addition:**
```python
from blocks import (
    ...,
    rewind_week,      # new
    restart_block,    # new
)
from workouts import (
    ...,
    get_workout_sets,   # new
    update_set,         # new
    delete_set,         # new
)
```

**Core pattern — ValueError → HTTPException mapping** (lines 297–305):
```python
@app.put(f"{API_PREFIX}/blocks/{{id}}/advance-week")
def put_advance_week(id: int) -> dict:
    try:
        return advance_week(id)
    except ValueError as exc:
        if "not found" in str(exc):
            raise HTTPException(status_code=404, detail="block not found") from exc
        raise HTTPException(
            status_code=409,
            detail="week not complete - all 4 days must be logged",
        ) from exc
```
**Phase 7 adaptation for `put_rewind_week()`:** Same try/except structure. Map `"not found"` → 404; map `"already at week 1"` → 409 with appropriate detail.

**Core pattern — simple 404 guard then call** (lines 308–318):
```python
@app.put(f"{API_PREFIX}/blocks/{{id}}/complete")
def put_complete_block(id: int) -> dict:
    block = get_block(id)
    if block is None:
        raise HTTPException(status_code=404, detail="block not found")
    return complete_block(id)
```
**Phase 7 adaptation for `put_restart_block(id)`:** Same shape — check block exists, call `restart_block(id)`.

**Core pattern — Pydantic model for request body** (lines 98–108):
```python
class T2aTmUpdate(BaseModel):
    t2a_tm_rdl: float = Field(gt=0)
    t2a_tm_bss: float = Field(gt=0)
    t2a_tm_db_bench: float = Field(gt=0)
    t2a_tm_db_ohp: float = Field(gt=0)
```
**Phase 7 addition — `SetUpdate` model:**
```python
class SetUpdate(BaseModel):
    weight: float = Field(gt=0)
    reps_actual: int = Field(gt=0)
```

**Core pattern — path parameter with lift validation** (lines 590–604):
```python
@app.get(f"{API_PREFIX}/rep-maxes/{{lift}}")
def get_rep_maxes_by_lift(lift: str) -> dict:
    if lift not in ALLOWED_LIFTS:
        raise HTTPException(status_code=422, detail="invalid lift")
```
**Phase 7 adaptation — type path param validation:**
```python
VALID_SET_TYPES = {'t1': 't1_sets', 't2a': 't2a_sets', 't3': 't3_sets'}

@app.put(f"{API_PREFIX}/sets/{{type}}/{{id}}")
def put_set(type: str, id: int, body: SetUpdate) -> dict:
    if type not in VALID_SET_TYPES:
        raise HTTPException(status_code=422, detail="invalid set type")
    ...
```

---

### `frontend/index.html` — `#view-workout-detail` new view div (component, request-response)

**Analog:** `frontend/index.html` `#view-block-history` (lines 1349–1359) and `#view-block-summary` (lines 1304–1347)

**HTML structure pattern — view with back-row** (lines 1349–1359):
```html
<!-- Block History View — copy this structure for #view-workout-detail -->
<div id="view-block-history" class="view">
  <div class="container">
    <div class="back-row">
      <button id="btn-block-history-back" class="btn-back">&#8592; Back</button>
    </div>
    <div class="block-history-header">
      <h2>Block History</h2>
    </div>
    <div id="block-history-list"></div>
  </div>
</div>
```
**Phase 7 new view:**
```html
<div id="view-workout-detail" class="view">
  <div class="container">
    <div class="back-row">
      <button id="btn-workout-detail-back" class="btn-back">&#8592; Back</button>
    </div>
    <div class="block-history-header">
      <h2 id="workout-detail-title"></h2>
      <p class="block-summary-subtitle" id="workout-detail-date"></p>
    </div>
    <div id="workout-detail-sets"></div>
  </div>
</div>
```

**CSS tokens for back-row** (lines 988–990):
```css
.back-row {
  padding: var(--space-lg) 0 var(--space-md);
}
```

**CSS token for badge** (lines 176–186):
```css
.badge-alltime {
  display: inline-block;
  background-color: var(--color-accent);
  color: #fff;
  font-size: var(--font-size-label);
  font-weight: var(--font-weight-semibold);
  padding: var(--space-xs) var(--space-xs);
  border-radius: var(--radius-sm);
  margin-left: var(--space-xs);
  text-transform: uppercase;
}
```
**Phase 7 abandoned badge:** Reuse `.badge-alltime` class for `<span class="badge-alltime">Abandoned</span>` — same accent blue background, same typography. No new CSS class needed.

**Navigation pattern — `VIEWS` array + `showView()`** (lines 1831–1843):
```javascript
const VIEWS = ['home', 'workout', 'settings', 'pr-board', 'block-summary', 'block-history'];
// Phase 7: add 'workout-detail' to this array

function showView(name, pushToHistory = true) {
  VIEWS.forEach(v => {
    document.getElementById(`view-${v}`).classList.remove('active');
  });
  document.getElementById(`view-${name}`).classList.add('active');
  if (pushToHistory) {
    history.pushState({ view: name }, '', `/${name === 'home' ? '' : name}`);
  }
  // ... FAB and settings rendering logic ...
}
```
**Phase 7 change:** Mutate the array literal on line 1831 to add `'workout-detail'`. Call `showView('workout-detail')` to navigate to the new view.

---

### `frontend/index.html` — `#manage-block-section` in block summary + confirmation modal (component, event-driven)

**Analog 1 — `<details>/<summary>` collapsible pattern** (lines 408–423 + 1127–1132):
```css
#customize-exercises > summary {
  cursor: pointer;
  user-select: none;
  list-style: none;
  color: var(--color-accent);
  font-size: var(--font-size-label);
  font-weight: var(--font-weight-semibold);
  padding: var(--space-sm) 0;
  margin-top: var(--space-lg);
}
#customize-exercises > summary::-webkit-details-marker { display: none; }
#customize-exercises > summary::before { content: '▸ '; }
#customize-exercises[open] > summary::before { content: '▾ '; }
#customize-exercises[open] > summary { margin-bottom: var(--space-sm); }
```
```html
<details id="customize-exercises">
  <summary>Customize Exercises (optional)</summary>
  <!-- content -->
</details>
```
**Phase 7 adaptation:** Use `#manage-block-details` as the `id`. Apply `::before` chevron CSS with `#manage-block-details` selector. The `<summary>` uses `.form-section-title` styling (line 425–432: `font-size: var(--font-size-label); font-weight: var(--font-weight-semibold); color: var(--color-text-secondary); text-transform: uppercase; letter-spacing: 0.05em;`). Insert the manage section into `#view-block-summary`'s `.container`, above `#block-summary-footer`.

**Analog 2 — confirmation modal** (lines 1402–1412):
```html
<dialog id="modal-confirm-day">
  <div class="modal-content">
    <h2>Already logged this day</h2>
    <p id="modal-confirm-body">You already logged this day this week. Start again?</p>
    <div class="modal-actions">
      <button id="btn-modal-confirm" class="btn-primary">Start Again</button>
      <button id="btn-modal-keep" class="btn-secondary">Keep Current Workout</button>
    </div>
  </div>
</dialog>
```
**Phase 7 new modal:**
```html
<dialog id="modal-confirm-action">
  <div class="modal-content">
    <h2 id="modal-confirm-title"></h2>
    <p id="modal-confirm-body-text" style="color:var(--color-text-secondary);"></p>
    <div class="modal-actions">
      <button id="btn-modal-confirm-action" class="btn-primary"></button>
      <button id="btn-modal-cancel-action" class="btn-secondary">Cancel</button>
    </div>
  </div>
</dialog>
```

**JS modal open pattern** (line 1498 — draft recovery):
```javascript
const modal = document.getElementById('modal-draft-recovery');
modal.showModal();
// cancel:
modal.close();
```
**Phase 7 reusable dialog function:**
```javascript
// Use btn.onclick = fn (NOT addEventListener) to avoid stale handler stacking (Pitfall 7)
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
  document.getElementById('modal-confirm-action').showModal();
}
```

---

### `frontend/index.html` — `openBlockHistory()` augmentation + new JS modules (component, request-response)

**Analog:** `frontend/index.html` `openBlockHistory()` (lines 3430–3484) and `showBlockSummary()` (lines 3279–3397)

**Block history filter to change** (line 3447):
```javascript
// CURRENT (Phase 7 must change this):
const completed = Array.isArray(blocks) ? blocks.filter(b => b.completed_at != null) : [];

// PHASE 7 replacement:
const visible = Array.isArray(blocks)
  ? blocks.filter(b => b.status === 'completed' || b.status === 'abandoned')
  : [];
```

**Card rendering pattern to extend** (lines 3456–3483):
```javascript
completed.forEach(block => {
  const card = document.createElement('div');
  card.className = 'block-card';

  const titleLine = document.createElement('p');
  titleLine.className = 'block-card-title';
  titleLine.textContent =
    'Block ' + block.block_number + ' · ' +
    formatBlockRange(block.started_at, block.completed_at);
  card.appendChild(titleLine);

  // ... startingLine, finalLine appended ...

  card.addEventListener('click', () => {
    showBlockSummary(block.id, false);
  });
  listEl.appendChild(card);
});
```
**Phase 7 addition:** After `titleLine` is created and before `card.appendChild(titleLine)`, add badge logic:
```javascript
if (block.status === 'abandoned') {
  const badge = document.createElement('span');
  badge.className = 'badge-alltime';   // reuse existing class
  badge.textContent = 'Abandoned';
  titleLine.appendChild(badge);
}
```
Also: change `card.addEventListener('click', ...)` to navigate to `showView('workout-detail')` instead of `showBlockSummary()`.

**Async fetch + render pattern** (`showBlockSummary`, lines 3296–3302):
```javascript
let summary;
try {
  summary = await apiFetch('/api/v1/blocks/' + blockId + '/summary');
} catch (err) {
  titleEl.textContent = 'Error loading summary';
  showToast("Couldn't load data. Check your connection and try refreshing.");
  return;
}
```
**Phase 7 new function `openWorkoutDetail(workoutId, workoutMeta)`:**
```javascript
async function openWorkoutDetail(workoutId, workoutMeta) {
  showView('workout-detail');
  const setsEl = document.getElementById('workout-detail-sets');
  setsEl.innerHTML = '<p style="color:var(--color-text-secondary);">Loading...</p>';
  let data;
  try {
    data = await apiFetch(`/api/v1/workouts/${workoutId}/sets`);
  } catch (err) {
    setsEl.innerHTML = '<p style="color:var(--color-text-secondary);">Couldn\'t load sets.</p>';
    showToast("Couldn't load data. Check your connection and try refreshing.");
    return;
  }
  // ... render set rows ...
}
```

**`apiWrite()` usage for mutations** (lines 1588–1606):
```javascript
async function postWorkout(payload) {
  const response = await apiWrite('/api/v1/workouts', 'POST', payload);
  if (response) return response.json();
  return null; // write was queued (network failure)
}
```
**Phase 7 pattern for set delete/edit and restart/rewind:**
```javascript
// DELETE — body must be null/undefined (apiWrite currently always JSON.stringify)
// Guard needed: body: body !== null ? JSON.stringify(body) : undefined
const response = await apiWrite(`/api/v1/sets/t1/${setId}`, 'DELETE', null);
if (response) { /* remove row from DOM */ }

// PUT
const response = await apiWrite(`/api/v1/sets/t1/${setId}`, 'PUT', { weight, reps_actual });
if (response) { /* update row display */ }

// Restart/rewind — no body needed
const response = await apiWrite(`/api/v1/blocks/${blockId}/restart`, 'POST', null);
if (response) { renderHome(); showView('home'); showToast('Block restarted.', 'success'); }
```

**Toast pattern** (lines 1613–1621):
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

---

## Shared Patterns

### Single-Connection Transaction with Rollback
**Source:** `api/workouts.py` `save_workout()` lines 228–340
**Apply to:** `restart_block()`, `delete_set()`, `update_set()` in Phase 7
```python
conn = db.get_connection()
try:
    # all conn.execute() calls here
    conn.commit()
    return result
except Exception:
    conn.rollback()
    raise
finally:
    conn.close()
```

### ValueError → HTTPException Mapping
**Source:** `api/main.py` `put_advance_week()` lines 297–305
**Apply to:** `put_rewind_week()`, `put_restart_block()`
```python
try:
    return rewind_week(id)
except ValueError as exc:
    if "not found" in str(exc):
        raise HTTPException(status_code=404, detail="block not found") from exc
    raise HTTPException(status_code=409, detail=str(exc)) from exc
```

### Parameterized SQL with '?' Placeholders
**Source:** Throughout `api/blocks.py` and `api/workouts.py`
**Apply to:** All new SQL in Phase 7 — no string interpolation ever
```python
conn.execute("UPDATE blocks SET status=? WHERE id=?", (status_value, block_id))
```

### `apiWrite()` for All Mutating Frontend Calls
**Source:** `frontend/index.html` lines 1654–1684
**Apply to:** All Phase 7 frontend mutations (restart, rewind, set edit, set delete)
```javascript
const response = await apiWrite(url, method, body);
if (response) { /* handle success */ }
// undefined response = queued (offline) — show toast or no-op
```
**Note:** For DELETE calls, `body` must be `null`/`undefined`. The current `apiWrite` does `JSON.stringify(body)` which produces `"null"` for `null`. Add guard inside `apiWrite` or use `body !== null ? JSON.stringify(body) : undefined` in the fetch options.

### `apiFetch()` for Read-Only Frontend Calls
**Source:** `frontend/index.html` lines 1568–1578
**Apply to:** `GET /api/v1/workouts/{id}/sets` fetch in `openWorkoutDetail()`
```javascript
const data = await apiFetch(`/api/v1/workouts/${workoutId}/sets`);
```

### Error Display via `showToast()`
**Source:** `frontend/index.html` lines 1613–1621
**Apply to:** All Phase 7 error states (edit save fails, delete fails, restart fails, load fails)
```javascript
showToast("Failed to save. Check connection and try again.");
showToast('Block restarted. Starting week 1.', 'success');
```

### `btn.onclick` Property Assignment (Not `addEventListener`)
**Source:** RESEARCH.md Pitfall 7
**Apply to:** `btn-modal-confirm-action` dynamic handler in `showConfirmDialog()`
```javascript
btn.onclick = () => { /* action */ };  // replaces previous handler
// NEVER: btn.addEventListener('click', ...) for this button
```

---

## No Analog Found

All Phase 7 files have close analogs. No files require research-only patterns.

| File | Role | Data Flow | Reason |
|------|------|-----------|--------|
| — | — | — | All new functions extend existing files with matching patterns |

---

## Metadata

**Analog search scope:** `api/blocks.py`, `api/workouts.py`, `api/main.py`, `frontend/index.html`
**Files scanned:** 4 source files read in full
**Pattern extraction date:** 2026-05-17

**Key constraints carried forward to planner:**
1. `restart_block()` MUST use a single connection for both the abandon UPDATE and the new block INSERT — do not call `create_block()` (it opens its own connection)
2. `_recalculate_rep_maxes(conn, ...)` must accept a caller-owned connection — never opens its own
3. Fetch the set row (to capture `reps_actual`, `workout_id`) BEFORE executing DELETE — cannot read it after
4. `btn.onclick = fn` not `addEventListener` for the reusable confirm dialog
5. Block history filter: change from `completed_at != null` to explicit `status === 'completed' || status === 'abandoned'`
6. `VIEWS` array on line 1831 must be mutated to add `'workout-detail'`
7. `apiWrite()` body for DELETE: pass `null` and add guard so it becomes `undefined` in fetch options
