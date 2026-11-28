import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decide, rubber, atEdge } from '../src/swipe.js';
import { liftResults, skippedSets, proposalsLine, bestE1rm, e1rm, resultLine } from '../src/logic/results.js';
import { reviewRows, decisionEvent, acceptAllEvents } from '../src/logic/proposals.js';
import { listSlot, alternatives, tabOrder, untrainedSlots, rackHolder, usedNames, addKey, firstTab } from '../src/logic/catalog.js';
import { startWorkout, reduce } from '../src/logic/session.js';

const rx = JSON.parse(readFileSync(new URL('./fixtures/state_A.json', import.meta.url))).next_session;
const mk = () => startWorkout(JSON.parse(JSON.stringify(rx)), { sessionId: 'S1', now: 1e6 }).w;
const ctx = (w, recents = []) => ({ catalog: rx.catalog, rule: rx.rack_rule, recents });

test('swipe: a drag past 30% or a flick commits; edges and cancels snap back; rubber band resists', () => {
  const b = { step: 300, i: 1, n: 4 };
  assert.deepEqual(decide({ ...b, dx: -100, v: 0 }), { commit: true, dir: 1 });
  assert.deepEqual(decide({ ...b, dx: -80, v: 0 }), { commit: false, dir: 1 });
  assert.deepEqual(decide({ ...b, dx: -30, v: -0.6 }), { commit: true, dir: 1 });
  assert.deepEqual(decide({ ...b, dx: -10, v: -0.9 }), { commit: false, dir: 1 });
  assert.deepEqual(decide({ ...b, dx: 120, v: 0 }), { commit: true, dir: -1 });
  assert.equal(decide({ ...b, i: 0, dx: 200, v: 0 }).commit, false);
  assert.equal(decide({ ...b, i: 3, dx: -200, v: 0 }).commit, false);
  assert.equal(decide({ ...b, dx: -200, v: 0, cancel: true }).commit, false);
  assert.equal(decide({ ...b, dx: -30, v: 0.9 }).commit, false);        // flick against the drag direction
  assert.equal(atEdge(0, 3, -1), true); assert.equal(atEdge(2, 3, 1), true); assert.equal(atEdge(1, 3, 1), false);
  assert.ok(rubber(100, 100) < 50 && rubber(100, 100) > 0); assert.ok(rubber(-100, 100) < 0);
});

test('complete screen: AMRAP vs beat, e1RM, PR against the history best, skipped sets, proposals line', () => {
  let w = mk();
  let t = 2e6;                                                        // the clock moves between taps (a 2nd Complete within 400 ms is a double tap)
  const R = (a) => { w = reduce(w, a, { now: (t += 1000) }).w; };
  R({ type: 'openCard' }); R({ type: 'skipWarmups' }); R({ type: 'complete' }); R({ type: 'complete' });
  for (let i = 0; i < 4; i++) R({ type: 'step', field: 'reps', dir: 1 });
  R({ type: 'complete' });                                            // squat AMRAP 205 x 9
  w = reduce(w, { type: 'end' }, { now: 3e6 }).w;
  const hist = [{ id: 'old', status: 'done', top_sets: [{ lift: 'squat', e1rm: 250 }, { lift: 'bench', e1rm: 300 }] }, { id: 'S1', status: 'done', top_sets: [{ lift: 'squat', e1rm: 999 }] }];
  const res = liftResults(w, hist);
  const sq = res.find((r) => r.lift === 'squat');
  assert.equal(sq.state, 'beat'); assert.equal(sq.reps, 9); assert.equal(sq.weight, 205); assert.equal(sq.e1rm, e1rm(205, 9));
  assert.equal(sq.e1rm, 267); assert.equal(sq.best, 250); assert.equal(sq.pr, true);   // the session itself is not its own best
  assert.equal(resultLine(sq), 'Beat 5 · +4');
  assert.equal(res.find((r) => r.lift === 'bench').state, 'skipped');
  assert.equal(bestE1rm(hist, 'bench', 'S1'), 300);
  const sk = skippedSets(w);
  assert.equal(sk.find((s) => s.name === 'Bench press').labels.includes('Set 1'), true);
  assert.equal(sk.find((s) => s.name === 'Squat').labels.includes('Set 1'), false);
  assert.equal(proposalsLine({ pending: 3 }), 'Proposals after sync');
  assert.equal(proposalsLine({ pending: 0, serverProposals: 2 }), '2 proposals to review on Today');
  assert.equal(proposalsLine({ pending: 0, serverProposals: 0 }), 'No new proposals');
});

test('today review: TM rows with Accept / Hold, decided rows hide, decisions are one event each', () => {
  const props = [
    { id: 'calibration:squat:s1', lift: 'squat', current_tm: 240, proposed_tm: 245, reason: 'calibration', status: 'pending', detail: { weight: 205, reps: 10, e1rm: 273.3 } },
    { id: 'cycle_end:bench:s9', lift: 'bench', current_tm: 180, proposed_tm: 185, reason: 'cycle_end', status: 'pending', detail: {} },
    { id: 'x:press:s1', lift: 'press', current_tm: 100, proposed_tm: 95, reason: 'tm_test_fail', status: 'accepted', detail: {} },
  ];
  const rows = reviewRows({ proposals: props, decided: {} });
  assert.deepEqual(rows.map((r) => [r.title, r.was, r.now, r.yes, r.no]), [['Squat training max', 240, 245, 'Accept', 'Hold'], ['Bench press training max', 180, 185, 'Accept', 'Hold']]);
  assert.match(rows[0].detail, /AMRAP @ 2 RIR: 10 reps at 205/);
  assert.equal(reviewRows({ proposals: props, decided: { 'calibration:squat:s1': 'accept' } }).length, 1);
  assert.deepEqual(decisionEvent(rows[0], true, 'newborn_531'), { type: 'tm_proposal_decided', program_id: 'newborn_531', payload: { proposal: 'calibration:squat:s1', decision: 'accept', tm: 245, proposed_tm: 245 } });
  assert.deepEqual(decisionEvent(rows[1], false, 'newborn_531').payload, { proposal: 'cycle_end:bench:s9', decision: 'hold' });
  assert.equal(acceptAllEvents(rows, 'p').length, 2);
  const sg = reviewRows({ suggestions: [{ id: 'rest:squat', kind: 'rest', title: 'Squat rest', was: '3:00', now: '2:30', apply: { rest_targets: { work: 150 } } }] });
  assert.deepEqual([sg[0].yes, sg[0].no], ['Accept', 'Keep']);
  assert.deepEqual(decisionEvent(sg[0], true, 'p').payload, { suggestion: 'rest:squat', kind: 'rest', decision: 'accept', apply: { rest_targets: { work: 150 } } });
  assert.deepEqual(decisionEvent(sg[0], false, 'p').payload, { suggestion: 'rest:squat', kind: 'rest', decision: 'keep' });
});

test('pickers: no pulley while squat or press still holds the rack; recents first; used names cannot be picked; add starts with untrained slots', () => {
  let w = mk();
  assert.equal(rackHolder(w, rx.rack_rule), 'squat');
  const row = listSlot(w, ctx(w), 'swap', 'Pull', 'One-arm PowerBlock row');
  const pulley = row.find((o) => o.name === 'Pulley pulldown');
  assert.match(pulley.off, /No pulley while the squat uses the rack/);
  assert.equal(row.find((o) => o.name === 'One-arm PowerBlock row').off, 'Current exercise');
  assert.equal(row.at(-1).off !== '', true);                                   // unpickable rows sink to the bottom
  // the 3 best for the row swap on a squat day: no pulley among them
  const alts = alternatives(w, ctx(w), 'One-arm PowerBlock row');
  assert.equal(alts.length, 3); assert.ok(alts.every((o) => o.equipment !== 'pulley'));
  assert.equal(alts[0].name, 'Chest-supported DB row');                         // same slot, same equipment first
  // face pull is in today's workout, so it is not offered, and it keeps its slot trained
  assert.equal(usedNames(w).has('Pulley face pull'), true);
  assert.match(listSlot(w, ctx(w), 'add', 'Upper back').find((o) => o.name === 'Pulley face pull').off, /Already in/);
  assert.equal(untrainedSlots(w, rx.catalog).includes('Upper back'), false);
  assert.deepEqual(tabOrder(w, rx.catalog, 'add'), ['Push', 'Arms', 'Core', 'Legs', 'Pull', 'Upper back', 'Shoulders']);   // Pull, Upper back, Shoulders are trained today
  assert.equal(firstTab(w, rx.catalog, 'swap', 'Pulley face pull'), 'Upper back');
  // recents rank first
  const rec = listSlot(w, ctx(w, ['Chin-up']), 'add', 'Pull').filter((o) => !o.off);
  assert.equal(rec[0].name, 'Chin-up');
  // once squat is done the pulley is allowed again; on a press day it stays off until press is done
  w.cards.find((c) => c.key === 'squat').done = true;
  assert.equal(rackHolder(w, rx.rack_rule), null);
  assert.equal(listSlot(w, ctx(w), 'swap', 'Pull', 'x').find((o) => o.name === 'Pulley pulldown').off, '');
  assert.equal(addKey('Hammer curl', new Set(['hammer_curl'])), 'hammer_curl_2');
  assert.match(addKey('One-arm PowerBlock row!!', new Set()), /^[a-z0-9_]{1,32}$/);
});

test('review rows: server suggestions (rest + accessory) become Accept / Keep rows; swipe right accepts, left keeps', () => {
  const sg = [
    { id: 'rest:work:180:120', kind: 'rest', title: 'Work set rest', was: '3:00', now: '2:00', detail: 'Median 2:00', apply: { rest_targets: { work: 120 } } },
    { id: 'accessory:pulley-face-pull:S1', kind: 'accessory', title: 'Pulley face pull', was: '40 lb', now: '45 lb', detail: 'All 5 sets hit 15 reps.', apply: null },
  ];
  const rows = reviewRows({ suggestions: sg, decided: {} });
  assert.deepEqual(rows.map((r) => [r.kind, r.yes, r.no]), [['rest', 'Accept', 'Keep'], ['accessory', 'Accept', 'Keep']]);
  assert.deepEqual(decisionEvent(rows[0], true, 'p').payload, { suggestion: 'rest:work:180:120', kind: 'rest', decision: 'accept', apply: { rest_targets: { work: 120 } } });
  assert.deepEqual(decisionEvent(rows[1], true, 'p').payload, { suggestion: 'accessory:pulley-face-pull:S1', kind: 'accessory', decision: 'accept' });
  assert.equal(decisionEvent(rows[1], false, 'p').payload.decision, 'keep');
  assert.equal(reviewRows({ suggestions: sg, decided: { [sg[0].id]: 'accept' } }).length, 1);
  // a review row sits in the middle of a 3-slot strip, so both directions are open: finger right = dir -1 = accept, left = dir +1 = keep
  const row = { step: 360, i: 1, n: 3 };
  assert.deepEqual(decide({ ...row, dx: 150, v: 0 }), { commit: true, dir: -1 });
  assert.deepEqual(decide({ ...row, dx: -150, v: 0 }), { commit: true, dir: 1 });
  assert.deepEqual(decide({ ...row, dx: 40, v: 0 }), { commit: false, dir: -1 });
});

test('an accepted accessory bump from the server is where the stepper starts next time', () => {
  const body = JSON.parse(JSON.stringify(rx));
  const acc = body.accessories.find((a) => a.equipment === 'powerblock');
  const startOf = (b) => startWorkout(b, { sessionId: 'S2', now: 1e6, accW: { [acc.name]: 15 } }).w.cards.flatMap((c) => c.steps).find((s) => s.name === acc.name && !s.aux).startWeight;
  assert.equal(startOf(JSON.parse(JSON.stringify(rx))), 15);
  body.accessory_next = { [acc.name]: 17.5 };
  assert.equal(startOf(body), 17.5);
});
