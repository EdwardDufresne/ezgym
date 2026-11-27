/* Today tab (brief 5.1): start/resume card, proposals (Accept / Keep), gear to Settings. The app's root screen. */
(function () {
  var KIND = { tm: 'Training max', rest: 'Rest target', acc: 'Accessory weight' };
  var SHORT = { tm: 'TM', rest: 'rest', acc: 'weight' };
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

  function startCard(c, cover, extra) {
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
    return h + (extra || '') + '</section>';
  }

  /* ---------- review options (PROTOTYPE): ?review=<key> or the drawer's "Review options" walkthrough ----------
     list   the original: stacked cards on Today (cover: one at a time behind a button)
     deck   one swipeable carousel, "1 of 3", swipe moves between proposals, Keep / Accept below
     swipe  one stack card: swipe right accepts, left keeps (buttons do the same), next card peeks behind
     sheet  one quiet summary row on Today; opens a sheet (cover: a full screen) of compact rows + Accept all
     inline compact rows inside the Start card ("Before you start"), inline Keep / Accept, row swipe does the same */
  var OPTIONS = [
    ['list', 'List (original)', 'The stacked cards as built: every proposal in full under the Start card. Cover reviews one at a time.'],
    ['deck', 'Deck', 'One card at a time in a carousel with a count. Swipe sideways to look through them; Keep and Accept stay put underneath.'],
    ['swipe', 'Swipe stack', 'Swipe the top card right to accept, left to keep; the next card waits behind it. The buttons do the same.'],
    ['sheet', 'Summary + sheet', 'Today shows one quiet row, "3 changes to review". It opens a sheet (cover: a screen) of compact rows with Accept all.'],
    ['inline', 'Before you start', 'Compact rows inside the Start card, each with a Keep and an Accept; swiping a row does the same. Cover: one row at a time.']
  ];
  var OPT = { key: (location.search.match(/[?&]review=(\w+)/) || [])[1] || 'list', many: /[?&]props=many/.test(location.search) };
  if (!OPTIONS.some(function (o) { return o[0] === OPT.key; })) OPT.key = 'list';
  var MANY = [
    { id: 'p3', kind: 'tm', title: 'Press training max', was: '105 lb', now: '110 lb', detail: 'AMRAP at 2 RIR gave 9 reps; calibration says +5 lb', apply: { tm: ['press', 110] } },
    { id: 'p4', kind: 'acc', title: 'Lateral raise', was: '15 lb', now: '20 lb', detail: 'Hit 20 reps on all 3 sets last time', apply: { acc: ['Lateral raise', 20] } },
    { id: 'p5', kind: 'rest', title: 'Bench work rest', was: '3:00', now: '3:30', detail: 'You average 3:25 between bench work sets', apply: { rest: ['bench', 'work', 210] } }
  ];
  function seedMany(app) { MANY.forEach(function (m) { if (!app.proposals.some(function (p) { return p.id === m.id; })) app.proposals.push(JSON.parse(JSON.stringify(m))); }); }

  var c0 = null;   // current render context, set in render
  function hookBtn(k, p, label, v, ic, size) {
    return '<div data-s="' + k + '" data-id="' + esc(p.id) + '" style="flex:1;min-width:0">' + c0.EZ.Button({ label: label, variant: v, icon: ic, size: size, block: true }) + '</div>';
  }
  function keepLabel(p) { return p.kind === 'tm' ? 'Hold' : 'Keep'; }
  function change(p, big) {
    return '<span style="display:flex;align-items:center;gap:' + (big ? 10 : 6) + 'px"><span class="ez-num ' + (big ? 'num-lg' : 'label') + '" style="color:var(--ink-3)">' + esc(p.was) + '</span>' + c0.EZ.icon('next', big ? 26 : 18) + '<span class="ez-num ' + (big ? 'num-lg' : 'label') + '">' + esc(p.now) + '</span></span>';
  }
  function infoCard(p, cover) {
    return '<article class="ez-prop" style="height:100%;box-sizing:border-box;gap:' + (cover ? 4 : 8) + 'px;' + (cover ? 'padding:8px 16px;' : '') + 'overflow:hidden"><p class="caps ez-prop__kind">' + esc(KIND[p.kind] || cap(p.kind)) + '</p>' +
      '<p class="label" style="color:var(--ink-2)">' + esc(p.title) + '</p><p style="display:flex">' + change(p, true) + '</p>' +
      '<p class="' + (cover ? 'meta' : 'body') + ' ez-prop__why" style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">' + esc(p.detail) + '</p></article>';
  }
  function actionRow(p, cover) {
    var sz = cover ? 'cover' : null;
    return '<div style="display:flex;gap:8px">' + hookBtn('keep', p, keepLabel(p), 'ghost', null, sz) + hookBtn('accept', p, 'Accept', 'secondary', 'check', sz) + '</div>';
  }
  function dots(n, at) {
    var h = ''; for (var i = 0; i < n; i++) h += '<span style="width:' + (i === at ? 18 : 8) + 'px;height:8px;border-radius:var(--radius-full);background:' + (i === at ? 'var(--ink)' : 'var(--line-strong)') + '"></span>';
    return '<span style="display:flex;gap:6px;align-items:center">' + h + '</span>';
  }
  function counter(st, np, cover) {
    return '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px"><span class="' + (cover ? 'meta' : 'caps') + '" style="color:var(--ink-3)">' + (cover ? '' : 'To review · ') + '<span class="ez-num">' + (st.idx + 1) + ' of ' + np + '</span></span>' + dots(np, st.idx) + '</div>';
  }

  /* deck: viewport + track of info cards, the neighbours peek in at the edge; hidden nav buttons are the swipe targets */
  function deckView(c, st, cover) {
    var P = c.app.proposals, np = P.length, ch = cover ? 138 : 176;
    var cards = P.map(function (p, i) {
      var on = i === st.idx, nv = i === st.idx - 1 ? -1 : i === st.idx + 1 ? 1 : 0;
      return '<div class="dk-c' + (on ? ' on' : '') + '" ' + (nv ? 'data-s="nav" data-d="' + nv + '" ' : '') + 'style="flex:0 0 88%;height:' + ch + 'px;box-sizing:border-box;' + (on ? '' : 'opacity:.55;') + '">' +
        '<div style="height:100%;' + (on ? '' : 'pointer-events:none') + '">' + infoCard(p, cover) + '</div></div>';
    }).join('');
    var base = 'calc(' + st.idx + ' * -1 * (88% + 12px))';
    return '<div style="display:flex;flex-direction:column;gap:' + (cover ? 8 : 12) + 'px">' + counter(st, np, cover) +
      '<div data-sw="deck" style="overflow:hidden;touch-action:pan-y;border-radius:var(--radius-l)"><div class="dk-track" data-base="' + base + '" style="display:flex;gap:12px;transform:translateX(' + base + ');transition:transform .22s ease">' + cards +
      '</div>' + (st.idx > 0 ? '<button hidden data-s="nav" data-d="-1" data-swr></button>' : '') + (st.idx < np - 1 ? '<button hidden data-s="nav" data-d="1" data-swl></button>' : '') + '</div>' +
      actionRow(P[st.idx], cover) + '</div>';
  }

  /* swipe stack: top card on a reveal layer (Accept shows to its left, Keep to its right), the next card peeks below */
  function swipeView(c, st, cover) {
    var P = c.app.proposals, p = P[0], np = P.length, ch = cover ? 138 : 176, EZ = c.EZ;
    var side = function (cl, bg, fg, align, ic, label) {
      return '<div class="' + cl + '" style="position:absolute;inset:0;border-radius:var(--radius-l);background:' + bg + ';color:' + fg + ';opacity:0;display:flex;align-items:center;justify-content:' + align + ';gap:8px;padding:0 24px;box-sizing:border-box">' +
        (align === 'flex-start' ? EZ.icon(ic, 28) + '<span class="heading">' + label + '</span>' : '<span class="heading">' + label + '</span>' + EZ.icon(ic, 28)) + '</div>';
    };
    var behind = np > 1 ? '<div style="position:absolute;left:12px;right:12px;top:10px;height:' + ch + 'px;border-radius:var(--radius-l);background:var(--surface-2);box-shadow:inset 0 0 0 1px var(--line)"></div>' : '';
    return '<div style="display:flex;flex-direction:column;gap:' + (cover ? 8 : 12) + 'px">' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px"><span class="' + (cover ? 'meta' : 'caps') + '" style="color:var(--ink-3)">' + (cover ? '' : 'To review · ') + '<span class="ez-num">' + np + ' left</span></span>' +
      '<span class="meta" style="color:var(--ink-3);display:flex;align-items:center;gap:4px">' + EZ.icon('back', 14) + keepLabel(p) + ' · swipe · Accept' + EZ.icon('next', 14) + '</span></div>' +
      '<div style="position:relative;height:' + (ch + (np > 1 ? 10 : 0)) + 'px">' + behind +
      '<div style="position:relative;height:' + ch + 'px">' + side('rv-l', 'var(--green-soft)', 'var(--green)', 'flex-start', 'check', 'Accept') + side('rv-r', 'var(--surface-3)', 'var(--ink-2)', 'flex-end', 'close', keepLabel(p)) +
      '<div data-sw="swipe" style="position:absolute;inset:0;touch-action:pan-y;transition:transform .2s ease">' + infoCard(p, cover) +
      '<button hidden data-s="accept" data-id="' + esc(p.id) + '" data-swr></button><button hidden data-s="keep" data-id="' + esc(p.id) + '" data-swl></button></div></div></div>' +
      actionRow(p, cover) + '</div>';
  }

  /* compact row: kind + title over was > now, then Keep (x) and Accept (check) icon buttons; used by sheet, inline, cover list */
  function row(c, p, cover, swipe) {
    var EZ = c.EZ, sz = cover ? 'cover' : null, ib = function (k, ic, v, label) {
      return '<div data-s="' + k + '" data-id="' + esc(p.id) + '"' + (k === 'accept' ? ' data-swr' : ' data-swl') + ' aria-label="' + esc(label) + '" role="button" style="flex:none">' + EZ.Button({ icon: ic, variant: v, size: sz }) + '</div>';
    };
    var inner = '<div style="display:flex;align-items:center;gap:' + (cover ? 12 : 8) + 'px;min-height:' + (cover ? 72 : 56) + 'px;padding:' + (cover ? '0 0 0 14px' : '0 0 0 12px') + ';background:var(--surface-1);border-radius:var(--radius-m)">' +
      '<div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:2px"><span class="label" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(p.title) + '</span><span style="display:flex;align-items:center;gap:8px;white-space:nowrap">' + change(p, false) + '<span class="meta" style="color:var(--ink-3)">' + esc(SHORT[p.kind] || '') + '</span></span></div>' +
      ib('keep', 'close', 'ghost', keepLabel(p) + ' ' + p.was) + ib('accept', 'check', 'secondary', 'Accept ' + p.now) + '</div>';
    if (!swipe) return '<div>' + inner + '</div>';
    var side = function (cl, bg, fg, al, ic) { return '<div class="' + cl + '" style="position:absolute;inset:0;border-radius:var(--radius-m);background:' + bg + ';color:' + fg + ';opacity:0;display:flex;align-items:center;justify-content:' + al + ';padding:0 18px">' + EZ.icon(ic, 26) + '</div>'; };
    return '<div style="position:relative">' + side('rv-l', 'var(--green-soft)', 'var(--green)', 'flex-start', 'check') + side('rv-r', 'var(--surface-3)', 'var(--ink-2)', 'flex-end', 'close') +
      '<div data-sw="row" style="position:relative;touch-action:pan-y;transition:transform .2s ease">' + inner + '</div></div>';
  }
  function allKinds(P) { var s = []; P.forEach(function (p) { var k = KIND[p.kind] || p.kind; if (s.indexOf(k) < 0) s.push(k); }); return s.join(' · '); }

  function summaryRow(c, cover) {
    var np = c.app.proposals.length;
    return '<div data-s="review">' + c.EZ.ListRow({ title: np + ' change' + (np > 1 ? 's' : '') + ' to review', meta: allKinds(c.app.proposals), size: cover ? 'cover' : null }).replace('class="ez-row', 'style="border-radius:var(--radius-m)" class="ez-row') + '</div>';
  }
  function backHeader(c, title, meta) {
    return '<header class="abs" style="left:8px;right:12px;top:4px;display:flex;align-items:center;gap:8px"><div data-s="closeReview">' + c.EZ.IconButton({ icon: 'back', label: 'Back', hideLabel: true, size: 'cover' }) + '</div>' +
      '<div style="display:flex;flex-direction:column"><span class="heading">' + esc(title) + '</span><span class="meta" style="color:var(--ink-3)">' + esc(meta) + '</span></div></header>';
  }
  function acceptAllBtn(c, cover) {
    return '<div data-s="acceptAll">' + c.EZ.Button({ label: 'Accept all', icon: 'check', variant: cover ? 'secondary' : 'primary', size: cover ? 'cover' : null, block: true }) + '</div>';
  }

  function inlineRows(c, st, cover) {
    var P = c.app.proposals, np = P.length, fin = !!c.ctx.ses.finished || !!c.ctx.ses.doneToday;
    var show = cover ? P.slice(0, 1) : (st.more ? P : P.slice(0, 3)), rest = np - show.length;
    var h = '<div style="display:flex;flex-direction:column;gap:' + (cover ? 6 : 8) + 'px;padding-top:' + (cover ? 0 : 4) + 'px"><div style="display:flex;justify-content:space-between;align-items:baseline"><span class="caps" style="color:var(--ink-3)">' + (fin ? 'To review' : 'Before you start') + '</span><span class="meta ez-num" style="color:var(--ink-3)">' + np + ' left</span></div>' +
      show.map(function (p) { return row(c, p, cover, true); }).join('');
    if (rest > 0 && !cover) h += '<div data-s="more">' + c.EZ.Button({ label: 'Show ' + rest + ' more', variant: 'ghost', block: true }) + '</div>';
    else if (rest > 0 && cover) h += '<span class="meta" style="color:var(--ink-3)">+ ' + rest + ' more after this one</span>';
    else if (st.more && np > 3 && !cover) h += '<div data-s="more">' + c.EZ.Button({ label: 'Show fewer', variant: 'ghost', block: true }) + '</div>';
    return h + '</div>';
  }

  function coverReviewScreen(c, st) {
    var P = c.app.proposals, np = P.length, key = OPT.key;
    if (key === 'sheet') {
      return backHeader(c, 'Review', np + ' change' + (np > 1 ? 's' : '')) +
        '<div class="abs" data-keep-scroll style="left:12px;right:12px;top:80px;height:250px;overflow-y:auto;display:flex;flex-direction:column;gap:8px">' + P.map(function (p) { return row(c, p, true, false); }).join('') + (np > 1 ? acceptAllBtn(c, true) : '') + '</div>';
    }
    return backHeader(c, 'Review', key === 'deck' ? 'Swipe to see the others' : 'Swipe to decide') +
      '<div class="abs" style="left:12px;right:12px;top:78px">' + (key === 'deck' ? deckView(c, st, true) : swipeView(c, st, true)) + '</div>';
  }

  /* ---------- the original list option ---------- */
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

  /* ---------- self-contained touch handling: axis-locked horizontal drag on [data-sw]; vertical scroll stays native ---------- */
  var g = null, lastDrag = 0;
  function swTarget(el) { return el.dataset.sw === 'deck' ? el.querySelector('.dk-track') : el; }
  function swMove(dx) {
    var el = g.el, mode = el.dataset.sw, w = el.offsetWidth || 300, tgt = swTarget(el);
    var can = dx > 0 ? !!el.querySelector('[data-swr]') : !!el.querySelector('[data-swl]');
    var d = can ? dx : dx * 0.3;   // rubber band when there is nothing that way
    if (mode === 'deck') { tgt.style.transition = 'none'; tgt.style.transform = 'translateX(calc(' + tgt.dataset.base + ' + ' + d + 'px))'; return; }
    el.style.transition = 'none'; el.style.transform = 'translateX(' + d + 'px)' + (mode === 'swipe' ? ' rotate(' + (d / w * 6).toFixed(2) + 'deg)' : '');
    var par = el.parentNode, l = par.querySelector('.rv-l'), r = par.querySelector('.rv-r'), pr = can ? Math.min(1, Math.abs(d) / (w * 0.3)) : 0;
    if (l) l.style.opacity = d > 0 ? pr : 0;
    if (r) r.style.opacity = d < 0 ? pr : 0;
  }
  function swEnd() {
    var el = g.el, mode = el.dataset.sw, dx = g.dx, w = el.offsetWidth || 300, tgt = swTarget(el), dt = Math.max(1, Date.now() - g.t);
    var btn = el.querySelector(dx > 0 ? '[data-swr]' : '[data-swl]');
    var go = btn && (Math.abs(dx) > w * (mode === 'row' ? 0.3 : 0.25) || (Math.abs(dx) > 40 && Math.abs(dx) / dt > 0.5));
    g = null; lastDrag = Date.now();
    if (go) {
      var s = dx > 0 ? 1 : -1;
      if (mode === 'deck') { tgt.style.transition = 'transform .18s ease'; tgt.style.transform = 'translateX(calc(' + tgt.dataset.base + ' ' + (s > 0 ? '+' : '-') + ' (88% + 12px)))'; }
      else { el.style.transition = 'transform .16s ease'; el.style.transform = 'translateX(' + (s * 110) + '%)'; }
      setTimeout(function () { btn.click(); }, 170);
    } else if (mode === 'deck') { tgt.style.transition = 'transform .22s ease'; tgt.style.transform = 'translateX(' + tgt.dataset.base + ')'; }
    else {
      el.style.transition = 'transform .2s ease'; el.style.transform = '';
      var par = el.parentNode; ['.rv-l', '.rv-r'].forEach(function (q) { var x = par.querySelector(q); if (x) x.style.opacity = 0; });
    }
  }
  function installSwipe() {
    var app = document.getElementById('app'); if (!app || app.__sw) return; app.__sw = true;
    function down(x, y, t) { var el = t.closest && t.closest('[data-sw]'); if (el) g = { el: el, x: x, y: y, dx: 0, lock: null, t: Date.now() }; }
    function move(x, y, e) {
      if (!g) return; var dx = x - g.x, dy = y - g.y;
      if (!g.lock && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) { g.lock = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y'; if (g.lock === 'y') { g = null; return; } }
      if (g.lock === 'x') { if (e.cancelable) e.preventDefault(); g.dx = dx; swMove(dx); }
    }
    function up() { if (g && g.lock === 'x') swEnd(); else g = null; }
    app.addEventListener('touchstart', function (e) { down(e.touches[0].clientX, e.touches[0].clientY, e.target); }, { passive: true });
    app.addEventListener('touchmove', function (e) { move(e.touches[0].clientX, e.touches[0].clientY, e); }, { passive: false });
    app.addEventListener('touchend', up);
    app.addEventListener('touchcancel', function () { if (g && g.lock === 'x') { g.dx = 0; swEnd(); } else g = null; });
    app.addEventListener('mousedown', function (e) { down(e.clientX, e.clientY, e.target); });
    window.addEventListener('mousemove', function (e) { if (g && e.buttons) move(e.clientX, e.clientY, e); });
    window.addEventListener('mouseup', up);
    app.addEventListener('click', function (e) { if (e.isTrusted && Date.now() - lastDrag < 350) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
  }

  Screens.register('today', {
    tab: 'today',
    init: function (app) { if (OPT.many) seedMany(app); return { review: false, idx: 0, more: false }; },
    reduce: function (st, app, a) {
      if (a.type === 'accept' || a.type === 'keep') {
        var p = app.proposals.filter(function (x) { return x.id === a.id; })[0];
        if (!p) return;
        if (a.type === 'accept') applyProposal(app, p);
        app.proposals = app.proposals.filter(function (x) { return x.id !== a.id; });
        st.idx = Math.max(0, Math.min(st.idx, app.proposals.length - 1));
        if (!app.proposals.length) st.review = false;
      } else if (a.type === 'acceptAll') {
        app.proposals.forEach(function (p) { applyProposal(app, p); }); app.proposals = []; st.review = false; st.idx = 0;
      } else if (a.type === 'nav') st.idx = Math.max(0, Math.min(app.proposals.length - 1, st.idx + (+a.d || 0)));
      else if (a.type === 'more') st.more = !st.more;
      else if (a.type === 'review') st.review = app.proposals.length > 0;
      else if (a.type === 'closeReview') st.review = false;
      else if (a.type === 'setReview') { OPT.key = a.key; st.review = false; st.idx = 0; st.more = false; }
      else if (a.type === 'seedMany') seedMany(app);
    },
    back: function (st) { return st.review ? { type: 'closeReview' } : null; },
    render: function (st, app, cover, ctx) {
      var c = { EZ: ctx.EZ, A: ctx.A, app: app, ctx: ctx }, np = app.proposals.length, key = OPT.key; c0 = c;
      installSwipe(); st.idx = Math.max(0, Math.min(st.idx || 0, Math.max(0, np - 1)));
      if (cover) {
        if (st.review && np) return key === 'list' ? coverReview(c) : coverReviewScreen(c, st);
        var entry = !np || key === 'inline' ? '' : key === 'list' ? '<div data-s="review">' + c.EZ.Button({ label: 'Review ' + np + ' proposal' + (np > 1 ? 's' : ''), icon: 'next', variant: 'secondary', size: 'cover', block: true }) + '</div>' : summaryRow(c, true);
        return head(c, true) + '<div class="abs" style="left:12px;right:12px;top:80px;display:flex;flex-direction:column;gap:8px">' +
          startCard(c, true, np && key === 'inline' ? inlineRows(c, st, true) : '') + entry + '</div>';
      }
      var rv = '';
      if (np) {
        if (key === 'list') rv = '<section style="display:flex;flex-direction:column;gap:12px"><p class="caps" style="margin:0;color:var(--ink-3)">To review · ' + np + '</p>' + app.proposals.map(function (p) { return propCard(c, p); }).join('') + '</section>';
        else if (key === 'deck') rv = deckView(c, st, false);
        else if (key === 'swipe') rv = swipeView(c, st, false);
        else if (key === 'sheet') rv = summaryRow(c, false);
      }
      var sheet = '';
      if (key === 'sheet' && st.review && np) {
        var body = '<div style="display:flex;flex-direction:column;gap:8px;overflow-y:auto;max-height:520px" data-keep-scroll>' + app.proposals.map(function (p) { return row(c, p, false, false); }).join('') + '</div>' + (np > 1 ? acceptAllBtn(c, false) : '');
        sheet = '<div class="abs" style="inset:0;z-index:30">' + ctx.EZ.BottomSheet({ title: np + ' change' + (np > 1 ? 's' : '') + ' to review', meta: 'Tick accepts it, cross keeps what you have', body: body })
          .replace('<div class="ez-scrim"></div>', '<div class="ez-scrim" data-s="closeReview"></div>').replace('<button type="button" class="ez-ibtn', '<button type="button" data-s="closeReview" class="ez-ibtn') + '</div>';
      }
      return head(c, false) + '<div class="abs" style="left:0;right:0;top:112px;bottom:var(--tabbar-h);overflow-y:auto;padding:0 16px 16px;display:flex;flex-direction:column;gap:24px">' +
        startCard(c, false, np && key === 'inline' ? inlineRows(c, st, false) : '') + rv + '</div>' + sheet;
    }
  });

  var toToday = function (api) { api.act({ type: 'tab', to: 'today' }); };
  Screens.walk('Review options', 'Five ways to review proposals on Today. Pick one; "5 proposals" adds three more. Reset keeps the choice. Also ?review=<key>&props=many.',
    [['Go to Today', toToday]].concat(OPTIONS.map(function (o) { return [o[1], function (api) { toToday(api); api.act({ type: 'scr', screen: 'today', a: { type: 'setReview', key: o[0] } }); }]; }),
      [['5 proposals', function (api) { api.act({ type: 'scr', screen: 'today', a: { type: 'seedMany' } }); }]]));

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
