---
spike: 002
name: program-table-corrections
type: standard
validates: "Given T1_TABLE in prescription.py, when audited against user spec, then all weeks match and week 6 gets a T1-skip flag"
verdict: VALIDATED
related: [001-work-up-rm-ux]
tags: [prescription, backend, t1-table, week6]
---

# Spike 002: program-table-corrections

## What This Validates

Given: The T1_TABLE dict in api/prescription.py (weeks 1–12).
When: Each row is compared against the user's stated spec (find_rm, drop_basis, drop_pct, drop_reps).
Then: All mismatches are identified and the required fix is clear.

## Research

No external dependencies — pure logic audit against user's stated spec.

Spec source: user description in spike prompt (JT2.0 custom variant).

Set counts (sets per week) were NOT specified by the user and are not audited here.

## Audit Results

| Week | find_rm | basis | pct    | reps | Match? |
|------|---------|-------|--------|------|--------|
| 1    | 10      | tm    | 70%    | 6    | ✓      |
| 2    | 8       | tm    | 75%    | 5    | ✓      |
| 3    | 6       | tm    | 80%    | 4    | ✓      |
| 4    | 4       | tm    | 82.5%  | 3    | ✓      |
| 5    | 2       | tm    | 85%    | 2    | ✓      |
| 6    | **None**| None  | None   | None | ✗ — current has find_rm=1 |
| 7    | 6       | rm    | 85%    | 3    | ✓      |
| 8    | 4       | rm    | 85%    | 2    | ✓      |
| 9    | 2       | rm    | 85%    | 1    | ✓      |
| 10   | 5       | rm    | 90%    | 2    | ✓      |
| 11   | 3       | rm    | 90%    | 1    | ✓      |
| 12   | 1       | None  | None   | None | ✓ (1RM test, no drops) |

## How to Run

```bash
python3 .planning/spikes/002-program-table-corrections/audit.py
```

## Investigation Trail

- Ran systematic comparison of all 12 weeks against spec.
- 11/12 weeks match exactly.
- Week 6: current find_rm=1 would render a "Find your 1RM today" work-up section —
  but user spec says no T1 at all (pure T3 rest week).

## Results

VALIDATED — one fix required:

**prescription.py line 40, week 6:**
```python
# Before
6:  {"find_rm": 1, "drop_set_basis": None, ...}
# After
6:  {"find_rm": None, "drop_set_basis": None, ...}
```

**Downstream impact:**
- `build_prescription()` must guard on `find_rm is None` to skip T1 assembly entirely for week 6.
- Frontend prescription endpoint response must omit the `t1` key (or return `{"t1": {"skip": true}}`).
- Frontend must check for this skip flag before rendering the work-up section.
- T2a must also be suppressed for week 6 (spec: "no T1 or T2a"). The T2A_TABLE already
  returns `{"rest": True}` for week 6 — that part is already correct.
