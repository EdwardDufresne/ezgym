---
name: spike-findings-ezgym
description: Implementation blueprint from spike experiments for ezgym (JT2.0 Tracker). Requirements, proven patterns, and verified knowledge for building block restart, week advancement, and workout set management. Auto-loaded during implementation work.
---

<context>
## Project: ezgym (JT2.0 Tracker)

A garage-gym strength training tracker for the JT 2.0 barbell program — 12-week blocks with automatic periodization, real-time drop-set calculation, and offline-first data resilience. Vanilla JS SPA frontend + FastAPI + SQLite backend. The spikes explored three feature areas: restarting a block with updated training maxes, advancing the weekly prescription with a UX prompt and force-bypass for skip-day scenarios, and dynamically adding extra sets within a workout section.

Spike sessions wrapped: 2026-05-18
</context>

<requirements>
## Requirements (Non-Negotiable)

These design decisions emerged from spike exploration and user confirmation. Every implementation must honor them.

### Block Restart
- Must pre-populate the restart form with current TMs (user edits from a known baseline)
- Must not be easily accidentally triggered (destructive action — abandons current block)
- Must extend the backend restart endpoint to accept explicit new TM values (no silent copy fallback)
- Must show updated TMs on home screen immediately after restart
- T2a weights must also be editable on the restart screen

### Advance Week
- Advance week dialog must auto-appear after the 4th workout of a week is saved (matches existing PR modal flow timing)
- Dialog must show next week's T1 RM target and T2a reps/sets/pct as a preview before confirming
- "Advance week" button must also live in Manage Block collapsible, accessible at any time (force path)
- Force-advance (skip-day case) uses `?force=true` query param; UI shows warning text but does not block

### Workout Set Management
- New row must be pre-filled with last set's weight and reps
- Must NOT apply to Warmup or RM sections
</requirements>

<findings_index>
## Feature Areas

| Area | Reference | Key Finding |
|------|-----------|-------------|
| Block Restart Flow | references/block-restart-flow.md | Settings → Danger Zone entry; 8-field BlockRestart model; apiFetch (not apiWrite) |
| Advance Week | references/advance-week.md | Auto-modal after day 4; client-side T1/T2a preview (no API call); ?force=true for skip days |
| Workout Set Management | references/workout-set-management.md | VALIDATED — insertBefore pattern validated, scoped per T3 sub-block |

## Source Files

Original spike source files preserved in `sources/` for full reference:
- `sources/001-restart-screen-ux/` — prototype + README
- `sources/002-restart-with-new-tms/` — README (full implementation details)
- `sources/003-add-set-row/` — prototype + README
- `sources/004-advance-week-auto-modal/` — prototype + README
- `sources/005-force-advance-api/` — README (backend change details)
</findings_index>

<metadata>
## Processed Spikes

- 001-restart-screen-ux
- 002-restart-with-new-tms
- 003-add-set-row
- 004-advance-week-auto-modal
- 005-force-advance-api
</metadata>
