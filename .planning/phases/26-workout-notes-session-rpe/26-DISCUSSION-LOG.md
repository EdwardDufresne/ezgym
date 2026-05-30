# Phase 26: Workout Notes / Session RPE — Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-05-29
**Phase:** 26-workout-notes-session-rpe
**Areas discussed:** Notes display, Orphaned per-set RPE, Session RPE input style

---

## Notes Display

| Option | Description | Selected |
|--------|-------------|----------|
| Block History + Workout Detail | Truncated preview on list card, full text in detail | |
| Workout Detail only | Notes visible only when drilling into a specific workout | ✓ |
| Block History only | Notes inline on history card | |

**User's choice:** Workout Detail only

---

| Option | Description | Selected |
|--------|-------------|----------|
| Below the set list (bottom) | Notes rendered after all set data | |
| Above the set list (top) | Notes first, before the sets | ✓ |
| You decide | Leave to planner | |

**User's choice:** Above the set list (top)

---

| Option | Description | Selected |
|--------|-------------|----------|
| Include in workout list response | Add notes to `GET /api/v1/blocks/{id}/workouts` SELECT | ✓ |
| Load notes on demand | Only return notes from the detail endpoint | |

**User's choice:** Include in workout list response — consistent with `duration_seconds` pattern

---

## Orphaned Per-Set RPE

| Option | Description | Selected |
|--------|-------------|----------|
| Remove them | Delete `.input-rpe` inputs from T2a and T1 rows | ✓ |
| Wire them up | Capture per-set RPE in payload, persist to DB | |
| Leave them (visual only) | Keep as-is, values silently dropped | |

**User's choice:** Remove them — clean slate, no silent-but-useless fields

---

## Session RPE Input Style

| Option | Description | Selected |
|--------|-------------|----------|
| Button row 1–10 | Row of 10 tappable pill buttons, tap to select/deselect | ✓ |
| Text input (type a number) | Plain numeric input | |
| Qualitative labels | Easy / Moderate / Hard / Max | |

**User's choice:** Button row 1–10 — garage gym tap-target UX, matches existing pill patterns

---

| Option | Description | Selected |
|--------|-------------|----------|
| Inside the Notes section | RPE row above textarea, same collapsible | ✓ |
| Its own section before Notes | Dedicated "Session RPE" collapsible | |
| You decide | Leave to planner | |

**User's choice:** Inside the Notes section

---

| Option | Description | Selected |
|--------|-------------|----------|
| INTEGER nullable, 1–10 only | NULL when not set, API validates 1–10 | ✓ |
| INTEGER nullable, no validation | Accept any integer | |
| You decide | Leave to planner | |

**User's choice:** INTEGER nullable, 1–10 only

---

| Option | Description | Selected |
|--------|-------------|----------|
| Workout Detail + Block History card | RPE shown on list card AND in detail | ✓ |
| Workout Detail only | RPE visible only in detail view | |
| You decide | Leave to planner | |

**User's choice:** Workout Detail + Block History card — "RPE 8" next to duration, omit if NULL

---

## Claude's Discretion

- Section header text: "Notes & RPE" vs "Notes" (user chose RPE inside Notes section — either works)
- Exact 1–10 button row layout: sizing, spacing, active state style
- Notes draft restoration implementation detail: where in `restoreWorkoutFromDraft()` to populate the textarea
- DB migration timing/order relative to schema.sql update

## Deferred Ideas

- **Per-set RPE persistence** — wiring per-set RPE to DB; deferred to a future phase if ever wanted
- **RPE trends / analytics** — charting RPE over time; separate analytics phase
