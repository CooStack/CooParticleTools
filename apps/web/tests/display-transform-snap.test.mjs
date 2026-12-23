import assert from 'node:assert/strict';
import test from 'node:test';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { snapTranslation, transformSnap } from '../src/modules/display/transform-snap.ts';

test('Display uses fine snap when both modifiers are held, free movement when neither is held', () => {
  assert.equal(transformSnap({}), null);
  assert.deepEqual(transformSnap({ ctrlKey: true }), { step: 0.1, degrees: 15 });
  assert.deepEqual(transformSnap({ shiftKey: true }), { step: 0.01, degrees: 1 });
  assert.equal(transformSnap({ ctrlKey: true, shiftKey: true }), transformSnap({ shiftKey: true }));
});

test('Display local handle snaps only active components, including negative plane coordinates', () => {
  const axis = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 5);
  const v = new Vector3(-0.38, 0.947, 0.037).applyQuaternion(axis);
  snapTranslation(v, 'XY', 0.1, axis, new Matrix4(), false);
  assert.ok(v.distanceTo(new Vector3(-0.4, 0.9, 0.037).applyQuaternion(axis)) < 1e-12);
});

test('Display world grid respects parent transform and treats pivot as an offset rather than a point', () => {
  const parent = new Matrix4().makeRotationZ(Math.PI / 2).scale(new Vector3(2, 3, 1)).setPosition(0.015, 0.027, 0);
  const v = new Vector3(0.123, 0.189, 0.369);
  const position = snapTranslation(v.clone(), 'Y', 0.1, null, parent, false);
  assert.ok(position.distanceTo(new Vector3((0.3 - 0.027) / 2, v.y, v.z)) < 1e-12);
  const pivot = snapTranslation(v.clone(), 'Y', 0.1, null, parent, true);
  assert.ok(pivot.distanceTo(new Vector3(0.1, v.y, v.z)) < 1e-12);
});
