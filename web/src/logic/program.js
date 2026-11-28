// Program tab rules. Pure: shapes what the server sent (GET /state, /program/blocks/*, /program/lifts/*) for the screens.
// The server is the only brain: nothing here derives a weight, a TM or an e1RM, it only lays them out.

export const LIFTS = ['squat', 'bench', 'deadlift', 'press'];
export const LIFT_NAME = { squat: 'Squat', bench: 'Bench press', deadlift: 'Deadlift', press: 'Overhead press' };
export const LIFT_SHORT = { squat: 'Squat', bench: 'Bench', deadlift: 'Deadlift', press: 'Press' };

import { shortDate } from './dates.js';
export { shortDate };

const fmt = (w) => String(Math.round(w * 100) / 100);
/** The one set formatter: "205 × 5+" (plain spaces), or with thin spaces ("205 × 5+") for narrow columns. */
export function fmtSet(weight, reps, amrap, thin) {
  const sp = thin ? '\u2009' : ' ';
  return `${fmt(weight)}${sp}×${sp}${reps}${amrap ? '+' : ''}`;
}

/** Blocks for the timeline: done / current / future, with "you are here" and the week bar on the current one. */
export function timelineBlocks(cache) {
  const c = cache || {}, pos = c.position || {}, blocks = c.blocks || [];
  const here = blocks.findIndex((b) => b.key === pos.block_key);
  return blocks.map((b, i) => {
    const state = here < 0 ? 'future' : i < here ? 'done' : i === here ? 'current' : 'future';
    const o = { key: b.key, name: b.name || b.key.replace(/_/g, ' '), state, weeks: b.waves, first_seq: b.first_seq, last_seq: b.last_seq,
      detail: `${b.waves} week${b.waves === 1 ? '' : 's'} · ${(b.last_seq - b.first_seq + 1)} sessions` };
    if (state === 'current') {
      o.here = `week ${pos.wave_number} of ${pos.waves_in_block} · Session ${pos.session_key}`;
      o.weekBar = Array.from({ length: b.waves }, (_, w) => (w < pos.wave ? 'done' : w === pos.wave ? 'current' : 'todo'));
    }
    return o;
  });
}

/** One row per lift for the "Training maxes" list. */
export function tmRows(cache) {
  const tms = (cache && cache.tms) || {};
  return LIFTS.filter((k) => tms[k]).map((k) => ({
    lift: k, name: LIFT_NAME[k], tm: tms[k].tm,
    meta: tms[k].source === 'initial' ? 'Starting max' : tms[k].source === 'manual' ? 'Set by hand' : 'Accepted',
    set_at: tms[k].set_at,
  }));
}

/** A block's sessions grouped by week, in order. */
export function groupByWeek(sessions) {
  const out = [];
  for (const s of sessions || []) {
    let g = out[out.length - 1];
    if (!g || g.week !== s.wave_number) { g = { week: s.wave_number, sessions: [] }; out.push(g); }
    g.sessions.push(s);
  }
  return out;
}

const STATE_TEXT = { done: 'Done', in_progress: 'In progress', next: 'Next', upcoming: 'Planned', not_logged: 'Not logged' };
export const stateText = (s) => STATE_TEXT[s.state] || '';

export function sessionTitle(s, short = false) {
  return `Session ${s.session_key}${short ? '' : ' · ' + s.lifts.map((l) => LIFT_SHORT[l.lift] || l.name).join(' + ')}`;
}

/** The set shown at the right of a session row for one lift: what was lifted (done) or the top prescribed set. */
export function topSet(lift) {
  const r = lift.result && lift.result.best;
  if (r) return { text: fmtSet(r.weight, r.reps, false, true), lifted: true, amrap: false };
  const w = lift.work[lift.work.length - 1];
  if (!w) return { text: '', lifted: false, amrap: false };
  return { text: fmtSet(w.weight, w.reps, w.amrap, true), lifted: false, amrap: !!w.amrap };
}

/** Work sets as "205 × 5 · 230 × 5 · 255 × 5+" (prescribed), or what was lifted when there is a result. */
export function workLine(lift) {
  return lift.work.map((w) => fmtSet(w.weight, w.reps, w.amrap)).join(' · ');
}
export function resultLine(lift) {
  const r = lift.result;
  if (!r) return '';
  return r.work.map((w) => (w.skipped ? 'skipped' : w.reps == null ? 'not logged' : fmtSet(w.weight, w.reps))).join(' · ');
}
export function fslLine(lift) {
  const f = lift.fsl;
  return f ? `${f.sets} × ${f.reps} @ ${fmt(f.weight)}` : '';
}

/** The TM chain "240 → 250 → 260" (last `n` values). */
export function tmChain(history, n = 3) {
  return (history || []).slice(-n).map((h) => h.tm);
}

function niceStep(span, target) {
  const raw = span / target, mag = 10 ** Math.floor(Math.log10(raw)), f = raw / mag;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * mag;
}

/**
 * Geometry for the e1RM-per-session chart. To scale: x is the session number (seq), y is lb on a ruled axis
 * (ticks at round numbers, the axis does not start at 0, which the tick labels make plain).
 * `points` are the server's {seq, e1rm, tm}; `currentTm` closes the TM line after the last session.
 * Returns null when there is nothing to draw.
 */
export function chartModel(points, currentTm, { width = 340, height = 176, pad = { l: 40, r: 12, t: 12, b: 26 } } = {}) {
  const pts = (points || []).filter((p) => p && Number.isFinite(p.e1rm));
  if (!pts.length) return null;
  const lastSeq = pts[pts.length - 1].seq;
  const tail = currentTm != null && pts[pts.length - 1].tm !== currentTm;
  // the TM line: a step per session at the TM in force then, and a final step to today's TM when it has moved since
  const tmSteps = pts.map((p) => ({ seq: p.seq, tm: p.tm }));
  if (tail) tmSteps.push({ seq: lastSeq + 0.5, tm: currentTm });
  // half a slot of room each side, so a lone point is not pinned to the axis, and the TM line always runs on to the right edge
  const xMin = pts[0].seq - 0.5, xMax = lastSeq + (tail ? 1 : 0.5);
  const ys = [...pts.map((p) => p.e1rm), ...tmSteps.map((t) => t.tm)].filter((v) => v != null);
  const lo = Math.min(...ys), hi = Math.max(...ys);
  const step = niceStep(Math.max(hi - lo, 10), 4);
  const yMin = Math.floor((lo - step * 0.25) / step) * step, yMax = Math.ceil((hi + step * 0.25) / step) * step;
  const iw = width - pad.l - pad.r, ih = height - pad.t - pad.b;
  const X = (s) => pad.l + ((s - xMin) / (xMax - xMin)) * iw;
  const Y = (v) => pad.t + (1 - (v - yMin) / (yMax - yMin)) * ih;
  const ticks = [];
  for (let v = yMin; v <= yMax + 1e-9; v += step) ticks.push({ v, y: Y(v) });
  // step path: horizontal at each TM until the next step, then vertical
  let d = '';
  tmSteps.forEach((t, i) => {
    const x = X(t.seq), y = Y(t.tm);
    d += i === 0 ? `M${x.toFixed(1)} ${y.toFixed(1)}` : `H${x.toFixed(1)}V${y.toFixed(1)}`;
  });
  d += `H${X(xMax).toFixed(1)}`;
  const dots = pts.map((p) => ({ x: X(p.seq), y: Y(p.e1rm), seq: p.seq, e1rm: p.e1rm, date: p.date }));
  const line = dots.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('');
  const first = pts[0].seq;
  // the x axis is time: first and last session dates ("9 Sep", "25 Nov"); the session number only when a date is missing
  const lbl = (p, seq) => shortDate(p.date) || `#${seq + 1}`;
  const xTicks = [{ x: X(first), label: lbl(pts[0], first) }];
  if (lastSeq !== first) xTicks.push({ x: X(lastSeq), label: lbl(pts[pts.length - 1], lastSeq) });
  const bi = dots.reduce((b, p, i) => (p.e1rm > dots[b].e1rm ? i : b), 0);
  const best = { ...dots[bi], label: fmt(Math.round(dots[bi].e1rm)) };
  return { width, height, pad, ticks, tmPath: d, e1rmPath: line, dots, best, xTicks, yMin, yMax, tmEnd: { x: X(xMax), y: Y(tmSteps[tmSteps.length - 1].tm), tm: tmSteps[tmSteps.length - 1].tm } };
}

/**
 * Warm every Program-tab detail after a state sync, so a block or lift never opened online still opens at the gym.
 * The fetches go through the service worker, which keeps each answer. Runs one at a time (gentle on a weak
 * connection), stops at the first failure (we are offline), and never throws. `onData(kind, key, json)` gets each good answer.
 */
export async function prefetchProgram(cache, { fetchBlock, fetchLift, classify, onData = () => {}, cancelled = () => false }) {
  if (!cache) return 0;
  const cycle = cache.position ? cache.position.macro_cycle : null;
  const jobs = [
    ...(cache.blocks || []).map((b) => ['blocks', b.key, () => fetchBlock(b.key, cycle)]),
    ...Object.keys(cache.tms || {}).map((l) => ['lifts', l, () => fetchLift(l)]),
  ];
  let got = 0;
  for (const [kind, key, run] of jobs) {
    if (cancelled()) break;
    try {
      const { res, json } = await run();
      if (classify(res) !== 'ok' || !json || json.detail) break;
      onData(kind, key, json); got++;
    } catch { break; }
  }
  return got;
}
