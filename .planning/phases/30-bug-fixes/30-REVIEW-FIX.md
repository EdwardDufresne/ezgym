---
phase: 30-bug-fixes
fixed_at: 2026-05-30T00:00:00Z
review_path: .planning/phases/30-bug-fixes/30-REVIEW.md
iteration: 1
findings_in_scope: 3
fixed: 3
skipped: 0
status: all_fixed
---

# Phase 30: Code Review Fix Report

**Fixed at:** 2026-05-30
**Source review:** .planning/phases/30-bug-fixes/30-REVIEW.md
**Iteration:** 1

**Summary:**
- Findings in scope: 3
- Fixed: 3
- Skipped: 0

## Fixed Issues

### CR-01: `handleSaveT1TMs` sends float to int API endpoint — 422 on decimal input

**Files modified:** `frontend/app.js`, `frontend/index.html`
**Commit:** af8caa8
**Applied fix:** Replaced all four `parseFloat()` calls with `parseInt(..., 10)` in `handleSaveT1TMs`. Changed the four T1 TM settings input elements in `index.html` from `inputmode="decimal"` to `inputmode="numeric"`, matching the block-creation form inputs and preventing mobile keyboards from offering a decimal key.

### WR-01: Offline-queued T1 TM save always shows success toast

**Files modified:** `frontend/app.js`
**Commit:** 287e26d
**Applied fix:** Moved `showToast('T1 TMs saved', 'success')` inside the `if (response)` branch. Added `showToast('Offline — TMs queued for sync', 'info')` in the else branch. The success toast now only fires on a confirmed network response, matching the feedback pattern in `handleSaveT2TMs`.

### WR-02: `handleSaveT1TMs` accesses `appState.block.id` without null-guard

**Files modified:** `frontend/app.js`
**Commit:** d2e863b
**Applied fix:** Added an early-return guard at the top of `handleSaveT1TMs`: if `!appState.block`, shows an "No active block" error toast and returns. Prevents the TypeError that occurred when a user with no active block navigated to Settings and pressed Save T1 TM.

---

_Fixed: 2026-05-30_
_Fixer: Claude (gsd-code-fixer)_
_Iteration: 1_
