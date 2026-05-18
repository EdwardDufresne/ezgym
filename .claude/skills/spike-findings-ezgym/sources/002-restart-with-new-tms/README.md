---
spike: "002"
name: restart-with-new-tms
type: standard
validates: "Given the restart screen sends new TM values, when the API processes it, then a new block at week 1 opens with the new TMs, the old block is abandoned, and the home screen reflects the updated maxes immediately"
verdict: VALIDATED
related: ["001-restart-screen-ux"]
tags: [backend, api, integration, forms, frontend]
---

# Spike 002: Restart with New TMs — End-to-End

## What This Validates

Given a user navigates to Settings → Restart Training Block, when they edit the pre-populated TM form and confirm, then:
- Backend creates a new block at week 1 with the user-supplied TMs
- Old block is marked `abandoned`
- Home screen renders immediately with updated TMs and Week 1

## Research

**Backend extension strategy:**

| Option | Verdict |
|--------|---------|
| Extend `restart_block(block_id, tms)` — pass TMs explicitly | Chosen — clean, atomic, consistent with existing pattern |
| Keep old endpoint, call `create_block` separately | Rejected — two API calls, non-atomic if second fails |
| Optional body with fallback to copy | Rejected — "silently copy" behavior is a footgun; explicit is better |

**Chosen approach:** `restart_block(block_id, tms: dict)` now requires TMs. Frontend always sends them (pre-populated from current block). No "copy from old block" fallback — explicit over implicit.

## How to Run

With the app running (`docker compose up`):

1. Open the app at the configured URL
2. Navigate to Settings (⚙ icon)
3. Scroll to the "Danger Zone" section at the bottom
4. Tap "Restart Training Block"
5. Observe: form pre-populated with current TMs
6. Edit any TM value
7. Tap "Restart Block at Week 1"
8. Confirm in the dialog
9. Observe: home screen shows updated TMs, Block 1 Week 1

## What to Expect

- Settings shows a red-bordered Danger Zone section (only when block is active)
- Restart screen pre-populates all 8 TM fields from the current block
- Editing and confirming calls `POST /api/v1/blocks/{id}/restart` with the new TMs
- Home screen refreshes immediately showing new TMs and Week 1
- Old block is `abandoned` in history

## Investigation Trail

**Backend changes:**
- `blocks.py`: `restart_block(block_id, tms)` now takes TMs as second param (required). New block uses caller-supplied TMs; exercises still copy from old block.
- `main.py`: Added `BlockRestart` Pydantic model with all 8 TM fields (all `Field(gt=0)`). Endpoint now requires body.
- Tests: Updated 4 existing tests to pass `_RESTART_PAYLOAD`. Added 2 new tests: `test_restart_accepts_updated_tms` (verifies new values apply) and `test_restart_missing_body_returns_422` (verifies body is required).

**Frontend changes:**
- `VIEWS` array: added `'restart'` entry
- Settings: `renderSettings()` now shows `#settings-danger-zone` when block is active
- New `view-restart` HTML: T1 + T2a form, context banner, Restart + Cancel buttons
- New `modal-confirm-restart` dialog: shows summary of new TMs, requires explicit confirmation
- New JS module: `renderRestartScreen()` populates form from `appState.block`; handlers for all buttons; `apiFetch` POST on confirm; `renderHome()` called after success

**Validation applied:**
- All 8 fields checked for positive values before opening confirm dialog
- `apiFetch` (not `apiWrite`) used — restart is not a safe-to-queue offline operation

**Test results:** 248 passed, 0 failed.

## Results

**VALIDATED** — Full end-to-end implementation complete:
- Backend: `restart_block` accepts explicit TMs, all 248 tests pass
- Frontend: Settings → Danger Zone → Restart screen → Confirm dialog → Home update
- Form pre-population from `appState.block` works
- Input validation before dialog open prevents invalid API calls
- `apiFetch` correctly throws on error (not silently queued for offline retry)
