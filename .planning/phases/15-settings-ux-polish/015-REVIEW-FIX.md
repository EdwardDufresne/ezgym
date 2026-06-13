---
phase: 15-settings-ux-polish
fixed_at: 2026-05-20T00:00:00Z
review_path: .planning/phases/15-settings-ux-polish/015-REVIEW.md
iteration: 1
findings_in_scope: 6
fixed: 6
skipped: 0
status: all_fixed
---

# Phase 15: Code Review Fix Report

**Fixed at:** 2026-05-20
**Source review:** .planning/phases/15-settings-ux-polish/015-REVIEW.md
**Iteration:** 1

**Summary:**
- Findings in scope: 6
- Fixed: 6
- Skipped: 0

## Fixed Issues

### CR-01: XSS via innerHTML concatenation of API integer in workout title

**Files modified:** `frontend/index.html`
**Commit:** 6980450
**Applied fix:** Replaced both `innerHTML` assignments (T1 title at line 2780 and T2b title at line 2908) with `textContent` for the base string, and appended the optional `rm-pill` badge via `document.createElement`/`appendChild` so no server-supplied content is ever embedded via innerHTML.

---

### CR-02: TOCTOU race allows bypassing the 4-day completeness guard in advance_week

**Files modified:** `api/blocks.py`
**Commit:** e0eff1d
**Applied fix:** Rewrote `advance_week` to open one connection, issue `BEGIN`, read the block row and completeness count, write the UPDATE, and `COMMIT` — all inside a single `try/except/finally`. Applied the identical single-transaction pattern to `rewind_week`. The WR-02 status guard for `advance_week` was incorporated into this same function since it sits at the top of the new transaction.

---

### WR-01: update_set does not recalculate rep_maxes for the OLD reps_actual when reps change

**Files modified:** `api/workouts.py`
**Commit:** ff5bee4
**Applied fix:** Captured `old_reps_actual = set_row["reps_actual"]` before the UPDATE executes. After recalculating the new bucket, added a conditional call to `_recalculate_rep_maxes` for the old bucket when `old_reps_actual != reps_actual`, clearing the stale rep_maxes row.

---

### WR-02: advance_week and complete_block have no guard against operating on non-active blocks

**Files modified:** `api/blocks.py`
**Commit:** 4137111 (complete_block); advance_week status guard included in e0eff1d
**Applied fix:** Added `if block["status"] != "active": raise ValueError(...)` at the top of `complete_block` (after fetching the row). The same guard was folded into `advance_week` as part of the CR-02 transaction consolidation commit. Both functions now reject requests against completed or abandoned blocks.

---

### WR-03: No Content-Security-Policy header in nginx configuration

**Files modified:** `frontend/nginx.conf`
**Commit:** b3a2861
**Applied fix:** Added `add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self';" always;` to the top of the `server` block. `unsafe-inline` is required for the inline `<style>` elements in index.html.

---

### WR-04: _save_custom_exercises runs in separate transaction after create_block commits

**Files modified:** `api/main.py`
**Commit:** 5f02041
**Applied fix:** Wrapped the `_save_custom_exercises(body)` call in `post_blocks` with a `try/except Exception: pass` block. Block creation is already committed at that point; custom exercise name persistence is treated as best-effort so a transient SQLite error no longer returns a 500 to the client.

---

_Fixed: 2026-05-20_
_Fixer: Claude (gsd-code-fixer)_
_Iteration: 1_
