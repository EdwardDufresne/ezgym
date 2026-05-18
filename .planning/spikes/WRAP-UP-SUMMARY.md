# Spike Wrap-Up Summary

**Date:** 2026-05-18
**Spikes processed:** 5
**Feature areas:** Block Restart Flow, Advance Week, Workout Set Management
**Skill output:** `./.claude/skills/spike-findings-ezgym/`

## Processed Spikes

| # | Name | Type | Verdict | Feature Area |
|---|------|------|---------|--------------|
| 001 | restart-screen-ux | standard | VALIDATED ✓ | Block Restart Flow |
| 002 | restart-with-new-tms | standard | VALIDATED ✓ | Block Restart Flow |
| 003 | add-set-row | standard | PENDING | Workout Set Management |
| 004 | advance-week-auto-modal | standard | VALIDATED ✓ | Advance Week |
| 005 | force-advance-api | standard | VALIDATED ✓ | Advance Week |

## Key Findings

**Block Restart Flow (001, 002)**
- Entry: Settings → Danger Zone. Two-step confirm (button → `<dialog>`) is the right friction level.
- Backend requires explicit TMs in `BlockRestart` Pydantic model — no silent copy fallback.
- `apiFetch` (not `apiWrite`) for the restart call — must fail loudly offline.
- T2a weights editable alongside T1 TMs. Exercise selections carry forward silently.

**Advance Week (004, 005)**
- Auto-modal after day 4 is the right trigger (matches PR modal flow). 300ms `setTimeout` delay.
- Next-week preview (T1 RM target + T2a reps/sets/pct) derived entirely client-side from static prescription tables — no extra API call.
- "Advance week" in Manage Block = always force mode. Warning shown for incomplete days, not a block.
- Backend: `?force=true` query param on `PUT /advance-week` bypasses 4-day guard. 4-line change. 69/69 tests pass.

**Workout Set Management (003)**
- Pattern validated in prototype: `insertBefore(newRow, addBtn)` keeps button anchored at bottom.
- T3 superset requires scoped sub-block containers — T3a and T3b have independent add buttons.
- Spike verdict PENDING (awaiting user test in real workout context).
