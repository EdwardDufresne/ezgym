# Phase 28: Volume Tracking (Tonnage) — Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-05-31
**Phase:** 28-volume-tracking-tonnage
**Areas discussed:** Placement, Set scope, Granularity, Per-lift vs aggregate

---

## Placement

| Option | Description | Selected |
|--------|-------------|----------|
| PR Board | Add tonnage trend chart below strength progression chart (same lift tabs) | |
| Block History cards | Show per-workout tonnage number on each workout card | ✓ |
| Both — PR Board + Block History | Trend chart in PR Board AND per-workout number on Block History cards | |
| Workout Detail | Show tonnage when opening a specific workout | |

**User's choice:** Block History cards

---

### Placement follow-up: Workout Detail

| Option | Description | Selected |
|--------|-------------|----------|
| Just the card | Tonnage on Block History card only; Workout Detail unchanged | ✓ |
| Card + Detail | Tonnage on card AND breakdown in Workout Detail | |

**User's choice:** Just the card — Workout Detail unchanged.

---

## Set scope

| Option | Description | Selected |
|--------|-------------|----------|
| T1 working sets only | Drop sets + RM attempt; excludes work-up ramp sets | |
| All T1 sets | Work-up ramp + RM + drop sets | |
| T1 + T2a | All programmed barbell/dumbbell work | |
| Everything (T1 + T2a + T3) | All logged sets; T3 bodyweight at weight=0 adds 0 | ✓ |

**User's choice:** Everything — all set tables (t1_sets, t2a_sets, t3_sets), all set_type values.

---

## Granularity

| Option | Description | Selected |
|--------|-------------|----------|
| Per workout | Each card shows that workout's tonnage | ✓ |
| Per week | Each card shows the week's running total | |
| Both — workout + week subtotal | Per-workout AND weekly subtotal in a week header row | |

**User's choice:** Per workout — each card shows its own session total.

---

## Per-lift vs aggregate

| Option | Description | Selected |
|--------|-------------|----------|
| Single total | One number per card; each card is already one lift | ✓ |
| T1 / T2a / T3 breakdown | e.g. "T1: 4,200 / T2a: 1,200 / T3: 420 lbs" | |
| You decide | Claude picks simplest approach for mobile card layout | |

**User's choice:** Single total — no breakdown.

---

## Claude's Discretion

- Exact label wording on the tonnage stat line (e.g., "5,820 lbs" vs "Tonnage · 5,820 lbs") — should match the terse style of RPE line ("RPE 7")
- SQL JOIN structure for the server-side aggregation
- Rounding behavior (Math.round to nearest pound)
- Whether to omit the line when tonnage = 0 vs when tonnage is null

## Deferred Ideas

- **Tonnage trend chart** — per-lift tonnage over blocks in PR Board (analogous to Phase 25 strength chart)
- **Per-block tonnage total** — aggregate on the block header in Block History
- **Weekly tonnage rollup** — per-week subtotal line within Block History
