// The swap and add-accessory sheets. Data and rules live in logic/catalog.js; this only draws them.
import { esc, emptyCard } from './common.js';
import { listSlot, alternatives, tabOrder, trainedSlots, firstTab, slotOf, equipmentLabel, rackHolder } from '../logic/catalog.js';

const EZ = () => window.EZ;

export const newPick = (w, mode) => {
  const c = w.cards[w.focus], cur = mode === 'swap' ? c.steps[c.cur].name : null;
  return { mode, more: mode === 'add', tab: firstTab(w, w.catalog, mode, cur), current: cur };
};

function optHtml(o, mode) {
  if (o.off) return `<div class="pk-off" aria-disabled="true" data-off="${esc(o.name)}">${EZ().Option({ title: o.name, meta: `${o.slot} · ${o.off}`, icon: null })}</div>`;
  const bw = o.equipment === 'bodyweight';
  const meta = `${o.slot} · ${equipmentLabel(o)}${bw || !o.start_weight ? '' : ` · ${o.start_weight} lb${o.equipment === 'powerblock' ? ' / hand' : ''}`}${mode === 'add' ? ` · ${o.reps}–${o.reps_max || o.reps} reps` : ''}${o.recent ? ' · recent' : ''}`;
  return `<div data-a="${mode === 'add' ? 'pickAdd' : 'pickSwap'}" data-name="${esc(o.name)}">${EZ().Option({ title: o.name, meta, icon: mode === 'add' ? 'plus' : 'swap' })}</div>`;
}

export function renderPicker(app, cover) {
  const w = app.w, pk = app.pick, ctx = { catalog: w.catalog, rule: w.rule, recents: w.recents };
  const title = pk.mode === 'add' ? 'Add accessory' : 'Swap ' + pk.current;
  const holder = rackHolder(w, w.rule);
  let body, meta;
  if (!pk.more) {
    const alts = alternatives(w, ctx, pk.current), sl = slotOf(w.catalog, pk.current);
    meta = holder ? `No ${w.rule.equipment} while the ${holder} uses the rack` : `Best 3 for the ${sl ? sl.toLowerCase() : 'this'} slot`;
    body = alts.map((o) => optHtml(o, 'swap')).join('') + `<div data-a="pickMore">${EZ().Option({ title: 'More options', meta: 'All slots, recent first', more: true, icon: 'next' })}</div>`;
  } else {
    const order = tabOrder(w, w.catalog, pk.mode), tab = pk.tab || order[0], tr = trainedSlots(w, w.catalog);
    const rows = listSlot(w, ctx, pk.mode, tab, pk.current);
    meta = pk.mode === 'add' ? 'Slots not trained today come first' : 'Recent choices first';
    body = `<div class="pk-tabs">${order.map((s) => `<div data-a="pickTab" data-slot="${esc(s)}">${EZ().Chip({ label: s, tap: true, selected: s === tab, icon: pk.mode === 'add' && tr.has(s) ? 'check' : null })}</div>`).join('')}</div>` +
      `<div class="pk-list">${rows.length ? rows.map((o) => optHtml(o, pk.mode)).join('') : emptyCard('close', 'Nothing approved yet', `No approved options in ${tab}.`, { compact: true })}</div>`;
  }
  return `<div class="abs pk${pk.more ? ' pk-more' : ''}" style="inset:0;z-index:30${cover ? ';bottom:156px' : ''}">` +
    EZ().BottomSheet({ title, meta, body }).replace('<div class="ez-scrim"></div>', '<div class="ez-scrim" data-a="closeSheet"></div>').replace('<button type="button" class="ez-ibtn', '<button type="button" data-a="closeSheet" class="ez-ibtn') + '</div>';
}

/** Centre the selected slot tab after each render. */
export function afterPicker(root) {
  const t = root.querySelector('.pk-tabs .is-selected'), c = root.querySelector('.pk-tabs');
  if (t && c) c.scrollLeft = t.parentNode.offsetLeft - (c.clientWidth - t.offsetWidth) / 2;
}
