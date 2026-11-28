// The paper backup: the current session as plain rows for a printed sheet. Pure (no DOM, no clock), built from the
// cached /state (or the workout in progress), so it works offline. It never changes workout state.
import { buildCards, restKindOf, shortName } from './session.js';
import { mmss } from './rest.js';

const fmtW = (w) => String(Math.round(w * 100) / 100);
const range = (s) => `${s.reps}${s.repsMax && s.repsMax > s.reps ? '–' + s.repsMax : ''}`;

/** Where the sheet comes from: the workout in progress (its frozen prescription, swaps and added accessories included),
 *  else the cached next session. null when there is nothing to print. */
export function printSource({ w, cache, stale = false }) {
  if (w && !w.ended && w.cards && w.rx) return { rx: w.rx, cards: w.cards, live: true };
  const rx = cache && cache.next_session;
  if (!rx || stale) return null;
  return { rx, cards: buildCards(JSON.parse(JSON.stringify(rx)), { catalog: rx.catalog || [], accW: {} }), live: false };
}

/** Per-side plates as "45 · 25 · 5", "bar" for the empty bar. */
export function platesText(step) {
  if (step.accessory) return step.equipment === 'powerblock' ? '5–50 lb / hand' : step.equipment === 'pulley' ? 'stack' : '';
  if (step.weight == null) return '';
  return step.plates && step.plates.length ? step.plates.map(fmtW).join(' · ') : 'bar';
}

/** "One-arm PowerBlock row" -> "Row 3": the sheet is narrow, the group header already names the pairing. */
const short = (s) => { const n = shortName(s.name).toLowerCase(); return `${n[0].toUpperCase()}${n.slice(1)} ${s.n}`; };

function row(step, settings) {
  const targets = settings.rest_targets || {};
  const t = targets[restKindOf(step)] || 90;
  const acc = !!step.accessory;
  const r = {
    label: acc ? short(step) : step.label, n: step.n, kind: step.ringKind, accessory: acc, partner: !!step.partnerOf,
    weight: !acc && step.weight != null ? fmtW(step.weight) : '',
    hint: acc && step.startWeight != null ? 'start ' + fmtW(step.startWeight) : '',
    reps: range(step) + (step.amrap ? '+' : ''),
    amrap: !!step.amrap, beat: step.amrap ? step.reps : null, amrapText: step.amrap ? step.amrapText || '' : '',
    plates: platesText(step), perSide: acc && !!step.perSide, rest: mmss(t),
  };
  r.text = acc ? `${r.reps}${r.perSide ? ' / side' : ''}` : `${r.weight} × ${r.reps}`;
  return r;
}

/** { title, sub, lifts: [{ name, main, note, groups: [{ name, rows }] }] } */
export function printModel(src, settings = {}) {
  const rx = src.rx;
  const s = { ...(rx.settings || {}), ...settings };
  const lifts = src.cards.map((c) => {
    const groups = [];
    for (const step of c.steps) {
      if (step.aux) continue;
      const g = step.group || '';
      let grp = groups[groups.length - 1];
      if (!grp || grp.name !== g) { grp = { name: g, rows: [] }; groups.push(grp); }
      grp.rows.push(row(step, s));
    }
    const partner = c.steps.find((x) => x.accessory && x.partnerOf);
    const note = partner ? `Alternate: one FSL set, then one ${partner.name} set.` : '';
    return { name: c.name, main: !!c.main, note, groups };
  });
  const block = rx.block ? `${rx.block.name} · week ${rx.block.wave_number}${rx.block.label ? ' · ' + rx.block.label : ''}` : '';
  return { title: rx.title, sub: block, seq: rx.seq, live: !!src.live, lifts };
}
