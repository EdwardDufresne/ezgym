import test from 'node:test';
import assert from 'node:assert/strict';
import { decideUpdate, shouldReloadOnControllerChange } from '../src/logic/update-gate.js';
import { routeBack, mayClose, backLabel } from '../src/logic/back.js';

test('update gate: nothing waiting means nothing to do', () => {
  assert.equal(decideUpdate({ hasWaiting: false, workoutActive: false, moment: 'launch' }), 'none');
});
test('update gate: a workout in progress always waits, at any moment', () => {
  for (const moment of ['launch', 'foreground', 'idle', 'workout-ended']) assert.equal(decideUpdate({ hasWaiting: true, workoutActive: true, moment }), 'wait');
});
test('update gate: applies at launch and when coming back to the foreground, never at End or while idle on Today', () => {
  assert.equal(decideUpdate({ hasWaiting: true, workoutActive: false, moment: 'launch' }), 'apply');
  assert.equal(decideUpdate({ hasWaiting: true, workoutActive: false, moment: 'foreground' }), 'apply');
  assert.equal(decideUpdate({ hasWaiting: true, workoutActive: false, moment: 'workout-ended' }), 'wait');
  assert.equal(decideUpdate({ hasWaiting: true, workoutActive: false, moment: 'idle' }), 'wait');
});
test('controller change reloads only an update we applied, never mid-workout, never on first install', () => {
  assert.equal(shouldReloadOnControllerChange({ hadController: false, workoutActive: false, appliedByUs: true }), false);
  assert.equal(shouldReloadOnControllerChange({ hadController: true, workoutActive: true, appliedByUs: true }), false);
  assert.equal(shouldReloadOnControllerChange({ hadController: true, workoutActive: false, appliedByUs: false }), false);
  assert.equal(shouldReloadOnControllerChange({ hadController: true, workoutActive: false, appliedByUs: true }), true);
});

const base = { dialog: null, sheet: null, sheetMore: false, view: 'today', screen: 'cards', editing: false, navDepth: 0, workoutActive: false };
test('back: dialogs and sheets close first, whatever screen is up', () => {
  assert.equal(routeBack({ ...base, view: 'workout', dialog: 'end' }).type, 'closeDialog');
  assert.equal(routeBack({ ...base, view: 'today', dialog: 'exitApp' }).type, 'closeDialog');
  assert.equal(routeBack({ ...base, view: 'workout', sheet: 'x' }).type, 'closeSheet');
});
test('back: ring -> cancels a correction or asks "Back to the cards?"; cards -> asks to leave; never silent', () => {
  assert.equal(routeBack({ ...base, view: 'workout', screen: 'ring', editing: true }).type, 'cancelEdit');
  assert.deepEqual(routeBack({ ...base, view: 'workout', screen: 'ring' }), { type: 'ask', dialog: 'leaveRing' });
  assert.deepEqual(routeBack({ ...base, view: 'workout', screen: 'cards' }), { type: 'ask', dialog: 'leaveWorkout' });
  assert.equal(routeBack({ ...base, view: 'workout', screen: 'ring', sheet: 'swap', sheetMore: true }).type, 'pickBack');
  assert.equal(routeBack({ ...base, view: 'workout', screen: 'ring', sheet: 'swap' }).type, 'closeSheet');
  assert.equal(routeBack({ ...base, view: 'workout', screen: 'cards', sheet: 'add', sheetMore: true }).type, 'closeSheet');
  assert.deepEqual(routeBack({ ...base, view: 'complete' }), { type: 'ask', dialog: 'leaveComplete' });
});
test('back: sub-screens pop, other roots go to Today, only Today asks to close', () => {
  assert.equal(routeBack({ ...base, view: 'settings', navDepth: 1 }).type, 'pop');
  assert.deepEqual(routeBack({ ...base, view: 'history' }), { type: 'tab', to: 'today' });
  assert.deepEqual(routeBack({ ...base, view: 'today' }), { type: 'ask', dialog: 'exitApp' });
});
test('back: every state routes to something other than closing; only exitApp on Today may close', () => {
  const views = ['today', 'workout', 'complete', 'settings', 'history'];
  for (const view of views) for (const dialog of [null, 'x']) for (const sheet of [null, 's']) for (const editing of [false, true]) for (const navDepth of [0, 1]) {
    const a = routeBack({ dialog, sheet, view, editing, navDepth, workoutActive: true });
    assert.notEqual(a.type, 'close');
    if (view !== 'today') assert.notEqual(a.dialog, 'exitApp');
    assert.equal(mayClose('exitApp', view), view === 'today');
  }
  assert.equal(mayClose('leaveWorkout', 'today'), false);
});

test('the Complete summary still counts as a workout on screen: no apply on foreground return', () => {
  // main.js passes workoutActive = !!app.w, which stays true on the Complete view after End
  assert.equal(decideUpdate({ hasWaiting: true, workoutActive: true, moment: 'foreground' }), 'wait');
  assert.equal(shouldReloadOnControllerChange({ hadController: true, workoutActive: true, appliedByUs: true }), false);
});

test('backLabel: a Back button names the screen it returns to, and falls back to Back', () => {
  assert.equal(backLabel('today'), 'Today'); assert.equal(backLabel('history'), 'History'); assert.equal(backLabel('program'), 'Program');
  assert.equal(backLabel('print'), 'Paper copy'); assert.equal(backLabel(undefined), 'Back'); assert.equal(backLabel('nope'), 'Back');
});
