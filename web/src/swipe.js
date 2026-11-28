// Horizontal swipe for the card deck and the ring screen (touch + mouse). Ported from the approved prototype.
// The decision rules are pure (`decide`, `rubber`, `atEdge`) and unit tested; `attach` wires them to the DOM.
//
// Markup: <div data-swipe="deck"> <div data-swipe-track data-x="<base px>" style="transform:translateX(<base>px)"> ... </div></div>
// The track follows the finger 1:1 (rubber band at the first/last card, at most one card per swipe); a flick (> 0.4 px/ms)
// or a drag past 30% of a step commits, anything else snaps back; the first 8 px lock the axis (vertical = the page
// scrolls); the click that ends a drag is swallowed. A commit animates to the next slot and THEN calls commit(dir)
// (dir +1 = next, finger moved left), so the re-render lands on the same pixels.
export const LOCK = 8, FLICK = 0.4, FRAC = 0.3, MS = 220;

export const atEdge = (i, n, dir) => i + dir < 0 || i + dir >= n;
/** Resistance that starts at about half the finger and flattens towards `limit`. */
export function rubber(dx, limit) { const s = dx < 0 ? -1 : 1, a = Math.abs(dx); return s * limit * (1 - Math.exp(-a * 0.5 / limit)); }

/** Commit or snap back? dx = total drag (px), v = velocity of the last 120 ms (px/ms, signed like dx). */
export function decide({ dx, v, step, i, n, cancel = false }) {
  const dir = dx < 0 ? 1 : -1;
  if (cancel || atEdge(i, n, dir)) return { commit: false, dir };
  const far = Math.abs(dx) > step * FRAC;
  const flick = Math.abs(v) > FLICK && Math.abs(dx) > 16 && (v < 0) === (dx < 0);
  return { commit: far || flick, dir };
}

const reduced = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
const ease = () => getComputedStyle(document.documentElement).getPropertyValue('--ez-ease').trim() || 'cubic-bezier(.2,0,0,1)';

export function attach(root, defs) {
  let g = null, swallow = 0, lastTouch = -1e9;
  function begin(e, x, y, mouse) {
    const el = e.target.closest ? e.target.closest('[data-swipe]') : null; g = null;
    if (!el || !root.contains(el)) return;
    const def = defs[el.dataset.swipe]; if (!def || (def.enabled && !def.enabled())) return;
    if (def.exclude && e.target.closest(def.exclude)) return;
    const tr = el.querySelector('[data-swipe-track]'); if (!tr) return;
    g = { el, def, tr, x0: x, y0: y, dx: 0, state: 'wait', mouse, base: parseFloat(tr.dataset.x) || 0, pts: [[x, performance.now()]],
      step: (def.step ? def.step(el) : el.clientWidth) || el.clientWidth || 300, i: def.index ? def.index() : 0, n: def.count ? def.count() : 2 };
    el.style.touchAction = 'pan-y';
  }
  function move(e, x, y) {
    if (!g || g.state === 'y') return;
    const dx = x - g.x0, dy = y - g.y0;
    if (g.state === 'wait') {
      if (Math.abs(dx) < LOCK && Math.abs(dy) < LOCK) return;
      if (Math.abs(dx) > Math.abs(dy)) { g.state = 'x'; g.tr.style.transition = 'none'; } else { g.state = 'y'; return; }
    }
    if (e.cancelable) e.preventDefault();
    g.dx = dx; const now = performance.now(); g.pts.push([x, now]); while (g.pts.length > 2 && now - g.pts[0][1] > 120) g.pts.shift();
    const dir = dx < 0 ? 1 : -1;
    let shown = Math.max(-g.step, Math.min(g.step, dx));
    if (atEdge(g.i, g.n, dir)) shown = rubber(shown, g.step * 0.35);
    else if (Math.abs(dx) > g.step) shown += (dx - shown) * 0.2;
    g.tr.style.transform = 'translateX(' + (g.base + shown) + 'px)';
  }
  function end(cancel) {
    if (!g) return; const s = g; g = null;
    if (s.state !== 'x') return;
    swallow = performance.now() + 350;
    const p0 = s.pts[0], p1 = s.pts[s.pts.length - 1], dt = Math.max(1, p1[1] - p0[1]), v = (p1[0] - p0[0]) / dt;
    const d = decide({ dx: s.dx, v, step: s.step, i: s.i, n: s.n, cancel });
    const tr = s.tr, rm = reduced();
    if (d.commit) {
      const target = s.base - d.dir * s.step; let done = false;
      const fin = () => { if (done) return; done = true; tr.removeEventListener('transitionend', fin); s.def.commit(d.dir, s.el); };
      if (rm) return fin();
      tr.style.transition = 'transform ' + MS + 'ms ' + ease(); tr.style.transform = 'translateX(' + target + 'px)';
      tr.addEventListener('transitionend', fin); setTimeout(fin, MS + 60);
    } else if (rm) { tr.style.transition = 'none'; tr.style.transform = 'translateX(' + s.base + 'px)'; }
    else { tr.style.transition = 'transform ' + MS + 'ms ' + ease(); tr.style.transform = 'translateX(' + s.base + 'px)'; }
  }
  root.addEventListener('touchstart', (e) => { lastTouch = performance.now(); if (e.touches.length > 1) { g = null; return; } const t = e.touches[0]; begin(e, t.clientX, t.clientY, false); }, { passive: true });
  root.addEventListener('touchmove', (e) => { if (g && !g.mouse) move(e, e.touches[0].clientX, e.touches[0].clientY); }, { passive: false });
  root.addEventListener('touchend', () => { lastTouch = performance.now(); if (g && !g.mouse) end(false); });
  root.addEventListener('touchcancel', () => { if (g && !g.mouse) end(true); });
  root.addEventListener('mousedown', (e) => { if (e.button !== 0 || performance.now() - lastTouch < 600) return; begin(e, e.clientX, e.clientY, true); });
  window.addEventListener('mousemove', (e) => { if (g && g.mouse) move(e, e.clientX, e.clientY); });
  window.addEventListener('mouseup', () => { if (g && g.mouse) end(false); });
  root.addEventListener('dragstart', (e) => { if (g) e.preventDefault(); });
  root.addEventListener('click', (e) => { if (performance.now() < swallow) { e.stopPropagation(); e.preventDefault(); swallow = 0; } }, true);
}
