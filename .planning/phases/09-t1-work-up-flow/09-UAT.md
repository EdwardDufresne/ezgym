---
status: complete
phase: 09-t1-work-up-flow
source: 09-01-SUMMARY.md, 09-02-SUMMARY.md
started: 2026-05-18T00:00:00Z
updated: 2026-05-18T21:53:00Z
---

## Current Test
<!-- OVERWRITE each test - shows where we are -->

[testing complete]

## Tests

### 1. Work-Up section replaces old sections
expected: Open a workout day in a normal week (week 1–5 or 7–11). The old "T1 Warm-Up" and "T1 RM Attempt" sections are gone. A single "Work Up to N RM" section appears in their place. The drop section is now labelled "T1 Drop/Working Sets".
result: pass

### 2. Add work-up rows
expected: Tap "+ Add set" in the Work Up section. A new row appears with weight and reps inputs and a ★ star button. A second tap adds another row. The second row pre-fills weight/reps from the previous row.
result: issue
reported: "the second row does not come prefilled with the first rows weight and reps"
severity: major

### 3. Star toggle marks RM attempt
expected: Tap the ★ button on a work-up row. The row gets a warm tint background with a left border highlight and the ★ button appears active/filled. Tapping ★ on a second row moves the highlight to that row (only one row starred at a time).
result: pass

### 4. Drop section reacts to starred row
expected: Before any row is starred, the drop section shows a "Star your RM attempt" placeholder. After starring a row, drop set weights calculate from that row's weight. Changing the starred row's weight updates the drop section immediately.
result: pass

### 5. Delete row — centered confirmation modal
expected: Tap the delete button on a work-up row. A centered modal appears (not a bottom sheet) asking to confirm deletion. Tapping Cancel keeps the row. Tapping Confirm/Delete removes the row. If the deleted row was starred, the drop section reverts to the placeholder.
result: issue
reported: "it does, but make sure deleting any set gives the same centered confirmation popup dialogue"
severity: minor
fix: Added showConfirmDialog to makeSetRow (T2a/T3) and renderDropSection (drop sets) — committed 4d2dc55

### 6. Week 6 — T1/T2a fully hidden
expected: Navigate to any workout day in week 6. The "Work Up to N RM" section does not appear. The "T1 Drop/Working Sets" section does not appear. The T2a section does not appear. Only T3 sections are visible (pure rest week).
result: pass

### 7. Week 12 — 1RM TEST pill, no drop sets
expected: Navigate to any workout day in week 12. The "Work Up to N RM" section appears with a gold "1RM TEST" badge/pill in its title. The "T1 Drop/Working Sets" section is hidden (no drop sets on a 1RM test week). Work-up rows can still be added normally.
result: pass

## Summary

total: 7
passed: 5
issues: 2
pending: 0
skipped: 0
blocked: 0

## Gaps

- truth: "Second work-up row pre-fills weight/reps from the previous row"
  status: fixed
  reason: "User reported: the second row does not come prefilled with the first rows weight and reps"
  severity: major
  test: 2
  root_cause: "renderWorkUpSection add-set handler always pushed {weight: null, reps: null} instead of reading last set's values from workUpSets"
  artifacts:
    - path: "frontend/index.html"
      issue: "workUpSets.push({ weight: null, reps: null, isRM: false }) — no pre-fill"
  missing:
    - "Read last set from workUpSets before push"
  fix: "Committed e7cf75a — reads last?.weight and last?.reps before pushing"
