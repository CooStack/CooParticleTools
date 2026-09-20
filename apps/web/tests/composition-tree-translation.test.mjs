import assert from 'node:assert/strict';
import test from 'node:test';
import { translationOf, translatedPoint, translatedBuilderExpression } from '../public/legacy/assets/composition_builder/js/translation.js';
import { normalizeCompositionProject } from '../public/legacy/assets/composition_builder/js/model.js';

test('translations normalize finite local coordinates and preserve source points', () => {
  assert.deepEqual(translationOf({ translation: { x: 2, y: Infinity, z: '-3' } }), { x: 2, y: 0, z: -3 });
  const source = { x: 1, y: 2, z: 3 };
  assert.deepEqual(translatedPoint(source, { translation: { x: 4, z: -1 } }), { x: 5, y: 2, z: 2 });
  assert.deepEqual(source, { x: 1, y: 2, z: 3 });
});

test('root and nested translations survive project serialization', () => {
  const project = normalizeCompositionProject({ cards: [{
    dataType: 'particle_shape', translation: { x: 3, y: 2, z: 1 },
    shapeChildren: [{ type: 'particle_shape', translation: { x: -2 }, children: [{ type: 'single', translation: { z: 4 } }] }]
  }] });
  const restored = normalizeCompositionProject(JSON.parse(JSON.stringify(project)));
  assert.deepEqual(restored.cards[0].translation, { x: 3, y: 2, z: 1 });
  assert.equal(restored.cards[0].shapeChildren[0].translation.x, -2);
  assert.equal(restored.cards[0].shapeChildren[0].children[0].translation.z, 4);
});

test('Builder export applies translation after geometry without changing zero-offset output', () => {
  assert.equal(translatedBuilderExpression('PointsBuilder()', {}), 'PointsBuilder()');
  assert.equal(translatedBuilderExpression('PointsBuilder()', { translation: { x: 1.5, y: -2 } }),
    'PointsBuilder()\n    .pointsOnEach { it.add(RelativeLocation(1.5, -2.0, 0.0)) }');
});
