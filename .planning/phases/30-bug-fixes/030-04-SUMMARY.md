---
phase: 30-bug-fixes
plan: "04"
subsystem: frontend/nginx
tags: [csp, security, refactor, js-extraction]
dependency_graph:
  requires: []
  provides: [frontend/app.js, csp-script-src-tightened]
  affects: [frontend/index.html, frontend/nginx.conf]
tech_stack:
  added: []
  patterns: [external-script-serving, csp-hardening]
key_files:
  created:
    - frontend/app.js
  modified:
    - frontend/index.html
    - frontend/nginx.conf
decisions:
  - Extracted 3983 lines of JS verbatim from index.html inline script block to frontend/app.js with no modifications
  - style-src 'unsafe-inline' preserved in all three nginx CSP directives (inline style blocks intentional per WR-03)
metrics:
  duration: "~5 minutes"
  completed: "2026-05-31"
  tasks_completed: 2
  files_modified: 3
---

# Phase 30 Plan 04: Externalize Inline JS and Tighten CSP Summary

Extracted all inline JavaScript from index.html into frontend/app.js and removed `'unsafe-inline'` from `script-src` in all three nginx.conf CSP directives, eliminating the CSP script-src violation.

## Tasks Completed

| Task | Name | Commit | Files |
|------|------|--------|-------|
| 1 | Extract inline JS to frontend/app.js | 0c9345b | frontend/app.js (created, 3983 lines), frontend/index.html (script block replaced) |
| 2 | Remove 'unsafe-inline' from script-src in nginx.conf | 04d5dad | frontend/nginx.conf (3 CSP directives updated) |

## What Was Done

### Task 1 — Extract inline JS

- Read the inline `<script>` block from index.html (lines 1704-5688 of the pre-edit file)
- Extracted lines 1705-5687 (3983 lines of JS) verbatim to `frontend/app.js`
- Replaced the entire `<script>...</script>` block with `<script src="/app.js"></script>`
- index.html reduced from 5690 to 1706 lines
- app.js contains no `<script>` tags; index.html has exactly one `src="/app.js"` reference

### Task 2 — Tighten CSP script-src

- Updated all three `add_header Content-Security-Policy` directives in nginx.conf:
  - Default server block (line 8)
  - `/sw.js` location block (line 14)
  - `/manifest.json` location block (line 21)
- Changed `script-src 'self' 'unsafe-inline'` to `script-src 'self'` in all three
- `style-src 'self' 'unsafe-inline'` preserved unchanged in all three (inline `<style>` blocks intentional)

## Verification

- `wc -l frontend/app.js` → 3983 (>= 3900 minimum)
- `grep -c 'src="/app.js"' frontend/index.html` → 1
- `grep -oP "script-src [^;]+" frontend/nginx.conf` → `script-src 'self'` (three times)
- `grep -c "unsafe-inline" frontend/nginx.conf` → 4 (comment line + three style-src)
- `tail -3 frontend/index.html` → `<script src="/app.js"></script>` / `</body>` / `</html>`

## Deviations from Plan

None — plan executed exactly as written.

The plan stated the script block was on lines 1702-5625, but the actual file (after 030-01 was applied) had the block on lines 1704-5688. The extraction was performed using the actual file's boundaries, resulting in 3983 lines vs the plan's estimate of ~3921. No semantic difference.

## Known Stubs

None.

## Threat Flags

None — no new network endpoints or trust boundaries introduced. This change removes a CSP weakness (T-30-04-01, T-30-04-02 mitigated).

## Self-Check: PASSED

- `frontend/app.js` exists: FOUND
- `frontend/index.html` has `src="/app.js"`: FOUND (1 match)
- `frontend/nginx.conf` script-src clean: FOUND (3 directives, no unsafe-inline in script-src)
- Commit 0c9345b: FOUND
- Commit 04d5dad: FOUND
