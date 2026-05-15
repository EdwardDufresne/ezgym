# Phase 3: PR Tracking & History — Context

**Gathered:** 2026-05-15
**Status:** Ready for planning

<domain>
## Phase Boundary

Phase 3 delivers: automatic PR detection after each workout, a PR board screen, a block summary screen, a block history screen, and live PR reference data in the workout screen (all-time RM before RM attempts; Block 1 target-to-beat in Block 2 weeks).

Phase 3 modifies both the Phase 1 backend (`api/main.py`) and the Phase 2 frontend (`frontend/index.html`). It does not change the API contract — all required endpoints and the `rep_maxes` table schema were designed in Phase 1; Phase 3 implements the update logic and builds the UI screens.

</domain>

<decisions>
## Implementation Decisions

### PR Detection & rep_maxes Update

- **D-01:** PR detection logic is added to `api/main.py` by Phase 3, triggered inside the existing `POST /api/v1/workouts` handler. The update must be atomic — same SQLite transaction as the workout save so no orphaned workout rows exist without PR state.
- **D-02:** Scope is T1 rep maxes only (1/2/3/4/5/6/8/10RM per lift). T2a and T3 performance are not tracked as PRs.
- **D-03:** `rep_maxes` table tracks three categories: all-time (`is_alltime = 1`), block-level (best within current block), and weekly (best per week). The `is_alltime` flag is updated on insert — if new weight > previous all-time for that lift/rep-target pair, set `is_alltime = 1` and clear the flag on the previous record.
- **D-04:** `POST /api/v1/workouts` response already returns new PRs set. Phase 3 ensures the response includes both `new_alltime_prs` and `new_block_prs` arrays so the frontend can drive the celebration modal.

### Workout Screen PR Display (index.html modification)

- **D-05:** Phase 3 directly edits `frontend/index.html` to add PR display elements to the T1 RM section. No Phase 2 stub coordination needed.
- **D-06:** Elements to add to the RM section:
  - All-time PR reference line: `"All-time [N]RM: [weight] lbs — [date]"` (shown before RM attempt; hidden if no prior record)
  - Block 1 target-to-beat line (Block 2 weeks 7–11 only): `"Block 1 [N]RM: [weight] lbs — beat this today"` (hidden if not Block 2 or no prior Block 1 record)
- **D-07:** This data comes from the prescription endpoint (`GET /api/v1/prescription/{week}/{day}`) which already specifies returning all-time PR and block comparison. Phase 3 ensures the backend populates this and the frontend renders it.

### Mid-Block Progress View

- **D-08:** The block summary screen works for both completed and in-progress blocks. When viewing a current in-progress block, it shows whatever data is available so far (e.g., weeks 1–4 RM performance, partial T2a progression).
- **D-09:** A separate **"View progress"** button is added to the home screen (alongside the existing "View PRs" and "Block history" buttons). This extends `UI-01`. The button navigates to the current block's summary. If no active block exists, the button is hidden.
- **D-10:** The block summary screen URL/state distinguishes in-progress from completed (e.g., no "Start new block" button shown mid-block; headings reflect current week rather than implying completion).

### PR Board

- **D-11:** Static table — one row per rep target (1/2/3/4/5/6/8/10RM), sorted ascending by rep target. Shows only the current all-time best for each rep target. Columns: Rep Target | Weight | Date | Block.
- **D-12:** No interactive column sort, no drill-down into PR history. View-only. Matches `requirements.md` spec exactly.
- **D-13:** PR board is tabbed by lift: Squat / Bench / Deadlift / OHP. If no PR exists for a rep target, the row is either omitted or shows "—".

### Claude's Discretion

- **PR update implementation pattern:** Claude picks the cleanest structure (inline handler vs. helper function). Recommendation: `_update_rep_maxes(conn, workout_id)` helper called within the `POST /workouts` transaction — keeps the handler lean and the PR logic independently testable.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Project & Requirements
- `.planning/PROJECT.md` — Project context, stack, hosting, builder profile
- `.planning/REQUIREMENTS.md` — Full v1 requirements; PR-01 through PR-08, API-13, API-14, UI-01 (home screen — Phase 3 adds "View progress" button)
- `.planning/ROADMAP.md` — Phase 3 goal, success criteria, requirements mapped

### Program Spec (Source of Truth)
- `requirements.md` (repo root) — PR tracking spec (§ "PR tracking"), data model tables (`rep_maxes`, `workouts`, `t1_sets`), API endpoint behaviors for `POST /api/v1/workouts` and `GET /api/v1/prescription/{week}/{day}`, frontend screen specs for PR board, block summary, block history

### Prior Phase Context
- `.planning/phases/1-prescription-engine/1-CONTEXT.md` — Phase 1 decisions: SQLite connection pattern, API response structure, error handling, data model design
- `.planning/phases/2-workout-logging/2-CONTEXT.md` — Phase 2 decisions: workout screen section layout, home screen structure, PR celebration modal scope

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `api/main.py` (Phase 1): SQLite connection pattern, workout save handler, `rep_maxes` table already created in schema — Phase 3 adds the update logic and read endpoints
- `frontend/index.html` (Phase 2): Workout screen RM section — Phase 3 adds PR display elements; home screen — Phase 3 adds "View progress" button; PR celebration modal scaffold (Phase 2 may have stubbed this per PR-07)

### Established Patterns
- SQLite via Python stdlib `sqlite3` — no ORM; direct `conn.execute()` calls; same pattern for rep_maxes queries
- Vanilla JS, single `index.html` — no component abstraction; Phase 3 adds new screen sections and toggle-visibility logic inline
- API response JSON with ISO 8601 timestamps, `{"error": "...", "code": "..."}` for errors — maintain this in new endpoints

### Integration Points
- `POST /api/v1/workouts` → Phase 3 adds rep_maxes update within its transaction; response extended with `new_alltime_prs` / `new_block_prs` arrays
- `GET /api/v1/prescription/{week}/{day}` → Phase 3 ensures backend populates `alltime_pr` and `block1_target` fields from rep_maxes; frontend renders them
- Home screen "View progress" button → navigates to block summary screen using current block's ID
- Block summary screen → must handle both `completed_at IS NULL` (in-progress) and `completed_at IS NOT NULL` (done) states

</code_context>

<specifics>
## Specific Ideas

- Home screen gains a third navigation button: "View progress" (current block) joins "View PRs" (PR board) and "Block history". All three are present at the same time when a block is active. "View progress" is hidden when no active block.
- Block summary mid-block shows current week number prominently so it's clear the block isn't complete (e.g., "Block 1 · Week 4 of 12 — in progress").
- PR board rows where no PR exists for a rep target show "—" in the Weight/Date/Block columns rather than omitting the row — keeps the table structure consistent regardless of training history.

</specifics>

<deferred>
## Deferred Ideas

- **PR history drill-down** — Tapping a PR board row to see progression over time (e.g., "5RM: 235→245→255 across 3 blocks") — not in Phase 3; v2 backlog
- **T2a/T3 performance PRs** — Tracking T2a weight progression or T3 MRS performance as "PRs" on a separate board — out of scope for v1; only T1 rep maxes are tracked
- **Interactive column sort on PR board** — Sorting by weight or date — not needed for 8 rows; omitted

</deferred>

---

*Phase: 3-PR Tracking & History*
*Context gathered: 2026-05-15*
