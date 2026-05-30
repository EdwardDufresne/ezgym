# Phase 25: Strength Progression Chart - Pattern Map

**Mapped:** 2026-05-29
**Files analyzed:** 1 (modification only)
**Analogs found:** 5 / 5

## File Classification

| File | Role | Data Flow | Closest Analog | Match Quality |
|------|------|-----------|----------------|---------------|
| `frontend/index.html` (chart rendering section) | view / render function | request-response + DOM mutation | `renderPRBoard()` in same file | exact |
| `frontend/index.html` (rep-target pill selector) | view / button group | event-driven | `.pr-tab` button row in same file | exact |
| `frontend/index.html` (data aggregation function) | utility | transform | `estimateOneRM()` in same file | role-match |

## Pattern Assignments

### Data Aggregation: `getProgressionData(records, targetReps)`

**Analog:** `estimateOneRM()` (lines 3423–3427) and `renderPRBoard()` record filtering (lines 4403–4405)

**Purpose:** Transform raw API records into per-block aggregated data for chart rendering.

**Pattern excerpt - utility function structure** (lines 3423–3427):
```javascript
function estimateOneRM(w, r) {
  if (!isFinite(w) || !isFinite(r) || w <= 0 || r <= 0 || r > 15) return null;
  if (r === 1) return Math.round(w);
  return Math.round(w * (1 + r / 30));
}
```

**Integration point:** Place `getProgressionData()` in the PR Board module (after line 4386, before `renderPRBoard`). This aggregation function should:
1. Take `records` array (from `data.records` in API response) and `targetReps` (selected rep target)
2. Build a map `blockMap[block_number] = max_weight` for that rep target
3. Return sorted array of `{block_number, weight}` objects
4. Handle edge case: if fewer than 2 data points exist, return empty array (caller checks length)

**Example implementation pattern** (derived from RESEARCH.md Pattern 1, lines 182–204):
```javascript
function getProgressionData(records, targetReps) {
  const blockMap = {};
  records.forEach(r => {
    if (r.reps === targetReps) {
      const block = r.block_number;
      if (!blockMap[block] || r.weight > blockMap[block]) {
        blockMap[block] = r.weight;
      }
    }
  });
  const progression = Object.entries(blockMap)
    .map(([block, weight]) => ({
      block_number: parseInt(block),
      weight: weight
    }))
    .sort((a, b) => a.block_number - b.block_number);
  return progression;
}
```

---

### Chart Rendering Function: `renderProgressionChart(lift, repTarget, data)`

**Analog:** `renderPRBoard()` (lines 4396–4458)

**Core pattern** (lines 4396–4412):
```javascript
async function renderPRBoard(lift) {
  const tbody = document.getElementById('pr-board-tbody');
  tbody.innerHTML = '<tr><td colspan="5" style="color:var(--color-text-secondary);padding:var(--space-md);">Loading...</td></tr>';

  let recordsMap = {};
  try {
    const data = await apiFetch('/api/v1/rep-maxes/' + lift);
    if (Array.isArray(data.records)) {
      data.records.forEach(r => { recordsMap[r.reps] = r; });
    }
  } catch (err) {
    tbody.innerHTML =
      '<tr><td colspan="5" style="color:var(--color-text-secondary);padding:var(--space-md);">' +
      "Couldn't load data. Check your connection and try refreshing." +
      '</td></tr>';
    return;
  }
  // ... continue with DOM population
}
```

**Chart rendering pattern - Adapt for inline SVG:**

1. **Container selection and error handling** (pattern from lines 4396–4412):
   - Query `document.getElementById('progression-chart-container')`
   - Reuse `data` parameter passed from `renderPRBoard()` (avoid double-fetch)
   - Handle error case: display message in container, not table

2. **SVG element creation** (from RESEARCH.md Pattern 2, lines 252–257):
   - Use `document.createElementNS('http://www.w3.org/2000/svg', 'svg')` — NOT `document.createElement()`
   - Set SVG attributes: `viewBox`, `width`, `height`, `style`
   - Example:
   ```javascript
   const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
   svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
   svg.setAttribute('width', '100%');
   svg.setAttribute('height', height);
   svg.setAttribute('style', 'border: 1px solid var(--color-border); border-radius: var(--radius-sm);');
   ```

3. **Edge case handling** (lines 4406–4412 pattern):
   ```javascript
   if (progression.length < 2) {
     container.innerHTML = 
       '<p style="color: var(--color-text-secondary); padding: var(--space-md);">' +
       'Log at least 2 blocks to see progression.' +
       '</p>';
     return;
   }
   ```

**Integration point:** Call from `renderPRBoard()` after rendering the table (after line 4458), passing the fetched `data` object:
```javascript
// Inside renderPRBoard(), after rendering table
await renderProgressionChart(lift, currentRepTarget, data);
```

---

### Rep-Target Pill Selector

**Analog:** `.pr-tab` button row (lines 1457–1462, 4470–4477)

**HTML structure pattern** (lines 1457–1462):
```html
<div class="pr-tab-row">
  <button class="pr-tab active" data-lift="squat">Squat</button>
  <button class="pr-tab" data-lift="bench">Bench</button>
  <button class="pr-tab" data-lift="deadlift">Deadlift</button>
  <button class="pr-tab" data-lift="ohp">OHP</button>
</div>
```

**Create analogous HTML** (to be inserted after `#pr-board-table-container` in HTML):
```html
<div id="rep-tabs" style="display: flex; margin-top: var(--space-md); gap: var(--space-sm); flex-wrap: wrap;">
  <!-- Pills rendered dynamically by JavaScript -->
</div>
```

**CSS class reuse pattern** (lines 929–949):
```css
.pr-tab {
  flex: 1;
  min-height: 44px;
  background: transparent;
  border: none;
  border-bottom: 3px solid transparent;
  border-radius: 0;
  color: var(--color-text-secondary);
  font-size: var(--font-size-body);
  font-weight: var(--font-weight-regular);
  cursor: pointer;
  padding: var(--space-sm) var(--space-xs);
  transition: none;
  margin-bottom: -1px;
}

.pr-tab.active {
  color: var(--color-text);
  font-weight: var(--font-weight-semibold);
  border-bottom-color: var(--color-accent);
}
```

**Recommendation:** Introduce a companion CSS class `.rep-tab` with similar styling but without the flex layout (pills should use inline/flex-wrap instead). Or reuse `.pr-tab` if the styling is sufficiently generic.

**Button click handler pattern** (lines 4471–4477):
```javascript
document.querySelectorAll('.pr-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.pr-tab').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    renderPRBoard(tab.dataset.lift);
  });
});
```

**Adapt for rep-target pills** (new handler to add after chart render):
```javascript
// Module-level variable to track current rep target
let currentRepTarget = 1; // Default to 1RM (D-13)

// Render rep-target pills after chart
function renderRepTargetPills(lift, data) {
  const repTabRow = document.getElementById('rep-tabs');
  repTabRow.innerHTML = '';
  
  PR_REP_TARGETS.forEach(repTarget => {
    const pill = document.createElement('button');
    pill.className = 'rep-tab' + (repTarget === currentRepTarget ? ' active' : '');
    pill.textContent = repTarget + ' RM';
    pill.dataset.repTarget = repTarget;
    
    pill.addEventListener('click', async () => {
      // Update active state
      repTabRow.querySelectorAll('.rep-tab').forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
      
      // Re-render chart with new rep target (reuse data, no fetch)
      currentRepTarget = repTarget;
      await renderProgressionChart(lift, repTarget, data);
    });
    
    repTabRow.appendChild(pill);
  });
}
```

---

### Lift Tab Integration Point

**Analog:** PR Board tab click handler (lines 4470–4477) and openPRBoard (lines 4460–4468)

**Current pattern** (lines 4470–4477):
```javascript
document.querySelectorAll('.pr-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.pr-tab').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    renderPRBoard(tab.dataset.lift);
  });
});
```

**Modification required:** Inside `renderPRBoard()`, after the table is rendered (line 4458), add calls to render the chart and pills:
```javascript
// At end of renderPRBoard(), after line 4458:
await renderProgressionChart(lift, currentRepTarget, data);  // Use data already fetched
renderRepTargetPills(lift, data);
```

**Reset rep target on lift change** (option): Clear `currentRepTarget = 1` at start of `renderPRBoard()` to reset to 1RM when user switches lifts, OR preserve the selection across lifts (planner decides per D-14 nuance).

---

## Shared Patterns

### Error Handling (apiFetch)

**Source:** `apiFetch()` (lines 1870–1880)

**Apply to:** Chart render function (fallback if data not provided)

```javascript
async function apiFetch(path, options = {}) {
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
```

**For chart:** If `data` parameter is not provided or is stale, make a fetch call with this pattern and wrap in try/catch (same as `renderPRBoard` lines 4401–4412).

### CSS Variables for Theming

**Source:** `:root` definitions (lines 15–52) and usage examples throughout

**Apply to:** All chart SVG styling

**Key variables to use:**
- `--color-primary` (NOT directly defined; use `--color-accent: #3b82f6` for chart line/dots)
- `--color-border: #333333` for gridlines
- `--color-text-secondary: #888888` for axis labels
- `--color-bg: #111111` for background
- `--space-md: 16px` for padding/margins
- `--radius-sm: 6px` for border radius

**Implementation:** Reference as inline styles or attributes:
```javascript
svg.setAttribute('style', 'border: 1px solid var(--color-border); border-radius: var(--radius-sm);');
```

### DOM Mutation Pattern

**Source:** `renderPRBoard()` (lines 4414–4457) shows creating table rows dynamically

**Pattern example** (lines 4416–4421):
```javascript
const tr = document.createElement('tr');
const tdTarget = document.createElement('td');
tdTarget.textContent = reps + ' RM';
tr.appendChild(tdTarget);
tbody.appendChild(tr);
```

**For chart:**
- Use `document.createElementNS()` for SVG elements
- Use `document.createElement()` for HTML elements (pills, container)
- Always clear container with `container.innerHTML = ''` before appending new content
- Append SVG to container with `container.appendChild(svg)`

---

## No Analog Found

None — all patterns reused from existing code in `frontend/index.html`.

---

## Metadata

**Analog search scope:** `frontend/index.html` (primary), `api/main.py` (data validation)

**Files scanned:** 2

**Pattern extraction date:** 2026-05-29

**Key integrations:**
- Lift tab handler: lines 4470–4477 (no changes; chart hooks into existing renderPRBoard)
- Data source: `/api/v1/rep-maxes/{lift}` endpoint (verified lines 811–850 in api/main.py)
- CSS variables: defined lines 15–52
- Container: insert `#progression-chart-container` after line 1476 in HTML; insert `#rep-tabs` after chart container

**Critical notes:**
1. **SVG namespace:** Use `createElementNS('http://www.w3.org/2000/svg', ...)` for all SVG elements
2. **Data reuse:** Pass `data` from `renderPRBoard()` to chart function to avoid double-fetch
3. **Edge case:** Show placeholder if `progression.length < 2` (as per D-15)
4. **Module-level state:** Store `currentRepTarget` as module-level variable to persist selection during pill clicks
5. **Lift switch reset:** Decide if rep target resets to 1 when user switches lift tabs (D-14 flexibility)
