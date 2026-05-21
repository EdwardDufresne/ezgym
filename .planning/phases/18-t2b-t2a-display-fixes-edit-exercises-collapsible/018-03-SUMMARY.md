---
phase: 18-t2b-t2a-display-fixes-edit-exercises-collapsible
plan: "03"
subsystem: ui
tags: [vanilla-js, html, workout-ui, t1, t2b, display]

requires:
  - phase: 13-t2b-supplemental-lift
    provides: T2b section rendering (renderT2bSection) and display_name field

provides:
  - T2b banner shows generic "T2b Accessory — Work Up to NRM" (exercise name removed)
  - exercise name rendered as h4 sub-header inside T2b work-up section content
  - exercise name rendered as h4 sub-header inside T1 work-up section content
  - exercise name rendered as h4 sub-header inside T1 drop/working sets section content

affects: [workout-ui, t1-display, t2b-display]

tech-stack:
  added: []
  patterns:
    - "Exercise name as h4 sub-header inside section content body (T2a pattern extended to T2b and T1)"
    - "Generic section banners: section type + goal only, no exercise name"

key-files:
  created: []
  modified:
    - frontend/index.html

key-decisions:
  - "T2b banner uses generic label (T2b Accessory) matching T2a Accessory pattern — exercise identity in content, not banner"
  - "h4 sub-header placed as first child after content.innerHTML='' reset so it appears at top of section body"

patterns-established:
  - "nameHeader pattern: createElement h4 with marginBottom var(--space-sm) prepended to section content"

requirements-completed: []

duration: 5min
completed: "2026-05-21"
---

# Phase 18 Plan 03: T2b and T1 exercise name inside section (T2a pattern) Summary

**Exercise name moved from T2b section banner into section body as h4 sub-header, matching the existing T2a Accessory display pattern; same treatment applied to T1 work-up and drop/working-sets sections**

## Performance

- **Duration:** ~5 min
- **Started:** 2026-05-21T19:04:00Z
- **Completed:** 2026-05-21T19:05:09Z
- **Tasks:** 1 (all 5 code changes in single task)
- **Files modified:** 1

## Accomplishments

- T2b banner now reads "T2b Accessory — Work Up to NRM" (exercise name removed from banner)
- Exercise name appears as `<h4>` at top of T2b work-up section content when `display_name` is set
- Exercise name appears as `<h4>` at top of T1 work-up section content when `display_name` is set
- Exercise name appears as `<h4>` at top of T1 drop/working sets section content when `display_name` is set
- HTML default static `t2b-title` span updated to "T2b Accessory — Work Up to RM"

## Task Commits

1. **All 5 changes: T2b/T1 exercise name display fix** - `d2d1beb` (feat)

**Plan metadata:** (committed below)

## Files Created/Modified

- `frontend/index.html` - T2b banner text, T2b/T1 content exercise name h4 sub-headers (5 locations)

## Decisions Made

None - followed plan as specified.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- T2b and T1 sections now display exercise names consistently with T2a pattern
- No regressions to T2a section (unchanged)
- Ready for remaining phase 18 plans

---
*Phase: 18-t2b-t2a-display-fixes-edit-exercises-collapsible*
*Completed: 2026-05-21*
