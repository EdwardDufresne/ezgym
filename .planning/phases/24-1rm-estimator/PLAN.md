---
phase: 24-1rm-estimator
plan: 01
type: execute
wave: 1
depends_on: []
files_modified: [frontend/index.html]
autonomous: true
requirements: [1RM-ESTIMATOR]
must_haves:
  truths:
    - "PR Board table has a 5th column 'Proj. 1RM' showing estimated 1RM per rep target row"
    - "PR Board rows with no record show '—' in the Proj. 1RM column"
    - "PR Board row for 1RM shows the actual recorded weight (no formula applied)"
    - "PR Board rows for 2–10RM show Epley-estimated 1RM rounded to nearest integer lb"
    - "Workout screen shows 'Projected 1RM: ~X lbs' below the work-up set list when a set is starred"
    - "Inline projection updates when weight or reps change on the starred set"
    - "Inline projection disappears (empty) when no set is starred or starred set has no valid weight/reps"
  artifacts:
    - path: "frontend/index.html"
      provides: "estimateOneRM helper, PR Board 5th column, inline proj. display + wiring"
      contains: "function estimateOneRM"
  key_links:
    - from: "renderPRBoard"
      to: "estimateOneRM"
      via: "tdProj cell per PR_REP_TARGETS row"
    - from: "makeWorkUpRow change/blur handlers"
      to: "updateProjRMDisplay"
      via: "direct call after saveDraft()"
    - from: "renderWorkUpSection"
      to: "updateProjRMDisplay"
      via: "called at end of function after addBtn and markBtn"
---

<objective>
Add 1RM estimation to two surfaces: the PR Board (new "Proj. 1RM" column) and the
workout screen (inline projection below the work-up set list for the starred RM set).

Purpose: Give the user an at-a-glance projected 1RM from their actual training data,
using the Epley formula (D-01), rounded to nearest integer lb (D-02).

Output: Seven changes to frontend/index.html — all self-contained, no backend required.
</objective>

<execution_context>
@$HOME/.claude/get-shit-done/workflows/execute-plan.md
@$HOME/.claude/get-shit-done/templates/summary.md
</execution_context>

<context>
@.planning/PROJECT.md
@.planning/ROADMAP.md
@.planning/phases/24-1rm-estimator/024-CONTEXT.md
@.planning/phases/24-1rm-estimator/RESEARCH.md
</context>

<tasks>

<task type="auto">
  <name>Task 1: Add estimateOneRM helper function</name>
  <files>frontend/index.html</files>
  <action>
    Insert the following function after `roundToNearest5` at line 3410 (after the closing
    brace on that line), before `makeEditableDefault` at line 3412. Add a blank line before
    and after.

    The function to insert (as a new function definition, not inside any other function):

      function estimateOneRM(w, r) {
        if (!isFinite(w) || !isFinite(r) || w <= 0 || r <= 0 || r > 15) return null;
        if (r === 1) return Math.round(w);
        return Math.round(w * (1 + r / 30));
      }

    This is per D-01 (Epley formula confirmed by RESEARCH.md) and D-02 (Math.round = nearest
    integer lb). The r > 15 guard is the edge-case cap recommended by RESEARCH.md Q2.
  </action>
  <verify>
    <automated>grep -n "function estimateOneRM" /home/edward/git_repos/ezgym/frontend/index.html</automated>
  </verify>
  <done>grep returns exactly one match for "function estimateOneRM" in the file</done>
</task>

<task type="auto">
  <name>Task 2: PR Board — add 5th column header</name>
  <files>frontend/index.html</files>
  <action>
    In the PR Board HTML at lines 1465–1471, add a 5th `<th>` to the `<thead><tr>` after
    `<th>Block</th>` (line 1470). The header row currently reads:

      <th>Rep Target</th>
      <th>Weight</th>
      <th>Date</th>
      <th>Block</th>

    Add one more line after `<th>Block</th>`:

      <th>Proj. 1RM</th>

    Per D-04. No CSS changes needed — column auto-sizes like existing columns (D-06).
  </action>
  <verify>
    <automated>grep -n "Proj. 1RM" /home/edward/git_repos/ezgym/frontend/index.html</automated>
  </verify>
  <done>At least one match for "Proj. 1RM" exists in the thead area around line 1470</done>
</task>

<task type="auto">
  <name>Task 3: PR Board — add Proj. 1RM cell in renderPRBoard</name>
  <files>frontend/index.html</files>
  <action>
    In `renderPRBoard(lift)` (lines 4380–4415), add a 5th `<td>` to every row. The current
    structure builds `tdTarget`, then branches on whether `record` exists for the other three
    cells. The new cell goes at the end of each branch.

    In the `if (record)` branch (after `tr.appendChild(tdBlock)` at approximately line 4404),
    add:

      const tdProj = document.createElement('td');
      tdProj.className = 'pr-secondary';
      tdProj.style.fontSize = 'var(--font-size-label)';
      const proj = estimateOneRM(parseFloat(record.weight), reps);
      tdProj.textContent = proj !== null ? proj + ' lbs' : '—';
      tr.appendChild(tdProj);

    Note: `estimateOneRM` returns `Math.round(w)` for r=1 (actual 1RM, no formula) and
    applies Epley for r >= 2, per D-01. The `proj !== null ? proj + ' lbs' : '—'` handles
    any unexpected null from the guard (D-04/D-05).

    In the `else` branch (the `.forEach(dash =>` loop that adds three '—' cells at
    approximately line 4406), change the three-dash array from `['—', '—', '—']` to
    `['—', '—', '—', '—']` so the no-record row also gets a 4th dash cell covering
    Proj. 1RM (D-04: show '—' when no record).

    Also update the loading and error `colspan` attributes from `colspan="4"` to
    `colspan="5"` (lines 4363 and 4373) so those placeholder rows span all five columns.
  </action>
  <verify>
    <automated>grep -n "estimateOneRM" /home/edward/git_repos/ezgym/frontend/index.html</automated>
  </verify>
  <done>grep shows estimateOneRM called inside renderPRBoard (around line 4404 area) in addition to the function definition</done>
</task>

<task type="auto">
  <name>Task 4: Add updateProjRMDisplay helper function</name>
  <files>frontend/index.html</files>
  <action>
    Insert `updateProjRMDisplay` immediately after `estimateOneRM` (after Task 1's insertion
    point, so these two helpers are adjacent). The function reads `workUpSets`, finds the
    starred set (`isRM === true`), computes the projection, and updates `#t1-proj-rm` in
    place without triggering a full re-render (D-09).

    Function to insert:

      function updateProjRMDisplay() {
        const el = document.getElementById('t1-proj-rm');
        if (!el) return;
        const starredSet = workUpSets.find(s => s.isRM);
        if (!starredSet) {
          el.textContent = '';
          return;
        }
        const w = parseFloat(starredSet.weight);
        const r = parseInt(starredSet.reps, 10);
        const proj = estimateOneRM(w, r);
        if (proj === null) {
          el.textContent = '';
        } else {
          el.textContent = 'Projected 1RM: ~' + proj + ' lbs';
        }
      }

    Per D-09 (updates element in place), D-03 (`~` prefix), D-10 (empty when no starred
    set or invalid weight/reps).
  </action>
  <verify>
    <automated>grep -n "function updateProjRMDisplay" /home/edward/git_repos/ezgym/frontend/index.html</automated>
  </verify>
  <done>grep returns exactly one match</done>
</task>

<task type="auto">
  <name>Task 5: Wire updateProjRMDisplay into makeWorkUpRow change/blur handlers</name>
  <files>frontend/index.html</files>
  <action>
    In `makeWorkUpRow` (lines 2849–2860), the `change` and `blur` handlers currently call
    `saveDraft()` as their last statement. Add `updateProjRMDisplay()` after `saveDraft()`
    in both handlers.

    Current handler body (both change and blur are identical):

      workUpSets[idx].weight = weightInput.value;
      workUpSets[idx].reps = repsInput.value;
      saveDraft();

    Change to:

      workUpSets[idx].weight = weightInput.value;
      workUpSets[idx].reps = repsInput.value;
      saveDraft();
      updateProjRMDisplay();

    This applies to BOTH the `change` listener and the `blur` listener (lines ~2850–2859).
    The call is unconditional — `updateProjRMDisplay` checks for the starred set itself
    (D-09 pattern noted in CONTEXT.md code_context).
  </action>
  <verify>
    <automated>grep -n "updateProjRMDisplay" /home/edward/git_repos/ezgym/frontend/index.html</automated>
  </verify>
  <done>grep shows updateProjRMDisplay called in at least 3 places: function definition, change handler, blur handler (and renderWorkUpSection after Task 6)</done>
</task>

<task type="auto">
  <name>Task 6: Add #t1-proj-rm element in renderWorkUpSection and call updateProjRMDisplay</name>
  <files>frontend/index.html</files>
  <action>
    In `renderWorkUpSection(t1)` (lines 2940–2957), after `content.appendChild(markBtn)`
    at approximately line 2957, append the `#t1-proj-rm` div and call
    `updateProjRMDisplay()` to populate it immediately on re-render.

    After `content.appendChild(markBtn);` add:

      const projRMEl = document.createElement('div');
      projRMEl.id = 't1-proj-rm';
      projRMEl.style.color = 'var(--color-text-secondary)';
      projRMEl.style.fontSize = 'var(--font-size-label)';
      projRMEl.style.marginTop = 'var(--space-sm)';
      content.appendChild(projRMEl);
      updateProjRMDisplay();

    Per D-07 (element appended last inside renderWorkUpSection), D-08 (secondary text
    color, small font, left-aligned — left-aligned is default block layout, no override
    needed), D-10 (updateProjRMDisplay will leave it empty when no valid starred set).

    Do NOT add `#t1-proj-rm` to the static HTML (the `<details id="section-work-up">`
    block in the HTML template). The element is created fresh on each render, which is
    consistent with how the rest of `renderWorkUpSection` works (`content.innerHTML = ''`
    then rebuilds everything).
  </action>
  <verify>
    <automated>grep -n "t1-proj-rm" /home/edward/git_repos/ezgym/frontend/index.html</automated>
  </verify>
  <done>grep shows t1-proj-rm in renderWorkUpSection (creation) and updateProjRMDisplay (getElementById lookup)</done>
</task>

</tasks>

<verification>
## UAT — Manual Test Steps

**Setup:** Open the app in a browser. Have at least one PR record logged for any lift.
Have an active block/workout session loaded.

### PR Board column

1. Navigate to PR Board (from home or via menu).
2. Confirm the table header row shows 5 columns: Rep Target | Weight | Date | Block | Proj. 1RM.
3. For a lift with records (e.g. Squat), check each row:
   - 1RM row: "Proj. 1RM" cell shows the actual recorded weight (e.g. "275 lbs") — no Epley applied.
   - 5RM row (e.g. 225 lbs × 5): cell should show Math.round(225 * (1 + 5/30)) = Math.round(262.5) = 263 lbs → "263 lbs".
   - Row with no record: all cells including Proj. 1RM show "—".
4. Switch lift tabs (Bench, Deadlift, OHP) — column remains present on all tabs.

### Workout inline projection

1. Start (or resume) an active workout with T1 work-up sets visible.
2. Add a work-up set, enter weight (e.g. 225) and reps (e.g. 5), but do NOT star it.
   - Confirm no "Projected 1RM" text appears below the set list.
3. Tap the ★ star on that set.
   - Confirm "Projected 1RM: ~263 lbs" appears below the set list (225 × 5 → 263).
4. Change the reps field on the starred set to 3 and tab/blur away.
   - Confirm display updates to "Projected 1RM: ~248 lbs" (225 × 3 → Math.round(225 * 1.1) = 248).
5. Clear the weight field on the starred set and blur.
   - Confirm "Projected 1RM" line disappears (empty, not "—").
6. Tap the ★ again to un-star the set.
   - Confirm "Projected 1RM" line disappears.
7. Confirm no projection element appears in the T2b work-up section (D-11).

### Edge cases

- Enter reps = 1 on a starred set with weight 300: confirm display shows "Projected 1RM: ~300 lbs" (actual weight, D-01).
- Enter reps = 16 on a starred set: confirm display is empty (r > 15 guard, RESEARCH.md).
</verification>

<success_criteria>
- PR Board table has 5 columns; "Proj. 1RM" column present on all lift tabs.
- 1RM row shows actual weight; 2–10RM rows show Epley result; no-record rows show "—".
- colspan on loading/error rows is 5.
- Inline projection appears below T1 work-up sets only when a valid starred set exists.
- Projection uses "~" prefix (D-03), secondary color + label font (D-08).
- Projection updates on change/blur without full re-render (D-09).
- Projection disappears when star is removed or weight/reps are invalid (D-10).
- No changes to T2b section (D-11).
- estimateOneRM defined exactly once; updateProjRMDisplay defined exactly once.
</success_criteria>

<output>
Create `.planning/phases/24-1rm-estimator/024-01-SUMMARY.md` when done.
</output>
