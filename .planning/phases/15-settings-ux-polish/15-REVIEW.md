---
phase: 15-settings-ux-polish
reviewed: 2026-05-20T18:00:00Z
depth: standard
files_reviewed: 1
files_reviewed_list:
  - frontend/index.html
findings:
  critical: 2
  warning: 3
  info: 1
  total: 6
status: issues_found
---

# Phase 15: Code Review Report

**Reviewed:** 2026-05-20T18:00:00Z
**Depth:** standard
**Files Reviewed:** 1
**Status:** issues_found

## Summary

Reviewed all Phase 15 changes in `frontend/index.html`: T2 TM editable inputs + per-section Save buttons (Plan 01), Block History delete (Plan 02), Settings collapsibles (Plan 03), Active Block section moved to Settings (Plan 04).

The structural refactoring is clean — `renderEditExercisesSection` is now only called from `renderSettings()` (confirmed absent from `showBlockSummary`), the `#manage-block-section` DOM removal is complete, and the `.settings-details` CSS class is correctly applied to all four sections. No event listener double-registration was found on the Save TM buttons.

Two blockers exist: both `handleSaveT1TMs` and `handleSaveT2TMs` dereference `appState.block` without a null guard, and the T1/T2 TM sections are never hidden or disabled when there is no active block. A user who opens the app fresh with no block, navigates to Settings, manually enters numbers in the T1 or T2 TM fields, and clicks Save will trigger a misleading error — worse, the T1 handler's TypeError is caught silently by its own `catch` block, making the failure invisible in the console without further debugging.

---

## Critical Issues

### CR-01: `handleSaveT1TMs` crashes (silently) when `appState.block` is null

**File:** `frontend/index.html:4817`
**Issue:** `appState.block.id` is dereferenced with no null guard. When a user has no active block and opens the T1 Training Maxes collapsible (which is always visible — `renderSettings()` never hides it), types positive numbers, and clicks Save, execution reaches line 4817. The expression `'/api/v1/blocks/' + appState.block.id` throws `TypeError: Cannot read properties of null (reading 'id')` inside the `try` block. This TypeError is caught at line 4820 and surfaces as "Failed to save T1 TMs. Check connection and try again." — a misleading message that gives no indication why the save failed. The `btn.disabled = true` was already set on line 4814, so `finally` correctly re-enables it. No data is corrupted, but the user experience is broken: the inputs accept input they can never save.

The SUMMARY for Plan 01 claims "No no-block guard added inside handlers — renderSettings() already guards and settings only reachable via it." This reasoning is incorrect: `renderSettings()` does not hide or disable the T1/T2 TM sections when `appState.block` is null — it only skips populating them. The Settings gear icon is always available on the home screen regardless of block state.

**Fix:**
```js
async function handleSaveT1TMs() {
  if (!appState.block) {
    showToast('No active block — start a block first.', 'error');
    return;
  }
  const squat = parseFloat(document.getElementById('settings-tm-squat').value);
  // ... rest of function unchanged
```

Alternatively, hide `details-settings-t1` and the T2 TM `<details>` in the `else` branch of `renderSettings()`:
```js
} else {
  document.getElementById('details-active-block').style.display = 'none';
  document.getElementById('details-settings-t1').style.display = 'none';
  document.getElementById('details-settings-t2').style.display = 'none'; // needs id added to HTML
}
```

---

### CR-02: `handleSaveT2TMs` crashes (silently) when `appState.block` is null — same root cause as CR-01

**File:** `frontend/index.html:4840`
**Issue:** Same pattern as CR-01. `appState.block.id` is evaluated as the first argument to `putT2aTMs(appState.block.id, payload)`. When `appState.block` is null, this throws `TypeError` before `putT2aTMs` is called. The error is caught at line 4847 and surfaces as "Failed to save T2 TMs. Check connection and try again." — again a misleading message. Identical null guard is missing.

**Fix:** Add the same early-return guard as described in CR-01:
```js
async function handleSaveT2TMs() {
  if (!appState.block) {
    showToast('No active block — start a block first.', 'error');
    return;
  }
  const rdl = parseFloat(document.getElementById('settings-t2a-rdl-input').value);
  // ... rest of function unchanged
```

---

## Warnings

### WR-01: T1/T2 TM sections remain visible with no active block — inputs accept data that can never be saved

**File:** `frontend/index.html:4784-4786` (renderSettings else branch) and `frontend/index.html:1314,1337`
**Issue:** When `appState.block` is null, `renderSettings()` only hides `#details-active-block`. The T1 Training Maxes and T2 TM collapsibles remain fully visible and interactable. Their inputs are unpopulated (empty strings), but the user can type values and click Save — which, due to CR-01/CR-02, fails with a connection error. Even after fixing CR-01/CR-02 with early-return guards, the sections remain confusingly visible to a user who has no block. The warning banner inside each section ("Changing TMs mid-block will affect future prescriptions.") makes no sense when there is no block.

**Fix:** In the `else` branch of `renderSettings()`, hide the T1/T2 TM sections:
```js
} else {
  document.getElementById('details-active-block').style.display = 'none';
  document.getElementById('details-settings-t1').style.display = 'none';
  // T2 details has no id — add id="details-settings-t2" to HTML line 1337, then:
  document.getElementById('details-settings-t2').style.display = 'none';
}
```
And restore them in the `if (appState.block)` branch:
```js
document.getElementById('details-settings-t1').style.display = '';
document.getElementById('details-settings-t2').style.display = '';
```

---

### WR-02: Offline-queued T2 TM save shows error toast — misleads user into thinking data was lost

**File:** `frontend/index.html:4844-4845`
**Issue:** `putT2aTMs()` returns `null` when the write was successfully enqueued offline (network failure → `apiWrite` enqueues and returns `undefined` → `putT2aTMs` returns `null`). `handleSaveT2TMs` treats `null` as failure and shows `showToast('Failed to save T2 TMs. Check connection and try again.', 'error')`. The data IS queued and will be replayed on reconnect, but the user believes the save was lost and may re-enter values or give up.

This is inconsistent with `handleSaveT1TMs` (WR-03 below), which takes the opposite approach: it shows a success toast even when offline. The SUMMARY documents this explicitly ("null = offline-queued = error toast") but the design choice is hostile to the user.

**Fix:** Mirror the behavior of the offline-queue pattern used elsewhere (show success or a neutral "Saved — will sync when online" message):
```js
if (result !== null) {
  Object.assign(appState.block, result);
  showToast('T2 TMs saved', 'success');
} else {
  // Write queued — apply optimistically, same as T1
  // Note: payload keys match appState.block keys for T2a TMs
  Object.assign(appState.block, payload);
  showToast('T2 TMs saved (will sync when online)', 'success');
}
```

---

### WR-03: `handleSaveT1TMs` succeeds and updates local state even when offline-queued — inconsistent with `handleSaveT2TMs` and over-optimistic

**File:** `frontend/index.html:4817-4819`
**Issue:** When offline, `apiWrite` enqueues the write and returns `undefined`. Control falls through to line 4818 `Object.assign(appState.block, payload)` and line 4819 `showToast('T1 TMs saved', 'success')`. The local state is updated and a success toast fires — even though the TM update has not been persisted to the server yet. If the app is closed before the queue flushes, the in-memory state is gone but the queue is preserved in localStorage. On next app load, `appState.block` is freshly fetched (old TM values), and then the queue may flush and update the server — but the user sees the old values during that window.

This is a pre-existing design choice (`apiWrite` always optimistically updates), but it is inconsistent with WR-02 and means there is no single coherent offline UX contract across the two new handlers.

**Fix:** Decide on one offline UX pattern for both T1 and T2 save handlers and apply it consistently. The simplest safe fix is to check whether `apiWrite` returned a truthy response before updating local state and showing success:
```js
const resp = await apiWrite('/api/v1/blocks/' + appState.block.id + '/tms', 'PUT', payload);
if (resp) {
  Object.assign(appState.block, payload);
  showToast('T1 TMs saved', 'success');
} else {
  showToast('T1 TMs queued — will save when online.', 'info');
}
```

---

## Info

### IN-01: `#edit-exercises-details` nested `<details>` has no visible open/closed indicator after `#manage-block-details` CSS removal

**File:** `frontend/index.html:1376-1377`
**Issue:** The inner `#edit-exercises-details` element uses `list-style:none` on its `<summary>`, which suppresses the browser-native triangle. It has no `::before` CSS rule to inject a replacement triangle. The `.settings-details` CSS triangle rules apply only to `.settings-details > summary` (direct child), not to descendants, so the nested `#edit-exercises-details > summary::before` is not covered. The old `#manage-block-details` CSS rules were removed in Plan 03, but `#edit-exercises-details` never had its own triangle rules — this was a pre-existing cosmetic gap, not a regression.

**Fix:** Add triangle rules targeting the nested details element, or add class `settings-details` to `#edit-exercises-details` so it inherits the existing rules:
```html
<details id="edit-exercises-details" class="settings-details" style="margin-bottom:var(--space-md);">
```
This would reuse the existing `.settings-details` CSS at lines 444–447 without adding new CSS.

---

_Reviewed: 2026-05-20T18:00:00Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
