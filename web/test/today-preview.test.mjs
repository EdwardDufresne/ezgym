// Today: the top-sets preview line and the one-line summary of the finished session.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { topSetsLine, doneCheckLine } from '../src/ui/today.js';

const rx = JSON.parse(readFileSync(new URL('./fixtures/state_A.json', import.meta.url))).next_session;

test('top sets line: each main lift\'s AMRAP set through the shared formatter, with the + sign', () => {
  assert.equal(topSetsLine(rx), 'Squat 205 × 5+ · Bench 152.5 × 5+');
  // Anchor weeks send the top set as kind 'amrap' with no work-kind set after it
  const anchor = { lifts: [{ lift: 'press', name: 'Overhead press', sets: [{ kind: 'work', weight: 80, reps: 5, main: true }, { kind: 'amrap', weight: 90, reps: 5, amrap: true, main: true }] }] };
  assert.equal(topSetsLine(anchor), 'Press 90 × 5+');
  // no AMRAP set: the last work set, no plus
  assert.equal(topSetsLine({ lifts: [{ lift: 'deadlift', name: 'Deadlift', sets: [{ kind: 'work', weight: 275, reps: 5, main: true }] }] }), 'Deadlift 275 × 5');
  assert.equal(topSetsLine(null), '');
});

test('the finished session folds into one check-mark line', () => {
  assert.equal(doneCheckLine({ title: 'Session A', done: 14, acc: 0, skipped: 14 }), '✓ Session A done · 14 work sets · 14 skipped');
  assert.equal(doneCheckLine({ title: 'Session B', done: 16, acc: 13, skipped: 0 }), '✓ Session B done · 16 work sets · 13 accessory');
});

