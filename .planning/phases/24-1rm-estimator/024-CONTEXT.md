# Phase 24: 1RM Estimator — Context

**Gathered:** 2026-05-28
**Status:** Ready for planning

<domain>
## Phase Boundary

Add projected 1-rep-max estimates to two surfaces:

1. **PR Board — new column:** A "Proj. 1RM" column (5th column) in the PR Board table. Each row (1RM–10RM) shows the theoretical 1RM projected from that row's all-time best performance at that rep count. Per-row: the 5RM row projects from the best 5RM; the 3RM row from the best 3RM; etc.

2. **Workout screen — inline after RM star:** When the user taps the star (★) to mark a work-up set as the RM attempt, a "Projected 1RM: ~X lbs" line appears live in the work-up section. Updates again when the user changes weight/reps on the starred set (on `change`/`blur`). Disappears if the user un-stars without re-starring.

No new API endpoints needed. All computation is client-side, using data already available:
- PR Board: the `recordsMap` built by `renderPRBoard(lift)` from `/api/v1/rep-maxes/{lift}` already has weight + reps per row.
- Workout inline: the `workUpSets[]` module-level array already holds the starred set's weight and reps.

</domain>

<decisions>
## Implementation Decisions

### Formula

- **D-01:** Use the **Epley formula** as the default estimation: `1RM = w × (1 + r / 30)` for r ≥ 2.
  - For r = 1 (actual 1RM logged): show the actual weight directly — no formula needed.
  - Researcher must confirm Epley is appropriate for the 3–8 rep range typical of JT2.0 T1 work-ups, and whether Brzycki (`w / (1.0278 - 0.0278r)`) is a better fit. Either formula is fine; the decision is which to implement.
- **D-02:** Round projected values to the **nearest integer lb** (do not round to nearest 5). Existing PR data shows exact weights; stay consistent.
- **D-03:** Prefix inline workout display with `~` to signal estimation: `"Projected 1RM: ~275 lbs"`. PR Board column does not need the `~` prefix — it's implied by the "Proj. 1RM" column header.

### PR Board Column

- **D-04:** Add a 5th `<th>Proj. 1RM</th>` column to the PR table header (after Block).
- **D-05:** In `renderPRBoard(lift)`, for each rep target row:
  - If no record exists → `td.textContent = '—'`
  - If `reps === 1` → show `record.weight + ' lbs'` (actual, no formula)
  - If `reps >= 2` → compute Epley from `record.weight` and `reps`; show result + ' lbs'
- **D-06:** Column is read-only. No styling distinction between actual and projected needed — the column header "Proj. 1RM" and the `reps=1` row context make it clear.

### Workout Inline Display

- **D-07:** Add a dedicated `<div id="t1-proj-rm">` element at the end of the work-up section content (appended last inside `renderWorkUpSection()`). This element is inside `.section-content` and gets rebuilt on each `renderWorkUpSection()` call.
- **D-08:** In `renderWorkUpSection()`, after rendering all set rows and the "+ Add set" button, scan `workUpSets` for the starred set. If found and has valid numeric `weight` and `reps`:
  - Show `"Projected 1RM: ~X lbs"` (use Epley for reps ≥ 2; actual weight for reps = 1)
  - Style: secondary text color (`var(--color-text-secondary)`), small font, left-aligned
- **D-09:** For weight/reps `change`/`blur` events on the starred set row (`makeWorkUpRow`), also update the projection. Implementation: call a small `updateProjRMDisplay()` helper that reads current `workUpSets`, finds the starred set, and updates `document.getElementById('t1-proj-rm')` in place — avoids a full `renderWorkUpSection()` re-render on every field change.
- **D-10:** The projection element is hidden (or shows empty string) when no set is starred, or when the starred set has no numeric weight/reps yet.

### No T2b Analog

- **D-11:** T2b work-up sets (`t2bWorkUpSets`) do NOT get a projected 1RM display. T2b exercises are supplemental/secondary; 1RM estimation is meaningful for T1 barbell main lifts only. T2a is TM-based and excluded too.

### Claude's Discretion

- Formula implementation: `Math.round(w * (1 + r / 30))` for Epley (or researcher-confirmed alternative)
- Where the T2b work-up section renders (starting at line ~3008): leave untouched
- Whether to show "—" or hide the element entirely when no starred set: show "—" or hide — planner/executor decides based on layout
- PR Board column width: let it auto-size; consistent with existing columns

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Frontend (primary target)
- `frontend/index.html` — all changes live here
  - Lines ~1449–1476: PR Board HTML — `<table class="pr-table">` with `<thead>` and `<tbody id="pr-board-tbody">` — add 5th `<th>` here
  - Lines ~4350–4420: `renderPRBoard(lift)` JS — add Proj. 1RM column cell to each row here
  - Lines ~2824–2887: `makeWorkUpRow(idx, set)` — add `change`/`blur` → `updateProjRMDisplay()` calls here
  - Lines ~2912–2955: `renderWorkUpSection(t1)` — append `#t1-proj-rm` element at end of content here
  - Lines ~1278–1284: Work-up section HTML (`<details id="section-work-up">`) — for reference; no structural changes needed

### No backend changes required
- No new API endpoints. No schema changes. No model changes.

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `recordsMap[reps]` — already built in `renderPRBoard(lift)` (line ~4369). Keys are rep counts (integers), values are `{weight, date, block_number}`. Proj. 1RM column reads directly from this map.
- `workUpSets[]` — module-level array (line ~1687). Each entry: `{weight, reps, isRM}`. Inline proj. reads the entry where `isRM === true`.
- `var(--color-text-secondary)` — secondary text CSS variable used throughout for muted/informational text. Use for the inline projection label.

### Patterns
- `renderPRBoard` builds `<tr>` elements by iterating `PR_REP_TARGETS = [1, 2, 3, 4, 5, 6, 8, 10]`. The Proj. 1RM `<td>` is the 4th `tr.appendChild()` call per row (after Target, Weight, Date, Block).
- `makeWorkUpRow` builds each work-up set row. The `change`/`blur` handlers currently call `saveDraft()` — add `updateProjRMDisplay()` call in the same handlers (only when `workUpSets[idx].isRM` is true, or unconditionally since `updateProjRMDisplay` checks for the starred set itself).
- `renderWorkUpSection` sets `content.innerHTML = ''` then appends: name header (optional), set rows, "+ Add set" button. Proj. 1RM element appends last.

### Integration Points
- Star click in `makeWorkUpRow` already calls `renderWorkUpSection()` — the projection element is rebuilt automatically on each re-render. No extra hook needed for star toggles.
- For input field changes: star click already handles the re-render; but weight/reps `change`/`blur` do NOT call `renderWorkUpSection()`. Those handlers only update `workUpSets[idx]` and `saveDraft()`. Add `updateProjRMDisplay()` there.

</code_context>

<research_needed>
## Research Tasks for Downstream Researcher

1. **Formula validation** — Confirm whether Epley (`w × (1 + r/30)`) or Brzycki (`w / (1.0278 - 0.0278r)`) is more accurate for the 3–8 rep range typical of T1 work-ups in a strength program like JT2.0. Sources: peer-reviewed comparisons of 1RM estimation formulas. Recommend one formula for implementation.
2. **Edge cases** — How to handle: `reps = 0`, very high reps (> 15), or negative Brzycki denominator (Brzycki breaks at r > 36). Implementation should guard against invalid inputs.

</research_needed>

<deferred>
## Deferred Ideas

- Manual 1RM calculator (user enters arbitrary weight/reps) — not in this phase; history-driven only
- T2a 1RM projection — T2a uses TMs and doesn't track rep-maxes in the same way; deferred
- Cross-block trend (1RM estimate over time chart) — belongs in Phase 25 (Strength Progression Chart)
- Round-to-nearest-5 lbs option — not needed; exact integer is fine for this feature

</deferred>

---

*Phase: 24-1rm-estimator*
*Context gathered: 2026-05-28*
