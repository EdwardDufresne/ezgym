/* Today's review options (?review=list|deck|swipe|sheet|inline), both sizes: accept, keep, swipe, back, targets, no overflow.
   Also writes shots/review-<key>-<o|c>-<n>.png (n = number of proposals, 2 or 5) plus -open shots for the opened review screen. */
const { chromium } = require('playwright');
const assert = require('assert');
const KEYS = ['list', 'deck', 'swipe', 'sheet', 'inline'];
(async () => {
  const b = await chromium.launch(); const S = process.argv[2]; const log = [];
  for (const [w, h, tag] of [[411, 964, 'o'], [480, 565, 'c']]) {
    const cover = tag === 'c';
    for (const key of KEYS) {
      const p = await b.newPage({ viewport: { width: w, height: h }, hasTouch: true }); const errs = [];
      p.on('pageerror', e => errs.push(e.message));
      const cdp = await p.context().newCDPSession(p);
      const load = async (many) => { await p.goto('file://' + S + '/dist/workout-session.html?at=today&review=' + key + (many ? '&props=many' : '')); await p.waitForTimeout(250); };
      const wait = ms => p.waitForTimeout(ms || 350);
      const txt = () => p.evaluate(() => document.getElementById('app').textContent);
      const tap = async sel => { await p.click(sel); await wait(); };
      const shot = n => p.screenshot({ path: `${S}/shots/review-${key}-${tag}-${n}.png` });
      const swipe = async (sel, dx, dy) => {
        const r = await p.$eval(sel, e => { const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + Math.min(b.height / 2, 60) }; });
        const pt = (x, y) => [{ x, y }];
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(r.x, r.y) });
        for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(r.x + dx * i / 10, r.y + dy * i / 10) });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await wait(500);
      };
      // nothing may sit below 337 on the cover Today (tab bar 337-409); the opened review screens stay inside 409
      const lowest = () => p.evaluate(() => { let m = 0; document.querySelectorAll('#app *').forEach(e => { if (e.closest('.ez-tabbar') || e.closest('.band') || e.closest('[hidden]')) return; const r = e.getBoundingClientRect(); if (r.width && r.height && e.children.length === 0) m = Math.max(m, r.bottom); }); return m; });
      const minTarget = sel => p.$$eval(sel, es => Math.min.apply(null, es.map(e => { const r = (e.querySelector('.ez-btn') || e).getBoundingClientRect(); return Math.min(r.width, r.height); })));
      const noXScroll = () => p.evaluate(() => { const a = document.getElementById('app'); return a.scrollWidth <= a.clientWidth + 1; });
      const open = async n => { if (cover && key !== 'inline') await tap('[data-s="review"]'); else if (key === 'sheet') await tap('[data-s="review"]'); await shot(n + '-open'); };
      const lb = tag + '/' + key + ': ';
      const TARGET = cover ? 72 : 48;

      /* ---- 2 proposals: screenshots, then the option's own interactions ---- */
      await load(false); await shot(2); assert(await noXScroll(), lb + 'x overflow');
      if (cover) assert((await lowest()) <= 337, lb + 'cover Today content below the tab bar: ' + await lowest());
      let t = await txt();
      if (key === 'list') {
        assert(/To review|Review 2/.test(t));
        if (cover) { await tap('[data-s="review"]'); await shot('2-open'); assert((await lowest()) <= 409); }
        await tap('[data-s="accept"]'); await tap('[data-s="keep"]'); assert(!/Face pull/.test(await txt()), lb + 'both gone');
      } else if (key === 'deck') {
        if (cover) { assert(/2 changes to review/.test(t)); await open(2); }
        t = await txt(); assert(/1 of 2/.test(t), lb + 'counter');
        if (cover) assert((await lowest()) <= 409, lb + 'open screen below the camera band');
        await swipe('[data-sw="deck"]', -200, 4); assert(/2 of 2/.test(await txt()), lb + 'swipe left -> 2 of 2'); await shot('2-second');
        await swipe('[data-sw="deck"]', -200, 4); assert(/2 of 2/.test(await txt()), lb + 'no card past the last');
        await swipe('[data-sw="deck"]', 200, 4); assert(/1 of 2/.test(await txt()), lb + 'swipe right -> 1 of 2');
        await swipe('[data-sw="deck"]', 20, 4); assert(/1 of 2/.test(await txt()), lb + 'small drag snaps back');
        await swipe('[data-sw="deck"]', 4, 200); assert(/1 of 2/.test(await txt()), lb + 'vertical drag does not change card');
        assert((await minTarget('div[data-s="accept"],div[data-s="keep"]')) >= TARGET, lb + 'targets');
        await tap('[data-s="accept"]'); t = await txt(); assert(!/Squat work rest/.test(t) && /1 of 1/.test(t), lb + 'accepted first, one left');
        await tap('[data-s="keep"]'); t = await txt(); assert(!/Face pull|of 1/.test(t), lb + 'kept second, none left');
      } else if (key === 'swipe') {
        if (cover) { assert(/2 changes to review/.test(t)); await open(2); }
        assert(/2 left/.test(await txt()), lb + 'two left');
        if (cover) assert((await lowest()) <= 409, lb + 'open screen below the camera band');
        await swipe('[data-sw="swipe"]', 4, 200); assert(/2 left/.test(await txt()), lb + 'vertical drag leaves the card');
        await swipe('[data-sw="swipe"]', 20, 4); assert(/2 left/.test(await txt()), lb + 'small drag snaps back');
        await swipe('[data-sw="swipe"]', 220, 4); assert(/1 left/.test(await txt()), lb + 'swipe right accepts');
        await p.evaluate(() => { document.querySelector('[data-s="keep"]'); });
        assert((await minTarget('div[data-s="accept"],div[data-s="keep"]')) >= TARGET, lb + 'targets');
        await swipe('[data-sw="swipe"]', -220, 4); t = await txt(); assert(!/left|Face pull/.test(t), lb + 'swipe left keeps, none left');
      } else if (key === 'sheet') {
        assert(/2 changes to review/.test(t) && !/Face pull/.test(t), lb + 'quiet summary row only');
        await open(2); t = await txt(); assert(/Squat work rest/.test(t) && /Face pull/.test(t) && /Accept all/.test(t), lb + 'sheet rows');
        if (cover) assert((await lowest()) <= 409);
        assert((await minTarget('div[data-s="accept"],div[data-s="keep"],[data-s="acceptAll"]')) >= TARGET, lb + 'targets');
        await p.evaluate(() => window.dispatchEvent(new PopStateEvent('popstate'))); await wait(); t = await txt(); assert(/2 changes to review/.test(t) && !/Accept all/.test(t), lb + 'Android back closes the sheet: ' + t.slice(0, 200));
        await open(2); await tap('[data-s="accept"]'); t = await txt(); assert(!/Squat work rest/.test(t) && /Face pull/.test(t), lb + 'accept row');
        await tap('[data-s="keep"]'); t = await txt(); assert(!/to review|Accept all/.test(t), lb + 'keep row, sheet closes when empty');
      } else if (key === 'inline') {
        assert(/Before you start/.test(t), lb + 'inline label');
        if (cover) assert(/\+ 1 more/.test(t), lb + 'cover shows one row');
        assert((await minTarget('div[data-s="accept"],div[data-s="keep"]')) >= TARGET, lb + 'targets');
        await swipe('[data-sw="row"]', 4, 120); assert(/2 left/.test(await txt()), lb + 'vertical drag on a row does nothing');
        await swipe('[data-sw="row"]', 300, 4); assert(/1 left/.test(await txt()) || !/Squat work rest/.test(await txt()), lb + 'row swipe right accepts');
        await swipe('[data-sw="row"]', -300, 4); assert(!/Before you start/.test(await txt()), lb + 'row swipe left keeps, none left');
      }
      // the swipe accepted the squat rest (3:30 -> 4:00): the rest stepper in Settings shows it
      if (key !== 'list') { await tap('[data-go="settings"]'); assert(/4:00/.test(await txt()), lb + 'accepted rest target applied (Settings shows 4:00)'); }

      /* ---- 5 proposals ---- */
      await load(true); await shot(5); assert(await noXScroll(), lb + 'x overflow with 5');
      if (cover) assert((await lowest()) <= 337, lb + 'cover Today (5) below the tab bar: ' + await lowest());
      if (key !== 'list' && key !== 'inline') { if (cover || key === 'sheet') await open(5); }
      if (key === 'sheet') {
        const sc = await p.evaluate(() => { const k = document.querySelector('[data-keep-scroll]'); return k.scrollHeight > k.clientHeight; });
        log.push(lb + '5 rows scroll in sheet: ' + sc);
        await tap('[data-s="acceptAll"]'); t = await txt(); assert(!/to review|Accept all/.test(t), lb + 'accept all clears everything');
        await tap('[data-go="settings"]'); assert(/4:00/.test(await txt()), lb + 'accept all applied rest');
      }
      if (key === 'deck') { await swipe('[data-sw="deck"]', -200, 4); await swipe('[data-sw="deck"]', -200, 4); assert(/3 of 5/.test(await txt())); await shot('5-third'); }
      if (key === 'inline' && !cover) { assert(/Show 2 more/.test(await txt()), lb + 'show more'); await tap('[data-s="more"]'); await shot('5-more'); assert(await p.$$eval('[data-sw="row"]', e => e.length) === 5); }
      if (key === 'list' && cover) { await tap('[data-s="review"]'); await shot('5-open'); assert((await lowest()) <= 409); }
      log.push(lb + 'ok');
      assert(!errs.length, lb + errs.join(' | '));
      await p.close();
    }
  }
  console.log(log.join('\n') + '\nerrors: none');
  await b.close();
})();
