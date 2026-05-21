# Spike Wrap-Up Summary

**Date:** 2026-05-18, 2026-05-21
**Spikes processed:** 9 total (8 prior + 1 new this session)
**Feature areas:** T1 Work-Up Flow, Block Restart, Advance Week, Workout Set Management, Clear Exercise Slot
**Skill output:** `./.claude/skills/spike-findings-ezgym/`

## Processed Spikes

| # | Name | Verdict | Feature Area | Status |
|---|------|---------|--------------|--------|
| 001 | restart-screen-ux | VALIDATED | Block Restart | ✓ IMPLEMENTED |
| 002 | restart-with-new-tms | VALIDATED | Block Restart | ✓ IMPLEMENTED |
| 003 | add-set-row | VALIDATED | Workout Set Mgmt | ✓ IMPLEMENTED |
| 004 | advance-week-auto-modal | VALIDATED | Advance Week | ✓ IMPLEMENTED |
| 005 | force-advance-api | VALIDATED | Advance Week | ✓ IMPLEMENTED |
| 001-work-up | work-up-rm-ux | VALIDATED | T1 Work-Up Flow | ✓ IMPLEMENTED |
| 002-corrections | program-table-corrections | VALIDATED | T1 Work-Up Flow | ✓ IMPLEMENTED |
| 003-drop-linkage | drop-weight-rm-linkage | VALIDATED | T1 Work-Up Flow | ✓ IMPLEMENTED |
| 007 | clear-exercise-slot | VALIDATED | Clear Exercise Slot | ○ PENDING |

## Key Findings

### Session 2026-05-21 (spike 007)
- Frontend `if (val)` save guard actively blocks empty string — the primary blocker preventing slot clearing
- Backend `ExerciseUpdate` model already handles `""` correctly (passes `if v is not None` filter) — no model changes needed
- T3A/T3B DB defaults are non-blank real exercise names — "blank = suppress" is safe for existing blocks
- T3A and T3B can be suppressed independently; `renderT3Section` must check `skip` flags per sub-section
- 5 discrete code changes identified across 2 files: `prescription.py` (×2) and `frontend/index.html` (×3)

### Session 2026-05-18 (spikes 001–005, 001-work-up, 002-corrections, 003-drop-linkage)
- T1_TABLE week 6 has `find_rm=1` — must be `None` (pure rest, no T1 section)
- Star toggle is the right RM identification mechanism (not auto-detect)
- No formula changes needed for drop weights — only data source changes
- set_type 'work_up' needed for non-RM work-up rows (backward-compatible)
- advance-week.md T1_TABLE client constant updated (week 6: null not 1)
