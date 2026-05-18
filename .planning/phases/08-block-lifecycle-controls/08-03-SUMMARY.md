---
phase: 08-block-lifecycle-controls
plan: "03"
subsystem: ui
tags: [vanilla-js, dom, factory-function, css]

# Dependency graph
requires:
  - phase: 08-block-lifecycle-controls
    provides: 08-01 (restart screen, advance-week dialog) and 08-02 (section markup foundation)
provides:
  - makeAddSetRow(contentEl, opts) factory function — dashed-border "+ Add set" button that inserts pre-filled set rows
  - btn-add-set CSS class — dashed border, secondary color, hover/focus accent treatment
  - T3 section refactored with t3-subblock containers for independent T3a/T3b add-set scoping
  - Per-section add-set button wired into T1 Drop Sets, T2a, T3a, T3b
affects:
  - handleCompleteWorkout (collects dynamic rows via querySelectorAll — continues to work with t3-subblock structure)
  - saveDraft (called after every add-set click)

# Tech tracking
tech-stack:
  added: []
  patterns:
    - Factory function pattern — makeAddSetRow uses closure over btn element for insertBefore anchoring
    - Scoped container pattern — t3-subblock divs scope querySelectorAll for independent T3a/T3b add zones
    - opts pass-through — factory passes opts directly to makeSetRow (not destructured)

key-files:
  created: []
  modified:
    - frontend/index.html

key-decisions:
  - "D-14: btn-add-set uses dashed border (1px dashed var(--color-border)) to signal an insertion slot"
  - "D-15: makeAddSetRow uses closure over btn for insertBefore — button stays anchored at bottom after each insert"
  - "D-16: T3 refactored into t3aContainer and t3bContainer (.t3-subblock) so each add-set scopes independently"
  - "D-17: New rows get setRows.length + 1 numbering; existing rows are NOT renumbered on insert"
  - "D-18: makeAddSetRow wired to T1 Drop Sets, T2a, T3a, T3b only — Warmup and RM explicitly excluded"

patterns-established:
  - "makeAddSetRow pattern: create button with closure, insertBefore for bottom-anchoring, focus first editable input"
  - "opts pass-through: factory functions accept opts object directly without destructuring so callers control all flags"

requirements-completed:
  - D-14
  - D-15
  - D-16
  - D-17
  - D-18

# Metrics
duration: 15min
completed: 2026-05-18
---

# Phase 8 Plan 03: Add-Set Button Summary

**Per-section dashed "+ Add set" button added to T1 Drop Sets, T2a, T3a, T3b via makeAddSetRow() factory with insertBefore anchoring and scoped t3-subblock containers**

## Performance

- **Duration:** ~15 min
- **Started:** 2026-05-18T21:34:00Z
- **Completed:** 2026-05-18T21:49:46Z
- **Tasks:** 2
- **Files modified:** 1

## Accomplishments

- Added `btn-add-set` CSS class with 1px dashed border, secondary text color, 44px min-height, hover/focus accent treatment (D-14)
- Implemented `makeAddSetRow(contentEl, opts)` factory: querys `.set-row` within `contentEl`, copies last row's weight/reps, creates new row via `makeSetRow`, inserts before button via `insertBefore`, focuses weight input (or reps for Nordic), calls `saveDraft()` (D-15, D-17)
- Refactored `renderT3Section` to wrap T3a rows in `t3aContainer` and T3b rows in `t3bContainer` (both `.t3-subblock`), each with independent `makeAddSetRow` wiring so add-set in T3a never picks up T3b rows (D-16)
- Wired `makeAddSetRow(content, {})` into `renderT2aSection` (before markBtn) and `renderDropSection` (before markBtn); Warmup and RM excluded per D-18

## Task Commits

1. **Task 1: btn-add-set CSS + makeAddSetRow factory** — included in `29c275c`
2. **Task 2: Wire makeAddSetRow into T2a, T3, Drop Sets** — included in `29c275c`

**Single commit per plan spec:** `29c275c` (feat(08-03): add per-section add-set button)

## Files Created/Modified

- `frontend/index.html` — Added btn-add-set CSS, makeAddSetRow() function, T3 subblock containers, wiring in renderT2aSection and renderDropSection

## Decisions Made

- Implemented all five design decisions (D-14 through D-18) exactly as specified in the plan
- The `opts` parameter in `makeAddSetRow` is passed directly (not destructured) matching the plan's explicit note
- T3a and T3b headers remain appended directly to `content` (outside containers) since only the set-row scoping matters for `makeAddSetRow`

## Deviations from Plan

None - plan executed exactly as written.

## Verification Results

```
function makeAddSetRow: 1   ✓ (definition exists once)
.btn-add-set occurrences: 3 ✓ (definition + :hover + :focus — at least 2 required)
makeAddSetRow total: 5      ✓ (definition + T2a + T3a + T3b + drops — at least 5 required)
t3-subblock: 2              ✓ (t3aContainer + t3bContainer)
insertBefore: 1             ✓ (used in makeAddSetRow click handler)
```

Warmup and RM sections confirmed clean — no `makeAddSetRow` references in `renderWarmupSection` or `renderRMSection`.

## Known Stubs

None — no stubs or placeholder data in this plan's changes. All wiring is functional.

## Threat Flags

None — changes are client-side DOM manipulation only; no new network endpoints, auth paths, or trust boundary crossings introduced.

## Issues Encountered

None.

## Next Phase Readiness

- The `makeAddSetRow` factory is available for use by any future section render functions
- `handleCompleteWorkout` collects T3 rows via deep `querySelectorAll('.set-row, .t3-divider')` which traverses into `t3-subblock` containers — no changes needed to the payload collection logic
- Phase 8 plan 03 is the final plan in the phase wave sequence

---
*Phase: 08-block-lifecycle-controls*
*Completed: 2026-05-18*
