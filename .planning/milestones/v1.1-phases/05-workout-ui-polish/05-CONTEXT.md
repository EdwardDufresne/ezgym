# Phase 5: Workout UI Polish — Context

**Gathered:** 2026-05-17
**Status:** Ready for planning

<domain>
## Phase Boundary

Phase 5 delivers four targeted UX improvements to the workout screen:

1. **T3 embedded timer removal** — The `#t3-timer` section timer in the T3 Superset block is removed entirely. The global FAB timer is the only rest timer.
2. **Per-set complete button** — A checkbox/checkmark icon is added to every set row across all sections. Tapping it visually marks the set done (dimmed/checked); if the auto-start setting is on, it also triggers the FAB timer.
3. **Set resequencing** — When any set row is deleted, remaining sets renumber sequentially in both the display label and the `set_number` field in the API payload.
4. **Delete button standardization** — All set delete buttons across T1, T2a, and T3 sections use a consistently styled red `✕` icon.

No new screens, no new API endpoints, no new logging capabilities. Pure workout-screen UX consistency.

</domain>

<decisions>
## Implementation Decisions

### Per-Set Complete Button

- **D-01:** A `[✓]` (checkmark/checkbox icon) is added to every set row across all sections. Set row layout becomes: `[Weight] [Reps] [RPE] [✓] [Delete]`.
- **D-02:** Tapping the complete button visually marks the row as done (e.g., dimmed appearance, checkmark fills in). The row is NOT locked — weight/reps/RPE remain editable after marking complete.
- **D-03:** The complete button is not the same as section-level complete. It is a per-row interaction only.

### Auto-Start Timer Behavior

- **D-04:** When the "Auto-start rest timer" setting is enabled, tapping the per-set complete button auto-starts the FAB timer. This applies to all sections (T1, T2a, T3).
- **D-05:** If the FAB timer is already running when a set is marked complete, the timer restarts (resets and begins again). It does not ignore the event.
- **D-06:** Auto-start does NOT fire when "Show rest timer" is disabled in settings — the FAB is hidden so auto-starting would be invisible.

### T3 Timer Removal

- **D-07:** The T3 embedded section timer (`#t3-timer`, `.section-timer` CSS, `t3Timer` JS object, and all wiring) is removed entirely.
- **D-08:** No replacement UX for the removed timer. The per-set complete auto-start (D-04) fills the behavioral gap — tapping the set complete checkmark auto-starts the FAB.

### Set Resequencing

- **D-09:** When a set is deleted, remaining sets renumber sequentially starting from 1. This applies to all sections: T1, T2a, and T3.
- **D-10:** Renumbering affects both the display label ("Set 1", "Set 2"…) and the `set_number` field in the API payload at workout submit time. The API receives the final sequential order, not the original indices.
- **D-11:** Resequencing is immediate (on delete), not deferred to submit time.

### Delete Button Standardization

- **D-12:** All set delete buttons use the `✕` character (already in T1/T2 via `makeSetRow()`), replacing T3's "Remove" text.
- **D-13:** Delete buttons are styled red (`color: red` or themed destructive color) at all times — not just on hover/tap. This aligns with the always-visible red `✕` goal.
- **D-14:** All delete buttons use the existing `.btn-delete-set` class. The T3 section's `deleteBtn.textContent = 'Remove'` changes to `'✕'` with red styling.

### Settings Screen

- **D-15:** New toggle: "Auto-start rest timer after set" — placed directly below the existing "Show rest timer" toggle in the Settings screen.
- **D-16:** Default: OFF. Users opt in to auto-start behavior. First run or existing users are not surprised by timers firing automatically.
- **D-17:** Setting persisted to localStorage under a consistent key (implementer chooses key name; suggest `autoStartTimer`).

### Claude's Discretion

- Exact visual treatment for a "completed" set row (dimmed opacity, checkmark fill style, check color) — should feel consistent with the dark theme / electric blue accent system.
- The `[✓]` button element type and accessible label — should be a `<button>` with `aria-label="Mark set complete"` or similar.
- Whether to visually un-complete a set when tapped again (toggle) or keep it completed until delete — either is fine.
- Exact red shade for delete buttons — should match the existing destructive/warning color already in use (offline banner, error states).

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Project & Stack Context
- `.planning/PROJECT.md` — Stack decisions: vanilla JS, single `index.html`, no build step, dark theme, Docker/nginx serving
- `.planning/ROADMAP.md` — Phase 5 backlog entry (999.1): original scope ideas (timer consolidation, auto-start, delete standardization, resequencing)

### Prior Phase Decisions (directly modified by Phase 5)
- `.planning/phases/02-workout-logging-ui/02-CONTEXT.md` — D-17 (delete immediate, no undo), D-24 (T3 shared timer — Phase 5 removes this), D-26–29 (FAB timer spec), D-14 (set row pattern `[Weight][Reps][RPE][Delete]` — Phase 5 adds `[✓]`)
- `.planning/phases/04-data-resilience-offline/04-CONTEXT.md` — D-12 (timer state persisted every 5s, never auto-start on resume) — Phase 5's auto-start fires on set complete during active workout, not on draft resume

### Implementation File
- `frontend/index.html` — Single-file SPA; all Phase 5 changes land here. Key sections: `makeSetRow()` (~line 2226), T3 section render with embedded timer (~line 2483), `.btn-delete-set` CSS (~line 471), `.section-timer` CSS (~line 585), Settings view (~line 1235), FAB timer wiring (~line 3066)

### Program Reference
- `requirements.md` (repo root) — Original program spec; T3 superset structure and rest timer expectations

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `makeSetRow(setNumber, weightVal, repsVal, options)` (~line 2226) — Used for T1/T2 set rows; already has `btn-delete-set` with `✕`. Phase 5 adds the `[✓]` button here and applies `✕` styling.
- `.btn-delete-set` CSS class (~line 471) — Already exists; needs red color applied consistently.
- `globalTimer` object (~line 3066) — The FAB timer; has `.start(seconds)`, `.pause()`, `.reset()`, `.resume()` methods. Auto-start calls `globalTimer.start(defaultDuration)` or `.reset()` + `.start()`.
- `#settings-fab-toggle` checkbox (~line 1239) — Existing "Show rest timer" toggle pattern; new "auto-start" toggle follows the same `.settings-toggle-row` pattern.

### Established Patterns
- Vanilla JS, no framework, all inline in `index.html`
- `localStorage` for settings persistence (keys: `showFab`, `workoutDraft`, `pendingWrites`)
- Dark theme: `#111111` bg, `#f0f0f0` text, `#3b82f6` accent (electric blue)
- Destructive color for warnings/errors: used in offline banner and error states (exact value in CSS vars)
- `.settings-toggle-row` with `<label>` + `<input type="checkbox">` pattern for settings

### Integration Points
- T3 section render (~line 2483): remove `timerContainer` creation and `t3Timer` wiring; also remove the `t3Timer` object definition (~line 3134)
- `makeSetRow()` and T3's inline `deleteBtn` creation (~line 2688): both need the `[✓]` button added and T3's `'Remove'` → `'✕'` change
- Set delete handlers: after removing a row, re-walk the parent container and relabel all remaining `.set-label` or `Set N` elements
- Settings view HTML (~line 1237): add new toggle row after the FAB toggle
- Settings JS: read `autoStartTimer` from localStorage on workout load; wire the checkbox to update it

</code_context>

<specifics>
## Specific Ideas

- The per-set complete button should be a distinct visual state from simply having reps filled in — tapping `[✓]` commits the set intentionally. The visual "done" state (dimmed row or filled checkmark) signals the user has moved on.
- Auto-start timer restarts even if already running — this is deliberate. Each set completion resets the clock, so users don't need to manually manage the timer between sets.
- Set resequencing affects the API payload at submit time — when the workout is POSTed, `set_number` values reflect the final sequential order. The server stores clean 1-indexed set numbers.
- The "Auto-start rest timer after set" toggle is adjacent to "Show rest timer" because they're coupled — if "Show rest timer" is OFF, auto-start is irrelevant (the FAB is hidden).

</specifics>

<deferred>
## Deferred Ideas

- **UI enhancements from popular workout logging apps** — User wants to research features/implementations from apps like Strong, Hevy, etc. for inspiration. New capabilities belong in their own phase; this is a good candidate for a v2.0 Polish Phase or a spike.

</deferred>

---

*Phase: 5-workout-ui-polish*
*Context gathered: 2026-05-17*
