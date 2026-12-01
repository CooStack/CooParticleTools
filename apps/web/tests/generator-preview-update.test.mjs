import test from 'node:test';
import assert from 'node:assert/strict';
import { canRefreshPathPreview, isPreviewScaleEdit } from '../src/modules/generator/preview-update.js';
import { createGeneratorProject } from '../src/modules/generator/defaults.js';
import { movePathPoints } from '../src/modules/generator/path.js';

test('path geometry, playback and orbit can update in place; ownership and births restart', () => {
  const project = createGeneratorProject();
  const before = JSON.stringify(project);
  project.emitters[0].path.offsetRadius = 2;
  project.emitters[0].path.points[0].position.x = 3;
  assert.equal(canRefreshPathPreview(before, JSON.stringify(project)), true);
  project.emitters[0].path.enabled = true;
  assert.equal(canRefreshPathPreview(before, JSON.stringify(project)), false);
  project.emitters[0].path.enabled = false;
  project.emitters[0].particle.lifeMin = 12;
  assert.equal(canRefreshPathPreview(before, JSON.stringify(project)), false);
});

test('only scale controls and the pivot preserve the paused comparison frame', () => {
  const project = createGeneratorProject();
  const [card] = project.emitters;
  const before = JSON.stringify(project);
  assert.equal(isPreviewScaleEdit(before, before), false);
  card.render.scalePivot = 'BOTTOM';
  card.render.baseScale.y = 2;
  card.render.scaleMode = 'uniform_xy';
  assert.equal(isPreviewScaleEdit(before, JSON.stringify(project)), true);
  card.render.speedLimit = 12;
  assert.equal(isPreviewScaleEdit(before, JSON.stringify(project)), false);
});

test('group translation preserves tangent offsets and does not mutate the document', () => {
  const path = createGeneratorProject().emitters[0].path;
  const moved = movePathPoints(path, [0, 1, 1], { x: 1, y: 2, z: 3 });
  for (let i = 0; i < 2; i++) {
    assert.equal(moved.points[i].position.x, path.points[i].position.x + 1);
    assert.deepEqual(moved.points[i].inHandle, path.points[i].inHandle);
    assert.deepEqual(moved.points[i].outHandle, path.points[i].outHandle);
  }
});

test('changing path Sign scope restarts preview to restore unmatched particle motion', () => {
  const project = createGeneratorProject();
  project.emitters[0].path.enabled = true;
  const all = JSON.stringify(project);
  project.emitters[0].path.selector = { type: 'SignEquals', sign: 20 };
  const selected = JSON.stringify(project);
  assert.equal(canRefreshPathPreview(all, selected), false);
  project.emitters[0].path.selector.sign = 30;
  assert.equal(canRefreshPathPreview(selected, JSON.stringify(project)), false);
});
