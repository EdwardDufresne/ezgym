# Phase 26: Workout Notes / Session RPE — Context

**Gathered:** 2026-05-29
**Status:** Ready for planning

<domain>
## Phase Boundary

Complete the workout notes feature (partially built) and add session-level RPE tracking to the workout flow.

**Notes** — the textarea already exists in the workout UI and notes are already saved to the `workouts` table. This phase adds the missing display side: notes returned from the block workouts API endpoint, notes shown above the set list in the Workout Detail view, and notes restored from draft on workout resume (currently broken).

**Session RPE** — a single 1–10 rating for the overall workout session. New in all layers: DB column, API field, UI entry (1–10 button row inside the Notes section), and display in both the Block History card and Workout Detail view.

**Orphaned per-set RPE** — `.input-rpe` inputs currently render in T2a rows (and some T1 rows) but their values are never captured or saved. This phase removes them.

No existing views are replaced. No new navigation entries. The Notes section in the workout flow becomes the "Notes & RPE" entry point.

</domain>

<decisions>
## Implementation Decisions

### Notes Display

- **D-01:** Notes are displayed in **Workout Detail view only** — not on the Block History list card. Keeps the list clean; notes are a detail-level record.
- **D-02:** In the Workout Detail view, notes appear **above the set list** (before the exercise/set table). RPE (if set) appears alongside or just above the notes text.
- **D-03:** Notes are added to the `GET /api/v1/blocks/{id}/workouts` SELECT response — consistent with how `duration_seconds` works (always returned in the list, used when drilling into detail). No additional API endpoint needed.
- **D-04:** Notes draft restoration is currently broken — `restoreWorkoutFromDraft()` does not populate the `#workout-notes` textarea from `draft.notes`. This phase fixes it.

### Session RPE

- **D-05:** Session RPE is a **1–10 button row** inside the Notes section content, rendered above the textarea. One tap selects; tap the same button again to deselect (toggle off). No keyboard required — tap-target-friendly for garage gym use.
- **D-06:** RPE button row **lives inside the `#section-notes` collapsible** (same section as the notes textarea). The section header becomes `"Notes & RPE"` to reflect both inputs.
- **D-07:** DB column: `session_rpe INTEGER` (nullable). API validates: if provided, must be an integer 1–10 inclusive — reject anything outside that range with HTTP 422. NULL when not set (most workouts will leave it unset, especially existing ones).
- **D-08:** After saving, session RPE is displayed in **two places**:
  1. **Block History card** — shown as `"RPE 8"` (or similar) next to the duration line (omit the line silently if NULL, same pattern as duration)
  2. **Workout Detail view** — shown above the notes text (or alongside it)

### Orphaned Per-Set RPE

- **D-09:** The `.input-rpe` input fields that currently render in T2a rows and T1 rows (via `options.noRpe` guard) are **removed**. The `.input-rpe` CSS class can be removed too. No per-set RPE data to preserve — they never saved anything.

### Claude's Discretion

- Section header text: `"Notes & RPE"` vs `"Notes"` (user chose RPE inside Notes section — either label works, planner decides)
- Exact layout of the 1–10 button row: button sizing, spacing, active/selected state style — reuse the `.pr-tab` or `.rep-tab` visual pattern from Phase 25 (pill style)
- Notes draft restoration: populate `document.getElementById('workout-notes').value = draft.notes` in `restoreWorkoutFromDraft()` after the `showView('workout')` call
- Session RPE in the save payload: add `session_rpe: selectedRpe` (integer or null) alongside `notes` in `handleCompleteWorkout`
- DB migration: `ALTER TABLE workouts ADD COLUMN session_rpe INTEGER` — same pattern as Phase 13 (duration) and Phase 20

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Frontend (primary target)
- `frontend/index.html` — all UI changes live here
  - Lines ~1332–1341: `<details id="section-notes">` — RPE button row goes inside `.section-content`, above the textarea; section header update here
  - Lines ~1789–1865: `restoreWorkoutFromDraft()` — add notes textarea population from `draft.notes` here (D-04)
  - Lines ~2658: `sectionIds` array — `'section-notes'` already included; no change needed
  - Lines ~3826–3836: save payload assembly — add `session_rpe` field here (alongside existing `notes` field)
  - Lines ~2745–2752 and ~3586–3591: `.input-rpe` inputs in T2a and T1 rows — remove these (D-09)
  - Lines ~4862+: Workout Detail render — add notes + RPE display above set list (D-01, D-02, D-08)
  - Lines ~5079+: Block History card render — add RPE display alongside duration (D-08)

### Backend
- `api/main.py`
  - Lines ~180–192: `WorkoutCreate` model — add `session_rpe: Optional[int] = None`; add validator for 1–10 range
  - Lines ~794–795: `GET /api/v1/blocks/{id}/workouts` SELECT — add `notes, session_rpe` to the SELECT (D-03)
  - Lines ~266–269: `post_workouts` INSERT — handle `session_rpe` in INSERT (already handles `notes`)

### DB schema
- `api/schema.sql` — add `session_rpe INTEGER` to workouts table definition (for fresh DBs)
- Migration pattern: `ALTER TABLE workouts ADD COLUMN session_rpe INTEGER` (same as Phase 13 / Phase 20)

### Phase 20 context (display patterns)
- `.planning/phases/20-workout-timer/20-CONTEXT.md` — D-13/D-14: how `duration_seconds` was added to the block workouts API and displayed in Block History. `session_rpe` follows the same add-to-SELECT + display-on-card pattern.

### Phase 25 context (pill/button row pattern)
- `.planning/phases/25-strength-progression-chart/025-CONTEXT.md` — D-11/D-12: rep-target pill row pattern. The 1–10 RPE button row should use the same visual style as `.rep-tab` (or `.pr-tab`) pill buttons.

### No external specs
No ADRs or design docs beyond the above.

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `#section-notes` collapsible + `#workout-notes` textarea — already exists. RPE row appends above textarea inside `.section-content`.
- `.pr-tab` CSS class (active/inactive pill style) — reuse or extend as `.rpe-btn` for the 1–10 session RPE button row. Established visual pattern from PR Board and Phase 25.
- `appState.draft.notes` — already persisted to localStorage on input (line ~4029). Draft save already works; only restoration is broken.
- `duration_seconds` display pattern in Block History (Phase 20 D-14) — RPE display follows same omit-if-null rule.
- `apiFetch` — use for any additional data loads in Workout Detail if needed.

### Established Patterns
- Nullable fields added via `ALTER TABLE ... ADD COLUMN` migration — existing workouts get NULL, no data loss.
- Block History workout card render adds one line per non-null field (duration, then RPE will follow same pattern).
- Workout Detail view (`view-workout-detail`) currently shows: title, date, set list. Notes + RPE go above the set list.
- `WorkoutCreate` optional fields pattern: `field: Optional[type] = None` — same as `notes` and `duration_seconds`.
- Pydantic validator pattern: add `@field_validator('session_rpe')` or `model_validator` to enforce 1–10 range.

### Integration Points
- `handleCompleteWorkout()` (lines ~3826–3836): add `session_rpe: appState.selectedRpe ?? null` to payload
- `restoreWorkoutFromDraft()` (line ~1789): add `document.getElementById('workout-notes').value = draft.notes ?? ''` after `showView('workout')` call
- Block History render (lines ~5079+): add `"RPE " + w.session_rpe` line when `w.session_rpe` is not null
- Workout Detail render (lines ~4862+): show RPE badge/line above notes text when `workout.session_rpe` is set
- `GET /api/v1/blocks/{id}/workouts` (line ~795): expand SELECT to include `notes, session_rpe`

</code_context>

<specifics>
## Specific Ideas

- RPE button row: 10 buttons labeled `1` through `10`, same pill style as the rep-target row from Phase 25. Selected state uses `--color-primary` fill. Deselectable by tapping the selected button again.
- Block History card RPE display: `"RPE 8"` label, same font size/weight as the duration line, omitted silently if NULL.
- Notes section in the workout flow: section header changes from `"Notes"` to `"Notes & RPE"` to reflect both inputs.

</specifics>

<deferred>
## Deferred Ideas

- **Per-set RPE persistence** — wiring per-set RPE values to the DB was deferred. The orphaned inputs are being removed; if per-set RPE is wanted in future, it'll be designed from scratch.
- **RPE trends / history** — charting RPE over time (e.g., average RPE per block) is a future analytics feature, separate phase.

</deferred>

---

*Phase: 26-workout-notes-session-rpe*
*Context gathered: 2026-05-29*
