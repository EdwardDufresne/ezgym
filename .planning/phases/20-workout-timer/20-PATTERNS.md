# Phase 20: Workout Timer — Pattern Map

**Mapped:** 2026-05-21
**Files analyzed:** 5 (3 frontend sections + 2 backend files + 1 schema/migration)
**Analogs found:** 5 / 5

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|---|---|---|---|---|
| `frontend/index.html` — timer bar HTML + CSS | component | event-driven | FAB timer (`#fab-timer`) HTML + CSS, lines 729–810, 1509–1527 | exact |
| `frontend/index.html` — `createElapsedTimer()` factory | utility | event-driven | `createTimer()` factory, lines 3817–3885 | exact |
| `frontend/index.html` — `[✓]` button in `makeWorkUpRow()` | component | event-driven | `btn-complete-set` in `makeSetRow()`, lines 2633–2644 | exact |
| `frontend/index.html` — Complete Workout modal + `handleCompleteWorkout()` | component | request-response | `openAdvanceWeekDialog()` modal + `showConfirmDialog()`, lines 3716–3728, 4411–4425 | role-match |
| `frontend/index.html` — duration line + inline edit in Block History | component | request-response | delete button + `showConfirmDialog` in workout card render, lines 4719–4765 | role-match |
| `frontend/index.html` — `appState.draft` timer fields | utility | event-driven | `timerState` in draft init, lines 2484–2486 | exact |
| `frontend/index.html` — `formatDuration()` utility | utility | transform | `formatTime()`, lines 3811–3815 | exact |
| `api/main.py` — `WorkoutCreate` model (`duration_seconds` field) | model | CRUD | `WorkoutCreate` model, lines 166–182 | exact |
| `api/main.py` — `get_block_workouts` (add `duration_seconds` to SELECT) | controller | CRUD | existing `get_block_workouts`, lines 749–768 | exact |
| `api/main.py` — `PATCH /api/v1/workouts/{id}/duration` endpoint | controller | CRUD | `put_set` endpoint, lines 958–975 | role-match |
| `api/workouts.py` — `save_workout` (add `duration_seconds` to INSERT/UPDATE) | service | CRUD | existing `save_workout`, lines 195–270 | exact |
| `api/schema.sql` — `duration_seconds INTEGER` column | model | CRUD | existing `workouts` table definition, lines 49–57 | exact |
| `api/db.py` — additive migration for `duration_seconds` | utility | CRUD | `_migrate_exercise_columns()` pattern, lines 55–62 | exact |

---

## Pattern Assignments

### Timer bar HTML + CSS (new sticky element in `#view-workout`)

**Analog:** FAB timer HTML (`frontend/index.html` lines 1509–1527) and FAB CSS (lines 729–810)

**HTML pattern to copy** (lines 1509–1527):
```html
<!-- FAB Timer — structural reference for new sticky timer bar -->
<div id="fab-timer" class="fab" role="button" aria-label="Rest timer">
  <span id="fab-display">0:00</span>
  <div class="fab-expanded-panel" style="display:none">
    <span class="fab-timer-display">0:00</span>
    <div class="fab-controls">
      <button id="btn-timer-start">Start</button>
      <button id="btn-timer-pause">Pause</button>
      <button id="btn-timer-reset">Reset</button>
    </div>
  </div>
</div>
```
New timer bar differs: `position: sticky; top: 0` (not `position: fixed`), two-element layout (elapsed left, pause/resume right), no expand/collapse. Place as direct child of `#view-workout` before `#workout-sections`.

**CSS variable palette** (lines 17–22, used by FAB):
```css
--color-bg: #111111;
--color-accent: #3b82f6;
```
New timer bar background: `var(--color-bg)` (matches FAB dark panel). Pause button accent color: `var(--color-accent)`. Elapsed text: white / `var(--color-text)`. Use `font-variant-numeric: tabular-nums` (FAB uses at line 769).

**FAB CSS structural reference** (lines 732–799):
```css
#fab-timer {
  position: fixed;
  bottom: calc(1.5rem + env(safe-area-inset-bottom));
  right: 1.5rem;
  background-color: var(--color-accent);
  color: #fff;
  font-size: 0.75rem;
  font-weight: var(--font-weight-semibold);
  border: none;
  z-index: 100;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4);
}
.fab-timer-display {
  font-size: 1.5rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.fab-controls button {
  min-height: 44px;
  padding: 0 var(--space-md);
  background-color: rgba(255, 255, 255, 0.15);
  color: #fff;
  border: none;
  border-radius: var(--radius-sm);
}
```
New timer bar: replace `position: fixed` with `position: sticky; top: 0; z-index: 50`. Background `var(--color-bg)` not `var(--color-accent)`. Layout: `display: flex; justify-content: space-between; align-items: center; padding: var(--space-sm) var(--space-md)`.

---

### `createElapsedTimer()` factory (new function in `frontend/index.html`)

**Analog:** `createTimer()` factory (`frontend/index.html` lines 3817–3885)

**Full factory pattern** (lines 3817–3885):
```javascript
function createTimer(updateDisplay, onComplete) {
  let intervalId = null;
  let endTime = null;
  let remaining = 0;
  let running = false;

  function tick() {
    if (!running) return;
    const newRemaining = Math.max(0, Math.ceil((endTime - Date.now()) / 1000));
    if (newRemaining !== remaining) {
      remaining = newRemaining;
      updateDisplay(remaining);
    }
    if (remaining === 0) {
      clearInterval(intervalId);
      running = false;
      onComplete();
    }
  }

  function start(seconds) {
    remaining = seconds;
    endTime = Date.now() + seconds * 1000;
    running = true;
    clearInterval(intervalId);
    intervalId = setInterval(tick, 1000);
    tick();
  }

  function pause() {
    clearInterval(intervalId);
    running = false;
    remaining = Math.max(0, Math.ceil((endTime - Date.now()) / 1000));
  }

  function resume() {
    endTime = Date.now() + remaining * 1000;
    running = true;
    intervalId = setInterval(tick, 1000);
  }

  // Survive tab switch / app backgrounding
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      clearInterval(intervalId);
    } else if (running) {
      intervalId = setInterval(tick, 1000);
      tick();
    }
  });

  return { start, pause, resume, reset,
    get remaining() { return remaining; },
    get running() { return running; },
    get endTime() { return endTime; }
  };
}
```

`createElapsedTimer(updateDisplay)` follows the same factory shape but counts UP:
- Replaces `endTime` (target) with `startedAt` (epoch ms when timer began)
- Replaces `remaining` with `elapsed` (seconds since start, accumulating)
- `tick()`: `elapsed = accumulatedMs + Math.floor((Date.now() - startedAt) / 1000)` — no `onComplete`
- `start()` sets `startedAt = Date.now()`, `accumulatedMs = 0`, no `seconds` param
- `pause()`: freeze `accumulatedMs += Date.now() - startedAt`, clear interval
- `resume()`: set `startedAt = Date.now()`, restart interval
- `visibilitychange` pattern: copy verbatim — same backgrounding logic applies
- Draft persistence: store `workoutTimerStartedAt` + `workoutTimerPausedAccumulatedMs` + `workoutTimerRunning` in `appState.draft`; restore on `loadDraft()` (per D-07)

---

### `[✓]` button added to `makeWorkUpRow()` (modification)

**Analog:** `btn-complete-set` in `makeSetRow()` (`frontend/index.html` lines 2633–2644)

**Complete set button pattern** (lines 2633–2644):
```javascript
const completeBtn = document.createElement('button');
completeBtn.className = 'btn-complete-set';
completeBtn.setAttribute('aria-label', 'Mark set complete');
completeBtn.textContent = '✓';
completeBtn.addEventListener('click', () => {
  row.classList.toggle('set-row--complete');
  const autoStart = localStorage.getItem('autoStartTimer') === 'true';
  const showFab = (localStorage.getItem('showFab') ?? 'true') === 'true';
  if (autoStart && showFab) {
    globalTimer.start(60);
  }
});
row.appendChild(completeBtn);
```

New `[✓]` in `makeWorkUpRow()`: same `className = 'btn-complete-set'`, same `row.classList.toggle('set-row--complete')` for visual feedback. Additional effect: on first tap across ALL set types, call `workoutTimer.start()`. Place the button LEFT of the star (`starBtn`) — append order in `makeWorkUpRow()` is: setLabel → weightInput → repsInput → **completeBtn (new)** → starBtn → deleteBtn.

**CSS for complete set state** (lines 572–590):
```css
.btn-complete-set {
  background: none;
  border: none;
  cursor: pointer;
  font-size: 16px;
  min-height: var(--tap-target-min);
  padding: var(--space-xs) var(--space-sm);
  border-radius: var(--radius-sm);
  flex-shrink: 0;
  color: var(--color-text-secondary);
}
.set-row--complete .btn-complete-set {
  color: var(--color-accent);
}
.set-row--complete {
  opacity: 0.5;
}
```
Reuse these CSS classes unchanged — no new CSS needed for the work-up row checkmark.

---

### Complete Workout modal (pre-save duration edit, integrated into `handleCompleteWorkout()`)

**Analog:** `openAdvanceWeekDialog()` for modal flow (`frontend/index.html` lines 3716–3729); `showConfirmDialog()` for pattern (`frontend/index.html` lines 4411–4425)

**`showConfirmDialog` pattern** (lines 4411–4425):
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
The Complete Workout modal needs a custom `<dialog>` element (not reusing `modal-confirm-action` which has no editable input). Model it on `dialog-advance-week` — a dedicated `<dialog id="dialog-complete-workout">` with: elapsed time display, `<input type="number" id="input-duration-minutes">` for manual adjustment, Confirm and Cancel buttons. Wire via `document.getElementById('dialog-complete-workout').showModal()`.

**`handleCompleteWorkout()` integration point** (lines 3478–3653): The modal must insert between data assembly (lines 3483–3630) and `postWorkout(payload)` call (line 3632). Flow: assemble payload → open Complete Workout dialog with elapsed seconds → user confirms with (possibly adjusted) duration → add `duration_seconds` to payload → call `postWorkout(payload)`.

**`openAdvanceWeekDialog()` modal show pattern** (lines 3716–3729):
```javascript
function openAdvanceWeekDialog(force = false) {
  // populate dialog elements...
  document.getElementById('dialog-advance-week').showModal();
}
// Confirm handler:
document.getElementById('btn-confirm-advance').addEventListener('click', async () => {
  document.getElementById('dialog-advance-week').close();
  // ...async work...
});
```

---

### Duration display + inline edit in Block History workout card

**Analog:** Date line + delete button in workout card render (`frontend/index.html` lines 4730–4761)

**Date line pattern** (lines 4730–4736):
```javascript
if (workout.logged_at) {
  const dateLine = document.createElement('p');
  dateLine.className = 'block-card-line';
  const d = new Date(workout.logged_at);
  dateLine.textContent = months[d.getUTCMonth()] + ' ' + d.getUTCDate() + ', ' + d.getUTCFullYear();
  card.appendChild(dateLine);
}
```
Duration line follows the same pattern immediately after `dateLine`:
```javascript
if (workout.duration_seconds != null) {
  const durationLine = document.createElement('p');
  durationLine.className = 'block-card-line';
  durationLine.textContent = formatDuration(workout.duration_seconds);
  // tap-to-edit inline edit wired here
  card.appendChild(durationLine);
}
```

**Inline edit — `apiWrite` for PATCH** (lines 1875–1905):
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
      enqueueWrite({ url, method, body: JSON.stringify(body),
        headers: { 'Content-Type': 'application/json' }, timestamp: Date.now() });
    } else {
      throw err;
    }
  }
}
```
Inline edit save: `await apiWrite('/api/v1/workouts/' + workout.id + '/duration', 'PATCH', { duration_seconds: minutes * 60 })`. Use `apiWrite` not `apiFetch` — mutations always go through the offline write queue.

---

### `appState.draft` timer fields (modification to draft init)

**Analog:** `timerState` in draft initialization (`frontend/index.html` lines 2484–2486)

**Existing draft timer field** (lines 2484–2486):
```javascript
appState.draft = {
  // ...other fields...
  timerState: { remaining: 0, running: false, endTime: null }
};
```
Add alongside existing `timerState`:
```javascript
workoutTimerStartedAt: null,        // epoch ms when timer last resumed
workoutTimerPausedAccumulatedMs: 0, // total ms accumulated before current resume
workoutTimerRunning: false,
```
These three fields enable accurate elapsed reconstruction on `loadDraft()`. `timerState` (for the FAB rest timer) is unchanged.

---

### `formatDuration()` utility (new function)

**Analog:** `formatTime()` (`frontend/index.html` lines 3811–3815)

**`formatTime` pattern** (lines 3811–3815):
```javascript
function formatTime(seconds) {
  const m = Math.floor(seconds / 60).toString().padStart(2, '0');
  const s = (seconds % 60).toString().padStart(2, '0');
  return m + ':' + s;
}
```
New `formatDuration(seconds)` placed adjacent:
```javascript
function formatDuration(seconds) {
  const totalMins = Math.floor(seconds / 60);
  if (totalMins < 60) return totalMins + 'm';
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  return h + 'h ' + m + 'm';
}
```
Returns `"47m"` for < 60 min, `"1h 23m"` for >= 60 min (per D-14/Specifics). Used by the timer bar display, the Complete Workout modal, and Block History card.

---

### `WorkoutCreate` model — `duration_seconds` field addition (`api/main.py` lines 166–182)

**Analog:** Existing optional fields in `WorkoutCreate` (`api/main.py` lines 166–182)

**Full model** (lines 166–182):
```python
class WorkoutCreate(BaseModel):
    """Request body for POST /api/v1/workouts (API-10)."""

    block_id: int
    week: int
    day: int
    lift: str
    notes: Optional[str] = None
    workout_id: Optional[int] = None   # Present -> overwrite existing workout
    t1_sets: list[dict] = []
    t2a_sets: list[dict] = []
    t3_sets: list[dict] = []
```
Add after `notes`: `duration_seconds: Optional[int] = None` — matches the Optional pattern used by `notes` and `workout_id`.

---

### `get_block_workouts` — add `duration_seconds` to SELECT (`api/main.py` lines 749–768)

**Analog:** Existing `get_block_workouts` (`api/main.py` lines 749–768)

**Current SELECT** (lines 762–765):
```python
rows = conn.execute(
    "SELECT id, week, day, lift, logged_at FROM workouts WHERE block_id = ? ORDER BY id DESC",
    (id,),
).fetchall()
return [dict(r) for r in rows]
```
Change to: `"SELECT id, week, day, lift, logged_at, duration_seconds FROM workouts WHERE block_id = ? ORDER BY id DESC"`. The `dict(r)` pattern automatically includes the new column — no other change needed.

---

### `PATCH /api/v1/workouts/{id}/duration` endpoint (new, `api/main.py`)

**Analog:** `put_set` endpoint (`api/main.py` lines 958–975)

**`put_set` pattern** (lines 958–975):
```python
@app.put(f"{API_PREFIX}/sets/{{type}}/{{id}}")
def put_set(type: str, id: int, body: SetUpdate) -> dict:
    """D-06/D-11/D-12: Update a single set's weight and reps_actual."""
    if type not in VALID_SET_TYPES:
        raise HTTPException(status_code=422, detail="invalid set type")
    try:
        return update_set(type, id, body.weight, body.reps_actual)
    except ValueError as exc:
        if "not found" in str(exc):
            raise HTTPException(status_code=404, detail="set not found") from exc
        raise
```
New endpoint pattern:
```python
class WorkoutDurationUpdate(BaseModel):
    duration_seconds: int

@app.patch(f"{API_PREFIX}/workouts/{{id}}/duration")
def patch_workout_duration(id: int, body: WorkoutDurationUpdate):
    """D-10: Update duration_seconds for an existing workout (post-save inline edit)."""
    conn = get_connection()
    try:
        row = conn.execute("SELECT id FROM workouts WHERE id = ?", (id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="workout not found")
        conn.execute(
            "UPDATE workouts SET duration_seconds = ? WHERE id = ?",
            (body.duration_seconds, id),
        )
        conn.commit()
    finally:
        conn.close()
    return Response(status_code=204)
```
Returns 204 No Content (no body needed). Import `Response` from `fastapi` if not already present.

---

### `save_workout` — add `duration_seconds` to INSERT/UPDATE (`api/workouts.py` lines 227–270)

**Analog:** `notes` field handling in `save_workout` (`api/workouts.py` lines 230–268)

**INSERT pattern** (lines 261–269):
```python
logged_at = datetime.now(timezone.utc).isoformat()
cursor = conn.execute(
    """
    INSERT INTO workouts (block_id, logged_at, week, day, lift, notes)
    VALUES (?, ?, ?, ?, ?, ?)
    """,
    (block_id, logged_at, week, day, lift, notes),
)
```
Add `duration_seconds` to both branches:
- INSERT: add `duration_seconds` to column list and `payload.get("duration_seconds")` to values tuple
- UPDATE (overwrite path, lines 247–258): add `duration_seconds = ?` to SET clause

---

### `schema.sql` — `duration_seconds` column on `workouts` table

**Analog:** `notes TEXT` in `workouts` table (`api/schema.sql` lines 49–57)

**Current `workouts` table** (lines 49–57):
```sql
CREATE TABLE IF NOT EXISTS workouts (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    block_id    INTEGER NOT NULL REFERENCES blocks(id),
    logged_at   TEXT NOT NULL,
    week        INTEGER NOT NULL,
    day         INTEGER NOT NULL,
    lift        TEXT NOT NULL,
    notes       TEXT
);
```
Add after `notes TEXT`: `duration_seconds  INTEGER` — nullable, no default (NULL = no duration recorded, per D-11).

---

### `db.py` — additive migration for `duration_seconds`

**Analog:** `_migrate_exercise_columns()` in `api/db.py` lines 55–62

**Migration pattern** (lines 55–62):
```python
def _migrate_exercise_columns(conn: sqlite3.Connection) -> None:
    """Add exercise selection columns to blocks table if they don't exist yet."""
    for col_name, col_def in _EXERCISE_COLUMNS:
        try:
            conn.execute(f"ALTER TABLE blocks ADD COLUMN {col_name} {col_def}")
            conn.commit()
        except sqlite3.OperationalError:
            pass  # Column already exists
```
Add a new single-column migration for `workouts.duration_seconds`. Either extend `init_db()` with an inline try/except block, or add a dedicated `_migrate_workouts_columns()` function following the same try/except pattern:
```python
def _migrate_workouts_columns(conn: sqlite3.Connection) -> None:
    """Add duration_seconds to workouts table for existing DBs (Phase 20)."""
    try:
        conn.execute("ALTER TABLE workouts ADD COLUMN duration_seconds INTEGER")
        conn.commit()
    except sqlite3.OperationalError:
        pass  # Column already exists
```
Call from `init_db()` after `_migrate_exercise_columns(conn)`.

---

## Shared Patterns

### Offline write queue (`apiWrite`)
**Source:** `frontend/index.html` lines 1875–1905
**Apply to:** All frontend mutations — `postWorkout()` (already uses it), new `PATCH /workouts/{id}/duration` call
```javascript
await apiWrite('/api/v1/workouts/' + workout.id + '/duration', 'PATCH', { duration_seconds: N });
```

### Draft persistence (`saveDraft` / `appState.draft`)
**Source:** `frontend/index.html` lines 1654–1691
**Apply to:** Timer state fields — every timer start/pause/resume must call `saveDraft()` to survive refresh

### `showConfirmDialog` (reuse for any destructive/confirm interaction)
**Source:** `frontend/index.html` lines 4411–4425
**Apply to:** Work-up row delete (already wired), any other confirmation inside timer flow

### Backend: 404 guard before update
**Source:** `api/main.py` lines 968–974 (`put_set`), lines 757–759 (`get_block_workouts`)
**Apply to:** New `PATCH /workouts/{id}/duration` — always check row existence before UPDATE
```python
row = conn.execute("SELECT id FROM workouts WHERE id = ?", (id,)).fetchone()
if row is None:
    raise HTTPException(status_code=404, detail="workout not found")
```

### Backend: `try/finally conn.close()`
**Source:** `api/main.py` lines 760–768
**Apply to:** Every DB operation in new endpoint
```python
conn = get_connection()
try:
    # ... DB work ...
finally:
    conn.close()
```

---

## No Analog Found

All files have close analogs in the codebase. No gaps.

---

## Metadata

**Analog search scope:** `frontend/index.html`, `api/main.py`, `api/workouts.py`, `api/db.py`, `api/schema.sql`
**Files scanned:** 5 source files
**Pattern extraction date:** 2026-05-21
