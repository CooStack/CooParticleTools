import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const readSource = (relativePath) => readFile(new URL(relativePath, import.meta.url), 'utf8');

test('workbench preloads the legacy editor cores without executing them', async () => {
  const source = await readSource('../src/pages/WorkbenchPage.vue');

  for (const assetPath of [
    'legacy/assets/composition_builder/js/main.js?v=20260828_2',
    'legacy/assets/points_builder/js/main.js?v=20260828_6'
  ]) {
    assert.ok(source.includes(assetPath), `missing preload target: ${assetPath}`);
  }

  assert.match(source, /link\.rel = 'preload'/);
  assert.match(source, /link\.as = 'script'/);
  assert.match(source, /link\.fetchPriority = 'low'/);
  assert.match(source, /onMounted\(\(\) => \{[\s\S]*?preloadLegacyEditorScripts\(\);/);
});

test('workbench prefetches the Composition, PointsBuilder, and Emitter route chunks', async () => {
  const [workbench, loaders, router] = await Promise.all([
    readSource('../src/pages/WorkbenchPage.vue'),
    readSource('../src/router/page-loaders.js'),
    readSource('../src/router/index.js')
  ]);

  for (const page of ['CompositionBuilderPage.vue', 'PointsBuilderPage.vue', 'GeneratorPage.vue']) {
    assert.ok(loaders.includes(page), `missing editor route loader: ${page}`);
  }
  assert.match(workbench, /Object\.values\(EDITOR_PAGE_LOADERS\)/);
  assert.match(workbench, /void loadPage\(\)\.catch\(\(\) => \{\}\)/);
  assert.match(workbench, /preloadEditorPageChunks\(\);/);
  assert.match(router, /component: EDITOR_PAGE_LOADERS\.composition/);
  assert.match(router, /component: EDITOR_PAGE_LOADERS\.pointsbuilder/);
  assert.match(router, /component: EDITOR_PAGE_LOADERS\.generator/);
});
