import test from 'node:test';
import assert from 'node:assert/strict';
import { createGeneratorProject, normalizeGeneratorProject } from '../src/modules/generator/defaults.js';
import { generateEmitterKotlin } from '../src/modules/generator/codegen.js';

test('viewport toolbar opacity defaults, clamps, and survives project round-trip', () => {
  assert.equal(normalizeGeneratorProject({}).settings.viewportToolbarOpacity, 72);
  for (const [raw, expected] of [[-4, 25], [180, 100], [40, 40], ['bad', 72]]) {
    const project = normalizeGeneratorProject({ settings: { viewportToolbarOpacity: raw } });
    assert.equal(project.settings.viewportToolbarOpacity, expected);
    assert.equal(normalizeGeneratorProject(JSON.parse(JSON.stringify(project))).settings.viewportToolbarOpacity, expected);
  }
});

test('toolbar appearance never changes exported effects', () => {
  const project = createGeneratorProject();
  const before = generateEmitterKotlin(project);
  project.settings.viewportToolbarOpacity = 40;
  assert.equal(generateEmitterKotlin(project), before);
});
