---
phase: 21
plan: "02"
subsystem: frontend
tags: [exercise-slots, edit-exercises, optional-slots, save-guard]
dependency_graph:
  requires: []
  provides: ["optional-slot-clearability-frontend"]
  affects: ["frontend/index.html"]
tech_stack:
  added: []
  patterns: ["isOptional slot classification", "REQUIRED_EXERCISE_SLOTS allowlist", "is-none CSS toggle"]
key_files:
  created: []
  modified:
    - frontend/index.html
decisions:
  - "T3C excluded from isOptional — T3C uses NULL absent-state signal; '' suppression path unverified in prescription.py"
  - "REQUIRED_EXERCISE_SLOTS placed alongside EXERCISE_SLOT_LABELS for co-location of exercise-slot constants"
  - "updateNoneStyle change listener added in addition to existing custom-input toggle listener"
metrics:
  duration: "~15 minutes"
  completed: "2026-05-22"
---

# Phase 21 Plan 02: Add "— none —" Option + Save Guard Fix Summary

**One-liner:** Optional T2b/T3A/T3B exercise dropdowns now show "— none —" (grey/italic) and the save guard sends blank values to the API via an explicit REQUIRED_EXERCISE_SLOTS allowlist.

## Tasks Completed

| Task | Name | Commit | Files |
|------|------|--------|-------|
| 1 | Add "— none —" option to optional dropdowns in makeExerciseField | 60695bc | frontend/index.html |
| 2 | Fix the Edit Exercises save guard to send blank optional slots | eac7453 | frontend/index.html |

## What Was Built

### Task 1 — "— none —" option + CSS styling
- Added `isOptional` flag: `slot.startsWith('t2b_') || slot.startsWith('t3a_') || slot.startsWith('t3b_')` (T3C explicitly excluded)
- `effectiveValue` now resolves to `''` for optional slots with no current value (instead of `exercises[0]`)
- Prepended a `<option value="">— none —</option>` to optional selects only, selected when `effectiveValue === ''`
- Added `updateNoneStyle` toggle: `select.classList.toggle('is-none', select.value === '')`, applied on init and on `change`
- Added CSS rule: `select.is-none { color: var(--color-text-secondary); font-style: italic; }`
- Pre-existing custom-input `change` listener preserved alongside the new `updateNoneStyle` listener

### Task 2 — Save guard fix
- Added `REQUIRED_EXERCISE_SLOTS = new Set([...])` constant near `EXERCISE_SLOT_LABELS` containing 4 T1 keys + 4 T2a keys
- Replaced `if (val) updates[...] = val` with `if (val || !REQUIRED_EXERCISE_SLOTS.has(key)) { updates[key] = val; }`
- Optional slots (T2b/T3A/T3B/T3C) are always included in the PUT payload, even when blank
- Required slots (T1/T2a) are skipped only when blank — protecting against accidental data loss

## Deviations from Plan

None — plan executed exactly as written.

## Known Stubs

None.

## Threat Flags

None — this change only modifies the save payload construction; no new network endpoints or auth paths introduced.

## Self-Check: PASSED

- `frontend/index.html` exists and contains `isOptional`, `— none —`, `is-none`, `REQUIRED_EXERCISE_SLOTS`
- Commit 60695bc exists (Task 1)
- Commit eac7453 exists (Task 2)
- `grep -c "if (val) updates" frontend/index.html` returns 0 (old guard removed)
