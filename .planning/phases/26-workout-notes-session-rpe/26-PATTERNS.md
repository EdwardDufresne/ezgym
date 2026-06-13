# Phase 26: Workout Notes / Session RPE — Pattern Map

**Mapped:** 2026-05-29
**Files analyzed:** 3 (frontend/index.html, api/main.py, api/schema.sql)
**Analogs found:** 4 / 4

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|------|-----------|----------------|---------------|
| `frontend/index.html` (section-notes UI) | component | request-response | Phase 20 duration timer bar + Phase 25 rep-tab pill buttons | exact (same file, same patterns) |
| `api/main.py` (WorkoutCreate + validators) | model | request-response | Phase 20 WorkoutCreate duration_seconds field | exact |
| `api/main.py` (GET /api/v1/blocks/{id}/workouts) | endpoint | request-response | Phase 20 get_block_workouts SELECT expansion | exact |
| `api/workouts.py` (save_workout function) | service | CRUD | Phase 20 save_workout notes+duration_seconds handling | exact |

## Pattern Assignments

### Phase 26: Frontend — Notes Section & RPE Button Row

**Analog Sources:**
1. **Notes textarea** (line 1352-1361): `#section-notes` collapsible already exists with `#workout-notes` textarea
2. **Phase 20 duration display pattern** (lines 5203-5253): How `duration_seconds` is displayed in Block History cards
3. **Phase 25 rep-tab pills** (lines 4596-4610): Pill button row pattern with active state toggle

**Imports pattern** (lines 1-50 — all imports already present, no new imports needed):
```javascript
// All standard JS, no new library imports required
// Uses existing: document, localStorage, apiFetch, showToast, etc.
```

**Core pattern: Notes restoration in `restoreWorkoutFromDraft()`** (lines 1811-1887):

Current state: Function restores workout state from draft, including timer state (lines 1817-1849).
**Action:** Add notes textarea population after line 1855 (after `showView('workout')` call):

```javascript
// After showView('workout') on line 1855:
if (draft.notes) {
  const notesEl = document.getElementById('workout-notes');
  if (notesEl) notesEl.value = draft.notes;
}
```

**Core pattern: Session RPE button row** (inspired by Phase 25 lines 4596-4610):

```javascript
// Inside #section-notes .section-content, above the textarea:
const rpeRow = document.createElement('div');
rpeRow.style.cssText = 'display:flex; gap:var(--space-xs); margin-bottom:var(--space-md); flex-wrap:wrap;';

[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].forEach(rpe => {
  const btn = document.createElement('button');
  btn.className = 'rep-tab' + (appState.selectedRpe === rpe ? ' active' : '');
  btn.textContent = rpe;
  btn.dataset.rpe = rpe;
  btn.style.cssText = 'min-width:48px;'; // Match rep-tab sizing
  btn.addEventListener('click', () => {
    rpeRow.querySelectorAll('button').forEach(b => b.classList.remove('active'));
    if (appState.selectedRpe === rpe) {
      appState.selectedRpe = null; // Toggle off
    } else {
      btn.classList.add('active');
      appState.selectedRpe = rpe;
    }
  });
  rpeRow.appendChild(btn);
});
```

**Payload assembly in `handleCompleteWorkout()`** (lines 3848-3858):

Current pattern: Notes already included on line 3853:
```javascript
const payload = {
  block_id: appState.block.id,
  week: draft.week,
  day: draft.day,
  lift: draft.lift,
  notes: notesEl ? notesEl.value : '',
  t1_sets: t1Sets,
  t2a_sets: t2aSets,
  t3_sets: t3Sets,
  ...(draft.workout_id != null && { workout_id: draft.workout_id })
};
```

**Action:** Add `session_rpe` field before closing brace:
```javascript
const payload = {
  // ... existing fields ...
  notes: notesEl ? notesEl.value : '',
  session_rpe: appState.selectedRpe ?? null,  // Add this line
  t1_sets: t1Sets,
  // ... rest of payload
};
```

**Block History card display** (lines 5203-5253 — pattern to follow for RPE):

Current duration pattern shows an editable line under the date:
```javascript
// D-14 (Phase 20): Duration line — only shown when duration_seconds is recorded
if (workout.duration_seconds != null) {
  const durationLine = document.createElement('p');
  durationLine.className = 'block-card-line';
  durationLine.textContent = formatDuration(workout.duration_seconds);
  // ... inline edit logic ...
}
```

**Action:** Directly after the duration line block (after line 5253), add RPE display line:
```javascript
// RPE display — only shown when session_rpe is recorded (D-08)
if (workout.session_rpe != null) {
  const rpeLine = document.createElement('p');
  rpeLine.className = 'block-card-line';
  rpeLine.textContent = 'RPE ' + workout.session_rpe;
  card.appendChild(rpeLine);
}
```

**Workout Detail view notes + RPE display** (lines 4899-4927):

Current structure: Title, date, then sets container.
**Action:** Between dateEl population (line 4925) and setsEl.innerHTML clear (line 4927), add notes/RPE display:

```javascript
// After line 4925, before line 4927:
if (data.notes || data.session_rpe != null) {
  const notesSection = document.createElement('div');
  notesSection.style.cssText = 'margin-bottom:var(--space-lg); padding:var(--space-md); background:var(--color-bg-secondary); border-radius:var(--radius-sm);';
  
  if (data.session_rpe != null) {
    const rpeLabel = document.createElement('p');
    rpeLabel.style.cssText = 'margin:0 0 var(--space-sm) 0; font-size:var(--font-size-label); color:var(--color-text-secondary);';
    rpeLabel.textContent = 'RPE ' + data.session_rpe;
    notesSection.appendChild(rpeLabel);
  }
  
  if (data.notes) {
    const notesText = document.createElement('p');
    notesText.style.cssText = 'margin:0; word-break:break-word; white-space:pre-wrap;';
    notesText.textContent = data.notes;
    notesSection.appendChild(notesText);
  }
  
  setsEl.appendChild(notesSection);
}
```

**Section header update** (line 1354):

Change from:
```html
<span class="section-title">Notes</span>
```

To:
```html
<span class="section-title">Notes & RPE</span>
```

**Draft state initialization** (around line 2480-2550, in draft object):

Current pattern: Draft includes `workout_id`, `timerState`, `t3c`, `sectionStates`, etc.
**Action:** Ensure draft object has `selectedRpe` field initialized to `null`:

```javascript
// In draft initialization/reset:
appState.selectedRpe = null;
```

And add to draft persistence in saveDraft():
```javascript
// When saving draft state to localStorage:
appState.draft.selectedRpe = appState.selectedRpe;
```

**Restore from draft** (already covered above in `restoreWorkoutFromDraft()`):
Also restore selectedRpe:
```javascript
// In restoreWorkoutFromDraft() after showView('workout'):
if (typeof draft.selectedRpe !== 'undefined') {
  appState.selectedRpe = draft.selectedRpe;
  // Update RPE button row visual state if it exists...
}
```

---

### API Main: WorkoutCreate Model + Validator

**Analog:** `api/main.py` lines 179-196

Current model:
```python
class WorkoutCreate(BaseModel):
    """Request body for POST /api/v1/workouts (API-10)."""
    block_id: int
    week: int
    day: int
    lift: str
    notes: Optional[str] = None
    duration_seconds: Optional[int] = None
    workout_id: Optional[int] = None
    t1_sets: list[dict] = []
    t2a_sets: list[dict] = []
    t3_sets: list[dict] = []
```

**Action:** Add `session_rpe` field and validator:

```python
class WorkoutCreate(BaseModel):
    """Request body for POST /api/v1/workouts (API-10)."""
    block_id: int
    week: int
    day: int
    lift: str
    notes: Optional[str] = None
    duration_seconds: Optional[int] = None
    session_rpe: Optional[int] = None  # Add this line
    workout_id: Optional[int] = None
    t1_sets: list[dict] = []
    t2a_sets: list[dict] = []
    t3_sets: list[dict] = []
    
    @field_validator('session_rpe')
    @classmethod
    def validate_session_rpe(cls, v):
        """Validate session_rpe is 1-10 or None."""
        if v is not None and (not isinstance(v, int) or v < 1 or v > 10):
            raise ValueError('session_rpe must be an integer 1-10 or None')
        return v
```

---

### API Endpoint: GET /api/v1/blocks/{id}/workouts

**Analog:** `api/main.py` lines 782-800

Current function:
```python
def get_block_workouts(id: int) -> list:
    """Return all workouts for a block, ordered by id descending (newest first)."""
    block = get_block(id)
    if block is None:
        raise HTTPException(status_code=404, detail="block not found")
    conn = get_connection()
    try:
        rows = conn.execute(
            "SELECT id, week, day, lift, logged_at, duration_seconds FROM workouts WHERE block_id = ? ORDER BY id DESC",
            (id,),
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()
```

**Action:** Expand SELECT to include `notes` and `session_rpe`:

```python
def get_block_workouts(id: int) -> list:
    """Return all workouts for a block, ordered by id descending (newest first)."""
    block = get_block(id)
    if block is None:
        raise HTTPException(status_code=404, detail="block not found")
    conn = get_connection()
    try:
        rows = conn.execute(
            "SELECT id, week, day, lift, logged_at, duration_seconds, notes, session_rpe FROM workouts WHERE block_id = ? ORDER BY id DESC",
            (id,),
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()
```

---

### Workouts Service: save_workout() function

**Analog:** `api/workouts.py` lines 195-270

Current pattern handles `notes` and `duration_seconds` (lines 231-232, 250-251, 266, 269).

Pattern for UPDATE query (lines 247-259):
```python
conn.execute(
    """
    UPDATE workouts
    SET block_id = ?, week = ?, day = ?, lift = ?, notes = ?,
        duration_seconds = ?, logged_at = ?
    WHERE id = ?
    """,
    (
        block_id, week, day, lift, notes,
        duration_seconds,
        datetime.now(timezone.utc).isoformat(),
        workout_id,
    ),
)
```

Pattern for INSERT query (lines 264-270):
```python
cursor = conn.execute(
    """
    INSERT INTO workouts (block_id, logged_at, week, day, lift, notes, duration_seconds)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    """,
    (block_id, logged_at, week, day, lift, notes, duration_seconds),
)
```

**Action:** 
1. Extract `session_rpe` from payload (line 232 area):
```python
session_rpe = payload.get("session_rpe")
```

2. Update UPDATE query to include `session_rpe`:
```python
conn.execute(
    """
    UPDATE workouts
    SET block_id = ?, week = ?, day = ?, lift = ?, notes = ?,
        duration_seconds = ?, session_rpe = ?, logged_at = ?
    WHERE id = ?
    """,
    (
        block_id, week, day, lift, notes,
        duration_seconds, session_rpe,
        datetime.now(timezone.utc).isoformat(),
        workout_id,
    ),
)
```

3. Update INSERT query to include `session_rpe`:
```python
cursor = conn.execute(
    """
    INSERT INTO workouts (block_id, logged_at, week, day, lift, notes, duration_seconds, session_rpe)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    """,
    (block_id, logged_at, week, day, lift, notes, duration_seconds, session_rpe),
)
```

---

### DB Schema: workouts table

**Analog:** `api/schema.sql` lines 49-58

Current table (with `duration_seconds` from Phase 20):
```sql
CREATE TABLE IF NOT EXISTS workouts (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    block_id         INTEGER NOT NULL REFERENCES blocks(id),
    logged_at        TEXT NOT NULL,
    week             INTEGER NOT NULL,
    day              INTEGER NOT NULL,
    lift             TEXT NOT NULL,
    notes            TEXT,
    duration_seconds INTEGER
);
```

**Action:** Add `session_rpe` column:

```sql
CREATE TABLE IF NOT EXISTS workouts (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    block_id         INTEGER NOT NULL REFERENCES blocks(id),
    logged_at        TEXT NOT NULL,
    week             INTEGER NOT NULL,
    day              INTEGER NOT NULL,
    lift             TEXT NOT NULL,
    notes            TEXT,
    duration_seconds INTEGER,
    session_rpe      INTEGER
);
```

**Migration pattern** (referenced in CONTEXT.md):
For existing DBs that already have the workouts table, run:
```sql
ALTER TABLE workouts ADD COLUMN session_rpe INTEGER;
```

This follows the same pattern as Phase 13 (T1 box start) and Phase 20 (duration_seconds).

---

## Shared Patterns

### Error Handling (API-wide)
**Source:** `api/main.py` lines 940-941 (HTTPException pattern)
**Apply to:** `session_rpe` validator in WorkoutCreate
```python
@field_validator('session_rpe')
@classmethod
def validate_session_rpe(cls, v):
    if v is not None and (not isinstance(v, int) or v < 1 or v > 10):
        raise ValueError('session_rpe must be an integer 1-10 or None')
    return v
# Validation errors automatically return HTTP 422 via Pydantic
```

### Optional Field Pattern
**Source:** `api/main.py` line 190-191 (notes and duration_seconds patterns)
**Apply to:** All optional fields in WorkoutCreate
```python
field_name: Optional[type] = None
```

### Frontend Pill Button Pattern
**Source:** `frontend/index.html` lines 4596-4610 (rep-tab pills from Phase 25)
**Apply to:** 1-10 RPE button row
- CSS class: `.rep-tab` (already styled for active/inactive state)
- Toggle behavior: click to select, click again to deselect
- Data attribute: `data-rpe` for value storage
- Active class: `.active` applies border-color and font-weight styling

### Frontend Display Omit-If-Null Pattern
**Source:** `frontend/index.html` lines 5203-5207 (duration display)
**Apply to:** RPE and notes display in Block History and Workout Detail
- Only render the line/section if the value is not null
- Use `if (workout.session_rpe != null)` or `if (data.notes)`
- No placeholder/dash display for null values

---

## Removal: Orphaned Per-Set RPE Inputs

**Decision D-09:** Remove `.input-rpe` inputs from T1 work-up and T2a rows.

These inputs currently exist but are not wired to save anything. **Action:** Search for and remove:
- Lines ~2745–2752: `.input-rpe` in T2a row template
- Lines ~3586–3591: `.input-rpe` in T1 work-up row template
- CSS class definition (if separate) — `.input-rpe` can be deleted once inputs are removed

Since these never saved data, no migration or data cleanup is needed.

---

## No Analog Found

None — all modifications follow established patterns from Phase 20 (duration) and Phase 25 (pill buttons).

---

## Metadata

**Analog search scope:**
- `frontend/index.html` — searched for section-notes, duration display patterns, pill button implementation
- `api/main.py` — WorkoutCreate model, GET /api/v1/blocks/{id}/workouts endpoint
- `api/workouts.py` — save_workout() function with notes + duration_seconds handling
- `api/schema.sql` — workouts table definition

**Files scanned:** 4 (index.html, main.py, workouts.py, schema.sql)
**Pattern extraction date:** 2026-05-29

---

## Implementation Checklist (for Planner)

### Frontend Changes (index.html)
- [ ] Update section-notes header to "Notes & RPE"
- [ ] Add RPE button row (1-10 pills) inside section-notes .section-content, above textarea
- [ ] Implement notes restoration in `restoreWorkoutFromDraft()`
- [ ] Add `session_rpe` to payload in `handleCompleteWorkout()`
- [ ] Add RPE display line in Block History card rendering (after duration line)
- [ ] Add notes + RPE display section in Workout Detail view (before sets list)
- [ ] Implement RPE draft save/restore in draft persistence
- [ ] Remove orphaned `.input-rpe` inputs from T1 work-up and T2a rows

### Backend Changes (api/main.py)
- [ ] Add `session_rpe: Optional[int] = None` field to WorkoutCreate model
- [ ] Add `@field_validator('session_rpe')` to validate 1-10 range
- [ ] Update `get_block_workouts()` SELECT to include `notes, session_rpe`

### Workouts Service (api/workouts.py)
- [ ] Extract `session_rpe` from payload
- [ ] Add `session_rpe` to UPDATE and INSERT queries

### DB Schema (api/schema.sql)
- [ ] Add `session_rpe INTEGER` column to workouts table definition

### DB Migration
- [ ] Run `ALTER TABLE workouts ADD COLUMN session_rpe INTEGER` on existing databases
