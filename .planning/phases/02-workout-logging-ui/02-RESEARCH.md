# Phase 2: Workout Logging UI — Research

**Researched:** 2026-05-15
**Domain:** Vanilla HTML/CSS/JS SPA, mobile PWA, iOS Safari input handling, localStorage, FAB
**Confidence:** HIGH (core patterns), MEDIUM (iOS-specific behavior — device testing required)

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

- **D-01 through D-05:** Dark theme. Background `#111111`, text `#f0f0f0`/`#888888`, accent `#3b82f6`. System fonts. Min 14px text. Min 44px tap targets.
- **D-06 through D-09:** Empty state uses `---` placeholders; "Start Block 1" CTA replaces day buttons; View PRs/Block History always visible.
- **D-10 through D-13:** Sections auto-collapse on completion; manual toggle always works; all sections remain editable after collapse; render order: T1 Warmup → T1 RM → T1 Drops → T2a → T3 Superset → Notes → Complete.
- **D-14 through D-17:** Row-based set input `Set N: [Weight] [Reps] [RPE] [Delete]`. `type="number" inputmode="decimal"` for weight; `inputmode="numeric"` for reps/RPE. No custom pickers. Delete is immediate (no undo).
- **D-18 through D-21:** T1 Drops auto-expand after RM logged. Editable default pattern on weight fields. Final drop is AMRAP. Calculation is client-side, no API round-trip.
- **D-22 through D-25:** T3A + T3B in single "T3 Superset" collapsible section. Visual divider between them. Shared rest timer inside the section. Nordic curls use quality selector (slow/moderate/fast), not weight field.
- **D-26 through D-29:** FAB rest timer, 56px, fixed bottom-right. Shows stopped/running/done states. Expands to show controls + presets. Settings toggle to hide.
- **D-30 through D-32:** Day buttons show checkmark when logged this week. Tapping logged day shows confirmation modal. Confirm starts fresh workout.

### Claude's Discretion

- Exact layout of the home screen TM grid (2×2 is implied).
- Loading state treatment: simple spinner or skeleton.
- Error display for API failures: standard alert/toast.
- Navigation between Home / Workout / Settings: single-page view switching (show/hide).

### Deferred Ideas (OUT OF SCOPE)

- Per-movement weight history display (v2 backlog)
- Exercise substitution UI (out of scope v1)
- Offline draft recovery (Phase 4, not Phase 2)

</user_constraints>

---

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| LOG-01 | Select training day from home screen to start workout | View switching pattern: hide home, show workout view |
| LOG-02 | Workout screen displays full prescription | Fetch from `GET /prescription/{week}/{day}`; render all sections |
| LOG-03 | Log T1 warmup sets | Row-based set entry; warmup weights pre-filled from API |
| LOG-04 | Log T1 RM attempt weight and reps | Two inputs (weight + reps); "Log RM" button triggers drop set calculation |
| LOG-05 | App calculates and displays T1 drop sets immediately after RM logged | Client-side: `Math.round(rmWeight * pct / 5) * 5`; editable default pattern |
| LOG-06 | Log all T1 drop set reps; AMRAP reps required on final | AMRAP row marked; section incomplete until AMRAP reps entered |
| LOG-07 | Log T2a exercise sets with actual reps | Row-based; weight pre-filled (read-only from prescription); reps input |
| LOG-08 | T3A and T3B presented as supersetted pair with shared rest timer | Single collapsible section; embedded timer separate from FAB |
| LOG-09 | Log T3: normal (weight + reps), Nordic (reps + quality) | Quality selector via radio-button group; Nordic detected from `is_nordic` flag in prescription |
| LOG-10 | Optional freeform notes textarea | Single `<textarea>` in Notes section |
| LOG-11 | Complete Workout button saves all data via API and clears draft | POST /api/v1/workouts; on success clear localStorage draft + navigate home |
| UI-01 | Home screen: block/week, TM grid, 4 day buttons, View PRs, Block history | Three views in one HTML; home view with grid layout |
| UI-02 | Workout screen sections collapsible; render order defined | `<details>`/`<summary>` or div-based accordion; auto-collapse on complete |
| UI-03 | All tap targets minimum 44px height | CSS: `min-height: 44px` on all buttons, inputs, tap targets |
| UI-04 | Large text for RM display (min 14px throughout) | RM attempt section: `font-size: 2rem` minimum; rest of app: `min 14px` |
| UI-05 | Rest timer FAB: MM:SS, start/pause/reset, presets (30s, 60s, 3min, 4min) | Fixed bottom-right; expand/collapse; timer implementation via setInterval + Date.now |
| UI-06 | No horizontal scrolling at any viewport | CSS: `overflow-x: hidden` on body; `width: 100%` on all containers; no fixed-width children |
| UI-07 | Max content width 800px centered on desktop | `.container { max-width: 800px; margin: 0 auto; }` |
| UI-08 | Responsive layout: single column <600px, 2+ column features ≥600px | `@media (min-width: 600px)` for PR board etc. (Phase 3 concern, but prepare structure) |
| UI-09 | PR celebration modal | Overlay `<dialog>` or `position:fixed` div; shown after POST /workouts if `new_prs.length > 0` |
| UI-10 | Settings screen: TM editing with warning during active block | Third view; TM fields editable; T2a TMs read-only during active block per API response |
| API-10 | POST /api/v1/workouts — log completed workout, return new PRs | Already designed in Phase 1 research; payload structure known |
| API-15 | GET /api/v1/prescription/{week}/{day} — full workout prescription | Already designed in Phase 1 research; response structure known |

</phase_requirements>

---

## Summary

Phase 2 is a pure-frontend problem: build a performant, mobile-first vanilla SPA that talks to the existing FastAPI backend. There is no npm, no build step, no transpiler — just HTML, CSS, and JavaScript delivered as a single `index.html` from the nginx container.

The most technically interesting areas are: (1) iOS Safari's quirky behavior with `position:fixed` elements and the virtual keyboard, (2) the editable default input pattern for pre-filled weight fields, and (3) the timer implementation that survives tab-switch throttling.

The good news: all three problems have well-understood solutions. The prescription data structure is already designed in Phase 1. The client-side drop set calculation is three lines of JavaScript. The SPA view switching pattern requires only 20-30 lines. The complexity is in the accumulation of details, not in any single hard problem.

**Primary recommendation:** Build Phase 2 as a single `index.html` with four logical sections: (1) CSS variables + base styles at top, (2) three view divs (home/workout/settings), (3) `<dialog>` modals (PR celebration, day confirmation), (4) one `<script>` block at bottom organized as a state module + API module + UI modules per view. Avoid `class` hierarchies — simple named functions in a single script block at this scale.

---

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| View routing (home/workout/settings) | Browser / Client | — | Pure CSS show/hide; History API for back button |
| Prescription display | Browser / Client | API / Backend | Fetch prescription JSON; render into HTML sections |
| Drop set weight calculation (Block 2) | Browser / Client | — | Locked decision: client-side real-time after RM entered |
| Drop set weight calculation (Block 1) | Browser / Client | — | TM from prescription response × pct; same formula |
| Input validation (weight/reps/RPE) | Browser / Client | — | Inline blur-time validation; no server round-trip |
| Rest timer (FAB + embedded T3) | Browser / Client | — | Pure JS setInterval; state in memory; draft mirrors every 5s |
| localStorage draft save | Browser / Client | — | Snapshot of all set state on every input change (no debounce per D-09 decision) |
| Workout submission | Browser → API | API / Backend | POST /api/v1/workouts; backend updates rep_maxes |
| PR celebration display | Browser / Client | API / Backend | Backend returns `new_prs[]` in POST /workouts response |
| TM editing (Settings) | Browser → API | API / Backend | PUT /api/v1/blocks/{id}/t2a-tms or not implemented per Phase 1 discussion |
| Block creation (empty state) | Browser → API | API / Backend | POST /api/v1/blocks; TM entry form |
| Home screen day tracking | Browser / Client | API / Backend | `days_logged_this_week` from GET /blocks/current response |

---

## Standard Stack

### Core

No external libraries. Everything is native browser APIs.

| API / Feature | Version/Support | Purpose | Why Standard |
|--------------|----------------|---------|--------------|
| `fetch()` | Baseline 2017, universal | API calls to FastAPI backend | Native, no dependency |
| `localStorage` | Baseline 2012, universal | Draft state persistence | Native, no dependency |
| CSS Custom Properties | Baseline 2017, universal | Dark theme variables | Native, no dependency |
| `<details>` / `<summary>` | Baseline 2016, universal | Collapsible sections | Native, no JS needed for toggle |
| `inputmode` attribute | iOS Safari ≥12.2, Chrome ≥66 | Numeric keyboards on mobile | Native attribute |
| `<dialog>` element | Baseline 2022 (Chrome 37/FF 98/Safari 15.4) | PR modal, confirmation modal | Native, handles backdrop, focus trap |
| `document.visibilityState` | Baseline 2013, universal | Pause timer when app backgrounded | Native, avoids throttled setInterval |
| `History API` (`pushState`, `popstate`) | Baseline 2009, universal | Back button in SPA | Native |
| CSS `env(safe-area-inset-*)` | iOS 11+, Chrome 69+ | FAB clear of notch/home bar | Native |
| CSS `dvh` unit | Baseline 2023 (Safari 16.4, Chrome 108, Firefox 116) | Viewport height accounting for keyboard | Native |

[CITED: developer.mozilla.org — All APIs confirmed on MDN Baseline tables]

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| `<details>`/`<summary>` accordion | `div` + JS toggle + `aria-expanded` | Details/summary is simpler and semantically correct; the only drawback is limited animation control (see Pitfall 6) |
| `<dialog>` element | `position:fixed` div overlay | `<dialog>` gives free backdrop, focus trap, Escape key; no downside for this use case |
| CSS `dvh` | `window.visualViewport` JS listener | `dvh` is CSS-only and well-supported (iOS Safari 16.4+); the VisualViewport API has unreliable support in iOS Safari |
| `setInterval` with Date.now drift correction | `requestAnimationFrame` | Both work; `setInterval` + Date.now is simpler for a countdown timer; rAF is better for animations. Timer accuracy only matters to the second here. |
| History API pushState | hash routing (`#home`, `#workout`) | Hash routing simpler but leaves ugly `#` in URL; pushState is slightly more complex but cleaner URLs |

---

## Package Legitimacy Audit

Phase 2 installs **zero external packages**. All code is vanilla HTML/CSS/JS with no npm dependencies.
The nginx container used to serve the frontend already exists from the docker-compose.yml defined in Phase 1 planning.

**Packages removed due to slopcheck [SLOP] verdict:** none  
**Packages flagged as suspicious [SUS]:** none  

---

## Architecture Patterns

### System Architecture Diagram

```
Browser (garage gym phone)
         │
         │  Initial load: GET /
         ▼
┌─────────────────────────────────────┐
│         nginx container             │
│  serves index.html (everything)     │
│  proxies /api/* → api container     │
└──────────────┬──────────────────────┘
               │  API calls via fetch()
               ▼
┌─────────────────────────────────────┐
│         FastAPI API container       │
│  GET /api/v1/blocks/current         │
│  GET /api/v1/prescription/{w}/{d}   │
│  POST /api/v1/workouts              │
│  POST /api/v1/blocks                │
│  PUT  /api/v1/blocks/{id}/...       │
└──────────────┬──────────────────────┘
               │
               ▼
          SQLite /data/jt20.db

─── Client-side state layers ─────────
│  In-memory JS object: appState      │
│  (prescription, active workout,     │
│   timer state, section states)      │
│                                     │
│  localStorage "workoutDraft"        │
│  (snapshot saved on every input)    │
└─────────────────────────────────────
```

**Data flow for starting a workout:**
1. User taps day button on home view
2. JS calls `GET /api/v1/prescription/{week}/{day}`
3. Prescription JSON stored in `appState.prescription`
4. `appState.draft` initialized with week/day/lift + empty set arrays
5. `saveDraft()` writes to `localStorage.workoutDraft`
6. View switches to workout screen
7. `renderWorkout(appState.prescription)` populates all sections

**Data flow for completing workout:**
1. User taps "Complete Workout"
2. JS assembles payload from `appState.draft`
3. `POST /api/v1/workouts` called
4. On 201: check `response.new_prs.length > 0` → show PR modal if yes
5. `clearDraft()` removes from localStorage
6. Navigate to home view

### Recommended Project Structure

```
frontend/
├── nginx.conf         # Already defined; serves index.html + /api/ proxy
├── manifest.json      # PWA manifest (icons: canvas-generated on first load)
└── index.html         # Everything: CSS + HTML + JS in single file

Layout of index.html:
<!DOCTYPE html>
<html>
<head>
  <meta viewport ...>
  <meta name="theme-color" content="#111111">
  <link rel="manifest" href="/manifest.json">
  <style>
    /* 1. CSS Custom Properties (design tokens) */
    /* 2. Reset + base styles */
    /* 3. Layout utilities (container, flex, grid) */
    /* 4. Component styles (buttons, inputs, cards, sections) */
    /* 5. View-specific styles (home, workout, settings) */
    /* 6. FAB styles */
    /* 7. Modal styles */
    /* 8. Media queries */
  </style>
</head>
<body>
  <!-- View: Home -->
  <div id="view-home" class="view active">...</div>

  <!-- View: Workout -->
  <div id="view-workout" class="view">...</div>

  <!-- View: Settings -->
  <div id="view-settings" class="view">...</div>

  <!-- Modals -->
  <dialog id="modal-pr">...</dialog>
  <dialog id="modal-confirm-day">...</dialog>

  <!-- FAB Rest Timer -->
  <div id="fab-timer" class="fab">...</div>

  <script>
    /* 1. State module: appState, saveDraft(), loadDraft(), clearDraft() */
    /* 2. API module: apiFetch(), getBlocks(), getPrescription(), postWorkout() */
    /* 3. Navigation module: showView(), initHistory(), handlePopState() */
    /* 4. Home view module: renderHome(), handleDayTap() */
    /* 5. Workout view module: renderWorkout(), initSections(), handleSetInput() */
    /* 6. Drop set module: calculateDropWeight(), renderDropSets() */
    /* 7. Timer module: createTimer(), startTimer(), pauseTimer(), resetTimer() */
    /* 8. Settings view module: renderSettings() */
    /* 9. Boot: DOMContentLoaded → loadDraft() → showView() → renderHome() */
  </script>
</body>
</html>
```

### Pattern 1: View Switching with History API

**What:** Show/hide view divs; pushState on navigate; popstate to go back.

**When to use:** All navigation between home/workout/settings.

```javascript
// Source: MDN Web API — History API (developer.mozilla.org/en-US/docs/Web/API/History_API)

const VIEWS = ['home', 'workout', 'settings'];

function showView(name, pushToHistory = true) {
  // Hide all views
  VIEWS.forEach(v => {
    document.getElementById(`view-${v}`).classList.remove('active');
  });
  // Show requested view
  document.getElementById(`view-${name}`).classList.add('active');

  // Update history
  if (pushToHistory) {
    history.pushState({ view: name }, '', `/${name === 'home' ? '' : name}`);
  }

  // Show/hide FAB timer (workout screen only)
  document.getElementById('fab-timer').style.display =
    name === 'workout' ? 'flex' : 'none';
}

// On initial load: set initial history state
window.addEventListener('DOMContentLoaded', () => {
  history.replaceState({ view: 'home' }, '', '/');
  showView('home', false);
});

// Back button
window.addEventListener('popstate', (e) => {
  const view = e.state?.view ?? 'home';
  showView(view, false); // false = don't push again
});
```

**CSS for view switching:**
```css
.view { display: none; }
.view.active { display: block; }
```

### Pattern 2: Input Type Recommendation for Mobile

**What:** Use `<input type="text" inputmode="decimal">` for weight fields, `<input type="text" inputmode="numeric">` for reps and RPE.

**Why NOT `type="number"`:**
- iOS Safari does not reliably show a numeric keypad for `type="number"` without additional attributes.
- `type="number"` allows keyboard arrow key increment/decrement which can accidentally change values.
- `type="number"` rejects non-numeric characters with no feedback (the value becomes empty string silently).
- `type="number"` has leading-zero truncation bugs.
- `type="text" inputmode="decimal"` shows the same decimal keyboard on iOS as `type="number"`, but gives full control over the value string.

**Recommended input:**
```html
<!-- Weight (decimals allowed: 185, 185.5, 92.5) -->
<input
  type="text"
  inputmode="decimal"
  pattern="[0-9]*\.?[0-9]*"
  placeholder="lbs"
  class="input-weight"
  min-height: 44px
>

<!-- Reps (integers only) -->
<input
  type="text"
  inputmode="numeric"
  pattern="[0-9]*"
  placeholder="reps"
  class="input-reps"
>

<!-- RPE (integers 6-10) -->
<input
  type="text"
  inputmode="numeric"
  pattern="[6-9]|10"
  placeholder="RPE"
  class="input-rpe"
>
```

[CITED: css-tricks.com/everything-you-ever-wanted-to-know-about-inputmode] [CITED: olliewilliams.xyz/blog/guide-to-html-number-input]

**PWA standalone mode:** `inputmode` works identically in PWA standalone mode vs browser mode on both iOS (Safari 12.2+) and Android Chrome. The keyboard type is determined by the attribute, not by how the app is launched. [ASSUMED — not explicitly confirmed in documentation for standalone PWA launch mode, but consistent with how standalone mode works: it's the same WebKit/Chrome renderer]

**iOS locale quirk:** On iOS, `inputmode="decimal"` shows a comma as the decimal separator when the device is set to a locale that uses commas (e.g., European locales). Since this is a personal app with a known user, this is not a concern. [CITED: olliewilliams.xyz/blog/guide-to-html-number-input]

### Pattern 3: Editable Default Input Pattern

**What:** Pre-fill a weight field with a calculated value. On focus: clear the field. On blur: if user typed nothing, restore the calculated value.

**The cleanest implementation:**
```javascript
// Source: MDN + CSS-Tricks patterns, with iOS focus/blur gotcha accounted for

function makeEditableDefault(inputEl, getDefaultValue) {
  // Store the calculated default as a data attribute
  function setDefault(value) {
    inputEl.dataset.default = value;
    inputEl.value = value;
    inputEl.placeholder = value; // fallback: shows in gray when empty
  }

  inputEl.addEventListener('focus', function() {
    // Clear field for typing — user can now enter their own value
    this.value = '';
  });

  inputEl.addEventListener('blur', function() {
    // If user left field empty, restore the calculated default
    if (this.value === '' || this.value === null) {
      this.value = this.dataset.default;
    }
    // Validate and format: ensure it's a valid positive number
    const parsed = parseFloat(this.value);
    if (isNaN(parsed) || parsed <= 0) {
      this.value = this.dataset.default; // restore if invalid
    }
    // Trigger draft save
    saveDraft();
  });

  return { setDefault };
}

// Usage: after RM is logged, calculate and initialize drop set weights
function renderDropSets(rmWeight, dropPct, dropSets, isAmrap) {
  const dropWeight = roundToNearest5(rmWeight * dropPct);

  dropSets.forEach((setEl, i) => {
    const weightInput = setEl.querySelector('.input-weight');
    const ctrl = makeEditableDefault(weightInput, () => dropWeight);
    ctrl.setDefault(dropWeight); // sets value AND dataset.default
  });
}
```

**iOS Safari gotcha — blur fires before click:**
When the user focuses a weight input, then immediately taps a button (e.g., "Add Set"), the browser fires `blur` on the input before `click` fires on the button. If `blur` unmounts or hides the button, the click is lost. Prevention: attach `mousedown`/`touchstart` on any buttons that must remain visible during field editing, and call `event.preventDefault()` on those events to block the focus transfer:

```javascript
// On any button that must survive while an editable-default input is focused:
button.addEventListener('mousedown', e => e.preventDefault());
// The click event still fires; only the focus-transfer (and blur) is blocked.
```

[CITED: medium.com/@ss-tech/the-ios-focus-blur-lifecycle-clash-334b25ae45bd]

**UX consideration:** The CONTEXT.md decision is to clear on focus. This is correct for the drop set UX — the user wants to quickly accept the weight (enter reps only) or override it. Do NOT use the alternative of "select all on focus" because that doesn't signal clearly to the user that overriding is as simple as just typing. The cleared field is the signal.

### Pattern 4: FAB Rest Timer with iOS Safe Area

**What:** `position:fixed` FAB at bottom-right, accounting for iOS home indicator.

```css
/* Source: MDN env() + CSS-Tricks safe area guide */
:root {
  --color-bg: #111111;
  --color-text: #f0f0f0;
  --color-text-secondary: #888888;
  --color-accent: #3b82f6;
  --color-border: #333333;
  --font-stack: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
}

#fab-timer {
  position: fixed;
  bottom: calc(1.5rem + env(safe-area-inset-bottom));
  right: 1.5rem;
  width: 56px;
  height: 56px;
  border-radius: 50%;
  background-color: var(--color-accent);
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 0.75rem;
  font-weight: 600;
  cursor: pointer;
  border: none;
  z-index: 100;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4);
  /* Safe area is 0 in browser mode, real value in PWA standalone */
}

/* FAB expands to show controls */
#fab-timer.expanded {
  border-radius: 12px;
  width: auto;
  height: auto;
  padding: 1rem;
  flex-direction: column;
  gap: 0.75rem;
}
```

**Required viewport meta tag for safe-area to work:**
```html
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
```

Without `viewport-fit=cover`, `env(safe-area-inset-bottom)` returns 0.

[CITED: benfrain.com/css-environment-variables-iphonex] [CITED: developer.mozilla.org/en-US/docs/Web/CSS/env]

**iOS keyboard + fixed element jump warning:**
When a text input is focused, iOS Safari resizes the visual viewport but NOT the layout viewport, causing `position:fixed` elements to scroll with the page visually. This is a longstanding iOS bug with no perfect fix. Mitigation strategy for Phase 2:
- The FAB timer is only needed BETWEEN sets, not while the user is typing weights. The FAB being out of position during keyboard-open is acceptable UX — the user is focused on entering the weight.
- Alternatively, hide the FAB while any input is focused (add/remove a class on `focusin`/`focusout` events on the workout form).

```javascript
// Hide FAB when any input is being edited
document.getElementById('view-workout').addEventListener('focusin', (e) => {
  if (e.target.matches('input, textarea')) {
    document.getElementById('fab-timer').style.opacity = '0.3';
  }
});
document.getElementById('view-workout').addEventListener('focusout', () => {
  document.getElementById('fab-timer').style.opacity = '1';
});
```

[CITED: copyprogramming.com — iOS fixed position on input focus guide]

### Pattern 5: Timer Implementation

**What:** Countdown timer that doesn't drift, survives tab switch throttling.

**Use setInterval with Date.now drift correction — not raw setInterval tick:**
```javascript
// Source: MDN + Pontis Technology article on setInterval drift

function createTimer() {
  let intervalId = null;
  let endTime = null;     // absolute timestamp when timer hits 0
  let remaining = 0;      // seconds remaining
  let running = false;

  function start(seconds) {
    remaining = seconds;
    endTime = Date.now() + seconds * 1000;
    running = true;
    clearInterval(intervalId);
    intervalId = setInterval(tick, 1000);
    tick(); // immediate first update
  }

  function tick() {
    if (!running) return;
    const now = Date.now();
    const newRemaining = Math.max(0, Math.ceil((endTime - now) / 1000));

    if (newRemaining !== remaining) {
      remaining = newRemaining;
      updateDisplay(remaining);
    }

    if (remaining === 0) {
      clearInterval(intervalId);
      running = false;
      onComplete();
    }
  }

  function pause() {
    clearInterval(intervalId);
    running = false;
    remaining = Math.max(0, Math.ceil((endTime - Date.now()) / 1000));
  }

  function resume() {
    endTime = Date.now() + remaining * 1000;
    running = true;
    intervalId = setInterval(tick, 1000);
  }

  function reset() {
    clearInterval(intervalId);
    running = false;
    remaining = 0;
    endTime = null;
    updateDisplay(0);
  }

  // Handle tab switch: clear interval when hidden, resume when visible
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      clearInterval(intervalId);
    } else if (running) {
      // When page becomes visible again, recalculate from endTime
      intervalId = setInterval(tick, 1000);
      tick(); // immediate update to correct drift
    }
  });

  return { start, pause, resume, reset, get remaining() { return remaining; } };
}
```

**Key insight:** By storing `endTime` as an absolute timestamp (not a relative remaining count), the timer auto-corrects when the tab resumes. The browser may have throttled `setInterval` to once per minute while hidden, but the display immediately shows the correct remaining time on tab restore because it's calculated from wall clock time. [CITED: pontistechnology.com — setInterval drift article]

**Draft persistence:** Timer state (remaining seconds, running bool, endTime) should be written to `localStorage.workoutDraft` every 5 seconds, not every tick, to avoid excessive writes. This aligns with DATA-14 from REQUIREMENTS.md (Phase 4 will formalize this).

```javascript
// Every 5 seconds, mirror timer state to draft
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

### Pattern 6: Drop Set Calculation (Client-Side)

**What:** After user logs T1 RM weight, calculate drop set weights client-side.

```javascript
// Rounding to nearest 5 lbs (standard barbell weight)
function roundToNearest5(weight) {
  return Math.round(weight / 5) * 5;
}

// Called when user taps "Log RM"
function onRMLogged(rmWeight, rmReps) {
  const presc = appState.prescription.t1;
  let dropWeight;

  if (presc.drop_set_basis === 'rm') {
    // Block 2: use today's RM weight
    dropWeight = roundToNearest5(rmWeight * presc.drop_set_pct);
  } else {
    // Block 1: use stored TM from prescription (already calculated server-side)
    // Server sends drop_set_pct; T1 TM is available in prescription or blocks response
    dropWeight = roundToNearest5(appState.prescription.t1_tm * presc.drop_set_pct);
  }

  // Store in draft
  appState.draft.t1.rmWeight = rmWeight;
  appState.draft.t1.rmReps = rmReps;

  // Initialize drop set rows with editable defaults
  renderDropSets(dropWeight, presc.drop_set_count, presc.drop_set_reps, presc.is_amrap);

  // Auto-expand drop sets section
  expandSection('section-drops');
  saveDraft();
}
```

**Note on T1 TM availability:** The prescription response from Phase 1 includes warmup weights calculated from TM (40%/55%/70%). To calculate Block 1 drop sets client-side, the frontend also needs the raw TM value. Check whether Phase 1's prescription response includes `t1_tm` directly. If not, the blocks response (`GET /blocks/current`) always has `tm_squat`, `tm_bench`, etc. The simplest approach: fetch both at workout start, or add `t1_tm` to the prescription response. See API Contract section below.

### Pattern 7: Section Collapse/Expand Accordion

**What:** Collapsible sections using `<details>`/`<summary>` with programmatic control.

**Recommended approach:** Use `<details>`/`<summary>` for native toggle behavior, plus JS to add auto-collapse and collapsed-state summary text.

```html
<details id="section-warmup" class="workout-section" open>
  <summary class="section-header">
    <span class="section-title">T1 Warm-Up</span>
    <span class="section-summary"></span>  <!-- populated by JS on complete -->
    <span class="section-chevron">▾</span>
  </summary>
  <div class="section-content">
    <!-- set rows here -->
    <button class="btn-mark-complete" data-section="warmup">Mark Complete</button>
  </div>
</details>
```

```javascript
// Auto-collapse on completion
function markSectionComplete(sectionId, summaryText) {
  const section = document.getElementById(sectionId);
  const summaryEl = section.querySelector('.section-summary');

  summaryEl.textContent = summaryText; // e.g., "4 sets complete"
  section.removeAttribute('open');     // collapse
  section.dataset.complete = 'true';

  // Auto-expand the next section
  const nextSection = getNextSection(sectionId);
  if (nextSection) {
    nextSection.setAttribute('open', '');
  }
}

// Manual toggle always works via native <details> behavior — no JS needed
// for the basic open/close. Summary text updates are the only JS responsibility.
```

**Animation note:** Native `<details>` has no slide animation in browsers before Chrome 129 (Sep 2024). As of May 2026, Chrome/Edge have `interpolate-size` support for smooth animations; Firefox and Safari 16 do not. Recommendation: skip the slide animation — sections open/close instantly. This is consistent with the "no animation library" constraint and avoids complexity. The accordion remains fully functional. [CITED: builder.io/blog/animated-css-accordions — May 2026 browser support table]

### Pattern 8: Nordic Curl Quality Selector (Button Group)

**What:** Three-option button group acting as a segmented control, backed by hidden radio inputs.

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

```css
.quality-selector {
  display: flex;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  overflow: hidden;
  padding: 0;
  border: none;
  gap: 0;
}

.quality-btn {
  flex: 1;
  min-height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  background: var(--color-bg);
  border: 1px solid var(--color-border);
  cursor: pointer;
  user-select: none;
}

.quality-btn:first-child { border-radius: 8px 0 0 8px; }
.quality-btn:last-child  { border-radius: 0 8px 8px 0; }

/* Hide the actual radio button */
.quality-btn input[type="radio"] {
  position: absolute;
  opacity: 0;
  width: 0;
  height: 0;
}

/* Selected state — pure CSS, no JavaScript needed */
.quality-btn input[type="radio"]:checked + span,
.quality-btn:has(input[type="radio"]:checked) {
  background: var(--color-accent);
  color: #fff;
}
```

[CITED: developer.mozilla.org/en-US/docs/Web/CSS/:has — CSS :has() baseline support 2023]

**Note:** `:has()` selector is baseline available since December 2023 (Safari 15.4, Chrome 105, Firefox 121). Safe to use without polyfill for this personal app.

### Pattern 9: PR Celebration Modal

**What:** Full-page overlay shown after workout submit if `new_prs.length > 0`.

```html
<dialog id="modal-pr">
  <div class="modal-content">
    <h2>New PRs!</h2>
    <ul id="pr-list">
      <!-- populated by JS after POST /workouts response -->
    </ul>
    <button id="btn-dismiss-pr" class="btn-primary">Nice work</button>
  </div>
</dialog>
```

```javascript
function showPRModal(newPrs) {
  const list = document.getElementById('pr-list');
  list.innerHTML = newPrs.map(pr => `
    <li>
      ${capitalize(pr.lift)} ${pr.reps}RM: ${pr.weight} lbs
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
dialog::backdrop {
  background: rgba(0, 0, 0, 0.7);
}

dialog {
  background: #1a1a1a;
  border: 1px solid var(--color-border);
  border-radius: 12px;
  color: var(--color-text);
  max-width: min(400px, 90vw);
  padding: 2rem;
}
```

[CITED: developer.mozilla.org/en-US/docs/Web/HTML/Element/dialog — `<dialog>` baseline 2022]

### Pattern 10: localStorage Draft Save

**What:** Save full workout state on every input event.

```javascript
const DRAFT_KEY = 'workoutDraft';

function saveDraft() {
  if (!appState.draft) return;
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(appState.draft));
  } catch (e) {
    // localStorage full or private browsing — fail silently in Phase 2
    // Phase 4 will handle this properly
    console.warn('Draft save failed:', e);
  }
}

function loadDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const draft = JSON.parse(raw);
    // Check if started within last 24h
    const age = Date.now() - new Date(draft.startedAt).getTime();
    if (age > 24 * 60 * 60 * 1000) {
      clearDraft();
      return null;
    }
    return draft;
  } catch (e) {
    return null;
  }
}

function clearDraft() {
  localStorage.removeItem(DRAFT_KEY);
  appState.draft = null;
}
```

**Performance concern:** Writing to localStorage on every keypress is synchronous disk I/O. For a few hundred bytes of JSON (one workout's state), this is negligible on modern mobile devices. CONTEXT.md explicitly says no debouncing. Do not add debouncing — follow the spec. If performance is observed as an issue, the Phase 4 implementation can add debouncing then.

**Draft schema** (matches requirements.md exactly):
```json
{
  "startedAt": "2026-05-15T14:30:00Z",
  "week": 3,
  "day": 1,
  "lift": "squat",
  "t1": {
    "warmup": [
      { "setNumber": 1, "weight": 110, "reps": 5, "completed": false }
    ],
    "rmWeight": null,
    "rmReps": null,
    "dropSets": []
  },
  "t2a": {
    "exercise": "rdl",
    "weight": 205,
    "sets": [{ "setNumber": 1, "repsTarget": 6, "repsActual": null, "completed": false }]
  },
  "t3a": { "exercise": "nordic", "sets": [] },
  "t3b": { "exercise": "sissy_squat", "sets": [] },
  "notes": "",
  "timerState": { "remaining": 0, "running": false, "endTime": null }
}
```

### Anti-Patterns to Avoid

- **Using `type="number"` for weight/reps inputs:** Silently drops invalid values; arrow keys change values accidentally; iOS Safari inconsistencies. Use `type="text" inputmode="decimal/numeric"` instead.
- **Animating section open/close with max-height:** Requires knowing content height; causes performance jank on long sections. Use `<details>` open/close without animation, or the CSS Grid animation trick if animation is truly needed.
- **Using raw `setInterval` for timer display without drift correction:** setInterval is not accurate to 1 second over time. Always compute display value from `endTime - Date.now()`, not by decrementing a counter on each tick.
- **Using `height: 100vh` for full-height layouts on iOS:** The `100vh` unit does not account for the iOS Safari toolbar. Use `100dvh` for dynamic viewport (iOS Safari 16.4+) or avoid full-height layouts entirely.
- **Not including `viewport-fit=cover` in the meta viewport:** Without it, `env(safe-area-inset-bottom)` returns `0` — the FAB will overlap the iPhone home bar.
- **Inline event handlers (`onclick="..."`):** Unmaintainable at 1000+ lines. Use `addEventListener` with clearly named functions.
- **Global variable soup:** Wrap all JS in a DOMContentLoaded callback; organize as named module-like objects (`const timer = createTimer();`, `const api = createApiModule();`).
- **Dynamically creating `name` attributes for radio groups without unique set IDs:** If all Nordic quality selectors for different sets share the same `name`, only one set can be selected. Use `name="nordic-quality-set-${setNumber}"`.

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Modal with focus trap + backdrop + Escape | Custom div overlay | `<dialog>` element | Native, handles all edge cases including focus trap, backdrop click, Escape key |
| Toggle/accordion | Custom `div` + JS open/close tracking | `<details>`/`<summary>` | Native, keyboard accessible, no ARIA needed |
| Segmented control (quality selector) | Custom div click handlers + active class | Hidden `<input type="radio">` + CSS `:checked` | State management is free, keyboard accessible, no JS needed |
| HTTP error handling | Per-fetch try/catch everywhere | Centralized `apiFetch()` wrapper | All API calls go through one function; error display is consistent |
| Rounding to nearest 5 lbs | Custom rounding library | `Math.round(x / 5) * 5` | Three words. |

---

## API Contract Summary

### What Phase 2 Needs from Phase 1 API

All endpoints are already designed. Below is a quick-reference contract of exactly what Phase 2 calls and what it needs from each response.

**`GET /api/v1/blocks/current`** — Called on home screen load.

Phase 2 needs from response:
- `block_number` (1 or 2) — affects drop set basis logic
- `current_week` — displayed on home; passed to prescription endpoint
- `days_logged_this_week` — array of day numbers already logged this week
- `tm_squat`, `tm_bench`, `tm_deadlift`, `tm_ohp` — displayed in TM grid
- `t2a_tm_rdl`, `t2a_tm_bss`, etc. — displayed in TM grid (settings)
- `id` — needed for PUT calls (transition, advance-week)

**`GET /api/v1/prescription/{week}/{day}`** — Called when workout screen opens.

Phase 2 needs:
- `t1.rm_target` — "Find your Xrm today"
- `t1.drop_set_basis` — "tm" or "rm" — determines client-side calc formula
- `t1.drop_set_pct` — percentage used for drop weight calculation
- `t1.drop_set_count` — number of drop sets to render
- `t1.drop_set_reps` — reps target per drop set
- `t1.warmup` — array of `{weight, reps}` for warmup rows
- `t1.alltime_pr` — shown before RM attempt: `{weight, date, reps}`
- `t1.block1_pr` — shown in Block 2 as "target to beat": `{weight, date}`
- `t2a.exercise`, `t2a.weight`, `t2a.reps`, `t2a.sets`, `t2a.is_rest_week`
- `t3.is_rest_week`, `t3.rep_target`, `t3.mrs_count`
- `t3.t3a.exercise`, `t3.t3a.is_nordic`
- `t3.t3b.exercise`, `t3.t3b.is_nordic`

**Gap identified:** Phase 2 needs `t1.t1_tm` (the raw T1 Training Max) in the prescription response to calculate Block 1 drop set weights client-side. The current Phase 1 design returns `warmup` weights (pre-calculated) but not the raw TM explicitly. Options:
1. Add `t1_tm` to the prescription response (recommended — cleanest)
2. Store the TM from `GET /blocks/current` in `appState` and use it during drop set calculation
3. Calculate drop set weight server-side and include it in prescription (but this breaks real-time RM-based calculation for Block 2)

**Recommendation:** Option 2 is the zero-API-change path: Phase 2 fetches `GET /blocks/current` on workout start (already needed for home screen), stores the current block in `appState`, and uses `tm_{lift}` for Block 1 drop set calculation. Option 1 is cleaner but requires a Phase 1 API change.

**`POST /api/v1/workouts`** — Called on "Complete Workout."

Phase 2 sends (per Phase 1 research — payload structure confirmed):
```json
{
  "block_id": 1,
  "week": 3, "day": 1, "lift": "squat",
  "notes": "felt strong today",
  "t1_sets": [
    {"set_type": "warmup", "set_number": 1, "weight": 110, "reps_actual": 5, "is_amrap": 0},
    {"set_type": "rm_attempt", "set_number": 1, "weight": 225, "reps_actual": 6, "is_amrap": 0},
    {"set_type": "drop_set", "set_number": 1, "weight": 180, "reps_target": 4, "reps_actual": 4, "is_amrap": 0, "drop_set_basis": "tm"},
    {"set_type": "drop_set", "set_number": 2, "weight": 180, "reps_target": 4, "reps_actual": 4, "is_amrap": 0, "drop_set_basis": "tm"},
    {"set_type": "drop_set", "set_number": 3, "weight": 180, "reps_target": 4, "reps_actual": 7, "is_amrap": 1, "drop_set_basis": "tm"}
  ],
  "t2a_sets": [
    {"exercise": "rdl", "tm_used": 295.0, "pct_used": 0.70, "weight": 205.0, "reps_target": 6, "reps_actual": 6, "completed": 1}
  ],
  "t3_sets": [
    {"exercise": "nordic", "set_type": "rm", "set_number": 1, "weight": null, "reps_actual": 8, "quality": "slow"},
    {"exercise": "sissy_squat", "set_type": "rm", "set_number": 1, "weight": null, "reps_actual": 12, "quality": null}
  ]
}
```

Phase 2 reads from response:
- `workout_id` — to confirm success
- `new_prs` — array of `{lift, reps, weight, is_alltime}` — triggers PR modal if non-empty

**`POST /api/v1/blocks`** — Called from empty state "Start Block 1" flow.

Phase 2 sends: all T1 TMs + T2a starting weights. Response gives new block ID and state; Phase 2 transitions to home view.

---

## Common Pitfalls

### Pitfall 1: iOS Fixed Position and Virtual Keyboard

**What goes wrong:** When user taps a weight input field, the keyboard opens. iOS Safari shifts the visual viewport up to keep the input visible, but the FAB timer (position:fixed, bottom-right) visually moves with the page scroll — it appears to jump or scroll behind other content.

**Why it happens:** iOS Safari does not resize the layout viewport when the keyboard opens. `position:fixed` elements are anchored to the layout viewport, but the visual viewport shifts independently. This is a 10+ year-old known iOS Safari bug.

**How to avoid:**
1. Reduce the FAB opacity when any input is focused (see Pattern 4 code above). This signals to the user that the timer is temporarily de-emphasized while typing.
2. Do NOT try to use `window.visualViewport` API to reposition the FAB — Safari's VisualViewport support is incomplete and unreliable per current reports.
3. Test on a real iPhone or iOS simulator, not just Chrome DevTools device emulation (Chrome's keyboard simulation is not accurate to iOS behavior).

**Warning signs:** Chrome DevTools shows no issue; real iPhone shows FAB jumping.

### Pitfall 2: setInterval Timer Drift on Tab Switch

**What goes wrong:** User starts a 3-minute rest timer, switches apps to check text messages (PWA goes to background), returns 2 minutes later to find the timer shows 3:00 again or is far off.

**Why it happens:** Background PWAs on iOS and Android have `setInterval` throttled (iOS: eventually suspended; Android Chrome: throttled to 1 call/minute for background tabs).

**How to avoid:** Store `endTime = Date.now() + seconds * 1000` when timer starts. On every tick (and on page visibility restore), compute `remaining = Math.ceil((endTime - Date.now()) / 1000)`. The timer is always accurate regardless of how many ticks fired.

**Warning signs:** Timer shows incorrect time after switching apps and returning.

### Pitfall 3: type="number" on iOS Safari

**What goes wrong:** Numeric keyboard does not reliably appear on iOS Safari for `<input type="number">`. Values entered may be silently dropped.

**Why it happens:** iOS Safari's implementation of `type="number"` is inconsistent about triggering the numeric keypad, and it silently rejects values that don't parse as numbers (empty string, commas in some locales).

**How to avoid:** Use `<input type="text" inputmode="decimal">` for weights and `<input type="text" inputmode="numeric">` for reps/RPE throughout. Validate values in the `blur` event handler.

**Warning signs:** User types a weight, taps away, field appears empty.

### Pitfall 4: blur Before click on iOS (Editable Default Pattern)

**What goes wrong:** User focuses a drop set weight field (clears to allow typing), decides not to change it, taps the "Mark Complete" button. The `blur` fires, restores the default value — but the `click` on "Mark Complete" was lost because `blur` triggered a DOM rerender.

**Why it happens:** iOS fires events in order: `touchstart` → `blur` → `click`. If `blur` causes DOM changes (e.g., re-renders the section), the button that was tapped may no longer exist by the time `click` fires.

**How to avoid:** Do NOT re-render the entire section in the `blur` handler. Only update the input's `value` property (not innerHTML of parent). Add `mousedown` + `event.preventDefault()` on critical action buttons to prevent blur-before-click.

**Warning signs:** Tapping "Mark Complete" after focusing a weight field does nothing.

### Pitfall 5: Missing viewport-fit=cover

**What goes wrong:** The FAB timer overlaps the iPhone home indicator bar at the bottom of the screen.

**Why it happens:** Without `viewport-fit=cover` in the meta viewport tag, `env(safe-area-inset-bottom)` evaluates to `0` regardless of the device.

**How to avoid:** Always include `viewport-fit=cover`:
```html
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
```

**Warning signs:** FAB looks fine in browser; on real iPhone the timer overlaps the home bar.

### Pitfall 6: <details> Animation Not Working Cross-Browser

**What goes wrong:** Developer adds CSS to animate `<details>` open/close. It works in Chrome but shows instant snap in Safari (iOS/macOS).

**Why it happens:** `interpolate-size: allow-keywords` (needed for `height: auto` transitions) is only supported in Chromium as of May 2026. Safari and Firefox still snap.

**How to avoid:** Do not add open/close animation. Accept instant snap. This is a progressive enhancement decision — the accordion works identically on all browsers, just without a slide. If animation is truly required, use the CSS grid trick (animates in all browsers) but it requires additional markup.

**Warning signs:** Demo works great in Chrome DevTools; client says "it doesn't animate on my iPhone."

### Pitfall 7: Radio Group name Collision in T3 Sets

**What goes wrong:** All Nordic curl quality selectors for different sets share `name="nordic-quality"`. Selecting "Slow" for set 2 deselects "Moderate" from set 1.

**Why it happens:** Radio buttons with the same `name` form a single exclusive group across the entire document.

**How to avoid:** Use `name="nordic-quality-${setIndex}"` when creating set rows dynamically. Each set must have its own unique group name.

**Warning signs:** Logging multiple Nordic curl sets; changing the second set's quality deselects the first.

### Pitfall 8: localStorage Draft Save Fails in Private Browsing

**What goes wrong:** iOS Safari in Private Browsing mode throws `SecurityError` on `localStorage.setItem()`.

**Why it happens:** Safari blocks all localStorage access in Private mode.

**How to avoid:** Wrap all `localStorage` calls in try/catch. Fail silently in Phase 2. Workout can still be completed (draft is in-memory), but recovery won't work after crash. Phase 4 handles this more thoroughly.

**Warning signs:** App crashes silently on first workout interaction in Private mode.

---

## index.html Structural Organization

For a 1000-2000 line single file, maintainability comes from **strict section ordering** and **comment headers**:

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
    /* ================================================
       1. DESIGN TOKENS (CSS Custom Properties)
       ================================================ */
    :root { --color-bg: #111111; /* ... */ }

    /* ================================================
       2. RESET + BASE
       ================================================ */

    /* ================================================
       3. LAYOUT UTILITIES
       ================================================ */

    /* ================================================
       4. COMPONENT STYLES
       ================================================ */
    /* Buttons, inputs, cards, badges, set rows */

    /* ================================================
       5. HOME VIEW
       ================================================ */

    /* ================================================
       6. WORKOUT VIEW
       ================================================ */

    /* ================================================
       7. SETTINGS VIEW
       ================================================ */

    /* ================================================
       8. FAB TIMER
       ================================================ */

    /* ================================================
       9. MODALS
       ================================================ */

    /* ================================================
       10. RESPONSIVE (min-width: 600px)
       ================================================ */
  </style>
</head>
<body>
  <!-- ================================================
       VIEW: HOME
       ================================================ -->
  <div id="view-home" class="view active">
    <!-- app header, block/week label, TM grid, day buttons -->
  </div>

  <!-- ================================================
       VIEW: WORKOUT
       ================================================ -->
  <div id="view-workout" class="view">
    <!-- <details> sections: warmup, rm, drops, t2a, t3, notes, complete -->
  </div>

  <!-- ================================================
       VIEW: SETTINGS
       ================================================ -->
  <div id="view-settings" class="view">
    <!-- TM inputs, T2a display, save button -->
  </div>

  <!-- ================================================
       FAB TIMER
       ================================================ -->
  <div id="fab-timer" class="fab" role="button" aria-label="Rest timer">
    <!-- collapsed: time display; expanded: controls + presets -->
  </div>

  <!-- ================================================
       MODALS
       ================================================ -->
  <dialog id="modal-pr"><!-- PR celebration --></dialog>
  <dialog id="modal-confirm-day"><!-- logged day confirmation --></dialog>

  <script>
    /* ================================================
       MODULE: State
       ================================================ */
    const appState = { block: null, prescription: null, draft: null };
    function saveDraft() { /* ... */ }
    function loadDraft() { /* ... */ }
    function clearDraft() { /* ... */ }

    /* ================================================
       MODULE: API
       ================================================ */
    async function apiFetch(path, options = {}) { /* centralized fetch with error handling */ }
    async function getBlockCurrent() { /* ... */ }
    async function getPrescription(week, day) { /* ... */ }
    async function postWorkout(payload) { /* ... */ }
    async function postBlocks(payload) { /* ... */ }

    /* ================================================
       MODULE: Navigation
       ================================================ */
    function showView(name, push = true) { /* ... */ }

    /* ================================================
       MODULE: Home View
       ================================================ */
    async function renderHome() { /* ... */ }
    function handleDayTap(day) { /* ... */ }

    /* ================================================
       MODULE: Workout View
       ================================================ */
    function renderWorkout(prescription) { /* ... */ }
    function renderWarmupSection(warmupSets) { /* ... */ }
    function renderRMSection(t1) { /* ... */ }
    function renderDropSection(dropWeight, dropSets, dropReps) { /* ... */ }
    function renderT2aSection(t2a) { /* ... */ }
    function renderT3Section(t3) { /* ... */ }
    function makeEditableDefault(inputEl, getDefault) { /* ... */ }
    function onRMLogged(weight, reps) { /* ... */ }
    function markSectionComplete(sectionId, summaryText) { /* ... */ }
    function handleCompleteWorkout() { /* ... */ }

    /* ================================================
       MODULE: Timer
       ================================================ */
    const globalTimer = createTimer(updateTimerDisplay, onTimerComplete);
    function createTimer(onTick, onComplete) { /* ... */ }
    function updateTimerDisplay(seconds) { /* ... */ }

    /* ================================================
       MODULE: Settings View
       ================================================ */
    function renderSettings() { /* ... */ }

    /* ================================================
       MODULE: PWA / Icons
       ================================================ */
    function generateIcons() { /* canvas-based icon generation for manifest */ }

    /* ================================================
       BOOT
       ================================================ */
    window.addEventListener('DOMContentLoaded', async () => {
      generateIcons();
      history.replaceState({ view: 'home' }, '', '/');
      window.addEventListener('popstate', (e) => showView(e.state?.view ?? 'home', false));
      await renderHome();
    });
  </script>
</body>
</html>
```

---

## Validation Architecture

`nyquist_validation` is `false` in `.planning/config.json`. Full test suite is not required. However, the following validation strategy supports confident development:

### Manual Browser Testing (Primary)

1. **Home screen:** Load `http://localhost/` — verify block/week display, TM grid, 4 day buttons with correct completion state.
2. **Prescription fetch:** Click a day button — verify workout screen renders all sections with correct weights/reps.
3. **Input keyboards:** On a real Android phone, tap weight field — verify decimal keyboard appears. Tap reps field — verify integer keyboard. Test same on iPhone.
4. **Editable default:** Tap a drop set weight field — verify it clears. Tab/tap away without entering — verify calculated weight restores.
5. **Section collapse:** Mark warmup complete — verify section collapses with summary text; verify next section expands.
6. **Drop set calculation:** Enter RM weight — verify drop sets appear with correct calculated weights.
7. **Timer FAB:** Tap FAB — verify it expands. Tap a preset — verify countdown starts. Switch to another app and return — verify timer shows correct remaining time (drift test).
8. **Complete workout:** Fill in all required fields — tap Complete — verify POST fires (check DevTools Network) — verify PR modal if applicable — verify navigation to home.
9. **Empty state:** No active block — verify "Start Block 1" CTA and `---` placeholders.
10. **Desktop at 800px:** Verify max-width centering and no horizontal scroll.

### curl API Tests (Against Running API)

```bash
# Verify prescription endpoint shape before Phase 2 UI development
curl -s http://localhost:8000/api/v1/prescription/3/1 | python3 -m json.tool

# Verify blocks/current returns days_logged_this_week
curl -s http://localhost:8000/api/v1/blocks/current | python3 -m json.tool

# Verify POST /workouts returns new_prs
curl -s -X POST http://localhost:8000/api/v1/workouts \
  -H "Content-Type: application/json" \
  -d '{"block_id":1,"week":3,"day":1,"lift":"squat","notes":"","t1_sets":[],"t2a_sets":[],"t3_sets":[]}' \
  | python3 -m json.tool
```

### Device Testing (Required before Phase 2 sign-off)

- **Android Chrome** (primary target): Test all keyboard behaviors, FAB position, timer, all tap targets
- **iPhone Safari** (secondary): Test inputmode keyboards, position:fixed behavior, safe-area-inset
- **Desktop Chrome at 600px+ width:** Test responsive layout, max-width container, PR board placeholder structure

---

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| nginx | Frontend serving | ✓ (Docker) | Alpine image | — |
| FastAPI API (from Phase 1) | All API calls | Depends on Phase 1 execution | — | Can mock with static JSON for early UI dev |
| Docker | Container build/run | ✓ | 29.4.3 | — |
| curl | API testing | ✓ | 8.14.1 | browser DevTools Network tab |
| node | Not needed | ✓ (v20) | v20.19.2 | N/A — no build step |
| Android device / Chrome | Mobile UX testing | [ASSUMED] | — | Chrome DevTools device emulation (partial) |
| iPhone / iOS Safari | iOS-specific testing | [ASSUMED] | — | BrowserStack if no physical device |

**Missing dependencies with no fallback:**
- Real iOS device or BrowserStack for iPhone-specific position:fixed + keyboard testing. Chrome DevTools does not accurately simulate iOS Safari keyboard behavior.

**Note on Phase 1 dependency:** Phase 2 can begin frontend structure (HTML/CSS, section layout, static mockup with hardcoded data) before Phase 1 API is fully working. Replace `apiFetch` calls with `Promise.resolve(hardcodedMockData)` during early development.

---

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | `inputmode` attribute works identically in PWA standalone mode vs browser mode on both iOS and Android | Pattern 2, Standard Stack | Medium — if standalone mode treats inputs differently, all numeric keyboards fail; requires device testing to confirm |
| A2 | `<dialog>` element works correctly in iOS Safari 15.4+ (including PWA mode) | Pattern 9 | Low — `<dialog>` is baseline available since 2022; iOS Safari 15.4 supports it per MDN |
| A3 | Phase 1 API prescription response does NOT include `t1_tm` field; frontend must use blocks/current TM values for Block 1 drop calc | API Contract | Medium — if Phase 1 added t1_tm to prescription, Option 1 (simpler) is available; either way works |
| A4 | User's iPhone is running iOS 15.4+; user's Android is Chrome 66+ | All iOS/Android recommendations | Low — personal app, user can confirm device. If older, inputmode may show wrong keyboard |
| A5 | `:has()` CSS selector is available in target devices (iOS Safari 15.4, Chrome 105) | Pattern 8 (quality selector) | Low — fallback: add checked class via JS instead |
| A6 | `dvh` unit is available in user's browsers (iOS Safari 16.4+) | FAB safe area | Low — if not, `env(safe-area-inset-bottom)` alone still prevents notch overlap; `dvh` is only for full-height layouts |
| A7 | Position:fixed + iOS keyboard jump is acceptable UX given the opacity dimming workaround | Pitfall 1 | Medium — if user finds it disruptive, alternative is to restructure FAB as position:sticky inside workout container |

---

## Open Questions (RESOLVED)

1. **Does Phase 1 prescription endpoint include `t1_tm` (raw Training Max value)?**
   - What we know: Prescription response includes pre-calculated warmup weights (40%/55%/70%) but raw TM inclusion is not confirmed.
   - What's unclear: Is `t1_tm` in the prescription JSON or does Phase 2 need to read it from blocks/current?
   - Recommendation: Before Phase 2 implementation, inspect the actual prescription endpoint response. Use `appState.block.tm_{lift}` as the fallback (Option 2 from API Contract section).
   - **RESOLVED (Plan 02-01):** Phase 2 reads TM from `appState.block.tm_{lift}` (fetched via GET /blocks/current on workout start); no API change required. Drop set calculation in Plan 02-03 uses `appState.block` for Block 1 basis.

2. **Settings screen TM editing: which API endpoint?**
   - What we know: REQUIREMENTS.md API-09 (`PUT /blocks/{id}/t2a-tms`) exists for T2a TM updates. T1 TM editing mid-block is described in Settings screen spec.
   - What's unclear: Phase 1 did not definitively include a `PUT /blocks/{id}/t1-tms` endpoint. The REQUIREMENTS.md doesn't have one explicitly. The settings screen says "TM editing with warning during active block."
   - Recommendation: Phase 2 planner should decide: (a) T1 TMs are read-only on the settings screen (only T2a TMs shown, no editing), or (b) add a new API endpoint. Simpler: only show T1 TMs as read-only with a "contact server to change" note. This is a personal app; mid-block T1 TM editing is an edge case.
   - **RESOLVED (Plan 02-04):** T1 TMs shown as editable inputs with warning banner but Save TM button shows an informational toast only ("Settings noted — TM changes apply from next block") — no PUT /t1-tms endpoint needed in Phase 2. T2a TMs are read-only display. This avoids adding a new API endpoint while still surfacing the values.

3. **PWA icons: canvas-generated vs static PNG files?**
   - What we know: requirements.md spec says "Canvas-generated icons (192px and 512px) on first load." This means the JS generates the icon data URL, then... does what exactly? Sets it as a link element? That does not work for manifest.json `icons` array (which must be real URLs).
   - What's unclear: How to make a canvas-generated icon work with `manifest.json`? The manifest refers to `/icon-192.png` which nginx must serve as a static file.
   - Recommendation: Simplest path for Phase 2: create static placeholder icon PNGs (solid color rectangle with "JT" text) and include them in `frontend/` directory. The "canvas-generated on first load" requirement (PWA-02) can be implemented in Phase 4 as a service worker pre-cache strategy. Phase 2 should not block on dynamic icon generation.
   - **RESOLVED (Plan 02-04):** Static placeholder PNGs (frontend/icon-192.png, frontend/icon-512.png) generated via Python; generateIcons() JS function replaced with a no-op stub. Canvas-based generation deferred to Phase 4.

---

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `type="number"` for mobile numeric input | `type="text" inputmode="decimal/numeric"` | ~2018 (inputmode support) | No more iOS keyboard inconsistency |
| `@app.on_event("startup")` (Flask/FastAPI) | N/A — this is backend; documented in Phase 1 | — | — |
| Custom overlay div for modals | `<dialog>` element | Baseline 2022 | Free focus trap, Escape key, backdrop |
| JavaScript for accordion toggle | `<details>`/`<summary>` | Baseline 2016 | Zero JavaScript for basic show/hide |
| `100vh` for full-height layouts | `100dvh` (dynamic viewport height) | Baseline 2023 | Correctly accounts for mobile browser chrome |
| `position: fixed` + JS to reposition around keyboard | `dvh` + `env(safe-area-inset-bottom)` | iOS 11+ (env), 2023 (dvh) | CSS-only solution, no JS viewport listener needed |
| `Math.round()` for timer countdown | `setInterval` + `Date.now()` endTime | Always correct pattern, often missed | Timer accuracy survives background throttling |

**Deprecated / outdated:**
- `vh` units in full-height layouts on mobile: use `dvh` instead.
- `position: fixed` with keyboard-open JS workarounds: use `dvh` + CSS-only approach.
- Custom radio button styling with pure JS click handlers: use CSS `:checked` pseudo-class.
- `onclick=""` inline handlers: use `addEventListener`.

---

## Sources

### Primary (HIGH confidence)
- [MDN Web Docs — History API](https://developer.mozilla.org/en-US/docs/Web/API/History_API/Working_with_the_History_API) — pushState, popstate patterns
- [MDN Web Docs — `<dialog>` element](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/dialog) — modal patterns, baseline support
- [MDN Web Docs — `<details>` element](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/details) — accordion, baseline support
- [MDN Web Docs — inputmode attribute](https://developer.mozilla.org/en-US/docs/Web/HTML/Global_attributes/inputmode) — keyboard type behavior
- [MDN Web Docs — env() CSS function](https://developer.mozilla.org/en-US/docs/Web/CSS/env) — safe area insets
- [MDN Web Docs — Page Visibility API](https://developer.mozilla.org/en-US/docs/Web/API/Page_Visibility_API) — visibilitychange for timer
- [CSS-Tricks — Everything About inputmode](https://css-tricks.com/everything-you-ever-wanted-to-know-about-inputmode/) — decimal vs numeric behavior on iOS/Android
- [Ollie Williams — Complete Guide to HTML Number Input](https://olliewilliams.xyz/blog/guide-to-html-number-input/) — type="number" gotchas, recommendation for type="text" inputmode
- [builder.io — Animated Accordions with Details](https://www.builder.io/blog/animated-css-accordions) — browser support table for interpolate-size (May 2026 status)
- [Phase 1 RESEARCH.md](/.planning/phases/01-prescription-engine/01-RESEARCH.md) — API endpoint design, response shapes, confirmed FastAPI patterns
- `requirements.md` (repo root) — exercise roster, T3 prescription, Nordic curl spec, draft schema

### Secondary (MEDIUM confidence)
- [Ben Frain — CSS Environment Variables (iPhone X)](https://benfrain.com/css-environment-variables-iphonex/) — viewport-fit=cover requirement
- [Medium — iOS Focus/Blur Lifecycle](https://medium.com/@ss-tech/the-ios-focus-blur-lifecycle-clash-334b25ae45bd) — blur-before-click on iOS, mousedown.preventDefault() solution
- [DEV.to — Fix Mobile Keyboard Overlap with VisualViewport](https://dev.to/franciscomoretti/fix-mobile-keyboard-overlap-with-visualviewport-3a4a) — dvh recommendation
- [Pontis Technology — setInterval drift in inactive tabs](https://pontistechnology.com/learn-why-setinterval-javascript-breaks-when-throttled/) — Date.now drift correction pattern
- [soledad penadés — Safari iOS and input type number (2024)](https://soledadpenades.com/posts/2024/safari-ios-input-type-number/) — confirms iOS Safari type=number problems
- [GitHub: springload/segmented-control](https://github.com/springload/segmented-control) — radio-based segmented control pattern

### Tertiary (LOW confidence)
- [WebSearch results — iOS timer background throttling] — general confirmation of setInterval throttling on mobile; verified against MDN visibility API
- [WebSearch results — localStorage performance] — general confirmation sync nature of localStorage; not a concern at draft payload sizes

---

## Metadata

**Confidence breakdown:**
- Standard stack (no deps): HIGH — vanilla browser APIs, verified on MDN Baseline
- Architecture patterns (view switching, accordion, dialog): HIGH — from official MDN docs
- iOS Safari keyboard behavior: MEDIUM — confirmed via multiple sources but device testing required; iOS behavior is historically subject to per-version changes
- Timer implementation: HIGH — Date.now drift correction is well-documented and correct
- editable default pattern: HIGH — standard event handling, iOS gotcha confirmed
- FAB safe area: HIGH — env() + viewport-fit=cover is official spec
- API contract: HIGH — Phase 1 RESEARCH.md confirmed response shapes

**Research date:** 2026-05-15
**Valid until:** 2026-08-15 (browser support for dvh, :has(), dialog — check if targeting older iOS versions)
