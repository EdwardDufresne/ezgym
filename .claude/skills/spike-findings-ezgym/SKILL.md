---
name: spike-findings-ezgym
description: Implementation blueprint from spike experiments for ezgym (JT2.0 Tracker). Requirements, proven patterns, and verified knowledge for building T1 work-up flow, block restart, week advancement, workout set management, and clearable exercise slots. Auto-loaded during implementation work.
---

<context>
## Project: ezgym (JT2.0 Tracker)

A garage-gym strength training tracker for the JT 2.0 barbell program — 12-week blocks with automatic periodization, real-time drop-set calculation, and offline-first data resilience. Vanilla JS SPA frontend + FastAPI + SQLite backend.

Five feature areas spiked: T1 work-up flow redesign, block restart with updated TMs, weekly prescription advance with UX prompt, dynamic set management, and clearable exercise slots.

Spike sessions wrapped: 2026-05-18 (spikes 001–005), 2026-05-18 (spikes 001-work-up, 002-corrections, 003-drop-linkage), 2026-05-21 (spike 007-clear-exercise-slot)

## Implementation Status

| Feature Area | Status | Notes |
|---|---|---|
| Block Restart Flow | ✓ IMPLEMENTED | Settings → Danger Zone live |
| Advance Week Auto-Modal | ✓ IMPLEMENTED | Auto-dialog after day 4 live |
| Workout Set Management | ✓ IMPLEMENTED | Add-set button live |
| T1 Work-Up Flow | ✓ IMPLEMENTED | workUpSets + star toggle live; week 6 find_rm→None fixed |
| Clear Exercise Slot | ○ PENDING | 5-change plan validated; references/clear-exercise-slot.md |
</context>

<requirements>
## Requirements (Non-Negotiable)

### T1 Work-Up Flow (PENDING implementation)
- Single "Work Up to NRM" section replaces the old Warm-Up + RM Attempt sections
- Fully free-form: no pre-filled warmup rows; user adds sets manually
- Star (★) toggle per row identifies the RM attempt — explicit, not auto-detected
- Delete requires a centered confirmation modal (not bottom sheet)
- Week 6: suppress all T1 and T2a sections (pure T3 rest week) — fix find_rm=None in T1_TABLE
- Week 12: show work-up section with "1RM TEST" pill; no drop section
- set_type 'work_up' for non-starred rows; 'rm_attempt' for starred row

### Block Restart (IMPLEMENTED)
- Must pre-populate restart form with current TMs (never a blank form)
- Must not be easily accidentally triggered — Settings → Danger Zone entry point
- Backend restart_block() requires explicit TMs; no silent copy fallback
- apiFetch() (not apiWrite()) — restart is offline-unsafe

### Advance Week (IMPLEMENTED)
- Auto-dialog after 4th workout saved; next-week T1/T2a preview shown before confirm
- Force path via Manage Block button always available (?force=true)
- PR modal chains before advance dialog when both fire same save

### Workout Set Management (IMPLEMENTED)
- Pre-fill new row from last set's weight/reps
- Does NOT apply to Warmup or RM sections
- T3 scoped per sub-block (T3a/T3b independent add buttons)

### Clear Exercise Slot (PENDING)
- Optional slots (T2b, T3A, T3B, T3C) must be clearable via "— none —" in Edit Exercises
- T1 and T2a are required — no "— none —" option for these tiers
- Blank `""` written to DB; prescription must return `skip: True` for that section
- T3A and T3B must be independently suppressible; hide outer section-t3 only when both are skipped
- No backend model changes needed — `ExerciseUpdate` already handles empty string correctly
</requirements>

<findings_index>
## Feature Areas

| Area | Reference | Status | Key Finding |
|------|-----------|--------|-------------|
| T1 Work-Up Flow | references/t1-work-up-flow.md | ✓ BUILT | Star toggle for RM ID; week 6 find_rm→None; set_type 'work_up' |
| Block Restart Flow | references/block-restart-flow.md | ✓ BUILT | Settings → Danger Zone; 8-field BlockRestart model; apiFetch |
| Advance Week | references/advance-week.md | ✓ BUILT | Auto-modal after day 4; client-side T1/T2a preview; ?force=true |
| Workout Set Management | references/workout-set-management.md | ✓ BUILT | insertBefore pattern; scoped per T3 sub-block |
| Clear Exercise Slot | references/clear-exercise-slot.md | ○ PENDING | "— none —" option + save guard fix + prescription skip-or-set for T2b/T3A/T3B |

## Source Files

Original spike source files preserved in `sources/` for full reference.
- `sources/001-work-up-rm-ux/` — interactive demo (demo.html)
- `sources/002-program-table-corrections/` — audit script
- `sources/003-drop-weight-rm-linkage/` — verify script
- `sources/001-restart-screen-ux/` — prototype
- `sources/002-restart-with-new-tms/` — README (full implementation details)
- `sources/003-add-set-row/` — prototype
- `sources/004-advance-week-auto-modal/` — prototype
- `sources/005-force-advance-api/` — README (backend change details)
- `sources/007-clear-exercise-slot/` — demo.html (interactive UX) + verify.py (8-test data-flow verification)
</findings_index>

<metadata>
## Processed Spikes

- 001-restart-screen-ux
- 002-restart-with-new-tms
- 003-add-set-row
- 004-advance-week-auto-modal
- 005-force-advance-api
- 001-work-up-rm-ux
- 002-program-table-corrections
- 003-drop-weight-rm-linkage
- 007-clear-exercise-slot
</metadata>
