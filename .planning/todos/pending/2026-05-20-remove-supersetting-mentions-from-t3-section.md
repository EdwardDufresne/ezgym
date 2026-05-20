---
created: 2026-05-20T13:21:02.517Z
title: Remove supersetting mentions from T3 section
area: ui
files:
  - frontend/index.html
---

## Problem

The T3 section currently contains references to supersetting (labels, instructions, or UI affordances that imply T3a/T3b should be supersetted). The user wants to decide how to superset themselves — the app should not prescribe or mention it.

## Solution

Audit the T3 section (in-workout view and any related UI) for all mentions of "superset" (text, labels, tooltips, comments). Remove them. Keep all three T3 slots — T3a, T3b, and T3c (optional) — intact in the T3 section; only strip the supersetting language. Do not change structure or slot logic.
