import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildSteps, startWorkout, reduce, firstOpen, summary, ringFor, solvePlates, isActive } from '../src/logic/session.js';
import { restView, buzzDue, newRest, mmss } from '../src/logic/rest.js';
import { restoreWorkout, initialView } from '../src/logic/draft.js';

const state = JSON.parse(readFileSync(new URL('./fixtures/state_A.json', import.meta.url)));
const rx = state.next_session;
const fresh = () => startWorkout(JSON.parse(JSON.stringify(rx)), { sessionId: 'S1', now: 1_000_000 });
const T0 = 1_000_000;

test('steps: squat then bench, FSL sets alternate with the paired accessory, loose accessory last', () => {
  const steps = buildSteps(rx);
  assert.equal(steps[0].slot, 'squat:bar:1');
  const slots = steps.map((s) => s.slot);
  const i = slots.indexOf('squat:supplemental:1');
  assert.equal(slots[i + 1], 'face_pull:1');
  assert.equal(slots[i + 2], 'squat:supplemental:2');
  assert.equal(slots.indexOf('bench:warmup:1') > slots.indexOf('face_pull:5'), true);
  assert.equal(slots[slots.indexOf('bench:supplemental:1') + 1], 'one_arm_row:1');
  assert.deepEqual(slots.slice(-3), ['lateral_raise:1', 'lateral_raise:2', 'lateral_raise:3']);
  assert.equal(new Set(slots).size, slots.length);
  // every server slot appears exactly once
  const all = [...rx.lifts.flatMap((l) => l.sets.map((s) => s.slot)), ...rx.accessories.flatMap((a) => a.slots)];
  assert.deepEqual([...slots].sort(), [...all].sort());
});

test('steps: plates expand heaviest first; the AMRAP set carries its label', () => {
  const steps = buildSteps(rx);
  const w3 = steps.find((s) => s.slot === 'squat:work:3');
  assert.deepEqual(w3.plates, [25, 25, 15, 10, 5]);
  assert.equal(w3.amrap, true); assert.equal(w3.ringKind, 'amrap'); assert.equal(w3.amrapText, 'AMRAP @ 2 RIR'); assert.equal(w3.calibration, true);
  assert.equal(steps.find((s) => s.slot === 'squat:supplemental:1').ringKind, 'fsl');
  assert.equal(steps.find((s) => s.slot === 'face_pull:1').ringKind, 'partner');
  assert.equal(steps.find((s) => s.slot === 'lateral_raise:1').ringKind, 'work');
});

test('start emits session_started with the payload seq and key', () => {
  const { w, events } = fresh();
  assert.deepEqual(events.map((e) => [e.type, e.session_id, e.payload]), [['session_started', 'S1', { seq: 0, session_key: 'A' }]]);
  assert.equal(w.programId, 'newborn_531'); assert.equal(w.cur, 0); assert.deepEqual(w.draft, { weight: 45, reps: 5 });
  assert.equal(isActive(w), true);
});

test('complete logs a set event with the prescribed weight and starts the right rest', () => {
  let { w } = fresh();
  const r = reduce(w, { type: 'complete' }, { now: T0 + 5000 });
  assert.deepEqual(r.events.map((e) => [e.type, e.payload]), [['set_logged', { slot: 'squat:bar:1', reps: 5, weight: 45, prescribed_weight: 45 }]]);
  assert.equal(r.w.cur, 1);
  assert.equal(r.w.rest.target, rx.settings.rest_targets.bar);
  assert.equal(r.w.rest.startedAt, T0 + 5000);
});

test('stepper changes the draft; the logged event carries what was typed', () => {
  let { w } = fresh();
  w = reduce(w, { type: 'step', field: 'reps', dir: 1 }, { now: T0 }).w;
  w = reduce(w, { type: 'step', field: 'weight', dir: 1 }, { now: T0 }).w;
  assert.deepEqual(w.draft, { weight: 50, reps: 6 });
  const r = reduce(w, { type: 'complete' }, { now: T0 });
  assert.equal(r.events[0].payload.weight, 50); assert.equal(r.events[0].payload.reps, 6);
  // weight can never go below the bar
  let x = fresh().w;
  for (let i = 0; i < 4; i++) x = reduce(x, { type: 'step', field: 'weight', dir: -1 }, { now: T0 }).w;
  assert.equal(x.draft.weight, 45);
});

function logUpTo(w, slotExclusive, now = T0) {
  const steps = buildSteps(w.rx); let t = now;
  while (w.cur < steps.length && steps[w.cur].slot !== slotExclusive && !w.allDone) { t += 60000; w = reduce(w, { type: 'complete' }, { now: t }).w; }
  return w;
}

test('FSL goes straight into its partner with no rest; the partner starts the rest', () => {
  let { w } = fresh();
  w = logUpTo(w, 'squat:supplemental:1');
  const r1 = reduce(w, { type: 'complete' }, { now: T0 + 9e5 });
  assert.equal(r1.w.rest, w.rest ? null : null); // straight into the partner: rest cleared
  assert.equal(buildSteps(r1.w.rx)[r1.w.cur].slot, 'face_pull:1');
  const r2 = reduce(r1.w, { type: 'complete' }, { now: T0 + 9e5 + 1000 });
  assert.equal(r2.w.rest.target, rx.settings.rest_targets.accessory);
  // the accessory has no prescribed weight and logs no weight key until one is entered
  assert.ok(!('weight' in r2.events[0].payload)); assert.ok(!('prescribed_weight' in r2.events[0].payload));
});

test('accessory weight carries forward to the next set of the same accessory', () => {
  let { w } = fresh();
  w = logUpTo(w, 'squat:supplemental:1');
  w = reduce(w, { type: 'complete' }, { now: T0 + 9e5 }).w;               // FSL 1, now on face_pull:1
  w = reduce(w, { type: 'step', field: 'weight', dir: 1 }, { now: T0 }).w; // null -> 2.5
  assert.equal(w.draft.weight, 2.5);
  w = reduce(w, { type: 'complete' }, { now: T0 + 9e5 }).w;               // logs face pull 1 at 2.5, then FSL 2
  w = reduce(w, { type: 'complete' }, { now: T0 + 9e5 }).w;               // FSL 2, now face_pull:2
  assert.equal(buildSteps(w.rx)[w.cur].slot, 'face_pull:2'); assert.equal(w.draft.weight, 2.5);
});

test('back re-opens a logged set for correction; saving emits set_corrected and does not restart the rest', () => {
  let { w } = fresh();
  w = reduce(w, { type: 'complete' }, { now: T0 }).w;
  w = reduce(w, { type: 'complete' }, { now: T0 + 1000 }).w;
  const restBefore = JSON.stringify(w.rest);
  w = reduce(w, { type: 'back' }, { now: T0 + 2000 }).w;
  assert.equal(w.editing, true); assert.equal(w.cur, 1);
  w = reduce(w, { type: 'step', field: 'reps', dir: -1 }, { now: T0 }).w;
  const r = reduce(w, { type: 'complete' }, { now: T0 + 3000 });
  assert.deepEqual(r.events.map((e) => [e.type, e.payload]), [['set_corrected', { slot: 'squat:warmup:1', reps: 4, weight: 95 }]]);
  assert.equal(JSON.stringify(r.w.rest), restBefore);
  assert.equal(r.w.cur, 2); assert.equal(r.w.editing, false);
});

test('skip and skip warm-ups emit skipped events for the current lift only', () => {
  let { w } = fresh();
  const r = reduce(w, { type: 'skipWarmups' }, { now: T0 });
  assert.deepEqual(r.events.map((e) => e.payload.slot), ['squat:bar:1', 'squat:warmup:1', 'squat:warmup:2', 'squat:warmup:3']);
  assert.equal(buildSteps(rx)[r.w.cur].slot, 'squat:work:1');
  const s = reduce(r.w, { type: 'skip' }, { now: T0 });
  assert.deepEqual(s.events.map((e) => [e.type, e.payload.slot]), [['set_skipped', 'squat:work:1']]);
  assert.equal(reduce(s.w, { type: 'skipWarmups' }, { now: T0 }).events.length, 0);
});

test('AMRAP below the minimum is logged as missed; the event still carries the reps', () => {
  let { w } = fresh();
  w = logUpTo(w, 'squat:work:3');
  for (let i = 0; i < 2; i++) w = reduce(w, { type: 'step', field: 'reps', dir: -1 }, { now: T0 }).w;
  const r = reduce(w, { type: 'complete' }, { now: T0 });
  assert.equal(r.w.log['squat:work:3'].status, 'missed'); assert.equal(r.events[0].payload.reps, 3);
});

test('End: unlogged sets become skipped events, then session_ended with ended_early', () => {
  let { w } = fresh();
  w = reduce(w, { type: 'complete' }, { now: T0 }).w;
  const n = buildSteps(rx).length;
  const r = reduce(w, { type: 'end' }, { now: T0 + 60000 });
  assert.equal(r.events.length, (n - 1) + 1);
  assert.equal(r.events.slice(0, -1).every((e) => e.type === 'set_skipped'), true);
  assert.deepEqual(r.events.at(-1), { type: 'session_ended', session_id: 'S1', program_id: 'newborn_531', payload: { ended_early: true, minimum: false } });
  assert.equal(r.w.ended, true); assert.equal(isActive(r.w), false);
  assert.equal(reduce(r.w, { type: 'complete' }, { now: T0 }).events.length, 0);
});

test('full workout logged: allDone, End is not early', () => {
  let { w } = fresh();
  w = logUpTo(w, '__never__');
  assert.equal(w.allDone, true); assert.equal(firstOpen(w), -1);
  const r = reduce(w, { type: 'end' }, { now: T0 + 3e6 });
  assert.equal(r.events.length, 1); assert.equal(r.events[0].payload.ended_early, false);
  const sm = summary(r.w, T0 + 4e6);
  assert.equal(sm.skipped, 0); assert.equal(sm.done, sm.sets); assert.equal(sm.tops.length, 2);
});

test('ring shows the lift of the current step with its paired accessory', () => {
  const { w } = fresh();
  const r = ringFor(w);
  assert.equal(r.sets.length, 4 + 3 + 5 + 5);
  assert.equal(r.sets.filter((s) => s.kind === 'partner').length, 5);
  assert.equal(r.sets.filter((s) => s.state === 'current').length, 1);
});

test('plate solver loads pairs from the inventory, heaviest first', () => {
  const inv = rx.plates.inventory;
  assert.deepEqual(solvePlates(155, inv).plates, [45, 10]);
  assert.equal(solvePlates(155, inv).exact, true);
  assert.equal(solvePlates(46, inv).exact, false);
});

test('rest timer: absolute timestamps, pause and resume, same numbers after a restore', () => {
  const r = newRest({ now: 0, target: 180, after: 'x' });
  assert.equal(restView(r, 125_000).elapsed, 125);
  assert.equal(restView(r, 181_000).over, true);
  assert.equal(mmss(125), '2:05');
  const paused = { ...r, pausedAt: 60_000 };
  assert.equal(restView(paused, 600_000).elapsed, 60);
});

test('buzz: fires at the target and again at target + offset, once each; stale ones are marked silently', () => {
  let r = newRest({ now: 0, target: 180 });
  assert.deepEqual(buzzDue(r, 179_000), { fire: false, buzzes: 0 });
  let b = buzzDue(r, 181_000); assert.deepEqual(b, { fire: true, buzzes: 1 });
  r = { ...r, buzzes: 1 };
  assert.deepEqual(buzzDue(r, 182_000), { fire: false, buzzes: 1 });
  b = buzzDue(r, 180_000 + 181_000); assert.deepEqual(b, { fire: true, buzzes: 2 });
  // phone slept for ten minutes: nothing buzzes, both are marked handled
  assert.deepEqual(buzzDue({ ...r, buzzes: 0 }, 600_000), { fire: false, buzzes: 2 });
  assert.deepEqual(buzzDue(r, 181_000, { enabled: false }), { fire: false, buzzes: 1 });
  assert.deepEqual(buzzDue({ ...newRest({ now: 0, target: 60 }), pausedAt: 30_000 }, 99_000), { fire: false, buzzes: 0 });
  assert.deepEqual(buzzDue(newRest({ now: 0, target: 60 }), 60_500, { offsetS: 120 }), { fire: true, buzzes: 1 });
  assert.deepEqual(buzzDue({ ...newRest({ now: 0, target: 60 }), buzzes: 1 }, 179_000, { offsetS: 120 }), { fire: false, buzzes: 1 });
  assert.deepEqual(buzzDue({ ...newRest({ now: 0, target: 60 }), buzzes: 1 }, 181_000, { offsetS: 120 }), { fire: true, buzzes: 2 });
});

test('draft recovery: JSON round trip restores the same set, draft numbers and rest timer', () => {
  let { w } = fresh();
  w = logUpTo(w, 'squat:work:2', T0);
  w = reduce(w, { type: 'step', field: 'reps', dir: 1 }, { now: T0 }).w;
  const saved = JSON.parse(JSON.stringify(w));              // what IndexedDB hands back after a kill
  const { w: back, repaired } = restoreWorkout(saved);
  assert.deepEqual(repaired, []);
  assert.deepEqual(back, w);
  assert.equal(buildSteps(back.rx)[back.cur].slot, 'squat:work:2');
  assert.deepEqual(back.draft, w.draft);
  const t = w.rest.startedAt + 100_000;
  assert.deepEqual(restView(back.rest, t), restView(w.rest, t));
  assert.equal(initialView(back), 'workout');
});

test('draft recovery: ended or backgrounded workouts open Today; damage is repaired or refused, never thrown', () => {
  let { w } = fresh();
  assert.equal(initialView({ ...w, view: 'today' }), 'today');
  assert.equal(initialView(reduce(w, { type: 'end' }, { now: T0 }).w), 'today');
  assert.equal(initialView(null), 'today');
  assert.equal(restoreWorkout(null).w, null);
  assert.equal(restoreWorkout({ v: 99 }).reason, 'version');
  assert.equal(restoreWorkout({ v: 1, rx: {} }).reason, 'shape');
  const bad = { ...JSON.parse(JSON.stringify(w)), cur: 9999, draft: null, rest: { startedAt: 'x' } };
  const r = restoreWorkout(bad);
  assert.deepEqual(r.repaired, ['cur', 'draft', 'rest']);
  assert.equal(r.w.cur, 0); assert.equal(typeof r.w.draft.reps, 'number'); assert.equal(r.w.rest, null);
});
