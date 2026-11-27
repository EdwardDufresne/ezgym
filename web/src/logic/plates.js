// What each piece of equipment can actually load, and the stepper that skips what it cannot.
// Pure. Used by the ring screen's weight stepper and by the plate pictures for weights typed in with the stepper
// (prescribed sets always use the server's plate plan).
//
//   barbell    bar 45 + pairs of plates from the inventory (counts are plates TOTAL, loading uses pairs)
//   pulley     plate-loaded, base 0, the weight is split over two sides like a barbell, same inventory
//   powerblock Elite USA 90 stage 1: handle 5, shells of 10 (15, 25, 35, 45), adder rods of 2.5 (up to two), 50 lb max per hand
//   bodyweight nothing to load

export const BAR = 45;
export const POWERBLOCK_MIN = 5;
export const POWERBLOCK_MAX = 50;
export const MAX_WEIGHT = 700;

const r2 = (n) => Math.round(n * 100) / 100;

/** Per-side pair counts, heaviest plate first: [{ plate, pairs }]. */
export function pairsOf(inventory) {
  return (inventory || []).map((p) => ({ plate: p.plate, pairs: Math.floor(p.count / 2) })).filter((p) => p.pairs > 0).sort((a, b) => b.plate - a.plate);
}

const reachCache = new Map();
/** Every per-side total (in lb) the inventory can make, as a Set. Computed once per inventory. */
export function reachable(inventory) {
  const key = JSON.stringify(inventory || []);
  if (reachCache.has(key)) return reachCache.get(key);
  let sums = new Set([0]);
  for (const { plate, pairs } of pairsOf(inventory)) {
    const next = new Set();
    for (const s of sums) for (let k = 0; k <= pairs; k++) next.add(r2(s + k * plate));
    sums = next;
  }
  if (reachCache.size > 8) reachCache.clear();
  reachCache.set(key, sums);
  return sums;
}

/** Plates per side for a total weight, heaviest first. { plates, exact }. Not exact: the nearest load below. */
export function solvePlates(weight, inventory, { base = BAR } = {}) {
  const want = r2((weight - base) / 2);
  const pairs = pairsOf(inventory);
  const out = [];
  let left = want;
  for (const p of pairs) {
    let n = p.pairs;
    while (n > 0 && left >= p.plate - 1e-9) { out.push(p.plate); left = r2(left - p.plate); n--; }
  }
  if (Math.abs(left) < 1e-9) return { plates: out, exact: true };
  // greedy can strand a remainder the inventory could still make another way: search for an exact stack
  if (reachable(inventory).has(want)) {
    const found = search(want, pairs, 0, []);
    if (found) return { plates: found, exact: true };
  }
  return { plates: out, exact: false };
}

function search(left, pairs, i, acc) {
  if (Math.abs(left) < 1e-9) return acc;
  if (i >= pairs.length) return null;
  const { plate, pairs: n } = pairs[i];
  for (let k = Math.min(n, Math.floor((left + 1e-9) / plate)); k >= 0; k--) {
    const r = search(r2(left - k * plate), pairs, i + 1, acc.concat(Array(k).fill(plate)));
    if (r) return r;
  }
  return null;
}

/** Can this equipment make exactly this weight? */
export function loadable(equipment, weight, inventory) {
  if (equipment === 'bodyweight') return true;
  if (weight == null) return true;
  if (equipment === 'powerblock') return powerBlockLoadable(weight);
  const base = equipment === 'pulley' ? 0 : BAR;
  if (weight < base) return false;
  return reachable(inventory).has(r2((weight - base) / 2));
}

export function powerBlockLoadable(w) {
  if (w < POWERBLOCK_MIN || w > POWERBLOCK_MAX) return false;
  const band = w < 15 ? 0 : Math.floor((w - 15) / 10) + 1;
  const base = band ? 15 + (band - 1) * 10 : 5;
  const adders = (w - base) / 2.5;
  return adders === 0 || adders === 1 || adders === 2;
}

/** The lowest weight the equipment can show on the stepper. */
export function floorFor(equipment) {
  return equipment === 'powerblock' ? POWERBLOCK_MIN : equipment === 'pulley' ? 0 : equipment === 'bodyweight' ? 0 : BAR;
}
export function ceilingFor(equipment) {
  return equipment === 'powerblock' ? POWERBLOCK_MAX : MAX_WEIGHT;
}

/**
 * One stepper tap: the next weight in direction `dir` that the equipment can load, `step` apart at least.
 * From "no weight yet" (null) the first + goes to the lowest loadable weight and the first - stays empty.
 * At the ends it returns the current weight unchanged (never an unloadable one).
 */
export function stepWeight(equipment, current, dir, step, inventory) {
  if (equipment === 'bodyweight') return current;
  const lo = floorFor(equipment), hi = ceilingFor(equipment);
  if (current == null) {
    if (dir < 0) return null;
    for (let w = Math.max(lo, step); w <= hi; w = r2(w + step)) if (loadable(equipment, w, inventory)) return w;
    return null;
  }
  let w = current;
  for (let k = 0; k < 80; k++) {
    w = r2(w + dir * step);
    if (w < lo) {
      // accessories may go back to "no weight"; the bar never does
      return equipment === 'barbell' ? current : null;
    }
    if (w > hi) return current;
    if (w === 0 && equipment !== 'barbell') return null;
    if (loadable(equipment, w, inventory)) return w;
  }
  return current;
}

/** The nearest loadable weight at or above `w` (for a TM or a typed value that is not loadable). */
export function nearestLoadable(equipment, w, inventory) {
  if (w == null || loadable(equipment, w, inventory)) return w;
  for (let d = 0.25; d < 100; d = r2(d + 0.25)) {
    if (loadable(equipment, r2(w - d), inventory)) return r2(w - d);
    if (loadable(equipment, r2(w + d), inventory)) return r2(w + d);
  }
  return w;
}

/** Remove plates from the outside in down to the shared base, then add: what changes between two stacks. */
export function change(from, to) {
  let i = 0;
  while (i < from.length && i < to.length && from[i] === to[i]) i++;
  return { remove: from.slice(i), add: to.slice(i) };
}

/** PowerBlock pin colour and adders in words ("Green pin + 1 adder"). */
const PIN = ['Handle only', 'Black pin', 'White pin', 'Purple pin', 'Green pin', 'Yellow pin', 'Blue pin', 'Red pin', 'Black pin'];
export function powerBlockWords(w) {
  if (w == null) return '';
  const band = w < 15 ? 0 : Math.floor((w - 15) / 10) + 1;
  const base = band ? 15 + (band - 1) * 10 : 5;
  const adders = Math.max(0, Math.round((w - base) / 2.5));
  return (PIN[band] || 'Pin') + (adders ? ` + ${adders} adder${adders > 1 ? 's' : ''}` : '');
}
