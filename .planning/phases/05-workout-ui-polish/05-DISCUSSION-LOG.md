# Phase 5: Workout UI Polish - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-05-17
**Phase:** 05-workout-ui-polish
**Areas discussed:** Auto-start timer, T3 timer removal gap, Resequencing scope, Delete button appearance

---

## Auto-start timer

| Option | Description | Selected |
|--------|-------------|----------|
| Any delete-then-submit pattern | Auto-start fires after any set row is logged across all sections | ✓ |
| T3 only | Auto-start fires only in the T3 section | |
| Section complete | Auto-start fires when a full section is marked complete | |

**User's choice:** All sections — but trigger is a new per-set complete button, not an existing event.

**Notes:** User introduced a new UI element: a per-set checkbox/checkmark icon added to each set row. Tapping it marks the set visually complete (dimmed, not locked) and fires the FAB auto-start if the setting is on. Timer restarts if already running. Set row layout becomes `[Weight] [Reps] [RPE] [✓] [Delete]`.

---

| Option | Description | Selected |
|--------|-------------|----------|
| Entering reps in any set row | Timer starts on blur/change in reps field | |
| Adding a set row (+ button) | Timer starts when user taps Add Set | |
| Marking a section complete | Timer starts once per section complete | |
| Per-set complete button (Other) | New checkbox icon per row — explicit set completion | ✓ |

**User's choice:** Per-set explicit complete button (free-text response)

---

| Option | Description | Selected |
|--------|-------------|----------|
| Visual only + timer | Marks row done visually + starts timer; row stays editable | ✓ |
| Visual + locks the row | Locks fields read-only on complete | |
| Visual + timer + auto-scroll | Same as visual + timer, plus auto-scroll to next set | |

**User's choice:** Visual only + timer

---

| Option | Description | Selected |
|--------|-------------|----------|
| Restart it | Timer resets and restarts even if already running | ✓ |
| Ignore (let it run) | Don't interrupt a running timer | |
| You decide | Either is fine | |

**User's choice:** Restart it — each set completion resets the clock.

---

## T3 timer removal gap

| Option | Description | Selected |
|--------|-------------|----------|
| Nothing extra — per-set complete auto-starts it | The new complete button covers the behavioral gap | ✓ |
| One-time tooltip/hint on first T3 open | Brief dismissible hint pointing to FAB | |
| FAB pulse/highlight when T3 is active | Animated ring on FAB while T3 is expanded | |

**User's choice:** Nothing extra — the per-set auto-start handles it.

---

## Resequencing scope

| Option | Description | Selected |
|--------|-------------|----------|
| Yes — API payload renumbers too | set_number reflects final sequential order in the payload | ✓ |
| No — display-only renaming | Visual relabeling only; API keeps original indices | |
| You decide | Either approach works | |

**User's choice:** API payload renumbers too — clean 1-indexed data submitted.

---

| Option | Description | Selected |
|--------|-------------|----------|
| All sections (T1, T2a, T3) | Consistent resequencing everywhere a delete exists | ✓ |
| T3 only | Only T3 needs it; T1/T2 have fixed prescription counts | |
| You decide | Apply where technically appropriate | |

**User's choice:** All sections.

---

## Delete button appearance

| Option | Description | Selected |
|--------|-------------|----------|
| Red ✕ always | Existing ✕ character, red styling at all times | ✓ |
| Red ✕ only on hover/tap | Grey normally, turns red on interaction | |
| You decide | Consistent red X, exact shade left to implementer | |

**User's choice:** Red ✕ always visible.

---

| Option | Description | Selected |
|--------|-------------|----------|
| Below 'Show rest timer', default OFF | Grouped with FAB setting; opt-in | ✓ |
| Below 'Show rest timer', default ON | Same placement; opt-out | |
| You decide on placement, default OFF | Implementer chooses placement | |

**User's choice:** Right below "Show rest timer" toggle, default OFF.

---

## Claude's Discretion

- Exact visual treatment for completed set rows (dimmed opacity, checkmark fill style, color)
- Whether the `[✓]` button toggles (un-complete on second tap) or stays completed until delete
- Exact red shade for delete buttons (consistent with existing destructive color in CSS)
- Accessible label for the per-set complete button

## Deferred Ideas

- **UI enhancements from popular workout logging apps** — User mentioned researching features/implementations from apps like Strong, Hevy, etc. New capabilities captured as backlog; not in Phase 5 scope.
