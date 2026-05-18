# Phase 10: Settings Program Blurb — Context

**Gathered:** 2026-05-18
**Status:** Ready for planning

<domain>
## Phase Boundary

Add a static "About J&T 2.0" section to the bottom of the Settings screen — always-visible program description giving users in-app reference about the Jacked & Tan 2.0 structure without leaving the app. No backend work. One HTML change to `frontend/index.html`.

</domain>

<decisions>
## Implementation Decisions

### Display Style
- **D-01:** Always-visible static section — not collapsible. Simpler HTML, no interaction required.
- **D-02:** Use `<div class="settings-section">` wrapper with an `<h3>` heading — matches the T1/T2a/Display section pattern exactly. No new CSS class needed.
- **D-03:** Placed at the bottom of `#view-settings`, after the `#btn-save-tms` button.

### Content
- **D-04:** Heading: "About J&T 2.0"
- **D-05:** Three paragraphs (from spike prototype):
  1. "Jacked & Tan 2.0 is a 12-week strength and hypertrophy program by Cody Lefever. It runs as two 6-week blocks, each ending with rep-max attempts, using a four-day upper/lower split."
  2. "Exercises are organized into three tiers: T1 heavy compounds (squat, bench, deadlift, OHP) with linear periodization, T2 accessory compounds for volume, and T3 isolation work for bodybuilding stimulus."
  3. "The goal is sustainable muscle-building and work capacity — strength follows naturally."
- **D-06:** Include external link "Full program writeup ↗" — accent blue (`.about-link` class or inline `color: var(--color-accent)`), `target="_blank" rel="noopener"`. URL: `https://swoleateveryheight.blogspot.com/2016/07/jacked-tan-20.html`

### Claude's Discretion
- Paragraph text color: `var(--color-text-secondary)` and `font-size: var(--font-size-label)` (14px) — matches spike and secondary text pattern throughout the app.
- Link placement: after the last paragraph, consistent with spike prototype.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Spike Prototype
- `.planning/spikes/006-settings-program-blurb/demo.html` — Both options prototyped side-by-side. Option A (always-visible) is the chosen approach. Use for exact HTML/CSS reference.

### Settings Screen (integration target)
- `frontend/index.html` lines 1240–1301 — Current `#view-settings` HTML. New section inserts after the `#btn-save-tms` button at line 1298, before the closing `</div></div>` at lines 1300–1301.

### Program URL
- `https://swoleateveryheight.blogspot.com/2016/07/jacked-tan-20.html` — External link target (in PROJECT.md as source reference).

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `.settings-section` CSS class (line ~665): already styled with `margin-bottom: var(--space-lg)` and `h3` heading style — use directly, no new CSS needed.
- `--color-text-secondary`, `--font-size-label`, `--color-accent` design tokens: all defined in `:root`, consistent with spike prototype styling.

### Established Patterns
- Settings sections follow: `<div class="settings-section"><h3>[Title]</h3>..content..</div>` — new section follows this exactly.
- External links in the app use `color: var(--color-accent)` and `target="_blank"` — apply same pattern.

### Integration Points
- New HTML block inserts after `<button id="btn-save-tms" ...>` (line 1298) and before the two closing `</div>` tags that end `.container` and `#view-settings`.
- No JS changes required — static content only.
- No backend changes required.

</code_context>

<specifics>
## Specific Ideas

- The spike's Option A HTML is the exact target — planner can lift it almost verbatim, replacing custom `.about-section` class with `.settings-section`.

</specifics>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope.

</deferred>

---

*Phase: 10-settings-program-blurb*
*Context gathered: 2026-05-18*
