// The accessory pickers (swap and add), as pure functions over the approved list the server ships in the
// next-session payload (`catalog`, `rack_rule`). Rules from Edward's grill decisions:
//  - the list is grouped by slot (Pull, Upper back, ...); swap shows the 3 best alternatives, then "More..." with every slot
//  - recents first, then the approved order; exercises already in today's workout cannot be picked again
//  - no pulley exercise while the rack is in use: while squat or overhead press is still to do, pulley moves are off
//    (listed in More with the reason, never offered as one of the 3 best)

export const SLOTS = ['Pull', 'Upper back', 'Shoulders', 'Push', 'Arms', 'Core', 'Legs'];
const RELATED = { Pull: ['Upper back', 'Shoulders'], 'Upper back': ['Pull', 'Shoulders'], Shoulders: ['Upper back', 'Push'], Push: ['Shoulders', 'Arms'], Arms: ['Push', 'Shoulders'], Core: ['Legs'], Legs: ['Core'] };

/** Names of every accessory in the workout right now (swaps included). */
export function usedNames(w) {
  const used = new Set();
  for (const c of w.cards) for (const s of c.steps) if (s.accessory && !s.aux) used.add(s.name);
  return used;
}

/** The main lift (squat or press) still holding the rack, as its lower-case name, or null. */
export function rackHolder(w, rule) {
  if (!rule) return null;
  const c = w.cards.find((x) => !x.accessory && rule.lifts.includes(x.key) && !x.done);
  return c ? c.name.toLowerCase() : null;
}

const find = (catalog, name) => catalog.find((o) => o.name === name) || null;
export const slotOf = (catalog, name) => { const o = find(catalog, name); return o ? o.slot : null; };

function recentIdx(recents, name) { const i = (recents || []).indexOf(name); return i < 0 ? 999 : i; }

function rank(rows, recents, eq) {
  return rows.slice().sort((a, b) => recentIdx(recents, a.name) - recentIdx(recents, b.name) || ((b.equipment === eq) - (a.equipment === eq)) || a.order - b.order);
}

function rowsOf(catalog, slot) {
  return catalog.filter((o) => o.slot === slot).map((o, i) => ({ ...o, order: i }));
}

/** Why this row cannot be picked, or '' when it can. */
function reason(w, rule, o, current) {
  if (o.name === current) return 'Current exercise';
  if (usedNames(w).has(o.name)) return 'Already in today’s workout';
  const holder = rackHolder(w, rule);
  if (holder && o.equipment === rule.equipment) return `No ${rule.equipment} while the ${holder} uses the rack`;
  return '';
}

/**
 * @param w workout state; @param mode 'swap' | 'add'; @param current the exercise being swapped (swap only)
 * @returns rows with `off` (reason or ''), `recent`, `order`
 */
export function listSlot(w, { catalog, rule, recents }, mode, slot, current) {
  const ok = [], no = [];
  for (const o of rowsOf(catalog, slot)) {
    o.recent = recentIdx(recents, o.name) < 999;
    o.off = reason(w, rule, o, mode === 'swap' ? current : null);
    (o.off ? no : ok).push(o);
  }
  return rank(ok, recents, null).concat(no);
}

/** The 3 best alternatives for a swap: same slot first (same equipment first), then the neighbouring slots. */
export function alternatives(w, ctx, current) {
  const cur = find(ctx.catalog, current), slot = cur ? cur.slot : 'Upper back', eq = cur && cur.equipment;
  const all = (s) => listSlot(w, ctx, 'swap', s, current).filter((o) => !o.off);
  let out = rank(all(slot), ctx.recents, eq);
  for (const s of RELATED[slot] || []) out = out.concat(rank(all(s), ctx.recents, eq));
  return out.slice(0, 3);
}

export function trainedSlots(w, catalog) {
  const t = new Set();
  for (const n of usedNames(w)) { const s = slotOf(catalog, n); if (s) t.add(s); }
  return t;
}
export function untrainedSlots(w, catalog) { const t = trainedSlots(w, catalog); return SLOTS.filter((s) => !t.has(s)); }

/** Tab order of the More list: swap keeps the fixed order, add starts with the slots not trained today. */
export function tabOrder(w, catalog, mode) {
  if (mode === 'swap') return SLOTS.slice();
  const u = untrainedSlots(w, catalog);
  return u.concat(SLOTS.filter((s) => !u.includes(s)));
}
export function firstTab(w, catalog, mode, current) {
  if (mode === 'swap') return slotOf(catalog, current) || SLOTS[0];
  return tabOrder(w, catalog, 'add')[0];
}

/** A key for accessory_added: [a-z0-9_]{1,32}, unique among the workout's accessory keys. */
export function addKey(name, taken) {
  let base = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 28) || 'acc';
  let key = base, n = 2;
  while (taken.has(key)) key = `${base.slice(0, 28)}_${n++}`;
  return key;
}

export const equipmentLabel = (o) => (o.name === 'Chin-up' || o.name === 'Hanging knee raise' ? 'Pull-up bar' : { powerblock: 'PowerBlock', pulley: 'Pulley', barbell: 'Barbell', bodyweight: 'Bodyweight' }[o.equipment] || o.equipment);
