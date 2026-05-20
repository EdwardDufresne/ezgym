---
phase: 15-settings-ux-polish
reviewed: 2026-05-20T00:00:00Z
depth: standard
files_reviewed: 19
files_reviewed_list:
  - api/blocks.py
  - api/db.py
  - api/Dockerfile
  - api/main.py
  - api/prescription.py
  - api/pytest.ini
  - api/schema.sql
  - api/tests/conftest.py
  - api/tests/__init__.py
  - api/tests/test_endpoints.py
  - api/tests/test_prescription.py
  - api/workouts.py
  - CLAUDE.md
  - docker-compose.yml
  - .env.example
  - frontend/index.html
  - frontend/manifest.json
  - frontend/nginx.conf
  - frontend/sw.js
  - tests/test_prescription_assembly.py
findings:
  critical: 2
  warning: 4
  info: 3
  total: 9
status: fixes_applied
---

# Phase 15: Code Review Report

**Reviewed:** 2026-05-20
**Depth:** standard
**Files Reviewed:** 19
**Status:** fixes_applied

## Summary

Full API + frontend reviewed at standard depth. The backend is well-structured with careful
parameterized SQL throughout and a correct atomicity model in `restart_block`. The prescription
module is pure and well-tested. Two critical issues were found: one in the backend (stale-read
window in `advance_week` that can silently skip the completeness guard) and one in the frontend
(`innerHTML` constructed from an API integer that leaks a cross-site scripting surface under a
server compromise or response-injection scenario). Four warnings address real correctness gaps:
a missing old-`reps_actual` recalculation in `update_set`, two missing status guards on block
mutation endpoints, a missing `Content-Security-Policy` header in nginx, and an un-memoized
N+1 exercise-options connection per block creation. Three info items round out the report.

---

## Critical Issues

### CR-01: XSS via `innerHTML` concatenation of API integer in workout title

**File:** `frontend/index.html:2780-2781` (also `2908-2909`)
**Issue:** Two title elements are built by concatenating API-sourced values directly into
`innerHTML`:

```js
titleEl.innerHTML = 'T1 — Work Up to ' + t1.find_rm + 'RM' +
  (t1.find_rm === 1 ? ' <span class="rm-pill">1RM TEST</span>' : '');
```

`t1.find_rm` originates from the backend response. In the normal code path it is always an
integer, but there is no frontend type-check or sanitisation. If a response is tampered
(via a compromised API container, a MITM on the internal Docker network, or if the value
is ever populated from a different source), a string such as `<img src=x onerror=alert(1)>`
would execute in the user's browser. The application is served over HTTPS via Traefik, but
`innerHTML` with server-supplied content is unsafe by definition, regardless of the transport
layer. The identical pattern appears at line 2908 for the T2b title.

**Fix:** Use `textContent` for the integer value and build the optional badge via DOM APIs:

```js
// Line 2780 replacement
titleEl.textContent = 'T1 — Work Up to ' + t1.find_rm + 'RM';
if (t1.find_rm === 1) {
  const pill = document.createElement('span');
  pill.className = 'rm-pill';
  pill.textContent = '1RM TEST';
  titleEl.appendChild(document.createTextNode(' '));
  titleEl.appendChild(pill);
}
```

Apply the same pattern to the T2b title at line 2908.

---

### CR-02: TOCTOU race allows bypassing the 4-day completeness guard in `advance_week`

**File:** `api/blocks.py:201-222`
**Issue:** `advance_week` reads `current_week` and the completed-day count from two separate
connections, then opens a third connection to write the update:

```python
block = get_block(block_id)          # connection 1 (read)
completed_days = get_completed_days(block_id, current_week)  # connection 2 (read)
...
conn = db.get_connection()           # connection 3 (write)
conn.execute("UPDATE blocks SET current_week = ? WHERE id = ?", (new_week, block_id))
```

In a single-user, single-process deployment this window is negligible in practice. However,
FastAPI runs with an async event loop and `uvicorn`; two concurrent requests (e.g., a double-
tap on "Advance Week") that both pass the guard check before either commits the write will
both advance the week, resulting in `current_week` being incremented twice (e.g., from 2 to
4 via two `min(2+1, 12)` → `min(3+1, 12)` writes, or more precisely both writing 3 and the
second commit overwriting to 3 again — actually both compute `new_week = min(2+1,12) = 3`
so the double-tap silently skips the guard but only commits week 3 twice, a benign
overwrite — but a third path exists: the first request advances to 3, the second still holds
`current_week=2` from its earlier read and writes 3 again, which is benign, but if `current_week`
is at 11 and force=True the race can silently advance to 12 when only one advance was intended).
More concretely the guard itself can be bypassed: two simultaneous non-force requests both read
`len(completed_days) < 4 → False` for week 1 with 3 days logged, both pass the guard, and one
of them advances the week. The fix is to hold the read and write inside a single connection with
a `SELECT ... FOR UPDATE` equivalent — in SQLite this means a single connection, a deferred
transaction, and re-reading `current_week` inside the write transaction.

**Fix:** Consolidate all reads and the write into one connection and one transaction:

```python
def advance_week(block_id: int, force: bool = False) -> dict:
    conn = db.get_connection()
    try:
        conn.execute("BEGIN")
        row = conn.execute(
            "SELECT * FROM blocks WHERE id = ?", (block_id,)
        ).fetchone()
        if row is None:
            raise ValueError(f"block {block_id} not found")
        current_week = row["current_week"]
        if not force:
            days = conn.execute(
                "SELECT COUNT(DISTINCT day) FROM workouts WHERE block_id = ? AND week = ?",
                (block_id, current_week),
            ).fetchone()[0]
            if days < 4:
                raise ValueError("week not complete")
        new_week = min(current_week + 1, 12)
        conn.execute(
            "UPDATE blocks SET current_week = ? WHERE id = ?",
            (new_week, block_id),
        )
        conn.commit()
        return row_to_dict(conn.execute(
            "SELECT * FROM blocks WHERE id = ?", (block_id,)
        ).fetchone())
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
```

The same split-connection pattern exists in `rewind_week` (lines 272-292) and should receive
the same treatment.

---

## Warnings

### WR-01: `update_set` does not recalculate rep_maxes for the OLD `reps_actual` when reps change

**File:** `api/workouts.py:563-565`
**Issue:** When a T1 set is edited via `PUT /sets/t1/{id}`, the code recalculates rep_maxes
only for the **new** `reps_actual` value:

```python
if set_type == 't1':
    _recalculate_rep_maxes(conn, workout["block_id"], workout["lift"], reps_actual)
```

If the original set recorded `reps_actual=10` (contributing an entry to `rep_maxes` for
`reps=10`) and the user edits it to `reps_actual=8`, the function recalculates the 8-rep
bucket but leaves the now-stale 10-rep `rep_maxes` row untouched. The `rep_maxes` table
continues to show the old 10-rep PR that no longer has any backing set, causing the PR board
to display a weight that cannot be derived from the actual set data.

The old `reps_actual` is available before the UPDATE is applied (`set_row["reps_actual"]`
at line 545). The fix is to capture it and recalculate both the old and new rep buckets when
they differ:

**Fix:**
```python
# After loading set_row (line 545), capture old reps before the UPDATE:
old_reps_actual = set_row["reps_actual"] if set_type == 't1' else None

# After the UPDATE + new-bucket recalculation, also recalculate old bucket if it changed:
if set_type == 't1':
    _recalculate_rep_maxes(conn, workout["block_id"], workout["lift"], reps_actual)
    if old_reps_actual is not None and old_reps_actual != reps_actual:
        _recalculate_rep_maxes(conn, workout["block_id"], workout["lift"], old_reps_actual)
```

---

### WR-02: `advance_week` and `complete_block` have no guard against operating on non-active blocks

**File:** `api/blocks.py:179-222` (`advance_week`), `api/blocks.py:226-252` (`complete_block`)
**Issue:** Neither function checks `block["status"]` before mutating. A caller can advance
the week on a `completed` or `abandoned` block, or mark an already-completed block as
`completed` again (updating `completed_at`). While the frontend does not normally issue these
calls, the API is accessible directly (via Traefik with basic-auth) and a client submitting
`PUT /api/v1/blocks/{id}/advance-week` on a completed block will silently corrupt that
block's `current_week`.

The `transition_to_block_2` function correctly guards against `block_number != 1` as a
similar state-integrity check. The same pattern is warranted here.

**Fix:** Add status checks at the top of each function:

```python
# In advance_week, after fetching the block:
if block["status"] != "active":
    raise ValueError(f"block {block_id} is not active")

# In complete_block, after fetching the block:
if block["status"] != "active":
    raise ValueError(f"block {block_id} is not active")
```

Map the new `ValueError` to HTTP 409 in the endpoint handlers (same pattern as the existing
`"not found"` check).

---

### WR-03: No `Content-Security-Policy` header in nginx configuration

**File:** `frontend/nginx.conf:1-22`
**Issue:** The nginx configuration does not set a `Content-Security-Policy` header. The
application serves a single-page app that makes API calls only to its own origin, making a
strict CSP straightforward. Without it, any XSS vector (including CR-01) can freely execute
scripts from external origins and exfiltrate data. Traefik is in front but CSP is a
browser-enforced defence that does not depend on the reverse proxy.

**Fix:** Add a `Content-Security-Policy` header to the nginx `server` block:

```nginx
add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self';" always;
```

Note: `unsafe-inline` is required for `<style>` tags inside `index.html`. If styles are
moved to an external stylesheet, `'unsafe-inline'` can be removed.

---

### WR-04: `_save_custom_exercises` opens a separate connection inside `post_blocks`, creating a partial-failure window

**File:** `api/main.py:271-307`
**Issue:** `post_blocks` first calls `create_block(body.model_dump())` which commits a new
block row, then calls `_save_custom_exercises(body)` which opens its own connection and
commits exercise names to `custom_exercises`. If `_save_custom_exercises` throws (e.g., a
transient SQLite error or storage issue), the block is already committed and the response to
the client is a 500. The user's block was created but exercise names were silently lost.
The two operations are logically coupled (they represent one atomic user action: "create block
with these exercise choices") but are executed in separate transactions.

**Fix:** Pass the open connection from `create_block` through to `_save_custom_exercises`, or
inline the exercise-save INSERT statements into the single connection inside `create_block`.
At minimum, wrap `_save_custom_exercises` in a `try/except` in `post_blocks` so that failure
to save custom exercises does not propagate a 500 to the client (block was created
successfully; exercise name persistence is a secondary concern):

```python
@app.post(f"{API_PREFIX}/blocks", status_code=201)
def post_blocks(body: BlockCreate) -> dict:
    block = create_block(body.model_dump())
    try:
        _save_custom_exercises(body)
    except Exception:
        pass  # non-fatal: block was created; custom name persistence is best-effort
    return block
```

---

## Info

### IN-01: `tests/test_prescription_assembly.py` has a contradictory week-6 assertion for `find_rm`

**File:** `tests/test_prescription_assembly.py:44-52`
**Issue:** The test `TestGetT1Prescription.test_week6_no_drops` asserts:

```python
def test_week6_no_drops(self):
    t1 = p.get_t1_prescription(6)
    assert t1['find_rm'] == 1          # ← asserts find_rm IS 1 for week 6
    assert t1['drop_set_pct'] is None
```

But `T1_TABLE[6]` in `prescription.py:40` has `find_rm: None`, not `1`. Week 12 is the 1RM
test week. Week 6 is the first rest week with `find_rm=None`. This test passes only if
Python evaluates `None == 1` as False and the assertion body is wrong — actually it will
**fail** at `assert t1['find_rm'] == 1` since `None != 1`. This means this legacy test file
has a broken test that would fail if run, which contradicts the more thorough tests in
`api/tests/test_prescription.py`. The test harness (`pytest.ini` `testpaths = tests`) points
at `api/tests/`, so this file is not run automatically — but it is checked into the repo and
misleads developers.

**Fix:** Correct the assertion to match the actual table:
```python
assert t1['find_rm'] is None  # week 6 has no RM test
```
Or delete the file if it is superseded by `api/tests/test_prescription.py`.

---

### IN-02: `update_t2a_tms` does not verify the block exists before attempting the UPDATE

**File:** `api/blocks.py:478-517`
**Issue:** `update_t2a_tms` executes `UPDATE blocks SET ... WHERE id = ?` without first
checking that the block exists. If `block_id` does not exist, SQLite silently updates zero
rows and the function re-fetches a `NULL` row, causing `row_to_dict(row)` to receive `None`
and raise `TypeError: argument of type 'NoneType' is not iterable`. The endpoint wrapper in
`main.py` (line 453-456) does a pre-check `get_block(id)` before calling `update_t2a_tms`,
so this path is not reachable from the current endpoint. However the function's public
contract does not document a 404 guarantee, and a direct call to `update_t2a_tms` with a
bad id will produce an opaque `TypeError` rather than a clear `ValueError`.

**Fix:** Add an existence check at the start of `update_t2a_tms` and raise `ValueError`
with a clear message, matching the pattern in `advance_week` and `rewind_week`:
```python
row = conn.execute("SELECT id FROM blocks WHERE id = ?", (block_id,)).fetchone()
if row is None:
    raise ValueError(f"block {block_id} not found")
```

---

### IN-03: `advance_week` silently no-ops when already at week 12

**File:** `api/blocks.py:210`
**Issue:** `new_week = min(current_week + 1, 12)` means calling `advance_week` on a block
already at week 12 succeeds with HTTP 200 and returns the unchanged block (still at week 12).
There is no indication to the caller that the operation was a no-op. A client that expects
each successful call to increment the week counter will misinterpret this as confirmation that
the week advanced.

**Fix:** Add an explicit guard before the cap:
```python
if current_week >= 12:
    raise ValueError("already at week 12 — cannot advance further")
```
Map this to HTTP 409 in the endpoint handler, consistent with the rewind-at-week-1 pattern.

---

_Reviewed: 2026-05-20_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
