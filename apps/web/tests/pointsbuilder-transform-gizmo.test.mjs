import assert from 'node:assert/strict';
import test from 'node:test';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { readAffineMatrix, matrixFromPointMapping, worldDeltaToLocalMatrix, affineKotlin } from '../public/legacy/assets/points_builder/js/affine-transform.js';
import { createKindDefs } from '../public/legacy/assets/points_builder/js/kinds.js';
import { POINTS_NODE_KINDS } from '../src/modules/pointsbuilder/kinds.js';
import { evalBuilder } from '../src/modules/pointsbuilder/builder-tools.js';
import { generatePointsBuilderKotlin } from '../src/modules/pointsbuilder/codegen.js';
import { normalizePointsBuilderState } from '../public/legacy/assets/points_builder/js/model.js';
import { mergePointSelection, selectPointsInRect, nearestSelectablePoint } from '../public/legacy/assets/points_builder/js/point-selection.js';
import { createDirectCardTransform } from '../public/legacy/assets/points_builder/js/direct-transform.js';

const directOptions = {
  mode: 'rotate',
  offsetKinds: new Set(['add_circle']),
  pointGroups: { add_line: [['sx', 'sy', 'sz'], ['ex', 'ey', 'ez']] }
};

test('line transformations write endpoints without creating children and do not accumulate drag updates', () => {
  const node = { id: 'line', kind: 'add_line', params: { sx: 0, sy: 0, sz: 0, ex: 2, ey: 0, ez: 0, count: 30 }, children: [] };
  const edit = createDirectCardTransform(node, directOptions);
  const matrix = new Matrix4().makeRotationZ(Math.PI / 2).setPosition(1, 2, 3);
  edit.apply(matrix);
  edit.apply(matrix);
  close(new Vector3(node.params.ex, node.params.ey, node.params.ez), new Vector3(1, 4, 3));
  assert.equal(node.id, 'line');
  assert.equal(node.kind, 'add_line');
  assert.equal(node.params.count, 30);
  assert.deepEqual(node.children, []);
});

test('translation updates primitive offsets while shape changes still use the fallback', () => {
  const node = { kind: 'add_circle', params: { ox: 3, oy: 2, oz: 1, r: 4 } };
  assert.equal(createDirectCardTransform(node, directOptions), null);
  createDirectCardTransform(node, { ...directOptions, mode: 'translate' }).apply(new Matrix4().makeTranslation(2, 3, 4));
  assert.deepEqual(node.params, { ox: 5, oy: 5, oz: 5, r: 4 });
});

test('Bezier handles transform as relative vectors, never as positions', () => {
  const node = { kind: 'add_bezier_4', params: { sx: 0, sy: 0, sz: 0, ex: 2, ey: 0, ez: 0, shx: 1, shy: 0, shz: 0, ehx: -1, ehy: 0, ehz: 0 } };
  const edit = createDirectCardTransform(node, directOptions);
  edit.apply(new Matrix4().makeScale(2, 3, 4).setPosition(10, 20, 30));
  assert.deepEqual([node.params.sx, node.params.sy, node.params.sz], [10, 20, 30]);
  assert.deepEqual([node.params.shx, node.params.shy, node.params.shz], [2, 0, 0]);
  assert.deepEqual([node.params.ehx, node.params.ehy, node.params.ehz], [-2, 0, 0]);
});

test('expression-driven endpoints are not overwritten by direct editing', () => {
  const node = { kind: 'add_line', params: { sx: 'radius', sy: 0, sz: 0, ex: 2, ey: 0, ez: 0 } };
  assert.equal(createDirectCardTransform(node, directOptions), null);
  assert.equal(node.params.sx, 'radius');
});

const close = (a, b) => assert.ok(a.distanceTo(b) < 1e-8, `${a.toArray()} != ${b.toArray()}`);
test('point selection merges endpoints across cards and suppresses handles owned by selected anchors', () => {
  const a = { type: 'parameter', nodeId: 'line-a', keys: ['sx', 'sy', 'sz'], position: { x: 1, y: 2 } };
  const b = { type: 'parameter', nodeId: 'line-b', keys: ['sx', 'sy', 'sz'], position: { x: 8, y: 3 } };
  const node = { type: 'node', nodeId: 'curve', index: 0 };
  const handle = { type: 'handle', nodeId: 'curve', nodeIndex: 0, role: 'sh' };
  assert.deepEqual(mergePointSelection([a], [a, b], true), [a, b]);
  assert.deepEqual(mergePointSelection([], [handle, node]), [node]);
  assert.deepEqual(selectPointsInRect([a, b], { left: 0, right: 4, top: 0, bottom: 4 }, (p) => p), [a]);
  assert.equal(nearestSelectablePoint([a, b], { clientX: 9, clientY: 3 }, (p) => p, 3), b);
});
test('gizmo delta is conjugated through rotated, translated, nonuniform parent spaces', () => {
  const parent = new Matrix4().compose(new Vector3(8, -3, 2),
    new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.7), new Vector3(2, 3, 4));
  const initial = new Matrix4().makeTranslation(1, 2, -1);
  const delta = new Matrix4().makeRotationZ(0.4).setPosition(4, 2, 1);
  const local = worldDeltaToLocalMatrix(delta, parent, initial);
  const p = new Vector3(3, 1, -2);
  close(p.clone().applyMatrix4(local).applyMatrix4(parent),
    p.clone().applyMatrix4(initial).applyMatrix4(parent).applyMatrix4(delta));
  const recovered = matrixFromPointMapping((point) => new Vector3().copy(point).applyMatrix4(parent));
  close(p.clone().applyMatrix4(recovered), p.clone().applyMatrix4(parent));
  assert.equal(worldDeltaToLocalMatrix(delta, new Matrix4().makeScale(0, 1, 1)), null);
});

test('legacy and application evaluators preserve the same affine points and metadata', () => {
  const matrix = new Matrix4().makeScale(2, 3, 0.5).setPosition(4, 5, 6).toArray();
  const node = { id: 'transform', kind: 'affine_transform', params: { matrix }, children: [] };
  const legacy = createKindDefs({ U: {}, num: Number, int: Math.trunc }).affine_transform;
  for (const definition of [legacy, POINTS_NODE_KINDS.affine_transform]) {
    const ctx = { points: [{ x: 1, y: 2, z: 3, nodeId: 'point' }], previewPoints: [], maskPreviewPoints: [] };
    definition.apply(ctx, node);
    assert.deepEqual(ctx.points[0], { x: 6, y: 11, z: 7.5, nodeId: 'point' });
  }
  assert.deepEqual(readAffineMatrix([NaN]).toArray(), new Matrix4().toArray());
});

test('nested transformed particle cards survive save normalization and Kotlin export', () => {
  const matrix = new Matrix4().makeScale(2, 3, 4).setPosition(5, 6, 7).toArray();
  const state = normalizePointsBuilderState({ root: { id: 'root', kind: 'ROOT', children: [{
    id: 'wrapper', kind: 'add_builder', gizmoSourceId: 'point', params: { ox: 0, oy: 0, oz: 0 },
    children: [
      { id: 'point', kind: 'add_point', params: { x: 1, y: 2, z: 3 } },
      { id: 'transform', kind: 'affine_transform', gizmoSourceId: 'point', params: { matrix } }
    ]
  }] } });
  assert.equal(state.root.children[0].gizmoSourceId, 'point');
  const points = evalBuilder(state.root.children);
  assert.deepEqual(points, [{ x: 7, y: 12, z: 19 }]);
  const kotlin = generatePointsBuilderKotlin({ state });
  assert.match(kotlin, /val x = it\.x/);
  assert.match(kotlin, /it\.z = 0\.0 \* x \+ 0\.0 \* y \+ 4\.0 \* z \+ 7\.0/);
  assert.ok(affineKotlin(matrix, String).indexOf('val z') < affineKotlin(matrix, String).indexOf('it.x ='));
});
