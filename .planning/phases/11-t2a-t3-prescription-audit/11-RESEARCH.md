# Phase 11: T2a & T3 Prescription Audit — Research

**Researched:** 2026-05-18
**Domain:** Python prescription tables, pytest parametrization, vanilla JS focus/blur UX
**Confidence:** HIGH

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

**Audit Approach**
- D-01: Clean discovery audit — researcher fetches the Lefever blog post and reads the T2a and T3 tables directly. No pre-known discrepancies. Every value in T2A_TABLE and T3_TABLE is compared against the source.
- D-02: Both T2a and T3 tables must be checked. T2a: verify `reps`, `pct`, and `sets` per week. T3: verify `rep_target` and `mrs_count` per week.

**T2a Audit Scope**
- D-03: Audit all 10 active T2a weeks (1–5, 7–11). Weeks 6 and 12 are confirmed rest weeks (pct=None, already correct) — verify they remain unchanged.
- D-04: Both blocks use the same T2a percentage table; TMs are updated at the Block 1→2 transition. Researcher should confirm the blog repeats the same table for Block 2 (not a different scheme).
- **FINDING: D-04 is INCORRECT. See critical discrepancy below.**

**T3 Audit Scope**
- D-05: Audit all 10 active T3 weeks (1–6, 8–11). Weeks 7 and 12 are rest weeks — verify they remain None.
- D-06: T3A and T3B currently share one `mrs_count` per week in T3_TABLE. Researcher must verify whether Lefever specifies the same count for both tiers or different. If different, the table structure needs a per-tier split.
- **FINDING: D-06 resolved — Lefever specifies identical MRS count for T3A and T3B. No per-tier split needed.**

**Test Structure**
- D-07: Add a `_T2A_TABLE_REF` hardcoded reference dict in `test_prescription.py` (like `_T1_TABLE_REF`) populated with Lefever values. Add a parametrized test class that asserts each `T2A_TABLE[week]` field matches the reference — any future wrong value fails a named, week-specific test.
- D-08: The existing `_T3_TABLE_REF` dict in `test_prescription.py` was derived from `requirements.md`, not directly from Lefever. Researcher must update it if Lefever values differ.
- **FINDING: D-08 — T3_TABLE_REF is CORRECT. Lefever values match requirements.md for T3.**
- D-09: Do NOT remove or replace the existing circular T2a tests (`TestT2aWeightAllMovementsAllWeeks`). They test calculation correctness; the new `_T2A_TABLE_REF` tests add independent value assertions. Both serve different purposes.

**T3 Rep Pre-fill (UI)**
- D-10: Pre-fill the reps input for ALL T3 set rows (RM find set + all MRS rows) with the week's `rep_target` from T3_TABLE.
- D-11: Focus-clear / blur-restore behavior: on focus → clear the input; on blur → if the user left the field empty (no new value entered), restore the programmed rep target. If the user typed a value, keep it.
- D-12: This behavior applies only to T3 rep fields in Phase 11. The same pattern for T1 and T2 pre-filled fields is deferred.

### Claude's Discretion
- Test class naming and parametrize ID format for the new `_T2A_TABLE_REF` tests — follow the existing `_T1_TABLE_REF` / `TestT1PrescriptionAll12Weeks` pattern exactly.
- If T3A/T3B mrs_count must be split into separate table keys, Claude chooses the field names. **FINDING: No split needed — single mrs_count per week is correct.**

### Deferred Ideas (OUT OF SCOPE)
- Global focus-clear/blur-restore for T1 and T2 pre-filled weight/rep fields — captured for a separate phase after Phase 11.
</user_constraints>

---

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| PRESC-01 | T2a weekly prescription shows correct set counts for each of weeks 1–12 per Lefever source | Lefever verified — Block 2 sets are WRONG in current code (weeks 7–11) |
| PRESC-02 | T2a weekly prescription shows correct rep targets for each of weeks 1–12 per Lefever source | Lefever verified — Block 2 reps are WRONG in current code (weeks 7–11) |
| PRESC-03 | T2a weekly prescription shows correct weight percentages for each of weeks 1–12 per Lefever source | Lefever verified — Block 2 percentages are WRONG in current code (weeks 7–11) |
| PRESC-04 | T3A set count per session is correct across all weeks per Lefever source | Lefever verified — current T3_TABLE mrs_count=3 for all active weeks is CORRECT |
| PRESC-05 | T3B set count per session is correct across all weeks per Lefever source | Lefever verified — T3B shares the same mrs_count as T3A (both = 3). CORRECT. |
| TEST-01 | Each corrected prescription table backed by parametrized tests verifying week-by-week values | _T1_TABLE_REF pattern exists; _T2A_TABLE_REF must be added; _T3_TABLE_REF needs no update |
</phase_requirements>

---

## Summary

The Lefever JT2.0 blog post was fetched and read directly. The T2a and T3 tables were extracted and compared against the current code in `api/prescription.py`.

**T3_TABLE is completely correct** — all rep_target and mrs_count values match Lefever exactly, including T3A/T3B sharing the same mrs_count (both = 3 for all active weeks). No table changes are needed for T3. The existing `_T3_TABLE_REF` in `test_prescription.py` is also correct and does not need updating.

**T2A_TABLE has significant errors in Block 2 (weeks 7–11).** Decision D-04 was incorrect: Lefever does NOT mirror Block 1 percentages in Block 2. Block 2 uses a completely different progression (higher percentages, different rep targets, different set counts — a progressive overload scheme). The current code mirrors Block 1 values into weeks 7–11, which is wrong. All five Block 2 active weeks must be corrected.

The T3 rep pre-fill UI is straightforward: `makeSetRow` is currently called with `null` for `repsVal` on all T3 rows. The `rep_target` from the prescription API response is already passed into `renderT3Section` but not used for pre-fill. The fix is to pass `t3.t3a.rep_target` / `t3.t3b.rep_target` as `repsVal` when creating rows, then add focus/blur event listeners for the ghost-value behavior.

**Primary recommendation:** Fix T2A_TABLE weeks 7–11 in prescription.py, add `_T2A_TABLE_REF` tests, update `_T2A_PCT` in the existing circular test helper, and wire T3 rep pre-fill in renderT3Section.

---

## Critical Discrepancy: T2A_TABLE Block 2 is Wrong

This is the most important finding in this research. The Lefever source confirms Block 2 T2a is a DIFFERENT progression, not a mirror of Block 1.

### Lefever Ground Truth vs. Current Code

**Block 1 (weeks 1–5, 6=rest) — ALL CORRECT:**

| Week | Lefever reps | Lefever pct | Lefever sets | Code reps | Code pct | Code sets | Match? |
|------|-------------|-------------|--------------|-----------|----------|-----------|--------|
| 1 | 10 | 50% | 4 | 10 | 0.50 | 4 | CORRECT |
| 2 | 8 | 60% | 4 | 8 | 0.60 | 4 | CORRECT |
| 3 | 6 | 70% | 4 | 6 | 0.70 | 4 | CORRECT |
| 4 | 4 | 75% | 5 | 4 | 0.75 | 5 | CORRECT |
| 5 | 2 | 80% | 7 | 2 | 0.80 | 7 | CORRECT |
| 6 | Rest | — | — | None | None | None | CORRECT |

**Block 2 (weeks 7–11, 12=rest) — ALL WRONG:**

| Week | Lefever reps | Lefever pct | Lefever sets | Code reps | Code pct | Code sets | Match? |
|------|-------------|-------------|--------------|-----------|----------|-----------|--------|
| 7 | 6 | 70% | 5 | 10 | 0.50 | 4 | WRONG (all 3 fields) |
| 8 | 5 | 75% | 5 | 8 | 0.60 | 4 | WRONG (all 3 fields) |
| 9 | 4 | 80% | 5 | 6 | 0.70 | 4 | WRONG (all 3 fields) |
| 10 | 3 | 82.5% | 6 | 4 | 0.75 | 5 | WRONG (all 3 fields) |
| 11 | 2 | 85% | 7 | 2 | 0.80 | 7 | reps OK, pct WRONG, sets OK |
| 12 | Rest | — | — | None | None | None | CORRECT |

**Summary of mismatches:** 14 out of 15 active Block 2 field values are wrong. Week 11 is partially correct (reps=2 and sets=7 match, but pct=0.85 vs current 0.80).

### Corrected T2A_TABLE

```python
T2A_TABLE: dict[int, dict] = {
    1:  {"reps": 10, "pct": 0.50,  "sets": 4},
    2:  {"reps":  8, "pct": 0.60,  "sets": 4},
    3:  {"reps":  6, "pct": 0.70,  "sets": 4},
    4:  {"reps":  4, "pct": 0.75,  "sets": 5},
    5:  {"reps":  2, "pct": 0.80,  "sets": 7},
    6:  {"reps": None, "pct": None, "sets": None},   # Rest week
    7:  {"reps":  6, "pct": 0.70,  "sets": 5},
    8:  {"reps":  5, "pct": 0.75,  "sets": 5},
    9:  {"reps":  4, "pct": 0.80,  "sets": 5},
    10: {"reps":  3, "pct": 0.825, "sets": 6},
    11: {"reps":  2, "pct": 0.85,  "sets": 7},
    12: {"reps": None, "pct": None, "sets": None},   # Rest week (celebrate)
}
```

[VERIFIED: https://swoleateveryheight.blogspot.com/2016/07/jacked-tan-20.html — fetched directly, values confirmed in two separate fetch operations]

---

## T3_TABLE Audit — All Correct

**T3 Lefever values vs. current code:**

| Week | Lefever rep_target | Lefever mrs_count | Code rep_target | Code mrs_count | Match? |
|------|--------------------|-------------------|-----------------|----------------|--------|
| 1 | 20 | 3 | 20 | 3 | CORRECT |
| 2 | 18 | 3 | 18 | 3 | CORRECT |
| 3 | 16 | 3 | 16 | 3 | CORRECT |
| 4 | 14 | 3 | 14 | 3 | CORRECT |
| 5 | 12 | 3 | 12 | 3 | CORRECT |
| 6 | 10 | 3 | 10 | 3 | CORRECT |
| 7 | Rest | — | None | None | CORRECT |
| 8 | 18 | 3 | 18 | 3 | CORRECT |
| 9 | 16 | 3 | 16 | 3 | CORRECT |
| 10 | 14 | 3 | 14 | 3 | CORRECT |
| 11 | 12 | 3 | 12 | 3 | CORRECT |
| 12 | Rest | — | None | None | CORRECT |

[VERIFIED: https://swoleateveryheight.blogspot.com/2016/07/jacked-tan-20.html]

**D-06 resolved:** Lefever does NOT distinguish T3A from T3B for MRS count. Both tiers follow the same prescription table. No per-tier split is needed in T3_TABLE. The existing single `mrs_count` field is architecturally correct.

**D-08 resolved:** The existing `_T3_TABLE_REF` in `test_prescription.py` (lines 282–295) matches Lefever exactly. No update required.

**PRESC-04 / PRESC-05 finding:** The current code is correct for both T3A and T3B set counts. These requirements are ALREADY MET by the existing code. Phase 11 just needs the test coverage (TEST-01) for T3.

---

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| T2A_TABLE values | Backend (prescription.py) | — | Static program constants, no DB |
| T3_TABLE values | Backend (prescription.py) | — | Static program constants, no DB |
| T2a regression tests | Test layer (test_prescription.py) | — | Pure function, pure test |
| T3 reg tests | Test layer (test_prescription.py) | — | Pure function, pure test |
| T3 rep pre-fill | Frontend (index.html) | — | Data already in API response; UI-only change |
| Focus/blur ghost UX | Frontend (index.html) | — | Event listener pattern, no backend touch |

---

## Standard Stack

No new packages. This phase edits only existing files.

### Existing Infrastructure (all confirmed operational)

| Tool | Version | Role |
|------|---------|------|
| Python (pytest) | 9.0.3 | Test runner |
| FastAPI prescription module | in-repo | Table source |
| Vanilla JS | ES2020 | Frontend |

```bash
# Run tests (from /home/edward/git_repos/ezgym/api/)
python3 -m pytest tests/test_prescription.py -v
```

**Current test count:** 187 tests, all passing before this phase.

---

## Package Legitimacy Audit

Not applicable — no new packages are installed in this phase.

---

## Architecture Patterns

### System Architecture Diagram

```
Lefever Blog (source of truth)
        |
        v
T2A_TABLE / T3_TABLE (api/prescription.py)
        |
        v
get_t2a_prescription() / get_t3_prescription()
        |
        v
build_prescription() -> /api/v1/prescription/{week}/{day}
        |
        v
renderT3Section(t3) in index.html
        |        |
        v        v
  T3A rows     T3B rows
  makeSetRow(  makeSetRow(
    repsVal=    repsVal=
    rep_target) rep_target)
        |
        v
focus → clear input
blur  → if empty, restore rep_target
        if non-empty, keep user value
```

### Pattern 1: `_T1_TABLE_REF` Anchor Test Pattern

The test file at lines 180–193 defines `_T1_TABLE_REF` as a hardcoded dict with Lefever values, independent of the implementation. `TestT1PrescriptionAll12Weeks` parametrizes over `range(1, 13)` and asserts each field by name. The new `_T2A_TABLE_REF` must follow this pattern exactly.

```python
# Source: api/tests/test_prescription.py lines 180-194 (existing pattern to replicate)
_T1_TABLE_REF = {
    #  week: (find_rm, basis,   pct,    reps, sets, amrap)
    1:  (10, "tm",  0.70,  6, 3, True),
    ...
    6:  (None, None, None, None, None, False),
    ...
}

class TestT1PrescriptionAll12Weeks:
    @pytest.mark.parametrize("week", range(1, 13))
    def test_find_rm(self, week):
        expected_find_rm = _T1_TABLE_REF[week][0]
        result = p.get_t1_prescription(week)
        assert result["find_rm"] == expected_find_rm, ...
```

**New `_T2A_TABLE_REF` for Phase 11:**

```python
# Source: Lefever JT2.0 blog post (fetched 2026-05-18)
# https://swoleateveryheight.blogspot.com/2016/07/jacked-tan-20.html
_T2A_TABLE_REF = {
    #  week: (reps, pct,   sets)
    1:  (10, 0.50,  4),
    2:  (8,  0.60,  4),
    3:  (6,  0.70,  4),
    4:  (4,  0.75,  5),
    5:  (2,  0.80,  7),
    6:  (None, None, None),  # Rest week
    7:  (6,  0.70,  5),
    8:  (5,  0.75,  5),
    9:  (4,  0.80,  5),
    10: (3,  0.825, 6),
    11: (2,  0.85,  7),
    12: (None, None, None),  # Rest week (celebrate)
}

class TestT2aPrescriptionAll12Weeks:
    @pytest.mark.parametrize("week", range(1, 13))
    def test_reps(self, week):
        expected = _T2A_TABLE_REF[week][0]
        assert p.T2A_TABLE[week]["reps"] == expected, ...

    @pytest.mark.parametrize("week", range(1, 13))
    def test_pct(self, week):
        expected = _T2A_TABLE_REF[week][1]
        assert p.T2A_TABLE[week]["pct"] == expected, ...

    @pytest.mark.parametrize("week", range(1, 13))
    def test_sets(self, week):
        expected = _T2A_TABLE_REF[week][2]
        assert p.T2A_TABLE[week]["sets"] == expected, ...
```

### Pattern 2: Circular T2a Tests — `_T2A_PCT` Must Also Be Updated

The existing `TestT2aWeightAllMovementsAllWeeks` class uses a `_T2A_PCT` helper dict (lines 104–107 of test file). This dict currently mirrors Block 1 values for weeks 7–11. It must be updated to match the corrected Lefever values so the circular tests (which derive expected weight from `T2A_TABLE[week]['pct']`) continue to be internally consistent:

```python
# Current (wrong for weeks 7-11):
_T2A_PCT = {
    1: 0.50,  2: 0.60,  3: 0.70,  4: 0.75,  5: 0.80,
    7: 0.50,  8: 0.60,  9: 0.70, 10: 0.75, 11: 0.80,
}

# Corrected (Lefever Block 2):
_T2A_PCT = {
    1: 0.50,  2: 0.60,  3: 0.70,  4: 0.75,  5: 0.80,
    7: 0.70,  8: 0.75,  9: 0.80, 10: 0.825, 11: 0.85,
}
```

Note: `_T2A_PCT` in the test file is only used for computing expected weight in `TestT2aWeightAllMovementsAllWeeks`. Since those tests derive expected value from `calculate_t2a_weight(tm, _T2A_PCT[week], precision)`, and the function under test reads from `T2A_TABLE[week]['pct']`, the tests are internally self-consistent only when `_T2A_PCT` matches `T2A_TABLE`. After fixing `T2A_TABLE`, `_T2A_PCT` must be updated to match, or the circular tests will fail.

### Pattern 3: T3 Rep Pre-fill — Focus/Blur Ghost Value

**What exists in `renderT3Section` (lines 2707–2758 of index.html):**

```javascript
// T3A rows — currently no rep pre-fill
for (let i = 0; i < t3aSetCount; i++) {
  const row = makeSetRow(i + 1, null, null, { isNordic, setIndex: i+1, noRpe: isNordic });
  t3aContainer.appendChild(row);
}

// T3B rows — currently no rep pre-fill
for (let i = 0; i < t3bSetCount; i++) {
  const row = makeSetRow(i + 1, null, null, { noRpe: true });
  t3bContainer.appendChild(row);
}
```

**Required change — pass rep_target, then wire focus/blur:**

```javascript
// T3A rows (non-Nordic) — with ghost rep_target
const t3aRepTarget = isNordic ? null : (t3.t3a.rep_target ?? null);
for (let i = 0; i < t3aSetCount; i++) {
  const row = makeSetRow(i + 1, null, t3aRepTarget, { isNordic, setIndex: i+1, noRpe: isNordic });
  if (!isNordic && t3aRepTarget !== null) {
    const repsInput = row.querySelector('.input-reps');
    applyGhostRepBehavior(repsInput, t3aRepTarget);
  }
  t3aContainer.appendChild(row);
}

// T3B rows — with ghost rep_target
const t3bRepTarget = t3.t3b.rep_target ?? null;
for (let i = 0; i < t3bSetCount; i++) {
  const row = makeSetRow(i + 1, null, t3bRepTarget, { noRpe: true });
  if (t3bRepTarget !== null) {
    const repsInput = row.querySelector('.input-reps');
    applyGhostRepBehavior(repsInput, t3bRepTarget);
  }
  t3bContainer.appendChild(row);
}
```

**Ghost behavior helper (to be defined once, near top of script):**

```javascript
function applyGhostRepBehavior(input, defaultValue) {
  // D-11: On focus → clear. On blur → restore if empty.
  input.addEventListener('focus', () => {
    if (input.value === String(defaultValue)) {
      input.value = '';
    }
  });
  input.addEventListener('blur', () => {
    if (input.value.trim() === '') {
      input.value = defaultValue;
    }
  });
}
```

Note: `makeSetRow` already handles `repsVal` via `if (repsVal !== null && repsVal !== undefined) { repsInput.value = repsVal; }` — so passing `t3aRepTarget` as the third argument will pre-fill the input. The ghost behavior is layered on top via event listeners.

**The RM find set for T3:** Per D-10, pre-fill applies to ALL T3 set rows. The "RM find set" is the first set row in the T3 sub-block (Set 1), rendered the same way via `makeSetRow`. The loop already handles all rows including Set 1.

### Anti-Patterns to Avoid

- **Removing `TestT2aWeightAllMovementsAllWeeks`** — these circular tests still verify calculation correctness. D-09 locks this; keep both test classes.
- **Splitting T3_TABLE into `mrs_count_t3a` / `mrs_count_t3b`** — Lefever specifies identical values for both; no split is needed.
- **Changing banker's rounding or `T2A_ROUNDING`** — not under audit; do not touch.
- **Wiring focus/blur via inline event attributes** — use `addEventListener` consistent with the rest of the JS codebase.
- **Applying ghost behavior to Nordic curl rows** — Nordic rows have no rep_target (prescribed=False). Skip the ghost wiring for isNordic rows.

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Ghost value UX | Custom data-attribute tracker | `focus`/`blur` event listeners with simple empty-check | The pattern is trivial: two event listeners, one condition. No library needed. |
| T2a weight rounding | Custom rounding logic | `calculate_t2a_weight()` (already exists) | Banker's rounding is locked and verified by 12 test cases. |
| Parametrized tests | Custom test runner | `@pytest.mark.parametrize` | Standard pytest feature; `_T1_TABLE_REF` pattern is already proven. |

---

## Common Pitfalls

### Pitfall 1: Circular Tests Hide Table Errors
**What goes wrong:** The existing `TestT2aWeightAllMovementsAllWeeks` tests don't catch wrong table values because they derive expected results from `T2A_TABLE[week]['pct']` — the same table they're testing against. If the table is wrong, both sides of the assertion use the wrong value and the test still passes.
**Why it happens:** These tests verify calculation correctness (rounding logic), not table correctness.
**How to avoid:** `_T2A_TABLE_REF` tests assert directly against hardcoded Lefever values, bypassing the implementation entirely. Both test classes are needed.
**Warning signs:** All 187 existing tests pass even though T2A_TABLE weeks 7–11 are wrong.

### Pitfall 2: `_T2A_PCT` in Test File Also Needs Updating
**What goes wrong:** After fixing T2A_TABLE, the circular tests in `TestT2aWeightAllMovementsAllWeeks` will FAIL — because `_T2A_PCT` still has the old Block 1 values for weeks 7–11, creating a mismatch between `_T2A_PCT[week]` (expected) and `T2A_TABLE[week]['pct']` (actual).
**Why it happens:** `_T2A_PCT` is a separate local constant in the test file that was copied from requirements.md, not derived from T2A_TABLE at runtime.
**How to avoid:** Update `_T2A_PCT` in the test file simultaneously with T2A_TABLE in prescription.py.

### Pitfall 3: Ghost Behavior on Dynamically Added Rows
**What goes wrong:** When user taps "+ Add set" (the `makeAddSetRow` button), new rows are added dynamically. These new rows are pre-filled from the *last set's* weight/reps (the add-set spike behavior), NOT from the prescription rep_target. The ghost behavior should NOT apply to dynamically added rows.
**Why it happens:** `makeAddSetRow` copies the previous row's values — which may already contain the rep_target if the user didn't change it, causing double-ghost behavior.
**How to avoid:** Only apply `applyGhostRepBehavior` to rows created during `renderT3Section` initialization, not to rows created by `makeAddSetRow`.

### Pitfall 4: T3B Week 12 — Already None
**What goes wrong:** Attempting to pass `t3.t3b.rep_target` to `makeSetRow` when T3 is in a rest week (weeks 7 or 12), causing `null` to appear as `0` or `"null"` in the input.
**Why it happens:** Rest week check gates `renderT3Section` — the section is hidden entirely on rest weeks. But it's worth confirming the guard is in place.
**How to avoid:** The existing guard `const isT3Rest = ...` at line 2383 sets `display: none` on rest weeks before `renderT3Section` is called. The function is never invoked for rest weeks. Safe.

### Pitfall 5: Decimal Precision in `_T2A_TABLE_REF`
**What goes wrong:** Week 10 pct=82.5% stored as `0.825` in Python, but a test written as `0.8250` will pass. Written as `82.5` (an integer percentage) it will fail.
**Why it happens:** Copy-paste from the blog's "82.5%" notation.
**How to avoid:** Use `0.825` (consistent with T1_TABLE and T2A_TABLE notation for 82.5%).

---

## Code Examples

### Existing `makeSetRow` signature (relevant portion)

```javascript
// Source: frontend/index.html lines 2410–2473
function makeSetRow(setNumber, weightVal, repsVal, options) {
  // ...
  const repsInput = document.createElement('input');
  repsInput.className = 'input-reps';
  repsInput.placeholder = 'reps';
  if (repsVal !== null && repsVal !== undefined) {
    repsInput.value = repsVal;    // ← THIS is how pre-fill works
  }
  // ...
}
```

### Existing T3 render call sites to change

```javascript
// Source: frontend/index.html lines 2724-2748
// T3A — currently null for repsVal:
const row = makeSetRow(i + 1, null, null, { isNordic, setIndex: i+1, noRpe: isNordic });
//                                  ^^^^
//                                  Change to: t3.t3a.rep_target (for non-Nordic)

// T3B — currently null for repsVal:
const row = makeSetRow(i + 1, null, null, { noRpe: true });
//                                  ^^^^
//                                  Change to: t3.t3b.rep_target
```

---

## State of the Art

| Old Approach | Current Approach | Implication for This Phase |
|--------------|------------------|---------------------------|
| T2a Block 2 = mirror of Block 1 | Lefever: Block 2 is a different progression | All 5 Block 2 weeks must be corrected |
| requirements.md as source of truth for T2a | Lefever blog is the canonical source | requirements.md was wrong for Block 2 |
| T3 rows have empty reps input | Ghost value pattern: pre-fill + focus/blur | UI change only, no backend change |

---

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | The WebFetch tool accurately extracted Lefever's T2a Block 2 table (70%/6/5, 75%/5/5, 80%/4/5, 82.5%/3/6, 85%/2/7) | Critical Discrepancy | All T2A_TABLE corrections would be wrong; re-fetch and verify before committing |

**Mitigation for A1:** Two separate WebFetch calls were made to the same URL with different extraction prompts, and both returned identical Block 2 values. The comment in prescription.py also says "Both blocks use the same percentage table" — which came from requirements.md, not from the blog — so the prior incorrect assumption is documented. The blog values are consistent with a logical Block 2 progression (higher intensity, more volume).

---

## Open Questions (RESOLVED)

1. **requirements.md Block 2 claim — should requirements.md be corrected?**
   - What we know: requirements.md lines 103–120 says "both waves use same percentages" and shows only Block 1 values
   - What's unclear: Whether requirements.md should be updated to reflect the corrected Block 2 values after prescription.py is fixed
   - Recommendation: Update requirements.md as part of this phase to keep docs consistent. Not a blocker for code changes.
   - RESOLVED: Not a blocker — docs update is optional and deferred to the planner's discretion.

2. **Spike artifact `sources/002-program-table-corrections/` — scope was T1 only**
   - What we know: Spike 002 only audited T1_TABLE against user spec; did not audit T2a from Lefever
   - What's unclear: Whether any prior spike work addressed T2a Block 2
   - Recommendation: No prior spike validates T2a Block 2 values. This research is the first audit against the actual blog source.
   - RESOLVED: No prior spike covered T2a Block 2; this research is the first direct audit against the Lefever blog.

---

## Environment Availability

Step 2.6: SKIPPED (no external dependencies — all changes are within existing files with existing tooling).

Confirmed:
- `python3 -m pytest` available and operational (pytest 9.0.3)
- All 187 existing tests passing before Phase 11

---

## Validation Architecture

Note: `workflow.nyquist_validation` is explicitly `false` in `.planning/config.json`. This section is skipped per protocol.

---

## Security Domain

Not applicable. This phase edits static program constants and UI event handlers. No auth, no data validation, no cryptography, no network endpoints are added or changed.

---

## Sources

### Primary (HIGH confidence)
- `https://swoleateveryheight.blogspot.com/2016/07/jacked-tan-20.html` — Lefever JT2.0 blog post, fetched directly. T2a Block 1 and Block 2 tables extracted; T3 table extracted. Two separate fetch operations confirmed Block 2 values.

### Secondary (MEDIUM confidence)
- `api/prescription.py` — read directly; current T2A_TABLE and T3_TABLE values documented
- `api/tests/test_prescription.py` — read directly; `_T1_TABLE_REF` pattern, `_T2A_PCT`, `_T3_TABLE_REF`, `_T2A_ACTIVE_WEEKS` documented
- `requirements.md` — read directly; confirmed requirements.md was the source of the incorrect D-04 claim
- `frontend/index.html` — read directly; `makeSetRow`, `renderT3Section` call sites identified at lines 2707–2758

---

## Metadata

**Confidence breakdown:**
- T2A_TABLE discrepancies: HIGH — verified by two independent WebFetch extractions from the canonical source
- T3_TABLE correctness: HIGH — Lefever blog confirms all values match
- `_T2A_PCT` update requirement: HIGH — logical consequence of T2A_TABLE fix
- T3 UI pre-fill location: HIGH — read directly from index.html code
- Ghost value pattern implementation: HIGH — straightforward use of existing makeSetRow repsVal parameter + standard event listeners

**Research date:** 2026-05-18
**Valid until:** 2027-05-18 (static program constants; Lefever blog content is stable)
