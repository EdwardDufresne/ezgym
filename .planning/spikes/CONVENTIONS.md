# Spike Conventions

Patterns established across spike sessions. New spikes follow these unless the question requires otherwise.

## Stack

- **Backend:** Python / FastAPI — pure functions in prescription.py, SQLite via db.py
- **Frontend:** Vanilla JS + HTML (single-file SPA, no bundler, no framework)
- **Spike demos:** Standalone HTML files (no server required, or served via `python3 -m http.server`)
- **Test scripts:** Plain Python scripts (`python3 script.py`), no test framework

## Structure

- Spike demos: `NNN-name/demo.html` — self-contained, all CSS/JS inline
- Audit scripts: `NNN-name/verify.py` or `audit.py` — standalone, no imports from app code
- Port for demo servers: 8099 (check for conflicts first)

## Patterns

- **CSS variables** match the real app (`--color-bg: #111111`, `--color-accent: #3b82f6`, etc.)
- **Confirmation dialogs** are centered modals (not bottom sheets) with Cancel / action buttons
- **Delete actions** always require a confirmation modal before executing
- **Drop calculations** use `round(value / 5) * 5` (mirrors Python `round()` banker's rounding at 5lb precision)
- **Optional exercise slots** (T2b, T3A, T3B, T3C): empty string `""` = suppress that section from future workouts. T1 and T2a are required; blank there falls back to default name.
- **Exercise select fields** in Edit Exercises: `"— none —"` (value `""`) is the first option for optional slots only. Required slots (T1, T2a) have no "none" option.

## Tools & Libraries

- No npm, no pip installs — demos run in plain browser, scripts use stdlib only
