/* ===================================================================================
   Swipe: one reusable horizontal-swipe helper (touch + mouse), loaded right after _core.js.

   Markup:   <div data-swipe="deck">                          the area that listens (also sets touch-action: pan-y)
               <div data-swipe-track data-x="<base px>" style="transform:translateX(<base>px)"> ...cards... </div>
             </div>
   Script:   Swipe.attach(rootEl, { deck: {
               enabled: function () { return true; },          // optional, false = ignore (dialog open etc.)
               exclude: '.ez-step,.band',                      // optional selector: a drag starting inside is not a swipe
               index:   function () { return 2; },             // current card
               count:   function () { return 5; },             // number of cards (edges rubber-band)
               step:    function (container) { return 347; },  // px between card positions (card width + gap); default container width
               commit:  function (dir) { ... }                 // dir +1 = next (finger moved left), -1 = previous; change state + re-render
             } });
   Behaviour: the track follows the finger 1:1 (rubber-band resistance at the first/last card, at most one card per swipe);
   a flick (>0.4 px/ms) or a drag past 30% of one step commits, anything else snaps back with the design-system easing;
   the first 8 px lock the axis (vertical = the page scrolls, we step aside); the click that ends a drag is swallowed so a
   swipe never taps a card. Touch events (passive:false on move) because Android Chrome cancels pointer events for us;
   mouse drag for desktop. prefers-reduced-motion skips the animations. A commit animates the track to the next slot
   (translateX(base - dir*step)) and THEN calls commit(dir): the re-render lands on the same pixels.
   For Today's review/proposal cards: put data-swipe="review" on the wrapper, data-swipe-track on the row of cards,
   and add a "review" entry to the Swipe.attach call in body.html (next to deck/ring) whose commit(dir) dispatches your
   reduce action. Swipe.atEdge(i, n, dir) and Swipe.rubber(dx, limit) are exposed for reuse and tests.
   =================================================================================== */
var Swipe = (function () {
  var LOCK = 8, FLICK = 0.4, FRAC = 0.3, MS = 220;
  function reduced() { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } }
  function ease() { return getComputedStyle(document.documentElement).getPropertyValue('--ez-ease').trim() || 'cubic-bezier(.2,0,0,1)'; }
  function atEdge(i, n, dir) { return i + dir < 0 || i + dir >= n; }
  // resistance: starts at ~50% of the finger and flattens out towards `limit`
  function rubber(dx, limit) { var s = dx < 0 ? -1 : 1, a = Math.abs(dx); return s * limit * (1 - Math.exp(-a * 0.5 / limit)); }

  function attach(root, defs) {
    var g = null, swallow = 0, lastTouch = -1e9;
    function begin(e, x, y, mouse) {
      var el = e.target.closest ? e.target.closest('[data-swipe]') : null; g = null;
      if (!el || !root.contains(el)) return;
      var def = defs[el.dataset.swipe]; if (!def || (def.enabled && !def.enabled())) return;
      if (def.exclude && e.target.closest(def.exclude)) return;
      var tr = el.querySelector('[data-swipe-track]'); if (!tr) return;
      g = { el: el, def: def, tr: tr, x0: x, y0: y, dx: 0, state: 'wait', mouse: mouse, base: parseFloat(tr.dataset.x) || 0, pts: [[x, performance.now()]],
            step: (def.step ? def.step(el) : el.clientWidth) || el.clientWidth || 300, i: def.index ? def.index() : 0, n: def.count ? def.count() : 2 };
      el.style.touchAction = 'pan-y';
    }
    function move(e, x, y) {
      if (!g || g.state === 'y') return;
      var dx = x - g.x0, dy = y - g.y0;
      if (g.state === 'wait') {
        if (Math.abs(dx) < LOCK && Math.abs(dy) < LOCK) return;
        if (Math.abs(dx) > Math.abs(dy)) { g.state = 'x'; g.tr.style.transition = 'none'; } else { g.state = 'y'; return; }
      }
      if (e.cancelable) e.preventDefault();
      g.dx = dx; var now = performance.now(); g.pts.push([x, now]); while (g.pts.length > 2 && now - g.pts[0][1] > 120) g.pts.shift();
      var dir = dx < 0 ? 1 : -1, shown = Math.max(-g.step, Math.min(g.step, dx));
      if (atEdge(g.i, g.n, dir)) shown = rubber(shown, g.step * 0.35);
      else if (Math.abs(dx) > g.step) shown += (dx - shown) * 0.2;
      g.tr.style.transform = 'translateX(' + (g.base + shown) + 'px)';
    }
    function end(cancel) {
      if (!g) return; var s = g; g = null;
      if (s.state !== 'x') return;
      swallow = performance.now() + 350;   // the click that follows a drag is not a tap
      var dx = s.dx, p0 = s.pts[0], p1 = s.pts[s.pts.length - 1], dt = Math.max(1, p1[1] - p0[1]), v = (p1[0] - p0[0]) / dt;
      var dir = dx < 0 ? 1 : -1, ok = !cancel && !atEdge(s.i, s.n, dir) && (Math.abs(dx) > s.step * FRAC || (Math.abs(v) > FLICK && Math.abs(dx) > 16 && (v < 0) === (dx < 0)));
      var tr = s.tr, rm = reduced();
      if (ok) {
        var target = s.base - dir * s.step, done = false;
        var fin = function () { if (done) return; done = true; tr.removeEventListener('transitionend', fin); s.def.commit(dir); };
        if (rm) return fin();
        tr.style.transition = 'transform ' + MS + 'ms ' + ease(); tr.style.transform = 'translateX(' + target + 'px)';
        tr.addEventListener('transitionend', fin); setTimeout(fin, MS + 60);
      } else {
        if (rm) { tr.style.transition = 'none'; tr.style.transform = 'translateX(' + s.base + 'px)'; return; }
        tr.style.transition = 'transform ' + MS + 'ms ' + ease(); tr.style.transform = 'translateX(' + s.base + 'px)';
      }
    }
    root.addEventListener('touchstart', function (e) { lastTouch = performance.now(); if (e.touches.length > 1) { g = null; return; } var t = e.touches[0]; begin(e, t.clientX, t.clientY, false); }, { passive: true });
    root.addEventListener('touchmove', function (e) { if (g && !g.mouse) move(e, e.touches[0].clientX, e.touches[0].clientY); }, { passive: false });
    root.addEventListener('touchend', function () { lastTouch = performance.now(); if (g && !g.mouse) end(false); });
    root.addEventListener('touchcancel', function () { if (g && !g.mouse) end(true); });
    root.addEventListener('mousedown', function (e) { if (e.button !== 0 || performance.now() - lastTouch < 600) return; begin(e, e.clientX, e.clientY, true); });
    window.addEventListener('mousemove', function (e) { if (g && g.mouse) move(e, e.clientX, e.clientY); });
    window.addEventListener('mouseup', function () { if (g && g.mouse) end(false); });
    root.addEventListener('dragstart', function (e) { if (g) e.preventDefault(); });
    root.addEventListener('click', function (e) { if (performance.now() < swallow) { e.stopPropagation(); e.preventDefault(); swallow = 0; } }, true);
  }
  return { attach: attach, atEdge: atEdge, rubber: rubber };
})();
