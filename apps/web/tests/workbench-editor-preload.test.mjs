import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { editorDocumentsPlugin } from '../scripts/editor-documents.ts';

const readSource = (relativePath) => readFile(new URL(relativePath, import.meta.url), 'utf8');

test('workbench preloads the legacy editor cores without executing them', async () => {
  const source = await readSource('../src/pages/WorkbenchPage.vue');

  assert.match(source, /import editorScriptPreloads from 'virtual:coo-editor-preloads'/);
  assert.match(source, /LEGACY_EDITOR_SCRIPT_PRELOADS = Object\.freeze\(editorScriptPreloads\)/);
  assert.doesNotMatch(source, /import\s*(?:\([^)]*|[^;\n]*from\s*)['"][^'"]*modules\/(?:composition|pointsbuilder)\/editor\/main\.ts/);

  assert.match(source, /link\.rel = 'preload'/);
  assert.match(source, /link\.as = 'script'/);
  assert.match(source, /link\.fetchPriority = 'low'/);
  assert.match(source, /link\.href = href/);
  assert.doesNotMatch(source, /createElement\(['"]script['"]\)/);
  assert.match(source, /onMounted\(\(\) => \{[\s\S]*?preloadLegacyEditorScripts\(\);/);
});

test('legacy editor preload module exposes URLs without evaluating editor modules', async () => {
  const plugin = editorDocumentsPlugin();
  const id = await plugin.resolveId('virtual:coo-editor-preloads');
  assert.ok(id);
  plugin.configResolved({ root: '/workspace/web', command: 'serve', base: '/tools/' });
  const development = plugin.load(id);
  assert.deepEqual(JSON.parse(development.replace(/^export default\s+/, '')), [
    '/tools/src/modules/composition/editor/main.ts',
    '/tools/src/modules/pointsbuilder/editor/main.ts'
  ]);

  plugin.configResolved({ root: '/workspace/web', command: 'build', base: '/tools/' });
  const emitted = [];
  const production = plugin.load.call({
    emitFile(chunk) {
      emitted.push(chunk);
      return `entry${emitted.length}`;
    }
  }, id);
  assert.deepEqual(emitted.map(chunk => chunk.type), ['chunk', 'chunk']);
  assert.deepEqual(emitted.map(chunk => chunk.id.replaceAll('\\', '/').split('/src/')[1]), [
    'modules/composition/editor/main.ts',
    'modules/pointsbuilder/editor/main.ts'
  ]);
  assert.equal(production, 'export default [import.meta.ROLLUP_FILE_URL_entry1,import.meta.ROLLUP_FILE_URL_entry2]');
  assert.doesNotMatch(production, /import\s*(?:\(|['"]|.*\sfrom\s)/);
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
  for (const source of [router, loaders]) {
    assert.doesNotMatch(source, /ShaderBuilderPage|['"]\/?shader-builder['"]/);
  }
});
