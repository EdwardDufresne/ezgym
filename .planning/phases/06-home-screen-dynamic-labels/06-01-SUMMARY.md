---
phase: 06-home-screen-dynamic-labels
plan: "01"
subsystem: ui
tags: [vanilla-js, html, css, pwa, home-screen]

# Dependency graph
requires:
  - phase: 03-pr-tracking-history
    provides: renderHomeWithBlock() function and block data access pattern
  - phase: 05-workout-ui-polish
    provides: day-btn CSS structure, font-size/font-weight tokens
provides:
  - Two-line day buttons showing "Day N" above exercise name with CSS grid layout
  - Dynamic TM grid labels from block.exercise_t1_* fields with per-lift fallbacks
  - "Block N — Week N of 12" week header format with inline "(Rest Week)" callout
  - renderEmptyState() TM label resets to prevent stale labels after block clear
affects: [07-restart-history-management, any phase touching home screen or renderHomeWithBlock]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "CSS grid (2-col, auto-row) on .day-btn for two-line text + right-aligned checkmark"
    - "Ellipsis truncation via overflow:hidden + text-overflow:ellipsis + white-space:nowrap on flex/grid children"
    - "textContent (never innerHTML) for all dynamic label injection — safe against DOM injection"

key-files:
  created: []
  modified:
    - frontend/index.html

key-decisions:
  - "Used CSS grid (grid-template-columns: 1fr auto; grid-template-rows: auto auto) on .day-btn instead of flex-column to stack day-number/day-label in column 1 while keeping checkmark vertically centered in column 2 spanning both rows"
  - "Reused existing t1Labels fallback map ('Squat'/'Bench'/'Deadlift'/'OHP') for TM label generation — appended ' TM' suffix to keep labels consistent with day button exercise names"
  - "Rest week suffix is a conditional string append on the same block-week-display element — no new DOM elements, no class changes, per D-10"
  - "renderEmptyState() TM label resets added to prevent stale dynamic names persisting after block clear (Claude discretion item from CONTEXT.md)"

patterns-established:
  - "Pattern: .day-btn uses CSS grid layout (not flex) to achieve two-line text stack with side checkmark"
  - "Pattern: all DOM text injection via .textContent to prevent XSS — enforced via threat model T-06-01"

requirements-completed: [D-01, D-02, D-03, D-04, D-05, D-06, D-07, D-08, D-09, D-10]

# Metrics
duration: 2min
completed: 2026-05-18
---

# Phase 6 Plan 01: Home Screen Dynamic Labels Summary

**Two-line day buttons ("Day N" + exercise name via CSS grid), dynamic "{lift} TM" labels from block data, "Block N — Week N of 12" header with inline "(Rest Week)" callout, and TM label resets in renderEmptyState()**

## Performance

- **Duration:** 2 min
- **Started:** 2026-05-18T02:46:15Z
- **Completed:** 2026-05-18T02:48:08Z
- **Tasks:** 3
- **Files modified:** 1

## Accomplishments

- Day buttons now display "Day N" stacked above the exercise name using a CSS grid layout, with the checkmark vertically centered on the right
- TM grid labels are dynamic: `renderHomeWithBlock()` sets them from `block.exercise_t1_*` fields (e.g. "Back Squat TM") with per-lift fallbacks ("Squat TM", "Bench TM", "Deadlift TM", "OHP TM")
- Week header now reads "Block N — Week N of 12" and appends " (Rest Week)" inline when `current_week` is 6 or 12
- `renderEmptyState()` resets all four `.tm-label` elements to fallback text, preventing stale labels from a previous block persisting on the empty state screen

## Task Commits

Each task was committed atomically:

1. **Task 1: Add day-number HTML structure and CSS** - `aaa23b9` (feat)
2. **Task 2: Update renderHomeWithBlock()** - `92d05f8` (feat)
3. **Task 3: Update renderEmptyState() TM label resets** - `7d84cc9` (feat)

**Plan metadata:** (see final docs commit)

## Files Created/Modified

- `frontend/index.html` — Added `.day-number` spans in 4 day buttons; updated `.day-btn` CSS to grid layout; added ellipsis truncation CSS for `.day-btn .day-label` and `.tm-cell .tm-label`; updated `renderHomeWithBlock()` with week-of-12 header, rest week callout, dynamic TM labels, and day number spans; added TM label resets to `renderEmptyState()`

## Decisions Made

- **CSS grid for .day-btn layout:** Changed `.day-btn` from `display: flex` to `display: grid` with `grid-template-columns: 1fr auto` and `grid-template-rows: auto auto`. Column 1 contains `.day-number` (row 1) and `.day-label` (row 2); column 2 contains `.checkmark` spanning both rows. This is cleaner than flex-wrapping tricks and correctly centers the checkmark vertically beside both text lines.
- **Reused t1Labels map for TM labels:** The existing `t1Labels` fallback map (`{1: block.exercise_t1_squat || 'Squat', ...}`) was already computed for day buttons. TM labels use the same values with ` TM` appended, ensuring label consistency without duplicated fallback logic.
- **Single-string rest week callout:** The rest week string is a conditional suffix appended at assignment time: `` `Block ${n} — Week ${n} of 12${weekSuffix}` ``. No new DOM element, no CSS class needed.

## Deviations from Plan

None - plan executed exactly as written. All ten decisions D-01 through D-10 implemented as specified in CONTEXT.md.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Home screen dynamic labels complete and committed
- `frontend/index.html` modified — service worker cache version may need bumping if SW cache-first is serving stale static assets
- Phase 7 (restart history management) can proceed independently

## Threat Flags

None — all DOM text injection uses `.textContent` (never `innerHTML`), per threat model T-06-01. No new network endpoints, auth paths, file access patterns, or schema changes introduced.

## Self-Check: PASSED

- `frontend/index.html` exists and contains all changes
- `grep -c 'class="day-number"' frontend/index.html` → 4 ✓
- `grep -c 'of 12' frontend/index.html` → 2 (≥ 1) ✓
- `grep -c "tm-label').textContent" frontend/index.html` → 8 (≥ 8) ✓
- No new `innerHTML` in new code sections ✓
- Commits aaa23b9, 92d05f8, 7d84cc9 present in git log ✓

---
*Phase: 06-home-screen-dynamic-labels*
*Completed: 2026-05-18*
