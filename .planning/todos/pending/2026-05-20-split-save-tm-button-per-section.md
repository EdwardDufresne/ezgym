---
created: 2026-05-20T13:25:00.000Z
title: Split Save TM button into per-section saves (T1 and T2 each have their own)
area: ui
files:
  - frontend/index.html
---

## Problem

Settings currently has a single "Save TM" button that applies to all training max inputs at once. As T1 TM and T2 TM live in separate sections (and T2 TM will gain its own section once the T2-editable-anytime todo lands), a shared button is confusing — it's unclear what it saves, and it forces the user to scroll up/down to reach it from whichever section they just edited.

## Solution

Replace the single shared Save TM button with **one Save button scoped to each TM section**:

- **T1 TM section** — Save button at the bottom of the T1 TM group; calls the T1 TM update endpoint
- **T2 TM section** — Save button at the bottom of the T2 TM group; calls `PUT /api/v1/blocks/{id}/t2a-tms` (already exists)

Each button only saves the fields in its own section. This removes ambiguity and keeps the action close to the inputs it affects.

### Notes
- Coordinate with [[settings-sections-collapsible-start-collapsed]] — if sections are collapsed by default, the Save button travels with the section's content, which is correct
- Coordinate with [[make-t2-tm-editable-anytime-rename-from-starting-weight]] — T2 Save button should land as part of that work, or in a follow-up immediately after
- Toast messages should be section-specific: "T1 TMs saved" / "T2 TMs saved"
