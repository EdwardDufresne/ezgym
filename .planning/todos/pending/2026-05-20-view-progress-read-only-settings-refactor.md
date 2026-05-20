---
created: 2026-05-20T00:00:00.000Z
title: Refactor View Progress to read-only — move Edit Exercises + block controls to Settings
area: ui
files:
  - frontend/index.html
---

## Problem

The View Progress screen currently mixes two concerns: **viewing** workout history/state and **editing** block configuration. This violates the principle of least surprise — a "progress" screen should show data, not expose configuration controls.

Currently in View Progress:
- Edit Exercises collapsible (`#edit-exercises-details`)
- Manage this block section (`#manage-block-details`) — contains restart block, advance week, end program

These are configuration/action controls and belong in Settings, not in a progress viewer.

## Solution

Move all edit/configuration actions out of View Progress into the Settings screen:

1. **Edit Exercises** (`renderEditExercisesSection`) → Settings, under a "Current Block" or "Active Block" section
2. **Restart Block** → Settings
3. **Advance Week** (if exposed in UI) → Settings
4. **End Program / Restart Program** → Settings

View Progress becomes a pure read-only viewer:
- Displays current week, current TMs, workout history log
- No buttons that mutate state or configuration
- Remove `#manage-block-section` from the view-progress screen entirely

Settings screen gains a new "Active Block" or "Block Configuration" collapsible group containing all the above actions, only visible when a block is active (`appState.block` is not null).

### Implementation notes
- `showBlockSummary()` is the entry point for View Progress — strip all mutation calls from it
- `renderEditExercisesSection()` needs to be wired into the Settings render path instead
- The manage-block-details HTML (`#manage-block-section`) should either move into the settings HTML section or be dynamically injected into settings by `showSettings()` when a block is active
- Settings currently shows block-specific fields (TM inputs) only when a block exists — same pattern applies here
