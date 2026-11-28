import test from 'node:test';
import assert from 'node:assert/strict';
import { timelineBlocks, tmRows, groupByWeek, topSet, workLine, resultLine, fslLine, chartModel, tmChain } from '../src/logic/program.js';
import { routeBack } from '../src/logic/back.js';

const cache = {
  position: { block_key: 'leader_2', wave: 1, wave_number: 2, waves_in_block: 3, session_key: 'B', macro_cycle: 0 },
  blocks: [{ key: 'leader_1', name: 'Leader 1', waves: 3, first_seq: 0, last_seq: 5 }, { key: 'leader_2', name: 'Leader 2', waves: 3, first_seq: 6, last_seq: 11 },
    { key: 'deload', name: '7th-week deload', waves: 1, first_seq: 12, last_seq: 13 }],
  tms: { squat: { tm: 250, source: 'accepted' }, bench: { tm: 185, source: 'initial' }, deadlift: { tm: 315, source: 'manual' }, press: { tm: 105, source: 'initial' } },
};

test('timeline: done, you are here with the week bar, future', () => {
  const t = timelineBlocks(cache);
  assert.deepEqual(t.map((b) => b.state), ['done', 'current', 'future']);
  assert.equal(t[1].here, 'week 2 of 3 · Session B');
  assert.deepEqual(t[1].weekBar, ['done', 'current', 'todo']);
  assert.equal(t[0].weekBar, undefined);
  assert.equal(t[2].detail, '1 week · 2 sessions');
});

test('timeline without a cache is empty, not a crash', () => assert.deepEqual(timelineBlocks(null), []));

test('tm rows keep the lift order and say where the TM came from', () => {
  const r = tmRows(cache);
  assert.deepEqual(r.map((x) => x.lift), ['squat', 'bench', 'deadlift', 'press']);
  assert.deepEqual(r.map((x) => x.meta), ['Accepted', 'Starting max', 'Set by hand', 'Starting max']);
});

test('sessions group by week in order', () => {
  const g = groupByWeek([{ wave_number: 1, seq: 0 }, { wave_number: 1, seq: 1 }, { wave_number: 2, seq: 2 }]);
  assert.deepEqual(g.map((x) => [x.week, x.sessions.length]), [[1, 2], [2, 1]]);
});

const lift = { work: [{ weight: 205, reps: 5 }, { weight: 230, reps: 5 }, { weight: 255, reps: 5, amrap: true }], fsl: { sets: 3, reps: 5, weight: 205 }, result: null };
test('prescribed lines: top set shows the + on an AMRAP, FSL line, no result', () => {
  assert.deepEqual(topSet(lift), { text: '255\u2009×\u20095+', lifted: false, amrap: true });
  assert.equal(workLine(lift), '205 × 5 · 230 × 5 · 255 × 5+');
  assert.equal(fslLine(lift), '3 × 5 @ 205');
  assert.equal(resultLine(lift), '');
});
test('a result wins over the prescription on the row', () => {
  const l = { ...lift, result: { best: { weight: 255, reps: 9, e1rm: 331.5 }, work: [{ weight: 205, reps: 5 }, { weight: 230, reps: 5, skipped: false }, { weight: 255, reps: null, skipped: true }] } };
  assert.deepEqual(topSet(l), { text: '255\u2009×\u20099', lifted: true, amrap: false });
  assert.equal(resultLine(l), '205 × 5 · 230 × 5 · skipped');
});

test('chart: nothing to draw without a finished session', () => assert.equal(chartModel([], 240), null));

test('chart is to scale: higher e1RM is higher on screen, x follows the session number, TM steps, ticks are round', () => {
  const pts = [{ seq: 0, e1rm: 239.2, tm: 240, date: 'a' }, { seq: 2, e1rm: 260, tm: 240, date: 'b' }, { seq: 4, e1rm: 275, tm: 250, date: 'c' }];
  const m = chartModel(pts, 250);
  assert.ok(m.dots[0].y > m.dots[1].y && m.dots[1].y > m.dots[2].y, 'y is inverted: bigger numbers sit higher');
  assert.ok(Math.abs((m.dots[1].x - m.dots[0].x) - (m.dots[2].x - m.dots[1].x)) < 1e-6, 'seq 2 is halfway between 0 and 4');
  assert.ok(m.ticks.every((t) => t.v % 5 === 0) && m.yMin <= 239.2 && m.yMax >= 275);
  for (const d of m.dots) assert.ok(d.x >= m.pad.l && d.x <= m.width - m.pad.r && d.y >= m.pad.t && d.y <= m.height - m.pad.b);
  // linear y: the gap between two dots in pixels is proportional to the lb difference
  const k1 = (m.dots[0].y - m.dots[1].y) / (260 - 239.2), k2 = (m.dots[1].y - m.dots[2].y) / (275 - 260);
  assert.ok(Math.abs(k1 - k2) < 1e-6);
  assert.match(m.tmPath, /^M[\d.]+ [\d.]+H[\d.]+V[\d.]+/);
  assert.ok(m.tmPath.endsWith(`H${(m.width - m.pad.r).toFixed(1)}`), 'the TM line runs on to the right edge');
});

test('chart: a TM that moved since the last session closes the line one step later', () => {
  const m = chartModel([{ seq: 0, e1rm: 240, tm: 240 }, { seq: 1, e1rm: 250, tm: 240 }], 250);
  assert.equal(m.tmEnd.tm, 250);
  assert.ok(m.tmEnd.x > m.dots[1].x);
});

test('chart: one point still draws', () => {
  const m = chartModel([{ seq: 0, e1rm: 239.2, tm: 240 }], 240);
  assert.equal(m.dots.length, 1);
  assert.ok(Number.isFinite(m.dots[0].x) && Number.isFinite(m.dots[0].y));
  assert.ok(m.dots[0].x > m.pad.l && m.dots[0].x < m.width - m.pad.r, 'a lone point is not pinned to the axis');
  assert.match(m.tmPath, /^M[\d.]+ [\d.]+H[\d.]+$/, 'a lone session still draws a TM line');
});

test('chart: a TM bump after the last session ends as a run to the edge, not a zero-length step', () => {
  const m = chartModel([{ seq: 0, e1rm: 240, tm: 240 }, { seq: 1, e1rm: 250, tm: 240 }], 250);
  const tail = m.tmPath.match(/H([\d.]+)V([\d.]+)H([\d.]+)$/);
  assert.ok(tail && Number(tail[3]) > Number(tail[1]), 'the new level has length');
});

test('tm chain keeps the last values', () => assert.deepEqual(tmChain([{ tm: 1 }, { tm: 2 }, { tm: 3 }, { tm: 4 }], 3), [2, 3, 4]));

test('Android back: an opened session or the cover Maxes list collapses first, then the screen pops', () => {
  const base = { dialog: null, sheet: null, sheetMore: false, view: 'programBlock', screen: 'cards', editing: false, navDepth: 1 };
  assert.deepEqual(routeBack({ ...base, inline: true }), { type: 'collapse' });
  assert.deepEqual(routeBack(base), { type: 'pop' });
  assert.deepEqual(routeBack({ ...base, view: 'program', navDepth: 0, inline: true }), { type: 'collapse' });
  assert.deepEqual(routeBack({ ...base, view: 'program', navDepth: 0 }), { type: 'tab', to: 'today' });
  assert.deepEqual(routeBack({ ...base, dialog: 'x', inline: true }), { type: 'closeDialog' });
});

test('prefetch: warms every block (with the macro cycle) and every lift, in order', async () => {
  const { prefetchProgram } = await import('../src/logic/program.js');
  const calls = [], got = [];
  const ok = { status: 200, type: 'basic', contentType: 'application/json' };
  const n = await prefetchProgram({ ...cache, position: { ...cache.position, macro_cycle: 2 } }, {
    fetchBlock: async (k, c) => { calls.push(`b:${k}:${c}`); return { res: ok, json: { k } }; },
    fetchLift: async (l) => { calls.push(`l:${l}`); return { res: ok, json: { l } }; },
    classify: (r) => (r && r.status === 200 ? 'ok' : 'offline'),
    onData: (kind, key) => got.push(`${kind}:${key}`),
  });
  assert.equal(n, 7);
  assert.deepEqual(calls.slice(0, 4), ['b:leader_1:2', 'b:leader_2:2', 'b:deload:2', 'l:squat']);
  assert.equal(got.length, 7);
});

test('prefetch: stops at the first failure and never throws', async () => {
  const { prefetchProgram } = await import('../src/logic/program.js');
  let calls = 0;
  const n = await prefetchProgram(cache, {
    fetchBlock: async () => { calls++; return { res: null, json: null }; },
    fetchLift: async () => { calls++; throw new Error('x'); },
    classify: () => 'offline',
  });
  assert.equal(n, 0); assert.equal(calls, 1);
  assert.equal(await prefetchProgram(null, {}), 0);
});

test('chart x axis is dates (first and last session), the best point is marked and rounded', () => {
  const m = chartModel([{ seq: 0, e1rm: 239.2, tm: 240, date: '2026-09-09T12:00:00Z' }, { seq: 3, e1rm: 262.6, tm: 240, date: '2026-11-25T12:00:00Z' }, { seq: 5, e1rm: 255, tm: 240, date: '2026-11-27T12:00:00Z' }], 250);
  assert.deepEqual(m.xTicks.map((t) => t.label), ['9 Sep', '27 Nov']);
  assert.equal(m.best.seq, 3); assert.equal(m.best.label, '263');
  assert.equal(chartModel([{ seq: 0, e1rm: 240, tm: 240 }], 240).xTicks[0].label, '#1', 'no date: the session number');
});
