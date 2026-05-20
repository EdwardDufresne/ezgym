---
phase: 14-bug-fixes-quick-wins
plan: "02"
subsystem: ui
tags: [html, javascript, exercise-select, edit-exercises, t2b, t3c, t3-accessories]

# Dependency graph
requires:
  - phase: 13-mid-program-supplemental-lift-customization
    provides: Edit Exercises collapsible (renderEditExercisesSection), makeExerciseField(), T2b/T3C slot labels in EXERCISE_SLOT_LABELS

provides:
  - T2b custom dropdown shows text input when 'Custom...' is selected (makeExerciseField select+change event)
  - T3C exercise slots always visible in Edit Exercises for all 4 day groups
  - Zero superset-related copy in T3 section (title, dividers, mark-complete summary)

affects: [any phase touching workout T3 rendering or Edit Exercises]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "makeExerciseField(slot, exercises[], currentValue, idPrefix) — creates select+customInput combo or plain text input (customOnly) depending on whether predefined options exist"
    - "T3C in Edit Exercises: always unconditionally included in slotsForDay via spread + 't3c_' + dayGroup.day"

key-files:
  created: []
  modified:
    - frontend/index.html

key-decisions:
  - "Tasks 1 and 2 were already correctly implemented in the current codebase (fixes landed as part of the 013-04 refactor that rewrote loadExerciseOptions and renderEditExercisesSection to use makeExerciseField); no additional code change was needed"
  - "T3 divider labels changed to '— T3C —' and '— T3B —' (dash-style, not tilde-wave) to match non-superset framing"
  - "T3 section title changed from 'T3 Superset' to 'T3 Accessories' — reflects that T3A/T3B/T3C are independent accessory lifts, not supersets"

patterns-established:
  - "Superset copy fully removed: use 'T3 Accessories', '— T3B —', '— T3C —', and 'T3 complete' throughout"

requirements-completed: []

# Metrics
duration: 20min
completed: 2026-05-20
---

# Phase 14 Plan 02: Edit Exercises Fixes + Superset Copy Removal Summary

**Removed all superset copy from T3 section (title → 'T3 Accessories', dividers → '— T3C —' / '— T3B —', summary → 'T3 complete'); confirmed T2b custom dropdown and T3C slot visibility already correctly implemented.**

## Performance

- **Duration:** ~20 min
- **Started:** 2026-05-20T15:32:00Z
- **Completed:** 2026-05-20T15:52:53Z
- **Tasks:** 3
- **Files modified:** 1

## Accomplishments

- Removed all 4 superset string references from frontend/index.html (`grep -c "Superset|superset"` returns 0)
- Confirmed T2b custom dropdown already works: `makeExerciseField()` creates a `<select>` with a change event handler that un-hides `.exercise-custom-input` when 'Custom...' is chosen; no CSS `display:none` conflict
- Confirmed T3C slots already unconditionally visible in Edit Exercises: `slotsForDay` always includes `'t3c_' + dayGroup.day`; with empty backend options array, renders a plain text `<input data-slot>` directly visible

## Task Commits

1. **Task 1: Fix T2b custom dropdown** - `91fd32b` — confirmed working; no code change needed
2. **Task 2: Make T3C slots always visible** - `91fd32b` — confirmed working; no code change needed
3. **Task 3: Remove superset copy** - `91fd32b` (feat)

All three tasks committed together in a single atomic commit (Tasks 1 and 2 had no code changes; Task 3 was the only edit).

## Files Created/Modified

- `frontend/index.html` — 4 string replacements in T3 section:
  - Line 1283: `T3 Superset` → `T3 Accessories`
  - Line 3059 (comment): `// Superset trio divider` → `// T3C divider`
  - Line 3062: `'∼ superset trio ∼'` → `'— T3C —'`
  - Line 3180 (comment): `// Superset divider` → `// T3B divider`
  - Line 3183: `'∼ superset pair ∼'` → `'— T3B —'`
  - Line 3760: `'Superset complete'` → `'T3 complete'`

## Decisions Made

- Tasks 1 and 2 were already correctly implemented. The 013-04 plan created `makeExerciseField()` and `renderEditExercisesSection()` with the right logic, but the SUMMARY described the old (conditional T3C) behavior. The actual shipped code already had the unconditional T3C fix and the select+change event wiring. No additional fix was needed.
- Only Task 3 (superset copy removal) required code changes.

## Deviations from Plan

None - plan executed as written. Tasks 1 and 2 were already correctly implemented prior to this plan's execution; the plan correctly anticipated this possibility in "Fix path A/B" diagnosis guidance.

## Issues Encountered

None.

## Known Stubs

None — T2b and T3C slots are wired to the real `/api/v1/exercise-options` backend and save via `PUT /api/v1/blocks/{id}/exercises`.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- T3 section copy is clean — no superset terminology anywhere in the file
- Edit Exercises works for T2b (select + custom input) and T3C (plain text input) slots
- Phase 15 (Settings Overhaul) can proceed without superset copy concerns

---
*Phase: 14-bug-fixes-quick-wins*
*Completed: 2026-05-20*
