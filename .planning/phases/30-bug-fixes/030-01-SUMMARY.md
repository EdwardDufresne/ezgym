---
phase: 30-bug-fixes
plan: "01"
subsystem: frontend
tags: [bug-fix, settings, tms, offline]
dependency_graph:
  requires: []
  provides: [handleSaveT1TMs-response-consumed]
  affects: [frontend/index.html]
tech_stack:
  added: []
  patterns: [apiWrite-response-capture]
key_files:
  created: []
  modified:
    - frontend/index.html
decisions:
  - "Used same response-capture pattern as handleSaveT2TMs and putT2aTMs for consistency"
  - "Offline fallback: if apiWrite returns undefined (write queued), fall back to local payload values so UI reflects user intent"
metrics:
  duration: "5 minutes"
  completed: "2026-05-31"
  tasks: 1
  files: 1
---

# Phase 30 Plan 01: handleSaveT1TMs Response Body Fix Summary

**One-liner:** Fixed handleSaveT1TMs to capture `apiWrite` return value and call `response.json()` to update `appState.block` from the server-canonical block dict.

## What Was Built

The `handleSaveT1TMs` function in `frontend/index.html` was discarding the server response from `apiWrite()` — the return value was never captured and `.json()` was never called. The PUT `/api/v1/blocks/{id}/tms` endpoint returns the full updated block dict, so `appState.block` was only updated from the locally-composed payload values, not the server-canonical state.

The fix captures the `apiWrite` response and applies the pattern already used by `handleSaveT2TMs` and `putT2aTMs`:
- If `response` is truthy: call `response.json()` to get `updatedBlock`, then `Object.assign(appState.block, updatedBlock)`
- If `response` is undefined (offline write queued): fall back to `Object.assign(appState.block, payload)` so UI still reflects user intent

## Tasks Completed

| Task | Name | Commit | Files |
|------|------|--------|-------|
| 1 | Fix handleSaveT1TMs to consume the server response body | cb9ef45 | frontend/index.html |

## Deviations from Plan

None - plan executed exactly as written.

## Threat Flags

None — pure JS edit, no new network endpoints or trust boundaries introduced.

## Self-Check: PASSED

- [x] frontend/index.html contains `const response = await apiWrite(` inside handleSaveT1TMs (line 5598)
- [x] frontend/index.html contains `await response.json()` in the same function (line 5600)
- [x] `Object.assign(appState.block, updatedBlock)` used when response is truthy (line 5601)
- [x] `Object.assign(appState.block, payload)` fallback for undefined/queued case (line 5603)
- [x] Commit cb9ef45 exists: `git log --oneline | grep cb9ef45`
