# 0001: Rebuild ezgym from scratch for 5/3/1

Date: 2026-11-25 · Status: accepted (Edward, chat 2026-11-25)

## Context
ezgym v1 was a JT2.0 (GZCL) tracker: about 9,000 lines, with JT2.0 tier logic running through the API (`prescription.py`, `blocks.py`) and a 4,000-line `app.js`. Edward is switching to Wendler 5/3/1 "Training with a Newborn" A/B with Forever Leader/Anchor blocks. Agent tooling and his product-design skills have improved a lot since v1.

## Decision
Rebuild on a fresh codebase in the same repo. The v1 code is tagged `jt20-final`; its SQLite DB is archived, not imported (only 5 workouts). Keep the proven pieces:
- FastAPI + SQLite, with a per-request connection
- a tests-first program engine
- an `apiWrite` offline write queue
- a versioned service worker
- a drift-corrected rest timer
- workout draft recovery
- the Traefik + PocketID deploy

Drop the monolithic frontend files and the heavy planning paperwork. The program is data (a config file), not code. The frontend stays no-build, but is split into small ES modules.

## Consequences
- Changing template (e.g. Anchor variants, a different 5/3/1 template) becomes a config edit.
- JT2.0 history is available only from the tag and the archived DB.
- Each sprint runs: UX research → grill → approved prototypes → agent workflow (plan, build, review, test) in individually testable chunks.
