---
created: 2026-05-20T13:23:56.000Z
title: Make all Settings sections collapsible, start collapsed
area: ui
files:
  - frontend/index.html
---

## Problem

Settings screen sections are always expanded on entry. As Settings grows (especially with the planned migration of block controls from View Progress), the screen becomes visually overwhelming. Users land on a long wall of inputs and buttons with no visual hierarchy.

## Solution

1. Wrap each Settings section in a `<details>`/`<summary>` (or equivalent collapsible) element
2. All sections start **closed** (`open` attribute absent) when the settings screen is shown
3. User can expand individual sections as needed
4. Sections to collapse: Training Maxes, Program Info, any upcoming "Active Block" section, Danger Zone

### Notes
- Consistent with existing collapsible pattern already used in Edit Exercises (`#edit-exercises-details`) on View Progress
- Consider whether to persist open/closed state in localStorage, or always reset to collapsed on screen entry (simpler; reset on entry is the specified behavior)
- If the View Progress → Settings refactor lands first (see [[view-progress-read-only-settings-refactor]]), the new sections migrated in should also start collapsed
