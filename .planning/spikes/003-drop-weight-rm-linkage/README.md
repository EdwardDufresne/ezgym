---
spike: 003
name: drop-weight-rm-linkage
type: standard
validates: "Given the merged work-up section, when the user stars a set in Block 2 week 7, then the drop section auto-calculates 85% of that weight and renders correctly for all week/RM combinations"
verdict: VALIDATED
related: [001-work-up-rm-ux, 002-program-table-corrections]
tags: [t1, drop-sets, calculation, rm-weight, block2]
---

# Spike 003: drop-weight-rm-linkage

## What This Validates

Given: A merged work-up section where the user stars one set as their RM attempt.
When: The drop/working set section reads the starred set's weight and applies `round_to_5(weight × pct)`.
Then: The correct drop weight renders for all weeks — TM-based (weeks 1–5) and RM-based (weeks 7–11).

## Research

The existing frontend already implements the split logic at `index.html:2791`:
```js
const basis = t1Presc.drop_set_basis;
const dropWeight = basis === 'rm'
  ? roundToNearest5(rmWeight * t1Presc.drop_set_pct)
  : roundToNearest5(t1Presc.tm * t1Presc.drop_set_pct);
```

In the new model, `rmWeight` = weight from the starred work-up row. No formula change — only the
data source changes (old: dedicated RM input; new: starred row in the merged section).

## How to Run

```bash
python3 .planning/spikes/003-drop-weight-rm-linkage/verify.py
```

## Verified Calculations

### Block 1 — TM-based (TM = 285 lbs, independent of today's RM)

| Week | Pct  | Drop weight | Reps | Sets |
|------|------|-------------|------|------|
| 1    | 70%  | 200 lbs     | 6    | 3    |
| 2    | 75%  | 215 lbs     | 5    | 3    |
| 3    | 80%  | 230 lbs     | 4    | 3    |
| 4    | 82.5%| 235 lbs     | 3    | 3    |
| 5    | 85%  | 240 lbs     | 2    | 4    |

### Block 2 — RM-based (drop = starred weight × pct)

| Week | Pct  | RM today | Drop weight | Reps | Sets |
|------|------|----------|-------------|------|------|
| 7    | 85%  | 285 lbs  | 240 lbs     | 3    | 5    |
| 8    | 85%  | 280 lbs  | 240 lbs     | 2    | 5    |
| 9    | 85%  | 280 lbs  | 240 lbs     | 1    | 5    |
| 10   | 90%  | 280 lbs  | 250 lbs     | 2    | 3    |
| 11   | 90%  | 280 lbs  | 250 lbs     | 1    | 3    |

## Investigation Trail

### Edge cases tested

**Failed attempt (reps_actual < find_rm):**
Week 7, targets 6RM, loads 285 lbs, gets 4 reps (fails). Stars 285 anyway.
- Drop = round_to_5(285 × 0.85) = 240 lbs. Correct — weight drives the drop, not reps.
- rep_maxes records reps_actual=4, weight=285 → logged as a 4RM at 285. Correct.
- `update_rep_maxes()` already handles this correctly (filters on set_type='rm_attempt', reps_actual).

**Non-round RM weight:**
282 lbs × 0.85 = 239.7 → round_to_5 = 240 lbs. Correct.

**Multiple heavy sets (no clear peak):**
User stars the weight they consider their RM attempt. Only one star allowed at a time.
If unstarred, drop section shows locked state (Spike 001 confirmed this UX).

## Results

VALIDATED. All calculations correct across all 10 active weeks.

**Key findings for the build:**

1. **No formula change needed.** The existing `roundToNearest5(rmWeight × pct)` logic is correct.
   Only the source of `rmWeight` changes: from a dedicated input → starred row's weight field.

2. **Weight drives drop, not reps.** Even on a failed attempt, the weight of the starred row
   is used for drop calculation. This is correct and matches training intuition.

3. **Block 1 drops can render immediately** (TM is known from block data; no RM needed).
   Drop section can unlock as soon as any set is starred — no need to wait for a specific weight.

4. **Block 2 drops stay locked** until the starred set has a weight entered.
   This is the correct UX (already implemented in Spike 001 demo).

5. **set_type mapping:**
   - Starred row → `set_type: 'rm_attempt'` (unchanged from existing DB schema)
   - Non-starred rows → `set_type: 'work_up'` (new value, backward-compatible)
   - `update_rep_maxes()` already filters `set_type='rm_attempt'` — no change needed there.
