import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { normalizeGeneratorProject } from '../src/modules/generator/defaults.js';
import { normalizePointsBuilderProject } from '../src/modules/pointsbuilder/normalizer.js';

const readSource = (relativePath) => readFile(new URL(relativePath, import.meta.url), 'utf8');

test('application preferences own every auto-save interval control', async () => {
  const [app, modal, workbench] = await Promise.all([
    readSource('../src/App.vue'),
    readSource('../src/components/AppPreferencesModal.vue'),
    readSource('../src/components/WorkspaceNav.vue')
  ]);

  assert.match(app, /:auto-save-intervals="autoSaveIntervals"/);
  assert.match(app, /@add-auto-save-interval="addAutoSaveInterval"/);
  assert.match(modal, /当前备份/);
  assert.match(modal, /固定备份槽/);
  assert.match(modal, /default: \(\) => \[1, 5, 30, 60\]/);
  assert.match(modal, /overflow-y: auto/);
  assert.match(modal, /scrollbar-gutter: stable/);
  assert.match(workbench, /@click="openAppPreferences"><SharedIcon name="settings-2" \/>首选项<\/button>/);
  assert.match(workbench, /detail: \{ type: 'open-preferences' \}/);
});

test('project normalizers discard legacy auto-save interval fields', () => {
  const generator = normalizeGeneratorProject({
    settings: { autoSaveIntervalsMinutes: [2, 10] }
  });
  const pointsBuilder = normalizePointsBuilderProject({
    settings: { autoSaveIntervalsMinutes: [2, 10] }
  });

  assert.equal(Object.hasOwn(generator.settings, 'autoSaveIntervalsMinutes'), false);
  assert.equal(Object.hasOwn(pointsBuilder.settings, 'autoSaveIntervalsMinutes'), false);
});
