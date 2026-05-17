# Phase 6: Home Screen Dynamic Labels — Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-05-17
**Phase:** 06-home-screen-dynamic-labels
**Areas discussed:** Day button label format, TM grid label format, Other home screen UI improvements

---

## Day Button Label Format

| Option | Description | Selected |
|--------|-------------|----------|
| Two lines: 'Day N' + lift name | Stack 'Day 1' on top, lift name below. Handles long names. Needs a new day-number span. | ✓ |
| Single line: 'Day N - Lift Name' | Simple, minimal HTML change. Overflow risk for long names. | |
| Day number only ('Day 1') | Removes exercise name from button entirely. | |

**User's choice:** Two-line layout — "Day N" on top, exercise name below.

---

| Option | Description | Selected |
|--------|-------------|----------|
| Truncate with ellipsis | Cap lift name at one line, CSS overflow:ellipsis. No layout shift. | ✓ |
| Allow wrap to two lines | Button grows taller. Could make 4 buttons uneven. | |
| You decide | Claude picks — likely ellipsis. | |

**User's choice:** Truncate with ellipsis for long exercise names.

---

| Option | Description | Selected |
|--------|-------------|----------|
| 'Day N' smaller/dimmer, lift name prominent | Visual hierarchy, muted day number. | |
| Both lines same style | No new CSS. Same size and color. | ✓ |
| You decide | Claude picks. | |

**User's choice:** Both lines same style — no hierarchy differentiation.

---

## TM Grid Label Format

| Option | Description | Selected |
|--------|-------------|----------|
| Dynamic name + 'TM': e.g. 'Back Squat TM' | Replace hardcoded labels. Use ellipsis for overflow. | ✓ |
| Dynamic name only, drop 'TM': e.g. 'Back Squat' | Shorter, less overflow. | |
| Keep slot label 'Squat TM' as-is | Only update day buttons in this phase. | |

**User's choice:** Dynamic name + "TM" suffix.

---

| Option | Description | Selected |
|--------|-------------|----------|
| Full name with ellipsis truncation | 'Conventional Deadlift TM' truncates if too long. | ✓ |
| You decide | Claude picks. | |

**User's choice:** Full name with ellipsis truncation.

---

## Other Home Screen UI Improvements

User asked Claude to surface ideas. Four options were presented:

| Option | Description | Selected |
|--------|-------------|----------|
| Week N of 12 in header | Change 'Block 1 — Week 3' to 'Block 1 — Week 3 of 12'. | ✓ |
| Days-this-week counter | Show '2 of 4 days done' near day buttons. | |
| Rest week callout | Show 'Rest Week' label when week is 6 or 12. | ✓ |
| Next day highlight | Visually highlight first unlogged day button. | |

**User's choice:** "Week N of 12" header + rest week callout.

---

| Option | Description | Selected |
|--------|-------------|----------|
| Subtle inline label next to week header | e.g. 'Block 1 — Week 6 of 12 (Rest Week)' appended inline. | ✓ |
| Small banner below the header | Distinct styled pill/element. | |
| You decide | Claude picks. | |

**User's choice:** Inline label — appended to existing week header text, no separate element.

---

## Claude's Discretion

- CSS for the new `day-number` span (font-size, margin, line-height) — same style as `.day-label` per user decision
- CSS `max-width` / overflow constraint on `.tm-label` elements to trigger ellipsis
- Whether `renderEmptyState()` resets `.tm-label` elements back to fallback defaults

## Deferred Ideas

- **Days-this-week counter** (`"2 of 4 days done"`) — reviewed, not selected for Phase 6
- **Next day highlight** (visual distinction for first unlogged day) — reviewed, not selected for Phase 6
