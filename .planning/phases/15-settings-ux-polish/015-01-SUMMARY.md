---
phase: 15-settings-ux-polish
plan: "01"
subsystem: frontend
tags: [settings, t2-tm, ux, forms]
dependency_graph:
  requires: []
  provides: [t2-tm-editable-settings, per-section-save-buttons]
  affects: [frontend/index.html]
tech_stack:
  added: []
  patterns: [apiWrite-offline-queue, putT2aTMs-helper, Object.assign-state-sync]
key_files:
  created: []
  modified:
    - frontend/index.html
decisions:
  - handleSaveT1TMs uses apiWrite directly (T1 TM PUT endpoint); Object.assign updates local state on success
  - handleSaveT2TMs uses putT2aTMs() (returns parsed JSON or null); null = offline-queued = error toast
  - No no-block guard added inside handlers — renderSettings() already guards and settings only reachable via it
metrics:
  duration: "5 minutes"
  completed: "2026-05-20T16:42:15Z"
  tasks_completed: 2
  tasks_total: 2
  files_changed: 1
---

# Phase 15 Plan 01: T2 TM Editable Settings + Per-Section Save Buttons Summary

T2 TM section in Settings converted from read-only display divs to editable inputs with a dedicated Save T2 TM button wired to `putT2aTMs()`; shared Save TM button split into Save T1 TM and Save T2 TM with real API calls and section-specific toast messages.

## Tasks Completed

| Task | Name | Commit | Files |
|------|------|--------|-------|
| 1 | Rename T2 labels + convert T2 section to editable inputs | eecc50a | frontend/index.html |
| 2 | Wire per-section Save buttons and update renderSettings() | 4bb0ed4 | frontend/index.html |

## What Was Built

### Task 1 — HTML restructuring

- Renamed `T2 Starting Weights` → `T2 TM` in block-creation form (`<p class="form-section-title">`)
- Renamed `T2 Starting Weights` heading → `T2 TM` in Settings section
- Renamed `Starting Weight` → `TM` column header in T2 Progression table (View Progress)
- Converted T2 TM section from 4 `<div class="tm-readonly">` elements to 4 `<input type="text" inputmode="decimal">` elements (`settings-t2a-rdl-input`, `settings-t2a-bss-input`, `settings-t2a-db-bench-input`, `settings-t2a-db-ohp-input`)
- Replaced `<p class="rm-reference">Read-only during active block...` with `<p class="warning-banner">Changing T2 TMs mid-block will affect future prescriptions.</p>`
- Removed shared `#btn-save-tms` button
- Added `#btn-save-t1-tms` inside T1 TM section
- Added `#btn-save-t2-tms` inside T2 TM section

### Task 2 — JS wiring

- Updated `renderSettings()`: 4 `.textContent` assignments replaced with `.value` assignments on the new `-input` element IDs
- Added `handleSaveT1TMs`: reads T1 inputs, validates all > 0, calls `apiWrite(PUT /api/v1/blocks/{id}/tms)`, updates `appState.block` via `Object.assign`, shows `T1 TMs saved` toast; button disabled during request
- Added `handleSaveT2TMs`: reads T2 inputs, validates all > 0, calls `putT2aTMs()`, on non-null result calls `Object.assign(appState.block, result)` (no `.json()` call), shows `T2 TMs saved` toast; null result shows error toast; button disabled during request
- Removed `handleSaveTMs` (informational-only stub from Phase 2)
- Replaced `btn-save-tms` event listener with `btn-save-t1-tms` → `handleSaveT1TMs` and `btn-save-t2-tms` → `handleSaveT2TMs`

## Deviations from Plan

None — plan executed exactly as written.

## Threat Mitigations Applied

| Threat ID | Applied |
|-----------|---------|
| T-15-01 | Float parse + > 0 validation in both handlers before any API call |
| T-15-02 | Button disabled during in-flight request, restored in `finally` block |

## Known Stubs

None — T2 TM inputs are fully wired to `putT2aTMs()` which calls `PUT /api/v1/blocks/{id}/t2a-tms`. T1 TM inputs are fully wired to `PUT /api/v1/blocks/{id}/tms`.

## Threat Flags

None — no new network endpoints introduced; existing API endpoints used.

## Self-Check

Files exist:
- frontend/index.html: FOUND (modified)
- .planning/phases/15-settings-ux-polish/015-01-SUMMARY.md: FOUND (this file)

Commits exist:
- eecc50a: FOUND
- 4bb0ed4: FOUND

## Self-Check: PASSED
