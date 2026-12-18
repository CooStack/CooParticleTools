import assert from 'node:assert/strict';
import test from 'node:test';
import { cloneTimelineKey, duplicateStart, makeTimelineClipboard, planTimelineMove, planTimelinePaste, timelineRange } from '../src/modules/display/timeline-selection.ts';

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
  assert.equal(planTimelineMove(refs, 17, 20).reason, 'range');
  assert.equal(planTimelineMove(refs, 0.5, 20).reason, 'range');
  assert.deepEqual(a.keys.map(k => k.tick), [2, 8]);
  assert.deepEqual(b.keys.map(k => k.tick), [4]);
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

test('a move may reuse vacated slots but not one occupied by an unselected neighbour', () => {
  const a = track('scale', [1, 2, 3, 5]);
  const refs = a.keys.slice(0, 3).map(key => ({ track: a, key }));
  assert.deepEqual(planTimelineMove(refs, 1, 5).moves.map(m => m.to), [2, 3, 4]);
  assert.deepEqual(planTimelineMove(refs, 2, 5).moves, []);
  assert.deepEqual(planTimelineMove(refs, -1, 5).moves.map(m => m.to), [0, 1, 2]);
});

test('clipboard detaches vectors, block states and Bezier handles at copy and paste time', () => {
  const a = track('position', [8]);
  const b = track('state', [2]);
  Object.assign(a.keys[0], { value: {x:1,y:2,z:3}, interpolation:'bezier', handles:[.25,0,.7,1] });
  Object.assign(b.keys[0], { value: {axis:'y'}, interpolation:'hold' });
  const items = makeTimelineClipboard([a, b].map(t => ({track:t, key:t.keys[0]})));
  a.keys[0].value.x = 10;
  a.keys[0].handles[0] = .9;
  b.keys[0].value.axis = 'z';
  const [vector, state] = items.map(item => cloneTimelineKey(item, item.offset));
  assert.deepEqual(vector, {tick:6, value:{x:1,y:2,z:3}, interpolation:'bezier', handles:[.25,0,.7,1]});
  assert.deepEqual(state, {tick:0, value:{axis:'y'}, interpolation:'hold'});
  vector.value.x = 5;
  vector.handles[0] = .5;
  state.value.axis = 'x';
  assert.equal(items[0].value.x, 1);
  assert.equal(items[0].handles[0], .25);
  assert.equal(items[1].value.axis, 'y');
});

test('duplicate wraps at the end, fits all tracks and reports a full span', () => {
  const a = track('position', [2, 8]);
  const b = track('rotation', [4, 10]);
  const items = makeTimelineClipboard([a, b].map(t => ({track:t, key:t.keys[1]})));
  assert.equal(duplicateStart(items, [a, b], 11, 10), 0);
  assert.equal(duplicateStart(items, [a, b], 2, 10), 3);
  assert.equal(duplicateStart(items, [track('rotation', [2, 3])], 1, 3), undefined);
  const partial = planTimelinePaste(items, [a, track('rotation', [5])], 'node', 3, 10);
  assert.deepEqual(partial.entries, []);
  assert.equal(partial.reason, 'collision');
});
