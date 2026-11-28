import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applySettings, overlayPending, restTarget, stepRest, restRows, restChange, plateRows, plateChange, incrementRows, stepIncrement, stepOffset,
  accessoryRows, accessoryOptions, accessoryChange, programRows,
} from '../src/logic/settings.js';
import { startWorkout, reduce } from '../src/logic/session.js';
import { readFileSync } from 'node:fs';

const program = {
  id: 'p', lifts: [{ key: 'squat', name: 'Squat', step: 5, tm_increment: 10 }, { key: 'bench', name: 'Bench press', step: 2.5, tm_increment: 5 }],
  accessories: [
    { key: 'face_pull', name: 'Pulley face pull', slot: 'Upper back', session_key: 'A', lifts: ['squat', 'bench'], pairs_with: 'bench' },
    { key: 'row', name: 'One-arm PowerBlock row', slot: 'Pull', session_key: 'A', lifts: ['squat', 'bench'], pairs_with: 'squat' },
    { key: 'raise', name: 'PowerBlock lateral raise', slot: 'Shoulders', session_key: 'A', lifts: ['squat', 'bench'], pairs_with: null },
  ],
};
const base = {
  rest_targets: { bar: 60, warmup: 60, work: 180, amrap: 240, supplemental: 120, accessory: 75, 'squat:work': 210 },
  increments: { squat: 10, bench: 5 }, default_accessories: {}, rest_buzz: true, second_buzz_offset_s: 180, keep_awake: true, program: 'p',
  plate_inventory: [{ plate: 25, count: 4 }, { plate: 45, count: 6 }],
};

test('applySettings mirrors the server merge: dicts merge key by key, null clears a default, the plate list replaces and sorts', () => {
  const s = applySettings(base, { rest_targets: { work: 200 }, increments: { bench: 2.5 }, default_accessories: { row: 'Chin-up' }, rest_buzz: false });
  assert.equal(s.rest_targets.work, 200); assert.equal(s.rest_targets.warmup, 60); assert.equal(s.increments.squat, 10); assert.equal(s.increments.bench, 2.5);
  assert.deepEqual(s.default_accessories, { row: 'Chin-up' }); assert.equal(s.rest_buzz, false);
  assert.deepEqual(applySettings(s, { default_accessories: { row: null } }).default_accessories, {});
  assert.deepEqual(applySettings(base, { plate_inventory: [{ plate: 5, count: 1 }, { plate: 10, count: 2 }] }).plate_inventory.map((p) => p.plate), [10, 5]);
  assert.equal(base.rest_targets.work, 180, 'the input is not mutated');
  assert.equal(applySettings(base, { program: 'q' }).program, 'q');
});

test('overlayPending keeps taps the server has not seen on top of a fresh snapshot', () => {
  const out = [
    { status: 'pending', event: { type: 'settings_changed', payload: { changes: { increments: { squat: 15 } } } } },
    { status: 'accepted', event: { type: 'settings_changed', payload: { changes: { increments: { squat: 99 } } } } },
    { status: 'pending', event: { type: 'set_logged', payload: {} } },
    { status: 'pending', event: { type: 'settings_changed', payload: { changes: { increments: { squat: 20 } } } } },
  ];
  assert.equal(overlayPending(base, out).increments.squat, 20);
  assert.equal(overlayPending(base, []).increments.squat, 10);
});

test('rest targets: a lift override beats the global kind; steppers move 15 s inside 0:30-10:00', () => {
  assert.equal(restTarget(base, 'squat', 'work'), 210);
  assert.equal(restTarget(base, 'bench', 'work'), 180);
  assert.equal(restTarget(base, 'bench', 'supplemental'), 120);
  assert.equal(restTarget({}, 'bench', 'work'), 90);
  assert.equal(stepRest(210, 1), 225); assert.equal(stepRest(210, -1), 195);
  assert.equal(stepRest(30, -1), 30); assert.equal(stepRest(600, 1), 600);
  assert.equal(stepRest(187, 1), 195, 'an odd value snaps to the 15 s grid');
});

test('restRows: work and FSL per lift, then AMRAP, warm-up and accessory; warm-up also moves the empty-bar rest', () => {
  const rows = restRows(base, program);
  assert.deepEqual(rows.map((r) => r.key), ['squat:work', 'squat:supplemental', 'bench:work', 'bench:supplemental', 'amrap', 'warmup', 'accessory']);
  assert.deepEqual(rows.map((r) => r.value), [210, 120, 180, 120, 240, 60, 75]);
  assert.deepEqual(rows.map((r) => r.label).slice(0, 2), ['Squat work', 'Squat FSL']);
  assert.deepEqual(restChange('warmup', 75), { rest_targets: { warmup: 75, bar: 75 } });
  assert.deepEqual(restChange('bench:work', 195), { rest_targets: { 'bench:work': 195 } });
});

test('plates: totals with pairs, steppers step by one inside 0-24 and send the whole inventory', () => {
  assert.deepEqual(plateRows(base).map((p) => [p.plate, p.count, p.pairs]), [[45, 6, 3], [25, 4, 2]]);
  assert.deepEqual(plateRows({ plate_inventory: [{ plate: 15, count: 3 }] })[0].pairs, 1, 'a stray plate is not a pair');
  assert.deepEqual(plateChange(base, 25, 1).plate_inventory, [{ plate: 25, count: 5 }, { plate: 45, count: 6 }]);
  assert.equal(plateChange({ plate_inventory: [{ plate: 25, count: 0 }] }, 25, -1), null);
  assert.equal(plateChange({ plate_inventory: [{ plate: 25, count: 24 }] }, 25, 1), null);
  assert.equal(plateChange(base, 99, 1), null);
});

test('increments step by the lift rounding step, between one step and eight', () => {
  const rows = incrementRows(base, program);
  assert.deepEqual(rows.map((r) => [r.key, r.value, r.step]), [['squat', 10, 5], ['bench', 5, 2.5]]);
  assert.equal(stepIncrement(10, 5, 1), 15); assert.equal(stepIncrement(5, 5, -1), 5); assert.equal(stepIncrement(40, 5, 1), 40);
  assert.equal(stepIncrement(2.5, 2.5, -1), 2.5); assert.equal(stepIncrement(5, 2.5, 1), 7.5);
  assert.equal(stepOffset(180, 1), 210); assert.equal(stepOffset(0, -1), 0); assert.equal(stepOffset(1800, 1), 1800);
});

test('default accessories: rows per prescribed accessory, options of the slot, rack rule only where the accessory pairs with a rack lift', () => {
  const rows = accessoryRows({ default_accessories: { raise: 'Pulley lateral raise' } }, program);
  assert.deepEqual(rows.map((r) => [r.key, r.slot, r.current, r.isDefault]), [['face_pull', 'Upper back', 'Pulley face pull', false], ['row', 'Pull', 'One-arm PowerBlock row', false], ['raise', 'Shoulders', 'Pulley lateral raise', true]]);
  const catalog = [
    { name: 'Chin-up', slot: 'Pull', equipment: 'bodyweight' }, { name: 'Pulley pulldown', slot: 'Pull', equipment: 'pulley' },
    { name: 'One-arm PowerBlock row', slot: 'Pull', equipment: 'powerblock' }, { name: 'Pulley face pull', slot: 'Upper back', equipment: 'pulley' },
  ];
  const rule = { equipment: 'pulley', lifts: ['squat', 'press'] };
  const pull = accessoryOptions(rows[1], catalog, rule);
  assert.deepEqual(pull.map((o) => o.name), ['One-arm PowerBlock row', 'Chin-up', 'Pulley pulldown'], 'the current one first, switched-off ones last');
  assert.match(pull[2].off, /pulley with the Squat/i); assert.equal(pull[1].off, null);
  assert.equal(accessoryOptions(rows[0], catalog, rule).every((o) => !o.off), true, 'the face pull pairs with the bench: allowed');
  assert.deepEqual(accessoryChange(rows[1], 'Chin-up'), { default_accessories: { row: 'Chin-up' } });
  assert.deepEqual(accessoryChange(rows[1], 'One-arm PowerBlock row'), { default_accessories: { row: null } }, 'the program own choice clears the default');
});

test('programRows flags the one in use', () => {
  const r = programRows([{ id: 'a' }, { id: 'b' }], 'b');
  assert.deepEqual(r.map((x) => x.active), [false, true]);
});

test('the workout reads each lift own rest target, and falls back to the global kind', () => {
  const rx = JSON.parse(readFileSync(new URL('./fixtures/state_A.json', import.meta.url))).next_session;
  const logUntil = (settings, slot) => {
    let w = startWorkout(JSON.parse(JSON.stringify(rx)), { sessionId: 'S', now: 1000 }).w, t = 2000;
    w = reduce(w, { type: 'openCard' }, { now: t, settings, newId: () => 'x' }).w;
    for (let g = 0; g < 30; g++) {
      const c = w.cards[w.focus], step = c.steps[c.cur];
      w = reduce(w, { type: 'complete' }, { now: (t += 1000), settings, newId: () => 'x' }).w;
      if (step.slot === slot) return w.rest.target;
    }
    throw new Error('slot not reached ' + slot);
  };
  const g = { rest_targets: { bar: 60, warmup: 60, work: 180, amrap: 240, supplemental: 120, accessory: 75 } };
  const per = { rest_targets: { ...g.rest_targets, 'squat:work': 240, 'squat:supplemental': 90 } };
  assert.equal(logUntil(per, 'squat:work:1'), 240, 'squat work uses its own 4:00');
  assert.equal(logUntil(g, 'squat:work:1'), 180, 'no override: the global work target');
  assert.equal(logUntil(per, 'squat:warmup:1'), 60);
  assert.equal(logUntil({ rest_targets: { ...per.rest_targets, amrap: 300 } }, 'squat:work:3'), 300, 'the AMRAP set keeps its own global target');
});

test('settings.js is precached so Settings works offline', () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.match(sw, /"src\/logic\/settings\.js"/);
});

test('restRows: the global AMRAP row is "AMRAP set", not "Top set (AMRAP)" (which clashes with the cards\' TOP SET)', () => {
  const rows = restRows(base, program);
  assert.ok(rows.some((r) => r.key === 'amrap' && r.label === 'AMRAP set'));
  assert.ok(!rows.some((r) => /Top set/.test(r.label)));
});
