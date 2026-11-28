// UX review rig: ~12 weeks of realistic history, posted through the REAL event API (POST /api/v2/events) so every projection
// (history, TM proposals, suggestions, e1RM) is the server's own, never hand-built.
//
//   seedHistory(apiUrl, { sessions: 24 })  -> { ids, deletedId, noteId, ... }
//
// The calendar: two sessions a week (Mon A, Wed B), session `i` of `n` lands so the LAST one is Wed 2026-11-25; the first is 12 weeks
// before. Seq 0..23 walk Leader 1, Leader 2, the deload, Anchor (the only block with AMRAP "+" sets), the TM test, then Leader 1 again.
// `sessions: 14` stops right before Anchor (next = seq 14, 5/3/1 week 1), which is what the workout capture runs on.
//
// What is in it (all by seq, so a shorter run simply contains the earlier ones):
//   0,1  calibration sessions (AMRAP @ 2 RIR) -> calibration TM proposals: squat, deadlift, press accepted, bench HELD
//   4,5  Leader 1 ends -> cycle-end proposals: squat + bench accepted (deadlift, press left undecided, later superseded)
//   3    a skipped warm-up      8  DELETED session (stays in Recently deleted)      10 ended early, accessories skipped
//   11   Leader 2 ends -> deadlift accepted (the rest left pending)                  12 an AUX set (extra FSL set)
//   16   added accessory (Hammer curl) + the one MISSED AMRAP (bench: 2 reps vs 3+)  17 chin-up swapped for Pulley pulldown
//   14-19 AMRAPs beaten by 1-7 reps         19 Anchor ends -> four cycle-end proposals left PENDING for Today
//   20   a session note                     22,23 newest: accessories sit at the top of their range -> double-progression suggestions
// Rest gaps are shorter than the targets so a rest-target suggestion is pending too (verified by capture).
const crypto = require('crypto');

const PROGRAM = 'newborn_531';
const START_MONDAY = Date.parse('2026-09-07T17:30:00Z');    // 12 weeks before Wed 2026-11-25
const DAY = 86400000;

// accessory start loads (the app never prescribes them): key -> [weight|null]
const ACC_START = { face_pull: 40, one_arm_row: 40, lateral_raise: 15, curl: 25, chin_up: null, triceps_pushdown: 40, hammer_curl: 25 };
const STEP = { pulley: 5, powerblock: 2.5, barbell: 5 };

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

async function post(apiUrl, events) {
  const r = await (await fetch(apiUrl + 'events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ events }) })).json();
  const bad = (r.results || []).filter((x) => x.status !== 'accepted' && x.status !== 'duplicate');
  if (!r.results || bad.length) throw new Error('seed: events not accepted: ' + JSON.stringify(bad.slice(0, 3)) + ' ' + JSON.stringify(r).slice(0, 300));
  return r;
}
const get = async (apiUrl, p) => (await fetch(apiUrl + p)).json();

async function seedHistory(apiUrl, { sessions = 24, shift = 0 } = {}) {
  let clock = 0;
  const rand = rng(531);
  const ev = (type, sid, payload, t) => {
    clock = Math.max(clock + 1, t != null ? t : clock + 1);   // strictly increasing device time
    return { id: crypto.randomUUID(), type, at: new Date(clock).toISOString(), ...(sid ? { session_id: sid } : {}), program_id: PROGRAM, payload };
  };
  const accState = {};          // key -> { w, rr }  (rr = reps reached at the current weight)
  const out = { ids: [], deletedId: null, noteId: null, earlyId: null, missedId: null, auxId: null, swapId: null, addedId: null, decisions: [] };
  const lastDay = START_MONDAY + 11 * 7 * DAY + 2 * DAY;       // Wed of the last week
  const dayOf = (i) => {
    const wk = Math.floor(i / 2), sub = i % 2;
    return START_MONDAY + wk * 7 * DAY + sub * 2 * DAY;
  };
  // the last session lands on `lastDay`: shift the whole calendar so that session (sessions-1) = lastDay
  const base = lastDay - dayOf(sessions - 1) + shift;

  const decide = async (pending, plan) => {
    const evs = [];
    for (const p of pending) {
      const what = plan[p.lift];
      if (!what) continue;
      const payload = what === 'accept' ? { proposal: p.id, decision: 'accept', tm: p.proposed_tm, proposed_tm: p.proposed_tm } : { proposal: p.id, decision: 'hold' };
      evs.push(ev('tm_proposal_decided', null, payload));
      out.decisions.push(`${what} ${p.id.split(':').slice(0, 2).join(':')} ${p.proposed_tm}`);
    }
    if (evs.length) await post(apiUrl, evs);
  };
  const pendingProps = async () => (await get(apiUrl, 'tm-proposals?status=pending')).proposals;

  for (let i = 0; i < sessions; i++) {
    const nxt = await get(apiUrl, 'sessions/next');
    if (nxt.seq !== i && !(out.deletedId && nxt.seq === i)) throw new Error(`seed: expected seq ${i}, server says ${nxt.seq}`);
    const sid = crypto.randomUUID(); out.ids.push(sid);
    let t = base + dayOf(i) + Math.floor(rand() * 20) * 60000;
    const evs = [ev('session_started', sid, { seq: nxt.seq, session_key: nxt.session_key }, t)];
    // the gap before a set = the rest target of the previous kind + the server's allowance for the next kind, so rests land ON target
    // (no suggestion) except squat work, which is rested a minute short: that is the one pending rest suggestion.
    const TARGET = { bar: 60, warmup: 60, work: 180, amrap: 240, supplemental: 120, accessory: 75 }, ALLOW = { bar: 20, warmup: 30, work: 45, amrap: 60, supplemental: 45, accessory: 40 };
    let prev = 'bar', prevLift = '';
    const gapOf = (kind, lift) => {
      let rest = TARGET[prev] + Math.floor(rand() * 10) - 5;
      if ((prev === 'work' || prev === 'amrap') && (prevLift === 'squat' || prevLift === 'deadlift')) rest = prev === 'work' ? 210 : rest;
      if (prev === 'work' && prevLift === 'squat') rest -= 70;
      const g = (rest + (ALLOW[kind] || 40)) * 1000;
      prev = kind === 'amrap' ? 'amrap' : kind; prevLift = lift || '';
      return g;
    };
    const log = (slot, reps, weight, pw, kind) => {
      t += gapOf(kind, slot.split(':')[0]);
      evs.push(ev('set_logged', sid, { slot, reps, ...(weight != null ? { weight } : {}), ...(pw != null ? { prescribed_weight: pw } : {}) }, t));
    };
    const skip = (slot) => evs.push(ev('set_skipped', sid, { slot }, t += 5000));
    const early = i === 10;
    if (i === 16) {   // an accessory added on the day
      const added = { key: 'hammer_curl', name: 'Hammer curl', sets: 3, reps: 10, reps_max: 12 };
      evs.push(ev('accessory_added', sid, added, t += 2000)); out.addedId = sid;
    }
    if (i === 17) { evs.push(ev('accessory_swapped', sid, { accessory: 'chin_up', to: 'Pulley pulldown' }, t += 2000)); out.swapId = sid; }

    // the main lifts, in prescription order; each lift's supplemental sets pair with its accessory (superset), so times interleave loosely
    for (const l of nxt.lifts) {
      for (const s of l.sets) {
        if (i === 3 && s.slot === 'squat:warmup:1') { skip(s.slot); continue; }
        let reps = s.reps;
        if (s.calibration) reps = s.reps + 3;                                  // AMRAP @ 2 RIR
        else if (s.amrap) {
          const beat = 1 + Math.floor(rand() * 6) + (l.lift === 'squat' ? 1 : 0);   // 1-7 over
          reps = s.reps + beat;
          if (i === 16 && l.lift === 'bench') { reps = Math.max(1, s.reps - 1); out.missedId = sid; }   // the one missed AMRAP: 2 vs 3+
        }
        log(s.slot, reps, s.weight, s.weight, s.amrap || s.calibration ? 'amrap' : s.kind);
      }
    }
    // accessories: double progression per key
    for (const a of nxt.accessories) {
      const first = !accState[a.key];
      if (first) accState[a.key] = { w: ACC_START[a.key] === undefined ? 20 : ACC_START[a.key], rr: a.reps };
      const st = accState[a.key], top = a.reps_max || a.reps;
      const newest = i >= sessions - 2;                                       // the newest session of each accessory ends AT the top: a suggestion
      if (!first) {
        if (st.rr >= top) { if (st.w != null) st.w = Math.min(50, st.w + (STEP[a.equipment] || 2.5)); st.rr = a.reps; }
        else st.rr = Math.min(top, st.rr + 1 + (rand() < 0.4 ? 1 : 0));
      }
      if (newest) st.rr = top;
      if (a.equipment === 'pulley' || a.equipment === 'barbell') st.w = st.w == null ? null : Math.round(st.w / 5) * 5;
      const name = a.name;
      a.slots.forEach((slot, k) => {
        if (early && k >= 1) { skip(slot); return; }                            // session 10 ended early: accessories mostly skipped
        const reps = k === a.slots.length - 1 && !newest && rand() < 0.5 ? Math.max(a.reps, st.rr - 1) : st.rr;
        log(slot, reps, a.equipment === 'bodyweight' ? null : st.w, null, 'accessory');
      });
      void name;
    }
    if (i === 16) for (let k = 1; k <= 3; k++) log(`added:hammer_curl:${k}`, 10 + (k === 3 ? 0 : 1), 25, null, 'accessory');
    if (i === 12) { evs.push(ev('aux_set_added', sid, { aux_id: crypto.randomUUID(), exercise: 'Squat', reps: 5, weight: 155, note: 'extra FSL' }, t += 60000)); out.auxId = sid; }
    const endPayload = { ended_early: early, minimum: false, ...(i === 20 ? { note: 'Short on time, kept the warm-ups quick. Left shoulder a bit tight on the last bench set.' } : {}) };
    if (early) out.earlyId = sid;
    if (i === 20) out.noteId = sid;
    evs.push(ev('session_ended', sid, endPayload, t += 90000));
    clock = Math.max(clock, t);
    await post(apiUrl, evs);

    // TM decisions between sessions (they apply from the next session started)
    if (i === 1) await decide(await pendingProps(), { squat: 'accept', bench: 'hold', deadlift: 'accept', press: 'accept' });
    if (i === 5) await decide(await pendingProps(), { squat: 'accept', bench: 'accept' });
    if (i === 11) await decide(await pendingProps(), { deadlift: 'accept' });
    if (i === 9) {   // the deleted session (seq 8, a mistaken start from the couch); deleted once seq 9 exists, so its seq is not handed out again
      out.deletedId = out.ids[8];
      await post(apiUrl, [ev('session_deleted', out.deletedId, { reason: 'logged on the wrong day' }, clock + 3600000)]);
    }
  }
  return out;
}

module.exports = { seedHistory, post, PROGRAM };
