---
phase: 15-settings-ux-polish
plan: "03"
subsystem: frontend
tags: [settings, collapsible, details, ux, html]
dependency_graph:
  requires: [015-01]
  provides: [settings-collapsible-sections]
  affects: [frontend/index.html]
tech_stack:
  added: []
  patterns: [native-details-summary, triangle-css-marker]
key_files:
  created: []
  modified:
    - frontend/index.html
decisions:
  - settings-details CSS class used (not IDs) so all four sections share one triangle rule set
  - h3 elements removed; heading text promoted into summary elements — avoids duplicate heading rendering
  - No renderSettings() changes needed — it only sets input .value and checkbox state, not open attribute
metrics:
  duration: "5 minutes"
  completed: "2026-05-20T16:47:35Z"
  tasks_completed: 1
  tasks_total: 1
  files_changed: 1
---

# Phase 15 Plan 03: Settings Collapsible Sections Summary

All four Settings sections wrapped in native `<details class="settings-details">` collapsibles with triangle CSS markers; sections start collapsed on every Settings entry with no open-state persistence.

## Tasks Completed

| Task | Name | Commit | Files |
|------|------|--------|-------|
| 1 | Wrap each Settings section in details/summary and add triangle CSS | c3f0827 | frontend/index.html |

## What Was Built

### Task 1 — CSS additions

Added four CSS rules for `.settings-details` immediately after the `#manage-block-details` triangle block (lines 444–447):
- `.settings-details > summary::-webkit-details-marker { display: none; }` — hides native browser marker
- `.settings-details > summary::before { content: '▸ '; }` — closed state triangle
- `.settings-details[open] > summary::before { content: '▾ '; }` — open state triangle
- `.settings-details[open] > summary { margin-bottom: var(--space-sm); }` — spacing when open

### Task 1 — HTML restructuring

All four `.settings-section` elements in `#view-settings` replaced with `<details class="settings-details" style="margin-bottom:var(--space-lg);">` wrappers:

- T1 Training Maxes: `<details id="details-settings-t1" class="settings-details">` wraps warning-banner + 4 tm-field-groups + btn-save-t1-tms
- T2 TM: `<details class="settings-details">` wraps warning-banner + 4 tm-field-groups + btn-save-t2-tms
- Display: `<details class="settings-details">` wraps 2 settings-toggle-rows
- About J&T 2.0: `<details class="settings-details">` wraps 4 paragraphs + source link

For each section: `<h3>` removed; heading text moved into `<summary>` with the same style as the existing `#edit-exercises-details` summary (cursor:pointer, uppercase, semibold, color-text-secondary). The `.settings-section` div is preserved inside each `<details>` as the collapsible content container.

No `open` attribute on any `<details>` element. `renderSettings()` unchanged — it does not affect open state.

## Deviations from Plan

None — plan executed exactly as written.

## Known Stubs

None — pure structural HTML/CSS change; no data wiring involved.

## Threat Flags

None — pure HTML/CSS restructure; no new data flows, network calls, or trust boundaries.

## Self-Check

Files exist:
- frontend/index.html: FOUND (modified)
- .planning/phases/15-settings-ux-polish/015-03-SUMMARY.md: FOUND (this file)

Commits exist:
- c3f0827: FOUND

Verification:
- `grep -c 'class="settings-details"'` → 4 (correct)
- `grep -c 'settings-details\[open\]'` → 2 (correct)
- `grep 'settings-details' | grep -c ' open'` → 0 (correct, no open attribute)
- All 4 headings appear inside `<summary>` elements (confirmed)

## Self-Check: PASSED
