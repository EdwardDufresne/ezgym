// Render the app icons (PNG) with Playwright from a tiny HTML page. Run: node web/tools/make_icons.cjs
// Chalk plate ring and "ez" on true black, in the design system's face. The maskable icon keeps everything inside the safe zone.
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const WEB = path.join(__dirname, '..');
const font = path.join(WEB, 'ds', 'fonts', 'Archivo-Variable-latin.woff2');

function html(size, maskable) {
  const k = maskable ? 0.64 : 0.86;   // plate diameter as a share of the icon
  const d = size * k, ring = d * 0.12;
  return `<style>@font-face{font-family:A;src:url(file://${font});font-weight:100 900}
html,body{margin:0;background:#000}
#i{width:${size}px;height:${size}px;background:#000;display:flex;align-items:center;justify-content:center}
#p{width:${d}px;height:${d}px;box-sizing:border-box;border:${ring}px solid #f2f0ea;border-radius:50%;display:flex;align-items:center;justify-content:center;
 font:800 ${d * 0.42}px/1 A;font-stretch:72%;font-variation-settings:'wdth' 72;color:#f2f0ea;letter-spacing:-0.02em}</style><div id=i><div id=p>ez</div></div>`;
}

(async () => {
  const b = await chromium.launch();
  const out = path.join(WEB, 'icons'); fs.mkdirSync(out, { recursive: true });
  for (const [name, size, maskable] of [['icon-192', 192, false], ['icon-512', 512, false], ['icon-maskable-512', 512, true]]) {
    const p = await b.newPage({ viewport: { width: size, height: size } });
    const tmp = path.join(require('os').tmpdir(), 'ezgym-icon.html'); fs.writeFileSync(tmp, html(size, maskable)); await p.goto('file://' + tmp);
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: path.join(out, name + '.png'), clip: { x: 0, y: 0, width: size, height: size } });
    await p.close();
  }
  await b.close();
  console.log('icons written to', out);
})();
