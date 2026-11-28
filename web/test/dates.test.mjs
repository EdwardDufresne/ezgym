import test from 'node:test';
import assert from 'node:assert/strict';
import { dayLabel, shortDate, fullDate } from '../src/logic/dates.js';

test('one date format: day before month, no commas', () => {
  const iso = new Date(2026, 10, 23, 12).toISOString();   // Mon 23 Nov 2026, local noon
  assert.equal(dayLabel(iso), 'Mon 23 Nov');
  assert.equal(shortDate(iso), '23 Nov');
  assert.equal(fullDate(new Date(2026, 10, 28, 12).getTime()), 'Sat 28 Nov 2026');
  assert.equal(dayLabel('garbage'), ''); assert.equal(shortDate(null), ''); assert.equal(fullDate(undefined), '');
});
