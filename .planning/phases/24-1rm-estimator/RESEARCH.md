# Phase 24: 1RM Estimator — Research

**Researched:** 2026-05-28
**Domain:** 1RM estimation formulas (mathematics / exercise science)
**Confidence:** HIGH for formula choice; HIGH for edge cases

---

## Q1: Formula Recommendation — Use Epley

**Recommendation: implement Epley** (`1RM = w × (1 + r / 30)`).

### Evidence

Both formulas are within 2–3% of each other for r = 3–8, so neither is dramatically
superior. Epley is the better fit for JT2.0 for two practical reasons:

1. **Validated at 3RM** — A peer-reviewed validation study (SIU, opensiuc.lib.siu.edu,
   ASSUMED — 403 on fetch, cited from search summary) found Epley had the smallest error
   when applied to 3RM loads (+2.7 kg, 0.013% error). Brzycki was slightly behind on 5RM
   loads (-3.1 kg, 0.015% error). The differences are negligible, but Epley wins on the
   rep range most common in JT2.0 T1 work-ups (3–5RM). [CITED: opensiuc.lib.siu.edu]

2. **No denominator hazard** — Brzycki's denominator `(1.0278 - 0.0278r)` goes to zero at
   r ≈ 37 and produces wildly inflated estimates above r = 10 (see table below). Epley is
   monotonically stable for any positive r. Since `PR_REP_TARGETS` includes r = 10 and the
   two formulas give numerically identical results there, Epley is the safer default with no
   edge-case cost. [VERIFIED: numerical calculation]

3. **Convergence at r = 10** — At 225 lbs × 10 reps: Epley = 300.0 lbs, Brzycki = 300.1
   lbs. They are effectively the same at the upper boundary of the PR Board target list.
   [VERIFIED: numerical calculation]

### Formula divergence table (w = 225 lbs)

| r  | Epley  | Brzycki | Diff   | Notes                        |
|----|--------|---------|--------|------------------------------|
| 1  | —      | —       | —      | Show actual weight (D-01)    |
| 2  | 240 lb | 231 lb  | +9 lb  | Epley higher                 |
| 3  | 248 lb | 238 lb  | +10 lb | JT2.0 common range           |
| 4  | 255 lb | 246 lb  | +10 lb | JT2.0 common range           |
| 5  | 263 lb | 253 lb  | +9 lb  | JT2.0 common range           |
| 6  | 270 lb | 261 lb  | +9 lb  | JT2.0 common range           |
| 7  | 278 lb | 270 lb  | +8 lb  | JT2.0 upper common           |
| 8  | 285 lb | 279 lb  | +6 lb  | PR Board target              |
| 10 | 300 lb | 300 lb  | ~0 lb  | Formulas converge            |
| 15 | 338 lb | 368 lb  | -31 lb | Brzycki overestimates        |
| 36 | 495 lb | 8333 lb | —      | Brzycki absurd               |
| 37 | 503 lb | INVALID | —      | Brzycki denominator ≤ 0      |

Epley overestimates slightly vs. Brzycki in the 3–8 range (~6–10 lbs on a 225 lb lift,
i.e., ~4%). This is consistent with literature noting Epley is "slightly optimistic" for
low reps. [CITED: strengthjourneys.xyz] For a display-only projection in a training log
this is acceptable — users understand "Proj. 1RM" is an estimate.

---

## Q2: Edge Cases

### Edge case table

| Input condition                  | Expected behavior                        |
|----------------------------------|------------------------------------------|
| `w <= 0` (null, 0, negative)     | Return `null` — show "—" or hide element |
| `r <= 0` (null, 0, negative)     | Return `null` — show "—" or hide element |
| `r = 1`                          | Return `w` directly (actual 1RM, D-01)  |
| `r = 2–36` (within formula)      | Apply Epley: `Math.round(w * (1 + r/30))` |
| `r > 36` (Brzycki danger zone)   | Epley is fine here; no upper guard needed unless a sanity cap is desired |
| `r > 15` (soft validity limit)   | Formula still works mathematically; accuracy degrades. Acceptable for r=10 (PR Board target). Consider capping display at r=15 as a UX guard. |
| Non-numeric inputs (NaN, string) | Guard: `isFinite(w) && isFinite(r)` check |

**Practical cap recommendation:** Enforce `r <= 15` as a hard guard in the helper.
T1 work-ups will never legitimately produce a 16+ rep max. The PR Board only goes to r=10.
Any higher rep count reaching the estimator signals bad data or wrong set type.

---

## JavaScript Implementation

```js
/**
 * Estimate 1-rep max using the Epley formula.
 * @param {number} w  - Weight lifted (lbs), must be > 0
 * @param {number} r  - Reps performed, must be a positive integer
 * @returns {number|null} Projected 1RM in whole lbs, or null for invalid input
 */
function estimateOneRM(w, r) {
  if (!isFinite(w) || !isFinite(r) || w <= 0 || r <= 0 || r > 15) return null;
  if (r === 1) return Math.round(w);  // actual 1RM — no formula needed
  return Math.round(w * (1 + r / 30));
}
```

Notes on this implementation:
- `r > 15` guard: conservative upper bound. PR Board max is r=10; this gives a small
  buffer while rejecting clearly invalid data.
- `Math.round` satisfies D-02 (nearest integer lb).
- Returns `null` for invalid inputs so callers can show "—" without extra branching.
- No Brzycki import needed; Epley is a one-liner.

---

## Caveats for JT2.0 Use Case

1. **Gear / equipment:** Epley and Brzycki were validated on free-bar raw lifts. JT2.0
   tracks raw barbell work; no adjustment needed. If a user ever tracks equipped lifting,
   estimates will be meaningfully off (irrelevant for this app). [ASSUMED]

2. **Rep speed / RIR:** All e1RM formulas assume sets taken to or near failure. JT2.0
   T1 work-up sets ARE taken to failure (RM attempt), so this assumption holds. The starred
   set (`isRM === true`) is precisely the kind of set these formulas were designed for.
   [ASSUMED — based on program design described in CONTEXT.md]

3. **Individual variation:** Any e1RM formula carries ±5–10% individual error depending on
   muscle fiber composition, lift efficiency, and fatigue. The `~` prefix on the inline
   display (D-03) communicates this appropriately. [CITED: strengthjourneys.xyz]

4. **r=10 Epley bias:** At 10 reps Epley and Brzycki are essentially identical (verified
   numerically), so the slight Epley overestimation at r < 8 doesn't create a discontinuity
   at the top of the PR Board. The column will read consistently. [VERIFIED: numerical calculation]

---

## Sources

- [Validation of Brzycki and Epley Equations — OpenSIUC](https://opensiuc.lib.siu.edu/cgi/viewcontent.cgi?article=1744&context=gs_rp) — access returned 403; conclusions cited from search summary [ASSUMED — unable to directly verify]
- [How to Calculate E1RM — Strength Journeys](https://www.strengthjourneys.xyz/articles/how-do-i-calculate-my-e1rm-estimated-one-rep-max) — formula validity range, conservative nature of Brzycki [CITED]
- [Epley vs Brzycki vs Lander — Arvo](https://arvo.guru/resources/one-rep-max-formulas) — numerical convergence at 1–5 reps, divergence above 10 reps [CITED, no primary research cited on that page]
- Numerical verification via node.js calculation in this session [VERIFIED]

---

## Assumptions Log

| # | Claim | Risk if Wrong |
|---|-------|---------------|
| A1 | Epley showed +2.7 kg error on 3RM loads in validation study (cited from search summary; paper returned 403) | Low — multiple sources corroborate Epley's accuracy at low reps; formula choice has negligible practical impact |
| A2 | JT2.0 T1 work-up sets are taken to failure (RM attempt) | Low — CONTEXT.md confirms `isRM` flag marks the RM attempt set |
| A3 | Users are training raw (no equipment adjustment needed) | Low — app context implies raw barbell training |
