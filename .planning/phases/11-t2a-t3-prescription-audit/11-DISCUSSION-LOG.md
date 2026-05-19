# Phase 11: T2a & T3 Prescription Audit — Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-05-18
**Phase:** 11-t2a-t3-prescription-audit
**Areas discussed:** Known discrepancies

---

## Known Discrepancies

| Option | Description | Selected |
|--------|-------------|----------|
| Yes — I know specific issues | Tell me what you've found. The researcher will verify and fix those specific values. | |
| No — clean discovery audit | The researcher fetches the Lefever blog, reads every T2a and T3 value, and compares against prescription.py. Discrepancies surface during research. | ✓ |

**User's choice:** No — clean discovery audit

---

### What prompted the audit?

| Option | Description | Selected |
|--------|-------------|----------|
| General due diligence | Requirements.md was written from memory / notes. Just want to verify it against the actual source before calling v1.1 done. | |
| Something felt off | A specific week or value looked wrong when training, but you didn't nail down which field. | |
| Freeform | User provided freeform input | ✓ |

**User's choice:** "I noticed the T3 lifts in the app don't default in a rep scheme while the Lefever post requires a certain rep and set scheme per week"

---

### Data or UI problem?

| Option | Description | Selected |
|--------|-------------|----------|
| UI behavior — table is fine | T3_TABLE has right rep targets but workout screen doesn't pre-fill from them. | |
| Data — wrong table values | T3_TABLE has wrong rep target or set count values. | |
| Both — wrong values AND UI gap | Fix data first, then wire UI. | ✓ |

**User's choice:** "I don't know what is in the table actually, but it's at least a UI problem. The table should be audited anyway and then the UI should be changed."

---

### T3 UI behavior

| Option | Description | Selected |
|--------|-------------|----------|
| Pre-fill with week's rep target | Reps input pre-fills with week's T3 target; user can override. Same pattern as T2a. | ✓ |
| Show as label only | Display rep target as read-only label near section header. | |
| Claude decides the best fit | Let researcher look at T2a pattern and apply to T3. | |

**User's choice:** Pre-fill with week's rep target

**User follow-up:** "I want the UI element to show the default rep count, but clear for user input when in focus. Then on blur, if no new rep count was entered, default back to the programmed rep count."

---

### Which T3 sets get pre-fill?

| Option | Description | Selected |
|--------|-------------|----------|
| All sets | Every T3 set (RM find + all MRS rows) gets the focus-clear/blur-restore behavior. | ✓ |
| RM find only | Only the first T3 set pre-fills; MRS rows have no pre-fill. | |

**User's choice:** All sets

**User follow-up:** "And I want the same focus/blur behavior for ALL pre-filled weight/rep fields, even in T1 and T2."

> Note: T1/T2 focus-clear behavior captured as deferred idea — out of scope for Phase 11.

---

## Claude's Discretion

- Test class naming and parametrize ID format for new `_T2A_TABLE_REF` tests — follow `_T1_TABLE_REF` / `TestT1PrescriptionAll12Weeks` pattern.
- If T3A/T3B mrs_count must be split, Claude chooses field names consistent with existing naming.

## Deferred Ideas

- **Global focus-clear/blur-restore for T1 and T2 pre-filled fields** — user wants same pattern across all pre-filled inputs. Out of scope for Phase 11; belongs in a separate future phase.
