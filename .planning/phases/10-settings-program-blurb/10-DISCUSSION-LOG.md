# Phase 10: Settings Program Blurb — Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-05-18
**Phase:** 10-settings-program-blurb
**Areas discussed:** Display style, External link

---

## Display style

| Option | Description | Selected |
|--------|-------------|----------|
| Always visible | Static section always shown below Save TM button. Simpler HTML, no interaction needed. | ✓ |
| Collapsible `<details>` | Hidden by default, user taps to expand. Matches Manage Block collapsible pattern. | |

**User's choice:** Always visible

**Follow-up — Section wrapper:**

| Option | Description | Selected |
|--------|-------------|----------|
| `settings-section` wrapper | `<div class="settings-section">` with h3 — consistent with T1/T2a/Display sections. No new CSS. | ✓ |
| Custom `.about-section` class | New CSS class with border-top + top margin (as in spike prototype). | |

**User's choice:** Use `settings-section` wrapper

**Notes:** No new CSS class needed — the existing `.settings-section` pattern covers it.

---

## External link

| Option | Description | Selected |
|--------|-------------|----------|
| Include link | "Full program writeup ↗" in accent blue, opens new tab with `target="_blank" rel="noopener"` | ✓ |
| Text only | Three paragraphs, no external link | |

**User's choice:** Include the link

**Notes:** URL is `https://swoleateveryheight.blogspot.com/2016/07/jacked-tan-20.html` — already in PROJECT.md as source reference.

---

## Claude's Discretion

- Paragraph text color: `var(--color-text-secondary)`, `font-size: var(--font-size-label)` (14px) — matches secondary text pattern throughout app.
- Link placement: after the last paragraph, consistent with spike prototype.

## Deferred Ideas

None.
