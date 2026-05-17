# Phase 5: Workout UI Polish — Research

**Researched:** 2026-05-17
**Domain:** Vanilla JS DOM manipulation, CSS theming, localStorage persistence — single-file SPA
**Confidence:** HIGH

## Summary

Phase 5 is a pure frontend polish pass on `frontend/index.html`. There are no API changes, no new
screens, and no new dependencies. All five changes (T3 timer removal, per-set complete button, set
resequencing, delete button standardization, auto-start setting) are scoped entirely to the existing
3,542-line single-file SPA.

The codebase is well-structured with clearly separated CSS sections (design tokens, component CSS),
HTML view markup, and JS modules separated by banner comments. All five changes map to specific,
identified code locations. The research below documents those exact locations, the patterns they
follow, and the pitfalls most likely to cause regressions.

**Primary recommendation:** Implement each decision as an isolated, surgically-targeted edit with
no refactoring of surrounding code. The single-file architecture means any accidental deletion or
misplaced brace can break unrelated features — small, precise diffs are safer than broad rewrites.

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

**Per-Set Complete Button**
- D-01: A `[✓]` button is added to every set row across all sections. Layout becomes `[Weight][Reps][RPE][✓][Delete]`.
- D-02: Tapping marks the row visually done (dimmed/checked). Row is NOT locked — inputs remain editable.
- D-03: Per-row interaction only — not a section-level complete action.

**Auto-Start Timer Behavior**
- D-04: When "Auto-start rest timer" is enabled, tapping the per-set complete button auto-starts the FAB timer. Applies to T1, T2a, T3.
- D-05: If FAB timer is already running, it restarts (resets and begins again).
- D-06: Auto-start does NOT fire when "Show rest timer" is disabled — FAB is hidden.

**T3 Timer Removal**
- D-07: `#t3-timer`, `.section-timer` CSS, `t3Timer` JS object, and all wiring removed entirely.
- D-08: No replacement UX. The per-set complete auto-start fills the behavioral gap.

**Set Resequencing**
- D-09: When a set is deleted, remaining sets renumber sequentially from 1. All sections: T1, T2a, T3.
- D-10: Renumbering affects display label ("Set 1", "Set 2") and `set_number` in API payload at submit.
- D-11: Resequencing is immediate on delete, not deferred to submit time.

**Delete Button Standardization**
- D-12: All delete buttons use `✕` character (replacing T3's "Remove" text).
- D-13: Delete buttons are styled red at all times — not just on hover.
- D-14: All use existing `.btn-delete-set` class.

**Settings Screen**
- D-15: New toggle "Auto-start rest timer after set" placed directly below existing "Show rest timer" toggle.
- D-16: Default: OFF.
- D-17: Persisted to localStorage under key `autoStartTimer`.

### Claude's Discretion

- Exact visual treatment for a "completed" set row (dimmed opacity, checkmark fill style, check color) — consistent with dark theme / electric blue accent.
- The `[✓]` button element type and accessible label — should be a `<button>` with `aria-label="Mark set complete"`.
- Whether to visually un-complete a set when tapped again (toggle) or keep it completed — either is fine.
- Exact red shade for delete buttons — match existing destructive/warning color already in use.

### Deferred Ideas (OUT OF SCOPE)

- UI enhancements from popular workout logging apps (Strong, Hevy) — future v2.0 Polish Phase or spike.

</user_constraints>

---

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Per-set complete button (DOM) | Frontend (browser) | — | Pure DOM element added to JS-built set rows |
| Complete button visual state | Frontend (browser) | — | CSS class toggle on the set row div |
| Auto-start timer logic | Frontend (browser) | — | Reads localStorage setting, calls globalTimer.start() |
| T3 timer removal (HTML/JS) | Frontend (browser) | — | Delete timerContainer render + t3Timer object |
| T3 timer removal (CSS) | Frontend (browser) | — | Remove .section-timer rules |
| Set resequencing (display) | Frontend (browser) | — | Re-walk .set-row siblings and update .set-label text |
| Set resequencing (API payload) | Frontend (browser) | — | handleCompleteWorkout reads current DOM order |
| Delete button standardization | Frontend (browser) | — | Change textContent + confirm CSS class |
| Auto-start setting (HTML) | Frontend (browser) | — | Add toggle row to settings HTML |
| Auto-start setting (localStorage) | Frontend (browser) | — | Read/write `autoStartTimer` key |

All changes are in the browser tier — no API, service worker, or backend modifications.

---

## Standard Stack

No new packages. Phase 5 is zero-dependency — pure HTML/CSS/JS in the existing single file.

### Confirmed Existing APIs in Use [VERIFIED: MDN/existing codebase]

| API | Current Usage | Phase 5 Use |
|-----|---------------|-------------|
| `localStorage.getItem/setItem` | `showFab`, `workoutDraft`, `pendingWrites` keys | Add `autoStartTimer` key |
| `document.createElement` | All set row construction | Add `<button class="btn-complete-set">` |
| `element.classList.toggle/add/remove` | View switching, section states | Toggle `.set-row--complete` on complete |
| `element.querySelectorAll('.set-row')` | Drop section resequencing (~line 2696) | Extend same pattern to all sections |
| `globalTimer.start(seconds)` | FAB preset buttons (~line 3101) | Auto-start after set complete |
| `globalTimer.reset()` | FAB reset button (~line 3095) | Reset before auto-start if running |
| `navigator.vibrate` | onTimerComplete (~line 3063) | (no change needed) |

### Package Legitimacy Audit

No external packages installed in this phase. Section skipped per protocol — not applicable.

---

## Architecture Patterns

### System Architecture (Data Flow)

```
User taps [✓] button on a set row
         |
         v
  Read localStorage 'autoStartTimer'
         |
    +----+----+
    |         |
   true      false
    |         |
    v         v
Read 'showFab'  (no timer action)
    |
  'true'? ─── false ──> (no timer action, D-06)
    |
   true
    v
globalTimer.start(defaultDuration)   [globalTimer.running? → reset first (D-05)]
         |
         v
  updateTimerDisplay()  (already wired)
         |
         v
  FAB display updates  (already wired)
```

```
User taps [✕] delete on a set row
         |
         v
  row.remove()
         |
         v
  querySelectorAll('.set-row') on parent container
         |
         v
  re-index: lbl.textContent = 'Set ' + (idx+1)
         |
         v
  saveDraft()
```

### Recommended Code Organization (no changes to file structure)

All changes land in `frontend/index.html`. Within the file, the established section banner pattern applies:

```
frontend/
└── index.html     # All Phase 5 changes here
    ├── CSS ~line 471   → .btn-delete-set color (verify already correct)
    ├── CSS ~line 584   → Remove .section-timer, .section-timer-label,
    │                     .section-timer-display, .section-timer-controls
    ├── CSS             → Add .set-row--complete rule (opacity + color)
    ├── CSS             → Add .btn-complete-set rule
    ├── HTML ~line 1237 → Add auto-start toggle row after FAB toggle
    ├── JS ~line 2226   → makeSetRow(): add [✓] button; fix resequencing in delete handler
    ├── JS ~line 2483   → renderT3Section(): remove timerContainer block and t3Timer wiring
    ├── JS ~line 2688   → Drop section inline deleteBtn: change 'Remove' → '✕' + fix resequence
    ├── JS ~line 3134   → Remove updateT3TimerDisplay, onT3TimerComplete, t3Timer = createTimer(...)
    └── JS ~line 3495   → renderSettings(): add autoStartTimer read; wire new toggle
```

### Pattern 1: Set Row Construction via makeSetRow()

**What:** T1 warmup, RM lead-in, T2a, and T3 all call `makeSetRow()`. The drop section (T1 drops) builds rows inline (not using `makeSetRow()`).

**When to use:** `makeSetRow()` is the canonical path for T1/T2a/T3 set rows. The [✓] button must be inserted in `makeSetRow()` AND in the inline drop-section row builder.

**Existing pattern (verified ~line 2301):**
```javascript
// Source: frontend/index.html ~line 2301 [VERIFIED: codebase read]
const deleteBtn = document.createElement('button');
deleteBtn.className = 'btn-delete-set';
deleteBtn.setAttribute('aria-label', 'Remove set');
deleteBtn.textContent = '✕';
deleteBtn.addEventListener('click', () => {
  row.remove();
  saveDraft();
});
row.appendChild(deleteBtn);
```

**Phase 5 addition — complete button (insert BEFORE deleteBtn.appendChild):**
```javascript
// [✓] button — insert before deleteBtn
const completeBtn = document.createElement('button');
completeBtn.className = 'btn-complete-set';
completeBtn.setAttribute('aria-label', 'Mark set complete');
completeBtn.textContent = '✓';
completeBtn.addEventListener('click', () => {
  row.classList.toggle('set-row--complete');
  // Auto-start FAB if setting is on and FAB is visible
  const autoStart = localStorage.getItem('autoStartTimer') === 'true';
  const showFab = (localStorage.getItem('showFab') ?? 'true') === 'true';
  if (autoStart && showFab) {
    globalTimer.start(60); // D-05: restarts even if running (start() resets internally)
  }
});
row.appendChild(completeBtn);
```

**Note on globalTimer.start():** The `start(seconds)` method at ~line 3003 unconditionally resets `remaining`, `endTime`, and restarts the interval — so D-05 (restart if already running) is satisfied without any extra `if (globalTimer.running) globalTimer.reset()` guard. Confirm before implementing.

### Pattern 2: Settings Toggle Row

**What:** The existing "Show rest timer" toggle uses `.settings-toggle-row` pattern.

**Existing HTML (~line 1237):**
```html
<!-- Source: frontend/index.html ~line 1237 [VERIFIED: codebase read] -->
<div class="settings-toggle-row">
  <label for="settings-fab-toggle">Show rest timer</label>
  <input type="checkbox" id="settings-fab-toggle" checked>
</div>
```

**Phase 5 addition (immediately after, inside same `.settings-section`):**
```html
<div class="settings-toggle-row">
  <label for="settings-autostart-toggle">Auto-start rest timer after set</label>
  <input type="checkbox" id="settings-autostart-toggle">
</div>
```

**JS wiring pattern (matches existing fab-toggle wiring ~line 3499):**
```javascript
// Source: frontend/index.html ~line 3499 pattern [VERIFIED: codebase read]
document.getElementById('settings-autostart-toggle').addEventListener('change', function() {
  localStorage.setItem('autoStartTimer', this.checked.toString());
});
```

**renderSettings() addition:**
```javascript
// Add inside renderSettings() after the showFab read (~line 3495)
const autoStart = localStorage.getItem('autoStartTimer') ?? 'false';
document.getElementById('settings-autostart-toggle').checked = autoStart === 'true';
```

### Pattern 3: Set Resequencing

**What:** When a set is deleted, re-walk the parent container's `.set-row` elements and update `.set-label` textContent.

**Existing pattern (drop section inline, ~line 2696):**
```javascript
// Source: frontend/index.html ~line 2696 [VERIFIED: codebase read]
deleteBtn.addEventListener('click', () => {
  row.remove();
  const rows = content.querySelectorAll('.set-row');
  rows.forEach((r, idx) => {
    const lbl = r.querySelector('.set-label');
    if (lbl) lbl.textContent = 'Set ' + (idx + 1);
  });
  saveDraft();
});
```

**Phase 5 applies this SAME pattern to makeSetRow()'s delete handler** (currently only calls `row.remove(); saveDraft()` — missing the re-walk).

**The pattern for makeSetRow() fix:**
```javascript
// Replace existing handler in makeSetRow() (~line 2305)
deleteBtn.addEventListener('click', () => {
  const parent = row.parentElement;
  row.remove();
  if (parent) {
    parent.querySelectorAll('.set-row').forEach((r, idx) => {
      const lbl = r.querySelector('.set-label');
      if (lbl && lbl.textContent.startsWith('Set ')) {
        lbl.textContent = 'Set ' + (idx + 1);
      }
    });
  }
  saveDraft();
});
```

**Note:** The `if (lbl.textContent.startsWith('Set '))` guard preserves "AMRAP" labels in the drop section (drop section uses inline builder, not makeSetRow(), but the guard is defensive).

### Pattern 4: T3 Timer Removal

**What:** Remove the entire T3 embedded timer block from renderT3Section() and the t3Timer object definition.

**Remove from renderT3Section() (~line 2483):** The `timerContainer` creation block through `content.appendChild(timerContainer.firstElementChild)` and the subsequent `btnT3Start/Reset/Preset` wiring block.

**Remove from JS (~line 3134):**
```javascript
// DELETE these three functions and the const:
function updateT3TimerDisplay(seconds) { ... }   // ~line 3135
function onT3TimerComplete() { ... }             // ~line 3144
const t3Timer = createTimer(updateT3TimerDisplay, onT3TimerComplete);  // ~line 3150
```

**Remove from CSS (~line 584):**
```css
/* DELETE these rules: */
.section-timer { ... }           /* ~line 585 */
.section-timer-label { ... }     /* ~line 597 */
.section-timer-display { ... }   /* ~line 604 */
.section-timer-controls { ... }  /* ~line 611 */
```

### Pattern 5: Delete Button Standardization (T3 inline builder)

**T3 does not use makeSetRow()** for its rows. The T3 rows inside `renderT3Section()` call `makeSetRow()` (confirmed ~line 2461, 2479) — so those rows already get `✕` from the makeSetRow() changes.

**The only non-makeSetRow() delete button is in the drop section inline builder (~line 2688):**
```javascript
// CURRENT (~line 2690):
deleteBtn.textContent = 'Remove';
// CHANGE TO:
deleteBtn.textContent = '✕';
```

**Confirmed that `.btn-delete-set` CSS (~line 471) already uses `color: var(--color-destructive)` which is `#ef4444` — always red, not hover-only.** No CSS change needed for D-13 — just the textContent fix for D-12/D-14.

### Anti-Patterns to Avoid

- **Modifying `content.innerHTML = ''` without restoring the complete button:** `renderT3Section()`, `renderT2aSection()`, `renderWarmupSection()` all wipe `content.innerHTML` and rebuild from scratch. The per-set complete button is added inside `makeSetRow()`, so it's naturally included on every rebuild. Do not add it outside of `makeSetRow()`.
- **Checking `globalTimer.running` before `globalTimer.start()`:** The `start()` function at ~line 3003 unconditionally resets state — calling `globalTimer.start(60)` when already running IS the correct restart behavior (D-05). No `if (running)` check needed.
- **Adding the auto-start check to section-level `.btn-mark-complete`:** D-03 specifies per-row only. The delegated click handler at ~line 2934 for `.btn-mark-complete` must NOT gain auto-start logic.
- **Resequencing across sections:** The `.set-row` querySelectorAll must be scoped to `row.parentElement`, not `document` or `#workout-sections`. T3 has T3A and T3B rows in the same content div; the superset divider (`.t3-divider`) is not a `.set-row` and is ignored by the selector naturally.

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Timer restart-on-set-complete | Custom debounce or guard logic | Call `globalTimer.start(60)` directly | start() already unconditionally resets — guard is redundant |
| Settings persistence | Custom serialization | `localStorage.setItem('autoStartTimer', bool.toString())` | Same pattern as existing `showFab` key |
| CSS complete-state animation | JS-driven animation | `opacity: 0.5` CSS class toggle | Dark theme + GPU compositing; JS animation would fight mobile repaints |
| Set count tracking for resequence | Counter variable | `querySelectorAll('.set-row').forEach((r, idx) => ...)` | DOM is the source of truth; stale counters diverge after multiple deletes |

**Key insight:** Every problem in this phase has an existing solved pattern in the file. Look for the pattern before writing new code.

---

## Common Pitfalls

### Pitfall 1: The Drop Section Uses an Inline Row Builder, Not makeSetRow()

**What goes wrong:** Dev adds [✓] button to `makeSetRow()` but misses the duplicate inline row builder in `renderDropSection()` (~line 2651). Drop set rows never get the complete button.

**Why it happens:** There are TWO paths to create set rows: `makeSetRow()` (T1 warmup, T2a, T3) and inline construction in `renderDropSection()` (T1 drop sets). The inline builder at ~line 2688 also has `deleteBtn.textContent = 'Remove'` — this is the specific line that needs D-12 fix.

**How to avoid:** After adding [✓] to `makeSetRow()`, immediately check `renderDropSection()` for all set row construction and replicate the change.

**Warning signs:** Warmup/T2a/T3 sets have [✓] but drop sets do not.

### Pitfall 2: makeSetRow() Delete Handler Missing Resequencing

**What goes wrong:** The existing `makeSetRow()` delete handler only calls `row.remove(); saveDraft()`. Deleting a warmup, T2a, or T3 set does NOT renumber siblings. The drop section inline builder (~line 2693) already has correct resequencing — this discrepancy is a bug Phase 5 must fix.

**Why it happens:** The drop section was built later and got the resequencing logic; `makeSetRow()` predates it and was not updated.

**How to avoid:** Update `makeSetRow()`'s delete handler to re-walk `row.parentElement.querySelectorAll('.set-row')` after removal.

**Warning signs:** Delete warmup Set 1 of 3 → remaining rows still show "Set 2", "Set 3" instead of "Set 1", "Set 2".

### Pitfall 3: T3 Timer Wiring References DOM Elements That Won't Exist After Removal

**What goes wrong:** Other code or event listeners still attempt to reference `#t3-timer-display`, `#btn-t3-timer-start`, etc. after the HTML is removed.

**Why it happens:** The T3 timer wiring is currently inside `renderT3Section()` (re-executed on every render). After removal, the `const btnT3Start = document.getElementById('btn-t3-timer-start')` lines simply return `null` and the `if (btnT3Start)` guards prevent crashes — but the t3Timer object itself and its three helper functions remain in memory unnecessarily.

**How to avoid:** Remove the entire t3Timer construct (~lines 3134–3150) and all three of its helper functions. Confirm via global search for `t3Timer` — should return zero results after removal.

**Warning signs:** `t3Timer is not defined` errors in console (only if partial removal was done).

### Pitfall 4: Auto-Start Fires When FAB Is Hidden

**What goes wrong:** User has "Show rest timer" OFF but "Auto-start rest timer" ON. Tapping set complete starts the timer invisibly — user sees nothing, timer counts down in background.

**Why it happens:** The FAB's `display: none` is set by `showView()` when entering workout view, not reactively. The `globalTimer` object has no visibility awareness.

**How to avoid:** In the complete button handler, read `localStorage.getItem('showFab') ?? 'true'` and skip `globalTimer.start()` if it is `'false'`. This is D-06.

**Warning signs:** Timer shows non-zero when user expands FAB despite never manually starting it.

### Pitfall 5: Settings Toggle Not Populated on renderSettings()

**What goes wrong:** The new "Auto-start" checkbox is added to HTML but `renderSettings()` doesn't read `autoStartTimer` from localStorage. The checkbox always shows unchecked (default HTML state), losing user's saved preference.

**Why it happens:** `renderSettings()` explicitly sets `settings-fab-toggle.checked` from localStorage (~line 3495). The new toggle needs the same treatment.

**How to avoid:** Add `autoStartTimer` read inside `renderSettings()` immediately after the `showFab` read.

**Warning signs:** Toggle unchecked on every Settings screen open despite user previously enabling it.

### Pitfall 6: T3 Rows Rendered by makeSetRow() — No Extra Work Needed

**What clarifies:** `renderT3Section()` calls `makeSetRow()` for both T3A and T3B rows (~lines 2461, 2479). The T3-specific "Remove" text issue is only in the **drop section** inline builder (~line 2690). No separate T3 delete button fix is needed — adding [✓] and fixing the delete handler in `makeSetRow()` covers T3 automatically.

---

## Code Examples

### [✓] Complete Button CSS (new rule to add)

```css
/* Source: inferred from existing .btn-delete-set pattern [ASSUMED] */
.btn-complete-set {
  background: none;
  border: none;
  font-size: 16px;
  min-height: 44px;
  cursor: pointer;
  padding: var(--space-xs) var(--space-sm);
  border-radius: var(--radius-sm);
  color: var(--color-text-secondary);
  flex-shrink: 0;
}

.set-row--complete .btn-complete-set {
  color: var(--color-accent);  /* electric blue #3b82f6 when complete */
}

.set-row--complete {
  opacity: 0.5;
}
```

### Existing localStorage Pattern (for reference)

```javascript
// Source: frontend/index.html ~line 3499 [VERIFIED: codebase read]
// Existing showFab persistence — autoStartTimer follows identical pattern
document.getElementById('settings-fab-toggle').addEventListener('change', function() {
  localStorage.setItem('showFab', this.checked.toString());
  if (!this.checked) {
    document.getElementById('fab-timer').style.display = 'none';
  }
});
```

### globalTimer.start() Signature (confirmed)

```javascript
// Source: frontend/index.html ~line 3003 [VERIFIED: codebase read]
function start(seconds) {
  remaining = seconds;
  endTime = Date.now() + seconds * 1000;
  running = true;
  clearInterval(intervalId);
  intervalId = setInterval(tick, 1000);
  tick();
}
// Calling start() while timer is running = unconditional restart. D-05 satisfied.
```

---

## State of the Art

| Old Approach | Current Approach | Phase 5 Change |
|--------------|-----------------|----------------|
| T3 had its own embedded section timer (`t3Timer`) | FAB is the single global rest timer | Remove t3Timer entirely |
| Set delete only removed the row | Set delete removes + renumbers siblings | Add re-walk to makeSetRow() delete handler |
| All sections: delete uses `✕` except drop section uses "Remove" | All sections consistent `✕` | Change drop section textContent |
| No per-set completion signal | Per-set [✓] button toggles visual done state | Add `btn-complete-set` to makeSetRow() and drop builder |
| No auto-start setting | "Auto-start rest timer after set" localStorage toggle | New settings toggle + FAB wiring |

---

## Environment Availability

Step 2.6: SKIPPED — Phase 5 is purely frontend HTML/CSS/JS changes with no external tool dependencies. The nginx container serves static files; no build step required. Changes go live on container restart (`docker compose up -d --no-deps frontend`).

---

## Validation Architecture

`nyquist_validation` is set to `false` in `.planning/config.json`. Section skipped per protocol.

Manual smoke tests (plan should include these as verification steps):
1. T3 section renders with no embedded timer visible
2. Delete a set row in each section (warmup, drop sets, T2a, T3A, T3B) — remaining sets renumber from 1
3. Drop section delete button shows `✕` in red (not "Remove")
4. Tap [✓] on any set row → row dims/checks
5. Enable auto-start, tap [✓] on set → FAB timer starts
6. With auto-start on, timer running, tap another set [✓] → timer restarts from 60s
7. Disable "Show rest timer", tap [✓] on set → no timer starts
8. Navigate away from Settings and back → auto-start toggle preserves its state
9. No console errors throughout

---

## Security Domain

Phase 5 is UI-only, no authentication, no API surface, no data flow changes. All data stays in localStorage (client-side) or is sent to the existing API endpoints unchanged. No ASVS categories applicable to this phase.

---

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | `globalTimer.start(seconds)` unconditionally resets without needing a pre-call to `reset()` — D-05 is satisfied by a single `globalTimer.start(60)` call | Code Examples, Pitfall 4 | If start() doesn't reset when running, timer would not restart. Implementer MUST verify ~line 3003 before writing the complete button handler. |
| A2 | CSS for `.btn-complete-set` — dimmed opacity (0.5) on `.set-row--complete` as the completed visual | Code Examples | If the design review prefers a different treatment (e.g., background highlight, strikethrough), implementer adjusts — scope unchanged |

---

## Open Questions

1. **Default rest duration for auto-start**
   - What we know: `globalTimer.start(60)` starts a 60-second timer (matches the FAB's "1m" preset default).
   - What's unclear: Should auto-start use the same duration the user last manually set, or always 60s?
   - Recommendation: Use 60s (matches existing FAB "1m" preset) as the default. If the user wants a different duration they use the FAB manually. This avoids needing a second settings field.

2. **Toggle behavior for the [✓] button (toggle vs. one-way)**
   - What we know: CONTEXT.md leaves this to Claude's discretion.
   - Recommendation: Toggle (tap again to un-complete). `classList.toggle('set-row--complete')` is one line. One-way complete requires tracking state separately and is harder to undo without delete.

---

## Sources

### Primary (HIGH confidence)
- `frontend/index.html` — Complete codebase read; all line numbers verified in this session
- `.planning/phases/05-workout-ui-polish/05-CONTEXT.md` — All decisions D-01 through D-17

### Secondary (MEDIUM confidence)
- `.planning/PROJECT.md` — Stack confirmation: vanilla JS, no build, localStorage
- `.planning/phases/04-data-resilience-offline/04-CONTEXT.md` — Referenced via CONTEXT.md: D-12 timer persistence behavior

### Tertiary (LOW confidence)
- None — all claims verified directly from codebase or locked decisions.

---

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — no new libraries; codebase is self-contained and fully read
- Architecture: HIGH — all touched code paths read and documented with line numbers
- Pitfalls: HIGH — discrepancies between makeSetRow() and inline drop builder confirmed by direct inspection
- CSS approach: MEDIUM — `.set-row--complete` class and opacity treatment are discretionary (tagged ASSUMED)

**Research date:** 2026-05-17
**Valid until:** Stable — single-file SPA with no external dependencies; findings do not expire
