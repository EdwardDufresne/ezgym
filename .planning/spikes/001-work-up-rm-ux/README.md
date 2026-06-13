---
spike: 001
name: work-up-rm-ux
type: standard
validates: "Given a T1 session, when I work up from the bar to my RM in one section, then I can add sets freely, star the peak set, and the drop section auto-calculates weight correctly"
verdict: VALIDATED
related: [003-drop-weight-rm-linkage]
tags: [ui, t1, ux, sections, set-type]
---

# Spike 001: work-up-rm-ux

## What This Validates

Given: A T1 workout screen with a merged "Work Up to RM" section (replaces the
separate Warm-Up + RM Attempt sections).

When: The user adds sets freely (any weight/reps), then taps ★ on the peak set
to mark it as their RM attempt.

Then: The "T1 Drop/Working Sets" section unlocks and auto-fills the correct weight
(TM × pct for weeks 1–5, RM × pct for weeks 7–11).

## Research

**Current model:** 3 sections — T1 Warm-Up, T1 RM Attempt, T1 Drop Sets.
Warm-up section has pre-filled rows (40%/55%/70% of TM); RM section has a single
weight+reps input with "Log RM" button; transitions are gated by "Mark Complete".

**New model:** 2 sections — "T1 — Work Up to {N}RM" + "T1 Drop/Working Sets".
Work-up section is fully free-form (add as many sets as needed). User marks
the RM attempt via a ★ star icon on any row.

**Approaches for RM identification:**

| Approach | Result |
|----------|--------|
| Auto-detect (heaviest set) | Fails for failed attempts or multiple heavy sets |
| Star/toggle per row | Explicit, handles all edge cases |
| "Last set = RM" convention | Breaks if user adds post-RM notes |
| Target-reps match | Ambiguous at high warmup weights |

**Chosen:** Row-level star toggle. Maps to `set_type: 'rm_attempt'` for the starred row,
`set_type: 'work_up'` for all others. Backward-compatible with existing `set_type: 'warmup'`.

## How to Run

Open in any browser (no server needed):

```
open .planning/spikes/001-work-up-rm-ux/demo.html
```

Or with Python:
```
python3 -m http.server 8099 --directory .planning/spikes/001-work-up-rm-ux
# then visit http://localhost:8099/demo.html
```

## What to Expect

- Week 1 (TM-based drops): Add sets, star one, drop section shows `roundTo5(285 × 0.70) = 200 lbs`
- Week 7 (RM-based drops): Star a 285 lb set → drops show `roundTo5(285 × 0.85) = 240 lbs`
- Week 6: T1 sections hidden — shows "Rest Week — No T1 or T2a" banner
- Week 12: Work-up section shows "1RM TEST" pill, no drop section appears
- "Mark RM Section Complete" button disabled until a set is starred

## Investigation Trail

- Built merged section with free-form set rows (weight + reps inputs, ★ star, ✕ delete).
- Added delete confirmation: centered modal with Cancel / Remove — user confirmed this feels right.
- Tested all scenario weeks: TM-based drops (wk 1), RM-based drops (wk 7/10), rest (wk 6), 1RM test (wk 12).

## Results

VALIDATED. User confirmed the design feels good. Key findings:

- **Star icon** is the right mechanism for identifying the RM attempt — explicit, handles failed sets.
- **New set_type** needed: `'work_up'` for non-RM rows in the merged section. `'rm_attempt'` stays for the starred row.
- **Delete requires confirmation** — centered modal preferred over bottom sheet.
- **Week 6**: T1 must be fully hidden (no work-up section, no drops) — confirmed by REST banner feeling correct.
- **Week 12**: 1RM TEST pill + no drop section is the right treatment.
- Pre-filled warmup rows (40/55/70% of TM) are dropped entirely — user prefers entering weights manually as they warm up.
