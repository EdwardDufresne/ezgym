# Phase 20: Workout Timer — Context

**Gathered:** 2026-05-21
**Status:** Ready for planning

<domain>
## Phase Boundary

Add an elapsed workout timer to the active workout page: a sticky bar at the top that counts up from zero, auto-starts on the first set `[✓]` completion, is pauseable/resumable, editable before saving (via a Complete Workout confirmation modal), and editable post-save (inline in Block History). Duration is persisted to the `workouts` table and displayed per-workout in Block History.

New additions required:
- `[✓]` complete buttons on T1 work-up set rows (currently these have no such button)
- `duration_seconds` column in the `workouts` DB table
- Backend: `duration_seconds` field in `POST /api/v1/workouts` payload + `GET /api/v1/blocks/{id}/workouts` response
- Backend: new endpoint for post-save duration edit (PATCH or PUT)
- Frontend: sticky timer bar, Complete Workout modal, Block History inline duration edit

</domain>

<decisions>
## Implementation Decisions

### Timer Placement (sticky bar)

- **D-01:** Timer is a **sticky bar** (`position: sticky; top: 0`) within `#view-workout` — stays visible as user scrolls through T1 work-up, drop sets, T2a, T3 sections.
- **D-02:** Bar layout: elapsed time (left) + pause/resume button (right). Always one-tap accessible, no expand/collapse.
- **D-03:** Timer bar is **visible immediately** when the workout view opens, showing `0:00`. Timer is in an "unstarted" state — it does not count up until the first `[✓]` tap. No layout shift when timer starts.

### Start Trigger

- **D-04:** Timer starts on the **first `[✓]` button click on any set row** — T1 work-up sets, T2a sets, T3 sets. First tap across any section, whichever comes first.
- **D-05:** T1 work-up set rows currently have no `[✓]` button. **Add a `[✓]` button to each work-up row**, placed to the **left of the star icon** (the star marks the RM attempt). These buttons are new UI elements specific to Phase 20.
- **D-06:** `[✓]` on T1 work-up rows is **visual-only** (row gets a checked/dimmed state). No DB side-effects — work-up sets are submitted all-at-once at workout completion. The only functional effect is starting the workout timer on the first tap.
- **D-07:** Timer **pause** freezes the elapsed time display. **Resume** continues counting from the paused value. Standard stopwatch behavior. Draft (localStorage) persists elapsed time and paused state so it survives page refresh/tab backgrounding.

### Edit-After-Completion

- **D-08:** Duration is editable **both** before saving (pre-save modal) and after saving (post-save inline edit in Block History).
- **D-09:** **Pre-save edit** — tapping "Complete Workout" opens a **"Complete Workout?" confirmation modal** showing the final elapsed time with an editable input. User can adjust the duration (e.g., subtract phone-call dead time) before confirming. Confirmed value is included in the `POST /api/v1/workouts` payload as `duration_seconds`.
- **D-10:** **Post-save edit** — in the Block History workout card, the duration line is **tap-to-edit inline**. Tapping it converts to an input field; user edits and taps Save. Requires a new backend endpoint (e.g., `PATCH /api/v1/workouts/{id}/duration`).

### DB Schema

- **D-11:** Add `duration_seconds INTEGER` column to `workouts` table. Nullable — existing workouts have `NULL` (no duration). Migration: `ALTER TABLE workouts ADD COLUMN duration_seconds INTEGER;` — standard SQLite pattern used in Phase 13.
- **D-12:** `POST /api/v1/workouts` body model (`WorkoutCreate`) gains optional `duration_seconds: Optional[int] = None` field.
- **D-13:** `GET /api/v1/blocks/{id}/workouts` response includes `duration_seconds` per workout entry.

### Block History Display

- **D-14:** Duration displayed as a separate line under the date in each Block History workout card (e.g., "47m" or "1h 23m"). Old workouts with `NULL` duration: no duration line shown (omit silently, don't show "—").

### Claude's Discretion

- Timer bar color/styling: dark background matching `--color-bg: #111111`, white elapsed text, accent-colored pause button — consistent with FAB timer styling
- Elapsed timer implementation: new `createElapsedTimer()` factory (separate from existing `createTimer()` which counts down). Store `workoutTimerStartedAt` (epoch ms) + `workoutTimerPausedAccumulatedMs` in draft for accurate elapsed calculation across backgrounding/refresh
- Duration format: `formatDuration(seconds)` → "47m" for < 1hr, "1h 23m" for >= 1hr
- Complete Workout modal: reuse existing `<dialog>` pattern (`showConfirmDialog()` or similar modal element); show elapsed time + `<input type="number">` for manual adjustment
- `PATCH /api/v1/workouts/{id}/duration` endpoint: accepts `{"duration_seconds": N}`, updates the column, returns 204 or the updated workout

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Frontend (primary target)
- `frontend/index.html` — entire app UI; all timer UI changes here
  - Lines ~730–810: existing FAB timer CSS (reference for styling patterns)
  - Lines ~1507–1523: FAB timer HTML structure
  - Lines ~3813–3881: `createTimer()` factory (countdown — reference for new elapsed timer factory)
  - Lines ~3474–3650: `handleCompleteWorkout()` — where pre-save modal integrates
  - Lines ~4715–4760: Block History workout card rendering — where duration display + inline edit integrates
  - Lines ~2480+: draft initialization structure — where `workoutTimerStartedAt` field needs to be added

### Backend (requires changes)
- `api/main.py`
  - Lines ~167–178: `WorkoutCreate` model — add `duration_seconds: Optional[int] = None`
  - Lines ~749–763: `get_block_workouts` — add `duration_seconds` to SELECT and return
  - Lines ~869–940: `post_workouts` — handle `duration_seconds` in INSERT
  - New: `PATCH /api/v1/workouts/{id}/duration` endpoint (to be added)

### DB schema
- `api/schema.sql` — add `duration_seconds INTEGER` to workouts table definition (for fresh DBs)
- Migration: `ALTER TABLE workouts ADD COLUMN duration_seconds INTEGER;` — needed for existing DBs (same pattern as Phase 13)

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `createTimer(updateDisplay, onComplete)` — existing countdown timer factory (lines 3813–3881). New `createElapsedTimer()` follows the same factory pattern but counts UP; reuses the `visibilitychange` backgrounding logic.
- `showConfirmDialog({title, body, confirmLabel, isDestructive, onConfirm})` — existing confirm dialog pattern (Phase 7). Reuse for Complete Workout modal, or extend with custom body (duration input field).
- `saveDraft()` / `appState.draft` — existing draft persistence in localStorage. Add `workoutTimerStartedAt`, `workoutTimerPausedAccumulatedMs`, `workoutTimerRunning` to draft.
- `apiWrite()` — routes mutations through the offline write queue. Use for `PATCH /api/v1/workouts/{id}/duration` too.
- `formatTime(seconds)` — existing time formatter (used by rest timer). May need `formatDuration(seconds)` variant for "47m" / "1h 23m" display format.

### Established Patterns
- T1 work-up row structure: each row has weight input + reps input + star button (`[★]`). New `[✓]` button goes LEFT of the star. Style consistent with existing `[✓]` buttons in T2a/T3 set rows.
- `markSectionComplete(sectionId, summaryText)` — called when user completes a section. Does NOT need to be touched for the timer trigger — the timer trigger is on individual set `[✓]` clicks, not section completion.
- FAB timer (`#fab-timer`) is `position: fixed; bottom: X; right: Y` — separate from the new sticky workout timer. Both coexist.
- `#view-workout` scroll container — sticky timer bar as a direct child will stick to the top of the view boundary.

### Integration Points
- `handleCompleteWorkout()` — add pre-save modal step before `postWorkout(payload)` call; include `duration_seconds` in payload.
- Block History workout card rendering (lines ~4715–4760) — add duration line and inline-edit handler after `dateLine`.
- T1 work-up section HTML — add `[✓]` buttons to `workUpSets` row render function.
- `post_workouts` in `api/main.py` — insert `duration_seconds` alongside existing fields.

</code_context>

<specifics>
## Specific Ideas

- `[✓]` on T1 work-up row: placed to the LEFT of the star icon. Visual-only; toggles a "checked" CSS class on the row (dimmed or strikethrough). The timer starts on the first such tap (or first T2a/T3 `[✓]` — whichever comes first).
- Complete Workout modal: shows "Workout duration: 1h 23m" with an editable field. Similar in structure to the Advance Week preview dialog (openAdvanceWeekDialog).
- Block History inline edit: tap the "47m" duration line → converts to a small `<input type="number">` (minutes). User types new value → taps Save → calls `PATCH /api/v1/workouts/{id}/duration`.
- Duration format: "47m" (< 60 min), "1h 23m" (>= 60 min). Input for editing in minutes (simpler than seconds for the user).

</specifics>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope.

</deferred>

---

*Phase: 20-workout-timer*
*Context gathered: 2026-05-21*
