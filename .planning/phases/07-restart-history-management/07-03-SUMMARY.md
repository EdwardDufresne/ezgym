---
phase: 07-restart-history-management
plan: "03"
subsystem: frontend
tags: [vanilla-js, index.html, workout-detail, confirm-dialog, block-history]

# Dependency graph
requires:
  - phase: 07-restart-history-management
    plan: "02"
    provides: GET /api/v1/workouts/{id}/sets, PUT/DELETE /api/v1/sets/{type}/{id}, DELETE /api/v1/workouts/{id}
provides:
  - #view-workout-detail — new screen reachable from Block History
  - #modal-confirm-action — reusable confirmation dialog (consumed by Plan 04)
  - showConfirmDialog({ title, body, confirmLabel, isDestructive, onConfirm }) — uses btn.onclick (not addEventListener) to prevent stale handler stacking
  - openWorkoutDetail(workoutId) — fetches /api/v1/workouts/{id}/sets, renders set list with inline edit (T1/T2a) and confirmed delete (all types), Delete Workout button
  - openBlockHistory() restructured — per-workout cards grouped by block, status-based filter, Abandoned badge
  - apiWrite null body guard — body: body !== null && body !== undefined ? JSON.stringify(body) : undefined
  - GET /api/v1/blocks/{id}/workouts — small backend addition needed for workout listing in block history (deviation)
  - btn-workout-detail-back → showView('block-history')
affects: [07-04]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "btn.onclick property assignment (not addEventListener) for reusable dialog confirm button — prevents stale handler stacking on re-open"
    - "Per-workout card grouping in block history: for...of loop with async apiFetch per block, workout cards inside each group"
    - "Inline edit: single-edit-at-a-time enforcement via currentEditRow closure; revert() function removes edit DOM nodes"
    - "apiWrite null guard: body !== null && body !== undefined ? JSON.stringify(body) : undefined"

key-files:
  created: []
  modified:
    - frontend/index.html
    - api/main.py

key-decisions:
  - "Block history restructured to show per-workout cards (not block cards) — matches D-07/D-16: 'Block History → tap a workout day entry → Workout Detail'. Block cards are now non-clickable group headers."
  - "Added GET /api/v1/blocks/{id}/workouts to backend — plan said files_modified: [frontend/index.html] only, but there was no endpoint to fetch workouts for a block; added as minimal deviation to make the feature implementable"
  - "openBlockHistory uses for...of + await (sequential) instead of forEach — needed because apiFetch is async (N blocks = N sequential fetch calls, bounded and acceptable for single-user app)"
  - "showConfirmDialog stores body ID as modal-confirm-body-text (per PATTERNS.md) — distinct from existing modal-confirm-body in modal-confirm-day dialog"

patterns-established:
  - "Reusable modal dialog pattern: single <dialog>, dynamic text/button class set before showModal(); btn.onclick replaces handler each open"
  - "Workout detail view pattern: mirrors #view-block-history structure exactly"

requirements-completed: [D-06, D-07, D-08, D-09, D-10, D-16]

# Metrics
duration: ~15min
completed: 2026-05-18
---

# Phase 7 Plan 03: Workout Detail Frontend View

**Workout Detail view, reusable confirm dialog, restructured Block History with per-workout navigation and Abandoned badge — all within frontend/index.html. Backend deviation: added GET /api/v1/blocks/{id}/workouts.**

## Accomplishments
- Added `#view-workout-detail` HTML div (mirrors `#view-block-history` structure per PATTERNS.md)
- Added `#modal-confirm-action` reusable dialog with dynamic title/body/confirm-label/button-class
- Added `'workout-detail'` to VIEWS array
- Added chevron CSS for `#manage-block-details` (Plan 04 prereq, per PATTERNS.md)
- Added `showConfirmDialog({ title, body, confirmLabel, isDestructive, onConfirm })` — uses `btn.onclick` property assignment (not addEventListener) to prevent stale handler stacking (Pitfall 7)
- Wired `btn-workout-detail-back` → `showView('block-history')`
- Added `openWorkoutDetail(workoutId)`: fetches `/api/v1/workouts/{id}/sets`, renders set rows with inline edit (T1/T2a only) and delete-with-confirm (all types), empty state, Delete Workout button
- Fixed `apiWrite` null body guard: `body !== null && body !== undefined ? JSON.stringify(body) : undefined`
- Restructured `openBlockHistory`: status-based filter (`completed || abandoned`), per-workout cards grouped by block header, Abandoned badge via `.badge-alltime`, click → `openWorkoutDetail()`
- Added `GET /api/v1/blocks/{id}/workouts` to `api/main.py` (deviation — required for per-workout listing)

## Task Commits
1. **Plans 03 + 04 combined** — `65c6fe8` (feat)

## Files Created/Modified
- `frontend/index.html` — All Plan 03 frontend changes
- `api/main.py` — Added `GET /api/v1/blocks/{id}/workouts` endpoint

## Deviations from Plan
**1. [Backend addition] Added GET /api/v1/blocks/{id}/workouts**
- **Reason:** Plan said `files_modified: [frontend/index.html]` only. But D-07/D-16 require block history to show per-workout cards. There was no endpoint to fetch workouts for a block. Without this endpoint, openBlockHistory cannot list individual workout entries.
- **Fix:** Added minimal endpoint to main.py (SELECT id, week, day, lift, logged_at FROM workouts WHERE block_id = ? ORDER BY id DESC).
- **Impact:** Zero scope creep — no new functionality beyond what Plan 03 required. All 67 tests pass.

## Self-Check
- [x] #view-workout-detail exists — verified via grep
- [x] #modal-confirm-action exists — verified via grep
- [x] VIEWS includes 'workout-detail' — verified via grep
- [x] showConfirmDialog uses btn.onclick — verified via grep (line 3640)
- [x] openWorkoutDetail fetches /api/v1/workouts/{id}/sets — verified
- [x] T3 sets: delete only (no edit) — type === 't1' || type === 't2a' guard at line 3705
- [x] Block history filter uses status === 'completed' || status === 'abandoned' — verified via grep
- [x] Abandoned badge on group header — verified
- [x] apiWrite null guard added — verified (line 1781)
- [x] All 67 backend tests pass — confirmed

## Self-Check: PASSED

---
*Phase: 07-restart-history-management*
*Completed: 2026-05-18*
