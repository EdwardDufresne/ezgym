# Phase 14: Bug Fixes & Quick Wins — Context

**Gathered:** 2026-05-20
**Status:** Ready for planning
**Source:** UAT todo list (captured via git commits after Phase 13)

<domain>
## Phase Boundary

Four small, self-contained fixes and UI polish items identified during live testing of Phase 13 work. No new features — correctness and polish only.

Items in scope:
1. **Confirm dialog positioning** — Dialog appears top-left on mobile instead of centered
2. **Edit Exercises: T2b custom dropdown bug** — "Custom..." option shows no text input for entering a custom exercise name
3. **Edit Exercises: T3C slot visibility** — T3C slots don't appear in Edit Exercises so user can't add T3C exercises to a block
4. **Day button CTA styling** — Day buttons on home screen should be styled as primary CTAs
5. **Remove supersetting mentions from T3 section** — T3 copy still references supersets; those were removed from the app

Out of scope: collapsible Settings, split Save TM buttons, Settings restructure, Block History delete, PWA installability (Phase B/C items).

</domain>

<decisions>
## Implementation Decisions

### Confirm Dialog (Bug Fix)
- Root cause: dialog uses `position: absolute` or wrong CSS; must use `position: fixed` with `top: 50%; left: 50%; transform: translate(-50%, -50%)`
- Confirmed pattern: Phase 7 already has this fix in place for one dialog — replicate to any remaining dialogs using the wrong position

### Edit Exercises: T2b Custom Dropdown (Bug Fix)
- When user selects "Custom..." from a T2b exercise dropdown, a text input must appear inline for entering the exercise name
- Current behavior: no text input appears
- Fix target: the custom dropdown handler in the Edit Exercises section of `frontend/index.html`

### Edit Exercises: T3C Slot Visibility (Bug Fix)
- T3C exercise slots must be rendered in the Edit Exercises collapsible (Manage Block) so user can assign T3C exercises
- Current behavior: T3C slots are hidden or not rendered at all
- Fix in Edit Exercises rendering logic in `frontend/index.html`

### Day Button CTA Styling (Polish)
- Day buttons (Squat / Bench / Deadlift / OHP) on home screen should use `btn-primary` class (not `btn-secondary` or unstyled)
- Completed day buttons with checkmark remain visually distinct (e.g. `btn-secondary` + checkmark, or muted)

### Supersetting Copy Removal (Content)
- Remove all text that mentions "supersets" or "supersetting" from the T3 section of the workout screen
- T3A and T3B are no longer presented as supersetted; each is its own block

### Claude's Discretion
- Order of task execution within a single plan
- Whether to combine items into one plan or split — planner decides based on file locality

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Frontend (primary target)
- `frontend/index.html` — entire app UI; all 5 fixes are in this file

### No external specs
Requirements are fully captured in the decisions above. All 5 items are small, self-contained changes to `frontend/index.html`.

</canonical_refs>

<specifics>
## Specific Ideas

- Phase 7 (restart/dialog work) introduced `showConfirmDialog()` — the positioning fix may already be in place for that dialog. Check whether the bug is specific to a different dialog instance.
- T2b custom dropdown was built in Phase 13 Plan 04 — check `013-04-PLAN.md` and `013-04-SUMMARY.md` for the implementation pattern to understand where the bug lives.
- T3C slots in Edit Exercises were deferred or partially implemented in Phase 13 — check the same plan for what was and wasn't built.

</specifics>

<deferred>
## Deferred Ideas

- Collapsible Settings sections → Phase 15 (Settings Overhaul)
- Split Save TM buttons → Phase 15
- Settings restructure (move Edit Exercises + block controls) → Phase 15
- Block History delete → Phase 15 or 16
- PWA installability → Phase 16
- Split Save TM into per-section buttons (T1 and T2) → Phase 15

</deferred>

---

*Phase: 14-bug-fixes-quick-wins*
*Context gathered: 2026-05-20 from UAT todo list*
