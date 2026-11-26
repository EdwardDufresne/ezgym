/* ===================================================================================
   Screens: the registry every non-workout screen plugs into (Today, History, Program, Settings, ...).
   One file per screen in src/screens/<name>.js; build.py inlines them all (this file first).

   Contract (all pure except render, which returns an HTML string):
     Screens.register(name, {
       tab:    'today' | 'history' | 'program' | null,   // a tab root shows the bottom tab bar
       init:   function (app) -> state,                  // this screen's own UI state (selected item, open sheet ...)
       reduce: function (st, app, a, ctx) -> void,       // MUTATE st and app in place (both are already clones)
       render: function (st, app, cover, ctx) -> html,
       back:   function (st, app, ctx) -> action|null    // Android back: return {type:...} to handle it inside the
     });                                                 // screen (close a sheet / sub-view); null = pop the screen
   Markup hooks (handled in body.html's click handler):
     data-go="settings" [data-arg="..."]   push a screen        data-tab="history"   switch tab (resets the stack)
     data-a="pop"                          back one screen      data-a="startWorkout" | "resumeWorkout"
     data-s="<type>" + data-* attributes   -> this screen's reduce gets {type, ...dataset}; when the click lands on an
                                              .ez-step__btn inside it, the action also gets dir: -1 | 1
     data-ask="<dialog>"                   open a confirm dialog registered with Screens.dialog(name, fn)
   Screens.dialog(name, function (app, ses) -> {title, body, ok, okLabel, cancelLabel, danger})
   Screens.walk(name, desc, [[label, function (api) {...}], ...]) adds a walkthrough to the PROTOTYPE drawer.
     ok is an action: {type:'scr', screen:'history', a:{type:'delete', id:..}} or any session action.
   ctx = { ses (read-only session), now, cover, EZ, A, esc, fmtW, mmss, summary }
   =================================================================================== */
var Screens = (function () {
  var reg = {}, dialogs = {};
  function register(name, def) { reg[name] = def; }
  function get(name) { return reg[name] || null; }
  function dialog(name, fn) { dialogs[name] = fn; }
  function getDialog(name) { return dialogs[name] || null; }
  function names() { return Object.keys(reg); }
  // demo-drawer walkthroughs: steps are [label, function (api) {...}], api = { act(action), ring(action), ses() }
  var walks = [];
  function walk(name, desc, steps) { walks.push({ name: name, desc: desc, steps: steps }); }

  /* ---------- shared app data (PROTOTYPE sample, in memory only) ---------- */
  function seed() {
    return {
      today: { date: 'Mon 30 Nov', session: 'A', title: 'Session A', lifts: 'Squat + Bench', block: 'Leader 1', week: 1 },
      tms: { squat: 240, bench: 180, deadlift: 315, press: 105 },
      // per-lift TM history, oldest first; accepting a TM proposal appends here
      tmHistory: {
        squat: [{ date: '30 Nov', tm: 240, why: 'Starting TM' }],
        bench: [{ date: '30 Nov', tm: 180, why: 'Starting TM' }],
        deadlift: [{ date: '30 Nov', tm: 315, why: 'Starting TM' }],
        press: [{ date: '30 Nov', tm: 105, why: 'Starting TM' }]
      },
      // Forever: Leader 1 -> Leader 2 -> 7th-week deload -> Anchor -> TM test. A = squat + bench, B = deadlift + press,
      // alternating A-B-A / B-A-B. 5's PRO + 5x5 FSL in the Leaders, 5/3/1 (AMRAP @ 2 RIR) + 3x5 FSL in the Anchor.
      program: {
        blocks: [
          { id: 'L1', name: 'Leader 1', weeks: 3, kind: 'leader', scheme: "5's PRO + 5×5 FSL" },
          { id: 'L2', name: 'Leader 2', weeks: 3, kind: 'leader', scheme: "5's PRO + 5×5 FSL" },
          { id: 'D7', name: '7th-week deload', weeks: 1, kind: 'deload', scheme: 'Deload' },
          { id: 'AN', name: 'Anchor', weeks: 3, kind: 'anchor', scheme: '5/3/1 + 3×5 FSL' },
          { id: 'TT', name: 'TM test', weeks: 1, kind: 'test', scheme: 'TM test' }
        ],
        waves: { leader: [[65, 75, 85], [70, 80, 90], [75, 85, 95]], anchor: [[65, 75, 85], [70, 80, 90], [75, 85, 95]], deload: [[70, 80, 90]], test: [[70, 80, 90, 100]] },
        here: { block: 'L1', week: 1, session: 'A' }
      },
      // past sessions, newest first. Sample only: the real program starts Mon 30 Nov. Finishing today's workout prepends one.
      history: (typeof HistorySample === "function" ? HistorySample() : []),
      // pending proposals shown on Today; Accept applies them (TM -> tms + tmHistory, rest -> settings.rest, acc -> accWeights)
      proposals: [
        { id: 'p1', kind: 'rest', title: 'Squat work rest', was: '3:30', now: '4:00', detail: 'You average 4:10 between squat work sets', apply: { rest: ['squat', 'work', 240] } },
        { id: 'p2', kind: 'acc', title: 'Face pull', was: '40 lb', now: '45 lb', detail: 'Hit 15 reps on all 5 sets last time', apply: { acc: ['Face pull', 45] } }
      ],
      accWeights: { 'Face pull': 40, 'One-arm row': 50, 'Lateral raise': 15 },
      settings: {
        plates: [[45, 6], [35, 2], [25, 4], [15, 2], [10, 4], [5, 4], [2.5, 4], [1.25, 2]],
        rest: { squat: { work: 210, fsl: 120 }, bench: { work: 180, fsl: 120 }, deadlift: { work: 210, fsl: 120 }, press: { work: 180, fsl: 120 }, warmup: 60, accessory: 75 },
        inc: { lower: 5, upper: 2.5 },
        defaults: { Pull: 'PowerBlock one-arm row', 'Upper back': 'Face pull', Shoulders: 'DB lateral raise', Push: 'DB incline press', Arms: 'DB curl', Core: 'Hanging knee raise', Legs: 'Barbell RDL' }
      },
      // the approved accessory list (brief 5.7); eq = pulley | powerblock | barbell | bodyweight
      accessories: {
        Pull: [['Chin-up', 'bodyweight'], ['Pulley pulldown', 'pulley'], ['Pulley seated row', 'pulley'], ['PowerBlock one-arm row', 'powerblock'], ['Chest-supported DB row', 'powerblock']],
        'Upper back': [['Face pull', 'pulley'], ['DB rear-delt fly', 'powerblock']],
        Shoulders: [['DB lateral raise', 'powerblock'], ['Pulley lateral raise', 'pulley'], ['Seated DB press', 'powerblock']],
        Push: [['DB bench', 'powerblock'], ['DB incline press', 'powerblock'], ['DB chest fly', 'powerblock'], ['One-arm pulley fly', 'pulley']],
        Arms: [['DB curl', 'powerblock'], ['Hammer curl', 'powerblock'], ['Incline DB curl', 'powerblock'], ['Pulley curl', 'pulley'], ['Pushdown', 'pulley'], ['Overhead rope extension', 'pulley'], ['Overhead DB extension', 'powerblock'], ['DB skull crusher', 'powerblock'], ['Barbell skull crusher', 'barbell']],
        Core: [['Hanging knee raise', 'bodyweight'], ['Pulley crunch', 'pulley'], ['DB side bend', 'powerblock']],
        Legs: [['Barbell RDL', 'barbell'], ['Bulgarian split squat', 'powerblock'], ['Goblet squat', 'powerblock'], ['Step-up', 'powerblock'], ['Hip thrust', 'barbell']]
      },
      recents: ['Face pull', 'PowerBlock one-arm row', 'DB lateral raise']
    };
  }
  return { register: register, get: get, dialog: dialog, getDialog: getDialog, names: names, seed: seed, walk: walk, walks: walks };
})();
