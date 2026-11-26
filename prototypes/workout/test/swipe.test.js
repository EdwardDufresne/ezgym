// Swipe helper: real touch sequences (CDP Input.dispatchTouchEvent) at 411x964 and 480x565, plus a mouse drag.
const { chromium } = require('playwright');
(async () => {
  const S = process.argv[2], b = await chromium.launch(); let bad = 0;
  const ok = (c, m) => { console.log((c ? '  ok  ' : '  FAIL ') + m); if (!c) bad++; };
  for (const [vw, vh, tag] of [[411, 964, 'o'], [480, 565, 'c']]) {
    console.log(tag);
    const ctx = await b.newContext({ viewport: { width: vw, height: vh }, hasTouch: true, isMobile: true });
    const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto('file://' + S + '/dist/workout-session.html?at=cards'); await p.waitForTimeout(300);
    const cdp = await ctx.newCDPSession(p), T = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
    const info = () => p.evaluate(() => { const t = document.querySelector('.deck .track'); return { x: parseFloat(t.dataset.x), now: new DOMMatrix(getComputedStyle(t).transform).m41, view: document.querySelector('.deck') ? 'cards' : 'other' }; });
    const view = () => p.evaluate(() => (document.querySelector('.deck') ? 'cards' : document.querySelector('.ez-ring') ? 'ring' : 'other'));
    const step = tag === 'o' ? 335 : 358, left = tag === 'o' ? 44 : 66;
    const focus = async () => Math.round((left - (await info()).x) / step);
    const dk = await p.$eval('.deck', e => { const r = e.getBoundingClientRect(); return { y: r.top + 90, w: r.width }; });
    const Y = dk.y;
    // drag(x0, dx, n, gap ms, hold ms before release, release?)
    async function drag(x0, dx, n, gap, hold, y = Y, release = true) {
      await T('touchStart', [{ x: x0, y }]);
      for (let i = 1; i <= n; i++) { await T('touchMove', [{ x: x0 + dx * i / n, y }]); await p.waitForTimeout(gap); }
      if (hold) await p.waitForTimeout(hold);
      if (release) { await T('touchEnd', []); await p.waitForTimeout(450); }
    }
    const cx = vw / 2;
    // 1. partial drag snaps back (and follows 1:1 mid-drag)
    await drag(cx, -60, 6, 30, 200, Y, false);
    let i = await info(); ok(Math.abs(i.now - (i.x - 60)) < 3, tag + ' track follows the finger 1:1 mid-drag (' + i.now + ' vs ' + (i.x - 60) + ')');
    await p.screenshot({ path: S + '/shots/swipe-' + tag + '-deck-middrag.png' });
    await T('touchEnd', []); await p.waitForTimeout(450); i = await info();
    ok(await focus() === 0 && Math.abs(i.now - i.x) < 1 && await view() === 'cards', tag + ' partial drag snaps back to card 0');
    // 2. flick commits (short but fast)
    await drag(cx, -70, 3, 5, 0); ok(await focus() === 1, tag + ' short fast flick commits to card 1 (focus ' + await focus() + ')');
    // 3. slow drag past 30% commits
    await drag(cx + 100, -Math.round(step * 0.4), 8, 40, 250); ok(await focus() === 2, tag + ' slow drag past 30% commits to card 2');
    // swipe back with a right flick
    await drag(cx - 80, 80, 3, 5, 0); ok(await focus() === 1, tag + ' right flick goes back');
    // slow drag just under 30% does not commit
    await drag(cx, -Math.round(step * 0.22), 8, 40, 250); ok(await focus() === 1, tag + ' slow drag under 30% snaps back');
    // 4. edges rubber-band: card 0, drag right
    await drag(cx - 80, 80, 3, 5, 0); ok(await focus() === 0, tag + ' back at card 0');
    await drag(cx - 100, 200, 8, 30, 150, Y, false); i = await info();
    const moved = i.now - i.x; ok(moved > 10 && moved < 100, tag + ' first card rubber-bands (200 px drag moved ' + Math.round(moved) + ' px)');
    await T('touchEnd', []); await p.waitForTimeout(450); i = await info(); ok(await focus() === 0 && Math.abs(i.now - i.x) < 1, tag + ' first card snaps back after rubber-band');
    // last card (add accessory) rubber-bands the other way: walk to the end with flicks
    for (let k = 0; k < 6; k++) await drag(cx, -80, 3, 5, 0);
    const last = await focus(); ok(last === 3, tag + ' reaches the last card (' + last + ') and stops');
    await drag(cx + 100, -200, 8, 30, 150, Y, false); i = await info(); ok(i.now - i.x < -10 && i.now - i.x > -100, tag + ' last card rubber-bands');
    await T('touchEnd', []); await p.waitForTimeout(450); ok(await focus() === 3, tag + ' last card stays put');
    for (let k = 0; k < 6; k++) await drag(cx, 80, 3, 5, 0);
    ok(await focus() === 0, tag + ' back at 0');
    // 5. a tap still opens the focused card; a drag that ends on a card does not
    await drag(cx, 45, 5, 30, 100); ok(await view() === 'cards', tag + ' touch drag ending on the card does not open it');
    await p.waitForTimeout(700); await p.mouse.move(cx, Y); await p.mouse.down(); await p.mouse.move(cx + 40, Y, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(450);
    ok(await view() === 'cards' && await focus() === 0, tag + ' mouse drag then release does not tap-open the card (view ' + await view() + ')');
    // mouse drag past 30% commits (desktop)
    await p.mouse.move(cx + 120, Y); await p.mouse.down(); await p.mouse.move(cx - 60, Y, { steps: 8 }); await p.mouse.up(); await p.waitForTimeout(450);
    ok(await focus() === 1, tag + ' mouse drag commits');
    await drag(cx - 80, 80, 3, 5, 0);
    // 6. vertical drag does not switch cards
    await T('touchStart', [{ x: cx, y: Y }]); for (let k = 1; k <= 6; k++) { await T('touchMove', [{ x: cx + 4, y: Y + 20 * k }]); await p.waitForTimeout(20); }
    i = await info(); ok(Math.abs(i.now - i.x) < 1, tag + ' vertical drag leaves the track alone'); await T('touchEnd', []); await p.waitForTimeout(450);
    ok(await focus() === 0 && await view() === 'cards', tag + ' vertical drag does not switch');
    // 7. tap opens the ring; ring screen swipes
    await T('touchStart', [{ x: cx, y: Y }]); await T('touchEnd', []); await p.waitForTimeout(450);
    ok(await view() === 'ring', tag + ' a real tap on the centred card opens its ring');
    const lift = () => p.evaluate(() => (document.querySelector('.heading') || {}).textContent || document.getElementById('app').innerText.slice(0, 40));
    const ry = 150, rx0 = tag === 'o' ? cx + 100 : 290, before = await lift();
    await T('touchStart', [{ x: rx0, y: ry }]); for (let k = 1; k <= 5; k++) { await T('touchMove', [{ x: rx0 - 40 * k, y: ry }]); await p.waitForTimeout(25); }
    const mid = await p.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('[data-swipe="ring"] [data-swipe-track]')).transform).m41);
    ok(mid < -100, tag + ' ring content follows the finger (' + Math.round(mid) + ')');
    await p.screenshot({ path: S + '/shots/swipe-' + tag + '-ring-middrag.png' });
    await T('touchEnd', []); await p.waitForTimeout(500);
    const after = await lift(); ok(after !== before, tag + ' ring swipe left goes to the next lift (' + before + ' > ' + after + ')');
    // exclusion: a swipe that starts on the reps stepper does nothing
    const sp = await p.$eval('.ez-step', e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await T('touchStart', [{ x: sp.x, y: sp.y }]); await T('touchMove', [{ x: sp.x - 100, y: sp.y }]); await T('touchMove', [{ x: sp.x - 200, y: sp.y }]); await T('touchEnd', []); await p.waitForTimeout(450);
    ok(await lift() === after, tag + ' a swipe that starts on a stepper does not switch lifts');
    // ring first/last lift: swipe right from the first lift snaps back
    ok(errs.length === 0, tag + ' no page errors ' + errs.join('|'));
    await ctx.close();
  }
  await b.close(); console.log(bad ? 'FAILED ' + bad : 'assertions: all ok'); process.exit(bad ? 1 : 0);
})();
