# Phase 28: Volume Tracking (Tonnage) — Context

**Gathered:** 2026-05-31
**Status:** Ready for planning

<domain>
## Phase Boundary

Add per-workout tonnage (sets × reps × weight) to the Block History view. Each workout card in Block History gets a single stat line showing total tonnage for that session — how much total load was lifted across all set types.

**Not in scope:** Tonnage trend charts, per-block tonnage totals, Workout Detail changes, per-lift breakdown, per-set-type breakdown.

</domain>

<decisions>
## Implementation Decisions

### Placement

- **D-01:** Tonnage appears on Block History workout cards as a new stat line — following the same `block-card-line` pattern as the date, duration, and RPE lines.
- **D-02:** Workout Detail view is unchanged. Tonnage on the card is the only surface.
- **D-03:** Position on card: after the RPE line (last secondary stat), before the delete button. Consistent with the existing stat ordering (date → duration → RPE → tonnage).

### Set Scope

- **D-04:** All sets count: `t1_sets`, `t2a_sets`, and `t3_sets`. Formula: `SUM(weight * reps_actual)` across all three tables per `workout_id`. T3 sets logged at `weight = 0` (bodyweight exercises) naturally contribute 0 — no special handling needed.
- **D-05:** `t1_sets` includes all `set_type` values (work_up, rm_attempt, drop, working). No filtering by set type.

### Granularity

- **D-06:** Per-workout scope. Each card shows the total load for that specific workout session only — not cumulative or weekly.

### Aggregation

- **D-07:** Single total tonnage number. No breakdown by T1/T2a/T3 or by lift. One number per card: e.g., "5,820 lbs" (or "Tonnage: 5,820 lbs" — label wording at Claude's discretion).

### Data Strategy

- **D-08:** Tonnage is computed server-side in the `GET /api/v1/blocks/{id}/workouts` endpoint. The existing query at `main.py` line 804 is extended with three LEFT JOINs against subqueries that compute `SUM(weight * reps_actual)` per `workout_id` for each set table. Client receives `tonnage` as a field on each workout object. No new endpoint needed.
- **D-09:** If no sets are recorded for a workout (tonnage = 0 or NULL), the tonnage line is omitted. Same `!= null` pattern used for `duration_seconds` and `session_rpe`.

### Claude's Discretion

- Exact label wording: "5,820 lbs" plain, or with a "Tonnage:" prefix, or similar — match the terse style of the existing `block-card-line` stats (duration shows "45 min" without label; RPE shows "RPE 7" with short prefix).
- Rounding: `Math.round(tonnage)` to nearest pound is appropriate; weights in this app are whole or half-pound values.
- SQL JOIN structure: three `LEFT JOIN (SELECT workout_id, SUM(weight * reps_actual) AS tonnage FROM {table} GROUP BY workout_id)` subqueries, COALESCE to 0, summed in the outer SELECT.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### API — endpoint to extend
- `api/main.py` lines 790–820 — `GET /api/v1/blocks/{id}/workouts` endpoint. The query at line 804 selects `id, week, day, lift, logged_at, duration_seconds, notes, session_rpe` from workouts. Tonnage JOIN goes here.

### API — schema (set tables with weight/reps_actual)
- `api/schema.sql` lines 64–100 — `t1_sets` (weight REAL, reps_actual INTEGER), `t2a_sets` (weight REAL, reps_actual INTEGER), `t3_sets` (weight REAL, reps_actual INTEGER). These are the three tables to JOIN.

### Frontend — Block History card rendering
- `frontend/app.js` lines 3718–3824 — `openBlockHistory()` inner loop. The card build pattern (titleLine, dateLine, durationLine, rpeLine) is the integration point. Tonnage line follows the same `block-card-line` paragraph element pattern. See lines 3738–3794 for the `duration_seconds` and `session_rpe` conditional-render patterns to copy for `tonnage`.

### Prior phase context
- `.planning/phases/26-workout-notes-session-rpe/26-CONTEXT.md` — D-08 point 1: session_rpe display in Block History cards (established the `workout.session_rpe != null` guard pattern used in D-09).

### No external specs
No ADRs or design docs beyond the above.

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `block-card-line` CSS class — existing paragraph class used for date, duration, and RPE secondary stat lines. Use for the tonnage line.
- `workout.session_rpe != null` conditional guard (app.js line 3790) — copy this pattern for `workout.tonnage != null` (D-09).
- `workout.duration_seconds` display pattern (app.js line 3738) — the tonnage line is simpler (no click-to-edit), but the `createElement('p') + className + textContent + card.appendChild()` pattern is identical.

### Established Patterns
- Server-side aggregation via subquery JOINs: `api/workouts.py` uses inline SQL for all data access. The tonnage computation follows the same direct `conn.execute()` style — no ORM.
- `COALESCE(subq.tonnage, 0)` pattern handles LEFT JOIN NULLs when a workout has no sets in a given table.
- `row_to_dict()` in `api/db.py` serializes `sqlite3.Row` to dict. The added `tonnage` float/integer field serializes automatically.

### Integration Points
- `GET /api/v1/blocks/{id}/workouts` (main.py ~line 804): the SQL query is the sole change on the backend. The response list gains `tonnage: float` per item.
- `openBlockHistory()` workout card loop (app.js ~line 3718): add one `if (workout.tonnage != null)` block after the RPE block (line 3795) to append the tonnage `block-card-line` paragraph.

</code_context>

<specifics>
## Specific Ideas

- Tonnage line terse style (matching "RPE 7" brevity): "5,820 lbs" or "Tonnage · 5,820 lbs" — avoid verbose label like "Total Tonnage:"
- The stat appears only when `workout.tonnage != null` and `workout.tonnage > 0` — if a workout somehow has zero load (all bodyweight T3 only), omit the line rather than show "0 lbs"

</specifics>

<deferred>
## Deferred Ideas

- **Tonnage trend chart** — a per-lift tonnage trend over blocks (analogous to Phase 25 strength progression chart). Could live in PR Board. Deferred; the card stat is the v1.3 scope.
- **Per-block tonnage total** — aggregate tonnage across all workouts in a block, shown on the Block History block header. Deferred.
- **Weekly tonnage rollup** — group workout tonnages into a per-week subtotal line. Deferred.

</deferred>

---

*Phase: 28-volume-tracking-tonnage*
*Context gathered: 2026-05-31*
