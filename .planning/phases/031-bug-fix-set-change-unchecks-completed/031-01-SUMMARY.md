---
plan: "031-01"
phase: "031-bug-fix-set-change-unchecks-completed"
status: complete
completed: 2026-06-02
---

# Summary: Persist Work-Up Set Completion State

## What Was Built

Fixed the bug where adding/removing a T1 work-up set (or clicking the star ★ button) silently unchecked all previously completed set checkmarks.

## Root Cause

`renderWorkUpSection` calls `content.innerHTML = ''` and rebuilds all rows from the `workUpSets` module-level array. The array only stored `{ weight, reps, isRM }` — completion state (`set-row--complete` CSS class) lived only in the DOM. Every re-render discarded it.

## Fix

4 targeted edits to `frontend/app.js`:

1. **Line 1048** — `workUpSets` init now includes `completed: false`
2. **Line 1247** — `makeWorkUpRow` applies `set-row--complete` class when `set.completed` is true
3. **Line 1290** — `completeBtn` click handler writes `workUpSets[idx].completed = !workUpSets[idx].completed`
4. **Line 1369** — `workUpSets.push` includes `completed: false` for new sets

## Key Files

- `frontend/app.js` — the only file changed

## Self-Check: PASSED

- grep confirms all 4 edits present at correct lines
- Completion state now stored in `workUpSets` data, not just DOM
- Re-render restores state from array — checkmarks survive add/remove/star actions
- New sets initialize with `completed: false` — no stale state
