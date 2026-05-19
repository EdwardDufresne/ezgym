# Phase 6: Home Screen Dynamic Labels — Context

**Gathered:** 2026-05-17
**Status:** Ready for planning

<domain>
## Phase Boundary

Phase 6 delivers frontend-only improvements to `frontend/index.html` — specifically `renderHomeWithBlock()` and the TM grid HTML. No new API endpoints. No new screens. Four targeted changes to the home screen:

1. **Day button labels** — add a "Day N" line above the existing exercise name (two-line layout)
2. **TM grid labels** — replace hardcoded "Squat TM / Bench TM / Deadlift TM / OHP TM" with dynamic names from block's exercise selections
3. **Week header** — append "of 12" to the week display (`"Block 1 — Week 3 of 12"`)
4. **Rest week callout** — append `"(Rest Week)"` inline to the week header when `current_week === 6 || current_week === 12`

</domain>

<decisions>
## Implementation Decisions

### Day Button Layout

- **D-01:** Two-line layout: `"Day N"` on top, exercise name below. Requires adding a new `<span class="day-number">` element (or equivalent) above the existing `.day-label` span inside each `.day-btn`.
- **D-02:** Both lines use the same text style — no size or color differentiation between the day number and lift name lines.
- **D-03:** Exercise name truncates with CSS ellipsis (`overflow: hidden; text-overflow: ellipsis; white-space: nowrap`) if too long for the button width. No text wrapping.
- **D-04:** The `renderHomeWithBlock()` function updates the `day-number` span content to `"Day 1"`, `"Day 2"`, etc. (static — day number matches `data-day` attribute). The `.day-label` span continues to receive the dynamic exercise name from `block.exercise_t1_squat`, etc.

### TM Grid Labels

- **D-05:** TM cell labels become dynamic: `"Back Squat TM"`, `"Barbell Bench Press TM"`, etc. — the block's exercise display name + " TM" suffix.
- **D-06:** Labels use CSS ellipsis truncation for long names — same overflow pattern as day buttons.
- **D-07:** The `.tm-label` element inside each TM cell (currently hardcoded HTML) is updated by `renderHomeWithBlock()` using `block.exercise_t1_squat`, `block.exercise_t1_bench`, `block.exercise_t1_deadlift`, `block.exercise_t1_ohp` with " TM" appended.
- **D-08:** Fallback labels if block data is missing: `"Squat TM"`, `"Bench TM"`, `"Deadlift TM"`, `"OHP TM"` — preserving current hardcoded defaults.

### Week Header Format

- **D-09:** Change `block-week-display` text from `"Block N — Week N"` to `"Block N — Week N of 12"`. Simple string format change in `renderHomeWithBlock()`.
- **D-10:** When `block.current_week === 6 || block.current_week === 12`: append `" (Rest Week)"` inline, e.g. `"Block 1 — Week 6 of 12 (Rest Week)"`. No separate DOM element — same `block-week-display` span, no layout change.

### Claude's Discretion

- Exact CSS for the new `day-number` span (font-size, margin, line-height) — match the visual feel of the existing `.day-label` at the same size. Both lines same style per D-02.
- CSS `max-width` or `width` constraint on `.tm-label` to ensure ellipsis triggers — Claude picks the right value based on TM cell dimensions.
- Whether to update the `renderEmptyState()` function to reset `.tm-label` elements back to fallback text — Claude handles this to keep the reset logic consistent.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Project & Codebase

- `.planning/PROJECT.md` — Project context, stack (vanilla JS, single `index.html`, no build step), hosting, builder profile
- `.planning/ROADMAP.md` — Phase 6 goal (backlog 999.2 promoted to active): dynamic day labels and TM lift names

### Prior Phase Context

- `.planning/phases/02-workout-logging-ui/02-CONTEXT.md` — Phase 2 decisions: `index.html` structure, visual design system (dark theme, electric blue accent, mobile-first)
- `.planning/phases/03-pr-tracking-history/03-CONTEXT.md` — Phase 3 modifications: `renderHomeWithBlock()` introduced, `btn-view-progress` added
- `.planning/phases/04-data-resilience-offline/04-CONTEXT.md` — Phase 4 decisions: inline JS patterns, no abstraction layers

### Key Source Files (read before implementing)

- `frontend/index.html` (lines 1034–1051) — Current `.day-buttons` HTML with `.day-btn` structure and `.day-label` spans
- `frontend/index.html` (lines 1015–1031) — Current `.tm-grid` HTML with hardcoded `.tm-label` elements
- `frontend/index.html` (lines 1885–1933) — `renderHomeWithBlock()` function — all Phase 6 changes land here
- `frontend/index.html` (lines 1935–1953) — `renderEmptyState()` — needs matching reset logic for `.tm-label` elements

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets

- `renderHomeWithBlock(block)` (`frontend/index.html:1885`) — all Phase 6 changes go inside this function; it already dynamically sets `.day-label` content from `block.exercise_t1_*`
- `.day-btn` + `.day-label` pattern — already established; Phase 6 adds a sibling `day-number` span inside each button
- `.tm-cell` + `.tm-label` + `.tm-value` structure — Phase 6 makes `.tm-label` dynamic (currently static HTML text)

### Established Patterns

- Vanilla JS, no framework, no build step — all changes are inline JavaScript and HTML modifications to `index.html`
- `document.querySelector('#tm-squat .tm-value').textContent = ...` pattern — same pattern used for TM labels; Phase 6 applies it to `.tm-label` elements too
- `document.querySelectorAll('.day-btn').forEach(btn => ...)` — existing loop in `renderHomeWithBlock`; Phase 6 extends this loop to set the new day-number span
- Dark theme, electric blue accent — no new colors introduced; rest week callout uses existing text color inline

### Integration Points

- `GET /api/v1/blocks/current` already returns all `exercise_t1_*` fields — no API changes needed
- `renderEmptyState()` currently resets `.tm-value` elements but not `.tm-label` — Phase 6 adds `.tm-label` reset to fallback text in this function
- `block-week-display` element (line ~1900) — Phase 6 changes only the string format of `textContent`; no structural change

</code_context>

<specifics>
## Specific Ideas

- Week header inline rest week: `"Block 1 — Week 6 of 12 (Rest Week)"` — no pill, no banner, no separate element. Appended to existing text.
- Day button: `"Day 1"` on top, exercise name below. Both same size/style — no hierarchy differentiation.
- Ellipsis truncation for both day labels and TM labels — consistent overflow behavior across both elements.
- TM label suffix: `" TM"` appended to exercise name (e.g., `block.exercise_t1_squat + " TM"`).

</specifics>

<deferred>
## Deferred Ideas

- **Days-this-week counter** (`"2 of 4 days done"`) — considered and declined for Phase 6; could be added in a future polish pass
- **Next day highlight** (visually distinguish the first unlogged day button) — considered and declined; straightforward to add later if desired

</deferred>

---

*Phase: 6-home-screen-dynamic-labels*
*Context gathered: 2026-05-17*
