# Spike Manifest

## Idea

A dedicated screen to restart a training block/cycle with the ability to re-enter training maxes. Currently `POST /blocks/{id}/restart` exists but only copies TMs from the old block — there is no UI entry point and no way to pass new TMs. This spike explores the UX placement, form design, backend extension, and full end-to-end flow.

## Requirements

- Must pre-populate the restart form with current TMs (user edits from a known baseline)
- Must not be easily accidentally triggered (destructive action — abandons current block)
- Must extend the backend restart endpoint to accept optional new TM values
- Must show updated TMs on home screen immediately after restart
- Advance week dialog must auto-appear after the 4th workout of a week is saved (matches existing PR modal flow timing)
- Dialog must show next week's T1 RM target and T2a reps/sets/pct as a preview before confirming
- "Advance week" button must also live in Manage Block collapsible, accessible at any time (force path)
- Force-advance (skip-day case) uses `?force=true` query param on the existing endpoint; UI shows warning text but does not block the action

## Spikes

| # | Name | Type | Validates | Verdict | Tags |
|---|------|------|-----------|---------|------|
| 001 | restart-screen-ux | standard | Given an active block, when user needs to restart, then there's a discoverable entry with a pre-populated TM form that doesn't risk accidental triggering | VALIDATED ✓ | ux, navigation, forms |
| 002 | restart-with-new-tms | standard | Given the restart screen sends new TM values, when processed, then new block at week 1 opens with new TMs, old block abandoned, home screen updated | VALIDATED ✓ | backend, api, integration |
| 003 | add-set-row | standard | Given a workout section with existing sets, when user taps '+ Add set', then a new row appears pre-filled with last set's weight/reps, visually consistent with existing rows | VALIDATED ✓ | ux, workout, sets |
| 004 | advance-week-auto-modal | standard | Given all 4 workouts of a week are logged, when returning to home, then an advance-week dialog auto-appears with next-week RM/rep preview; same dialog reachable anytime via Manage Block | VALIDATED ✓ | ux, dialog, week-advance, prescription |
| 005 | force-advance-api | standard | Given <4 days logged, when PUT /advance-week?force=true is called, then week advances without the completeness guard | VALIDATED ✓ | backend, api, week-advance, force |
