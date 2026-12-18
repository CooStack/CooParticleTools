import assert from 'node:assert/strict';
import test from 'node:test';
import { makeTimelineClipboard, planTimelineMove, planTimelinePaste, timelineRange } from '../src/modules/display/timeline-selection.ts';

const key = (tick, value = tick) => ({ tick, value, interpolation: 'linear' });
const track = (property, ticks) => ({ nodeId: 'node', property, keys: ticks.map(tick => key(tick)) });

test('display timeline plans cross-track moves and rejects collisions as one transaction', () => {
  const a = track('position', [2, 8]);
  const b = track('rotation', [4]);
  const refs = [{ track: a, key: a.keys[0] }, { track: b, key: b.keys[0] }];
  assert.deepEqual(timelineRange(refs), { start: 2, end: 4 });
  const plan = planTimelineMove(refs, 3, 20);
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.moves.map(move => move.to), [5, 7]);
  assert.equal(planTimelineMove(refs, 6, 20).reason, 'collision');
  assert.equal(planTimelineMove(refs, -3, 20).reason, 'range');
});

test('display timeline clipboard preserves tracks, offsets and immutable values', () => {
  const a = track('position', [2]);
  const b = track('rotation', [5]);
  const copied = makeTimelineClipboard([{ track: a, key: a.keys[0] }, { track: b, key: b.keys[0] }]);
  assert.deepEqual(copied.map(item => [item.property, item.offset]), [['position', 0], ['rotation', 3]]);
  const paste = planTimelinePaste(copied, [a, b], 'node', 10, 20);
  assert.equal(paste.ok, true);
  assert.deepEqual(paste.entries.map(entry => entry.tick), [10, 13]);
  assert.equal(planTimelinePaste(copied, [a, b], 'node', 0, 2).reason, 'range');
  assert.equal(planTimelinePaste(copied, [a, b], 'node', 2, 20).reason, 'collision');
});
