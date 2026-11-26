/* ===================================================================================
   History tab (brief 5.2): the list of past sessions + a detail sub-screen where any set can be corrected.
   Records are the same shape Workout complete writes into app.history (newest first). The 6 seeded sessions are SAMPLE data.
   Screens: 'history' (tab root) and 'historyDetail' (pushed with data-go="historyDetail" data-arg="<session id>").
   =================================================================================== */

/* ---------- sample data: 6 past sessions (SAMPLE, not Edward's real log) ---------- */
function HistorySample() {
  var TM = { squat: 240, bench: 180, deadlift: 315, press: 105 };
  var NAME = { squat: 'Squat', bench: 'Bench', deadlift: 'Deadlift', press: 'Press' };
  var WAVE = { 2: [0.70, 0.80, 0.90], 3: [0.75, 0.85, 0.95] };               // Leader 5's PRO percentages
  var r25 = function (w) { return Math.round(w / 2.5) * 2.5; };
  var r5 = function (w) { return Math.round(w / 5) * 5; };
  function lift(key, week, amrapReps, beat, o) {
    o = o || {};
    var tm = TM[key], pct = WAVE[week], sets = [], n;
    sets.push({ label: 'Bar', kind: 'bar', group: 'WARM-UP', weight: 45, reps: 10, repsMin: 10, repsMax: null, amrap: false, status: 'done', eq: 'barbell' });
    [[0.4, 5], [0.5, 5], [0.6, 3]].forEach(function (p, i) { sets.push({ label: 'Warm-up ' + (i + 1), kind: 'warmup', group: 'WARM-UP', weight: r5(tm * p[0]), reps: p[1], repsMin: p[1], repsMax: null, amrap: false, status: 'done', eq: 'barbell' }); });
    var work = pct.map(function (p) { return r25(tm * p); });
    work.forEach(function (w, i) { var last = i === 2; sets.push({ label: 'Work ' + (i + 1), kind: 'work', group: 'WORK', weight: w, reps: last ? amrapReps : 5, repsMin: 5, repsMax: null, amrap: last, status: 'done', eq: 'barbell' }); });
    var fslW = work[0], P = o.partner;
    for (n = 1; n <= 5; n++) {
      sets.push({ label: 'FSL ' + n, kind: 'fsl', group: 'FSL · ' + P.tag, weight: fslW, reps: 5, repsMin: 5, repsMax: null, amrap: false, status: 'done', eq: 'barbell' });
      sets.push({ label: P.name + ' ' + n, kind: 'partner', group: 'FSL · ' + P.tag, weight: P.w, reps: P.reps[n - 1], repsMin: P.min, repsMax: P.max, amrap: false, status: 'done', eq: P.eq });
    }
    var L = { key: key, name: NAME[key], main: true, tm: tm, amrap: { weight: work[2], reps: amrapReps, beat: beat }, sets: sets };
    (o.skip || []).forEach(function (i) { L.sets[i].status = 'skipped'; });
    return L;
  }
  var ROW = { name: 'One-arm row', tag: 'ROW', w: 50, eq: 'powerblock', min: 10, max: 12 };
  var FACE = { name: 'Face pull', tag: 'FACE PULL', w: 40, eq: 'pulley', min: 12, max: 15 };
  function row(p, reps) { return Object.assign({}, p, { reps: reps }); }
  function lat(skip) {
    var s = [18, 16, 15].map(function (r, i) { return { label: 'Set ' + (i + 1), kind: 'accessory', group: 'LATERAL RAISE', weight: 15, reps: r, repsMin: 15, repsMax: 20, amrap: false, status: skip ? 'skipped' : 'done', eq: 'powerblock' }; });
    return { key: 'lateral_raise', name: 'Lateral raise', main: false, tm: null, amrap: null, sets: s };
  }
  function sess(id, date, title, line, week, min, lifts) { return { id: id, date: date, title: title, lifts_line: line, block: 'Leader 2', week: week, minutes: min, note: '', lifts: lifts }; }
  var A = 'Squat + Bench', B = 'Deadlift + Press';
  return [
    sess('h1', 'Fri 27 Nov', 'Session B', B, 3, 52, [lift('deadlift', 3, 9, 8, { partner: row(ROW, [11, 11, 12, 11, 10]) }), lift('press', 3, 7, 6, { partner: row(FACE, [14, 13, 13, 12, 12]) }), lat()]),
    sess('h2', 'Wed 25 Nov', 'Session A', A, 3, 58, [lift('squat', 3, 8, 7, { partner: row(ROW, [12, 11, 11, 10, 10]) }), lift('bench', 3, 6, 5, { partner: row(FACE, [15, 14, 13, 13, 12]) }), lat()]),
    sess('h3', 'Mon 23 Nov', 'Session B', B, 3, 54, [lift('deadlift', 3, 8, 6, { partner: row(ROW, [11, 11, 11, 10, 10]) }), lift('press', 3, 8, 7, { partner: row(FACE, [14, 14, 13, 12, 12]) }), lat()]),
    sess('h4', 'Fri 20 Nov', 'Session A', A, 2, 56, [lift('squat', 2, 9, 8, { partner: row(ROW, [12, 12, 11, 11, 10]) }), lift('bench', 2, 8, 7, { partner: row(FACE, [15, 14, 14, 13, 12]) }), lat()]),
    // Wed 18 Nov: cut short; the last two Press FSL pairs and the lateral raises were skipped
    sess('h5', 'Wed 18 Nov', 'Session B', B, 2, 41, [lift('deadlift', 2, 9, 8, { partner: row(ROW, [11, 11, 12, 11, 10]) }), lift('press', 2, 10, 9, { partner: row(FACE, [13, 13, 12, 12, 12]), skip: [11, 12, 13, 14] }), lat(true)]),
    sess('h6', 'Mon 16 Nov', 'Session A', A, 2, 55, [lift('squat', 2, 10, 9, { partner: row(ROW, [12, 11, 11, 11, 10]) }), lift('bench', 2, 7, 6, { partner: row(FACE, [14, 13, 13, 12, 12]) }), lat()])
  ];
}

(function () {
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var fw = function (w) { return String(Math.round(w * 100) / 100); };
  var e1rm = function (w, r) { return Math.round(w * (1 + r / 30)); };
  function find(app, id) { for (var i = 0; i < app.history.length; i++) if (app.history[i].id === id) return app.history[i]; return null; }
  function setCount(h) { var n = 0; h.lifts.forEach(function (L) { n += L.sets.length; }); return n; }

  /* ---------- pure helpers ---------- */
  // Plate stock from app.settings.plates ([[size, count], ...]): can a bar (45 lb) or the pulley stack (plates only) make this weight?
  function platesFit(app, w, bar) {
    var left = (w - bar) / 2; if (left < -1e-9) return false;
    var inv = app.settings.plates.slice().sort(function (a, b) { return b[0] - a[0]; });
    for (var i = 0; i < inv.length; i++) { var pairs = Math.floor(inv[i][1] / 2); while (pairs > 0 && left >= inv[i][0] - 1e-9) { left -= inv[i][0]; pairs--; } }
    return Math.abs(left) < 1e-9;
  }
  function loadable(app, set, w) {
    if (set.eq === 'bodyweight') return true;
    if (set.eq === 'powerblock') return typeof RingLogic !== 'undefined' ? RingLogic.loadable({ dumbbell: true }, w) : w >= 5 && w <= 50;
    return platesFit(app, w, set.eq === 'pulley' ? 0 : 45);
  }
  function stepOf(L, set) { return L.main && set.kind !== 'partner' && (L.key === 'squat' || L.key === 'deadlift') ? 5 : 2.5; }
  function bounds(set) { return set.eq === 'barbell' ? [45, 600] : set.eq === 'powerblock' ? [5, 50] : [2.5, 300]; }
  function nextWeight(app, L, set, w, dir) {
    var step = stepOf(L, set), b = bounds(set), x = w;
    for (var k = 0; k < 60; k++) { x = Math.round((x + dir * step) * 100) / 100; if (x < b[0] || x > b[1]) return w; if (loadable(app, set, x)) return x; }
    return w;
  }
  // AMRAP of a lift = its amrap set when done (skipped -> null); beat is kept
  function recompute(L) {
    var s = null; L.sets.forEach(function (x) { if (x.amrap && x.status === 'done') s = x; });
    L.amrap = s ? { weight: s.weight, reps: s.reps, beat: L.amrap ? L.amrap.beat : null } : null;
  }
  function results(h) {
    var out = []; h.lifts.forEach(function (L) { if (L.main && L.amrap) out.push(L.name + ' ' + fw(L.amrap.weight) + ' × ' + L.amrap.reps + (L.amrap.beat ? ' (beat ' + L.amrap.beat + ')' : '')); }); return out;
  }

  /* ---------- keep scroll position + bring the open editor into view across full re-renders ---------- */
  var keep = {}, lastTok = '';
  document.addEventListener('scroll', function (e) { var t = e.target; if (t && t.getAttribute && t.getAttribute('data-keep')) keep[t.getAttribute('data-keep')] = t.scrollTop; }, true);
  document.addEventListener('DOMContentLoaded', function () {
    var app = document.getElementById('app'); if (!app) return;
    new MutationObserver(function () {
      app.querySelectorAll('[data-keep]').forEach(function (el) { var v = keep[el.getAttribute('data-keep')]; if (v != null) el.scrollTop = v; });
      var ed = app.querySelector('.hd-edit');
      if (!ed) { lastTok = ''; return; }
      var tk = ed.getAttribute('data-tok'); if (tk === lastTok) return; lastTok = tk;
      var reg = ed.closest('[data-keep]'); if (!reg) return;
      var r = reg.getBoundingClientRect(), b = ed.getBoundingClientRect();
      if (b.bottom > r.bottom) reg.scrollTop += b.bottom - r.bottom + 8; else if (b.top < r.top) reg.scrollTop -= r.top - b.top + 8;
    }).observe(app, { childList: true });
  });

  var CSS = '<style>.hd-r+.hd-r{box-shadow:inset 0 1px 0 var(--line)}.hd-scroll{overflow-y:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch}.hd-scroll::-webkit-scrollbar{display:none}' +
    '.hd-set{display:flex;align-items:center;gap:12px;width:100%;box-sizing:border-box;padding:0 16px;border:0;background:transparent;color:var(--ink);text-align:left;font:inherit;cursor:pointer}' +
    '.hd-set+.hd-set,.hd-set+.hd-edit,.hd-edit+.hd-set{box-shadow:inset 0 1px 0 var(--line)}.hd-set:active{background:var(--surface-2)}</style>';

  /* ================================ list ================================ */
  Screens.register('history', {
    tab: 'history',
    init: function () { return {}; },
    reduce: function () {},
    render: function (st, app, cover) {
      var H = app.history, h = CSS;
      var top = cover ? 'top:60px;height:268px;left:12px;right:12px' : 'top:72px;bottom:88px;left:16px;right:16px';
      h += '<h1 class="title abs" style="margin:0;left:16px;top:' + (cover ? 12 : 24) + 'px">History</h1>';
      if (!H.length) return h + '<div class="abs" style="' + top + '"><p class="body" style="margin:0;color:var(--ink-3)">No sessions yet. Finished workouts show up here.</p></div>';
      var body = '', lastKey = null, open = false;
      H.forEach(function (s) {
        var key = s.block + ' · week ' + s.week;
        if (key !== lastKey) { if (open) body += '</div>'; body += '<span class="caps" style="display:block;color:var(--ink-3);margin:' + (lastKey ? '16px' : '0') + ' 0 8px">' + esc(key) + '</span><div class="ez-group">'; open = true; lastKey = key; }
        var res = results(s);
        var rowH = EZ.ListRow({ title: s.date + ' · ' + s.title, meta: '\u0001', trail: s.minutes ? '<span class="meta" style="color:var(--ink-3)">' + s.minutes + ' min</span>' : '', size: cover ? 'cover' : null })
          .replace('\u0001', res.map(esc).join('</span><span class="meta">'));
        body += '<div class="hd-r" data-go="historyDetail" data-arg="' + esc(s.id) + '">' + rowH + '</div>';
      });
      return h + '<div class="abs hd-scroll" data-keep="hd-list" style="' + top + '">' + body + '</div></div>';
    }
  });

  /* ================================ detail ================================ */
  Screens.register('historyDetail', {
    tab: null,
    init: function (app, id) { return { id: id, edit: null }; },
    back: function (st) { return st.edit ? { type: 'cancel' } : null; },
    reduce: function (st, app, a, ctx) {
      var h = find(app, st.id);
      if (a.type === 'delete') {
        app.history = app.history.filter(function (x) { return x.id !== a.id; });
        var S = ctx.ses; S.view = S.nav.pop() || 'history'; if (!S.scr[S.view]) S.scr[S.view] = Screens.get(S.view).init(app); S.last = 'Session deleted.';
        return;
      }
      if (!h) return;
      if (a.type === 'edit') { var li = +a.li, si = +a.si, set = h.lifts[li].sets[si]; st.edit = { li: li, si: si, weight: set.weight, reps: set.reps }; return; }
      if (a.type === 'cancel') { st.edit = null; return; }
      if (!st.edit) return;
      var L = h.lifts[st.edit.li], S2 = L.sets[st.edit.si];
      if (a.type === 'step') {
        if (a.f === 'weight') st.edit.weight = nextWeight(app, L, S2, st.edit.weight, a.dir);
        else st.edit.reps = Math.max(0, Math.min(99, st.edit.reps + a.dir));
      } else if (a.type === 'save') {
        S2.weight = st.edit.weight; S2.reps = st.edit.reps; S2.status = 'done'; recompute(L); st.edit = null;
      }
    },
    render: function (st, app, cover) {
      var h = find(app, st.id);
      if (!h) return CSS + '<div class="abs" style="left:16px;top:24px">Session not found.</div>';
      var back = '<div data-a="pop">' + EZ.Button({ label: 'History', icon: 'back', variant: 'secondary', size: cover ? 'cover' : null }) + '</div>';
      var del = '<div data-ask="deleteSession" data-arg="' + esc(h.id) + '">' + EZ.IconButton({ icon: 'trash', label: 'Delete', tone: 'red', size: cover ? 'cover' : null, hideLabel: cover }) + '</div>';
      var rowMin = cover ? 72 : 48, o = CSS;
      var head = cover
        ? '<header style="display:flex;align-items:center;gap:12px;padding:4px 12px 0">' + back + '<div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:2px"><span class="heading">' + esc(h.date) + ' · ' + esc(h.title.replace('Session ', '')) + '</span><span class="meta" style="color:var(--ink-3)">' + esc(h.lifts_line) + (h.minutes ? ' · ' + h.minutes + ' min' : '') + '</span></div>' + del + '</header>'
        : '<header style="display:flex;align-items:flex-start;gap:12px;padding:12px 16px 0">' + back + '<div style="flex:1"></div>' + del + '</header>' +
          '<div style="display:flex;flex-direction:column;gap:4px;padding:16px 16px 12px"><h1 class="title" style="margin:0">' + esc(h.date) + ' · ' + esc(h.title) + '</h1><span class="meta" style="color:var(--ink-3)">' + esc(h.block) + ', week ' + h.week + (h.minutes ? ' · ' + h.minutes + ' min' : '') + '</span></div>';
      var body = '<span class="meta" style="display:block;color:var(--ink-3);padding:' + (cover ? '8px 4px 12px' : '0 0 12px') + '">Tap a set to correct it. Corrections feed TM decisions.</span>';
      h.lifts.forEach(function (L, li) {
        body += '<div style="margin-bottom:16px"><span class="caps" style="display:block;color:var(--ink-3)">' + esc(L.name) + (L.tm ? ' · TM ' + fw(L.tm) : '') + '</span>';
        if (L.main) body += '<span class="meta" style="display:block;margin:2px 0 4px;color:' + (L.amrap ? 'var(--amrap)' : 'var(--ink-3)') + '">' + (L.amrap ? '★ ' + fw(L.amrap.weight) + ' × ' + L.amrap.reps + ' · e1RM ' + e1rm(L.amrap.weight, L.amrap.reps) + (L.amrap.beat ? ' · beat ' + L.amrap.beat : '') : 'No AMRAP logged') + '</span>';
        var grp = null, openG = false;
        L.sets.forEach(function (s, si) {
          if (s.group !== grp) { if (openG) body += '</div>'; body += '<span class="caps" style="display:block;color:var(--ink-3);opacity:.7;margin:10px 0 6px;font-size:12px">' + esc(s.group) + '</span><div class="ez-group" style="background:var(--surface-1)">'; grp = s.group; openG = true; }
          if (st.edit && st.edit.li === li && st.edit.si === si) { body += editor(st, app, L, s, cover); return; }
          var skipped = s.status === 'skipped', am = s.amrap && !skipped;
          var val = skipped ? '<span class="ez-num num-sm" style="color:var(--ink-3)">' + fw(s.weight) + ' × ' + s.reps + '</span>' : '<span class="ez-num num-sm" style="color:' + (am ? 'var(--amrap)' : s.kind === 'warmup' || s.kind === 'bar' ? 'var(--ink-2)' : 'var(--ink)') + '">' + fw(s.weight) + ' × ' + s.reps + (am ? ' ★' : '') + '</span>';
          var note = skipped ? 'skipped' : am ? 'e1RM ' + e1rm(s.weight, s.reps) : '';
          body += '<button type="button" class="hd-set" style="min-height:' + rowMin + 'px" data-s="edit" data-li="' + li + '" data-si="' + si + '"><span class="meta" style="width:112px;flex:none;color:var(--ink-3)">' + esc(s.label) + '</span><span style="flex:1">' + val + '</span><span class="meta" style="color:var(--ink-3)">' + note + '</span></button>';
        });
        if (openG) body += '</div>';
        body += '</div>';
      });
      var wrap = cover ? 'left:0;right:0;top:0;height:409px' : 'inset:0';
      var scrollPad = cover ? 'padding:0 12px 12px' : 'padding:0 16px 24px';
      o += '<div class="abs" style="' + wrap + ';display:flex;flex-direction:column">' + head + '<div class="hd-scroll" data-keep="hd-d-' + esc(h.id) + '" style="flex:1;min-height:0;margin-top:' + (cover ? '8px' : '0') + ';' + scrollPad + '">' + body + '</div></div>';
      return o;
    }
  });

  function editor(st, app, L, s, cover) {
    var w = st.edit.weight, r = st.edit.reps, skipped = s.status === 'skipped';
    var wsz = { kind: 'weight', size: 'compact', value: fw(w), unit: 'lb', step: stepOf(L, s), label: 'Weight' };
    var rp = s.amrap ? { kind: 'amrap', size: 'compact', value: r, min: s.repsMin, target: L.amrap && L.amrap.beat, label: 'Reps' } : { kind: 'weight', size: 'compact', value: r, unit: 'reps', label: 'Reps' };
    var save = '<div data-s="save" style="flex:1">' + EZ.Button({ label: 'Save', variant: 'primary', icon: 'check', block: true, size: cover ? 'cover' : null }) + '</div>';
    var cancel = '<div data-s="cancel" style="flex:1">' + EZ.Button({ label: 'Cancel', variant: 'secondary', block: true, size: cover ? 'cover' : null }) + '</div>';
    return '<div class="hd-edit ' + (cover ? 'edit2' : '') + '" data-tok="' + st.edit.li + '-' + st.edit.si + '" style="display:flex;flex-direction:column;gap:8px;padding:' + (cover ? '8px 12px 12px' : '12px 16px 16px') + ';background:var(--surface-2);box-shadow:inset 0 0 0 2px var(--line-strong)">' +
      '<span class="meta" style="display:flex;justify-content:space-between;gap:8px"><span style="color:var(--ink)">' + esc(s.label) + ' · correcting' + (skipped ? ' (was skipped)' : '') + '</span>' + (s.amrap && L.amrap && L.amrap.beat ? '<span style="color:var(--amrap)">AMRAP · beat ' + L.amrap.beat + '</span>' : '') + '</span>' +
      (s.eq === 'bodyweight' ? '' : '<div data-s="step" data-f="weight">' + EZ.Stepper(wsz) + '</div>') +
      '<div data-s="step" data-f="reps">' + EZ.Stepper(rp) + '</div>' +
      '<div style="display:flex;gap:8px;margin-top:4px">' + cancel + save + '</div></div>';
  }

  Screens.dialog('deleteSession', function (app, ses, id) {
    var h = find(app, id) || { date: '', title: '', lifts: [] };
    return { title: 'Delete this session?', body: esc(h.date) + ' · ' + esc(h.title) + '. Its ' + setCount(h) + ' sets and AMRAP results leave History, and TM proposals are worked out again without them.', okLabel: 'Delete session', cancelLabel: 'Keep session', danger: true,
      ok: { type: 'scr', screen: 'historyDetail', a: { type: 'delete', id: id } } };
  });

  /* ---------- drawer walkthroughs ---------- */
  function amrapIdx(api) { var L = api.ses().app.history[0].lifts[0], si = 0; L.sets.forEach(function (s, i) { if (s.amrap) si = i; }); return si; }
  Screens.walk('History: correct a set', 'Open the newest session and fix its AMRAP reps; the e1RM and AMRAP line follow.', [
    ['History tab', function (api) { api.act({ type: 'tab', to: 'history' }); }],
    ['Open Fri 27 Nov', function (api) { api.act({ type: 'go', to: 'historyDetail', arg: api.ses().app.history[0].id }); }],
    ['Tap the AMRAP set', function (api) { api.act({ type: 'scr', a: { type: 'edit', li: 0, si: amrapIdx(api) } }); }],
    ['Reps +1', function (api) { api.act({ type: 'scr', a: { type: 'step', f: 'reps', dir: 1 } }); }],
    ['Save', function (api) { api.act({ type: 'scr', a: { type: 'save' } }); }]
  ]);
  Screens.walk('History: delete a session', 'Detail, trash, confirm: it leaves the list.', [
    ['History tab', function (api) { api.act({ type: 'tab', to: 'history' }); }],
    ['Open newest', function (api) { api.act({ type: 'go', to: 'historyDetail', arg: api.ses().app.history[0].id }); }],
    ['Delete (asks first)', function (api) { api.act({ type: 'askS', dialog: 'deleteSession', arg: api.ses().app.history[0].id }); }],
    ['Confirm', function (api) { var id = api.ses().app.history[0].id; api.act({ type: 'scr', screen: 'historyDetail', a: { type: 'delete', id: id } }); }]
  ]);
})();
