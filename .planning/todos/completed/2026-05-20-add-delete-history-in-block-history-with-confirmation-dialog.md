---
created: 2026-05-20T13:29:40.913Z
title: Add delete history in Block History with confirmation dialogue
area: ui
files: []
---

## Problem

Users have no way to delete workout history entries. This is needed for cases where a session was logged incorrectly or a user wants to clean up their history.

## Solution

Add a delete action in the Block History view. Must include a strong confirmation dialogue that explicitly warns the user the deletion is permanent (cannot be undone). Consider a two-step confirm (e.g. "Delete Entry?" → "This will permanently delete this history entry. This cannot be undone." → [Cancel] [Delete Permanently]).
