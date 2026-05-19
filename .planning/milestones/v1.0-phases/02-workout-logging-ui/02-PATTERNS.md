# Phase 2: Workout Logging UI — Pattern Map

**Mapped:** 2026-05-16
**Files analyzed:** 3 (frontend/index.html, frontend/manifest.json, frontend/nginx.conf)
**Analogs found:** 3 / 3

---

## Important Context: No Frontend Directory Yet

The `frontend/` directory does not exist in the repository. The analog sources for this phase
are the Phase 1 Python API files and the planning documents (02-RESEARCH.md, requirements.md).
Since Phase 2 is pure vanilla HTML/CSS/JS and the codebase is Python, all analog mappings are
cross-language: the structural role is mapped, not the syntax. Concrete code excerpts come from
02-RESEARCH.md (which contains locked, authoritative patterns) and requirements.md (which
contains the canonical nginx.conf and docker-compose spec).

---

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|------|-----------|----------------|---------------|
| `frontend/index.html` | component + service + utility | CRUD + event-driven + request-response | `api/main.py` (API module pattern), `api/workouts.py` (state mutation pattern), `02-RESEARCH.md` patterns 1-10 | cross-language role-match + spec-match |
| `frontend/manifest.json` | config | — | `requirements.md` lines 531-544 | exact (canonical spec exists verbatim) |
| `frontend/nginx.conf` | config | request-response | `requirements.md` lines 626-643 | exact (canonical spec exists verbatim) |

---

## Pattern Assignments

### `frontend/index.html` (component + service + utility, CRUD + event-driven)

This is the primary deliverable (~1500 lines of HTML/CSS/JS in a single file). It has no
direct same-language analog in the codebase, so patterns are sourced from:
1. **`api/main.py`** — how Phase 1 structures its route handlers mirrors how the JS API module
   should structure its `apiFetch` wrappers
2. **`api/workouts.py`** — the state mutation transaction pattern mirrors how `saveDraft()`
   should be structured
3. **`02-RESEARCH.md`** — the authoritative, locked patterns for all JS modules

---

#### Structural Organization

The file is organized into 10 CSS sections and 9 JS modules. Follow this exact section ordering
(from `02-RESEARCH.md` lines 1049-1215):

**HTML head structure:**
```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
  <meta name="theme-color" content="#111111">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
  <link rel="manifest" href="/manifest.json">
  <title>JT2.0 Tracker</title>
  <style>
    /* 1. DESIGN TOKENS */
    /* 2. RESET + BASE */
    /* 3. LAYOUT UTILITIES */
    /* 4. COMPONENT STYLES */
    /* 5. HOME VIEW */
    /* 6. WORKOUT VIEW */
    /* 7. SETTINGS VIEW */
    /* 8. FAB TIMER */
    /* 9. MODALS */
    /* 10. RESPONSIVE (min-width: 600px) */
  </style>
</head>
```

**Body structure (view containers then FAB then modals then script):**
```html
<body>
  <div id="view-home" class="view active">...</div>
  <div id="view-workout" class="view">...</div>
  <div id="view-settings" class="view">...</div>
  <div id="fab-timer" class="fab" role="button" aria-label="Rest timer">...</div>
  <dialog id="modal-pr">...</dialog>
  <dialog id="modal-confirm-day">...</dialog>
  <script>
    /* MODULE: State */
    /* MODULE: API */
    /* MODULE: Navigation */
    /* MODULE: Home View */
    /* MODULE: Workout View */
    /* MODULE: Timer */
    /* MODULE: Settings View */
    /* MODULE: PWA / Icons */
    /* BOOT */
  </script>
</body>
```

**CRITICAL: `viewport-fit=cover` is required** (from `02-RESEARCH.md` Pitfall 5). Without it,
`env(safe-area-inset-bottom)` returns `0` and the FAB overlaps the iPhone home bar.

---

#### CSS Design Tokens (MODULE: Design Tokens)

**Source:** `02-RESEARCH.md` Pattern 4 (lines 426-453) + `02-UI-SPEC.md`

```css
:root {
  --color-bg: #111111;
  --color-text: #f0f0f0;
  --color-text-secondary: #888888;
  --color-accent: #3b82f6;
  --color-border: #333333;
  --font-stack: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;

  /* Spacing scale (from 02-UI-SPEC.md) */
  --space-xs: 4px;
  --space-sm: 8px;
  --space-md: 16px;
  --space-lg: 24px;
  --space-xl: 32px;
}
```

**View switching CSS (from `02-RESEARCH.md` Pattern 1):**
```css
.view { display: none; }
.view.active { display: block; }
```

**Container pattern (from `02-RESEARCH.md` lines 61-62):**
```css
.container { max-width: 800px; margin: 0 auto; }
```

**Tap-target minimum (from CONTEXT.md D-05, UI-03):**
```css
/* All buttons, inputs, summary headers, day buttons, quality buttons */
button, input, .day-btn, details summary, .quality-btn {
  min-height: 44px;
}
```

---

#### MODULE: State

**Analog:** `api/workouts.py` lines 185-333 — the transaction-safe state mutation and rollback
pattern in Python maps to localStorage save/clear in JS.

**State object shape:**
```javascript
const appState = {
  block: null,        // from GET /api/v1/blocks/current
  prescription: null, // from GET /api/v1/prescription/{week}/{day}
  draft: null         // in-memory + localStorage mirror
};
```

**Draft save/load/clear (from `02-RESEARCH.md` Pattern 10, lines 795-829):**
```javascript
const DRAFT_KEY = 'workoutDraft';

function saveDraft() {
  if (!appState.draft) return;
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(appState.draft));
  } catch (e) {
    console.warn('Draft save failed:', e);  // Fail silently in Phase 2
  }
}

function loadDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const draft = JSON.parse(raw);
    const age = Date.now() - new Date(draft.startedAt).getTime();
    if (age > 24 * 60 * 60 * 1000) { clearDraft(); return null; }
    return draft;
  } catch (e) { return null; }
}

function clearDraft() {
  localStorage.removeItem(DRAFT_KEY);
  appState.draft = null;
}
```

**Draft schema (from `02-RESEARCH.md` lines 833-858):**
```json
{
  "startedAt": "2026-05-15T14:30:00Z",
  "week": 3, "day": 1, "lift": "squat",
  "t1": {
    "warmup": [{ "setNumber": 1, "weight": 110, "reps": 5, "completed": false }],
    "rmWeight": null, "rmReps": null, "dropSets": []
  },
  "t2a": { "exercise": "rdl", "weight": 205,
    "sets": [{ "setNumber": 1, "repsTarget": 6, "repsActual": null, "completed": false }]
  },
  "t3a": { "exercise": "nordic", "sets": [] },
  "t3b": { "exercise": "sissy_squat", "sets": [] },
  "notes": "",
  "timerState": { "remaining": 0, "running": false, "endTime": null }
}
```

---

#### MODULE: API

**Analog:** `api/main.py` lines 142-413 — centralized route definitions mirror centralized
`apiFetch` wrapper. Phase 1 pattern: one endpoint definition handles validation + error response.
JS analog: one `apiFetch()` handles all error normalization.

**API module structure (from `02-RESEARCH.md` lines 1155-1160):**
```javascript
async function apiFetch(path, options = {}) {
  // Centralized fetch: all error handling in one place
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.detail || `HTTP ${res.status}`);
  }
  return res.json();
}

async function getBlockCurrent() {
  return apiFetch('/api/v1/blocks/current');
}

async function getPrescription(week, day) {
  return apiFetch(`/api/v1/prescription/${week}/${day}`);
}

async function postWorkout(payload) {
  return apiFetch('/api/v1/workouts', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

async function postBlocks(payload) {
  return apiFetch('/api/v1/blocks', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}
```

**Error handling for 404 (no active block):** `GET /api/v1/blocks/current` returns HTTP 404
when no block exists (from `api/main.py` lines 177-181). Phase 2 must catch this and render
the empty state (D-06 through D-09) rather than showing an error.

**API response shapes Phase 2 consumes (from `api/main.py` + `api/prescription.py`):**

`GET /api/v1/blocks/current` returns:
```json
{
  "id": 1, "block_number": 1, "current_week": 3, "status": "active",
  "tm_squat": 315, "tm_bench": 225, "tm_deadlift": 405, "tm_ohp": 155,
  "t2a_tm_rdl": 295.0, "t2a_tm_bss": 75.0, "t2a_tm_db_bench": 60.0, "t2a_tm_db_ohp": 45.0,
  "completed_days": [1, 2]
}
```

`GET /api/v1/prescription/{week}/{day}` returns (from `api/prescription.py` lines 342-347):
```json
{
  "t1": {
    "lift": "squat", "t1_name": "barbell_back_squat",
    "tm": 315,
    "find_rm": 6, "drop_set_basis": "tm", "drop_set_pct": 0.80,
    "reps_per_set": 4, "sets": 3, "last_set_amrap": true,
    "warmup": [{"weight": 125, "reps": 5}, {"weight": 175, "reps": 3}, {"weight": 220, "reps": 1}],
    "all_time_rm": 280.0,
    "block1_target": null
  },
  "t2a": {
    "exercise": "rdl", "unit": "total",
    "weight": 205.0, "reps": 6, "sets": 4, "pct": 0.70, "tm_used": 295.0
  },
  "t3a": { "exercise": "nordic", "prescribed": false, "structure": "negatives+quality" },
  "t3b": { "exercise": "sissy_squat", "rep_target": 16, "mrs_count": 3 }
}
```

**Key field for drop set calculation:** `t1.tm` (the raw T1 training max) IS included in the
prescription response (`api/prescription.py` line 318: `t1["tm"] = t1_tm`). Use
`appState.prescription.t1.tm` for Block 1 drop set calc — no need to fall back to blocks/current.

`POST /api/v1/workouts` response:
```json
{ "workout_id": 42, "new_prs": [{"lift": "squat", "reps": 6, "weight": 280.0, "is_alltime": true}] }
```

---

#### MODULE: Navigation

**Source:** `02-RESEARCH.md` Pattern 1 (lines 267-299)

```javascript
const VIEWS = ['home', 'workout', 'settings'];

function showView(name, pushToHistory = true) {
  VIEWS.forEach(v => {
    document.getElementById(`view-${v}`).classList.remove('active');
  });
  document.getElementById(`view-${name}`).classList.add('active');

  if (pushToHistory) {
    history.pushState({ view: name }, '', `/${name === 'home' ? '' : name}`);
  }

  // FAB timer: workout screen only
  document.getElementById('fab-timer').style.display =
    name === 'workout' ? 'flex' : 'none';
}

// Boot: set initial history state
window.addEventListener('DOMContentLoaded', () => {
  history.replaceState({ view: 'home' }, '', '/');
  showView('home', false);
});

window.addEventListener('popstate', (e) => {
  showView(e.state?.view ?? 'home', false);
});
```

---

#### MODULE: Home View

**Analog:** `api/main.py` lines 169-181 (`get_blocks_current`) — fetch + null-check + render/empty-state.
Same pattern in JS: fetch `getBlockCurrent()`, if 404 render empty state, else render normal home.

**Day button completion tracking:**
- `block.completed_days` is an array of day numbers (e.g., `[1, 3]`)
- Day buttons 1-4 map to `completed_days` membership
- From CONTEXT.md D-30: show `✓` checkmark when day is in `completed_days`
- From CONTEXT.md D-31/D-32: tap on logged day shows `<dialog id="modal-confirm-day">`

**Empty state trigger:** `apiFetch('/api/v1/blocks/current')` throws with HTTP 404 → catch and
call `renderEmptyState()` instead of `renderHome(block)`.

---

#### MODULE: Workout View — Set Input Pattern

**Source:** `02-RESEARCH.md` Pattern 2 (lines 309-354)

**CRITICAL: Do NOT use `type="number"`** — use `type="text"` with `inputmode` attribute.
iOS Safari silently drops non-parseable values with `type="number"`.

```html
<!-- Weight (decimals: 185, 185.5, 92.5) -->
<input type="text" inputmode="decimal" pattern="[0-9]*\.?[0-9]*"
       placeholder="lbs" class="input-weight">

<!-- Reps (integers only) -->
<input type="text" inputmode="numeric" pattern="[0-9]*"
       placeholder="reps" class="input-reps">

<!-- RPE (integers 6-10) -->
<input type="text" inputmode="numeric" pattern="[6-9]|10"
       placeholder="RPE" class="input-rpe">
```

**Set row structure (from CONTEXT.md D-14):**
```html
<div class="set-row">
  <span class="set-label">Set N</span>
  <input type="text" inputmode="decimal" class="input-weight" placeholder="lbs">
  <input type="text" inputmode="numeric" class="input-reps" placeholder="reps">
  <input type="text" inputmode="numeric" class="input-rpe" placeholder="RPE">
  <button class="btn-delete-set" aria-label="Delete set">✕</button>
</div>
```

---

#### MODULE: Workout View — Editable Default Pattern

**Source:** `02-RESEARCH.md` Pattern 3 (lines 361-417)

Used for pre-filled drop set weight fields. Clear on focus, restore on blur if empty.

```javascript
function makeEditableDefault(inputEl, getDefaultValue) {
  function setDefault(value) {
    inputEl.dataset.default = value;
    inputEl.value = value;
    inputEl.placeholder = value;
  }

  inputEl.addEventListener('focus', function() {
    this.value = '';
  });

  inputEl.addEventListener('blur', function() {
    if (this.value === '' || this.value === null) {
      this.value = this.dataset.default;
    }
    const parsed = parseFloat(this.value);
    if (isNaN(parsed) || parsed <= 0) {
      this.value = this.dataset.default;
    }
    saveDraft();
  });

  return { setDefault };
}
```

**iOS blur-before-click defense (from `02-RESEARCH.md` Pattern 3, lines 407-414):**
```javascript
// On any button that must survive while an editable-default input is focused:
button.addEventListener('mousedown', e => e.preventDefault());
// click still fires; only focus-transfer (and blur) is blocked
```

**Drop set calculation (from `02-RESEARCH.md` Pattern 6, lines 592-621):**
```javascript
function roundToNearest5(weight) {
  return Math.round(weight / 5) * 5;
}

function onRMLogged(rmWeight, rmReps) {
  const presc = appState.prescription.t1;
  let dropWeight;

  if (presc.drop_set_basis === 'rm') {
    dropWeight = roundToNearest5(rmWeight * presc.drop_set_pct);
  } else {
    // Block 1: use t1.tm from prescription response (api/prescription.py line 318)
    dropWeight = roundToNearest5(presc.tm * presc.drop_set_pct);
  }

  appState.draft.t1.rmWeight = rmWeight;
  appState.draft.t1.rmReps = rmReps;

  renderDropSets(dropWeight, presc.sets, presc.reps_per_set, presc.last_set_amrap);
  expandSection('section-drops');
  saveDraft();
}
```

---

#### MODULE: Workout View — Section Accordion

**Source:** `02-RESEARCH.md` Pattern 7 (lines 627-666)

```html
<details id="section-warmup" class="workout-section" open>
  <summary class="section-header">
    <span class="section-title">T1 Warm-Up</span>
    <span class="section-summary"></span>
    <span class="section-chevron">▾</span>
  </summary>
  <div class="section-content">
    <!-- set rows here -->
    <button class="btn-mark-complete" data-section="warmup">Mark Complete</button>
  </div>
</details>
```

```javascript
function markSectionComplete(sectionId, summaryText) {
  const section = document.getElementById(sectionId);
  section.querySelector('.section-summary').textContent = summaryText;
  section.removeAttribute('open');
  section.dataset.complete = 'true';

  // Auto-expand next section
  const nextSection = getNextSection(sectionId);
  if (nextSection) nextSection.setAttribute('open', '');
}
```

**Section render order (CONTEXT.md D-13):** warmup → rm → drops → t2a → t3 → notes → complete.

**NO animation** — `interpolate-size` only works in Chromium as of May 2026; Safari snaps.
Accept instant open/close (from `02-RESEARCH.md` Pitfall 6, Pattern 7 animation note).

---

#### MODULE: Workout View — T3 Nordic Quality Selector

**Source:** `02-RESEARCH.md` Pattern 8 (lines 671-737)

Nordic curl detected via `t3a.prescribed === false` OR `t3a.structure === 'negatives+quality'`
in the prescription response (from `api/prescription.py` lines 263-270).

```html
<fieldset class="quality-selector">
  <legend class="sr-only">Set quality</legend>
  <label class="quality-btn">
    <input type="radio" name="nordic-quality-set-1" value="slow">
    Slow
  </label>
  <label class="quality-btn">
    <input type="radio" name="nordic-quality-set-1" value="moderate">
    Moderate
  </label>
  <label class="quality-btn">
    <input type="radio" name="nordic-quality-set-1" value="fast">
    Fast
  </label>
</fieldset>
```

**CRITICAL:** Use `name="nordic-quality-set-${setIndex}"` — unique per set row. Shared `name`
across sets causes radio group collision (from `02-RESEARCH.md` Pitfall 7).

```css
.quality-selector { display: flex; border: none; gap: 0; padding: 0; }
.quality-btn {
  flex: 1; min-height: 44px; display: flex;
  align-items: center; justify-content: center;
  font-size: 14px;
  background: var(--color-bg); border: 1px solid var(--color-border); cursor: pointer;
}
.quality-btn:first-child { border-radius: 8px 0 0 8px; }
.quality-btn:last-child  { border-radius: 0 8px 8px 0; }
.quality-btn input[type="radio"] { position: absolute; opacity: 0; width: 0; height: 0; }
/* CSS :has() — baseline Dec 2023, safe to use */
.quality-btn:has(input[type="radio"]:checked) {
  background: var(--color-accent); color: #fff;
}
```

---

#### MODULE: Timer

**Source:** `02-RESEARCH.md` Pattern 5 (lines 499-584)

**Use `Date.now()` drift correction, NOT raw setInterval decrement.**

```javascript
function createTimer(updateDisplay, onComplete) {
  let intervalId = null;
  let endTime = null;
  let remaining = 0;
  let running = false;

  function start(seconds) {
    remaining = seconds;
    endTime = Date.now() + seconds * 1000;
    running = true;
    clearInterval(intervalId);
    intervalId = setInterval(tick, 1000);
    tick();
  }

  function tick() {
    if (!running) return;
    const newRemaining = Math.max(0, Math.ceil((endTime - Date.now()) / 1000));
    if (newRemaining !== remaining) { remaining = newRemaining; updateDisplay(remaining); }
    if (remaining === 0) { clearInterval(intervalId); running = false; onComplete(); }
  }

  function pause() {
    clearInterval(intervalId); running = false;
    remaining = Math.max(0, Math.ceil((endTime - Date.now()) / 1000));
  }

  function resume() {
    endTime = Date.now() + remaining * 1000;
    running = true; intervalId = setInterval(tick, 1000);
  }

  function reset() {
    clearInterval(intervalId); running = false; remaining = 0; endTime = null;
    updateDisplay(0);
  }

  // Survive tab switch / app backgrounding
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      clearInterval(intervalId);
    } else if (running) {
      intervalId = setInterval(tick, 1000);
      tick();
    }
  });

  return { start, pause, resume, reset, get remaining() { return remaining; } };
}
```

**FAB CSS (from `02-RESEARCH.md` Pattern 4, lines 434-465):**
```css
#fab-timer {
  position: fixed;
  bottom: calc(1.5rem + env(safe-area-inset-bottom));
  right: 1.5rem;
  width: 56px; height: 56px;
  border-radius: 50%;
  background-color: var(--color-accent); color: #fff;
  display: flex; align-items: center; justify-content: center;
  font-size: 0.75rem; font-weight: 600;
  cursor: pointer; border: none; z-index: 100;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4);
}
#fab-timer.expanded {
  border-radius: 12px; width: auto; height: auto;
  padding: 1rem; flex-direction: column; gap: 0.75rem;
}
```

**FAB opacity during input focus (from `02-RESEARCH.md` Pitfall 1 mitigation):**
```javascript
document.getElementById('view-workout').addEventListener('focusin', (e) => {
  if (e.target.matches('input, textarea')) {
    document.getElementById('fab-timer').style.opacity = '0.3';
  }
});
document.getElementById('view-workout').addEventListener('focusout', () => {
  document.getElementById('fab-timer').style.opacity = '1';
});
```

**Timer state to draft (every 5 seconds, not every tick):**
```javascript
setInterval(() => {
  if (appState.draft) {
    appState.draft.timerState = {
      remaining: globalTimer.remaining,
      running: globalTimer.running,
      endTime: globalTimer.endTime
    };
    saveDraft();
  }
}, 5000);
```

---

#### MODULE: PR Celebration Modal

**Source:** `02-RESEARCH.md` Pattern 9 (lines 742-788)

```html
<dialog id="modal-pr">
  <div class="modal-content">
    <h2>New PRs!</h2>
    <ul id="pr-list"></ul>
    <button id="btn-dismiss-pr" class="btn-primary">Nice work</button>
  </div>
</dialog>
```

```javascript
function showPRModal(newPrs) {
  const list = document.getElementById('pr-list');
  list.innerHTML = newPrs.map(pr => `
    <li>${capitalize(pr.lift)} ${pr.reps}RM: ${pr.weight} lbs
      ${pr.is_alltime ? '<span class="badge-alltime">All-Time</span>' : ''}
    </li>
  `).join('');
  document.getElementById('modal-pr').showModal();
}

document.getElementById('btn-dismiss-pr').addEventListener('click', () => {
  document.getElementById('modal-pr').close();
  showView('home');
});
```

```css
dialog::backdrop { background: rgba(0, 0, 0, 0.7); }
dialog {
  background: #1a1a1a; border: 1px solid var(--color-border);
  border-radius: 12px; color: var(--color-text);
  max-width: min(400px, 90vw); padding: 2rem;
}
```

---

#### BOOT sequence

```javascript
window.addEventListener('DOMContentLoaded', async () => {
  generateIcons();
  history.replaceState({ view: 'home' }, '', '/');
  window.addEventListener('popstate', (e) => showView(e.state?.view ?? 'home', false));
  await renderHome();
});
```

---

### `frontend/manifest.json` (config)

**Analog:** `requirements.md` lines 531-544 — exact specification, copy verbatim.

```json
{
  "name": "J&T 2.0 Tracker",
  "short_name": "JT2",
  "start_url": "/",
  "display": "standalone",
  "background_color": "#111111",
  "theme_color": "#111111",
  "icons": [
    { "src": "/icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "/icon-512.png", "sizes": "512x512", "type": "image/png" }
  ]
}
```

Note: `background_color` and `theme_color` updated to `#111111` (dark theme, CONTEXT.md D-01).
`requirements.md` shows `#ffffff`/`#000000` as placeholders; the final colors come from D-01.

**Icon files:** Per `02-RESEARCH.md` Open Question 3, create static placeholder PNG files
(`icon-192.png`, `icon-512.png`) rather than canvas-generating at runtime. The manifest
`icons` array requires real file URLs that nginx can serve statically.

---

### `frontend/nginx.conf` (config, request-response)

**Analog:** `requirements.md` lines 626-643 — exact specification, copy verbatim.

```nginx
server {
    listen 80;
    root /usr/share/nginx/html;
    index index.html;

    location /api/ {
        proxy_pass http://api:8000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }

    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

The `try_files ... /index.html` fallback supports the History API pushState navigation
(from `02-RESEARCH.md` Pattern 1) — direct URL loads to `/workout` serve `index.html`
and the JS router shows the correct view.

---

## Shared Patterns

### Error Handling (API calls)

**Source:** `api/main.py` lines 204-212, 273-274 — FastAPI raises HTTPException; JS mirrors
this with a centralized `apiFetch()` that normalizes all errors.

**Apply to:** All `apiFetch()` calls throughout the JS API module.

```javascript
// Pattern: catch, show user-visible error, do not crash
async function renderHome() {
  try {
    const block = await getBlockCurrent();
    renderHomeWithBlock(block);
  } catch (err) {
    if (err.message.includes('404') || err.message.includes('no active block')) {
      renderEmptyState();  // Expected 404 — not an error
    } else {
      showToast(`Failed to load: ${err.message}`);
    }
  }
}
```

**Phase 1 error response shape (from `api/main.py` lines 177-180):**
```python
raise HTTPException(status_code=404, detail="no active block")
# → FastAPI serializes to: {"detail": "no active block"}
```
JS `apiFetch` should read `body.detail` (not `body.error`) for FastAPI error messages.

### State Mutation + Draft Save (on every input)

**Source:** `api/workouts.py` lines 227-330 — Python commits once at the end of all mutations.
JS analog: call `saveDraft()` at the end of every input handler. No debounce (CONTEXT.md spec).

**Apply to:** Every `input`, `blur`, `change` event handler in the workout view.

### API Response Field Names

**Source:** `api/blocks.py` lines 43-72 — SQLite column names become JSON keys directly
(via `sqlite3.Row` + `row_to_dict()`). Field names are snake_case.

**Apply to:** All JS code that reads from API responses. Use `block.tm_squat`,
`block.completed_days`, `block.current_week`, `prescription.t1.find_rm`, etc.

### No Inline Event Handlers

**Source:** `api/main.py` coding convention — all handlers are named functions, never lambdas
directly on the route decorator (only the `def` function name). JS mirrors this.

**Apply to:** Entire `<script>` block. Never use `onclick="..."` inline. Always use
`addEventListener` with named functions (from `02-RESEARCH.md` Anti-Patterns section).

---

## No Analog Found (Spec-Only)

These patterns have no existing analog in the codebase; the planner should use the
research document patterns directly:

| File/Feature | Role | Data Flow | Reason |
|---|---|---|---|
| `docker-compose.yml` | config | — | No docker-compose.yml exists yet; use `requirements.md` lines 558-598 verbatim |
| Static icon PNGs | static | — | No image generation pipeline exists; create minimal placeholder files |
| PWA boot sequence (`generateIcons`) | utility | — | No existing canvas/PWA code in codebase |

---

## Key Behavioral Facts for the Planner

These are derived from reading `api/prescription.py` and `api/main.py` — facts that affect
how `index.html` must render:

1. **`t1.tm` IS in the prescription response** (`api/prescription.py` line 318). No need
   to separately fetch `blocks/current` for Block 1 drop set calculation. Use
   `appState.prescription.t1.tm * appState.prescription.t1.drop_set_pct`.

2. **`t1.drop_set_basis`** is `"tm"` (weeks 1-5) or `"rm"` (weeks 7-11); null for rest weeks
   6 and 12 (from `api/prescription.py` T1_TABLE lines 35-47). Render no drop set section
   when `drop_set_basis` is null.

3. **Nordic curl detection:** `t3a.prescribed === false` in the prescription response
   (from `api/prescription.py` lines 263-270). Day 1 (squat) always has Nordic as T3a.
   Days 2-4 have prescribed T3a (tricep pushdown, lat raise, face pull).

4. **T3 rest week:** Week 7 and 12 have `t3a.rest === true` and `t3b.rest === true`
   (from `api/prescription.py` T3_TABLE line 91). Render no T3 section on rest weeks.

5. **`completed_days` field** is on `GET /blocks/current` only (added in `api/main.py`
   line 181). It is NOT on `GET /blocks/{id}`. Home screen must use `/blocks/current`.

6. **Workout overwrite:** `POST /api/v1/workouts` with `workout_id` field overwrites the
   existing workout (from `api/workouts.py` lines 228-248). Phase 2 uses this when user
   confirms re-logging a day (CONTEXT.md D-31/D-32).

---

## Metadata

**Analog search scope:** `api/` directory (5 Python files), `02-RESEARCH.md`, `requirements.md`
**Files scanned:** 8 (main.py, db.py, workouts.py, prescription.py, blocks.py,
  tests/conftest.py, tests/test_endpoints.py, requirements.md)
**Pattern extraction date:** 2026-05-16
