---
plan: "013-04"
phase: 13-mid-program-supplemental-lift-customization
status: complete
wave: 4
completed_at: 2026-05-19
commits:
  - sha: 2d6018c
    message: "feat(13-04): Add Edit Exercises collapsible to Manage Block screen and T2b/T3C labels"
---

# Plan 013-04 Summary — Edit Exercises Collapsible + Block Creation T2b Slots

## What was built

**`frontend/index.html`** — 155 lines added across one commit.

### EXERCISE_SLOT_LABELS extension
- Added T2b entries: t2b_squat/bench/deadlift/ohp with "Squat/Bench/Deadlift/OHP Day — T2b" labels
- Added T3C entries: t3c_squat/bench/deadlift/ohp with "Squat/Bench/Deadlift/OHP Day — T3C" labels
- loadExerciseOptions() updated to skip t3c_* keys — T3C slots absent from block creation form (D-13)
- T2b slots appear automatically in block creation form (T2b already in backend EXERCISE_OPTIONS from 013-01)

### Edit Exercises HTML in #manage-block-section
- details#edit-exercises-details inserted before #manage-block-details
- Contains #edit-exercises-container (Loading placeholder) and #btn-save-exercises

### renderEditExercisesSection(blockId, blockData) function
- Fetches exercise options; builds day-grouped inputs (Squat / Bench / Deadlift / OHP Day)
- T2b slots always rendered; T3C slots conditional on blockData column being truthy (D-19)
- All inputs pre-populated from blockData exercise columns; datalist-backed for autocomplete
- Save handler: shows Saving... in-flight, calls PUT /api/v1/blocks/{id}/exercises, updates appState.block, restores button, shows toast

### Wired into showBlockSummary()
- renderEditExercisesSection(blockData.id, blockData) called after block data loads

## Acceptance criteria — all passed
- EXERCISE_SLOT_LABELS has T2b and T3C label entries
- T3C slots absent from block creation form (loadExerciseOptions t3c_* filter)
- T2b slots appear in block creation form automatically
- #edit-exercises-details HTML in #manage-block-section before #manage-block-details
- renderEditExercisesSection() defined and called from showBlockSummary
- T3C inputs conditional on block column being truthy
- Saving... loading state + success/error toast on save
