import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../ds/tokens.css', import.meta.url), 'utf8');
const tok = (n) => css.match(new RegExp(`--${n}:\\s*(#[0-9a-fA-F]{6})`))[1];
const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('README: ink, ink-2 and ink-3 all pass 4.5:1 on bg, surface-1 and surface-2', () => {
  for (const ink of ['ink', 'ink-2', 'ink-3']) for (const g of ['bg', 'surface-1', 'surface-2']) assert.ok(ratio(tok(ink), tok(g)) >= 4.5, `${ink} on ${g}: ${ratio(tok(ink), tok(g)).toFixed(2)}`);
});
test('History group labels do not fade ink-3 with opacity (that took it to 4.09:1)', () => {
  const app = readFileSync(new URL('../src/app.css', import.meta.url), 'utf8');
  assert.ok(!/\.hd-sub\s*\{[^}]*opacity/.test(app));
});
