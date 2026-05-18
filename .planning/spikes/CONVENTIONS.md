# Spike Conventions

Patterns and stack choices established across spike sessions.

## Stack

- **Frontend:** Vanilla JS SPA (`frontend/index.html`) — single file, no build step
- **Backend:** FastAPI + SQLite (`api/`) — Pydantic models for request validation
- **Tests:** pytest + FastAPI TestClient (`api/tests/`)
- **Prototypes:** Standalone HTML files using the same CSS design tokens as the main app

## Structure

- Spike prototypes in `.planning/spikes/NNN-name/prototype.html` — self-contained, no API calls
- Real implementation lands in `api/` and `frontend/index.html`
- Views registered in `VIEWS` array; each view gets a `<div id="view-{name}" class="view">` element
- New Pydantic request models go after the existing models, before `Block2Transition`

## Patterns

- **Destructive actions** live in Settings → Danger Zone section (red-bordered box, warning copy, explicit confirm dialog)
- **Confirm dialogs** use `<dialog>` element with `showModal()` — two buttons: Cancel (btn-secondary) and action (btn-destructive)
- **Form pre-population** reads from `appState.block` before navigating to the form view
- **Navigation** to form views: populate form first, then call `showView()`
- **API write calls** that should NOT be queued for offline retry use `apiFetch()` directly. Write operations that are safe to queue use `apiWrite()`.
- **Offline-unsafe writes** (destructive state changes): use `apiFetch()` with method override — these must fail loudly if offline, not silently queue
- **Auto-prompt dialogs** (triggered by app events, not user tap): open with `showModal()` after a brief `setTimeout` delay (≥200ms) to let the prior state render first — same pattern as PR modal
- **Force-bypass query params**: `?force=true` on PUT endpoints bypasses non-security guards (e.g., 4-day completeness check) for explicit user override flows
- **Next-week preview data**: T1 RM targets and T2a reps/pct are pure program constants (prescription.py) — derive them client-side from the same static tables, no extra API call needed

- **Add-set row:** `makeAddSetRow(contentEl, opts)` creates a dashed-border button that `insertBefore(newRow, btn)` keeps anchored at bottom. Pre-fills last `.set-row`'s weight+reps. Focuses new row's weight input (or reps if noWeight). Does NOT apply to warmup (trailing empty row by prescription) or RM section. T3 sub-blocks use scoped add buttons — T3a scans rows before the divider, T3b scans rows after.
- **Set renumbering:** `renumberSets(container)` rescans all `.set-row` children and updates `Set N` labels sequentially. Called after delete and after add (implicit via new row getting `rows.length + 1`).

## Tools & Libraries

- No external JS libraries — vanilla only
- `python3 -m http.server` for serving spike prototypes locally
- CSS design tokens from main app (copy `:root` block into prototypes)
