import test from 'node:test';
import assert from 'node:assert/strict';
import { solvePlates, loadable, stepWeight, powerBlockLoadable, change, powerBlockWords, nearestLoadable } from '../src/logic/plates.js';

const INV = [45, 35, 25, 15, 10, 5, 2.5, 1.25].map((plate, i) => ({ plate, count: [6, 2, 4, 2, 4, 4, 4, 2][i] }));

test('barbell: plates per side from pairs, heaviest first; unloadable weights are flagged', () => {
  assert.deepEqual(solvePlates(155, INV), { plates: [45, 10], exact: true });
  assert.equal(solvePlates(46, INV).exact, false);
  assert.equal(loadable('barbell', 45, INV), true);
  assert.equal(loadable('barbell', 44, INV), false);
  assert.equal(loadable('barbell', 47.5, INV), true);     // 1.25 pair
  assert.equal(loadable('barbell', 592.5, INV), false);   // above the heaviest loadable weight
  assert.equal(loadable('barbell', 587.5, INV), true);
});

test('barbell stepper skips what the plates cannot make and never goes under the bar', () => {
  assert.equal(stepWeight('barbell', 45, -1, 5, INV), 45);
  assert.equal(stepWeight('barbell', 45, 1, 5, INV), 50);
  assert.equal(stepWeight('barbell', 585, 1, 5, INV), 585);  // 590 is not loadable, nothing above
  const small = [{ plate: 45, count: 2 }, { plate: 10, count: 2 }];
  assert.equal(stepWeight('barbell', 135, 1, 5, small), 155); // 140..150 cannot be made: 45+10 per side is 155
  assert.equal(stepWeight('barbell', 155, -1, 5, small), 135);
});

test('PowerBlock: 5 to 50 lb, adders of 2.5 up to two, nothing above 50', () => {
  const ok = [5, 7.5, 10, 15, 17.5, 20, 25, 27.5, 30, 35, 37.5, 40, 45, 47.5, 50];
  for (let w = 0; w <= 55; w += 2.5) assert.equal(powerBlockLoadable(w), ok.includes(w), String(w));
  assert.equal(stepWeight('powerblock', 10, 1, 2.5, INV), 15);
  assert.equal(stepWeight('powerblock', 15, -1, 2.5, INV), 10);
  assert.equal(stepWeight('powerblock', 50, 1, 2.5, INV), 50);
  assert.equal(stepWeight('powerblock', null, 1, 2.5, INV), 5);
  assert.equal(stepWeight('powerblock', 5, -1, 2.5, INV), null);
  assert.equal(powerBlockWords(45), 'Green pin');
  assert.equal(powerBlockWords(47.5), 'Green pin + 1 adder');
});

test('pulley: base 0, split over two sides; bodyweight has no weight', () => {
  assert.deepEqual(solvePlates(40, INV, { base: 0 }), { plates: [15, 5], exact: true });
  assert.equal(stepWeight('pulley', null, 1, 2.5, INV), 2.5);
  assert.equal(stepWeight('pulley', 2.5, -1, 2.5, INV), null);
  assert.equal(stepWeight('bodyweight', null, 1, 2.5, INV), null);
});

test('change: remove from the outside in, then add', () => {
  assert.deepEqual(change([25, 10], [25, 25]), { remove: [10], add: [25] });
  assert.deepEqual(change([], [45]), { remove: [], add: [45] });
  assert.equal(nearestLoadable('barbell', 46, INV), 45);
});
