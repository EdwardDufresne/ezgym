const { chromium } = require('playwright');
const assert = require('assert');
(async () => { const b = await chromium.launch(); const S = process.argv[2];
for (const [w, h, tag] of [[411, 964, 'o'], [480, 565, 'c']]) {
  const p = await b.newPage({ viewport: { width: w, height: h }, hasTouch: true }); const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + S + '/dist/workout-session.html?at=program'); await p.waitForTimeout(300);
  const tap = async sel => { await p.click(sel); await p.waitForTimeout(300); };
  const say = async n => p.screenshot({ path: `${S}/shots/program-${tag}-${n}.png` });
  const txt = async () => p.evaluate(() => document.getElementById('app').innerText);
  const back = async () => { await p.evaluate(() => history.back()); await p.waitForTimeout(300); };
  // nothing of ours may sit in the cover camera band (y >= 409) except the band itself
  const bandCheck = async (what) => { if (tag !== 'c') return; const bad = await p.evaluate(() => [...document.querySelectorAll('#app button, #app li, #app .pg-scroll, #app header')].filter(e => { const r = e.getBoundingClientRect(); return r.height > 0 && !e.closest('.ez-tabbar') && (e.classList.contains('pg-scroll') || !e.closest('.pg-scroll')) && r.bottom > 409.5 && r.top < 565; }).length); assert.strictEqual(bad, 0, 'camera band clear: ' + what); };
  await say('01-root'); await bandCheck('root');
  let t = await txt(); assert(/Leader 1/.test(t) && /You are here/i.test(t) && /TM test/.test(t), 'timeline');
  if (tag === 'o') assert(/Squat/.test(t) && /starting tm/i.test(t));
  else { await tap('[data-s="cvView"]'); await say('02-maxes'); await bandCheck('maxes'); t = await txt(); assert(/240/.test(t) && /315/.test(t)); await back(); assert(/Program/.test(await txt()) && /Leader 1/.test(await txt())); }
  await tap('.ez-tl__item');
  t = await txt(); assert(/week 1|wk 1/i.test(t) && /next/i.test(t), 'block detail: ' + t); await say('03-block'); await bandCheck('block');
  assert(/205×5/.test(t) && /152\.5×5/.test(t), 'prescribed weights');
  await tap('[data-s="toggle"]'); t = await txt(); await say('04-expanded'); await bandCheck('expanded');
  assert(/155×5 · 180×5 · 205×5/.test(t) && /5×5 @ 155/.test(t) && /117\.5×5/.test(t), 'expanded sets');
  await back(); t = await txt(); assert(!/@ 155/.test(t) && /Leader 1/.test(t), 'back closes expansion');
  await back(); assert(/Leader 2/.test(await txt()), 'back pops to program');
  const items = await p.$$('.ez-tl__item'); await items[3].click(); await p.waitForTimeout(300);
  await p.evaluate(() => { const bs = [...document.querySelectorAll('[data-s="toggle"]')]; bs[bs.length - 2].click(); }); await p.waitForTimeout(300);
  t = await txt(); await say('05-anchor'); assert(/1\+/.test(t), 'anchor amrap'); await back(); await back();
  if (tag === 'o') await tap('[data-go="tmHistory"][data-arg="squat"]'); else { await tap('[data-s="cvView"]'); await tap('[data-go="tmHistory"][data-arg="squat"]'); }
  await say('06-tm1'); assert(/starting tm/i.test(await txt())); await bandCheck('tm1');
  // walkthrough bumps the squat TM twice
  await p.evaluate(() => document.getElementById('tab').click()); await p.waitForTimeout(200);
  await p.evaluate(() => [...document.querySelectorAll('#drawer [data-w]')].find(x => /TM history/.test(x.textContent)).click()); await p.waitForTimeout(100);
  for (const i of [0, 1, 2, 3]) { await p.evaluate(i => document.querySelectorAll('#drawer [data-st]')[i].click(), i); await p.waitForTimeout(100); }
  await p.evaluate(() => document.getElementById('tab').click()); await p.waitForTimeout(200);
  t = await txt(); await say('07-tm3'); await bandCheck('tm3'); assert(/240 → 250 → 260/.test(t), 'chain: ' + t);
  console.log(tag, 'errors: ' + (errs.join(' | ') || 'none'));
  await p.close(); }
await b.close(); })();
