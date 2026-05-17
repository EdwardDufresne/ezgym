# Phase 7: Restart History Management — Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in 07-CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-05-17
**Phase:** 07-restart-history-management
**Areas discussed:** Restart semantics, Delete & edit scope, PR impact on edit/delete, UI entry points

---

## Restart Semantics

| Option | Description | Selected |
|--------|-------------|----------|
| Reset week counter to 1 (same block) | Existing block_id stays; week counter goes back to 1 | |
| Close it, start a new block | Current block marked abandoned; new block created with same TMs | ✓ |
| You decide | Claude picks based on simplest implementation | |

**User's choice:** Close it, start a new block

---

| Option | Description | Selected |
|--------|-------------|----------|
| Mark 'abandoned', copy TMs exactly | Old block shows as 'abandoned'; new block starts week 1 with same TMs | ✓ |
| Mark 'completed', copy TMs exactly | Old block treated as completed (misleading) | |
| Mark 'abandoned', let me set new TMs | Prompts for TMs like a fresh block | |

**User's choice:** Mark 'abandoned', copy TMs exactly

---

| Option | Description | Selected |
|--------|-------------|----------|
| Block restart only | Just block restart; week/cycle deferred | |
| Block + week restart | Block restart plus week rewind | |
| All three (block + week + cycle) | Block restart, week rewind, and full 12-week cycle restart | ✓ |

**User's choice:** All three in scope

---

| Option | Description | Selected |
|--------|-------------|----------|
| Preserved in history, week counter decrements | Week N workouts stay; current_week decrements | ✓ |
| Week N workouts are deleted | Deletes all workouts for the rewound week | |

**User's choice:** Preserved in history, week counter decrements

---

## Delete & Edit Scope

| Option | Description | Selected |
|--------|-------------|----------|
| Whole workout only | Delete an entire day's log session | |
| Individual sets within a workout | Granular per-set delete | |
| Every point editable/deletable (freeform) | Every set record editable/deletable with confirmation dialog | ✓ |

**User's choice (freeform):** "Every point should be editable/deletable in history with a confirmation dialogue"

---

| Option | Description | Selected |
|--------|-------------|----------|
| Inline edit on history screen | Weight/reps fields editable in-place after tap | ✓ |
| Full 'edit workout' screen | Dedicated edit screen re-presenting the full workout form | |
| Modal per set | Small modal with editable fields | |

**User's choice:** Inline edit on history screen

---

| Option | Description | Selected |
|--------|-------------|----------|
| Add workout detail view (drill-in from block history) | Block history → tap day → workout detail → inline edit/delete per set | ✓ |
| Expand sets inline in block history | Sets expand in-place within the history list | |
| You decide | Claude picks the cleanest pattern | |

**User's choice:** Add workout detail view (drill-in from block history)

---

## PR Impact on Edit/Delete

| Option | Description | Selected |
|--------|-------------|----------|
| Recalculate from remaining history | Re-scan remaining t1_sets to find new all-time best when a workout is deleted | ✓ |
| Delete the PR record too (cascade) | rep_maxes row deleted with the workout | |
| Leave PR as-is (orphaned) | PR record stays with dangling workout_id | |

**User's choice:** Recalculate from remaining history

---

| Option | Description | Selected |
|--------|-------------|----------|
| Yes, recalculate on every edit | Any t1_set weight change triggers PR recalculation for that lift/rep-target | ✓ |
| Only recalculate on delete, not edit | Edits leave PR records as-is | |

**User's choice:** Yes, recalculate on every edit

---

## UI Entry Points

| Option | Description | Selected |
|--------|-------------|----------|
| Block summary screen | Restart/rewind controls on the existing block summary | ✓ |
| Settings screen | Controls grouped in Settings alongside TM editing | |
| Home screen (danger zone section) | Collapsible danger zone on home screen | |

**User's choice:** Block summary screen

---

| Option | Description | Selected |
|--------|-------------|----------|
| Collapsible 'Manage block' section at bottom | Collapsed by default; expands to reveal restart/rewind buttons | ✓ |
| Always-visible buttons in the footer | Buttons alongside 'Start new block' | |
| You decide | Claude picks placement | |

**User's choice:** Collapsible 'Manage block' section at bottom

---

## Claude's Discretion

- API endpoint shape for set edit/delete (e.g., `PUT /api/v1/sets/{type}/{id}`)
- Whether `abandoned` status is an additional column value or a separate boolean on the blocks table
- Workout Detail view set list layout (consistent with existing dark theme / 44px tap targets)
- Confirmation dialog: custom modal (preferred) vs. `browser.confirm()`
- PR recalculation helper factoring (`_recalculate_rep_maxes(conn, lift, reps)`)

## Deferred Ideas

None — discussion stayed within phase scope.
