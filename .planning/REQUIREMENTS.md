# JT2.0 Tracker — Requirements (v1.1)

## Milestone v1.1: Program Scheme Alignment

**Goal:** Audit the app's prescription tables against the original Lefever JT2.0 source and fix any mismatches in rep targets, set counts, and weight percentages.

**Source of truth:** https://swoleateveryheight.blogspot.com/2016/07/jacked-tan-20.html

---

## Requirements

### Prescription Accuracy — T2a (single T2 lift, no T2b)

- [x] **PRESC-01**: T2a weekly prescription shows correct set counts for each of weeks 1–12 per Lefever source
- [x] **PRESC-02**: T2a weekly prescription shows correct rep targets for each of weeks 1–12 per Lefever source
- [x] **PRESC-03**: T2a weekly prescription shows correct weight percentages for each of weeks 1–12 per Lefever source

### Prescription Accuracy — T3

- [x] **PRESC-04**: T3A set count per session is correct across all weeks per Lefever source
- [x] **PRESC-05**: T3B set count per session is correct across all weeks per Lefever source

### Prescription Accuracy — T1 Drop Sets

- [ ] **PRESC-06**: T1 drop/working set count per week matches Lefever source for weeks 1–12

### Test Coverage

- [x] **TEST-01**: Each corrected prescription table backed by parametrized tests verifying week-by-week values

---

## Out of Scope

- T2b — user's program variant uses one T2 lift only (T2a); T2b not applicable
- T1 work-up rows — addressed in Phase 9 (T1 Work-Up Flow)
- Week 6 T1 skip — already fixed in Phase 9 (T1_TABLE find_rm → None)
- Weight tracking, graphs, data exports — future milestone candidates
- Settings: save T1 TM during active block — future milestone candidate

---

## Future Requirements

- Weight tracking (body weight, plate combinations)
- Graphs/charts/reports (strength curves, volume progression)
- Data exports (CSV, JSON)
- Exercise swap UI (personalize lift selection per day)
- Settings: save T1 Training Max during active block

---

## Traceability

| Requirement | Phase | Status |
|-------------|-------|--------|
| PRESC-01 | Phase 11 | Complete |
| PRESC-02 | Phase 11 | Complete |
| PRESC-03 | Phase 11 | Complete |
| PRESC-04 | Phase 11 | Complete |
| PRESC-05 | Phase 11 | Complete |
| PRESC-06 | Phase 12 | Pending |
| TEST-01   | Phase 11 + Phase 12 | Complete |
