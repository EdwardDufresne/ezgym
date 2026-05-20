# Phase 15: Settings & UX Polish — Context

**Gathered:** 2026-05-20
**Status:** Ready for planning
**Source:** Pending todos captured during Phases 13–14 + Phase 14 deferred list

<domain>
## Phase Boundary

Five self-contained improvements spanning Settings restructure, UX polish, and Block History management. These were deferred from Phase 14 because they require more substantial changes than quick fixes.

Items in scope:
1. **Settings restructure** — Refactor View Progress to read-only; move Edit Exercises + Restart/Advance/End block controls from View Progress into Settings under a new "Active Block" section
2. **Collapsible Settings sections** — Wrap each Settings section in `<details>`/`<summary>`, start all collapsed
3. **Split Save TM buttons** — Replace single shared "Save TM" button with one Save button per TM section (T1 Save + T2 Save)
4. **T2 TM editable anytime + rename** — Add T2 TM edit UI in Settings with its own Save button; rename all "Starting Weight"/"T2 Starting Weights" labels to "T2 TM"
5. **Block History delete** — Add delete action on individual workout history entries with two-step confirmation dialog

Out of scope: PWA installability (explicitly deferred to Phase 16).

</domain>

<decisions>
## Implementation Decisions

### 1. Settings Restructure (View Progress → read-only)

- **View Progress** becomes a pure read-only viewer: current week, current TMs, workout history log
- Remove `#manage-block-section` (Edit Exercises collapsible + Manage Block controls) from the View Progress screen entirely
- Settings gains a new **"Active Block" collapsible section** (visible only when `appState.block` is not null) containing:
  - Edit Exercises (`renderEditExercisesSection`) — wired to `showSettings()` render path instead of `showBlockSummary()`
  - Restart Block button
  - Advance Week button (if standalone button is desired; primarily accessed via force-advance in Manage Block)
  - End Program button
- `showBlockSummary()` is the entry point for View Progress — strip all mutation calls from it
- The Active Block section in Settings uses the same collapsible pattern as the rest of Settings (see item 2)

### 2. Collapsible Settings Sections

- Use native `<details>`/`<summary>` element — consistent with existing `#edit-exercises-details` collapsible pattern on View Progress
- All sections start **closed** (no `open` attribute) when `showSettings()` is called
- Do NOT persist open/closed state in localStorage — always reset to collapsed on screen entry (simpler, specified behavior)
- Sections to collapse: T1 TM, T2 TM (once added), Program Info, Active Block (the new section), Danger Zone
- Summary labels: use the existing section headings as the `<summary>` text

### 3. Split Save TM Buttons

- Remove the single shared "Save TM" button
- **T1 TM section**: add a "Save T1 TM" button at the bottom of the T1 TM group; calls the existing T1 TM update logic (`PUT /api/v1/blocks/{id}/tms` or equivalent)
- **T2 TM section**: add a "Save T2 TM" button at the bottom of the T2 TM group; calls `PUT /api/v1/blocks/{id}/t2a-tms`
- Each button only saves its own section's fields
- Toast messages are section-specific: "T1 TMs saved" / "T2 TMs saved"
- Coordinates with item 4 (T2 TM section is new work)

### 4. T2 TM Editable Anytime + Rename

- **Rename everywhere** (all occurrences in `frontend/index.html`):
  - "T2 Starting Weights" → "T2 TM"
  - "Starting Weight" column header in T2 context → "TM"
  - Any other "T2 Starting Weight" / "starting weight" label in T2 context
- **T2 TM edit UI in Settings**: add a "T2 TM" section (collapsible per item 2) with inputs pre-populated from `appState.block.t2a_tm_rdl`, `t2a_tm_bss`, `t2a_tm_db_bench`, `t2a_tm_db_ohp`
- Save button calls `PUT /api/v1/blocks/{id}/t2a-tms` (already exists, `put_t2a_tms` in `api/main.py`) — no backend changes needed
- `putT2aTMs(blockId, payload)` frontend helper already exists — wire it to the new Settings form
- On success: update `appState.block` with response; show toast "T2 TMs saved"
- Week-6 update prompt (`transition_to_block_2`) remains as-is — it prompts the user to re-test; update its button label to "Update T2 TM" if it currently reads "Update Starting Weights"

### 5. Block History Delete

- Backend: `DELETE /api/v1/workouts/{id}` already exists (Phase 7, `delete_workout_endpoint`) — no backend changes needed
- Frontend: add a delete button/icon on each workout entry row in the Block History view (`#block-history-list`)
- **Two-step confirmation** using the existing `showConfirmDialog()` pattern:
  - Step 1: "Delete this workout entry?" [Cancel] [Delete]
  - Step 2 (or single step with strong wording): "This will permanently delete this workout entry and all its logged sets. This cannot be undone." [Cancel] [Delete Permanently]
  - Use the existing centered `<dialog>` (`#modal-confirm-action`) — already fixed to center in Phase 7
- On confirm: call `DELETE /api/v1/workouts/{id}` → re-render block history list on success
- `apiFetch` (not `apiWrite`) — deletion is not offline-safe; show error toast if offline

### Claude's Discretion

- Exact ordering of Settings sections
- Whether to implement two-step confirm as a single dialog with strong copy or two sequential dialogs
- CSS class naming for the new Active Block collapsible section
- Whether to show Advance Week as a standalone button in Settings or only via the force-advance flow in the existing Manage Block collapsible (which is being moved to Settings)

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Frontend (primary target)
- `frontend/index.html` — entire app UI; all 5 items target this file

### Backend (reference only — no changes expected)
- `api/main.py` lines 993–1005 — `DELETE /api/v1/workouts/{id}` (`delete_workout_endpoint`)
- `api/main.py` line 444 — `PUT /api/v1/blocks/{id}/t2a-tms` (`put_t2a_tms`)

### Planning context
- `.planning/phases/14-bug-fixes-quick-wins/014-CONTEXT.md` — Phase 14 deferred items (source of this scope)
- `.planning/todos/pending/2026-05-20-view-progress-read-only-settings-refactor.md` — detailed View Progress refactor spec
- `.planning/todos/pending/2026-05-20-settings-sections-collapsible-start-collapsed.md` — collapsible spec
- `.planning/todos/pending/2026-05-20-split-save-tm-button-per-section.md` — split Save TM spec
- `.planning/todos/pending/2026-05-20-make-t2-tm-editable-anytime-rename-from-starting-weight.md` — T2 TM spec
- `.planning/todos/pending/2026-05-20-add-delete-history-in-block-history-with-confirmation-dialog.md` — delete history spec

</canonical_refs>

<specifics>
## Specific Ideas

- `showBlockSummary()` is the entry point for View Progress — strip mutation calls from it, do not rename the function
- `renderEditExercisesSection()` needs to be called from within `showSettings()` render path when `appState.block` is active
- `#edit-exercises-details` is the existing collapsible `<details>` element in View Progress — move or replicate into Settings Active Block section
- `putT2aTMs(blockId, payload)` helper is already in `frontend/index.html` (search for it) — just wire to new form
- `showConfirmDialog()` is the existing confirm dialog handler — reuse for Block History delete
- Week-6 `transition_to_block_2` prompt: update button label to "Update T2 TM" if it currently reads "Update Starting Weights"

</specifics>

<deferred>
## Deferred Ideas

- PWA installability fix → Phase 16 (explicitly deferred by Phase 14)
- Block History: editing individual set entries inline (separate UX concern from deletion)
- Advance Week as a standalone Settings button: if the Manage Block collapsible moves to Settings as-is, this is already covered

</deferred>

---

*Phase: 15-settings-ux-polish*
*Context gathered: 2026-05-20 via pending todos synthesis*
