/* Today tab (brief 5.1): start/resume card, proposals (Accept / Keep), gear to Settings. The app's root screen. */
(function () {
  var KIND = { tm: 'Training max', rest: 'Rest target', acc: 'Accessory weight' };
  var NEXT = { A: 'Session B · Deadlift + Press', B: 'Session A · Squat + Bench' };

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  function applyProposal(app, p) {
    var ap = p.apply || {};
    if (ap.rest) { var r = app.settings.rest[ap.rest[0]]; if (r) r[ap.rest[1]] = ap.rest[2]; }
    if (ap.acc) app.accWeights[ap.acc[0]] = ap.acc[1];
    if (ap.tm) {
      app.tms[ap.tm[0]] = ap.tm[1];
      (app.tmHistory[ap.tm[0]] = app.tmHistory[ap.tm[0]] || []).push({ date: app.today.date, tm: ap.tm[1], why: 'Accepted' });
    }
  }

  function head(c, cover) {
    return '<header class="abs" style="left:16px;right:' + (cover ? 12 : 16) + 'px;top:' + (cover ? 4 : 24) + 'px;display:flex;align-items:center;justify-content:space-between;gap:12px">' +
      '<div style="display:flex;flex-direction:column;gap:' + (cover ? 2 : 4) + 'px"><h1 class="title" style="margin:0">Today</h1><span class="meta" style="color:var(--ink-3)">' + esc(c.ctx.ses.doneToday && c.ctx.ses.doneToday.date ? c.ctx.ses.doneToday.date : c.app.today.date) + '</span></div>' +
      '<div data-go="settings">' + c.EZ.IconButton({ icon: 'gear', label: 'Settings', size: cover ? 'cover' : null }) + '</div></header>';
  }

  function startCard(c, cover) {
    var EZ = c.EZ, t = c.app.today, ses = c.ctx.ses, sm = c.ctx.summary;
    var dt = ses.doneToday, finished = !!ses.finished || !!dt, live = !!ses.started && !finished, doneN = sm.done + sm.skipped;
    var capText = finished ? 'Done for today' : live ? 'In progress' : 'Next workout';
    var S0 = dt || sm, tl = dt ? dt.title.split(' · ')[0] : t.title, lf = dt ? dt.title.split(' · ')[1] : t.lifts, sub = dt ? 'Saved to History' : lf + ' · ' + t.block + ', week ' + t.week;
    var h = '<section style="display:flex;flex-direction:column;gap:' + (cover ? 10 : 16) + 'px;padding:' + (cover ? 12 : 16) + 'px;border-radius:var(--radius-l);background:var(--surface-1)">';
    if (cover) {
      h += '<div style="display:flex;align-items:baseline;justify-content:space-between;gap:12px"><span class="heading">' + esc(tl) + ' · ' + esc(lf) + '</span>' +
        '<span class="meta" style="color:' + (live ? 'var(--ink)' : 'var(--ink-3)') + ';white-space:nowrap">' + (finished ? (dt ? 'Done · ' + S0.done + '/' + S0.sets : 'Done') : live ? doneN + ' / ' + sm.sets : esc(t.block) + ' · wk ' + t.week) + '</span></div>';
    } else {
      h += '<p class="caps" style="margin:0;color:' + (live ? 'var(--ink)' : 'var(--ink-3)') + '">' + capText + '</p>' +
        '<div style="display:flex;flex-direction:column;gap:4px"><h2 class="title" style="margin:0">' + esc(tl) + '</h2><p class="meta" style="margin:0;color:var(--ink-2)">' + esc(sub) + '</p></div>';
    }
    if (finished) {
      var S = S0;
      if (!(cover && dt)) h += '<p class="body" style="margin:0;color:var(--ink-2)">' + S.done + ' of ' + S.sets + ' sets done' + (S.skipped ? ', ' + S.skipped + ' skipped' : '')+ '</p>';
      h +=
        '<p class="meta" style="margin:0;color:var(--ink-3)">Next: ' + (dt ? esc(t.title + ' · ' + t.lifts + ' · ' + t.date) : (NEXT[t.session] || 'next session')) + '</p>' +
        (dt ? c.A('startWorkout', EZ.Button({ label: 'Start next workout', variant: 'secondary', size: cover ? 'cover' : null, block: true })) : '');
    } else if (live) {
      if (!cover) h += '<div style="display:flex;flex-direction:column;gap:8px"><div style="display:flex;justify-content:space-between" class="meta"><span style="color:var(--ink-2)">Workout under way</span><span class="ez-num" style="color:var(--ink-2)">' + doneN + ' / ' + sm.sets + ' sets</span></div>' +
        '<div style="height:6px;border-radius:var(--radius-full);background:var(--surface-3);overflow:hidden"><div style="width:' + Math.round(100 * doneN / Math.max(1, sm.sets)) + '%;height:100%;background:var(--ink)"></div></div></div>';
      h += c.A('resumeWorkout', EZ.Button({ label: 'Resume workout', icon: 'play', variant: 'primary', size: cover ? 'cover' : 'lg', block: true }));
    } else {
      h += c.A('startWorkout', EZ.Button({ label: 'Start workout', icon: 'play', variant: 'primary', size: cover ? 'cover' : 'lg', block: true }));
    }
    return h + '</section>';
  }

  function propCard(c, p) {
    var html = c.EZ.ProposalCard({ kind: KIND[p.kind] || cap(p.kind), subject: p.title, was: p.was, now: p.now, reason: p.detail });
    if (p.kind === 'tm') html = html.replace('>Keep ', '>Hold ');
    var hook = function (k) { return ' data-s="' + k + '" data-id="' + esc(p.id) + '" class="ez-btn '; };
    return html.replace(' class="ez-btn ez-btn--ghost', hook('keep') + 'ez-btn--ghost').replace(' class="ez-btn ez-btn--secondary', hook('accept') + 'ez-btn--secondary');
  }

  function coverReview(c) {
    var EZ = c.EZ, p = c.app.proposals[0], n = c.app.proposals.length;
    var btn = function (k, label, v, ic) { return '<div data-s="' + k + '" data-id="' + esc(p.id) + '" style="flex:1">' + EZ.Button({ label: label, variant: v, icon: ic, size: 'cover', block: true }) + '</div>'; };
    return '<header class="abs" style="left:8px;right:12px;top:4px;display:flex;align-items:center;gap:8px"><div data-s="closeReview">' + EZ.IconButton({ icon: 'back', label: 'Back', hideLabel: true, size: 'cover' }) + '</div>' +
      '<div style="display:flex;flex-direction:column"><span class="caps" style="color:var(--ink-3)">' + esc(KIND[p.kind] || p.kind) + '</span><span class="meta" style="color:var(--ink-3)">' + n + ' to review</span></div></header>' +
      '<div class="abs" style="left:16px;right:16px;top:88px;display:flex;flex-direction:column;gap:6px">' +
      '<span class="label" style="color:var(--ink-2)">' + esc(p.title) + '</span>' +
      '<p style="margin:0;display:flex;align-items:center;gap:10px"><span class="ez-num num-lg" style="color:var(--ink-3)">' + esc(p.was) + '</span>' + EZ.icon('next', 26) + '<span class="ez-num num-lg">' + esc(p.now) + '</span></p>' +
      '<p class="meta" style="margin:0;color:var(--ink-2);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">' + esc(p.detail) + '</p></div>' +
      '<div class="abs" style="left:12px;right:12px;top:240px;display:flex;gap:8px">' + btn('keep', p.kind === 'tm' ? 'Hold' : 'Keep', 'ghost') + btn('accept', 'Accept', 'secondary', 'check') + '</div>';
  }

  Screens.register('today', {
    tab: 'today',
    init: function () { return { review: false }; },
    reduce: function (st, app, a) {
      if (a.type === 'accept' || a.type === 'keep') {
        var p = app.proposals.filter(function (x) { return x.id === a.id; })[0];
        if (!p) return;
        if (a.type === 'accept') applyProposal(app, p);
        app.proposals = app.proposals.filter(function (x) { return x.id !== a.id; });
        if (!app.proposals.length) st.review = false;
      } else if (a.type === 'review') st.review = app.proposals.length > 0;
      else if (a.type === 'closeReview') st.review = false;
    },
    back: function (st) { return st.review ? { type: 'scr', screen: 'today', a: { type: 'closeReview' } } : null; },
    render: function (st, app, cover, ctx) {
      var c = { EZ: ctx.EZ, A: ctx.A, app: app, ctx: ctx }, np = app.proposals.length;
      if (cover) {
        if (st.review && np) return coverReview(c);
        return head(c, true) + '<div class="abs" style="left:12px;right:12px;top:80px;display:flex;flex-direction:column;gap:8px">' + startCard(c, true) +
          (np ? '<div data-s="review">' + c.EZ.Button({ label: 'Review ' + np + ' proposal' + (np > 1 ? 's' : ''), icon: 'next', variant: 'secondary', size: 'cover', block: true }) + '</div>' : '') + '</div>';
      }
      return head(c, false) + '<div class="abs" style="left:0;right:0;top:112px;bottom:var(--tabbar-h);overflow-y:auto;padding:0 16px 16px;display:flex;flex-direction:column;gap:24px">' + startCard(c, false) +
        (np ? '<section style="display:flex;flex-direction:column;gap:12px"><p class="caps" style="margin:0;color:var(--ink-3)">To review · ' + np + '</p>' + app.proposals.map(function (p) { return propCard(c, p); }).join('') + '</section>' : '') + '</div>';
    }
  });

  Screens.walk('Today proposals', 'Accept one suggestion, keep another; Accept changes the rest target, Keep leaves it.', [
    ['Go to Today', function (api) { api.act({ type: 'tab', to: 'today' }); }],
    ['Accept squat rest', function (api) { api.act({ type: 'scr', screen: 'today', a: { type: 'accept', id: 'p1' } }); }],
    ['Keep face pull', function (api) { api.act({ type: 'scr', screen: 'today', a: { type: 'keep', id: 'p2' } }); }]
  ]);
  Screens.walk('Today start and resume', 'Start the workout, step out to Today, resume it.', [
    ['Go to Today', function (api) { api.act({ type: 'tab', to: 'today' }); }],
    ['Start workout', function (api) { api.act({ type: 'startWorkout' }); }],
    ['Back to Today', function (api) { api.act({ type: 'goHome' }); }],
    ['Resume', function (api) { api.act({ type: 'resumeWorkout' }); }]
  ]);
})();
