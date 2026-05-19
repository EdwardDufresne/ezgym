# Phase 7: Restart History Management — Context

**Gathered:** 2026-05-17
**Status:** Ready for planning

<domain>
## Phase Boundary

Phase 7 delivers three restart controls (week rewind, block restart, full cycle restart) and a full history management system (drill-in workout detail view with inline edit/delete per set, confirmation dialogs on all destructive actions). History is always preserved — restarts close/duplicate blocks, never delete data. All changes to T1 set data trigger PR recalculation from remaining history.

No new workout logging features. No new blocks/TMs setup flow. Builds on existing block summary, block history, and rep_maxes infrastructure.

</domain>

<decisions>
## Implementation Decisions

### Restart Semantics

- **D-01:** "Restart block" = close the current block with status `abandoned` (new status alongside `active` and `completed`), then create a new block inheriting the exact T1 + T2a TMs from the abandoned block. New block starts at week 1. Old block is preserved in block history with status `abandoned` — clearly distinct from `completed`.
- **D-02:** The new block created by a restart does NOT prompt for TM entry — TMs are copied exactly. No user friction for a simple restart.
- **D-03:** "Rewind week" = decrement `current_week` by 1 on the current block. Workouts already logged for the rewound week stay in the database as historical records. The home screen will show the week as active again (the 4-day guard in `advance-week` will need re-logging). No data deletion.
- **D-04:** "Restart cycle" (full 12-week cycle) = same mechanism as D-01 block restart — close current block as `abandoned`, open new block with same TMs at week 1. The framing in UI differs ("Restart full program" vs "Restart block") but the backend operation is identical.
- **D-05:** All three restart levels are in scope for this phase: week rewind, block restart, full cycle restart.

### Delete & Edit Scope

- **D-06:** Every individual set record (t1_sets, t2a_sets, t3_sets rows) is independently editable and deletable. Granularity is per-set, not per-workout.
- **D-07:** Navigation flow: Block History → tap a workout day entry → opens a new Workout Detail view → sets listed inline → tap a set to edit weight/reps in-place, or delete with confirmation.
- **D-08:** The Workout Detail view is a new screen (new `<div id="view-workout-detail">` section in `index.html`), navigated to from the block history screen. Back button returns to block history.
- **D-09:** Inline editing: tapping a set makes its weight and reps fields editable in-place. A Save button confirms. No modal — changes are visible on the same screen.
- **D-10:** All destructive actions (delete set, delete workout, restart block, rewind week) require a confirmation dialog before execution. Per garage-gym use context (sweaty hands, high accidental tap rate).

### PR Recalculation

- **D-11:** When any t1_set is deleted or its weight is edited, the API recalculates PRs from the full remaining history for the affected lift and rep-target combination. Both `is_alltime` flag and block-level PRs are re-evaluated.
- **D-12:** Recalculation applies to both delete and edit operations — any write to a t1_set triggers a PR check for that lift.
- **D-13:** The recalculation logic re-scans all remaining t1_sets for the affected lift/reps pair, finds the new maximum, and updates `rep_maxes` accordingly. If the deleted/edited set was the only PR record, the PR may be demoted or removed.

### UI Entry Points

- **D-14:** Restart controls (Restart block, Rewind week, Restart cycle) live on the existing block summary screen — the current "in progress" view that the user reaches from the home screen "View progress" button.
- **D-15:** Controls are grouped in a collapsible "Manage this block" section at the bottom of the block summary screen. The section is collapsed by default; expanding it reveals the three action buttons.
- **D-16:** History editing entry point: Block History screen (already accessible from home screen "Block History" button) → tap a day entry to drill into Workout Detail view.

### Claude's Discretion

- API endpoint design for edit/delete: Claude picks the cleanest REST shape (e.g., `PUT /api/v1/sets/{type}/{id}`, `DELETE /api/v1/sets/{type}/{id}`, `DELETE /api/v1/workouts/{id}`). The `type` param distinguishes t1/t2a/t3.
- New `abandoned` status on blocks: Claude decides whether this is an additional column value or a separate boolean flag, based on the simplest migration from the existing schema.
- Workout Detail view layout: Claude designs the set list structure consistent with the existing workout screen visual system (dark theme, electric blue accent, same font sizing, 44px tap targets).
- Confirmation dialog implementation: Claude picks between a browser `confirm()` call vs. a custom modal — custom modal preferred for visual consistency with the existing draft recovery modal pattern.
- PR recalculation function: factored as a helper `_recalculate_rep_maxes(conn, lift, reps)` called within the mutating transaction — same pattern as `_update_rep_maxes` from Phase 3.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Project & Architecture
- `.planning/PROJECT.md` — Project context, stack (vanilla JS, FastAPI, SQLite, no ORM, no build step), hosting, builder profile
- `.planning/ROADMAP.md` — Phase 7 backlog origin (999.3) with original ideas; progress table showing v1.0 complete phases

### Schema & Data Model
- `api/schema.sql` — All table definitions; `blocks` (status field to extend with `abandoned`), `workouts`, `t1_sets`, `t2a_sets`, `t3_sets`, `rep_maxes` (workout_id FK); cascade behavior
- `api/main.py` — All existing block lifecycle endpoints; `advance_week` guard logic (4-day requirement); `POST /api/v1/workouts` handler with PR update; existing block status transitions

### Prior Phase Decisions
- `.planning/phases/04-data-resilience-offline/04-CONTEXT.md` — Write queue and offline handling; destructive/mutating API calls need the same write queue treatment (D-02, D-03, D-04 from Phase 4)
- `.planning/phases/03-pr-tracking-history/03-CONTEXT.md` — `rep_maxes` schema decisions (D-01, D-03, D-04); `_update_rep_maxes` pattern; `is_alltime` flag logic

### Frontend Patterns
- `frontend/index.html` — Existing view system (`VIEWS` array, `showView()`), block summary screen (`#view-block-summary`), block history screen (`#view-block-history`); draft recovery modal pattern (reference for confirmation dialog implementation)

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `api/main.py` — `advance_week()`, `complete_block()`, `create_block()` — restart block reuses `create_block()` logic with TMs copied from the abandoned block; rewind week uses a new `rewind_week()` helper similar to `advance_week()`
- `frontend/index.html` — `showView()` / history.pushState navigation pattern — new Workout Detail view slots into the existing `VIEWS` array; back-button behavior is already handled
- Draft recovery modal — CSS/UX pattern for confirmation dialogs (blocking overlay, primary + destructive button pair)

### Established Patterns
- SQLite via Python stdlib `sqlite3`; no ORM; `conn.execute()` with explicit transactions for multi-table atomicity
- Vanilla JS, single `index.html`, no build step — all new screens are new `<div class="view">` sections
- Dark theme, electric blue accent (`--color-accent`), `--space-*` sizing variables, 44px minimum tap targets
- `apiWrite()` wrapper for POST/PUT/DELETE — write queue integration (Phase 4); all mutating calls from Phase 7 go through `apiWrite()`
- Error handling: `{"error": "...", "code": "..."}` response shape for all API errors

### Integration Points
- Block summary screen (`#view-block-summary`) — Phase 7 adds collapsible "Manage this block" section; existing footer (`#block-summary-footer`) with "Start new block" button stays as-is
- Block history screen (`#view-block-history`, `#block-history-list`) — Phase 7 makes workout entries tappable/navigable to Workout Detail view
- `POST /api/v1/workouts` PR update logic — Phase 7 extracts recalculation into a reusable helper callable on edit/delete
- `rep_maxes` table — Phase 7 adds recalculation path on mutation; existing `is_alltime` update logic from Phase 3 becomes a sub-call of the new recalculation helper

</code_context>

<specifics>
## Specific Ideas

- Confirmation dialog pattern: custom modal (consistent with draft recovery modal), not `browser.confirm()`. Two-button pattern: primary action (red/destructive for deletes, accent for restarts) + "Cancel" secondary.
- "Manage this block" section should be visually separated (e.g., a horizontal rule + muted label) and collapsed by default — no accidental taps during normal review of block summary.
- Block history status display: blocks with status `abandoned` should show a distinct badge ("Abandoned") so the user can see restart history at a glance.

</specifics>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope.

</deferred>

---

*Phase: 7-restart-history-management*
*Context gathered: 2026-05-17*
