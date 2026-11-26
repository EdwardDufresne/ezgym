/* ===================================================================================
   Program tab (brief 5.3): timeline of blocks, block detail (weeks + sessions), per-lift TM history.
     program       tab root: EZ.Timeline of blocks ("you are here"), training maxes
     programBlock  pushed with data-go, arg = block id: its weeks and sessions, past with results, future prescribed
     tmHistory     pushed with data-go, arg = lift key: 240 -> 250 -> 260 with dates and why
   All numbers come from app.tms / app.tmHistory / app.program / app.history; nothing is stored here but UI state.
   =================================================================================== */
(function () {
  var LIFTS = ['squat', 'bench', 'deadlift', 'press'];
  var NAME = { squat: 'Squat', bench: 'Bench', deadlift: 'Deadlift', press: 'Press' };
  var DAY = { A: ['squat', 'bench'], B: ['deadlift', 'press'] };
  var LOWER = { squat: 1, deadlift: 1 };
  var ANCHOR_REPS = [[5, 5, 5], [3, 3, 3], [5, 3, 1]];   // 5/3/1: the last set is the "+" set
  var TEST_REPS = [5, 3, 1, 1];
  var SESSIONS_PER_WEEK = 3;

  function inc(l) { return LOWER[l] ? 5 : 2.5; }
  function rnd(l, x) { return Math.round(x / inc(l)) * inc(l); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c]; }); }
  function fw(w) { return String(Math.round(w * 100) / 100); }

  /* ---------- pure program logic ---------- */
  // every session of the program in order; A/B alternate across the whole run (A-B-A, B-A-B, ...)
  function sequence(app) {
    var out = [], gw = 0;
    app.program.blocks.forEach(function (b, bi) {
      for (var w = 1; w <= b.weeks; w++, gw++) for (var j = 0; j < SESSIONS_PER_WEEK; j++) {
        var letter = (gw * SESSIONS_PER_WEEK + j) % 2 === 0 ? 'A' : 'B';
        out.push({ id: b.id + '.' + w + '.' + j, bid: b.id, bi: bi, block: b.name, kind: b.kind, week: w, letter: letter, title: 'Session ' + letter, lifts: DAY[letter] });
      }
    });
    return out;
  }
  function blockIndex(app, id) { for (var i = 0; i < app.program.blocks.length; i++) if (app.program.blocks[i].id === id) return i; return -1; }

  // prescribed sets for one lift in one session: { work:[{w,reps,amrap}], fsl:{n,reps,w}|null, tm }
  function prescribe(app, s, lift) {
    var tm = app.tms[lift], wave = (app.program.waves[s.kind] || [])[s.week - 1] || [];
    var reps = s.kind === 'anchor' ? ANCHOR_REPS[s.week - 1] || [5, 5, 5] : s.kind === 'test' ? TEST_REPS : wave.map(function () { return 5; });
    var work = wave.map(function (p, i) { return { w: rnd(lift, tm * p / 100), reps: reps[i], amrap: s.kind === 'anchor' && i === wave.length - 1 }; });
    var fsl = null;
    if (wave.length && (s.kind === 'leader' || s.kind === 'anchor')) fsl = { n: s.kind === 'leader' ? 5 : 3, reps: 5, w: rnd(lift, tm * wave[0] / 100) };
    return { tm: tm, work: work, fsl: fsl };
  }
  function topText(p) { var t = p.work[p.work.length - 1]; return t ? fw(t.w) + '×' + t.reps + (t.amrap ? '+' : '') : ''; }

  // pair each session with its logged history entry (matched by block name, week, title; oldest first so A..A pairs in order)
  function matchHistory(app, seq) {
    var pool = (app.history || []).slice().reverse(), used = {};
    return seq.map(function (s) {
      for (var i = 0; i < pool.length; i++) { var h = pool[i]; if (!used[i] && h && h.block === s.block && +h.week === s.week && h.title === s.title) { used[i] = 1; return h; } }
      return null;
    });
  }
  // state of each session: done (logged), missed (before here, not logged), next (first open one at/after here), future
  function states(app, seq, hist) {
    var hr = app.program.here || {}, start = -1, i;
    for (i = 0; i < seq.length; i++) if (seq[i].bid === hr.block && seq[i].week === hr.week && (!hr.session || seq[i].letter === hr.session)) { start = i; break; }
    if (start < 0) start = 0;
    var nextAt = -1;
    for (i = start; i < seq.length; i++) if (!hist[i]) { nextAt = i; break; }
    return seq.map(function (s, k) { return hist[k] ? 'done' : k === nextAt ? 'next' : k < start ? 'missed' : 'future'; });
  }
  function blockState(app, bi) {
    var h = blockIndex(app, (app.program.here || {}).block);
    return bi < h ? 'done' : bi === h ? 'current' : 'future';
  }
  function tmChain(app, l) { return (app.tmHistory[l] || []).map(function (e) { return e.tm; }); }
  function deltaText(d) { return (d > 0 ? '+' : d < 0 ? '−' : '±') + fw(Math.abs(d)); }

  /* ---------- rendering helpers ---------- */
  var CSS = '<style>' +
    '.pg-scroll{overflow-y:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch}.pg-scroll::-webkit-scrollbar{display:none}' +
    '.pg-tl .ez-tl__item{cursor:pointer;min-height:56px;touch-action:manipulation}.pg-tl .ez-tl__item:active .label{color:var(--ink)}' +
    '.pg-tl .ez-tl__item::after{content:"";position:absolute;inset:-4px -8px 4px -8px;border-radius:var(--radius-m);pointer-events:none}' +
    '.pg-tl .ez-tl__item:active::after{background:var(--surface-1)}' +
    '.pg-tl.pg-c .ez-tl__item{padding-bottom:4px;min-height:44px}.pg-tl.pg-c .ez-tl__here{margin-top:4px!important}.pg-tl.pg-c .ez-tl__weeks{display:none}' +
    '.pg-tl .ez-tl__chev{align-self:center;color:var(--ink-3);display:flex}' +
    '.pg-tl .ez-tl__item{grid-template-columns:28px 1fr auto auto}' +
    '.pg-exp{background:var(--surface-1);box-shadow:inset 0 1px 0 var(--line);padding:4px 16px 14px 16px;display:flex;flex-direction:column;gap:12px}' +
    '.pg-lift{display:grid;grid-template-columns:68px 1fr;gap:2px 12px;align-items:baseline}' +
    '.pg-lift>.pg-h{grid-column:1/-1;display:flex;justify-content:space-between;align-items:baseline;padding-top:10px}' +
    '.pg-k{color:var(--ink-3)}.pg-v{color:var(--ink);white-space:nowrap}' +
    '.pg-row-open .ez-row__chev{transform:rotate(90deg)}.ez-row__chev{transition:transform var(--ez-dur-fast,120ms)}' +
    '.pg-tile{display:flex;flex-direction:column;justify-content:center;gap:4px;min-height:88px;padding:8px 14px;border:0;border-radius:var(--radius-l);background:var(--surface-1);color:var(--ink);text-align:left;font-family:inherit;cursor:pointer}' +
    '.pg-tile:active{background:var(--surface-2)}' +
    '.pg-chain{color:var(--ink-3)}.pg-chain b{color:var(--ink);font-weight:inherit}' +
    '</style>';

  // wrap timeline items so each block row is tappable (Timeline renders plain <li>s)
  function tappableTimeline(EZ, blocks, ids, cover) {
    var i = 0, chev = EZ.icon('next', 22);
    var html = EZ.Timeline({ blocks: blocks }).replace(/<li class="ez-tl__item/g, function () { return '<li data-go="programBlock" data-arg="' + ids[i++] + '" class="ez-tl__item'; });
    // chevron cell at the end of each row, after the (optional) trail
    html = html.replace(/<\/li>/g, function () { return '<span class="ez-tl__chev">' + chev + '</span></li>'; });
    return '<div class="pg-tl' + (cover ? ' pg-c' : '') + '">' + html + '</div>';
  }
  function timelineBlocks(app) {
    var hr = app.program.here || {};
    return app.program.blocks.map(function (b, bi) {
      var st = blockState(app, bi), d = b.scheme === b.name ? '' : b.scheme + ' · ';
      var o = { name: b.name, detail: (b.kind === 'deload' || b.kind === 'test' ? '' : d) + b.weeks + (b.weeks === 1 ? ' week' : ' weeks'), state: st };
      if (st === 'current') {
        o.here = 'week ' + hr.week + (hr.session ? ', Session ' + hr.session : '');
        o.weeks = []; for (var w = 1; w <= b.weeks; w++) o.weeks.push(w < hr.week ? 'done' : w === hr.week ? 'current' : 'todo');
      }
      return o;
    });
  }
  function backBtn(ctx, label, cover) {
    return '<div data-a="pop" style="display:inline-block">' + ctx.EZ.Button({ label: label, icon: 'back', variant: 'secondary', size: cover ? 'cover' : null }) + '</div>';
  }
  function tmTrail(app, l) {
    var c = tmChain(app, l).slice(-3);
    return '<span class="ez-num num-sm" style="color:var(--ink)">' + c.map(function (v, i) { return i === c.length - 1 ? fw(v) : '<span style="color:var(--ink-3)">' + fw(v) + ' → </span>'; }).join('') + '</span>';
  }
  function tmMeta(app, l) {
    var h = app.tmHistory[l] || [], n = h.length;
    if (n <= 1) return 'Starting TM' + (h[0] ? ' · ' + h[0].date : '');
    var d = h[n - 1].tm - h[0].tm;
    return deltaText(d) + ' since ' + h[0].date + ' · ' + (n - 1) + (n === 2 ? ' change' : ' changes');
  }

  /* ---------- Program tab root ---------- */
  Screens.register('program', {
    tab: 'program',
    init: function () { return { cv: 'blocks' }; },
    reduce: function (st, app, a) {
      if (a.type === 'cvView') st.cv = a.v;
      // PROTOTYPE ONLY: stand-in for accepting a TM proposal, so the history can be seen with several entries
      if (a.type === 'demoBump') {
        var l = a.lift || 'squat', h = app.tmHistory[l], last = h[h.length - 1], nv = last.tm + (LOWER[l] ? 10 : 5);
        h.push({ date: ['3 Jan', '28 Jan', '22 Feb'][Math.min(h.length - 1, 2)], tm: nv, why: h.length === 1 ? 'Cycle bump accepted' : h.length === 2 ? 'Cycle bump accepted' : 'Held after hard 7th week, then bumped' });
        app.tms[l] = nv;
      }
    },
    back: function (st) { return st.cv === 'tms' ? { type: 'cvView', v: 'blocks' } : null; },
    render: function (st, app, cover, ctx) {
      var EZ = ctx.EZ, ids = app.program.blocks.map(function (b) { return b.id; });
      if (!cover) {
        var tms = LIFTS.map(function (l) {
          return EZ.ListRow({ title: NAME[l], meta: tmMeta(app, l), trail: tmTrail(app, l) }).replace('<button type="button"', '<button type="button" data-go="tmHistory" data-arg="' + l + '"');
        }).join('');
        return CSS + '<div class="abs pg-scroll" style="left:0;right:0;top:0;bottom:var(--tabbar-h,72px);padding:24px 16px 16px;display:flex;flex-direction:column;gap:16px">' +
          '<div style="display:flex;flex-direction:column;gap:4px"><h1 class="title" style="margin:0">Program</h1><span class="meta" style="color:var(--ink-3)">5/3/1 Training with a Newborn · A/B</span></div>' +
          '<span class="caps" style="color:var(--ink-3)">Blocks</span>' + tappableTimeline(EZ, timelineBlocks(app), ids, false) +
          '<span class="caps" style="color:var(--ink-3)">Training maxes</span><div class="ez-group">' + tms + '</div></div>';
      }
      // cover: everything above y 337 (tab bar 337-409). Blocks by default; the button swaps to the four training maxes.
      var tms = st.cv === 'tms';
      var head = '<h1 class="title abs" style="left:16px;top:20px;margin:0">' + (tms ? 'Training maxes' : 'Program') + '</h1>' +
        '<div class="abs" data-s="cvView" data-v="' + (tms ? 'blocks' : 'tms') + '" style="right:12px;top:0">' + EZ.Button({ label: tms ? 'Blocks' : 'Maxes', variant: 'secondary', size: 'cover' }) + '</div>';
      var body = tms
        ? '<div class="abs" style="left:12px;right:12px;top:80px;display:grid;grid-template-columns:1fr 1fr;gap:10px">' + LIFTS.map(function (l) {
          var c = tmChain(app, l);
          return '<button type="button" class="pg-tile" data-go="tmHistory" data-arg="' + l + '"><span class="label">' + NAME[l] + '</span><span class="ez-num num-md">' + fw(app.tms[l]) + '</span><span class="meta pg-chain">' + (c.length > 1 ? c.slice(-3).join(' → ') : 'Starting TM') + '</span></button>';
        }).join('') + '</div>'
        : '<div class="abs pg-scroll" style="left:16px;right:16px;top:72px;height:262px">' + tappableTimeline(EZ, timelineBlocks(app), ids, true) + '</div>';
      return CSS + head + body;
    }
  });

  /* ---------- Block detail ---------- */
  function sessionRow(ctx, app, s, state, h, open) {
    var EZ = ctx.EZ, p = {}, trail = '', meta, lead = '';
    s.lifts.forEach(function (l) { p[l] = prescribe(app, s, l); });
    var tops = s.lifts.map(function (l) {
      var r = h && h.lifts && h.lifts.filter(function (x) { return x.key === l; })[0];
      if (r && r.amrap) return '<span class="ez-num num-sm" style="color:' + (r.amrap.beat ? 'var(--amrap)' : 'var(--ink)') + '">' + fw(r.amrap.weight) + '×' + r.amrap.reps + '</span>';
      return '<span class="ez-num num-sm" style="color:' + (state === 'next' ? 'var(--ink)' : state === 'done' ? 'var(--ink-3)' : 'var(--ink-2)') + '">' + topText(p[l]) + '</span>';
    });
    trail = tops.join('');
    meta = state === 'done' ? 'Done' + (h.date ? ' · ' + h.date : '') : state === 'next' ? 'Next' + (app.today && app.today.date ? ' · ' + app.today.date : '') : state === 'missed' ? 'Not logged' : 'Planned';
    if (state === 'done') lead = '<span style="color:var(--green);display:flex">' + EZ.icon('check', 22) + '</span>';
    var title = (ctx.cover ? 'Wk ' + s.week + ' · ' : '') + 'Session ' + s.letter + ' · ' + s.lifts.map(function (l) { return NAME[l]; }).join(' + ');
    var row = EZ.ListRow({ title: title, meta: meta, trail: trail, lead: lead, size: ctx.cover ? 'cover' : null })
      .replace('<button type="button" class="', '<button type="button" data-s="toggle" data-id="' + s.id + '" aria-expanded="' + (open ? 'true' : 'false') + '" class="' + (open ? 'pg-row-open ' : ''));
    return row + (open ? expanded(app, s, p, h) : '');
  }
  function expanded(app, s, p, h) {
    return '<div class="pg-exp">' + s.lifts.map(function (l) {
      var pr = p[l], r = h && h.lifts && h.lifts.filter(function (x) { return x.key === l; })[0], o = '';
      o += '<div class="pg-lift"><div class="pg-h"><span class="label">' + NAME[l] + '</span><span class="meta" style="color:var(--ink-3)">TM <b class="ez-num">' + fw(pr.tm) + '</b></span></div>';
      if (r && r.amrap) o += '<span class="caps pg-k">Result</span><span class="ez-num pg-v" style="color:' + (r.amrap.beat ? 'var(--amrap)' : 'var(--ink)') + '">' + fw(r.amrap.weight) + ' × ' + r.amrap.reps + '+' + (r.amrap.beat ? ' · beat ' + r.amrap.beat : '') + '</span>';
      o += '<span class="caps pg-k">' + (pr.work.length && s.kind === 'test' ? 'Test' : 'Work') + '</span><span class="ez-num pg-v">' + pr.work.map(function (x) { return fw(x.w) + '×' + x.reps + (x.amrap ? '+' : ''); }).join(' · ') + '</span>';
      if (pr.fsl) o += '<span class="caps pg-k">FSL</span><span class="ez-num pg-v">' + pr.fsl.n + '×' + pr.fsl.reps + ' @ ' + fw(pr.fsl.w) + '</span>';
      return o + '</div>';
    }).join('') + '</div>';
  }

  Screens.register('programBlock', {
    tab: null,
    init: function (app, arg) { return { id: arg || app.program.blocks[0].id, open: null }; },
    reduce: function (st, app, a) { if (a.type === 'toggle') st.open = st.open === a.id ? null : a.id; },
    back: function (st) { return st.open ? { type: 'toggle', id: st.open } : null; },
    render: function (st, app, cover, ctx) {
      var EZ = ctx.EZ, bi = blockIndex(app, st.id), b = app.program.blocks[bi < 0 ? 0 : bi];
      var seq = sequence(app), hist = matchHistory(app, seq), sts = states(app, seq, hist);
      var rows = []; seq.forEach(function (s, k) { if (s.bid === b.id) rows.push({ s: s, st: sts[k], h: hist[k] }); });
      var chips = LIFTS.map(function (l) { return EZ.Chip({ label: NAME[l] + ' ' + fw(app.tms[l]) }); }).join('');
      var sub = b.scheme + ' · ' + b.weeks + (b.weeks === 1 ? ' week' : ' weeks') + ' · ' + rows.length + ' sessions';
      var future = blockState(app, bi < 0 ? 0 : bi) === 'future';
      if (!cover) {
        var weeks = '';
        for (var w = 1; w <= b.weeks; w++) {
          weeks += '<section style="display:flex;flex-direction:column;gap:8px"><span class="caps" style="color:var(--ink-3)">Week ' + w + '</span><div class="ez-group">' +
            rows.filter(function (r) { return r.s.week === w; }).map(function (r) { return sessionRow(ctx, app, r.s, r.st, r.h, st.open === r.s.id); }).join('') + '</div></section>';
        }
        return CSS + '<div class="abs pg-scroll" style="left:0;right:0;top:0;bottom:0;padding:12px 16px 24px;display:flex;flex-direction:column;gap:16px">' +
          '<div>' + backBtn(ctx, 'Program', false) + '</div>' +
          '<div style="display:flex;flex-direction:column;gap:4px"><h1 class="title" style="margin:0">' + esc(b.name) + '</h1><span class="meta" style="color:var(--ink-3)">' + esc(sub) + '</span></div>' +
          '<div style="display:flex;flex-wrap:wrap;gap:8px"><span class="caps" style="width:100%;color:var(--ink-3)">Training maxes used' + (future ? ' · today’s, may change' : '') + '</span>' + chips + '</div>' + weeks + '</div>';
      }
      // cover: header 0-72, list 80-398 (the camera band starts at 409)
      var tmLine = LIFTS.map(function (l) { return NAME[l].slice(0, l === 'bench' ? 5 : l === 'deadlift' ? 2 : l === 'press' ? 5 : 5) + ' ' + fw(app.tms[l]); });
      tmLine = 'TM ' + [['squat', 'Squat'], ['bench', 'Bench'], ['deadlift', 'DL'], ['press', 'Press']].map(function (x) { return x[1] + ' ' + fw(app.tms[x[0]]); }).join(' · ');
      return CSS + '<header class="abs" style="left:12px;right:12px;top:0;display:flex;align-items:center;gap:12px">' + backBtn(ctx, 'Program', true) +
        '<div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;padding-top:26px"><span class="heading">' + esc(b.name) + '</span><span class="meta" style="color:var(--ink-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + tmLine + '</span></div></header>' +
        '<div class="abs pg-scroll ez-group" style="left:12px;right:12px;top:80px;height:318px">' +
        rows.map(function (r) { return sessionRow(ctx, app, r.s, r.st, r.h, st.open === r.s.id); }).join('') + '</div>';
    }
  });

  /* ---------- Per-lift TM history ---------- */
  function spark(h) {
    if (h.length < 2) return '';
    var W = 220, H = 56, pad = 8, vs = h.map(function (e) { return e.tm; }), lo = Math.min.apply(null, vs), hi = Math.max.apply(null, vs), span = Math.max(1, hi - lo);
    var pts = vs.map(function (v, i) { return [pad + i * (W - 2 * pad) / (vs.length - 1), H - pad - (v - lo) / span * (H - 2 * pad)]; });
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:' + W + 'px;height:' + H + 'px;flex:none" aria-hidden="true"><polyline points="' + pts.map(function (p) { return p.join(','); }).join(' ') +
      '" fill="none" stroke="var(--ink-3)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>' + pts.map(function (p, i) { return '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="' + (i === pts.length - 1 ? 5 : 3.5) + '" fill="' + (i === pts.length - 1 ? 'var(--chalk)' : 'var(--ink-3)') + '"/>'; }).join('') + '</svg>';
  }
  Screens.register('tmHistory', {
    tab: null,
    init: function (app, arg) { return { lift: arg || 'squat' }; },
    reduce: function () { },
    back: function () { return null; },
    render: function (st, app, cover, ctx) {
      var EZ = ctx.EZ, l = st.lift, h = app.tmHistory[l] || [], n = h.length;
      var chain = h.map(function (e, i) { return i === n - 1 ? '<b>' + fw(e.tm) + '</b>' : fw(e.tm); }).join(' → ');
      var rows = h.map(function (e, i) {
        var d = i ? e.tm - h[i - 1].tm : 0, now = i === n - 1;
        var trail = i ? '<span class="ez-num num-sm" style="color:' + (d > 0 ? 'var(--green)' : d < 0 ? 'var(--red)' : 'var(--ink-3)') + '">' + deltaText(d) + '</span>' : '<span class="caps" style="color:var(--ink-3)">Start</span>';
        return EZ.ListRow({ title: fw(e.tm) + ' lb' + (now && n > 1 ? '' : ''), meta: e.date + ' · ' + e.why + (i ? ' (from ' + fw(h[i - 1].tm) + ')' : ''), trail: trail, chevron: false, size: cover ? 'cover' : null, lead: now ? EZ.Chip({ label: 'Now', tone: 'green' }) : '' });
      }).reverse().join('');
      if (!cover) {
        return CSS + '<div class="abs pg-scroll" style="left:0;right:0;top:0;bottom:0;padding:12px 16px 24px;display:flex;flex-direction:column;gap:16px">' +
          '<div>' + backBtn(ctx, 'Program', false) + '</div>' +
          '<div style="display:flex;flex-direction:column;gap:4px"><h1 class="title" style="margin:0">' + NAME[l] + ' training max</h1><span class="meta" style="color:var(--ink-3)">' + (n > 1 ? n - 1 + (n === 2 ? ' change' : ' changes') + ' since ' + h[0].date : 'Starting TM, set ' + (h[0] ? h[0].date : '')) + '</span></div>' +
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:16px;padding:16px;border-radius:var(--radius-l);background:var(--surface-1)"><div style="display:flex;flex-direction:column;gap:4px"><span class="caps" style="color:var(--ink-3)">Now</span><span class="ez-num num-xl">' + fw(app.tms[l]) + '<span class="meta" style="color:var(--ink-3)"> lb</span></span></div>' + spark(h) + '</div>' +
          (n > 1 ? '<span class="ez-num num-md pg-chain">' + chain + '</span>' : '') +
          '<span class="caps" style="color:var(--ink-3)">History</span><div class="ez-group">' + rows + '</div></div>';
      }
      return CSS + '<header class="abs" style="left:12px;right:12px;top:0;display:flex;align-items:center;gap:12px">' + backBtn(ctx, 'Program', true) +
        '<div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;padding-top:26px"><span class="heading">' + NAME[l] + ' TM</span><span class="ez-num num-md pg-chain" style="white-space:nowrap">' + (n > 1 ? chain : '<b>' + fw(app.tms[l]) + '</b>') + '</span></div></header>' +
        '<div class="abs pg-scroll ez-group" style="left:12px;right:12px;top:80px;height:318px">' + rows + '</div>';
    }
  });

  /* ---------- drawer walkthroughs ---------- */
  var blk = function (api, id) { api.act({ type: 'go', to: 'programBlock', arg: id }); };
  Screens.walk('Program: blocks', 'The timeline of blocks, block detail with past results and prescribed weights, expanding a session. Android back closes the expanded session first, then pops.', [
    ['Program tab', function (api) { api.act({ type: 'tab', to: 'program' }); }],
    ['Open Leader 1', function (api) { blk(api, 'L1'); }],
    ['Expand the next session', function (api) { api.act({ type: 'scr', screen: 'programBlock', a: { type: 'toggle', id: 'L1.1.0' } }); }],
    ['Back (closes it)', function (api) { api.act({ type: 'scr', screen: 'programBlock', a: { type: 'toggle', id: 'L1.1.0' } }); }],
    ['Open Anchor', function (api) { api.act({ type: 'pop' }); blk(api, 'AN'); }],
    ['Expand week 3 B', function (api) { api.act({ type: 'scr', screen: 'programBlock', a: { type: 'toggle', id: 'AN.3.1' } }); }]
  ]);
  Screens.walk('Program: TM history', 'Squat TM from one entry to three: accepting a bump appends to the history (demo button stands in for Accept on Today).', [
    ['Program tab', function (api) { api.act({ type: 'tab', to: 'program' }); }],
    ['Squat TM history', function (api) { api.act({ type: 'go', to: 'tmHistory', arg: 'squat' }); }],
    ['Accept 240 → 250', function (api) { api.act({ type: 'scr', screen: 'program', a: { type: 'demoBump', lift: 'squat' } }); }],
    ['Accept 250 → 260', function (api) { api.act({ type: 'scr', screen: 'program', a: { type: 'demoBump', lift: 'squat' } }); }],
    ['Back to Program', function (api) { api.act({ type: 'pop' }); }]
  ]);
})();
