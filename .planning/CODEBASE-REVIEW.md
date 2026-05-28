# Codebase Bug Sweep — JT2.0 Tracker

**Date:** 2026-05-28
**Reviewer:** Claude (adversarial review)
**Depth:** deep (cross-file analysis)
**Files Reviewed:** 11

| File | Lines |
|------|-------|
| `api/main.py` | ~540 |
| `api/blocks.py` | ~640 |
| `api/workouts.py` | ~530 |
| `api/prescription.py` | ~120 |
| `api/db.py` | ~60 |
| `api/tests/conftest.py` | ~80 |
| `api/tests/test_endpoints.py` | ~350 |
| `api/tests/test_prescription.py` | ~80 |
| `frontend/index.html` | 5304 |
| `frontend/sw.js` | 65 |
| `frontend/nginx.conf` | ~50 |

---

## Summary

4 critical bugs, 4 warnings, 3 info items. The most severe issues are a frontend data table mismatch (Block 2 T2A prescription shown to user is completely wrong), a null-pointer crash that also destroys the workout draft when offline, and a double-save bug that corrupts T3C set data. One SQL query has undefined behavior for the `id` column it returns.

---

## Critical Findings

### [C1] Frontend T2A_TABLE Block 2 prescription is wrong

**File:** `frontend/index.html:1700-1707`
**Impact:** Every Block 2 T2A week (weeks 7–11) shows the user incorrect reps, sets, and percentages in the week-preview dialog. This is a silent data integrity issue — the backend uses the correct values from `prescription.py`, so the actual logged workout is calculated correctly, but the user sees wrong numbers when planning and may log wrong weights manually.

**Backend (correct, `api/prescription.py` T2A_TABLE weeks 7–11):**
```
Week 7:  reps=6, sets=5, pct=0.70
Week 8:  reps=5, sets=5, pct=0.75
Week 9:  reps=4, sets=5, pct=0.80
Week 10: reps=3, sets=6, pct=0.825
Week 11: reps=2, sets=7, pct=0.85
```

**Frontend (wrong — repeats Block 1 values):**
```javascript
// index.html around line 1700
7:{reps:10,sets:4,pct:0.50},
8:{reps:8, sets:4,pct:0.60},
9:{reps:6, sets:4,pct:0.70},
10:{reps:4,sets:5,pct:0.75},
11:{reps:2,sets:7,pct:0.80},
```

**Fix:** Replace the Block 2 entries in the frontend T2A_TABLE to match `prescription.py`:
```javascript
7:{reps:6, sets:5, pct:0.70},
8:{reps:5, sets:5, pct:0.75},
9:{reps:4, sets:5, pct:0.80},
10:{reps:3, sets:6, pct:0.825},
11:{reps:2, sets:7, pct:0.85},
```

---

### [C2] handleCompleteWorkout crashes offline and destroys the workout draft

**File:** `frontend/index.html:3810-3816`
**Impact:** When the device is offline, `postWorkout` calls `apiWrite`, which queues the write and returns `undefined`. The code then calls `clearDraft()` before checking whether `result` is null, permanently deleting the in-progress draft. Immediately after, `result.new_alltime_prs` throws `TypeError: Cannot read properties of null`, leaving the UI in a broken state. The workout data in the write queue will eventually sync, but the user loses their draft and sees an unhandled error.

**Current code (simplified):**
```javascript
const result = await postWorkout(payload);
clearDraft();                          // draft deleted before null check
// ...
const alltimePrs = Array.isArray(result.new_alltime_prs)  // TypeError: null
```

**Fix:** Check for null before clearing the draft. When offline, show a "saved offline, will sync" message and keep the draft intact:
```javascript
const result = await postWorkout(payload);
if (result === null) {
  // Queued for offline sync — do NOT clear draft yet
  showToast('Workout queued. Will sync when online.');
  return;
}
clearDraft();
const alltimePrs = Array.isArray(result.new_alltime_prs) ? result.new_alltime_prs : [];
// ... rest of success path
```

---

### [C3] T3C sets are double-saved in the workout payload

**File:** `frontend/index.html:3714-3773`
**Impact:** When a T3C subblock is rendered, T3C set rows appear in `t3_sets` twice in the POST payload. The backend receives and persists both copies, so every T3C set is stored as two identical logged sets. This corrupts volume calculations and set history for T3C exercises.

**Root cause:** The row-collection loop at line 3714 iterates `.querySelectorAll('.set-row, .t3-divider')` and uses a `pastDivider` boolean to split rows into `t3aRows` vs `t3bRows`. When the T3C divider (`.t3c-divider`) is encountered, `pastDivider` is already `true` from the T3B divider, so T3C set-rows are appended to `t3bRows`. Then, lines 3757–3773 run a *separate* `querySelectorAll('.t3c-subblock .set-row')` pass and append those same rows again under a `t3cRows` variable that is also merged into `t3_sets`.

**Fix:** In the general loop, skip any `.set-row` that is a descendant of `.t3c-subblock` (since those are collected in the dedicated T3C pass), or replace the two-pass approach with a single structured pass that uses explicit subblock containers to gather rows:
```javascript
// In the general t3 loop, guard against double-collecting t3c rows:
if (!row.closest('.t3c-subblock')) {
  t3bRows.push(/* ... */);
}
```

---

### [C4] _refresh_alltime returns arbitrary `id` — undefined behavior in SQLite

**File:** `api/workouts.py:426-436`
**Impact:** The query `SELECT id, MAX(weight) AS weight FROM rep_maxes WHERE lift = ? AND reps = ?` without a `GROUP BY` relies on SQLite's "bare column" extension (non-standard SQL). The `id` returned is the rowid of some arbitrary row, not necessarily the row that holds the MAX weight. If two rows tie for max weight, the id is non-deterministic. The function then uses this id to update the `is_alltime` flag, potentially flagging the wrong row.

**Fix:** Use a subquery or ORDER BY + LIMIT to reliably get the id of the max-weight row:
```python
cur.execute(
    """SELECT id, weight FROM rep_maxes
       WHERE lift = ? AND reps = ?
       ORDER BY weight DESC, logged_at DESC
       LIMIT 1""",
    (lift, reps),
)
```

---

## Warning Findings

### [W1] Re-logging an already-logged day never sends workout_id — silently creates duplicates

**File:** `frontend/index.html:3776-3784`
**Impact:** When the user re-logs a day that already has a logged workout (confirmed via the "overwrite?" modal), `startWorkout(pendingDay)` initializes a fresh draft with no `workout_id`. `handleCompleteWorkout` builds the POST payload from that draft, which also has no `workout_id`. The backend's overwrite path (`PUT /workouts/{id}`) is never triggered. Instead, a second workout row is created. The user ends up with two logged workouts for the same day.

**Fix:** When initializing the re-log draft, carry the existing `workout_id` through:
```javascript
// When user confirms overwrite:
startWorkout(pendingDay, existingWorkoutId);

// In startWorkout signature:
function startWorkout(day, existingWorkoutId = null) {
  const draft = { ...newDraft, workout_id: existingWorkoutId };
  saveDraft(draft);
}

// In handleCompleteWorkout, the payload already includes workout_id from draft,
// so the backend PUT path fires correctly.
```

---

### [W2] transition_to_block_2 has no rollback on exception

**File:** `api/blocks.py:477-513`
**Impact:** Unlike every other multi-statement DB function in this file (`advance_week`, `complete_block`, `rewind_week`, `restart_block`), `transition_to_block_2` has only a `finally: conn.close()` and no `except Exception: conn.rollback(); raise`. If the `conn.commit()` fails or any statement raises between the first write and the commit, the connection is closed without rolling back, leaving the DB in a partially written state (some T2A TM rows inserted, block status not updated, or vice versa).

**Fix:** Add the standard rollback guard used everywhere else in this file:
```python
try:
    # ... existing statements ...
    conn.commit()
except Exception:
    conn.rollback()
    raise
finally:
    conn.close()
```

---

### [W3] update_t2a_tms, update_t1_tms, update_exercises have no rollback

**File:** `api/blocks.py:516-631`
**Impact:** Same pattern as W2. These three functions open a connection, run one or more UPDATE statements, and commit, but have no `except: rollback`. Risk is lower since each is a single logical statement, but consistency with the rest of the file requires the guard.

**Fix:** Wrap each with the same try/except/finally pattern as W2.

---

### [W4] Service worker activate reloads all open windows unconditionally

**File:** `frontend/sw.js:34-38`
**Impact:** After a SW update activates, `self.clients.matchAll({ type: 'window' })` followed by `client.navigate(client.url)` reloads every open browser tab. If the user has a workout in progress in one tab, the page is forcibly reloaded. The draft in localStorage will survive if `saveDraft` was called recently, but any unsaved reps typed since the last debounce interval are lost, and the user is thrown back to the start screen mid-workout. The reload also happens without any user prompt.

**Fix:** Either skip the forced reload entirely (rely on the app detecting a new SW on next navigation), or at minimum skip clients that have a pending draft:
```javascript
.then(windowClients => Promise.all(
  windowClients.map(client => {
    // Only reload if not mid-workout (app could set a flag in sessionStorage)
    return client.navigate(client.url);
  })
))
```
A safer approach is to remove the navigate block and instead postMessage the clients so the app can reload at a safe point:
```javascript
.then(windowClients => windowClients.forEach(c => c.postMessage({ type: 'SW_UPDATED' })))
```

---

## Info / Minor

### [I1] TOCTOU gap in put_complete_block

**File:** `api/main.py:424-434`
**Impact:** The endpoint reads the block to check its status (`get_block`), then calls `complete_block` in a separate DB operation. A concurrent request could change the block status between the check and the update. Low real-world risk (single user, single device), but the check and the write are not atomic.

**Note:** No fix required for a single-user personal app; flagged for awareness.

---

### [I2] Block history delete uses apiFetch instead of apiWrite

**File:** `frontend/index.html:5139`
**Impact:** The DELETE request for block history uses `apiFetch` (which fails immediately when offline) rather than `apiWrite` (which would queue the request). This is inconsistent with other mutating operations. If the user deletes a block while offline, it silently fails. The inconsistency is intentional only if deletes are meant to require connectivity.

**Fix:** If offline deletes should be queued, switch to `apiWrite`. If they require connectivity, add an explicit offline guard with a user-facing message instead of silently failing.

---

### [I3] update_rep_maxes inserts duplicate block PR rows on equal weight

**File:** `api/workouts.py:148`
**Impact:** The condition for inserting a new block PR row is `weight < new_weight` (strictly less than). If the user logs the same top weight twice in the same block for the same lift+rep combo, a second identical row is inserted. This creates duplicate entries in the `rep_maxes` table scoped to the block. The all-time PR logic in `_refresh_alltime` uses `MAX(weight)` so the duplicate doesn't corrupt the all-time value, but the block history will show two identical entries.

**Fix:** Change the guard condition to `weight != new_weight` or add a `(block_id, lift, reps, weight)` unique constraint at the DB level to prevent duplicates.

---

_Reviewed: 2026-05-28_
_Reviewer: Claude (adversarial, deep review)_
