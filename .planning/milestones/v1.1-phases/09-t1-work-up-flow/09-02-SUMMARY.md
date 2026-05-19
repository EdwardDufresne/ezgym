# Phase 09, Plan 02 — SUMMARY

## What Was Done

### Task 1: HTML structure, CSS, T1_TABLE constant, workUpSets state

- **HTML**: Replaced `#section-warmup` and `#section-rm` with a single `#section-work-up` `<details>` block (with `id` attributes on title, summary, and content spans). Updated `#section-drops` title from "T1 Drop Sets" to "T1 Drop/Working Sets".
- **T1_TABLE**: Changed `6:1` to `6:null` (week 6 is a rest/skip week — no RM find target).
- **appState.draft.t1**: Changed init from `{ warmup: [], rmWeight: null, rmReps: null, dropSets: [] }` to `{ workUpSets: [], dropSets: [] }`.
- **CSS**: Added three new rule blocks after `.btn-delete-set`:
  - `.btn-star` / `.btn-star.active` — star button for marking the RM attempt row
  - `.is-rm-attempt` — warm tint background + left border for the starred row
  - `.rm-pill` — inline gold badge for "1RM TEST" label
- **Module-level state**: Added `let workUpSets = [];` immediately before `const appState = {`.

### Task 2: makeWorkUpRow(), renderWorkUpSection(), updateDropSection() — deleted old functions

- **DELETED**: `renderWarmupSection()`, `renderRMSection()`, `onRMLogged()` — all three functions removed entirely.
- **ADDED `makeWorkUpRow(idx, set)`**: Builds a set row with weight/reps inputs, a star button (toggles `isRM` on the `workUpSets` array), and a delete button (with confirm dialog). Wired to `renderWorkUpSection`, `updateDropSection`, and `saveDraft` on mutation.
- **ADDED `renderWorkUpSection(t1)`**: Renders the `#section-work-up` content from `workUpSets`. Handles skip weeks (hide both sections), sets dynamic title with optional `rm-pill` for 1RM weeks. Shows/hides `#section-drops` based on `drop_set_basis`.
- **ADDED `updateDropSection()`**: Inspects `workUpSets` for a starred set; either shows the "Star your RM attempt" placeholder or calls `renderDropSection(rmWeight, t1)` with the starred set's weight.

### Task 3: Wire renderWorkout(), sectionOrder, and handleCompleteWorkout()

- **renderWorkout()**: Replaced `renderWarmupSection(prescription.t1.warmup)` + `renderRMSection(prescription.t1)` + drop-hide line with `workUpSets = []; renderWorkUpSection(prescription.t1);`.
- **sectionIds array**: Changed from `['section-warmup', 'section-rm', 'section-drops', ...]` to `['section-work-up', 'section-drops', ...]`. Updated guard from `id === 'section-warmup'` to `id === 'section-work-up'`.
- **sectionOrder array** (in `markSectionComplete`): Same replacement — `'section-work-up'` replaces the two old entries.
- **checkCompleteWorkoutEligibility**: Replaced `section-rm` reference with `section-work-up`.
- **handleCompleteWorkout() T1 assembly**: Replaced warmup-row scraping + RM-push block with a single `workUpSets.map(...)` that maps each set to `set_type: s.isRM ? 'rm_attempt' : 'work_up'`.

## Files Modified

- `/home/edward/git_repos/ezgym/frontend/index.html`

## Grep Verification Results

| Check | Expected | Actual |
|-------|----------|--------|
| `grep -c "section-warmup"` | 0 | 0 |
| `grep -c "section-rm"` | 0 | 0 |
| `grep -c "renderWarmupSection\|renderRMSection\|onRMLogged"` | 0 | 0 |
| `grep -c "section-work-up"` | ≥6 | 7 |
| `grep -c "makeWorkUpRow\|renderWorkUpSection\|updateDropSection"` | ≥6 | 11 |
| `grep -c "workUpSets"` | ≥6 | 15 |
| `grep '6:null'` | exists | T1_TABLE has 6:null |
| `grep 'workUpSets: \[\]'` | exists | draft.t1 init confirmed |

All checks pass.

## Deviations from Plan

- None. All edits matched plan descriptions exactly after reading current file state.
- `makeWorkUpRow` appears only 2 times (definition + one call in `renderWorkUpSection`). The plan note "≥3" referred to the combined grep `makeWorkUpRow|renderWorkUpSection|updateDropSection`, which returned 11.

## Known Issues

- Visual testing not possible without a browser. Logic correctness relies on code review.
- The `updateDropSection` function is wired to the star button and delete button in `makeWorkUpRow`, so drop set re-render happens reactively on any star toggle — this is the intended UX.
- Week 6/12 rest weeks: `renderWorkUpSection` will call `dropsEl.style.display = 'none'` when `drop_set_basis === null`, which is consistent with old behavior gated on `onRMLogged`.
