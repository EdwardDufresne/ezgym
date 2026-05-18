---
spike: "004"
name: advance-week-auto-modal
type: standard
validates: "Given all 4 workouts of a week are logged, when the user returns to the home screen, then an advance-week dialog auto-appears with a next-week RM/rep preview — and the same dialog is reachable anytime via Manage Block"
verdict: VALIDATED
related: ["005-force-advance-api"]
tags: [ux, dialog, week-advance, workout, prescription]
---

# Spike 004: Advance Week Auto-Modal

## What This Validates

Given all 4 workouts of a week are logged, when the 4th is saved and the user returns home, then a `<dialog>` auto-appears asking to advance to the next week — showing the next week's T1 RM target and T2a reps/sets/pct as a preview before the user commits.

Additionally: the same dialog is reachable at any time via the "Advance week" button in the "Manage this block" collapsible, with a warning shown when fewer than 4 days are logged (force path).

## Research

No external dependencies — this is pure frontend UX. Key decisions:

- **`<dialog>` element with `showModal()`** — already the established pattern in this codebase (see CONVENTIONS.md: confirm dialogs use `<dialog>` element).
- **Trigger point**: After `handleCompleteWorkout()` saves successfully and `result.completed_days.length === 4`, show advance dialog instead of (or after) the PR modal.
- **Next-week preview data**: T1 RM target and T2a reps/pct come from the static prescription tables — pure program constants, no additional API call needed. The values for any week are deterministic.
- **Force path**: Backend `advance_week` currently requires 4 days. Spike 005 adds `?force=true` to bypass. The "Manage Block" advance button always uses force=true.

## How to Run

```
cd .planning/spikes/004-advance-week-auto-modal
python3 -m http.server 8099
```

Open http://localhost:8099/prototype.html

## What to Expect

1. Home screen renders with 4 day buttons and the "Manage this block" collapsible.
2. Click day buttons to mark them complete (green ✓ appears).
3. When the 4th day is clicked, the advance dialog auto-appears after a brief delay (simulating save + return-to-home timing).
4. Dialog shows: current week badge, next week number, T1 RM target (highlighted), T2a rep/set/pct info.
5. "Advance to Week N" confirms and updates the display; "Not yet" dismisses.
6. Expand "Manage this block" → click "Advance week" at any time — same dialog opens. If fewer than 4 days done, a warning note is shown above the preview.
7. Changing the "Simulate week" dropdown updates the week display and resets days — lets you preview all 12 weeks.

## Investigation Trail

### Iteration 1 — Initial build

Built the standalone prototype with:
- Day buttons that toggle complete state
- Auto-open dialog after 4th day (300ms delay to simulate save)
- Next-week preview showing T1 find_rm and T2a reps × sets @ pct%
- Force path via Manage Block "Advance week" button
- Week selector to simulate any week 1–11

Key observation: the dialog content for rest weeks (6, 12) needs special handling — T1 becomes the 1RM test, T2a is "Rest week". The prototype handles this.

Week 11 → advance dialog correctly shows "Block complete" state when nextWeek = 12 (rest week) vs. 13 (beyond block).

The "Not yet" button needs to show the current week number as reassurance ("Stay on Week 3"), not just "Cancel".

### Design decisions observed in prototype

- The next-week preview card gives exactly the right info: "what will week N+1 demand?" before committing to advance.
- Force path warning ("Not all days are logged") is unobtrusive but present — doesn't block the action, just informs.
- The dialog's back-drop click to dismiss works naturally.

## Results

VALIDATED ✓ — Auto-modal after 4th day works naturally, matching the existing PR modal flow. Force path via Manage Block button confirmed. Next-week T1/T2a preview gives the right amount of context without overwhelming. Dialog placement and wording approved by user.
