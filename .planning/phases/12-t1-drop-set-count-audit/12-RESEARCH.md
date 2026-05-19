# Phase 12: T1 Drop Set Count Audit — Research

**Researched:** 2026-05-19
**Domain:** Python prescription table audit, pytest parametrization
**Confidence:** HIGH

---

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| PRESC-06 | T1 drop/working set count per week matches Lefever source for weeks 1–12 | Lefever fetched directly — current T1_TABLE sets values are CORRECT for all active weeks (1–5, 7–11) |
| TEST-01 | Each corrected prescription table backed by parametrized tests verifying week-by-week values (completion — T1 drop set count column) | Existing `TestT1PrescriptionAll12Weeks.test_sets` tests the sets column but is attributed to requirements.md, not Lefever. Phase 12 adds a Lefever-sourced `_T1_SETS_REF` dict and `TestT1SetsAllActiveWeeks` class following the `_T2A_TABLE_REF` pattern. |
</phase_requirements>

---

## Summary

The Lefever JT2.0 blog post was fetched directly. The T1 drop set count (the `sets` column of `T1_TABLE`) was extracted and compared against the current code in `api/prescription.py`.

**T1_TABLE `sets` values are already correct for all active weeks.** The current values in code (3, 3, 3, 3, 4, None, 5, 5, 5, 3, 3, None) match the Lefever source exactly for weeks 1–5, 6 (rest), 7–11, and 12 (rest). No table correction is needed.

**What this phase does deliver** is the missing test coverage. The existing `TestT1PrescriptionAll12Weeks` class in `test_prescription.py` has a `test_sets` method, but its reference dict (`_T1_TABLE_REF`) is attributed to `requirements.md`, not the Lefever blog post directly. Phase 11 established the pattern that each corrected prescription table should have a dedicated reference dict explicitly sourced from Lefever (e.g., `_T2A_TABLE_REF`). Phase 12 completes TEST-01 for T1 by adding a `_T1_SETS_REF` dict with Lefever attribution and a focused `TestT1SetsAllActiveWeeks` class that asserts the sets count for each active week individually against the Lefever ground truth.

**Primary recommendation:** No changes to `prescription.py`. Add `_T1_SETS_REF` + `TestT1SetsAllActiveWeeks` to `test_prescription.py`. This is a pure test-layer addition: 1 file, no backend edits.

---

## Audit Result: T1_TABLE `sets` Column vs. Lefever

### Lefever Ground Truth (fetched 2026-05-19)

Source: https://swoleateveryheight.blogspot.com/2016/07/jacked-tan-20.html

**Block 1 (weeks 1–5, "3+" = 3 sets total, last is AMRAP):**

| Week | find_rm | Drop Set % | Reps/Set | Sets | Basis |
|------|---------|-----------|---------|------|-------|
| 1 | 10RM | 70% | 6 | 3 | TM |
| 2 | 8RM | 75% | 5 | 3 | TM |
| 3 | 6RM | 80% | 4 | 3 | TM |
| 4 | 4RM | 82.5% | 3 | 3 | TM |
| 5 | 2RM | 85% | 2 | 4 | TM |
| 6 | — | — | — | None | — |

**Block 2 (weeks 7–11, "5+" = 5 sets total, last is AMRAP):**

| Week | find_rm | Drop Set % | Reps/Set | Sets | Basis |
|------|---------|-----------|---------|------|-------|
| 7 | 6RM | 85% | 3 | 5 | RM |
| 8 | 4RM | 85% | 2 | 5 | RM |
| 9 | 2RM | 85% | 1 | 5 | RM |
| 10 | 5RM | 90% | 2 | 3 | RM |
| 11 | 3RM | 90% | 1 | 3 | RM |
| 12 | — | — | — | None | — |

[VERIFIED: https://swoleateveryheight.blogspot.com/2016/07/jacked-tan-20.html — fetched directly 2026-05-19]

### Current Code vs. Lefever

| Week | Lefever sets | Code sets | Match? |
|------|-------------|----------|--------|
| 1 | 3 | 3 | CORRECT |
| 2 | 3 | 3 | CORRECT |
| 3 | 3 | 3 | CORRECT |
| 4 | 3 | 3 | CORRECT |
| 5 | 4 | 4 | CORRECT |
| 6 | None | None | CORRECT (rest week) |
| 7 | 5 | 5 | CORRECT |
| 8 | 5 | 5 | CORRECT |
| 9 | 5 | 5 | CORRECT |
| 10 | 3 | 3 | CORRECT |
| 11 | 3 | 3 | CORRECT |
| 12 | None | None | CORRECT (rest week) |

**Conclusion: T1_TABLE `sets` column requires no edits.** PRESC-06 is met by the existing table. The phase is entirely a test-layer addition.

---

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| T1_TABLE sets values | Backend (prescription.py) | — | Static program constants, no DB |
| T1 sets regression tests | Test layer (test_prescription.py) | — | Pure function, pure test |

---

## Standard Stack

No new packages. This phase edits only one existing file (`test_prescription.py`).

### Existing Infrastructure (confirmed operational)

| Tool | Version | Role |
|------|---------|------|
| Python (pytest) | 9.0.3 | Test runner |
| FastAPI prescription module | in-repo | Table source |

```bash
# Run tests (from /home/edward/git_repos/ezgym/api/)
python3 -m pytest tests/test_prescription.py -v
```

**Current test count:** 223 tests, all passing (post Phase 11).

---

## Package Legitimacy Audit

Not applicable — no new packages installed in this phase.

---

## Architecture Patterns

### System Architecture Diagram

```
Lefever Blog (source of truth)
        |
        v
_T1_SETS_REF (test_prescription.py) ← hardcoded from Lefever
        |
        v
TestT1SetsAllActiveWeeks.test_sets[week]
        |
        v
p.T1_TABLE[week]["sets"] (prescription.py) ← asserted equal
```

### Recommended Project Structure

No structural changes. All work is within:

```
api/tests/
└── test_prescription.py    # add _T1_SETS_REF + TestT1SetsAllActiveWeeks
```

### Pattern 1: Lefever-Sourced Reference Dict + Parametrized Class (from Phase 11)

This is the established pattern from Phase 11 (`_T2A_TABLE_REF` / `TestT2aPrescriptionAll12Weeks`). Phase 12 applies the same pattern to the T1 sets column.

The pattern: a module-level dict hardcoded from the Lefever source (not derived from the implementation), paired with a parametrized class that asserts each field independently. This catches table regressions that circular tests cannot detect.

```python
# Source: api/tests/test_prescription.py — _T2A_TABLE_REF established pattern (Phase 11)

# Reference dict: hardcoded from Lefever. Independent of implementation.
_T1_SETS_REF: dict[int, int | None] = {
    # Active weeks: set count from Lefever JT2.0
    # Source: https://swoleateveryheight.blogspot.com/2016/07/jacked-tan-20.html
    1: 3, 2: 3, 3: 3, 4: 3, 5: 4,
    6: None,    # rest week — no drop sets
    7: 5, 8: 5, 9: 5, 10: 3, 11: 3,
    12: None,   # rest week — no drop sets
}

class TestT1SetsAllActiveWeeks:
    """Parametrized over active weeks 1–5 and 7–11.
    Asserts T1_TABLE["sets"] directly against Lefever JT2.0 source values,
    independent of other T1 fields. Catches set-count regressions that
    circular tests cannot detect.
    """

    _ACTIVE_WEEKS = [1, 2, 3, 4, 5, 7, 8, 9, 10, 11]

    @pytest.mark.parametrize("week", _ACTIVE_WEEKS)
    def test_sets(self, week):
        expected = _T1_SETS_REF[week]
        actual = p.T1_TABLE[week]["sets"]
        assert actual == expected, (
            f"week {week}: sets expected {expected}, got {actual}"
        )
```

**Parametrization IDs:** pytest names each case `test_sets[1]` through `test_sets[11]` — matching the existing T1/T2a test naming convention. A wrong value for week 7 fails `test_sets[7]` specifically.

**Why active weeks only:** Weeks 6 and 12 are rest weeks with `sets=None`. The existing `TestT1PrescriptionAll12Weeks.test_rest_weeks_no_drop_sets` already asserts rest-week fields are None. The focused reference test covers only meaningful set counts.

**Why a separate class (not extending `TestT1PrescriptionAll12Weeks`):** Separation of concerns. `TestT1PrescriptionAll12Weeks` is attributed to `requirements.md`. The new class is explicitly attributed to the Lefever blog post. This matches the T2a precedent where `TestT2aWeightAllMovementsAllWeeks` (circular) and `TestT2aPrescriptionAll12Weeks` (reference) coexist.

### Anti-Patterns to Avoid

- **Editing `TestT1PrescriptionAll12Weeks.test_sets`** — this existing test passes and remains valid. The Phase 12 test is an addition, not a replacement. Both coexist.
- **Changing `_T1_TABLE_REF`** — it already has correct sets values; changing its comment attribution would require re-verifying all other fields it contains. Cleaner to add a focused `_T1_SETS_REF` for the sets column only.
- **Touching `prescription.py`** — T1_TABLE requires no edits. Any change risks introducing a regression.
- **Parametrizing over all 12 weeks** — rest weeks (6, 12) are more cleanly handled by `test_rest_weeks_no_drop_sets` in the existing class. The focused class parametrizes active weeks only (1–5, 7–11).

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Week-specific test failure messages | Custom assertion loop | `@pytest.mark.parametrize` | Standard pytest feature; names each failing case by week ID |

---

## Critical Context: Existing Test Coverage

`TestT1PrescriptionAll12Weeks` (currently in `test_prescription.py`, 72 test cases) already has `test_sets` parametrized over `range(1, 13)`. It references `_T1_TABLE_REF`, which was sourced from `requirements.md`.

Phase 12 adds:
- `_T1_SETS_REF` — a focused, explicitly Lefever-sourced dict for the sets column only (10 active weeks + 2 rest weeks for reference clarity)
- `TestT1SetsAllActiveWeeks` — 10 parametrized test cases (one per active week) that assert against `_T1_SETS_REF`

**Net new test count:** +10 (total moves from 223 to 233)

The existing `TestT1PrescriptionAll12Weeks.test_sets` cases remain in place. The two test classes serve different purposes:
- `TestT1PrescriptionAll12Weeks.test_sets` — asserts against requirements.md-derived `_T1_TABLE_REF`
- `TestT1SetsAllActiveWeeks.test_sets` — asserts against Lefever-sourced `_T1_SETS_REF`

This matches the precedent set by Phase 11 where both `TestT2aWeightAllMovementsAllWeeks` and `TestT2aPrescriptionAll12Weeks` coexist.

---

## Common Pitfalls

### Pitfall 1: Editing prescription.py When No Edit Is Needed
**What goes wrong:** Over-engineering — "auditing" by touching the file even when values are correct, introducing risk of accidental edit.
**Why it happens:** The phase name says "audit" and prior phases (11) corrected tables.
**How to avoid:** T1_TABLE `sets` values are confirmed correct. `prescription.py` is read-only for this phase.
**Warning signs:** If you find yourself editing `prescription.py`, stop and re-read this document.

### Pitfall 2: Removing or Replacing Existing `TestT1PrescriptionAll12Weeks.test_sets`
**What goes wrong:** The 12 existing `test_sets` cases disappear; a future revert of `_T1_TABLE_REF` would lose coverage.
**Why it happens:** The new class looks like a "better" version of the existing test.
**How to avoid:** Both classes coexist. The new class is an addition, not a replacement. This mirrors the Phase 11 D-09 decision for T2a tests.

### Pitfall 3: Parametrizing the New Class Over All 12 Weeks
**What goes wrong:** `_T1_SETS_REF[6]` and `_T1_SETS_REF[12]` would be `None`, and the assertion `p.T1_TABLE[6]["sets"] == None` would pass vacuously — adding test noise without adding meaningful signal.
**Why it happens:** Matching `range(1, 13)` from the existing class for consistency.
**How to avoid:** Use `_ACTIVE_WEEKS = [1, 2, 3, 4, 5, 7, 8, 9, 10, 11]`. Rest week coverage already exists in `test_rest_weeks_no_drop_sets`. Focused active-weeks-only parametrization is intentional and self-documenting.

### Pitfall 4: Week 10 Sets Confusion
**What goes wrong:** Week 10 sets = 3 (not 5 like weeks 7–9). A reader might assume Block 2 uniformly uses 5 sets and write `_T1_SETS_REF[10] = 5`.
**Why it happens:** Weeks 7–9 all have 5 sets; the pattern breaks at week 10.
**How to avoid:** Follow the Lefever table exactly. Weeks 10 and 11 are the "peak" weeks with fewer total sets (3) but higher percentage (90%) — a volume-to-intensity trade.

---

## Code Examples

### Insertion point in test_prescription.py

The new `_T1_SETS_REF` and `TestT1SetsAllActiveWeeks` should be inserted immediately after the `TestT2aPrescriptionAll12Weeks` class and before the T1 section separator comment (`# ===...T1 prescription...===`):

```python
# Source: existing test_prescription.py structure (lines 174–219 after Phase 11 edits)
# After: TestT2aPrescriptionAll12Weeks (ends ~line 216)
# Before: # ===...T1 prescription...=== separator (~line 219)
```

### Final `_T1_SETS_REF` dict

```python
# T1 drop set count — from Lefever JT2.0 source
# Source: https://swoleateveryheight.blogspot.com/2016/07/jacked-tan-20.html
# Interpretation: Option A (three-total) — "3+" = 3 sets total, last is AMRAP.
# Only active weeks listed; rest weeks (6, 12) have sets=None (tested elsewhere).
_T1_SETS_REF: dict[int, int] = {
    1: 3, 2: 3, 3: 3, 4: 3, 5: 4,   # Block 1 (TM-based)
    7: 5, 8: 5, 9: 5, 10: 3, 11: 3,  # Block 2 (RM-based)
}


class TestT1SetsAllActiveWeeks:
    """Parametrized over active weeks 1–5 and 7–11.
    Asserts T1_TABLE["sets"] directly against Lefever JT2.0 source values,
    independent of other T1 fields. Catches set-count regressions that
    the existing requirements.md-sourced _T1_TABLE_REF tests cannot independently surface.
    """

    @pytest.mark.parametrize("week", sorted(_T1_SETS_REF))
    def test_sets(self, week):
        expected = _T1_SETS_REF[week]
        actual = p.T1_TABLE[week]["sets"]
        assert actual == expected, (
            f"week {week}: sets expected {expected}, got {actual}"
        )
```

### Verification command

```bash
cd /home/edward/git_repos/ezgym/api && python3 -m pytest tests/test_prescription.py -v 2>&1 | tail -5
# Expected: 233 passed (223 existing + 10 new)
```

---

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `_T1_TABLE_REF` attributed to requirements.md | `_T1_SETS_REF` explicitly attributed to Lefever blog | Phase 12 | T1 sets column now independently anchored to source-of-truth |
| No dedicated T1 sets Lefever reference test | `TestT1SetsAllActiveWeeks` parametrized over 10 active weeks | Phase 12 | Future T1_TABLE sets regression caught by named, week-specific test |

---

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | The WebFetch extraction of Lefever T1 sets is accurate: Block 1 = (3,3,3,3,4), Block 2 = (5,5,5,3,3) | Audit Result | All existing code happens to pass; wrong source values would miss actual errors |

**Mitigation for A1:** The Lefever values returned by WebFetch match the existing `_T1_TABLE_REF` values sourced from requirements.md (which was hand-transcribed from Lefever). Cross-source agreement reduces risk. The decision to interpret "3+" as 3-total (Option A) is a locked decision from Phase 1 Plan 02 and is not under audit.

**If this table is otherwise empty:** All other claims were verified directly from the codebase or the Lefever source.

---

## Open Questions

None. The audit is unambiguous: table correct, test addition required.

---

## Environment Availability

Step 2.6: SKIPPED (no external dependencies — all changes are within existing test file with existing tooling).

Confirmed:
- `python3 -m pytest` available and operational (pytest 9.0.3)
- 223 tests passing before Phase 12

---

## Validation Architecture

Note: `workflow.nyquist_validation` is explicitly `false` in `.planning/config.json`. This section is skipped per protocol.

---

## Security Domain

Not applicable. This phase adds static test assertions only. No auth, no data validation, no cryptography, no network endpoints.

---

## Sources

### Primary (HIGH confidence)
- `https://swoleateveryheight.blogspot.com/2016/07/jacked-tan-20.html` — Lefever JT2.0 blog post, fetched directly 2026-05-19. T1 Block 1 and Block 2 drop set counts extracted. [VERIFIED]

### Secondary (HIGH confidence)
- `api/prescription.py` lines 33–47 — T1_TABLE read directly; all active week sets values documented [VERIFIED: codebase]
- `api/tests/test_prescription.py` lines 220–320 — `_T1_TABLE_REF` and `TestT1PrescriptionAll12Weeks` read directly; existing test structure and insertion point identified [VERIFIED: codebase]
- `api/tests/test_prescription.py` lines 174–219 — `_T2A_TABLE_REF` and `TestT2aPrescriptionAll12Weeks` read directly; pattern to replicate [VERIFIED: codebase]
- `.planning/phases/11-t2a-t3-prescription-audit/11-RESEARCH.md` — Phase 11 research read directly; established pattern documented [VERIFIED: codebase]

---

## Metadata

**Confidence breakdown:**
- T1_TABLE sets column correctness: HIGH — confirmed by direct Lefever fetch; matches existing code exactly
- Test insertion pattern: HIGH — read directly from existing test file; follows Phase 11 precedent
- No prescription.py edits needed: HIGH — all 10 active weeks confirmed correct

**Research date:** 2026-05-19
**Valid until:** 2027-05-19 (static program constants; Lefever blog content is stable)
