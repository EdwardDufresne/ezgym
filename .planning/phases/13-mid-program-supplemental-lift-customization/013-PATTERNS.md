# Phase 13: Mid-Program Supplemental Lift Customization — Pattern Map

**Mapped:** 2026-05-19
**Files analyzed:** 6 (5 modified, 1 primary HTML)
**Analogs found:** 6 / 6

---

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|------|-----------|----------------|---------------|
| `api/prescription.py` | service/config | transform | `T1_TABLE`, `get_t1_prescription()`, `build_prescription()` in same file | exact |
| `api/db.py` | config/migration | batch | `_EXERCISE_COLUMNS` list (lines 25–42), `_migrate_exercise_columns()` (lines 45–52) in same file | exact |
| `api/schema.sql` | config | — | existing `exercise_t3b_ohp` column block (lines 21–36) in same file | exact |
| `api/blocks.py` | service | CRUD | `create_block()` (lines 31–99), `restart_block()` (lines 284–388), `update_t2a_tms()` (lines 456–495) in same file | exact |
| `api/main.py` | controller | request-response | `BlockCreate` model (lines 74–110), `_save_custom_exercises()` (lines 230–261), `put_t2a_tms()` (lines 398–410) in same file | exact |
| `frontend/index.html` | component | event-driven | `makeWorkUpRow()` (lines 2551–2624), `renderWorkUpSection()` (lines 2626–2667), `renderT3Section()` (lines 2720–2782), `#customize-exercises` (line 1190), `markSectionComplete()` (lines 2813–2843) | exact |

---

## Pattern Assignments

---

### `api/prescription.py` — add T2B_TABLE, extend EXERCISE_OPTIONS/DEFAULTS, extend `build_prescription()`

**Analog:** `T1_TABLE` and `T2A_TABLE` in `api/prescription.py`

**T1_TABLE pattern** (lines 33–47) — the dict structure to copy for T2B_TABLE:
```python
T1_TABLE: dict[int, dict] = {
    #  week: {find_rm, drop_set_basis, drop_set_pct, reps_per_set, sets, last_set_amrap}
    1:  {"find_rm": 10, "drop_set_basis": "tm",  "drop_set_pct": 0.70, ...},
    ...
    6:  {"find_rm": None, "drop_set_basis": None,  "drop_set_pct": None,  ...},
    ...
    12: {"find_rm":  1, "drop_set_basis": None,  "drop_set_pct": None,  ...},
}
```

**T2B_TABLE to create** — keys are only `find_rm` (no TM, no drop set keys per D-04):
```python
T2B_TABLE: dict[int, dict] = {
    1:  {"find_rm": 15},
    2:  {"find_rm": 12},
    3:  {"find_rm": 10},
    4:  {"find_rm":  8},
    5:  {"find_rm":  6},
    6:  {"find_rm": None},   # Rest week — suppress T2b entirely (D-05)
    7:  {"find_rm": 12},
    8:  {"find_rm": 10},
    9:  {"find_rm":  8},
    10: {"find_rm":  6},
    11: {"find_rm": None},   # Rest week — suppress T2b entirely (D-05)
    12: {"find_rm":  1},     # 1RM test — work-up only, no working sets (D-05)
}
```

**EXERCISE_OPTIONS extension pattern** (lines 156–173) — append T2b and T3C keys using same `"slot_key": [list]` structure. T3C gets empty lists (user-supplied only):
```python
EXERCISE_OPTIONS: dict[str, list[str]] = {
    ...existing entries...
    "t2b_squat":    ["Bulgarian split squat", "Barbell back squat", "Front squat"],
    "t2b_bench":    ["Incline DB press", "DB floor press", "Cable fly"],
    "t2b_deadlift": ["Romanian deadlift", "Single-leg RDL", "Good mornings"],
    "t2b_ohp":      ["DB OHP seated", "Arnold press", "Cable lateral raise"],
    "t3c_squat":    [],
    "t3c_bench":    [],
    "t3c_deadlift": [],
    "t3c_ohp":      [],
}

EXERCISE_DEFAULTS: dict[str, str] = {k: v[0] for k, v in EXERCISE_OPTIONS.items()}
# Note: slots with empty lists will produce a KeyError — guard EXERCISE_DEFAULTS
# to skip empty lists, or use a dict comprehension with filter:
EXERCISE_DEFAULTS = {k: v[0] for k, v in EXERCISE_OPTIONS.items() if v}
```

**`build_prescription()` extension pattern** (lines 320–380) — the `t1.skip` guard is the exact template for the T2b guard. Append after the T3 block, before `return`:
```python
# --- T2b prescription (D-02 through D-12) ---
t2b_row = T2B_TABLE[week]
t2b_find_rm = t2b_row["find_rm"]
t2b_exercise_col = f"exercise_t2b_{lift}"
if t2b_find_rm is None:
    t2b_payload = {"skip": True}
else:
    t2b_payload = {
        "find_rm": t2b_find_rm,
        "exercise": t2b_exercise_col,
        "display_name": block.get(t2b_exercise_col, ""),
    }

# --- T3C lookup (no new prescription table — reuses T3_TABLE per D-14) ---
t3c_exercise_col = f"exercise_t3c_{lift}"
t3c_name = block.get(t3c_exercise_col)   # None if not set

return {
    "t1":  t1_payload,
    "t2a": t2a,
    "t3a": t3["t3a"],
    "t3b": t3["t3b"],
    "t2b": t2b_payload,      # NEW key
    "t3c_exercise": t3c_name,  # NEW key — None if no T3C configured
}
```

**Existing T1 skip guard to copy** (lines 346–359):
```python
if t1["find_rm"] is None:
    t1_payload = {
        "skip": True,
        "lift": lift,
        "t1_name": day_row["t1_name"],
        "tm": t1_tm,
        "display_name": block.get(f"exercise_t1_{lift}", EXERCISE_DEFAULTS[f"t1_{lift}"]),
    }
```

---

### `api/db.py` — extend `_EXERCISE_COLUMNS`, extend `_migrate_exercise_columns`

**Analog:** existing `_EXERCISE_COLUMNS` list and `_migrate_exercise_columns()` in same file

**`_EXERCISE_COLUMNS` extension pattern** (lines 25–42) — append 8 new tuples in the same `("col_name", "TYPE DEFAULT value")` format:
```python
_EXERCISE_COLUMNS: list[tuple[str, str]] = [
    # ... existing 16 entries ...
    ("exercise_t1_squat",     "TEXT DEFAULT 'Back squat'"),
    ...
    ("exercise_t3b_ohp",      "TEXT DEFAULT 'Sissy squat'"),
    # NEW — T2b: empty string default (no predefined exercise, user sets at block creation)
    ("exercise_t2b_squat",    "TEXT DEFAULT ''"),
    ("exercise_t2b_bench",    "TEXT DEFAULT ''"),
    ("exercise_t2b_deadlift", "TEXT DEFAULT ''"),
    ("exercise_t2b_ohp",      "TEXT DEFAULT ''"),
    # NEW — T3C: NULL default (absent until user adds in-workout, D-13/D-17)
    ("exercise_t3c_squat",    "TEXT DEFAULT NULL"),
    ("exercise_t3c_bench",    "TEXT DEFAULT NULL"),
    ("exercise_t3c_deadlift", "TEXT DEFAULT NULL"),
    ("exercise_t3c_ohp",      "TEXT DEFAULT NULL"),
]
```

**`_migrate_exercise_columns()` pattern** (lines 45–52) — no changes needed; the loop iterates all `_EXERCISE_COLUMNS` automatically:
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
The existing function handles the 8 new columns without code change — only the list needs updating.

---

### `api/schema.sql` — add 8 columns to `CREATE TABLE blocks`

**Analog:** existing exercise column block (lines 21–36) — append after `exercise_t3b_ohp`:

```sql
-- Existing last two lines of exercise block:
    exercise_t3a_ohp       TEXT NOT NULL DEFAULT 'Face pull',
    exercise_t3b_ohp       TEXT NOT NULL DEFAULT 'Sissy squat'
    -- NEW T2b columns (empty string — no predefined default, user sets):
    exercise_t2b_squat     TEXT NOT NULL DEFAULT '',
    exercise_t2b_bench     TEXT NOT NULL DEFAULT '',
    exercise_t2b_deadlift  TEXT NOT NULL DEFAULT '',
    exercise_t2b_ohp       TEXT NOT NULL DEFAULT '',
    -- NEW T3C columns (NULL — absent until user adds in-workout):
    exercise_t3c_squat     TEXT DEFAULT NULL,
    exercise_t3c_bench     TEXT DEFAULT NULL,
    exercise_t3c_deadlift  TEXT DEFAULT NULL,
    exercise_t3c_ohp       TEXT DEFAULT NULL
```

**Important:** `schema.sql` and `_EXERCISE_COLUMNS` in `db.py` must stay in sync — same columns, same defaults.

---

### `api/blocks.py` — extend `create_block()`, `restart_block()`; add `update_exercises()`

**Analog 1: `create_block()` INSERT pattern** (lines 48–99) — extend both the column list and the VALUES tuple in lock-step. The INSERT has an exact 1-to-1 positional correspondence:

```python
# Column list extension (after exercise_t3b_ohp):
            """
            INSERT INTO blocks (
                ...
                exercise_t3a_ohp, exercise_t3b_ohp,
                exercise_t2b_squat, exercise_t2b_bench, exercise_t2b_deadlift, exercise_t2b_ohp,
                exercise_t3c_squat, exercise_t3c_bench, exercise_t3c_deadlift, exercise_t3c_ohp
            ) VALUES (..., ?, ?, ?, ?, ?, ?, ?, ?)
            """

# Values tuple extension (after existing exercise_t3b_ohp value):
            (
                ...
                tms.get("exercise_t3a_ohp",      "Face pull"),
                tms.get("exercise_t3b_ohp",      "Sissy squat"),
                # T2b — empty string default (user sets at block creation)
                tms.get("exercise_t2b_squat",    ""),
                tms.get("exercise_t2b_bench",    ""),
                tms.get("exercise_t2b_deadlift", ""),
                tms.get("exercise_t2b_ohp",      ""),
                # T3C — None default (not configured at creation per D-13)
                tms.get("exercise_t3c_squat",    None),
                tms.get("exercise_t3c_bench",    None),
                tms.get("exercise_t3c_deadlift", None),
                tms.get("exercise_t3c_ohp",      None),
            )
```

**Analog 2: `restart_block()` INSERT pattern** (lines 330–374) — same extension, but values come from `old[...]` not `tms.get()`. The existing `old["exercise_t3b_ohp"]` pattern:

```python
# From restart_block() — copy all exercise columns from abandoned block:
                old["exercise_t3a_ohp"],
                old["exercise_t3b_ohp"],
                # NEW — T2b: carry forward from old block
                old.get("exercise_t2b_squat",    ""),
                old.get("exercise_t2b_bench",    ""),
                old.get("exercise_t2b_deadlift", ""),
                old.get("exercise_t2b_ohp",      ""),
                # NEW — T3C: carry forward (may be None)
                old.get("exercise_t3c_squat"),
                old.get("exercise_t3c_bench"),
                old.get("exercise_t3c_deadlift"),
                old.get("exercise_t3c_ohp"),
```

**Analog 3: new `update_exercises()` function** — copy structure from `update_t2a_tms()` (lines 456–495), but use a dynamic parameterized SET clause built from an allowlist. The existing `update_t2a_tms()` for structural reference:

```python
def update_t2a_tms(block_id: int, t2a_tms: dict) -> dict:
    conn = db.get_connection()
    try:
        conn.execute(
            """
            UPDATE blocks
            SET t2a_tm_rdl = ?,
                t2a_tm_bss = ?,
                t2a_tm_db_bench = ?,
                t2a_tm_db_ohp = ?
            WHERE id = ?
            """,
            (
                t2a_tms["t2a_tm_rdl"],
                t2a_tms["t2a_tm_bss"],
                t2a_tms["t2a_tm_db_bench"],
                t2a_tms["t2a_tm_db_ohp"],
                block_id,
            ),
        )
        conn.commit()
        row = conn.execute(
            "SELECT * FROM blocks WHERE id = ?", (block_id,)
        ).fetchone()
        return row_to_dict(row)
    finally:
        conn.close()
```

**New `update_exercises()` — dynamic partial UPDATE pattern** (follows same open/try/commit/fetchone/close skeleton but builds SET clause from allowlist):

```python
def update_exercises(block_id: int, exercises: dict) -> dict:
    """Update exercise selection columns on a block row (D-21).
    Only columns present in exercises dict are updated (partial update).
    Column names validated against _EXERCISE_COLUMNS allowlist — never from raw input (A5).
    """
    if not exercises:
        return get_block(block_id)
    allowed_cols = {col for col, _ in db._EXERCISE_COLUMNS}
    updates = {k: v for k, v in exercises.items() if k in allowed_cols}
    if not updates:
        return get_block(block_id)
    set_clause = ', '.join(f"{col} = ?" for col in updates)
    params = list(updates.values()) + [block_id]
    conn = db.get_connection()
    try:
        conn.execute(
            f"UPDATE blocks SET {set_clause} WHERE id = ?",  # noqa: S608 — col names from allowlist
            params
        )
        conn.commit()
        row = conn.execute(
            "SELECT * FROM blocks WHERE id = ?", (block_id,)
        ).fetchone()
        return row_to_dict(row)
    finally:
        conn.close()
```

---

### `api/main.py` — extend `BlockCreate`, add `ExerciseUpdate` model, add PUT endpoint, extend `_save_custom_exercises()`

**Analog 1: `BlockCreate` extension** (lines 74–110) — append 4 T2b fields using same `str = ""` default pattern. T3C NOT added (D-13):

```python
class BlockCreate(BaseModel):
    # ... existing TM and exercise fields ...
    exercise_t3a_ohp:       str = "Face pull"
    exercise_t3b_ohp:       str = "Sissy squat"
    # NEW T2b slots (empty string — user sets at block creation or leaves blank)
    exercise_t2b_squat:     str = ""
    exercise_t2b_bench:     str = ""
    exercise_t2b_deadlift:  str = ""
    exercise_t2b_ohp:       str = ""
```

**Analog 2: New `ExerciseUpdate` Pydantic model** — copy `T2aTmUpdate` model style (lines 113–122) but use `Optional[str]` for all fields (partial update):

```python
class T2aTmUpdate(BaseModel):
    """Request body for PUT /api/v1/blocks/{id}/t2a-tms (API-09)."""
    t2a_tm_rdl: float = Field(gt=0)
    # ...
```

New model:
```python
class ExerciseUpdate(BaseModel):
    """Request body for PUT /api/v1/blocks/{id}/exercises (D-21).
    All fields optional — only non-None fields are updated (partial update).
    """
    exercise_t1_squat:      Optional[str] = None
    exercise_t1_bench:      Optional[str] = None
    exercise_t1_deadlift:   Optional[str] = None
    exercise_t1_ohp:        Optional[str] = None
    exercise_t2a_rdl:       Optional[str] = None
    exercise_t2a_bss:       Optional[str] = None
    exercise_t2a_db_bench:  Optional[str] = None
    exercise_t2a_db_ohp:    Optional[str] = None
    exercise_t2b_squat:     Optional[str] = None
    exercise_t2b_bench:     Optional[str] = None
    exercise_t2b_deadlift:  Optional[str] = None
    exercise_t2b_ohp:       Optional[str] = None
    exercise_t3a_squat:     Optional[str] = None
    exercise_t3b_squat:     Optional[str] = None
    exercise_t3a_bench:     Optional[str] = None
    exercise_t3b_bench:     Optional[str] = None
    exercise_t3a_deadlift:  Optional[str] = None
    exercise_t3b_deadlift:  Optional[str] = None
    exercise_t3a_ohp:       Optional[str] = None
    exercise_t3b_ohp:       Optional[str] = None
    exercise_t3c_squat:     Optional[str] = None
    exercise_t3c_bench:     Optional[str] = None
    exercise_t3c_deadlift:  Optional[str] = None
    exercise_t3c_ohp:       Optional[str] = None
```

**Analog 3: New `PUT /api/v1/blocks/{id}/exercises` endpoint** — copy `put_t2a_tms()` pattern (lines 398–410):

```python
@app.put(f"{API_PREFIX}/blocks/{{id}}/t2a-tms")
def put_t2a_tms(id: int, body: T2aTmUpdate) -> dict:
    block = get_block(id)
    if block is None:
        raise HTTPException(status_code=404, detail="block not found")
    return update_t2a_tms(id, body.model_dump())
```

New endpoint (also import `update_exercises` from blocks):
```python
@app.put(f"{API_PREFIX}/blocks/{{id}}/exercises")
def put_exercises(id: int, body: ExerciseUpdate) -> dict:
    """D-21: Update exercise selections on an active block (mid-block swap).
    Partial update — only non-None fields are written. Forward-only (D-22).
    Returns updated block. Also persists custom exercise names to custom_exercises.
    """
    block = get_block(id)
    if block is None:
        raise HTTPException(status_code=404, detail="block not found")
    # Filter None values — only update provided fields
    updates = {k: v for k, v in body.model_dump().items() if v is not None}
    return update_exercises(id, updates)
```

**Analog 4: `_save_custom_exercises()` extension** (lines 230–261) — add T2b slots to `exercise_fields` dict using same `"slot_key": body.field` pattern:

```python
def _save_custom_exercises(body: BlockCreate) -> None:
    exercise_fields = {
        # ... existing 16 entries ...
        "t3a_ohp":  body.exercise_t3a_ohp,
        "t3b_ohp":  body.exercise_t3b_ohp,
        # NEW T2b slots
        "t2b_squat":    body.exercise_t2b_squat,
        "t2b_bench":    body.exercise_t2b_bench,
        "t2b_deadlift": body.exercise_t2b_deadlift,
        "t2b_ohp":      body.exercise_t2b_ohp,
    }
    now = datetime.now(timezone.utc).isoformat()
    conn = get_connection()
    try:
        for slot, name in exercise_fields.items():
            if name and name not in prescription.EXERCISE_OPTIONS.get(slot, []):
                conn.execute(
                    "INSERT OR IGNORE INTO custom_exercises (slot, name, created_at) VALUES (?, ?, ?)",
                    (slot, name, now),
                )
        conn.commit()
    finally:
        conn.close()
```

---

### `frontend/index.html` — all frontend changes

#### Sub-feature A: T2b section HTML skeleton

**Analog:** `#section-work-up` and `#section-drops` HTML blocks (lines 1212–1228) — add two sibling `<details>` elements after `#section-t2a`:

```html
<!-- Copy of #section-work-up pattern — new IDs -->
<details id="section-t2b" class="workout-section">
  <summary class="section-header">
    <span class="section-title" id="t2b-title">T2b — Work Up to RM</span>
    <span class="section-summary" id="t2b-summary"></span>
    <span class="section-chevron">&#9662;</span>
  </summary>
  <div class="section-content" id="t2b-content"></div>
</details>

<details id="section-t2b-working" class="workout-section">
  <summary class="section-header">
    <span class="section-title">T2b Working Sets</span>
    <span class="section-summary"></span>
    <span class="section-chevron">&#9662;</span>
  </summary>
  <div class="section-content"></div>
</details>
```

#### Sub-feature B: Module-level state variable

**Analog:** `let workUpSets = [];` (line 1549). Add directly below it:
```js
let workUpSets = [];
let t2bWorkUpSets = [];    // NEW — mirrors workUpSets for T2b (Finding 6)
```

#### Sub-feature C: Draft schema extension

**Analog:** `appState.draft` object literal (lines 2338–2351). Extend with `t2b` and `t3c` keys in the same style:
```js
appState.draft = {
    startedAt: ..., week: ..., day: ..., lift: ..., dayLabel: ..., liftName: ...,
    t1:  { workUpSets: [], dropSets: [] },
    t2a: { exercise: prescription.t2a.exercise, weight: prescription.t2a.weight, sets: [] },
    t2b: { workUpSets: [], workingSets: [] },         // NEW (Finding 8)
    t3a: { exercise: prescription.t3a.exercise, sets: [] },
    t3b: { exercise: prescription.t3b.exercise, sets: [] },
    t3c: { added: false, exercise: null, savedToBlock: false, sets: [] },  // NEW (Finding 8)
    notes: '',
    timerState: { remaining: 0, running: false, endTime: null }
};
```

#### Sub-feature D: `makeT2bWorkUpRow()` function

**Analog:** `makeWorkUpRow()` (lines 2551–2624) — create `makeT2bWorkUpRow()` by copying verbatim and replacing every `workUpSets` reference with `t2bWorkUpSets` and every `renderWorkUpSection(appState.prescription.t1)` call with `renderT2bSection(appState.prescription.t2b)`, and replacing `updateDropSection()` with `updateT2bWorkingSection()`.

Key replacements in the star handler:
```js
// Original makeWorkUpRow star handler (lines 2593–2599):
starBtn.addEventListener('click', () => {
    const wasRM = workUpSets[idx].isRM;
    workUpSets.forEach(s => s.isRM = false);
    if (!wasRM) workUpSets[idx].isRM = true;
    renderWorkUpSection(appState.prescription.t1);
    updateDropSection();
    saveDraft();
});

// makeT2bWorkUpRow star handler — copy with substitutions:
starBtn.addEventListener('click', () => {
    const wasRM = t2bWorkUpSets[idx].isRM;
    t2bWorkUpSets.forEach(s => s.isRM = false);
    if (!wasRM) t2bWorkUpSets[idx].isRM = true;
    renderT2bSection(appState.prescription.t2b);
    updateT2bWorkingSection();
    saveDraft();
});
```

Key replacements in the delete handler:
```js
// Original (lines 2607–2619):
showConfirmDialog({
    title: 'Remove set?', body: 'This set will be deleted.',
    confirmLabel: 'Remove', isDestructive: true,
    onConfirm: () => {
        workUpSets.splice(idx, 1);
        renderWorkUpSection(appState.prescription.t1);
        updateDropSection();
        saveDraft();
    }
});

// T2b delete handler — copy with substitutions:
showConfirmDialog({
    title: 'Remove set?', body: 'This set will be deleted.',
    confirmLabel: 'Remove', isDestructive: true,
    onConfirm: () => {
        t2bWorkUpSets.splice(idx, 1);
        renderT2bSection(appState.prescription.t2b);
        updateT2bWorkingSection();
        saveDraft();
    }
});
```

#### Sub-feature E: `renderT2bSection()` function

**Analog:** `renderWorkUpSection()` (lines 2626–2667) — nearly identical. Key differences:
- References `t2bWorkUpSets`, `makeT2bWorkUpRow()`, `#section-t2b`, `#t2b-title`
- Linked secondary section is `#section-t2b-working` (not `#section-drops`)
- No `drop_set_basis` check — instead: hide `#section-t2b-working` if `t2b.find_rm === 1` (week 12, no working sets)
- Call `updateT2bWorkingSection()` instead of `updateDropSection()`

```js
function renderT2bSection(t2b) {
    const t2bEl = document.getElementById('section-t2b');
    const workingEl = document.getElementById('section-t2b-working');
    if (!t2b || t2b.skip) {
        t2bEl.style.display = 'none';
        workingEl.style.display = 'none';
        return;
    }
    t2bEl.style.display = '';
    const titleEl = document.getElementById('t2b-title');
    // Reuse .rm-pill class (line 541) exactly as renderWorkUpSection does:
    titleEl.innerHTML = 'T2b — Work Up to ' + t2b.find_rm + 'RM' +
        (t2b.find_rm === 1 ? ' <span class="rm-pill">1RM TEST</span>' : '');

    const content = document.querySelector('#section-t2b .section-content');
    content.innerHTML = '';
    t2bWorkUpSets.forEach((set, idx) => content.appendChild(makeT2bWorkUpRow(idx, set)));

    const addBtn = document.createElement('button');
    addBtn.className = 'btn-add-set';
    addBtn.textContent = '+ Add set';
    addBtn.addEventListener('click', () => {
        const last = t2bWorkUpSets[t2bWorkUpSets.length - 1];
        t2bWorkUpSets.push({ weight: last?.weight ?? null, reps: last?.reps ?? null, isRM: false });
        renderT2bSection(appState.prescription.t2b);
        updateT2bWorkingSection();
        saveDraft();
    });
    content.appendChild(addBtn);

    const markBtn = document.createElement('button');
    markBtn.className = 'btn-mark-complete';
    markBtn.dataset.section = 't2b';
    markBtn.textContent = 'Mark Complete';
    markBtn.addEventListener('mousedown', e => e.preventDefault());
    content.appendChild(markBtn);

    // Hide working sets on week 12 (1RM test — no working sets per D-05):
    workingEl.style.display = (t2b.find_rm === 1) ? 'none' : '';
    updateT2bWorkingSection();
}
```

#### Sub-feature F: `updateT2bWorkingSection()` function

**Analog:** `updateDropSection()` (lines 2853–2868) and `renderDropSection()` (lines 2870–...) — but T2b working sets are at RM weight directly (no percentage calculation). Reuse `makeSetRow()` (line 2410) for the 3 working set rows:

```js
function updateT2bWorkingSection() {
    const t2b = appState.prescription ? appState.prescription.t2b : null;
    if (!t2b || t2b.skip || t2b.find_rm === 1) return;
    const starredSet = t2bWorkUpSets.find(s => s.isRM);
    const content = document.querySelector('#section-t2b-working .section-content');
    if (!starredSet || !starredSet.weight) {
        content.innerHTML = '<p class="rm-reference" style="text-align:center; padding: var(--space-md);">Star your RM attempt above to unlock working sets.</p>';
        return;
    }
    const rmWeight = parseFloat(starredSet.weight) || null;
    if (!rmWeight) {
        content.innerHTML = '<p class="rm-reference" ...>Star your RM attempt above...</p>';
        return;
    }
    content.innerHTML = '';
    // 3 working sets at RM weight (D-03/D-10) — use makeSetRow() (line 2410):
    for (let i = 1; i <= 3; i++) {
        const row = makeSetRow(i, rmWeight, null, {});
        content.appendChild(row);
    }
    const markBtn = document.createElement('button');
    markBtn.className = 'btn-mark-complete';
    markBtn.dataset.section = 't2b-working';
    markBtn.textContent = 'Mark Complete';
    markBtn.addEventListener('mousedown', e => e.preventDefault());
    content.appendChild(markBtn);
}
```

#### Sub-feature G: `renderWorkout()` extension

**Analog:** T2a/T3 conditional render blocks (lines 2375–2402). Add T2b conditional block between T2a and T3, and extend `sectionIds`:

```js
// After T2a block, before T3 block (lines 2375–2390):
if (prescription.t2b && !prescription.t2b.skip) {
    document.getElementById('section-t2b').style.display = '';
    document.getElementById('section-t2b-working').style.display = '';
    t2bWorkUpSets = [{ weight: null, reps: null, isRM: false }];
    renderT2bSection(prescription.t2b);
} else {
    document.getElementById('section-t2b').style.display = 'none';
    document.getElementById('section-t2b-working').style.display = 'none';
}

// sectionIds must include new T2b sections (Finding 7, Finding 18):
// Replace lines 2393-2394:
const sectionIds = [
    'section-work-up', 'section-drops', 'section-t2a',
    'section-t2b', 'section-t2b-working',          // NEW
    'section-t3', 'section-notes'
];
```

#### Sub-feature H: `markSectionComplete()` sectionOrder extension

**Analog:** `sectionOrder` array (lines 2822–2828) — add `'section-t2b'` and `'section-t2b-working'` in the same position. This is a SECOND occurrence that must also be updated (Pitfall 3):

```js
// Replace lines 2822–2828:
const sectionOrder = [
    'section-work-up',
    'section-drops',
    'section-t2a',
    'section-t2b',          // NEW
    'section-t2b-working',  // NEW
    'section-t3',
    'section-notes'
];
```

#### Sub-feature I: T2b sets in save-workout payload assembler

**Analog:** T1 sets assembly (lines 3021–3029) — T2b sets append to `t1Sets` array. Copy the map pattern:

```js
// Existing t1Sets assembly (lines 3021–3029):
const t1Sets = workUpSets.map((s, i) => ({
    set_type: s.isRM ? 'rm_attempt' : 'work_up',
    set_number: i + 1,
    weight: parseFloat(s.weight) || null,
    reps_target: s.isRM ? appState.prescription.t1.find_rm : null,
    reps_actual: parseInt(s.reps, 10) || 0,
    is_amrap: 0,
    drop_set_basis: null,
}));

// NEW — T2b sets appended to t1Sets (same table, different set_type per D-12):
const t2b = appState.prescription.t2b;
if (t2b && !t2b.skip) {
    t2bWorkUpSets.forEach((s, i) => {
        t1Sets.push({
            set_type: s.isRM ? 'rm_attempt' : 'work_up',
            set_number: i + 1,
            weight: parseFloat(s.weight) || null,
            reps_target: s.isRM ? t2b.find_rm : null,
            reps_actual: parseInt(s.reps, 10) || 0,
            is_amrap: 0,
            drop_set_basis: null,
        });
    });
    // 3 T2b working sets from #section-t2b-working DOM rows:
    const t2bWorkingContent = document.querySelector('#section-t2b-working .section-content');
    if (t2bWorkingContent) {
        t2bWorkingContent.querySelectorAll('.set-row').forEach((row, i) => {
            const weightEl = row.querySelector('.input-weight');
            const repsEl = row.querySelector('.input-reps');
            t1Sets.push({
                set_type: 'working_set',
                set_number: i + 1,
                weight: weightEl ? parseFloat(weightEl.value) || null : null,
                reps_target: null,
                reps_actual: repsEl ? parseInt(repsEl.value, 10) || 0 : 0,
                is_amrap: 0,
                drop_set_basis: null,
            });
        });
    }
}
```

#### Sub-feature J: T3C "+ Add T3C" button in `renderT3Section()`

**Analog:** `makeAddSetRow()` button style (line 2529) and `renderT3Section()` mark-complete button (lines 2776–2781). Insert "+ Add T3C" button before the mark-complete button:

```js
// In renderT3Section(), before the markBtn append (after line 2774):
if (appState.prescription && appState.prescription.t3c_exercise !== null) {
    // T3C already configured for this day — render it automatically
    renderT3cSubblock(appState.prescription.t3c_exercise);
} else {
    // Offer "+ Add T3C" button (D-15)
    const addT3cBtn = document.createElement('button');
    addT3cBtn.className = 'btn-add-set';   // reuse same button style
    addT3cBtn.textContent = '+ Add T3C';
    addT3cBtn.addEventListener('click', () => showT3cModal());
    content.appendChild(addT3cBtn);
}
```

#### Sub-feature K: T3C sets in save-workout payload

**Analog:** T3 sets assembly (lines 3051–3099) — T3C rows go into `t3Sets` with `set_type: 'rm'` (same as T3A/T3B per Pitfall 7). The T3C sub-block is appended after T3B in the DOM:

```js
// In T3 sets assembly, after t3bRows loop (after line 3098):
if (appState.draft.t3c && appState.draft.t3c.added) {
    const t3cContainer = t3Content.querySelector('.t3c-subblock');
    if (t3cContainer) {
        t3cContainer.querySelectorAll('.set-row').forEach((row, i) => {
            const weightEl = row.querySelector('.input-weight');
            const repsEl = row.querySelector('.input-reps');
            t3Sets.push({
                exercise: appState.draft.t3c.exercise,
                set_type: 'rm',                          // same as T3A/T3B (Pitfall 7)
                set_number: i + 1,
                weight: weightEl ? parseFloat(weightEl.value) || null : null,
                reps_actual: repsEl ? parseInt(repsEl.value, 10) || 0 : 0,
                quality: null
            });
        });
    }
}
```

#### Sub-feature L: T3C modal — `showT3cModal()`

**Analog:** `showConfirmDialog()` (lines 3818–3832) for the modal pattern, and `renderT3Section()` sub-block rendering for T3C render-after-confirm. The T3C modal is a two-step interaction (name input, then save choice) — build it as a new `<dialog>` element in HTML using the same `dialog` + `showModal()` pattern as `modal-confirm-action`.

T3C modal HTML (add to HTML alongside other dialogs):
```html
<dialog id="modal-t3c-add" style="max-width:min(360px,90vw);padding:var(--space-lg);">
  <div class="modal-content">
    <h2>Add T3C Exercise</h2>
    <div class="form-group">
      <label for="t3c-exercise-input">Exercise name</label>
      <input type="text" id="t3c-exercise-input" list="dl-t3c-day" autocomplete="off" placeholder="e.g. Cable crunch">
      <datalist id="dl-t3c-day"></datalist>
    </div>
    <div style="display:flex;flex-direction:column;gap:var(--space-sm);margin-top:var(--space-md);">
      <button id="btn-t3c-save-future" class="btn-primary" style="min-height:48px;">Save for future [Day] workouts</button>
      <button id="btn-t3c-just-once" class="btn-secondary" style="min-height:48px;">Just this once</button>
      <button id="btn-t3c-cancel" class="btn-secondary">Cancel</button>
    </div>
  </div>
</dialog>
```

`showT3cModal()` JS — reuses `showConfirmDialog()` modal open/close pattern:
```js
function showT3cModal() {
    const modal = document.getElementById('modal-t3c-add');
    const input = document.getElementById('t3c-exercise-input');
    input.value = '';
    // Populate datalist from exercise options for the current day's t3c slot
    const lift = appState.prescription.t1.lift;
    getExerciseOptions().then(options => {
        const dl = document.getElementById('dl-t3c-day');
        dl.innerHTML = '';
        (options[`t3c_${lift}`] || []).forEach(ex => {
            const opt = document.createElement('option');
            opt.value = ex;
            dl.appendChild(opt);
        });
    });
    // Update button label with day name
    document.getElementById('btn-t3c-save-future').textContent =
        'Save for future ' + capitalize(lift) + ' Day workouts';

    document.getElementById('btn-t3c-save-future').onclick = async () => {
        const name = input.value.trim();
        if (!name) return;
        modal.close();
        // Persist to block (D-16 "Save for future" path):
        const col = `exercise_t3c_${lift}`;
        await apiWrite(`/api/v1/blocks/${appState.block.id}/exercises`, 'PUT', { [col]: name });
        appState.block[col] = name;
        appState.draft.t3c = { added: true, exercise: name, savedToBlock: true, sets: [] };
        saveDraft();
        renderT3cSubblock(name);
        showToast('T3C exercise saved.', 'success');
    };
    document.getElementById('btn-t3c-just-once').onclick = () => {
        const name = input.value.trim();
        if (!name) return;
        modal.close();
        // Ephemeral path (D-16 "Just this once"):
        appState.draft.t3c = { added: true, exercise: name, savedToBlock: false, sets: [] };
        saveDraft();
        renderT3cSubblock(name);
    };
    document.getElementById('btn-t3c-cancel').onclick = () => modal.close();
    modal.showModal();
}
```

#### Sub-feature M: `renderT3cSubblock()` function

**Analog:** T3B sub-block rendering inside `renderT3Section()` (lines 2755–2774). T3C is identical to T3B — same `makeSetRow()` + `applyGhostRepBehavior()` + `makeAddSetRow()` pattern:

```js
function renderT3cSubblock(exerciseName) {
    const t3Content = document.querySelector('#section-t3 .section-content');
    // Remove any existing T3C sub-block before (re)inserting:
    const existing = t3Content.querySelector('.t3c-subblock');
    if (existing) existing.remove();
    // Remove "+ Add T3C" button (it's been acted on):
    const addBtn = t3Content.querySelector('.btn-add-set[data-t3c]');
    if (addBtn) addBtn.remove();

    // Divider (mirrors T3A/T3B superset divider pattern):
    const divider = document.createElement('div');
    divider.className = 't3-divider';
    divider.textContent = '∼ superset trio ∼';

    // T3C sub-block header:
    const header = document.createElement('h4');
    header.style.marginBottom = 'var(--space-sm)';
    header.textContent = exerciseName;

    // Rep target from T3_TABLE for current week (same as T3B per D-14):
    const t3c = appState.prescription.t3a;  // same prescription table
    const repTarget = t3c ? (t3c.rep_target ?? null) : null;
    const setCount = t3c ? (t3c.mrs_count || 3) : 3;

    const container = document.createElement('div');
    container.className = 't3-subblock t3c-subblock';
    for (let i = 0; i < setCount; i++) {
        const row = makeSetRow(i + 1, null, repTarget, { noRpe: true });
        if (repTarget !== null) {
            const repsInput = row.querySelector('.input-reps');
            if (repsInput) applyGhostRepBehavior(repsInput, repTarget);
        }
        container.appendChild(row);
    }
    container.appendChild(makeAddSetRow(container, { noRpe: true }));

    // Insert before mark-complete button:
    const markBtn = t3Content.querySelector('.btn-mark-complete');
    t3Content.insertBefore(divider, markBtn);
    t3Content.insertBefore(header, markBtn);
    t3Content.insertBefore(container, markBtn);
}
```

#### Sub-feature N: `EXERCISE_SLOT_LABELS` extension

**Analog:** existing `EXERCISE_SLOT_LABELS` dict (lines 2204–2213) — append T2b and T3C entries in same `slot: 'Day — Tier'` format:

```js
const EXERCISE_SLOT_LABELS = {
    // ... existing 16 entries ...
    t2b_squat:    'Squat Day — T2b',     t2b_bench:    'Bench Day — T2b',
    t2b_deadlift: 'Deadlift Day — T2b',  t2b_ohp:      'OHP Day — T2b',
    // T3C omitted from block-creation form (D-13 — in-workout add only)
};
```

#### Sub-feature O: T2b slots in block-creation `#customize-exercises` form

**Analog:** `loadExerciseOptions()` (lines 2215–2258) — the function already iterates `EXERCISE_OPTIONS` keys and renders inputs for each. Because T2b keys are now in `EXERCISE_OPTIONS` and labels are in `EXERCISE_SLOT_LABELS`, no code change is needed in `loadExerciseOptions()` itself — only extending the two data structures (Sub-features D and N in this doc) causes T2b slots to appear automatically.

#### Sub-feature P: "Edit Exercises" collapsible in Manage Block

**Analog:** `#customize-exercises` HTML (lines 1190–1195) and `loadExerciseOptions()` JS (lines 2215–2258). The Edit Exercises section is a new `<details>` in `#manage-block-section` (line 1406) above `#manage-block-details`.

HTML pattern (copy `#customize-exercises` structure):
```html
<!-- Insert inside #manage-block-section, before #manage-block-details: -->
<details id="edit-exercises-details">
  <summary class="form-section-title" style="cursor:pointer; list-style:none; padding:var(--space-sm) 0;">Edit Exercises</summary>
  <div id="edit-exercises-container">
    <p style="color:var(--color-text-secondary);font-size:var(--font-size-label)">Loading...</p>
  </div>
  <button id="btn-save-exercises" class="btn-secondary" style="margin-top:var(--space-sm); min-height:44px;">Save exercises</button>
</details>
```

`renderEditExercisesSection()` JS — mirrors `loadExerciseOptions()` but pre-populates from `blockData` and wires a save button calling `PUT /api/v1/blocks/{id}/exercises`:

```js
async function renderEditExercisesSection(blockId, blockData) {
    const container = document.getElementById('edit-exercises-container');
    if (!container) return;
    let options;
    try {
        options = await getExerciseOptions();
    } catch {
        container.innerHTML = '<p ...>Could not load options.</p>';
        return;
    }
    container.innerHTML = '';
    // Datalists (same dl-{slot} pattern as loadExerciseOptions):
    const dlContainer = document.createElement('div');
    dlContainer.style.display = 'none';
    container.appendChild(dlContainer);

    // All exercise slots including T2b and T3C (T3C shown only if already configured):
    const editableSlots = Object.keys(EXERCISE_SLOT_LABELS);
    // Add T3C slots if already set on block:
    ['squat','bench','deadlift','ohp'].forEach(day => {
        const col = `exercise_t3c_${day}`;
        if (blockData[col]) editableSlots.push(`t3c_${day}`);
    });

    for (const slot of editableSlots) {
        const dl = document.createElement('datalist');
        dl.id = `edit-dl-${slot}`;
        (options[slot] || []).forEach(ex => {
            const opt = document.createElement('option');
            opt.value = ex;
            dl.appendChild(opt);
        });
        dlContainer.appendChild(dl);

        const group = document.createElement('div');
        group.className = 'form-group';

        const label = document.createElement('label');
        label.htmlFor = `edit-exercise-${slot}`;
        label.textContent = EXERCISE_SLOT_LABELS[slot] || slot;
        group.appendChild(label);

        const input = document.createElement('input');
        input.type = 'text';
        input.id = `edit-exercise-${slot}`;
        input.dataset.slot = slot;
        input.setAttribute('list', `edit-dl-${slot}`);
        // Pre-populate from current block exercise column:
        input.value = blockData[`exercise_${slot}`] || '';
        input.placeholder = options[slot]?.[0] || '';
        input.autocomplete = 'off';
        group.appendChild(input);
        container.appendChild(group);
    }

    // Save button (D-20 — no confirmation modal, show success toast):
    document.getElementById('btn-save-exercises').onclick = async () => {
        const updates = {};
        container.querySelectorAll('input[data-slot]').forEach(inp => {
            const col = `exercise_${inp.dataset.slot}`;
            if (inp.value.trim()) updates[col] = inp.value.trim();
        });
        try {
            const updated = await apiWrite(`/api/v1/blocks/${blockId}/exercises`, 'PUT', updates);
            Object.assign(appState.block, updated);
            showToast('Exercises saved.', 'success');   // D-20
        } catch (err) {
            showToast('Failed to save exercises. Try again.');
        }
    };
}
```

---

## Shared Patterns

### Confirmation Modal
**Source:** `showConfirmDialog()` in `frontend/index.html` lines 3818–3832
**Apply to:** T2b row delete handler in `makeT2bWorkUpRow()`, any T3C cancel confirmation
```js
showConfirmDialog({
    title: 'Remove set?',
    body: 'This set will be deleted.',
    confirmLabel: 'Remove',
    isDestructive: true,
    onConfirm: () => { /* mutation + re-render + saveDraft() */ }
});
```

### Toast Notifications
**Source:** `showToast()` in `frontend/index.html` lines 1747–1755
**Apply to:** "Save exercises" success (D-20), T3C save success, any error paths
```js
showToast('Exercises saved.', 'success');   // success variant
showToast('Error message here.');            // error variant (default)
```

### Draft Persistence
**Source:** `saveDraft()` + `appState.draft` pattern (lines 1576–1584, 2338–2352)
**Apply to:** Every state mutation in T2b and T3C event handlers
```js
// Pattern: mutate appState.draft[section] then call saveDraft()
appState.draft.t2b.workUpSets = [...];
saveDraft();
```

### PUT endpoint pattern (FastAPI)
**Source:** `put_t2a_tms()` in `api/main.py` lines 398–410
**Apply to:** New `PUT /api/v1/blocks/{id}/exercises` endpoint
```python
block = get_block(id)
if block is None:
    raise HTTPException(status_code=404, detail="block not found")
return update_exercises(id, ...)
```

### DB connection pattern
**Source:** `update_t2a_tms()` in `api/blocks.py` lines 470–495
**Apply to:** `update_exercises()` in `blocks.py`
```python
conn = db.get_connection()
try:
    conn.execute(...)
    conn.commit()
    row = conn.execute("SELECT * FROM blocks WHERE id = ?", (block_id,)).fetchone()
    return row_to_dict(row)
finally:
    conn.close()
```

### `.rm-pill` CSS class
**Source:** `frontend/index.html` line 541 (CSS definition), line 2637 (usage in `renderWorkUpSection()`)
**Apply to:** T2b section title on week 12 (1RM TEST pill per D-08)
```js
titleEl.innerHTML = 'T2b — Work Up to ' + t2b.find_rm + 'RM' +
    (t2b.find_rm === 1 ? ' <span class="rm-pill">1RM TEST</span>' : '');
```

---

## No Analog Found

All files have close analogs. No new patterns required from RESEARCH.md code examples alone.

| File | Role | Data Flow | Note |
|------|------|-----------|------|
| `showT3cModal()` JS function | component | event-driven | No existing two-step exercise-name + save-choice modal; must compose from `showConfirmDialog()` pattern + new `<dialog>` element |

---

## Metadata

**Analog search scope:** `api/prescription.py`, `api/db.py`, `api/blocks.py`, `api/main.py`, `api/schema.sql`, `frontend/index.html`
**Files scanned:** 6
**Pattern extraction date:** 2026-05-19
