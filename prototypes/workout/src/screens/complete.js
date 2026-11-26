/* ===================================================================================
   Workout complete (brief 5.6) + the accessory pickers (brief 5.7).
   Two pure-ish modules and one registered screen:
     Pickers   the approved list, ranking, the no-pulley-on-squat/press rule, and the sheet markup (swap + add).
     Complete  AMRAP results / e1RM / PR, double-progression proposals, skipped sets, the history record, advancing Today.
     Screens 'complete'  the summary screen (view 'complete'); its Done button is the session action finishDone.
   Both modules read the session (ses) and the shared app data (ses.app); only Complete.commit mutates (a session clone).
   =================================================================================== */
var Pickers = (function () {
  var SLOTS = ['Pull', 'Upper back', 'Shoulders', 'Push', 'Arms', 'Core', 'Legs'];
  // sample sets and plan names that differ from the approved list's spelling
  var ALIAS = { 'One-arm row': 'PowerBlock one-arm row', 'Lateral raise': 'DB lateral raise' };
  var RELATED = { Pull: ['Upper back', 'Shoulders'], 'Upper back': ['Pull', 'Shoulders'], Shoulders: ['Upper back', 'Push'], Push: ['Shoulders', 'Arms'], Arms: ['Push', 'Shoulders'], Core: ['Legs'], Legs: ['Core'] };
  // starting weight (per hand for PowerBlocks) and rep range; a logged accessory weight in app.accWeights wins
  var DEF = {
    'Chin-up': [0, 6, 10], 'Pulley pulldown': [80, 10, 12], 'Pulley seated row': [70, 10, 12], 'PowerBlock one-arm row': [50, 10, 12], 'Chest-supported DB row': [40, 10, 12],
    'Face pull': [40, 12, 15], 'DB rear-delt fly': [20, 12, 15],
    'DB lateral raise': [15, 15, 20], 'Pulley lateral raise': [15, 12, 15], 'Seated DB press': [35, 8, 12],
    'DB bench': [50, 8, 12], 'DB incline press': [40, 8, 12], 'DB chest fly': [25, 10, 15], 'One-arm pulley fly': [15, 12, 15],
    'DB curl': [25, 10, 12], 'Hammer curl': [25, 10, 12], 'Incline DB curl': [20, 10, 12], 'Pulley curl': [30, 10, 12], 'Pushdown': [40, 12, 15],
    'Overhead rope extension': [35, 10, 15], 'Overhead DB extension': [30, 10, 12], 'DB skull crusher': [25, 10, 12], 'Barbell skull crusher': [45, 8, 12],
    'Hanging knee raise': [0, 10, 15], 'Pulley crunch': [50, 12, 15], 'DB side bend': [35, 12, 15],
    'Barbell RDL': [135, 8, 10], 'Bulgarian split squat': [30, 8, 12], 'Goblet squat': [40, 10, 12], 'Step-up': [30, 10, 12], 'Hip thrust': [155, 8, 12]
  };
  var EQ = { powerblock: 'PowerBlock', pulley: 'Pulley', barbell: 'Barbell', bodyweight: 'Bodyweight' };
  function esc(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); }
  function canon(n) { return ALIAS[n] || n; }
  function find(app, name) {
    var c = canon(name);
    for (var i = 0; i < SLOTS.length; i++) { var l = app.accessories[SLOTS[i]] || []; for (var j = 0; j < l.length; j++) if (l[j][0] === c) return { name: c, slot: SLOTS[i], eq: l[j][1] }; }
    return null;
  }
  function equipLabel(o) { return o.name === 'Chin-up' || o.name === 'Hanging knee raise' ? 'Pull-up bar' : EQ[o.eq]; }
  function startWeight(app, name) { var a = app.accWeights || {}; return a[name] != null ? a[name] : a[Object.keys(ALIAS).filter(function (k) { return ALIAS[k] === name; })[0]] != null ? a[Object.keys(ALIAS).filter(function (k) { return ALIAS[k] === name; })[0]] : (DEF[name] || [20])[0]; }
  function range(name) { var d = DEF[name] || [0, 10, 12]; return [d[1], d[2]]; }
  function slotRows(app, slot) { return (app.accessories[slot] || []).map(function (o) { return { name: o[0], slot: slot, eq: o[1] }; }); }

  /* names already in the workout (accessory cards + partner rows), canonical */
  function used(ses) {
    var u = {};
    ses.lifts.forEach(function (L) {
      if (L.accessory) u[canon(L.ring.lift || L.name)] = 1;
      L.ring.sets.forEach(function (x) { if (x.kind === 'partner' || x.accessory) u[canon(x.name)] = 1; });
    });
    return u;
  }
  function trainedSlots(ses) {
    var t = {}; Object.keys(used(ses)).forEach(function (n) { var f = find(ses.app, n); if (f) t[f.slot] = 1; });
    return t;
  }
  function untrained(ses) { var t = trainedSlots(ses); return SLOTS.filter(function (s) { return !t[s]; }); }
  /* no pulley while squat or overhead press still uses the rack */
  function rackLift(ses) {
    var r = ses.lifts.filter(function (L) { return !L.accessory && (L.key === 'squat' || L.key === 'press') && !L.ring.liftDone; })[0];
    return r ? r.name.toLowerCase() : null;
  }
  function recentIdx(app, name) { var i = (app.recents || []).indexOf(name); return i < 0 ? 999 : i; }
  function currentName(ses) { var st = ses.lifts[ses.focus].ring; return st.sets[st.cur].name; }

  /* the rows a list may show for this mode, ranked: recents first, then the approved list's order */
  function pool(ses, mode) {
    var app = ses.app, rack = rackLift(ses), skip = used(ses), cur = mode === 'swap' ? canon(currentName(ses)) : null;
    var out = [];
    SLOTS.forEach(function (s) {
      slotRows(app, s).forEach(function (o, i) {
        if (o.name === cur || skip[o.name] || (rack && o.eq === 'pulley')) return;
        o.order = i; o.recent = recentIdx(app, o.name) < 999; out.push(o);
      });
    });
    return out;
  }
  /* every approved row of one slot for the More list: pickable ones ranked first, then the ones that cannot be picked, each with its reason */
  function slotList(ses, mode, slot) {
    var app = ses.app, rack = rackLift(ses), skip = used(ses), cur = mode === 'swap' ? canon(currentName(ses)) : null, ok = [], no = [];
    slotRows(app, slot).forEach(function (o, i) {
      o.order = i; o.recent = recentIdx(app, o.name) < 999;
      if (o.name === cur) o.off = 'Current exercise';
      else if (skip[o.name]) o.off = 'Already in today\u2019s workout';
      else if (rack && o.eq === 'pulley') o.off = 'No pulley while the ' + rack + ' uses the rack';
      (o.off ? no : ok).push(o);
    });
    return rank(app, ok, null).concat(no);
  }
  function rank(app, list, curEq) {
    return list.slice().sort(function (a, b) {
      return recentIdx(app, a.name) - recentIdx(app, b.name) || ((b.eq === curEq) - (a.eq === curEq)) || a.order - b.order;
    });
  }
  /* the 3 best alternatives for the swapped slot: same slot first, then neighbouring slots */
  function alternatives(ses) {
    var app = ses.app, cur = find(app, currentName(ses)), P = pool(ses, 'swap'), slot = cur ? cur.slot : 'Upper back', eq = cur && cur.eq;
    var out = rank(app, P.filter(function (o) { return o.slot === slot; }), eq);
    (RELATED[slot] || []).forEach(function (s) { out = out.concat(rank(app, P.filter(function (o) { return o.slot === s; }), eq)); });
    return out.slice(0, 3);
  }
  function tabOrder(ses, mode) {
    if (mode === 'swap') return SLOTS.slice();
    var u = untrained(ses); return u.concat(SLOTS.filter(function (s) { return u.indexOf(s) < 0; }));
  }
  function firstTab(ses, mode) {
    if (mode === 'swap') { var f = find(ses.app, currentName(ses)); return f ? f.slot : SLOTS[0]; }
    return tabOrder(ses, 'add')[0];
  }
  /* session-state helpers (called from SessionLogic) */
  function open(ses, mode) { return { more: mode === 'add', tab: firstTab(ses, mode) }; }
  function recent(app, name) { var c = canon(name); app.recents = [c].concat((app.recents || []).filter(function (x) { return x !== c; })).slice(0, 8); }

  function optHtml(o, mode, app) {
    if (o.off) return '<div class="pk-off" aria-disabled="true" data-off="' + esc(o.name) + '">' + EZ.Option({ title: o.name, meta: o.slot + ' · ' + o.off, icon: null }) + '</div>';
    var w = startWeight(app, o.name), r = range(o.name), bw = o.eq === 'bodyweight';
    var meta = o.slot + ' · ' + equipLabel(o) + (bw ? '' : ' · ' + w + ' lb' + (o.eq === 'powerblock' ? ' / hand' : '')) + (mode === 'add' ? ' · ' + r[0] + '–' + r[1] + ' reps' : '') + (o.recent ? ' · recent' : '');
    var d = ' data-name="' + esc(o.name) + '" data-w="' + w + '" data-eq="' + o.eq + '" data-r="' + r[0] + '" data-rm="' + r[1] + '"';
    return '<div data-a="' + mode + '"' + d + '>' + EZ.Option({ title: o.name, meta: meta, icon: mode === 'add' ? 'plus' : 'swap' }) + '</div>';
  }
  function render(ses, mode, cover) {
    var app = ses.app, pk = ses.pick || { more: mode === 'add', tab: firstTab(ses, mode) }, rack = rackLift(ses);
    var title = mode === 'add' ? 'Add accessory' : 'Swap ' + currentName(ses), body, meta;
    var rule = rack ? 'No pulley moves while the ' + rack + ' uses the rack' : null;
    if (!pk.more) {
      var alts = alternatives(ses), cur = find(app, currentName(ses));
      meta = rule || 'Best 3 for the ' + (cur ? cur.slot.toLowerCase() : 'this') + ' slot';
      body = alts.map(function (o) { return optHtml(o, 'swap', app); }).join('') + '<div data-a="pickMore">' + EZ.Option({ title: 'More…', meta: 'All slots, recent first', more: true }) + '</div>';
    } else {
      var order = tabOrder(ses, mode), tab = pk.tab || order[0], P = pool(ses, mode), tr = trainedSlots(ses);
      var rows = slotList(ses, mode, tab);
      meta = mode === 'add' ? 'Slots not trained today come first' : 'Recent choices first';
      body = '<div class="pk-tabs">' + order.map(function (s) {
        return '<div data-a="pickTab" data-slot="' + s + '">' + EZ.Chip({ label: s, tap: true, selected: s === tab, icon: mode === 'add' && tr[s] ? 'check' : null }) + '</div>';
      }).join('') + '</div><div class="pk-list">' + (rows.length ? rows.map(function (o) { return optHtml(o, mode, app); }).join('') : '<p class="meta" style="margin:8px 4px;color:var(--ink-3)">No approved options in ' + tab + '.</p>') + '</div>';
    }
    return '<div class="abs pk' + (pk.more ? ' pk-more' : '') + '" style="inset:0;z-index:30' + (cover ? ';bottom:156px' : '') + '">' + EZ.BottomSheet({ title: title, meta: meta, body: body }) + '</div>';
  }
  /* centre the selected slot tab after each render */
  function after(root) {
    var t = root.querySelector('.pk-tabs .is-selected'), c = root.querySelector('.pk-tabs');
    if (t && c) c.scrollLeft = t.parentNode.offsetLeft - (c.clientWidth - t.offsetWidth) / 2;
  }
  return { SLOTS: SLOTS, canon: canon, find: find, untrained: untrained, rackLift: rackLift, alternatives: alternatives, open: open, recent: recent, firstTab: firstTab, tabOrder: tabOrder, pool: pool, slotList: slotList, render: render, after: after, startWeight: startWeight, range: range };
})();

var Complete = (function () {
  var note = '';
  function e1rm(w, r) { return Math.round(w * (1 + r / 30)); }
  function fmt(w) { return String(Math.round(w * 100) / 100); }
  function esc(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); }
  function isWarm(x) { return x.kind === 'bar' || x.kind === 'warmup'; }
  function logged(L, x) { var lg = L.ring.log[x.id]; return lg && lg.status !== 'skipped' ? lg : null; }

  /* the best e1RM recorded for a lift in past sessions (app.history, newest first; tolerant of a missing or sparse history) */
  function bestE1(app, key, name) {
    var best = 0;
    (app.history || []).forEach(function (h) {
      (h.lifts || []).forEach(function (l) {
        if (l.key !== key && l.name !== name) return;
        if (l.amrap && l.amrap.weight && l.amrap.reps) best = Math.max(best, e1rm(l.amrap.weight, l.amrap.reps));
        (l.sets || []).forEach(function (s) { if (s.amrap && s.status === 'done' && s.weight && s.reps) best = Math.max(best, e1rm(s.weight, s.reps)); });
      });
    });
    return best;
  }
  /* one result per main lift that has an AMRAP set */
  function results(ses) {
    return ses.lifts.filter(function (L) { return !L.accessory && L.ring.sets.some(function (x) { return x.kind === 'amrap'; }); }).map(function (L) {
      var am = L.ring.sets.filter(function (x) { return x.kind === 'amrap'; })[0], lg = logged(L, am), r = { key: L.key, name: L.name, beat: am.beat, min: am.reps, state: 'skipped' };
      if (!lg) return r;
      r.weight = lg.weight; r.reps = lg.reps; r.e1 = e1rm(lg.weight, lg.reps); r.best = bestE1(ses.app, L.key, L.name);
      r.pr = r.best > 0 && r.e1 > r.best;
      r.state = lg.reps > am.beat ? 'beat' : lg.reps < am.reps ? 'missed' : lg.reps === am.beat ? 'matched' : 'under';
      return r;
    });
  }
  /* double progression: every prescribed set of an accessory at the top of its rep range -> next weight, reps back to the bottom */
  function proposals(ses) {
    var app = ses.app, inc = (app.settings && app.settings.inc && app.settings.inc.upper) || 2.5, g = {}, order = [];
    ses.lifts.forEach(function (L) {
      L.ring.sets.forEach(function (x) {
        if ((x.kind !== 'partner' && !x.accessory) || x.kind === 'aux') return;
        if (!g[x.name]) { g[x.name] = []; order.push(x.name); }
        g[x.name].push({ x: x, lg: logged(L, x) });
      });
    });
    var out = [];
    order.forEach(function (name) {
      var rows = g[name], top = rows[0].x.repsMax;
      if (!top || rows[0].x.bodyweight) return;
      if (!rows.every(function (r) { return r.lg && r.lg.reps >= top; })) return;
      var w = Math.max.apply(null, rows.map(function (r) { return r.lg.weight; })), nx = null, lo = rows[0].x.reps;
      // next weight the equipment can actually load (PowerBlock tops out at 50 lb); none -> no proposal
      for (var c = w + inc; c <= w + 20; c += 1.25) if (RingLogic.loadable(rows[0].x, c)) { nx = c; break; }
      if (nx === null) return;
      out.push({ id: 'acc-' + name.toLowerCase().replace(/\W+/g, '-'), kind: 'acc', title: name, was: fmt(w) + ' lb', now: fmt(nx) + ' lb',
        detail: 'Hit ' + top + ' reps on all ' + rows.length + ' sets. Next time ' + fmt(nx) + ' lb for ' + lo + '–' + top + '.', apply: { acc: [name, nx] } });
    });
    // TM proposals (decisions 2026-11-25): at the end of a cycle +10 lb lower / +5 lb upper, confirmed per lift (Accept / Hold);
    // in the week-1 calibration the AMRAP @ 2 RIR counts reps + 2, capped at +-10% (rounded toward zero to a plate-friendly step).
    // The -10% option after a hard 7th-week check needs a TM-test session, which the prototype has no data for.
    var T = app.today, P = app.program, last = P.blocks[P.blocks.length - 1], tmOut = [];
    var sameWeek = (app.history || []).filter(function (h) { return h.block === T.block && h.week === T.week; }).length + 1;
    var cycleEnd = T.block === last.name && T.week >= last.weeks && sameWeek >= 3;
    var calib = T.block === P.blocks[0].name && T.week === 1;
    results(ses).forEach(function (r) {
      var low = r.key === 'squat' || r.key === 'deadlift', cur = app.tms[r.key]; if (!cur || r.state === 'skipped') return;   // only lifts trained today
      var step = low ? 5 : 2.5, now = null, why = '';
      if (cycleEnd) { now = cur + (low ? 10 : 5); why = 'End of the cycle: +' + (low ? 10 : 5) + ' lb for ' + r.name.toLowerCase(); }
      else if (calib && r.state !== 'skipped') {
        var ratio = (1 + (r.reps + 2) / 30) / (1 + r.beat / 30), d = Math.max(-0.1, Math.min(0.1, ratio - 1)) * cur, mv = Math.trunc(d / step) * step;
        if (!mv) return;
        now = cur + mv; why = 'AMRAP @ 2 RIR: ' + r.reps + ' reps + 2 in reserve against a target of ' + r.beat;
      }
      if (now == null) return;
      tmOut.push({ id: 'tm-' + r.key, kind: 'tm', title: r.name + ' training max', was: fmt(cur) + ' lb', now: fmt(now) + ' lb', detail: why, apply: { tm: [r.key, now] } });
    });
    out = tmOut.concat(out);
    return out;
  }
  function skipped(ses) {
    var out = [];
    ses.lifts.forEach(function (L) {
      var lab = L.ring.sets.filter(function (x) { return !isWarm(x) && !logged(L, x); }).map(function (x) { return x.label; });
      if (lab.length) out.push({ name: L.name, labels: lab });
    });
    return out;
  }
  function eqOf(x) { return x.pulley ? 'pulley' : x.dumbbell ? 'powerblock' : x.bodyweight ? 'bodyweight' : 'barbell'; }
  /* the history record (format fixed by the brief) */
  function record(ses, now, n) {
    var app = ses.app, sm = SessionLogic.summary(ses, now), T = app.today;
    return { id: 'h' + now, date: T.date, title: T.title, lifts_line: T.lifts, block: T.block, week: T.week, minutes: sm.minutes, note: n || '',
      lifts: ses.lifts.map(function (L) {
        var am = L.ring.sets.filter(function (x) { return x.kind === 'amrap'; })[0], lg = am && logged(L, am);
        return { key: L.key, name: L.name, main: !L.accessory, tm: L.accessory ? null : (app.tms[L.key] != null ? app.tms[L.key] : null),
          amrap: lg ? { weight: lg.weight, reps: lg.reps, beat: am.beat } : null,
          sets: L.ring.sets.filter(function (x) { return !(isWarm(x) && !logged(L, x)); }).map(function (x) {
            var d = logged(L, x);
            return { label: x.label, kind: x.kind, group: x.group, weight: d ? d.weight : x.weight, reps: d ? d.reps : x.reps, repsMin: x.reps, repsMax: x.repsMax || null,
              amrap: x.kind === 'amrap', status: d ? 'done' : 'skipped', eq: eqOf(x) };
          }) };
      }) };
  }
  var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function nextDate(str) {
    var m = /^(\w{3}) (\d+) (\w{3})/.exec(str || ''), mi = m ? MON.indexOf(m[3]) : -1; if (mi < 0) return str;
    var d = new Date(2026, mi, +m[2]); d.setDate(d.getDate() + ({ Mon: 2, Wed: 2, Fri: 3 }[m[1]] || 2));
    return DAYS[d.getDay()] + ' ' + d.getDate() + ' ' + MON[d.getMonth()];
  }
  /* A-B-A then B-A-B: the next session is always the other letter; a block's week ends after its third session */
  function advance(app, rec) {
    var T = app.today, P = app.program, letter = T.session === 'A' ? 'B' : 'A', week = T.week, block = T.block;
    var n = app.history.filter(function (h) { return h.block === rec.block && h.week === rec.week; }).length;
    if (n >= 3) {
      var bi = P.blocks.map(function (b) { return b.name; }).indexOf(block), b = P.blocks[bi];
      week++; if (b && week > b.weeks && P.blocks[bi + 1]) { block = P.blocks[bi + 1].name; week = 1; }
    }
    var bl = P.blocks.filter(function (b) { return b.name === block; })[0];
    app.today = { date: nextDate(T.date), session: letter, title: 'Session ' + letter, lifts: letter === 'A' ? 'Squat + Bench' : 'Deadlift + Press', block: block, week: week };
    P.here = { block: bl ? bl.id : P.here.block, week: week, session: letter };
  }
  /* Done: history record in, proposals out to Today, Today moves on. Mutates ses.app (the caller passes a clone). */
  function commit(ses, now) {
    var app = ses.app, rec = record(ses, now, note);
    var ps = proposals(ses);   // before the record is added: the cycle-end check counts this session itself
    app.history = [rec].concat(app.history || []);
    app.proposals = (app.proposals || []).filter(function (p) { return !ps.some(function (q) { return q.kind === p.kind && q.title === p.title; }); }).concat(ps);
    advance(app, rec);
    note = '';
    return rec;
  }

  /* ---------- the screen ---------- */
  function resultCard(r, cover, two) {
    var col = r.state === 'beat' ? 'var(--green)' : r.state === 'missed' ? 'var(--red)' : 'var(--ink-2)';
    var line = r.state === 'skipped' ? 'Skipped' : r.state === 'beat' ? 'Beat ' + r.beat + ' · +' + (r.reps - r.beat) : r.state === 'matched' ? 'Matched ' + r.beat : r.state === 'missed' ? 'Missed · below ' + r.min : 'Beat ' + r.beat + ' · ' + (r.beat - r.reps) + ' short';
    return '<article class="cp-res" data-lift="' + r.key + '" data-state="' + r.state + '"><span style="display:flex;align-items:center;justify-content:space-between;gap:6px"><span class="label">' + esc(r.name) + '</span>' + (r.pr ? EZ.Chip({ label: 'PR', tone: 'amrap', icon: 'star' }) : '') + '</span>' +
      '<span class="ez-num ' + (cover || two ? 'num-md' : 'num-lg') + '" style="white-space:nowrap;color:' + (r.state === 'skipped' ? 'var(--ink-3)' : 'var(--amrap)') + '">' + (r.state === 'skipped' ? '—' : fmt(r.weight) + ' × ' + r.reps) + '</span>' +
      '<span class="meta cp-line" style="color:' + col + '">' + line + '</span>' +
      (r.e1 ? '<span class="meta" style="color:var(--ink-3)">e1RM <b class="ez-num" style="color:var(--ink)">' + r.e1 + '</b>' + (r.best ? ' · best ' + r.best : '') + '</span>' : '') + '</article>';
  }
  function section(label, inner) { return '<section class="cp-sec"><span class="caps" style="color:var(--ink-3)">' + label + '</span>' + inner + '</section>'; }
  function render(st, app, cover, ctx) {
    var ses = ctx.ses, sm = ctx.summary, A = ctx.A, res = results(ses), ps = proposals(ses), sk = skipped(ses), h = '';
    var head = '<div><h1 class="' + (cover ? 'heading' : 'title') + '" style="margin:0">Workout complete</h1><span class="meta" style="color:var(--ink-2)">' + sm.done + ' sets logged · ' + sm.skipped + ' skipped · <b class="ez-num cp-min">' + sm.minutes + ' min</b></span></div>';
    h += head;
    h += '<div class="cp-grid' + (res.length === 1 ? ' one' : '') + '">' + res.map(function (r) { return resultCard(r, cover, res.length > 1); }).join('') + '</div>';
    if (ps.length) h += section('Proposed for next time', ps.map(function (p) {
      return '<div class="cp-row" data-prop="' + esc(p.title) + '"><span class="cp-main"><span class="label">' + esc(p.title) + '</span><span class="meta" style="color:var(--ink-2)">' + esc(p.detail) + '</span></span>' +
        '<span class="ez-num num-sm" style="white-space:nowrap">' + esc(p.was.replace(' lb', '')) + ' → ' + esc(p.now.replace(' lb', '')) + '</span></div>';
    }).join('')
    );
    if (sk.length) h += section('Skipped sets', sk.map(function (s) {
      var shown = s.labels.length > 3 ? s.labels.slice(0, 3).join(', ') + ' +' + (s.labels.length - 3) + ' more' : s.labels.join(', ');
      return '<div class="cp-row" data-skip="' + esc(s.name) + '"><span class="cp-main"><span class="label">' + esc(s.name) + '</span><span class="meta" style="color:var(--ink-2)">' + esc(shown) + '</span></span><span class="ez-num num-sm" style="color:var(--ink-3)">' + s.labels.length + '</span></div>';
    }).join(''));
    if (!cover) h += '<label class="caps" for="note" style="color:var(--ink-3)">Note · optional</label><textarea id="note" rows="3" placeholder="How did it go?" class="cp-note">' + esc(note) + '</textarea>';
    var scroll = cover ? 'left:12px;right:12px;top:8px;height:316px' : 'left:16px;right:16px;top:24px;bottom:104px';
    return '<div class="abs cp-scroll" style="' + scroll + '">' + h + '</div>' +
      '<div class="abs ' + (cover ? 'cvbtn' : '') + '" style="' + (cover ? 'left:12px;right:12px;top:330px' : 'left:16px;right:16px;bottom:24px') + '">' + A('finishDone', EZ.Button({ label: 'Done', icon: 'check', variant: 'primary', size: cover ? null : 'lg', block: true })) + '</div>';
  }
  Screens.register('complete', { tab: null, init: function () { return {}; }, reduce: function () {}, render: render, back: function () { return null; } });
  document.addEventListener('input', function (e) { if (e.target && e.target.id === 'note') note = e.target.value; });

  /* ---------- drawer walkthroughs ---------- */
  /* log every set of every unfinished lift: AMRAPs at beat + bonus reps, accessories at the top of their range */
  function logAll(api, bonus) {
    var n = api.ses().lifts.length;
    for (var i = 0; i < n; i++) {
      if (api.ses().lifts[i].ring.liftDone) continue;
      api.act({ type: 'focus', i: i }); api.act({ type: 'open' });
      for (var g = 0; g < 90; g++) {
        var s = api.ses(); if (s.view !== 'ring') break;
        var st = s.lifts[s.focus].ring; if (st.liftDone) break;
        var set = st.sets[st.cur], want = set.kind === 'amrap' ? set.beat + bonus : (set.repsMax || set.reps);
        for (var k = 0; k < 15 && st.draft.reps + k < want; k++) api.ring({ type: 'step', field: 'reps', dir: 1 });
        api.ring({ type: 'complete' });
      }
    }
  }
  function endIt(api) { api.act({ type: 'endAsk' }); api.act({ type: 'endConfirm' }); }
  function done(api) { api.act({ type: 'finishDone', lifts: JSON.parse(JSON.stringify(window.LIFTS)) }); }
  Screens.walk('Workout complete', 'A strong day: every lift logged, the AMRAPs beat by 1 and the accessories at the top of their range. The summary shows results vs beat N, e1RM, the proposals it made and the minutes. Done saves it to History and moves Today on to Session B.', [
    ['Log the whole workout', function (api) { logAll(api, 1); }],
    ['End workout', function (api) { api.act({ type: 'endAsk' }); }],
    ['Confirm', function (api) { api.act({ type: 'endConfirm' }); }],
    ['Done', function (api) { done(api); }]
  ]);
  Screens.walk('Big day (TM proposal)', 'Every AMRAP beaten by 4 reps: the summary proposes a training max bump, which lands on Today and, once accepted, in Program > TM history.', [
    ['Log the whole workout', function (api) { logAll(api, 4); }],
    ['End workout', function (api) { api.act({ type: 'endAsk' }); }],
    ['Confirm', function (api) { api.act({ type: 'endConfirm' }); }],
    ['Done', function (api) { done(api); }]
  ]);
  Screens.walk('PR on a second session', 'Two sessions back to back. The first sets the best e1RM; the second beats the sample history best by 7 reps, so the summary shows the PR badges. (Walks to the second summary and stops.)', [
    ['Session 1: log + end', function (api) { logAll(api, 1); endIt(api); }],
    ['Done', function (api) { done(api); }],
    ['Start the next workout', function (api) { api.act({ type: 'startWorkout' }); }],
    ['Session 2: log + end', function (api) { logAll(api, 7); endIt(api); }]
  ]);
  return { results: results, proposals: proposals, skipped: skipped, record: record, commit: commit, e1rm: e1rm, nextDate: nextDate };
})();

(function () {
  var c = document.createElement('style');
  c.textContent = '.pk .ez-sheet{max-height:100%;box-sizing:border-box;min-height:0}.pk .ez-sheet__body{min-height:0;flex:1;overflow:hidden}' +
    '.pk-tabs{display:flex;gap:8px;overflow-x:auto;position:relative;flex:none;scrollbar-width:none}.pk-tabs::-webkit-scrollbar,.pk-list::-webkit-scrollbar,.cp-scroll::-webkit-scrollbar{display:none}.pk-tabs>div{flex:none}' +
    '.pk-list{display:flex;flex-direction:column;gap:8px;overflow-y:auto;min-height:0;flex:1;scrollbar-width:none}' +
    '.cover .pk .ez-sheet__grab{display:none}.cover .pk-more .ez-sheet{gap:8px;padding-top:12px}' +
    '.cp-scroll>*{flex:none}.cp-note{min-height:88px}.cp-scroll{overflow-y:auto;display:flex;flex-direction:column;gap:16px;scrollbar-width:none}.cover .cp-scroll{gap:10px}' +
    '.cp-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.cp-grid.one{grid-template-columns:1fr}' +
    '.cp-res{display:flex;flex-direction:column;gap:4px;padding:16px;border-radius:var(--radius-l);background:var(--surface-1)}.cover .cp-res{padding:10px 12px;gap:2px}' +
    '.cp-sec{display:flex;flex-direction:column;gap:8px}.cp-row{display:flex;align-items:center;gap:12px;padding:12px 16px;border-radius:var(--radius-m);background:var(--surface-1)}.cp-main{flex:1;display:flex;flex-direction:column;gap:2px;min-width:0}' +
    '.cp-note{resize:none;padding:12px 16px;border:0;border-radius:var(--radius-m);background:var(--surface-1);box-shadow:inset 0 0 0 1.5px var(--line-strong);color:var(--ink);font:16px/22px var(--font-sans);-webkit-user-select:text;user-select:text}';
  document.head.appendChild(c);
})();
