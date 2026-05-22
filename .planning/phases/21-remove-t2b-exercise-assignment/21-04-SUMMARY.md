---
phase: 21-remove-t2b-exercise-assignment
plan: "04"
subsystem: frontend
tags: [t3, skip-flags, exercise-slot, partial-render]
dependency_graph:
  requires: [21-03]
  provides: [frontend-t3-skip-rendering]
  affects: [frontend/index.html]
tech_stack:
  added: []
  patterns: [skip-flag-guard, partial-section-render]
key_files:
  created: []
  modified:
    - frontend/index.html
decisions:
  - "T3B divider suppressed when T3A is skipped — avoids orphaned '— T3B —' label in partial-T3 render"
metrics:
  duration: "< 5 minutes"
  completed: "2026-05-22"
  tasks_completed: 1
  files_modified: 1
---

# Phase 21 Plan 04: renderT3Section Skip-Flag Handling Summary

## One-liner

Added `t3aSkipped`/`t3bSkipped` guards to `renderT3Section` so cleared T3A or T3B slots are suppressed; outer render guard updated to admit single-sub-section T3 workouts via `bothT3Skipped` predicate.

## What Was Built

Two targeted changes to `frontend/index.html`:

1. **`renderT3Section` skip-flag handling** — After resetting `#section-t3 .section-content`, the function now derives `t3aSkipped = !t3.t3a || t3.t3a.skip` and `t3bSkipped = !t3.t3b || t3.t3b.skip`. If both are skipped, `#section-t3` is hidden and the function returns early. Otherwise the wrapper is shown, and each sub-section is rendered only if its skip flag is false. The T3B divider (`— T3B —`) is also guarded so it only renders when T3A is also present — preventing an orphaned label in partial-T3 layouts.

2. **Outer render guard update** — The old guard `prescription.t3a && prescription.t3a.exercise && !isT3Rest` blocked T3 entirely when T3A was cleared (since `exercise` is absent when `skip: true`). Replaced with `const bothT3Skipped = prescription.t3a?.skip && prescription.t3b?.skip` followed by `if ((prescription.t3a || prescription.t3b) && !isT3Rest && !bothT3Skipped)` — correctly passes through workouts where only one sub-section is active.

## Tasks Completed

| Task | Description | Commit |
|------|-------------|--------|
| 1 | Add T3A/T3B skip-flag handling to renderT3Section | (see below) |

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing functionality] T3B divider also guarded**
- **Found during:** Task 1
- **Issue:** The plan spec said to guard the T3A and T3B sub-section render blocks with skip checks, but did not explicitly address the `— T3B —` divider which lives between them. Rendering the divider when T3A is skipped would produce an orphaned label above T3B.
- **Fix:** Wrapped the divider creation in `if (!t3aSkipped)` inside the `if (!t3bSkipped)` block, so the divider only renders when both sub-sections are present.
- **Files modified:** frontend/index.html

## Known Stubs

None.

## Threat Flags

None — no new network endpoints, auth paths, or schema changes introduced.

## Self-Check: PASSED

- `frontend/index.html` modified: confirmed
- `t3aSkipped`, `t3bSkipped`, `bothT3Skipped` present: confirmed (grep output verified)
- `bothT3Skipped` appears 2+ times: confirmed (count=2)
- Old guard `prescription.t3a.exercise` removed: confirmed
