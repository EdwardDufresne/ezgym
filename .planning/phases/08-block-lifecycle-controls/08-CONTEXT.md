# Phase 8: Block Lifecycle Controls — Context

**Gathered:** 2026-05-18
**Status:** Ready for planning
**Source:** Spike Findings Express Path (`.claude/skills/spike-findings-ezgym/`)

<domain>
## Phase Boundary

Phase 8 delivers three block lifecycle improvements, each fully validated by dedicated spike experiments:

1. **Restart Training Block flow** — Settings Danger Zone entry point → pre-populated TM form (all 8 T1+T2a fields) → confirm dialog showing new TMs → backend restart endpoint extended to accept explicit TMs → new block starts at week 1 with new TMs, old block marked `abandoned`.

2. **Advance-week auto-modal** — After the 4th workout of a week is saved, an advance-week dialog auto-appears showing a next-week preview (T1 RM target + T2a reps/sets/pct). Same dialog is also accessible at any time via the existing "Manage Block" collapsible for force-advance (skip-day case). Backend already supports `?force=true`; frontend wiring is the work.

3. **Per-section "+ Add set" button** — A dashed-border button at the bottom of T1 Drop Sets, T2a, T3a, and T3b sections. Tapping inserts a new set row pre-filled with the last set's weight/reps and focuses the weight input. Does NOT apply to Warmup (prescribed trailing row) or RM section (single special input).

</domain>

<decisions>
## Implementation Decisions

### D-01 — Restart entry point
Restart entry lives in Settings → Danger Zone section (red-bordered box), only visible when `appState.block` is non-null. Entry button is labeled "Restart Training Block" using `btn-secondary` styling.

### D-02 — Restart form is a registered view
`'restart'` is registered in the `VIEWS` array. `renderRestartScreen()` pre-populates all 8 TM inputs from `appState.block` before `showView('restart')` is called — never a blank form.

### D-03 — Restart form fields
8 `<input type="number">` fields: T1 (squat, bench, deadlift, OHP) + T2a (RDL, BSS, DB Bench, DB OHP). Pre-populated from current block's TMs. Context banner explains block will be abandoned, history preserved.

### D-04 — Restart confirm dialog uses `<dialog>` with showModal()
Confirm dialog shows a summary of the NEW TM values the user typed. Two buttons: Cancel (`btn-secondary`) and "Restart Block" (`btn-destructive`). Frontend validates all 8 TM values > 0 before opening the dialog; shows toast on invalid input.

### D-05 — Restart uses `apiFetch()` not `apiWrite()`
Restart is an offline-unsafe destructive operation — must fail loudly, never silently queue. Use `apiFetch('/api/v1/blocks/{id}/restart', 'POST', payload)`.

### D-06 — `BlockRestart` Pydantic model requires all 8 TM fields
Backend `BlockRestart` model requires all 8 TM fields (`Field(gt=0)`). No silent copy fallback from old block. Frontend always sends all 8 fields. Exercise selections carry forward from old block silently (not on the form).

### D-07 — Post-restart: renderHome() → showView('home') → showToast()
After successful restart API call, call `renderHome()` to re-fetch the new block, then `showView('home')`, then `showToast(...)`.

### D-08 — Advance-week auto-modal trigger
Trigger fires in `handleCompleteWorkout()` after `postWorkout()` returns, when `completedDays.length >= 4`. If PRs also fired this workout, show PR modal first; advance dialog fires after PR modal closes (chained, not simultaneous). Use `setTimeout(openAdvanceWeekDialog, 300)` after `renderHome()`.

### D-09 — Advance-week dialog HTML
Single `<dialog id="dialog-advance-week">` reusing existing `<dialog>` pattern. Contains: week-complete badge, title, subtitle, force-warning block (hidden by default), next-week preview card (T1 RM + T2a reps/sets/pct), Advance and Cancel buttons.

### D-10 — Next-week preview is client-side only
Preview derives from static JS copies of `T1_TABLE` and `T2A_TABLE` (mirrors of `prescription.py`). No additional API call. Rest weeks (6, 12) show "Rest week" for T2a.

### D-11 — Force-advance via Manage Block
The "Advance week" button in the Manage Block collapsible always calls `openAdvanceWeekDialog(true)` — always force mode. Shows warning text if `completedDays.length < 4`. Never blocks the action.

### D-12 — Advance API call uses `apiWrite()` (queueable)
`apiWrite('/api/v1/blocks/{id}/advance-week?force=true', 'PUT', null)` — advancing is idempotent, safe to retry offline. After success, call `renderHome()` and show toast.

### D-13 — Backend `?force=true` is already implemented
`advance_week(block_id, force=False)` in `blocks.py` and `put_advance_week` in `main.py` already support `?force=true`. No backend changes needed for this.

### D-14 — "+ Add set" button visual treatment
Dashed border (`border: 1px dashed var(--color-border)`), secondary text color, 44px min height, full width. On hover/focus: border and text shift to `var(--color-accent)`. `+` icon at same left margin as "Set N" label.

### D-15 — `makeAddSetRow(contentEl, opts)` factory function
Creates the add button. On click: finds last `.set-row` in `contentEl`, copies its weight+reps values, calls existing `makeSetRow(nextNum, weight, reps, opts)` factory, inserts before the button (`insertBefore(newRow, btn)`), focuses weight input (or reps if `noWeight`).

### D-16 — T3 uses scoped sub-block containers
T3a and T3b live in separate `<div class="t3-subblock">` containers, each with its own `makeAddSetRow()` call scoped to that container. No cross-contamination between T3a and T3b rows.

### D-17 — Set numbering on add
New rows get `setRows.length + 1` as their number. Existing rows are NOT renumbered on insert (avoids focus disruption). `renumberSets(container)` is only called after delete, not after insert.

### D-18 — Add set scope: T1 drops, T2a, T3a, T3b only
Apply `makeAddSetRow()` to: T1 Drop Sets section, T2a section, T3a sub-block, T3b sub-block. Do NOT apply to: Warmup section (has prescribed trailing empty row), RM section (single special input).

### Claude's Discretion
- Exact toast messages for restart success
- Exact toast messages for advance-week success
- Specific CSS class names for the restart view elements
- Exact placement of the "Advance week" button in Manage Block relative to Rewind/Restart buttons
- Whether to use a `data-section` attribute or DOM structure for `makeAddSetRow` scoping
</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Spike findings (locked decisions)
- `.claude/skills/spike-findings-ezgym/SKILL.md` — overview + requirements index
- `.claude/skills/spike-findings-ezgym/references/block-restart-flow.md` — full restart flow spec with code patterns
- `.claude/skills/spike-findings-ezgym/references/advance-week.md` — full advance-week spec with code patterns
- `.claude/skills/spike-findings-ezgym/references/workout-set-management.md` — add-set-row spec with code patterns

### Validated prototypes (working reference implementations)
- `.claude/skills/spike-findings-ezgym/sources/001-restart-screen-ux/prototype.html` — restart UI prototype
- `.claude/skills/spike-findings-ezgym/sources/004-advance-week-auto-modal/prototype.html` — advance-week dialog prototype
- `.claude/skills/spike-findings-ezgym/sources/003-add-set-row/prototype.html` — add-set-row prototype

### Project source of truth
- `frontend/index.html` — entire SPA; all new code lands here
- `api/main.py` — all backend routes
- `api/blocks.py` — block domain functions (restart, advance, rewind)

### Patterns and conventions
- `.planning/spikes/CONVENTIONS.md` — established spike stack patterns
- `.planning/phases/07-restart-history-management/` — prior phase PLAN.md files (Phase 7 added the `Manage Block` collapsible, `showConfirmDialog`, and `apiWrite`/`apiFetch` patterns this phase builds on)
</canonical_refs>

<specifics>
## Specific Ideas

- Restart view is similar to the Block 1→2 TM update screen (Phase 1/2) but has different framing (abandons block, not transitions between halves) and covers 8 fields instead of 4
- The advance-week auto-modal should feel like the PR celebration modal — auto-open, celebratory framing, not alarming
- Week 12 "advance" = "Complete Block" — dialog button text and title should reflect this
- PR modal + advance dialog chaining: if PRs exist AND week is complete, show PR modal first; on PR modal close, check if `completedDays.length >= 4` and open advance dialog if so
</specifics>

<deferred>
## Deferred Ideas

- New-block setup flow from the advance-week dialog (after week 12 complete) — already handled by existing "Start New Block" flow
- T3 timer integration with add-set-row — out of scope for this phase
- Edit/delete on newly added rows via draft — Phase 7 already handles this
</deferred>

---

*Phase: 08-block-lifecycle-controls*
*Context gathered: 2026-05-18 via Spike Findings Express Path*
