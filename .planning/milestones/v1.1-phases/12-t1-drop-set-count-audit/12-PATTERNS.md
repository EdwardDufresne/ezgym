# Phase 12: T1 Drop Set Count Audit - Pattern Map

**Mapped:** 2026-05-19
**Files analyzed:** 1 (modified only)
**Analogs found:** 1 / 1

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|------|-----------|----------------|---------------|
| `api/tests/test_prescription.py` | test | batch (parametrized assertions) | `api/tests/test_prescription.py` lines 174–216 (`_T2A_TABLE_REF` + `TestT2aPrescriptionAll12Weeks`) | exact — same file, same pattern, same phase precedent |

## Pattern Assignments

### `api/tests/test_prescription.py` (test, batch parametrized assertions)

**Analog:** `api/tests/test_prescription.py` lines 174–216 — `_T2A_TABLE_REF` + `TestT2aPrescriptionAll12Weeks` (added in Phase 11)

**Imports pattern** (lines 19–21) — no new imports required; `pytest` and `prescription as p` already present:
```python
import pytest

import prescription as p
```

**Reference dict pattern** (lines 180–194) — module-level dict, hardcoded from Lefever, independent of implementation:
```python
# Authoritative T2a table from Lefever JT2.0 blog post
# https://swoleateveryheight.blogspot.com/2016/07/jacked-tan-20.html
_T2A_TABLE_REF = {
    #  week: (reps, pct, sets)
    1:  (10, 0.50,  4),
    2:  (8,  0.60,  4),
    3:  (6,  0.70,  4),
    4:  (4,  0.75,  5),
    5:  (2,  0.80,  7),
    6:  (None, None, None),
    7:  (6,  0.70,  5),
    8:  (5,  0.75,  5),
    9:  (4,  0.80,  5),
    10: (3,  0.825, 6),
    11: (2,  0.85,  7),
    12: (None, None, None),
}
```

Copy this pattern for `_T1_SETS_REF`: a module-level dict, sourced from Lefever, containing only the active weeks (1–5, 7–11) mapping `week -> int`. The type annotation is `dict[int, int]` (no `None` values — rest weeks are excluded from this focused dict, unlike `_T2A_TABLE_REF` which included rest weeks as `None` tuples).

**Class pattern** (lines 197–216) — parametrized class with `@pytest.mark.parametrize("week", range(1, 13))` and single-field assertion per method:
```python
class TestT2aPrescriptionAll12Weeks:
    """Parametrized over weeks 1–12. Asserts T2A_TABLE values directly against
    Lefever JT2.0 source (independent of calculation logic). Catches table
    regressions that circular tests cannot detect."""

    @pytest.mark.parametrize("week", range(1, 13))
    def test_sets(self, week):
        expected = _T2A_TABLE_REF[week][2]
        actual = p.T2A_TABLE[week]["sets"]
        assert actual == expected, f"week {week}: sets expected {expected}, got {actual}"
```

For Phase 12, the class scope is narrower — active weeks only. Use `sorted(_T1_SETS_REF)` as the parametrize argument (resolves to `[1, 2, 3, 4, 5, 7, 8, 9, 10, 11]`) so the parametrize list is derived from the dict rather than hardcoded separately:
```python
@pytest.mark.parametrize("week", sorted(_T1_SETS_REF))
def test_sets(self, week):
    expected = _T1_SETS_REF[week]
    actual = p.T1_TABLE[week]["sets"]
    assert actual == expected, (
        f"week {week}: sets expected {expected}, got {actual}"
    )
```

**Section separator pattern** (lines 174–176 and 219–221) — section headers use `# ===...===` banners with a blank line above and below:
```python
# ===========================================================================
# T2a table reference — all 12 weeks
# ===========================================================================
```
The new block follows the same banner style and is inserted after `TestT2aPrescriptionAll12Weeks` (currently ending ~line 216) and before the existing `# ===========================================================================\n# T1 prescription — all 12 weeks\n# ===========================================================================` separator at ~line 219.

**Existing T1 reference dict pattern** (lines 223–239) — `_T1_TABLE_REF` is attributed to `requirements.md`, not Lefever. It contains all 12 weeks as tuples `(find_rm, basis, pct, reps, sets, amrap)`. The new `_T1_SETS_REF` is a separate, focused dict attributed explicitly to the Lefever blog post. Both coexist; do not modify `_T1_TABLE_REF`.

**Existing T1 test class** (lines 242–294) — `TestT1PrescriptionAll12Weeks.test_sets` (lines 287–294) already parametrizes over `range(1, 13)` against `_T1_TABLE_REF[week][4]`. The new `TestT1SetsAllActiveWeeks` is an addition, not a replacement. Both classes remain.

**Insertion point** — after line 216 (end of `TestT2aPrescriptionAll12Weeks`) and before line 219 (T1 section separator comment). No blank lines between the `TestT2aPrescriptionAll12Weeks` closing brace and the new section separator are required beyond the standard two blank lines Python convention.

## Shared Patterns

### Module-Level Reference Dict Attribution
**Source:** `api/tests/test_prescription.py` lines 178–179
**Apply to:** `_T1_SETS_REF` dict header comment
```python
# Authoritative T2a table from Lefever JT2.0 blog post
# https://swoleateveryheight.blogspot.com/2016/07/jacked-tan-20.html
```
Replicate for T1 sets: attribute to same Lefever URL, note the column being tested (drop set count), and note the interpretation decision (Option A: "3+" = 3 sets total).

### Assertion Message Format
**Source:** `api/tests/test_prescription.py` line 204
**Apply to:** `TestT1SetsAllActiveWeeks.test_sets`
```python
assert actual == expected, f"week {week}: sets expected {expected}, got {actual}"
```
Exact format — `f"week {week}: {field} expected {expected}, got {actual}"` — used consistently across all parametrized test methods in this file.

### Direct Table Access Pattern
**Source:** `api/tests/test_prescription.py` lines 203, 215
**Apply to:** `TestT1SetsAllActiveWeeks.test_sets`
```python
actual = p.T2A_TABLE[week]["sets"]
```
Access the table constant directly (`p.T1_TABLE[week]["sets"]`), not via the `get_t1_prescription()` function. This tests the table data in isolation — independent of any calculation wrapping.

## No Analog Found

None. The pattern is fully established in the same file by Phase 11.

## Metadata

**Analog search scope:** `api/tests/test_prescription.py` (single file, in-situ pattern)
**Files scanned:** 1
**Pattern extraction date:** 2026-05-19
