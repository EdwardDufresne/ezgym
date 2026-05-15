# Phase 3: PR Tracking & History — Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in 03-CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-05-15
**Phase:** 3-PR Tracking & History
**Areas discussed:** PR detection placement, Workout screen PR display, Mid-block progress view, PR board sort + depth

---

## PR Detection Placement

| Option | Description | Selected |
|--------|-------------|----------|
| Helper fn, same transaction | Phase 3 adds `_update_rep_maxes()` helper to main.py, called inside POST /workouts transaction. Atomic, testable, clean. | |
| Inline in POST /workouts handler | PR detection logic written directly in the handler body. Simpler but harder to test in isolation. | |
| Let Claude decide | Planner picks based on what's cleanest for the codebase at the time. | ✓ |

**User's choice:** Let Claude decide
**Notes:** Recommendation in CONTEXT.md is `_update_rep_maxes()` helper function called within the same transaction — atomic and testable without bloating the handler.

---

## Workout Screen PR Display

| Option | Description | Selected |
|--------|-------------|----------|
| Phase 3 edits index.html directly | Phase 3 adds the PR display elements to the RM section and wires them to the prescription API response. No stub coordination needed. | ✓ |
| Phase 2 scaffolded stubs, Phase 3 fills them | Requires Phase 2 to have left hidden placeholder elements. Adds coordination overhead between phases. | |
| Let Claude decide | Planner picks based on what Phase 2 actually built. | |

**User's choice:** Phase 3 edits index.html directly
**Notes:** Clean decision — no cross-phase stub coordination needed. Phase 3 adds the all-time PR reference and Block 1 target-to-beat elements directly to the T1 RM section of the workout screen.

---

## Mid-Block Progress View

| Option | Description | Selected |
|--------|-------------|----------|
| Completed blocks only | Block summary only shown at completion and from block history afterward. Matches spec exactly. | |
| Current block always viewable | Block summary screen works for both completed and in-progress blocks. Shows data so far. | ✓ |
| Block history only, no mid-block | Same as completed-only with no shortcut from home screen. | |

**User's choice:** Current block always viewable
**Notes:** Follow-up on navigation: user chose a **separate "View progress" button** on the home screen (as opposed to tapping the block/week label or routing via block history list). This extends UI-01 — home screen now has three navigation actions: "View PRs", "Block history", "View progress".

---

## PR Board Sort + Depth

| Option | Description | Selected |
|--------|-------------|----------|
| Static table, best per rep target | One row per rep target, sorted ascending. Shows current all-time best only. Matches requirements exactly. | ✓ |
| Static table + drill into PR history | Tap a row to see full history for that rep target across blocks. | |
| Interactive column sort | Clickable column headers to re-sort by weight, date, or block. | |

**User's choice:** Static table, best per rep target
**Notes:** Straightforward match to requirements. Eight rows, view-only, no interaction beyond tab switching between lifts.

---

## Claude's Discretion

- **PR update implementation pattern** — User said "Let Claude decide." Recommended approach: `_update_rep_maxes(conn, workout_id)` helper function called within the `POST /workouts` SQLite transaction.

## Deferred Ideas

- PR history drill-down (tap row to see progression over time) → v2 backlog
- T2a/T3 performance PR tracking → out of v1 scope
- Interactive column sort on PR board → not needed for 8 rows
