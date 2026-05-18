# Phase 7: Restart History Management — Research

**Researched:** 2026-05-17
**Domain:** SQLite lifecycle operations, FastAPI REST design, Vanilla JS SPA patterns, PR recalculation
**Confidence:** HIGH — all findings verified directly from the project codebase

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

- **D-01:** "Restart block" = close current block with status `abandoned`, create new block inheriting exact T1 + T2a TMs. New block starts at week 1. Old block preserved as `abandoned` — distinct from `completed`.
- **D-02:** New block from restart does NOT prompt for TM entry — TMs copied exactly.
- **D-03:** "Rewind week" = decrement `current_week` by 1. Already-logged workouts for the rewound week stay in DB. No data deletion.
- **D-04:** "Restart cycle" = same backend operation as D-01 block restart (close as `abandoned`, open new block with same TMs at week 1). UI framing differs.
- **D-05:** All three restart levels in scope: week rewind, block restart, full cycle restart.
- **D-06:** Every individual set record (t1_sets, t2a_sets, t3_sets rows) is independently editable and deletable. Per-set granularity.
- **D-07:** Navigation: Block History → tap workout day entry → Workout Detail view → sets listed inline → edit weight/reps in-place or delete with confirmation.
- **D-08:** Workout Detail view is a new screen (`<div id="view-workout-detail">`). Back button returns to block history.
- **D-09:** Inline editing: tapping a set makes weight and reps fields editable in-place. Save button confirms. No modal.
- **D-10:** All destructive actions (delete set, delete workout, restart block, rewind week) require a confirmation dialog before execution.
- **D-11:** When any t1_set is deleted or its weight is edited, API recalculates PRs from full remaining history for the affected lift and rep-target combination. Both `is_alltime` flag and block-level PRs re-evaluated.
- **D-12:** Recalculation applies to both delete and edit operations.
- **D-13:** Recalculation re-scans all remaining t1_sets for affected lift/reps pair, finds new maximum, updates `rep_maxes` accordingly. PR may be demoted or removed.
- **D-14:** Restart controls live on the existing block summary screen.
- **D-15:** Controls grouped in a collapsible "Manage this block" section at the bottom of block summary screen. Collapsed by default.
- **D-16:** History editing entry point: Block History screen → tap day entry → Workout Detail view.

### Claude's Discretion

- API endpoint design for edit/delete: `PUT /api/v1/sets/{type}/{id}`, `DELETE /api/v1/sets/{type}/{id}`, `DELETE /api/v1/workouts/{id}`. The `type` param distinguishes t1/t2a/t3.
- New `abandoned` status: additional column value (not a separate boolean flag) — simplest migration.
- Workout Detail view layout consistent with existing workout screen visual system.
- Confirmation dialog: custom modal (not `browser.confirm()`) — consistent with draft recovery modal pattern.
- PR recalculation function: factored as `_recalculate_rep_maxes(conn, lift, reps)` called within the mutating transaction.

### Deferred Ideas (OUT OF SCOPE)

None — discussion stayed within phase scope.
</user_constraints>

---

## Summary

Phase 7 delivers three restart controls and a full history management system onto an already-complete single-user PWA. The stack is locked (vanilla JS SPA, FastAPI, Python stdlib sqlite3, no ORM, no build step). All work is additive: new API endpoints in `main.py` + `blocks.py`/`workouts.py`, a new `view-workout-detail` screen div in `index.html`, and a "Manage this block" collapsible section appended to `#view-block-summary`.

The most technically involved piece is PR recalculation on set edit/delete. The existing `update_rep_maxes` function in `workouts.py` is a forward-only accumulator (insert-on-PR). Recalculation after mutation requires a different approach: delete all `rep_maxes` rows tied to the affected lift in the affected block, then re-evaluate every remaining `t1_sets` row for that lift across the block to rebuild the PR state from scratch. This is a full-rescan pattern, not an incremental update, and must be done atomically within the mutating transaction.

The `abandoned` block status is a new valid value for the existing `blocks.status` TEXT column (currently `active` / `completed`). It requires an additive migration in `db.py` (add a runtime guard or simply widen the check) plus the schema.sql comment update. No new column is needed.

**Primary recommendation:** Decompose into three backend plans (restart/rewind endpoints, set edit/delete endpoints + PR recalculation, workout detail fetch endpoint) and two frontend plans (Workout Detail view + inline edit/delete, "Manage this block" collapsible section + confirmation dialogs + block history augmentation). All frontend calls route through existing `apiWrite()`.

---

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Block status mutation (restart / abandon) | API/Backend | — | Transactional DB write; no business logic in browser |
| Week rewind (decrement current_week) | API/Backend | — | DB mutation; guard logic lives server-side |
| Set edit (PUT weight/reps) | API/Backend | Browser | API validates and persists; browser renders optimistic update |
| Set delete | API/Backend | Browser | Cascading PR recalculation requires server-side rescan |
| PR recalculation after mutation | API/Backend | — | Requires full DB scan of remaining t1_sets — not feasible client-side |
| Workout Detail fetch (sets for a workout) | API/Backend | — | DB read; browser has no local copy of per-set data |
| Confirmation dialogs | Browser/Client | — | Pure UI concern; no server state until confirmed |
| Inline set editing UX | Browser/Client | — | DOM state toggle; API call only on Save |
| "Manage this block" collapsible section | Browser/Client | — | Pure HTML `<details>` pattern |
| Block history — abandoned badge display | Browser/Client | — | Render from `status` field returned by existing `/api/v1/blocks` |
| Block History drill-in navigation | Browser/Client | — | `showView()` / `history.pushState` — existing pattern |

---

## Standard Stack

No new external packages. Phase 7 uses exclusively the existing stack.

### Core (already installed)
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| FastAPI | (installed) | HTTP API framework | Project locked stack |
| Pydantic | (installed) | Request body validation | Project locked stack |
| Python stdlib sqlite3 | stdlib | DB access, no ORM | Project locked stack |
| Vanilla JS | ES2020 | Frontend SPA logic | Project locked stack — no build step |

[VERIFIED: project codebase] — all confirmed in `/home/edward/git_repos/ezgym/api/main.py`, `blocks.py`, `workouts.py`

### No New Packages
Phase 7 introduces zero new Python or JS dependencies. All capabilities (HTML `<dialog>`, `history.pushState`, `<details>/<summary>`, `fetch`) are browser built-ins or project-standard patterns.

**Installation:** None required.

---

## Package Legitimacy Audit

Not applicable — no new packages installed in this phase.

---

## Architecture Patterns

### System Architecture Diagram

```
Browser (index.html)
  │
  ├─ "Manage this block" section (block-summary view)
  │     <details> collapsed by default
  │     [Rewind Week] [Restart Block] [Restart Program]
  │           │
  │           ▼ tap → confirmation dialog (.showModal())
  │           │ confirm → apiWrite() → PUT/POST API endpoint
  │           │ success → showView('home') + renderHome()
  │
  ├─ Block History View (augmented)
  │     workout cards → now tappable (role="button")
  │     abandoned blocks → badge rendered from block.status
  │           │
  │           ▼ tap card → fetch /api/v1/workouts/{id}/sets → showView('workout-detail')
  │
  └─ Workout Detail View (new)
        set list (t1, t2a, t3 sets fetched per-workout)
        [✎ edit] → inline edit mode (no modal)
        [Save Set] → apiWrite() PUT /api/v1/sets/{type}/{id}
        [✕ delete] → confirmation dialog → apiWrite() DELETE /api/v1/sets/{type}/{id}
              │ on success → PR recalculated on backend → row removed from DOM

API (main.py)
  │
  ├─ PUT /api/v1/blocks/{id}/rewind-week       [NEW — blocks.py: rewind_week()]
  ├─ POST /api/v1/blocks/{id}/restart          [NEW — blocks.py: restart_block(); reuses create_block()]
  │       → UPDATE blocks SET status='abandoned' + INSERT new block with copied TMs
  │
  ├─ GET /api/v1/workouts/{id}/sets             [NEW — workouts.py: get_workout_sets()]
  │       → returns {t1_sets, t2a_sets, t3_sets} for one workout
  │
  ├─ PUT /api/v1/sets/{type}/{id}               [NEW — workouts.py: update_set()]
  │       → UPDATE t1_sets/t2a_sets/t3_sets SET weight=?, reps_actual=?
  │       → if type == t1: call _recalculate_rep_maxes(conn, lift, reps)
  │
  └─ DELETE /api/v1/sets/{type}/{id}            [NEW — workouts.py: delete_set()]
          → DELETE FROM t1_sets/t2a_sets/t3_sets WHERE id=?
          → if type == t1: call _recalculate_rep_maxes(conn, lift, reps)

SQLite (jt20.db)
  blocks: status column widened to accept 'abandoned'
  t1_sets, t2a_sets, t3_sets: read/mutated by new endpoints
  rep_maxes: rebuilt from scratch per lift/reps on t1 mutation
```

### Recommended Project Structure

No new files needed for the backend — new functions added to `blocks.py` and `workouts.py`, new endpoints wired in `main.py`. Frontend additions are entirely within `frontend/index.html` (new view div, new module sections in `<script>`).

```
api/
├── blocks.py       # + rewind_week(), restart_block()
├── workouts.py     # + get_workout_sets(), update_set(), delete_set(), _recalculate_rep_maxes()
├── main.py         # + 5 new route handlers
└── db.py           # schema comment update only (no code change needed for status value)

frontend/
└── index.html      # + view-workout-detail div, "Manage this block" section,
                    # + confirmation modal, new JS modules, augmented block history rendering
```

### Pattern 1: Block Restart / Abandon

**What:** Close current block as `abandoned`, open new block inheriting all TMs.
**When to use:** "Restart block" or "Restart full program" button.
**Example:**
```python
# Source: derived from existing complete_block() + create_block() in blocks.py
def restart_block(block_id: int) -> dict:
    """Close block as abandoned, create new block with identical TMs."""
    conn = db.get_connection()
    try:
        old = conn.execute("SELECT * FROM blocks WHERE id = ?", (block_id,)).fetchone()
        if old is None:
            return None

        # Step 1: Mark old block abandoned
        abandoned_at = datetime.now(timezone.utc).isoformat()
        conn.execute(
            "UPDATE blocks SET status='abandoned', completed_at=? WHERE id=?",
            (abandoned_at, block_id)
        )

        # Step 2: Copy TMs from abandoned block into create_block() payload
        tms = {
            "tm_squat": old["tm_squat"],
            "tm_bench": old["tm_bench"],
            "tm_deadlift": old["tm_deadlift"],
            "tm_ohp": old["tm_ohp"],
            "t2a_tm_rdl": old["t2a_tm_rdl"],
            "t2a_tm_bss": old["t2a_tm_bss"],
            "t2a_tm_db_bench": old["t2a_tm_db_bench"],
            "t2a_tm_db_ohp": old["t2a_tm_db_ohp"],
            # exercise selections also copied...
        }
        conn.commit()
        # create_block() opens its own connection — that is fine for atomicity here.
        # However: for true atomicity, inline the INSERT rather than calling create_block().
    finally:
        conn.close()
```

**Important atomicity note:** `create_block()` opens its own connection. For a truly atomic restart (both operations succeed or both fail), the abandon UPDATE and the new block INSERT should share a single connection and transaction. The planner should implement `restart_block()` as a self-contained function that opens one connection, does both operations, and commits once.

### Pattern 2: Week Rewind

**What:** Decrement `current_week` by 1, with a guard that week >= 2 (cannot rewind below week 1).
**When to use:** "Rewind week" button.
**Example:**
```python
# Source: derived from existing advance_week() in blocks.py
def rewind_week(block_id: int) -> dict:
    block = get_block(block_id)
    if block is None:
        raise ValueError(f"block {block_id} not found")
    if block["current_week"] <= 1:
        raise ValueError("already at week 1 — cannot rewind further")
    new_week = block["current_week"] - 1
    conn = db.get_connection()
    try:
        conn.execute(
            "UPDATE blocks SET current_week=? WHERE id=?",
            (new_week, block_id)
        )
        conn.commit()
        row = conn.execute("SELECT * FROM blocks WHERE id=?", (block_id,)).fetchone()
        return row_to_dict(row)
    finally:
        conn.close()
```

### Pattern 3: PR Recalculation (Full Rescan)

**What:** After mutating a t1_set row (edit weight or delete), delete all `rep_maxes` rows for the affected block+lift+reps, then re-run the `update_rep_maxes` logic over all surviving t1_sets.
**When to use:** Any write to `t1_sets` that changes weight or removes a row.
**Critical distinction from `update_rep_maxes`:** The existing `update_rep_maxes` is append-only (only inserts new PRs; never removes). Recalculation must DELETE and REBUILD — otherwise deleted or reduced-weight sets will still have orphaned PR records.

```python
# Source: derived from existing update_rep_maxes() in workouts.py
def _recalculate_rep_maxes(conn, block_id: int, lift: str, reps: int) -> None:
    """Full rescan: rebuild rep_maxes for a specific block/lift/reps combination.

    Called within an existing transaction (conn not committed here).
    Steps:
    1. Delete all rep_maxes rows for this block+lift+reps.
    2. Re-evaluate is_alltime for any other block's rep_maxes rows for this lift+reps.
    3. Fetch all surviving t1_sets of type 'rm_attempt' for this lift in this block.
    4. Find the max weight.
    5. If max exists: re-insert one rep_maxes row; check if it's the new all-time.
    """
    # Step 1: Delete this block's rep_maxes for this lift/reps
    conn.execute(
        "DELETE FROM rep_maxes WHERE block_id=? AND lift=? AND reps=?",
        (block_id, lift, reps)
    )

    # Step 2: Find max weight across all remaining t1_sets for this block+lift+reps
    row = conn.execute(
        """
        SELECT ts.weight, ts.workout_id
        FROM t1_sets ts
        JOIN workouts w ON w.id = ts.workout_id
        WHERE w.block_id = ? AND w.lift = ? AND ts.reps_actual = ?
          AND ts.set_type = 'rm_attempt'
        ORDER BY ts.weight DESC
        LIMIT 1
        """,
        (block_id, lift, reps)
    ).fetchone()

    if row is None:
        # No remaining records for this lift/reps in this block
        # Recompute global is_alltime from other blocks
        _refresh_alltime(conn, lift, reps)
        return

    new_best = float(row["weight"])
    workout_id = row["workout_id"]
    logged_at = datetime.now(timezone.utc).isoformat()

    # Step 3: Determine new is_alltime
    current_alltime = conn.execute(
        """
        SELECT id, weight FROM rep_maxes
        WHERE lift=? AND reps=? AND is_alltime=1
        ORDER BY weight DESC LIMIT 1
        """,
        (lift, reps)
    ).fetchone()

    is_alltime = 0
    if current_alltime is None:
        is_alltime = 1
    elif new_best >= float(current_alltime["weight"]):
        conn.execute("UPDATE rep_maxes SET is_alltime=0 WHERE id=?", (current_alltime["id"],))
        is_alltime = 1

    # Step 4: Re-insert
    conn.execute(
        """
        INSERT INTO rep_maxes (block_id, lift, reps, weight, logged_at, workout_id, is_alltime)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (block_id, lift, reps, new_best, logged_at, workout_id, is_alltime)
    )
```

**Edge case — demoting alltime:** If the deleted/edited set was the global all-time record and no other block has a record for that lift/reps, the `rep_maxes` row for this lift/reps should be deleted (or re-seeded from the next-best block). The `_refresh_alltime(conn, lift, reps)` sub-call handles this: scan all remaining `rep_maxes` rows for this lift/reps across all blocks, find the global max, set its `is_alltime=1`, clear all others.

### Pattern 4: Get Workout Sets (New Read Endpoint)

**What:** Fetch all three set types for a single workout, for the Workout Detail view.
**Shape:**
```python
# Source: verified from schema.sql column definitions
# GET /api/v1/workouts/{id}/sets
def get_workout_sets(workout_id: int) -> dict:
    conn = db.get_connection()
    try:
        t1 = conn.execute(
            "SELECT * FROM t1_sets WHERE workout_id=? ORDER BY set_number",
            (workout_id,)
        ).fetchall()
        t2a = conn.execute(
            "SELECT * FROM t2a_sets WHERE workout_id=? ORDER BY id",
            (workout_id,)
        ).fetchall()
        t3 = conn.execute(
            "SELECT * FROM t3_sets WHERE workout_id=? ORDER BY set_number",
            (workout_id,)
        ).fetchall()
        return {
            "workout_id": workout_id,
            "t1_sets": [dict(r) for r in t1],
            "t2a_sets": [dict(r) for r in t2a],
            "t3_sets": [dict(r) for r in t3],
        }
    finally:
        conn.close()
```

The Workout Detail view also needs the workout's metadata (lift, week, day) to display the title. Either include that in this endpoint's response, or the JS passes it from the already-loaded block history data.

### Pattern 5: `<details>/<summary>` Collapsible Section (Existing Pattern)

The `#customize-exercises` element in `index.html` is the canonical pattern to copy for "Manage this block".

```css
/* Source: verified in frontend/index.html lines 408-423 */
#customize-exercises > summary {
  /* ... */
}
#customize-exercises > summary::-webkit-details-marker { display: none; }
#customize-exercises > summary::before { content: '▸ '; }
#customize-exercises[open] > summary::before { content: '▾ '; }
```

Apply the same CSS pattern to `#manage-block-details` (or use an inline style block in the new section).

### Pattern 6: Reusable Confirmation Dialog

A single `<dialog id="modal-confirm-action">` handles all confirmation flows. The primary button's class and text swap dynamically per action. `.showModal()` / `.close()` — same as existing `modal-draft-recovery` and `modal-confirm-day`.

```javascript
// Source: derived from existing modal patterns in index.html
function showConfirmDialog({ title, body, confirmLabel, isDestructive, onConfirm }) {
  document.getElementById('modal-confirm-title').textContent = title;
  document.getElementById('modal-confirm-body').textContent = body;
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

### Pattern 7: `showView()` / VIEWS Array Extension

The new `'workout-detail'` view name must be added to the `VIEWS` array. The `showView()` function iterates `VIEWS` to remove `.active` from all before adding it to the target.

```javascript
// Source: verified in frontend/index.html line 1831
const VIEWS = ['home', 'workout', 'settings', 'pr-board', 'block-summary', 'block-history'];
// Phase 7: add 'workout-detail'
const VIEWS = ['home', 'workout', 'settings', 'pr-board', 'block-summary', 'block-history', 'workout-detail'];
```

Back button in Workout Detail should navigate to `'block-history'`, not `'home'`.

### Pattern 8: Block History — All Blocks vs Completed Only

**Critical existing behavior:** The current `openBlockHistory()` function filters to `completed_at != null` blocks only:
```javascript
// Source: verified in frontend/index.html line 3447
const completed = Array.isArray(blocks) ? blocks.filter(b => b.completed_at != null) : [];
```

Phase 7 changes this filter to include `abandoned` blocks as well as `completed` blocks. The filter should become:
```javascript
const visible = blocks.filter(b => b.status === 'completed' || b.status === 'abandoned');
```

The abandoned badge is rendered on the card when `block.status === 'abandoned'`.

### Anti-Patterns to Avoid

- **Deleting `rep_maxes` rows and relying on stale `is_alltime` flags:** After a delete/edit, old `rep_maxes` rows with `is_alltime=1` may no longer be valid. Always run `_refresh_alltime` after the block-level rescan.
- **Re-using `update_rep_maxes()` for recalculation:** It is append-only. It will not demote PRs. Phase 7 needs the separate `_recalculate_rep_maxes()` helper.
- **Using `browser.confirm()` for destructive actions:** Conflicts with the app's dark theme; blocked by some browsers in production PWA contexts.
- **Skipping transaction wrapping on multi-step mutations:** Block restart must atomically mark old block abandoned AND create new block. If done as two separate calls with two connections, a crash between them leaves the DB inconsistent (active block marked abandoned, no replacement).
- **Forgetting to include `workout` metadata in the sets fetch:** The Workout Detail view title ("Week 3 — Squat Day") requires `week`, `day`, and `lift` from the `workouts` row. The sets endpoint should JOIN or include workouts metadata.
- **Resequencing set numbers after delete:** UI-SPEC explicitly says set numbers do NOT resequence after delete (historical data — numbering stays as original). Do not resequence.
- **Applying edit to T3 sets:** T3 sets have no edit button per UI-SPEC (not linked to rep_maxes). Delete only. The set type check must gate edit capability.

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Confirmation overlay | `window.confirm()` | `<dialog>.showModal()` | Theme-consistent, focus-trapping, non-blocking UX |
| Collapsible section | Custom JS toggle | HTML `<details>/<summary>` | Native browser, accessible, zero JS, existing pattern |
| Multi-table atomicity | Manual try/catch with per-table commits | Single `conn` + single `conn.commit()` + `conn.rollback()` on exception | SQLite has no multi-connection transaction support |
| PR recalculation | Incremental delta logic | Full rescan DELETE + re-INSERT | Incremental is error-prone when both edit and delete paths exist; full rescan is O(sets-per-block), acceptable for single user |

**Key insight:** The PR recalculation complexity comes from the fact that any set may or may not be the current block PR and may or may not be the all-time PR. Rather than tracking which sets hold which status (fragile), it is correct and sufficient to DELETE the affected block's rep_maxes for that lift/reps and re-derive from surviving t1_sets. Single-user app — block will have at most ~48 T1 RM-attempt sets total.

---

## Common Pitfalls

### Pitfall 1: `get_current_block()` Returns `abandoned` Block After Restart

**What goes wrong:** After restart, the newly-created block is `active`. But if `get_current_block()` is called before the new block is returned to the browser, the app may momentarily show the abandoned block.
**Why it happens:** The existing `get_current_block()` filters `WHERE status = 'active'`. After the restart call completes, the frontend must call `renderHome()` to re-fetch the new active block. If the frontend navigates to `showView('home')` but does not call `renderHome()`, the home screen shows stale data.
**How to avoid:** On restart/rewind success, always call `renderHome()` (which re-fetches `/api/v1/blocks/current`) before showing the home view.
**Warning signs:** Home screen shows old week number or old status badge after restart.

### Pitfall 2: `_recalculate_rep_maxes` Called Outside Transaction

**What goes wrong:** If `_recalculate_rep_maxes` opens its own connection, the delete and the re-insert are not atomic with the triggering mutation. A crash between the DELETE and the re-INSERT leaves `rep_maxes` empty for that lift.
**Why it happens:** The existing `update_rep_maxes()` takes a caller-owned `conn` parameter specifically to avoid this. Phase 7 must follow the same pattern.
**How to avoid:** `_recalculate_rep_maxes(conn, ...)` accepts the caller's open connection. The caller opens one connection, does the set mutation, calls `_recalculate_rep_maxes`, then commits once.
**Warning signs:** `rep_maxes` rows missing after operations; PR board shows blank rows where data existed.

### Pitfall 3: Block History Shows Only `completed` — Abandoned Blocks Invisible

**What goes wrong:** The current `openBlockHistory()` JS filter (`completed_at != null`) excludes `abandoned` blocks because they also have `completed_at` set (from the restart operation) — wait, actually this depends on whether `completed_at` is set on abandon. If `abandoned_at = completed_at`, then the filter `completed_at != null` WOULD include abandoned blocks. But if the filter is `status === 'completed'` (string check), abandoned blocks would be excluded.
**Actual current code:** `b.completed_at != null` — this means abandoned blocks (which will have `completed_at` set as the abandon timestamp per D-01 implementation) WILL appear in the filter. However, the code also sets `titleLine.textContent = 'Block N · date – date'` format that assumes completion. Abandoned blocks need a different display.
**How to avoid:** In Phase 7, switch the filter from `completed_at != null` to include an explicit status check. Show blocks with `status === 'completed' || status === 'abandoned'`. Add badge rendering for `abandoned`.
**Warning signs:** Abandoned blocks not appearing in history, or appearing without the "Abandoned" badge.

### Pitfall 4: `advance_week` Guard Still Active on Rewound Week

**What goes wrong:** After rewinding week from 5 to 4, the user re-logs week 4 workouts. The `advance_week` guard checks "4 distinct days logged for current_week". Because the old week 4 workouts are still in the DB (D-03: no deletion), there may already be 4 days logged. The guard would pass immediately without requiring re-logging.
**Why it happens:** `get_completed_days(block_id, current_week)` counts DISTINCT days from `workouts` table for that week. Old week 4 rows are still present.
**Implication:** Rewind week is intentionally a soft operation (D-03). The behavior where old workouts let you advance immediately may be acceptable (historical context: user may have done the workouts but wants to re-do them, and they already exist). This is not a bug per the spec, but the planner should be aware.
**How to handle:** Document this behavior in the rewind confirmation dialog copy ("Workouts already logged for week {N} are kept").

### Pitfall 5: Edit Set — Which Lift to Recalculate

**What goes wrong:** A T1 set row does not directly store the `lift` name. The lift is on the parent `workouts` row (`workouts.lift`). The `DELETE /api/v1/sets/t1/{id}` and `PUT /api/v1/sets/t1/{id}` endpoints must JOIN to `workouts` to get the `lift` and `block_id` before calling `_recalculate_rep_maxes`.
**Why it happens:** Schema design — `t1_sets` has `workout_id FK` but no denormalized `lift` column.
**How to avoid:** In the set mutation endpoints, load `workouts` row via `workout_id` before the mutation to capture `lift` and `block_id`. Pass them to `_recalculate_rep_maxes`.

### Pitfall 6: `reps` Dimension for Recalculation

**What goes wrong:** `_recalculate_rep_maxes` is called with a specific `reps` value, but after a delete, the affected set's `reps_actual` value is needed to know WHICH rep-target's PR to recalculate. After the DELETE, the row is gone — the `reps_actual` value must be read BEFORE the delete.
**Why it happens:** Eager deletion before capturing the needed context.
**How to avoid:** In the delete endpoint: (1) fetch the set row to get `reps_actual` and `workout_id`, (2) then delete, (3) then recalculate for that specific `reps_actual` value (and the lift from the parent workout).

### Pitfall 7: Single Confirmation Dialog Reuse — Stale `onclick` Handler

**What goes wrong:** A single `<dialog id="modal-confirm-action">` is reused for all confirmation flows. If the previous `btn.onclick` handler is not replaced, clicking confirm may execute the previous action.
**Why it happens:** JS event handlers stack if set with `addEventListener`. Using `btn.onclick = ...` (property assignment) replaces the previous handler — use this, not `addEventListener`.
**How to avoid:** Use property assignment (`btn.onclick = fn`) rather than `addEventListener` for the dynamically-set confirm action handler.

### Pitfall 8: `type` Path Parameter Validation for Set Endpoints

**What goes wrong:** `PUT /api/v1/sets/{type}/{id}` — if `type` is not validated against `{'t1', 't2a', 't3'}`, the endpoint could attempt to query a non-existent table.
**Why it happens:** Dynamic table selection based on URL parameter.
**How to avoid:** Validate `type` at the endpoint entry point with a dict mapping: `VALID_SET_TYPES = {'t1': 't1_sets', 't2a': 't2a_sets', 't3': 't3_sets'}`. Return HTTP 422 for invalid type values.

---

## Code Examples

### Verified Existing Patterns

#### Complete Block Pattern (reference for abandon)
```python
# Source: blocks.py complete_block()
def complete_block(block_id: int) -> dict:
    completed_at = datetime.now(timezone.utc).isoformat()
    conn = db.get_connection()
    try:
        conn.execute(
            "UPDATE blocks SET status = 'completed', completed_at = ? WHERE id = ?",
            (completed_at, block_id),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM blocks WHERE id = ?", (block_id,)).fetchone()
        return row_to_dict(row)
    finally:
        conn.close()
# Phase 7 analog: same pattern, status='abandoned' instead of 'completed'
```

#### Advance Week Pattern (reference for rewind)
```python
# Source: blocks.py advance_week()
new_week = min(current_week + 1, 12)
conn.execute("UPDATE blocks SET current_week = ? WHERE id = ?", (new_week, block_id))
# Phase 7 analog: new_week = max(current_week - 1, 1) with guard current_week > 1
```

#### Existing apiWrite() Wrapper (Frontend)
```javascript
// Source: frontend/index.html line 1654
async function apiWrite(url, method, body) {
  // On TypeError → queues write, returns undefined
  // On !response.ok → throws ServerError
  // All Phase 7 mutations route through this
}
// Usage for set delete:
const resp = await apiWrite(`/api/v1/sets/t1/${setId}`, 'DELETE', null);
```

#### Existing showView() Navigation
```javascript
// Source: frontend/index.html line 1835
function showView(name, pushToHistory = true) {
  VIEWS.forEach(v => document.getElementById(`view-${v}`).classList.remove('active'));
  document.getElementById(`view-${name}`).classList.add('active');
  if (pushToHistory) history.pushState({ view: name }, '', `/${name === 'home' ? '' : name}`);
}
// Phase 7: showView('workout-detail') — must add 'workout-detail' to VIEWS array first
```

#### Existing `<details>` Collapsible Pattern
```html
<!-- Source: frontend/index.html lines 1127-1132 -->
<details id="customize-exercises">
  <summary class="form-section-title">Customize exercises</summary>
  <!-- content -->
</details>
```
```css
/* Source: frontend/index.html lines 408-423 */
#customize-exercises > summary::before { content: '▸ '; }
#customize-exercises[open] > summary::before { content: '▾ '; }
```

#### Existing Modal Pattern
```html
<!-- Source: frontend/index.html line 1403 -->
<dialog id="modal-confirm-day">
  <div class="modal-content">
    <h2>Already logged this day</h2>
    <p id="modal-confirm-body">...</p>
    <div class="modal-actions">
      <button id="btn-modal-confirm" class="btn-primary">Start Again</button>
      <button id="btn-modal-keep" class="btn-secondary">Keep Current Workout</button>
    </div>
  </div>
</dialog>
```

#### Existing `update_rep_maxes` — Shows What NOT to Reuse for Recalculation
```python
# Source: workouts.py — APPEND ONLY, does not demote PRs
def update_rep_maxes(conn, workout_id, block_id, lift, t1_sets) -> list[dict]:
    # Only inserts new PRs; never deletes old ones
    # DO NOT reuse for post-edit/delete recalculation
    ...
```

---

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Completed blocks only in history | All non-active blocks (completed + abandoned) | Phase 7 | History screen shows full restart lineage |
| status: 'active'/'completed' only | status: 'active'/'completed'/'abandoned' | Phase 7 | New status value; existing query filters need updating |
| update_rep_maxes: insert-only | _recalculate_rep_maxes: delete+rescan for mutations | Phase 7 | Enables PR correction after data edits |

**Schema migration required:**
- `blocks.status` column already accepts arbitrary TEXT values. Adding 'abandoned' requires no DDL change — it is just a new valid string value. The CHECK constraint (if any) would need updating, but there is no CHECK constraint on `status` in `schema.sql` (verified). `db.py` migrations do not need updating.
- The `get_current_block()` query filters `WHERE status = 'active'` — this correctly excludes both `completed` AND `abandoned` blocks. No change needed.

---

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | No CHECK constraint on `blocks.status` — verified in schema.sql | Standard Stack / Schema | If a constraint exists, adding 'abandoned' requires a migration |
| A2 | `apiWrite()` works with method='DELETE' and null body | Architecture Patterns | DELETE verb may need body=undefined, not JSON.stringify(null) |

**Note on A1:** Verified directly — `schema.sql` shows `status TEXT NOT NULL DEFAULT 'active'` with no CHECK constraint. [VERIFIED: project codebase]

**Note on A2:** The existing `apiWrite` calls `JSON.stringify(body)` for the body. For DELETE requests, `body` should be omitted from the `fetch` options. The planner should implement a DELETE path that omits the body (or passes `null`/`undefined`). For clarity, `apiWrite` may need a small guard: `body: body !== null ? JSON.stringify(body) : undefined`.

---

## Open Questions (RESOLVED)

1. **Should `DELETE /api/v1/workouts/{id}` be in scope?**
   - What we know: The UI-SPEC copywriting table includes "delete workout" in error copy. The CONTEXT.md does not explicitly list a "delete workout" endpoint but D-06 says "every individual set record is independently deletable." Deleting all sets from a workout would leave an empty workout row.
   - What's unclear: Is deleting an entire workout (all sets at once) a planned capability for Phase 7, or is it emergent (delete all sets = de facto empty workout)?
   - Recommendation: Implement `DELETE /api/v1/workouts/{id}` as a convenience endpoint that deletes the workout row + all child set rows. The UI-SPEC error copy references "delete workout" suggesting it is intended.
   - RESOLVED: Yes, `DELETE /api/v1/workouts/{id}` is in scope. Implemented in Plan 02 (API endpoint) and Plan 03 (frontend "Delete Workout" button in Workout Detail view, gated by showConfirmDialog per D-10).

2. **Workout metadata in sets fetch response**
   - What we know: `GET /api/v1/workouts/{id}/sets` needs to return enough for the Workout Detail view title ("Week 3 — Squat Day").
   - What's unclear: Should the endpoint JOIN and return the workout row (week, day, lift, logged_at) alongside the sets, or does the frontend derive the title from data it already has (from the block history card)?
   - Recommendation: Include workout metadata in the response — safer than relying on JS state to carry it through navigation.
   - RESOLVED: Workout metadata (week, day, lift, logged_at) is included in the `GET /api/v1/workouts/{id}/sets` response body. Implemented in Plan 02 Task 1 and consumed in Plan 03 Task 2.

3. **`rewind_week` guard: minimum week boundary**
   - What we know: D-03 says rewind decrements `current_week` by 1. CONTEXT.md does not specify what happens if `current_week` is already 1.
   - Recommendation: Return HTTP 409 if `current_week <= 1` — same pattern as `advance_week`'s incomplete-week guard. The frontend "Rewind week" button should be hidden or disabled at week 1.
   - RESOLVED: `rewind_week()` returns HTTP 409 with `{"error": "already at week 1", "code": "WEEK_BOUNDARY"}` when `current_week <= 1`. Frontend "Rewind week" button is disabled/hidden when `currentWeek <= 1`. Implemented in Plans 01 and 04.

---

## Environment Availability

Step 2.6: SKIPPED — Phase 7 is pure code/config changes within the existing running application. No new external tools, services, runtimes, or CLIs are required. The existing Docker Compose stack (FastAPI + nginx) handles deployment unchanged.

---

## Validation Architecture

`workflow.nyquist_validation` is explicitly `false` in `.planning/config.json` — this section is skipped per config.

---

## Security Domain

Phase 7 mutations (delete set, edit set, restart block) expose new write paths. Existing protections apply:
- All inputs parameterized via `?` placeholders (project-wide convention, verified in `blocks.py` and `workouts.py`)
- FastAPI Pydantic models validate request bodies before they reach the data layer
- Single-user app behind Traefik Basic Auth — no multi-user authorization needed
- The `type` path parameter for set endpoints (`t1`/`t2a`/`t3`) must be allowlist-validated to prevent table name injection via dynamic SQL table selection

**No additional security controls needed for this phase** beyond the allowlist check on `type` parameter.

---

## Sources

### Primary (HIGH confidence)
- `/home/edward/git_repos/ezgym/api/schema.sql` — All table definitions verified directly
- `/home/edward/git_repos/ezgym/api/blocks.py` — `create_block`, `complete_block`, `advance_week`, `get_current_block` patterns
- `/home/edward/git_repos/ezgym/api/workouts.py` — `update_rep_maxes`, `save_workout` patterns; confirmed append-only PR logic
- `/home/edward/git_repos/ezgym/api/db.py` — Migration pattern, `_EXERCISE_COLUMNS` as additive migration reference
- `/home/edward/git_repos/ezgym/api/main.py` — All existing endpoint signatures, Pydantic model patterns, error response shapes
- `/home/edward/git_repos/ezgym/frontend/index.html` — `VIEWS` array, `showView()`, `apiWrite()`, `<details>` pattern, modal pattern, CSS tokens, block history filter
- `.planning/phases/07-restart-history-management/07-CONTEXT.md` — All locked decisions
- `.planning/phases/07-restart-history-management/07-UI-SPEC.md` — Component structure, copywriting, interaction flows
- `.planning/phases/04-data-resilience-offline/04-CONTEXT.md` — `apiWrite()` contract, write queue behavior
- `.planning/phases/03-pr-tracking-history/03-CONTEXT.md` — `rep_maxes` schema decisions, `update_rep_maxes` pattern

### Secondary (MEDIUM confidence)
None required — all findings sourced directly from project codebase.

---

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — all packages are project-existing; no new dependencies
- Architecture: HIGH — derived directly from reading all relevant source files
- Pitfalls: HIGH — derived from actual code analysis (not speculation)
- PR recalculation pattern: HIGH — derived from reading `update_rep_maxes()` and understanding its append-only limitation

**Research date:** 2026-05-17
**Valid until:** Until any of the canonical source files are modified (no external dependency expiry)
