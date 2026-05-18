# Phase 1000: Settings Program Blurb — Context

**Status:** BACKLOG
**Source:** Spike 006-settings-program-blurb (demo.html, unvalidated)
**Prototype:** `.planning/spikes/006-settings-program-blurb/demo.html`

## Goal

Add a program description section to the Settings screen so users have quick access to a summary of the Jacked & Tan 2.0 program (what it is, how the blocks/weeks work) without leaving the app.

## Two Options Prototyped

| | Option A | Option B |
|-|----------|----------|
| Style | Always-visible static section | Collapsible `<details>` element |
| Visibility | Always shown in Settings | Hidden by default, user expands |
| Best for | First-time users who need orientation | Experienced users who know the program |

The prototype includes both side-by-side for comparison. No verdict was reached before spiking stopped.

## Likely Content

> "Jacked & Tan 2.0 is a 12-week strength and hypertrophy program by Cody Lefever. It runs as two 6-week blocks, each ending with rep-max attempts, using a four-day..."

## Estimated Size

Small — one plan, one HTML change. No backend work.
