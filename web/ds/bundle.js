/* @ds-bundle: {"format":4,"namespace":"EZ","components":[{"name":"Button"},{"name":"IconButton"},{"name":"Stepper"},{"name":"Chip"},{"name":"Toggle"},{"name":"EmptyState"},{"name":"SetRing"},{"name":"LiftCard"},{"name":"TimerDisplay"},{"name":"HalfBar"},{"name":"PlateList"},{"name":"PowerBlock"},{"name":"TabBar"},{"name":"ListRow"},{"name":"ProposalCard"},{"name":"Timeline"},{"name":"BottomSheet"},{"name":"Dialog"},{"name":"Toast"},{"name":"CoverBand"}]} */
/* ezgym components. Plain ES5-safe script, no framework: every component is a function
   that takes a props object and returns an HTML string. Mount with el.innerHTML = EZ.Button({...}).
   Styling lives in bundle.css (ez- prefix); every colour, size and radius comes from tokens.css. */
(function () {
  'use strict';
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var cls = function () { return Array.prototype.filter.call(arguments, Boolean).join(' '); };
  var fmtW = function (w) { return (Math.round(w * 100) / 100).toString(); };

  /* ---------- Icons: one outline set, 24 grid, 2px stroke, round caps and joins ---------- */
  var ICONS = {
    check: '<path d="M4.5 12.5l5 5 10-11"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    next: '<path d="M9 5l7 7-7 7"/>',
    pause: '<path d="M9 5v14M15 5v14"/>',
    play: '<path d="M7 4.5v15l12-7.5z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    skip: '<path d="M5 5l9 7-9 7z"/><path d="M18 5v14"/>',
    'skip-all': '<path d="M2.5 6l7 6-7 6z"/><path d="M10.5 6l7 6-7 6z"/><path d="M21 5v14"/>',
    swap: '<path d="M4 8h15M15 4l4 4-4 4"/><path d="M20 16H5M9 12l-4 4 4 4"/>',
    sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    print: '<path d="M7 9V4h10v5M7 17H4.5V10h15v7H17"/><rect x="7" y="14" width="10" height="6" rx="1"/>',
    star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.8z"/>',
    trash: '<path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 11v5M14 11v5"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 010 12h-3"/>',
    today: '<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/><circle cx="12" cy="15" r="1.6"/>',
    history: '<path d="M3.5 12a8.5 8.5 0 102.5-6"/><path d="M3 3.5v4h4"/><path d="M12 7.5V12l3 2"/>',
    program: '<rect x="3.5" y="4" width="17" height="4.5" rx="1.5"/><rect x="3.5" y="10" width="11" height="4.5" rx="1.5"/><rect x="3.5" y="16" width="14" height="4.5" rx="1.5"/>',
    more: '<circle cx="5.5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="18.5" cy="12" r="1.2"/>',
    minus: '<path d="M5 12h14"/>',
    timer: '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l2.5 1.5M9.5 2.5h5"/>'
  };
  function icon(name, size) {
    var s = size || 24;
    return '<svg class="ez-icon" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';
  }

  /* ---------- Button ---------- */
  function Button(p) {
    p = p || {};
    var v = p.variant || 'secondary';
    return '<button type="button" class="' + cls('ez-btn', 'ez-btn--' + v, p.size && 'ez-btn--' + p.size, p.block && 'ez-btn--block') + '"' + (p.disabled ? ' disabled' : '') + '>' +
      (p.icon ? icon(p.icon, p.size === 'cover' ? 32 : 24) : '') + (p.label ? '<span>' + esc(p.label) + '</span>' : '') + '</button>';
  }

  /* ---------- IconButton: an icon with its label always visible ---------- */
  function IconButton(p) {
    p = p || {};
    return '<button type="button" class="' + cls('ez-ibtn', p.size && 'ez-ibtn--' + p.size, p.active && 'is-active', p.tone && 'ez-ibtn--' + p.tone) + '" aria-label="' + esc(p.label) + '">' +
      '<span class="ez-ibtn__disc">' + icon(p.icon, p.size === 'cover' ? 30 : 24) + '</span>' + (p.hideLabel ? '' : '<span class="ez-ibtn__lbl">' + esc(p.label) + '</span>') + '</button>';
  }

  /* ---------- Stepper: − value + ---------- */
  function Stepper(p) {
    p = p || {};
    var kind = p.kind || 'weight';
    var state = '';
    var valHtml = esc(p.value);
    var sub = p.unit ? '<span class="ez-step__unit">' + esc(p.unit) + '</span>' : '';
    if (kind === 'amrap') {
      var v = p.value, min = p.min;
      if (v == null || v === min) { state = 'is-amrap'; valHtml = esc(min) + '<span class="ez-step__plus">+</span>'; }
      else if (v > min) { state = 'is-amrap is-over'; valHtml = esc(v); }
      else { state = 'is-missed'; valHtml = esc(v); }
      sub = state === 'is-missed' ? '<span class="ez-step__target">missed · min ' + esc(min) + '</span>'
        : '<span class="ez-step__target">' + (p.target ? 'beat ' + esc(p.target) : 'reps') + '</span>';
    }
    return '<div class="' + cls('ez-step', 'ez-step--' + kind, state, p.size && 'ez-step--' + p.size) + '" role="group" aria-label="' + esc(p.label || kind) + '">' +
      '<button type="button" class="ez-step__btn" aria-label="Decrease' + (p.step ? ' by ' + esc(p.step) : '') + '">' + icon('minus', 28) + '</button>' +
      '<div class="ez-step__val"><span class="ez-num ' + (p.size === 'compact' ? 'num-md' : kind === 'weight' ? 'num-hero' : 'num-lg') + '">' + valHtml + '</span>' + sub + '</div>' +
      '<button type="button" class="ez-step__btn" aria-label="Increase' + (p.step ? ' by ' + esc(p.step) : '') + '">' + icon('plus', 28) + '</button></div>';
  }

  /* ---------- Chip ---------- */
  function Chip(p) {
    p = p || {};
    return '<span class="' + cls('ez-chip', p.tone && 'ez-chip--' + p.tone, p.selected && 'is-selected', p.tap && 'ez-chip--tap') + '">' + (p.icon ? icon(p.icon, 16) : '') + esc(p.label) + '</span>';
  }

  /* ---------- Toggle: the one on/off switch. On = surface-3 with ink "On" and a green dot, off = outline. Chalk stays for the one primary button. ---------- */
  function Toggle(p) {
    p = p || {};
    return '<button type="button" role="switch" aria-checked="' + (p.on ? 'true' : 'false') + '"' + (p.label ? ' aria-label="' + esc(p.label) + '"' : '') + ' class="' + cls('ez-toggle', p.on && 'is-on', p.size && 'ez-toggle--' + p.size) + '">' +
      (p.on ? '<span class="ez-toggle__dot"></span>' : '') + (p.on ? 'On' : 'Off') + '</button>';
  }

  /* ---------- EmptyState: nothing to show yet, or it has not loaded. A card with an outline icon, a heading and one sentence. ---------- */
  function EmptyState(p) {
    p = p || {};
    return '<div class="' + cls('ez-empty', p.size && 'ez-empty--' + p.size) + '"' + (p.attrs ? ' ' + p.attrs : '') + '>' +
      (p.icon ? '<span class="ez-empty__icon">' + icon(p.icon, 28) + '</span>' : '') +
      '<h2 class="heading ez-empty__title">' + esc(p.title) + '</h2>' + (p.body ? '<p class="body ez-empty__body">' + esc(p.body) + '</p>' : '') + '</div>';
  }

  /* ---------- Set markers, shared by SetRing and LiftCard ---------- */
  // kinds: bar, warmup, work, amrap, fsl, partner, aux. states: todo, current, done, skipped, missed
  function marker(s, x, y, scale) {
    x = +x; y = +y;
    var k = s.kind, st = s.state || 'todo', k2 = scale || 1, out = '';
    var c = 'ez-mk ez-mk--' + k + ' is-' + st;
    if (st === 'current') {
      var hr = (k === 'amrap' ? 20 : k === 'work' ? 17 : 15) * k2;
      out += '<circle class="ez-mk-halo" cx="' + x + '" cy="' + y + '" r="' + hr + '"/>';
    }
    if (k === 'bar' || k === 'warmup') {
      var r = (k === 'bar' ? 5 : 7) * k2;
      out += '<circle class="' + c + '" cx="' + x + '" cy="' + y + '" r="' + r + '"/>';
    } else if (k === 'work' || k === 'fsl') {
      out += '<circle class="' + c + '" cx="' + x + '" cy="' + y + '" r="' + ((k === 'work' ? 10.5 : 8.5) * k2) + '"/>';
    } else if (k === 'amrap') {
      var R = 15 * k2, ri = R * 0.45, pts = [];
      for (var i = 0; i < 10; i++) { var a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? ri : R; pts.push((x + rr * Math.cos(a)).toFixed(1) + ',' + (y + rr * Math.sin(a)).toFixed(1)); }
      out += '<polygon class="' + c + '" points="' + pts.join(' ') + '"/>';
    } else if (k === 'partner') {
      var h = 7 * k2;
      out += '<rect class="' + c + '" x="' + (x - h) + '" y="' + (y - h) + '" width="' + 2 * h + '" height="' + 2 * h + '" rx="' + 2.5 * k2 + '"/>';
    } else if (k === 'aux') {
      var d = 9 * k2;
      out += '<polygon class="' + c + '" points="' + x + ',' + (y - d) + ' ' + (x + d) + ',' + y + ' ' + x + ',' + (y + d) + ' ' + (x - d) + ',' + y + '"/>';
    }
    if (st === 'skipped') { var q = 9 * k2; out += '<line class="ez-mk-strike" x1="' + (x - q) + '" y1="' + (y + q) + '" x2="' + (x + q) + '" y2="' + (y - q) + '"/>'; }
    return out;
  }

  /* ---------- SetRing: the lift's sets as markers on a ring, clockwise from 12 o'clock ---------- */
  function SetRing(p) {
    p = p || {};
    var sets = p.sets || [], C = 180, R = 132, GAP = 26; // degrees left open at the top: the start/end gap
    var units = [], tot = 0, prevGroup = null;
    sets.forEach(function (s, i) {
      var u = 0;
      if (i > 0) { u = (s.kind === 'partner') ? 0.62 : 1; if (s.group !== prevGroup) u += 0.7; }
      tot += u; units.push(tot); prevGroup = s.group;
    });
    var span = 360 - GAP * 2, per = tot ? span / tot : 0, a0 = -90 + GAP;
    var ang = units.map(function (u) { return a0 + u * per; });
    var pt = function (deg, r) { var t = deg * Math.PI / 180; return [C + r * Math.cos(t), C + r * Math.sin(t)]; };
    var arc = function (d1, d2, r) {
      var p1 = pt(d1, r), p2 = pt(d2, r), large = (d2 - d1) > 180 ? 1 : 0;
      return 'M' + p1[0].toFixed(1) + ' ' + p1[1].toFixed(1) + ' A' + r + ' ' + r + ' 0 ' + large + ' 1 ' + p2[0].toFixed(1) + ' ' + p2[1].toFixed(1);
    };
    var noLab = p.labels === false; // card size: no curved group labels, viewBox cropped to the ring so the dots grow
    var svg = '<svg class="ez-ring__svg" viewBox="' + (noLab ? '24 24 312 312' : '0 0 360 360') + '" role="img" aria-label="' + esc(p.label || 'Sets') + '">';
    // track, with a start tick and an end tick either side of the top gap
    svg += '<path class="ez-ring-track" d="' + arc(-90 + GAP * 0.55, 270 - GAP * 0.55, R) + '"/>';
    var tk = function (deg) { var a = pt(deg, R - 12), b = pt(deg, R + 12); return '<line class="ez-ring-tick" x1="' + a[0].toFixed(1) + '" y1="' + a[1].toFixed(1) + '" x2="' + b[0].toFixed(1) + '" y2="' + b[1].toFixed(1) + '"/>'; };
    svg += tk(-90 + GAP * 0.55) + tk(270 - GAP * 0.55);
    // progress arc: from the start to the current set
    var cur = sets.map(function (s) { return s.state; }).indexOf('current');
    var lastDone = cur >= 0 ? cur : (sets.length && sets.every(function (s) { return s.state && s.state !== 'todo'; }) ? sets.length - 1 : -1);
    if (lastDone >= 0) svg += '<path class="ez-ring-progress" d="' + arc(-90 + GAP * 0.55, ang[lastDone], R) + '"/>';
    // FSL pairing: a short link along the ring between an FSL dot and its partner
    sets.forEach(function (s, i) {
      if (s.kind === 'partner' && i > 0 && sets[i - 1].kind === 'fsl') svg += '<path class="ez-ring-link' + (s.state === 'done' ? ' is-done' : '') + '" d="' + arc(ang[i - 1], ang[i], R) + '"/>';
    });
    // group labels on the outside of the ring, set on the curve
    var groups = [], g;
    sets.forEach(function (s, i) { if (!g || g.name !== s.group) { g = { name: s.group, i0: i, i1: i }; groups.push(g); } else g.i1 = i; });
    if (!noLab) groups.forEach(function (gr, gi) {
      if (!gr.name) return;
      var mid = (ang[gr.i0] + ang[gr.i1]) / 2, id = 'ezr' + (p.id || '') + gi, bottom = Math.sin(mid * Math.PI / 180) > 0.2;
      var d = bottom ? (function () { var r = R + 33, p1 = pt(mid + 60, r), p2 = pt(mid - 60, r); return 'M' + p1[0].toFixed(1) + ' ' + p1[1].toFixed(1) + ' A' + r + ' ' + r + ' 0 0 0 ' + p2[0].toFixed(1) + ' ' + p2[1].toFixed(1); })() : arc(mid - 60, mid + 60, R + 24);
      svg += '<path id="' + id + '" d="' + d + '" fill="none" stroke="none"/><text class="ez-ring-grp"><textPath href="#' + id + '" startOffset="50%" text-anchor="middle">' + esc(gr.name) + '</textPath></text>';
    });
    // each set is a tappable group: a transparent 22-unit hit circle under its marker, data-i = index in `sets`
    sets.forEach(function (s, i) { var q = pt(ang[i], R); svg += '<g class="ez-ring-set" data-i="' + i + '"><circle class="ez-ring-hit" cx="' + q[0].toFixed(1) + '" cy="' + q[1].toFixed(1) + '" r="22"/>' + marker(s, q[0].toFixed(1), q[1].toFixed(1)) + '</g>'; });
    svg += '</svg>';
    return '<div class="' + cls('ez-ring', p.size && 'ez-ring--' + p.size) + '">' + svg + (p.centre ? '<div class="ez-ring__centre">' + p.centre + '</div>' : '') + '</div>';
  }

  /* ---------- Set strip: the set structure as a skyline (used by LiftCard) ---------- */
  function setStrip(sets, top) {
    var x = 6, H = 62, base = 84, out = '', bars = [];
    sets.forEach(function (s, i) {
      if (i > 0) x += (s.kind === 'partner') ? 3 : (s.group !== sets[i - 1].group ? 14 : 6);
      var w = s.kind === 'partner' || s.kind === 'aux' ? 7 : (s.kind === 'bar' || s.kind === 'warmup' ? 10 : 13);
      var h = s.kind === 'partner' || s.kind === 'aux' ? 22 : Math.max(10, Math.round(H * (s.weight || top) / top));
      bars.push({ s: s, x: x, w: w, h: h }); x += w;
    });
    var W = x + 6;
    bars.forEach(function (b) {
      var st = b.s.state || 'todo';
      out += '<rect class="ez-bar ez-bar--' + b.s.kind + ' is-' + st + '" x="' + b.x + '" y="' + (base - b.h) + '" width="' + b.w + '" height="' + b.h + '" rx="2"/>';
      if (b.s.kind === 'amrap') {
        var cx = b.x + b.w / 2, cy = base - b.h - 11;
        out += marker({ kind: 'amrap', state: st === 'todo' ? 'todo' : 'done' }, cx.toFixed(1), cy, 0.5);
      }
      if (st === 'skipped') out += '<line class="ez-mk-strike" x1="' + (b.x - 1) + '" y1="' + base + '" x2="' + (b.x + b.w + 1) + '" y2="' + (base - b.h) + '"/>';
    });
    // FSL pair brackets under each fsl+partner
    bars.forEach(function (b, i) { if (b.s.kind === 'partner' && i > 0 && bars[i - 1].s.kind === 'fsl') out += '<path class="ez-strip-pair" d="M' + bars[i - 1].x + ' ' + (base + 5) + ' H' + (b.x + b.w) + '"/>'; });
    // progress line: done portion in ink
    var lastDone = -1; bars.forEach(function (b, i) { if (b.s.state && b.s.state !== 'todo' && b.s.state !== 'current') lastDone = i; });
    out = '<path class="ez-strip-track" d="M6 ' + (base + 11) + ' H' + (W - 6) + '"/>' + (lastDone >= 0 ? '<path class="ez-strip-prog" d="M6 ' + (base + 11) + ' H' + (bars[lastDone].x + bars[lastDone].w) + '"/>' : '') + out;
    return '<svg class="ez-strip" viewBox="0 0 ' + W + ' 100" preserveAspectRatio="xMinYMid meet" role="img" aria-label="Set structure">' + out + '</svg>';
  }

  /* ---------- LiftCard ---------- */
  function LiftCard(p) {
    p = p || {};
    if (p.kind === 'add') {
      return '<article class="ez-card ez-card--add"><span class="ez-card__addic">' + icon('plus', 36) + '</span><h3 class="title">Add accessory</h3><p class="meta">Pick from the slots this workout hasn\'t trained.</p></article>';
    }
    var sets = p.sets || [], done = sets.filter(function (s) { return s.state === 'done' || s.state === 'skipped' || s.state === 'missed'; }).length;
    var head = '<header class="ez-card__head"><h3 class="title">' + esc(p.name) + '</h3>' + (p.done ? '<span class="ez-card__done">' + icon('check', 22) + 'Done</span>' : '<span class="meta ez-card__count">' + done + ' / ' + sets.length + '</span>') + '</header>';
    var strip = '<div class="ez-card__strip">' + setStrip(sets, p.topWeight || 1) + '</div>';
    var legend = p.legend ? '<p class="caps ez-card__legend">' + esc(p.legend) + '</p>' : '';
    var facts = '<dl class="ez-card__facts">' +
      '<div><dt class="caps">Top set</dt><dd class="ez-num num-md' + (p.topAmrap ? ' is-amrap' : '') + '">' + esc(p.top) + (p.topAmrap ? icon('star', 20) : '') + '</dd></div>' +
      '<div><dt class="caps">' + (p.done ? 'Today' : 'Last time') + '</dt><dd class="ez-num num-md' + (p.resultTone ? ' is-' + p.resultTone : '') + '">' + esc(p.done ? p.result : p.last) + '</dd></div></dl>';
    return '<article class="' + cls('ez-card', p.done && 'is-done') + '">' + head + strip + legend + facts + '</article>';
  }

  /* ---------- TimerDisplay: count-up rest timer ---------- */
  function TimerDisplay(p) {
    p = p || {};
    var st = p.state || 'resting';
    var lead = st === 'paused' ? '<span class="ez-timer__state">' + icon('pause', 20) + 'Paused</span>' : '<span class="ez-timer__state caps">Rest</span>';
    return '<div class="' + cls('ez-timer', 'is-' + st, p.size && 'ez-timer--' + p.size) + '" role="timer">' + lead +
      '<span class="ez-num num-xl ez-timer__t">' + esc(p.elapsed) + '</span>' +
      '<span class="ez-timer__target meta">' + (st === 'over' ? 'target ' + esc(p.target) + ' · +' + esc(p.over) : '/ ' + esc(p.target)) + '</span></div>';
  }

  /* ---------- Plates ---------- */
  // d = diameter as a share of a bumper; t = thickness in inches; ink = label token
  var PLATES = {
    45: { d: 1, t: 3.0, fill: 'plate-45', ink: 'light' }, 35: { d: 1, t: 2.4, fill: 'plate-35', ink: 'dark' },
    25: { d: 1, t: 1.8, fill: 'plate-25', ink: 'light' }, 15: { d: 1, t: 1.4, fill: 'plate-15', ink: 'dark' },
    10: { d: 1, t: 1.0, fill: 'plate-10', ink: 'dark' }, 5: { d: 0.47, t: 0.62, fill: 'plate-5', ink: 'dark' },
    2.5: { d: 0.39, t: 0.48, fill: 'plate-2-5', ink: 'dark' }, 1.25: { d: 0.32, t: 0.38, fill: 'plate-1-25', ink: 'light' }
  };

  function PlateList(p) {
    p = p || {};
    var list = p.plates || [];
    if (!list.length && !p.remove && !p.add) return '<span class="ez-plates ez-plates--empty meta">' + esc(p.empty || 'Empty bar') + '</span>';
    var pill = function (w, mode) { var d = PLATES[w] || PLATES[5]; return '<span class="' + cls('ez-pp', 'ez-pp--' + d.fill, mode && 'is-' + mode) + '">' + (mode === 'add' ? '+' : mode === 'remove' ? '−' : '') + fmtW(w) + '</span>'; };
    var html = list.map(function (w) { return pill(w); }).join('<span class="ez-plates__dot" aria-hidden="true">·</span>');
    if (p.remove || p.add) {
      html = (p.remove || []).map(function (w) { return pill(w, 'remove'); }).join('') + (p.remove && p.remove.length && p.add && p.add.length ? '<span class="ez-plates__then">' + icon('next', 18) + '</span>' : '') + (p.add || []).map(function (w) { return pill(w, 'add'); }).join('');
    }
    return '<span class="' + cls('ez-plates', p.size && 'ez-plates--' + p.size) + '">' + html + (p.caption ? '<span class="ez-plates__cap meta">' + esc(p.caption) + '</span>' : '') + '</span>';
  }

  /* HalfBar: one sleeve, heaviest innermost, laid out for the box it is given.
     plates = the load (inner to outer); add = the new ones among them; remove = plates coming off (inner to outer as they sat),
     drawn past the sleeve tip, spaced so each has room for its own step number and label.
     width = the px width to fill (the SVG is drawn 1:1, so text stays at its real size).
     height = optional px budget for the whole SVG (step row + plates + label rows). The plates take what the rows leave;
     if that is too little the rows are cut back (fewer step and label lines, items nudged sideways) before the plates shrink further.
     fitTo = the heaviest load this lift will show, so plates keep one scale from set to set.
     Labels sit in a row under the plates and step numbers in a row over them, each pushed sideways or onto an extra line so nothing overlaps. */
  function HalfBar(p) {
    p = p || {};
    var plates = (p.plates || []).slice(), add = (p.add || []).slice(), remove = (p.remove || []).slice();
    var pulley = p.variant === 'pulley', W = Math.max(200, Math.round(p.width || 340)), pad = 8;
    var inches = function (list) { return list.reduce(function (a, w) { return a + (PLATES[w] || PLATES[5]).t; }, 0); };
    var base = pulley ? 28 : 34, x0 = pad + base;
    var GAP = 2, MIN_T = 7, BADGE = 24, LROW = 19, SROW = 24;
    // ghost zone: every plate coming off gets its own slot, wide enough for a step number, so numbers and labels stay apart
    var gslot = remove.length ? Math.max(22, Math.min(36, (W * 0.42 - 26) / remove.length)) : 0;
    var ghostW = remove.length ? 26 + remove.length * gslot : 0;
    var sleeveEnd = W - pad - ghostW, avail = sleeveEnd - x0 - 8;
    var fitIn = Math.max(inches(p.fitTo || []), inches(plates), 5);
    var K = Math.min(20, (avail - plates.length * GAP) / fitIn);
    var thick = function (w) { var d = PLATES[w] || PLATES[5]; return Math.max(MIN_T, d.t * K); };
    // the minimum thickness can push a long stack over: shrink K until it fits
    for (var guard = 0; guard < 12 && plates.reduce(function (a, w) { return a + thick(w) + GAP; }, 0) > avail; guard++) K *= 0.9;
    var steps = p.steps !== false && (remove.length || add.length);
    // first pass: where every plate sits (x only, independent of height)
    var items = [], labels = [], marks = [];
    var addLeft = add.slice(), isNew = {};
    for (var j = plates.length - 1; j >= 0 && addLeft.length; j--) { var k = addLeft.indexOf(plates[j]); if (k >= 0) { isNew[j] = true; addLeft.splice(k, 1); } }
    var x = x0;
    plates.forEach(function (w, i) {
      var t = thick(w), mode = isNew[i] ? 'add' : '';
      items.push({ w: w, x: x, t: t, mode: mode }); labels.push({ x: x + t / 2, text: fmtW(w), w: w, mode: mode });
      if (mode) marks.push({ x: x + t / 2, w: w, kind: 'add' });
      x += t + GAP;
    });
    if (remove.length) {
      var gx = sleeveEnd + 22, gItems = [], gLabels = [], gMarks = [];
      remove.forEach(function (w, i) {
        var t = thick(w), slot = Math.max(gslot, t + 4), sx = gx + (slot - t) / 2;
        var it = { w: w, x: sx, t: t, mode: 'remove' }; gItems.push(it);
        gLabels.push({ x: sx + t / 2, text: fmtW(w), w: w, mode: 'remove' });
        gMarks.push({ x: sx + t / 2, kind: 'remove', n: remove.length - i });
        gx += slot;
      });
      // a wide plate can grow its slot past the edge: squeeze the spacing back so everything stays inside
      var over = gx - (W - pad), sq = remove.length > 1 && over > 0 ? over / (remove.length - 1) : 0;
      gItems.forEach(function (it, i) { it.x -= sq * i; gLabels[i].x -= sq * i; gMarks[i].x -= sq * i; });
      items = items.concat(gItems); labels = labels.concat(gLabels); marks = marks.concat(gMarks);
    }
    marks.filter(function (m) { return m.kind === 'add'; }).sort(function (a, b) { return b.w - a.w; }).forEach(function (m, i) { m.n = remove.length + i + 1; });
    // lay out a row of items centred on their x, pushing right and wrapping to extra lines when they would overlap
    function rows(list, widthOf, maxRows) {
      var ends = [];
      list.slice().sort(function (a, b) { return a.x - b.x; }).forEach(function (it) {
        var w = widthOf(it), placed = false;
        for (var r = 0; r < maxRows && !placed; r++) {
          var left = it.x - w / 2, minLeft = ends[r] == null ? -1e9 : ends[r] + 3;
          if (left >= minLeft || r === maxRows - 1) { left = Math.max(left, minLeft); it.row = r; it.cx = Math.min(W - pad - w / 2, Math.max(pad + w / 2, left + w / 2)); ends[r] = it.cx + w / 2; placed = true; }
        }
      });
      return Math.max(1, ends.length);
    }
    var lw = function (l) { return l.text.length * 8 + 1; };
    var autoH = Math.round(Math.min(150, W * 0.36)), minH = 56, H, lrows, srows, topPad;
    var showLbl = p.labels !== false;   // false: no weight under each plate (the PlateList beside the graphic carries the numbers)
    var tries = p.height ? [[2, 3], [2, 2], [1, 2], [1, 1]] : [[2, 3]];
    for (var ti = 0; ti < tries.length; ti++) {
      srows = steps ? rows(marks, function () { return BADGE; }, tries[ti][0]) : 0;
      lrows = showLbl ? rows(labels, lw, tries[ti][1]) : 0;
      topPad = steps ? srows * SROW + 4 : 8;
      H = p.height ? Math.min(autoH, Math.round(p.height - topPad - 10 - lrows * LROW)) : autoH;
      if (H >= minH) break;
    }
    H = Math.max(36, H);
    var cy = topPad + H / 2, bottom = cy + H / 2, out = '';
    var shaftH = Math.max(8, H * 0.09), sleeveH = Math.max(12, H * 0.13);
    if (pulley) {
      out += '<rect class="hb-steel-dark" x="' + pad + '" y="' + (cy - H * 0.34) + '" width="' + (base - 4) + '" height="' + (H * 0.68) + '" rx="5"/><circle class="hb-hole" cx="' + (pad + base / 2 - 2) + '" cy="' + (cy - H * 0.22) + '" r="4.5"/>';
      out += '<rect class="hb-sleeve" x="' + (pad + base - 4) + '" y="' + (cy - sleeveH / 2) + '" width="' + (sleeveEnd - pad - base + 4) + '" height="' + sleeveH + '" rx="3"/>';
    } else {
      out += '<rect class="hb-sleeve" x="' + pad + '" y="' + (cy - shaftH / 2) + '" width="' + (base - 12) + '" height="' + shaftH + '"/>';
      out += '<rect class="hb-steel-dark" x="' + (pad + base - 12) + '" y="' + (cy - H * 0.15) + '" width="10" height="' + (H * 0.3) + '" rx="2"/>';
      out += '<rect class="hb-sleeve" x="' + (x0 - 2) + '" y="' + (cy - sleeveH / 2) + '" width="' + (sleeveEnd - x0 + 2) + '" height="' + sleeveH + '" rx="3"/>';
    }
    if (remove.length) out += '<path class="hb-off" d="M' + (sleeveEnd + 4) + ' ' + cy + ' h12 m-5 -5 l5 5 -5 5"/>';
    items.forEach(function (it) {
      var d = PLATES[it.w] || PLATES[5], h = H * d.d, y = cy - h / 2;
      // a bumper is a black disc; its weight shows as the colour of the lettering, so the side view carries a coloured band down the face
      var bump = d.d === 1, rx = d.d === 1 ? 3 : 2;
      out += '<rect class="' + cls('hb-fill', bump ? 'hb-body' : 'hb-' + d.fill, it.mode && 'is-' + it.mode) + '" x="' + it.x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + it.t.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="' + rx + '"/>';
      if (bump && it.mode !== 'remove') { var bw = Math.max(3, it.t * 0.4); out += '<rect class="hb-band hb-' + d.fill + '" x="' + (it.x + (it.t - bw) / 2).toFixed(1) + '" y="' + (y + h * 0.08).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + (h * 0.84).toFixed(1) + '" rx="1.5"/>'; }
    });
    (showLbl ? labels : []).forEach(function (l) {
      var y = bottom + 18 + l.row * LROW;
      if (Math.abs(l.cx - l.x) > 2 || l.row) out += '<path class="hb-lead" d="M' + l.x.toFixed(1) + ' ' + (bottom + 2) + ' L' + l.cx.toFixed(1) + ' ' + (y - 14) + '"/>';
      out += '<text class="' + cls('hb-lbl', l.w && PLATES[l.w] && PLATES[l.w].d === 1 && !l.mode && 'hb-lbl--' + PLATES[l.w].fill, l.mode && 'is-' + l.mode) + '" x="' + l.cx.toFixed(1) + '" y="' + y + '" text-anchor="middle">' + l.text + '</text>';
      if (l.mode === 'remove') out += '<line class="hb-strike" x1="' + (l.cx - lw(l) / 2 + 3).toFixed(1) + '" y1="' + (y - 5) + '" x2="' + (l.cx + lw(l) / 2 - 3).toFixed(1) + '" y2="' + (y - 5) + '"/>';
    });
    if (steps) marks.forEach(function (m) {
      var by = 13 + m.row * SROW;
      out += '<g class="hb-step hb-step--' + m.kind + '"><circle cx="' + m.cx.toFixed(1) + '" cy="' + by + '" r="11"/><text x="' + m.cx.toFixed(1) + '" y="' + by + '" text-anchor="middle" dominant-baseline="central">' + m.n + '</text></g>';
    });
    var Ht = Math.ceil(bottom + 10 + lrows * LROW);
    var total = (pulley ? 0 : (p.bar == null ? 45 : p.bar)) + 2 * plates.reduce(function (a, b) { return a + b; }, 0);
    return '<figure class="' + cls('ez-hb', pulley && 'ez-hb--pulley') + '"><svg viewBox="0 0 ' + W + ' ' + Ht + '" width="' + W + '" height="' + Ht + '" role="img" aria-label="' + esc((pulley ? 'Pulley' : 'Bar') + ' loaded to ' + fmtW(total) + ' lb, per side ' + (plates.join(', ') || 'empty')) + '">' + out + '</svg>' +
      (p.caption === false ? '' : '<figcaption class="meta">' + (pulley ? 'Pulley · no bar weight · ' : 'Per side · bar 45 · ') + '<b class="ez-num">' + fmtW(total) + ' lb</b></figcaption>') + '</figure>';
  }

  /* PowerBlock: one dumbbell seen from above, handle in the middle, its nested weight shells on both ends.
     The label colour code (from the handle sticker): handle alone 5; then 15 black, 25 white, 35 purple, 45 green,
     55 yellow, 65 blue, 75 red, 85 black; each adder adds 2.5 (up to 2). `max` is the heaviest the set goes to. */
  var PB = [null, 'pb-black', 'pb-white', 'pb-purple', 'pb-green', 'pb-yellow', 'pb-blue', 'pb-red', 'pb-black'];
  var PB_NAME = ['handle only', 'black', 'white', 'purple', 'green', 'yellow', 'blue', 'red', 'black'];
  function pbSplit(w) {
    var band = Math.max(0, Math.min(8, Math.floor((w - 5) / 10) + (w >= 15 ? 0 : 0)));
    if (w < 15) band = 0; else band = Math.min(8, Math.floor((w - 15) / 10) + 1);
    var base = band === 0 ? 5 : 15 + (band - 1) * 10, adders = Math.round((w - base) / 2.5);
    return { band: band, base: base, adders: Math.max(0, Math.min(2, adders)), exact: adders >= 0 && adders <= 2 && Math.abs(base + adders * 2.5 - w) < 1e-9 };
  }
  function PowerBlock(p) {
    p = p || {};
    var w = +p.weight || 5, max = p.max || 50, sp = pbSplit(w), layers = pbSplit(max).band, out = '';
    var cx = 110, cy = 62, lw = 9, gap = 2.5, h0 = 64;
    for (var i = 1; i <= layers; i++) {
      var on = i <= sp.band, h = h0 + i * 5, off = 22 + (i - 1) * (lw + gap);
      [-1, 1].forEach(function (side) {
        var x = side < 0 ? cx - off - lw : cx + off;
        out += '<rect class="' + cls('pb-layer', on ? 'pb-' + PB[i].slice(3) : 'is-off') + '" x="' + x.toFixed(1) + '" y="' + (cy - h / 2).toFixed(1) + '" width="' + lw + '" height="' + h + '" rx="2.5"/>';
      });
    }
    // handle and the two adder slots inside it
    // the grip, and under it the two tubes in the handle base that hold the 2.5 lb adder weights
    out += '<rect class="pb-handle" x="' + (cx - 20) + '" y="' + (cy - 14) + '" width="40" height="12" rx="6"/>';
    for (var a = 0; a < 2; a++) {
      var ty = cy + 4 + a * 10;
      out += '<rect class="pb-tube" x="' + (cx - 20) + '" y="' + ty + '" width="40" height="8" rx="4"/>';
      if (a < sp.adders) out += '<rect class="pb-adder" x="' + (cx - 17) + '" y="' + (ty + 1.5) + '" width="34" height="5" rx="2.5"/>';
    }
    // the pin, on the outermost shell in use
    if (sp.band > 0) { var px = cx + 22 + (sp.band - 1) * (lw + gap) + lw / 2; out += '<path class="pb-pin" d="M' + px.toFixed(1) + ' ' + (cy - (h0 + sp.band * 5) / 2 - 3) + ' l-6 -9 h12 z"/>'; }
    var label = (sp.band === 0 ? 'Handle only' : PB_NAME[sp.band].charAt(0).toUpperCase() + PB_NAME[sp.band].slice(1) + ' pin') + (sp.adders ? ' + ' + sp.adders + ' adder' + (sp.adders > 1 ? 's' : '') : ', no adders');
    var swatch = sp.band ? '<span class="pb-swatch pb-sw-' + PB[sp.band].slice(3) + '"></span>' : '';
    return '<figure class="ez-pb"><svg viewBox="0 0 220 112" role="img" aria-label="PowerBlock ' + fmtW(w) + ' lb: ' + esc(label) + '" style="width:calc(220px * var(--ez-pb-scale, 1))">' + out + '</svg>' +
      (p.caption === false ? '' : '<figcaption><span class="pb-cap">' + swatch + '<b>' + esc(label) + '</b></span><span class="meta">' + fmtW(w) + ' lb per hand' + (sp.exact ? '' : ' · not loadable, nearest ' + fmtW(sp.base + sp.adders * 2.5)) + '</span></figcaption>') + '</figure>';
  }

  /* ---------- TabBar ---------- */
  function TabBar(p) {
    p = p || {};
    var tabs = [['today', 'Today', 'today'], ['history', 'History', 'history'], ['program', 'Program', 'program']];
    return '<nav class="ez-tabbar" aria-label="Main">' + tabs.map(function (t) {
      var on = (p.active || 'today') === t[0];
      return '<button type="button" class="' + cls('ez-tab', on && 'is-active') + '"' + (on ? ' aria-current="page"' : '') + '>' + icon(t[2], 26) + '<span class="caps">' + t[1] + '</span></button>';
    }).join('') + '</nav>';
  }

  /* ---------- ListRow ---------- */
  function ListRow(p) {
    p = p || {};
    return '<button type="button" class="' + cls('ez-row', p.size && 'ez-row--' + p.size) + '">' +
      (p.lead ? '<span class="ez-row__lead">' + p.lead + '</span>' : '') +
      '<span class="ez-row__main"><span class="label">' + esc(p.title) + '</span>' + (p.meta ? '<span class="meta">' + esc(p.meta) + '</span>' : '') + '</span>' +
      (p.trail ? '<span class="ez-row__trail">' + p.trail + '</span>' : '') +
      (p.chevron === false ? '' : '<span class="ez-row__chev">' + icon('next', 22) + '</span>') + '</button>';
  }

  /* ---------- ProposalCard ---------- */
  function ProposalCard(p) {
    p = p || {};
    if (p.was != null) p.from = p.was;
    if (p.now != null) p.to = p.now;
    return '<article class="ez-prop"><p class="caps ez-prop__kind">' + esc(p.kind) + '</p>' +
      '<p class="ez-prop__change"><span class="label">' + esc(p.subject) + '</span><span class="ez-num num-lg ez-prop__from">' + esc(p.from) + '</span>' + icon('next', 26) + '<span class="ez-num num-lg">' + esc(p.to) + '</span></p>' +
      (p.reason ? '<p class="body ez-prop__why">' + esc(p.reason) + '</p>' : '') +
      '<div class="ez-prop__acts">' + Button({ label: 'Keep ' + p.from, variant: 'ghost' }) + Button({ label: 'Accept', variant: 'secondary', icon: 'check' }) + '</div></article>';
  }

  /* ---------- Timeline: blocks of the program ---------- */
  function Timeline(p) {
    p = p || {};
    return '<ol class="ez-tl">' + (p.blocks || []).map(function (b) {
      var st = b.state || 'future';
      var node = st === 'done' ? icon('check', 18) : '';
      return '<li class="' + cls('ez-tl__item', 'is-' + st) + '"><span class="ez-tl__node">' + node + '</span><div class="ez-tl__body">' +
        '<p class="label">' + esc(b.name) + '</p><p class="meta">' + esc(b.detail) + '</p>' +
        (st === 'current' ? '<p class="ez-tl__here caps">You are here · ' + esc(b.here) + '</p>' + (b.weeks ? '<span class="ez-tl__weeks">' + b.weeks.map(function (w) { return '<i class="is-' + w + '"></i>'; }).join('') + '</span>' : '') : '') +
        '</div>' + (b.trail ? '<span class="ez-tl__trail ez-num num-sm">' + esc(b.trail) + '</span>' : '') + '</li>';
    }).join('') + '</ol>';
  }

  /* ---------- BottomSheet ---------- */
  function BottomSheet(p) {
    p = p || {};
    return '<div class="ez-scrim"></div><section class="ez-sheet" role="dialog" aria-label="' + esc(p.title) + '"><span class="ez-sheet__grab" aria-hidden="true"></span>' +
      '<header class="ez-sheet__head"><h2 class="heading">' + esc(p.title) + '</h2>' + IconButton({ icon: 'close', label: 'Close', hideLabel: true }) + '</header>' +
      (p.meta ? '<p class="meta ez-sheet__meta">' + esc(p.meta) + '</p>' : '') + '<div class="ez-sheet__body">' + (p.body || '') + '</div></section>';
  }
  function Option(p) {
    return '<button type="button" class="' + cls('ez-opt', p.more && 'ez-opt--more') + '"><span class="ez-opt__main"><span class="label">' + esc(p.title) + '</span>' + (p.meta ? '<span class="meta">' + esc(p.meta) + '</span>' : '') + '</span>' + icon(p.icon || (p.more ? 'more' : 'swap'), 24) + '</button>';
  }

  /* ---------- Dialog ---------- */
  function Dialog(p) {
    p = p || {};
    return '<div class="ez-scrim"></div><section class="ez-dialog" role="alertdialog" aria-label="' + esc(p.title) + '"><h2 class="heading">' + esc(p.title) + '</h2><p class="body">' + esc(p.body) + '</p>' +
      '<div class="ez-dialog__acts">' + Button({ label: p.confirm || 'Confirm', variant: p.destructive ? 'destructive' : 'primary', icon: p.destructive ? 'trash' : null, block: true }) + Button({ label: p.cancel || 'Cancel', variant: 'secondary', block: true }) + '</div></section>';
  }

  /* ---------- Toast with undo ---------- */
  function Toast(p) {
    p = p || {};
    return '<div class="' + cls('ez-toast', p.size && 'ez-toast--' + p.size) + '" role="status"><span class="body">' + esc(p.text) + '</span>' + (p.action ? '<button type="button" class="ez-toast__act label">' + icon('undo', 20) + esc(p.action) + '</button>' : '') +
      (p.dismiss === false ? '' : '<button type="button" class="ez-toast__x" aria-label="Dismiss">' + icon('close', 20) + '</button>') +
      '<span class="ez-toast__time" style="--ez-left:' + (p.left == null ? 1 : p.left) + '"></span></div>';
  }

  /* ---------- CoverBand: the cover screen's camera band, as a faint overlay for mockups ---------- */
  function CoverBand(p) {
    p = p || {};
    return '<div class="ez-coverband" aria-hidden="true"><span class="ez-coverband__lens" style="left:265px;top:431px"></span><span class="ez-coverband__lens" style="left:368px;top:431px"></span>' +
      '<span class="ez-coverband__flash" style="left:222px;top:465px"></span>' + (p.zone === false ? '' : '<span class="ez-coverband__zone"></span>') + '<span class="ez-coverband__edge"></span></div>';
  }

  var EZ = { icon: icon, ICONS: ICONS, PLATES: PLATES, marker: marker, setStrip: setStrip, Option: Option,
    Button: Button, IconButton: IconButton, Stepper: Stepper, Chip: Chip, Toggle: Toggle, EmptyState: EmptyState, SetRing: SetRing, LiftCard: LiftCard, TimerDisplay: TimerDisplay,
    HalfBar: HalfBar, PlateList: PlateList, PowerBlock: PowerBlock, pbSplit: pbSplit, TabBar: TabBar, ListRow: ListRow, ProposalCard: ProposalCard, Timeline: Timeline,
    BottomSheet: BottomSheet, Dialog: Dialog, Toast: Toast, CoverBand: CoverBand };
  /* Sample data from the brief (Session A, Leader 1, week 1), for previews and mockups. */
  EZ.sample = {
    squat: function (cur) {
      var s = [
        { kind: 'bar', group: 'WARM-UP', weight: 45, reps: 5 }, { kind: 'warmup', group: 'WARM-UP', weight: 95, reps: 5 }, { kind: 'warmup', group: 'WARM-UP', weight: 115, reps: 5 }, { kind: 'warmup', group: 'WARM-UP', weight: 145, reps: 3 },
        { kind: 'work', group: 'WORK', weight: 155, reps: 5 }, { kind: 'work', group: 'WORK', weight: 180, reps: 5 }, { kind: 'amrap', group: 'WORK', weight: 205, reps: 5 }];
      for (var i = 0; i < 5; i++) { s.push({ kind: 'fsl', group: 'FSL · FACE PULL', weight: 155, reps: 5 }); s.push({ kind: 'partner', group: 'FSL · FACE PULL', weight: 0, reps: 12 }); }
      s.forEach(function (x, i) { x.state = i < cur ? 'done' : i === cur ? 'current' : 'todo'; });
      return s;
    }
  };
  /* React adapters for hosts that mount components by global (the Claude Design canvas). Pass props as
     attributes, or as one object in `opts` (the canvas reserves some attribute names, such as `from`).
     EZ.X.SetRing etc. render the same HTML inside a display:contents span (or a div when given a style). */
  EZ.X = {};
  ['Button', 'IconButton', 'Stepper', 'Chip', 'SetRing', 'LiftCard', 'TimerDisplay', 'HalfBar', 'PlateList', 'PowerBlock', 'TabBar', 'ListRow', 'ProposalCard', 'Timeline', 'BottomSheet', 'Dialog', 'Toast', 'CoverBand'].forEach(function (n) {
    EZ.X[n] = function (props) {
      var R = window.React, p = Object.assign({}, props.opts || {}, props), st = p.style; delete p.children; delete p.style; delete p.opts;
      return R.createElement(st ? 'div' : 'span', { className: 'ez-x', style: st || { display: 'contents' }, dangerouslySetInnerHTML: { __html: EZ[n](p) } });
    };
  });
  window.EZ = Object.assign(window.EZ || {}, EZ);
})();
