import test from 'node:test';
import assert from 'node:assert/strict';
import { compositionMoveMask, compositionMoveSnap } from '../public/legacy/assets/composition_builder/js/move-preview.js';

test('movement defaults to free, Ctrl snaps to tenths and Shift to hundredths', () => {
  assert.equal(compositionMoveSnap({}), null);
  assert.equal(compositionMoveSnap({ ctrlKey: true }), 0.1);
  assert.equal(compositionMoveSnap({ shiftKey: true }), 0.01);
  assert.equal(compositionMoveSnap({ ctrlKey: true, shiftKey: true }), 0.01);
});

test('movement selects a whole root or only descendants of the selected child', () => {
  const owners = ['a', 'a', 'b', 'a'];
  const paths = [[[0]], [[1], [1, 0]], [[1]], [[1], [1, 1]]];
  assert.deepEqual([...compositionMoveMask(owners, paths, 'a', [])], [1, 1, 0, 1]);
  assert.deepEqual([...compositionMoveMask(owners, paths, 'a', [1])], [0, 1, 0, 1]);
  assert.deepEqual([...compositionMoveMask(owners, paths, 'a', [1, 0])], [0, 1, 0, 0]);
});
