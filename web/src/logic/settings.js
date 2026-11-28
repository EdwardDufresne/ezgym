// Settings rules, pure (node --test). The server owns the settings (settings_changed events, ADR 0002); this is the phone's
// mirror of how a change merges, so a tap shows at once and the same change sent later gives the same answer, plus the
// stepper rules and the row lists the Settings screen draws.

export const REST_MIN = 30, REST_MAX = 600, REST_STEP = 15;
export const PLATE_MAX = 24;
export const OFFSET_STEP = 30, OFFSET_MAX = 1800;
const SHORT = { squat: 'Squat', bench: 'Bench', deadlift: 'Deadlift', press: 'Press' };
const LIFT_NAMES = { squat: 'Squat', bench: 'Bench press', deadlift: 'Deadlift', press: 'Overhead press' };

const clone = (v) => JSON.parse(JSON.stringify(v));

/** The server's merge rules: dict settings merge key by key (a null default accessory clears it), the plate list replaces. */
export function applySettings(settings, changes) {
  const out = clone(settings || {});
  for (const [k, v] of Object.entries(changes || {})) {
    if (k === 'rest_targets' || k === 'increments' || k === 'ha_hooks') out[k] = { ...(out[k] || {}), ...v };
    else if (k === 'default_accessories') {
      const merged = { ...(out[k] || {}), ...v };
      out[k] = Object.fromEntries(Object.entries(merged).filter(([, n]) => n != null));
    } else if (k === 'plate_inventory') out[k] = v.map((e) => ({ plate: e.plate, count: e.count })).sort((a, b) => b.plate - a.plate);
    else out[k] = v;
  }
  return out;
}

/** Re-apply settings_changed events the server has not seen yet over a fresh server snapshot (outbox entries, oldest first). */
export function overlayPending(settings, outbox) {
  let s = settings;
  for (const e of outbox || []) if (e.status === 'pending' && e.event && e.event.type === 'settings_changed') s = applySettings(s, e.event.payload.changes);
  return s;
}

export const liftName = (key, program) => {
  const l = ((program && program.lifts) || []).find((x) => x.key === key);
  return (l && l.name) || LIFT_NAMES[key] || key;
};

/* ---------- rest targets ---------- */

/** The target in force for a lift and kind: the per-lift override ("squat:work"), else the global kind, else 90 s. */
export function restTarget(settings, lift, kind) {
  const t = (settings && settings.rest_targets) || {};
  return t[`${lift}:${kind}`] ?? t[kind] ?? 90;
}

export function stepRest(value, dir) {
  const next = Math.round((value + dir * REST_STEP) / REST_STEP) * REST_STEP;
  return Math.max(REST_MIN, Math.min(REST_MAX, next));
}

/** Rows for the rest-target group: each main lift's work and FSL, then the global ones. key = the rest_targets key. */
export function restRows(settings, program) {
  const lifts = (program && program.lifts) || [];
  const rows = [];
  for (const l of lifts) {
    rows.push({ key: `${l.key}:work`, label: `${SHORT[l.key] || l.name} work`, value: restTarget(settings, l.key, 'work') });
    rows.push({ key: `${l.key}:supplemental`, label: `${SHORT[l.key] || l.name} FSL`, value: restTarget(settings, l.key, 'supplemental') });
  }
  const g = (settings && settings.rest_targets) || {};
  rows.push({ key: 'amrap', label: 'Top set (AMRAP)', value: g.amrap ?? 240, global: true });
  rows.push({ key: 'warmup', label: 'Warm-up sets', value: g.warmup ?? 60, global: true });
  rows.push({ key: 'accessory', label: 'Accessories', value: g.accessory ?? 75, global: true });
  return rows;
}

/** The settings_changed `changes` for one rest-target tap. Warm-ups cover the empty-bar set too. */
export function restChange(key, value) {
  const rt = key === 'warmup' ? { warmup: value, bar: value } : { [key]: value };
  return { rest_targets: rt };
}

/* ---------- plates ---------- */

export function plateRows(settings) {
  return ((settings && settings.plate_inventory) || []).map((e) => ({ plate: e.plate, count: e.count, pairs: Math.floor(e.count / 2) }))
    .sort((a, b) => b.plate - a.plate);
}

/** New full inventory after a tap on one plate size; null when the count would not change. */
export function plateChange(settings, plate, dir) {
  const inv = (settings.plate_inventory || []).map((e) => ({ plate: e.plate, count: e.count }));
  const e = inv.find((x) => x.plate === plate);
  if (!e) return null;
  const next = Math.max(0, Math.min(PLATE_MAX, e.count + dir));
  if (next === e.count) return null;
  e.count = next;
  return { plate_inventory: inv };
}

/* ---------- increments ---------- */

/** One row per lift: the training-max bump at cycle end. Steps by the lift's own rounding step so it stays a loadable TM. */
export function incrementRows(settings, program) {
  const inc = (settings && settings.increments) || {};
  return ((program && program.lifts) || []).map((l) => ({ key: l.key, label: l.name, step: l.step, value: inc[l.key] ?? l.tm_increment }));
}
export function stepIncrement(value, step, dir) {
  const next = Math.round((value + dir * step) / step) * step;
  return Math.max(step, Math.min(step * 8, next));
}

/* ---------- second buzz ---------- */
export function stepOffset(value, dir) { return Math.max(0, Math.min(OFFSET_MAX, value + dir * OFFSET_STEP)); }

/* ---------- default accessories ---------- */

/** One row per prescribed accessory: its slot, what is chosen now (the default if set, else the program's), and whether that is a default. */
export function accessoryRows(settings, program) {
  const defaults = (settings && settings.default_accessories) || {};
  return ((program && program.accessories) || []).map((a) => ({
    key: a.key, slot: a.slot || 'Accessory', configured: a.name, current: defaults[a.key] || a.name, isDefault: !!defaults[a.key],
    session: a.session_key, lifts: a.lifts || [], pairsWith: a.pairs_with || null,
  }));
}

/**
 * The options for one accessory's sheet: approved exercises of its slot (all of them when the slot is unknown), the
 * current choice first. An option the rack rule forbids on this session's lifts stays listed but is switched off with the reason.
 */
export function accessoryOptions(row, catalog, rule) {
  const pool = (catalog || []).filter((c) => !row.slot || row.slot === 'Accessory' || c.slot === row.slot);
  // the rack rule bites only where the accessory is done between sets of a rack lift (the FSL it pairs with); a loose accessory comes after the lifts
  const holder = rule && row.pairsWith && (rule.lifts || []).includes(row.pairsWith) ? row.pairsWith : null;
  return pool.map((c) => ({
    name: c.name, equipment: c.equipment, start_weight: c.start_weight, current: c.name === row.current, program: c.name === row.configured,
    off: holder && c.equipment === rule.equipment ? `No ${rule.equipment} with the ${LIFT_NAMES[holder] || holder}` : null,
  })).sort((a, b) => (b.current - a.current) || (a.off ? 1 : 0) - (b.off ? 1 : 0));
}

/** The `changes` for choosing `name` as the default for `key`; choosing the program's own name clears the default. */
export function accessoryChange(row, name) {
  return { default_accessories: { [row.key]: name === row.configured ? null : name } };
}

/* ---------- program ---------- */
export function programRows(programs, activeId) {
  return (programs || []).map((p) => ({ ...p, active: p.id === activeId }));
}
