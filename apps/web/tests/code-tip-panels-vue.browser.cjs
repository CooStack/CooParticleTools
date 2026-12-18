const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const runtime = createRequire(path.join(process.env.COO_BROWSER_MODULES ||
  'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', '_panels.cjs'));
const { chromium } = runtime('playwright');
const base = process.env.COO_TEST_URL || 'http://127.0.0.1:7597';
const output = path.resolve(__dirname, '../../../test-results/code-tip-panels-vue');

async function mount(page, options = {}) {
  await page.evaluate(async options => {
    window.__panelApp?.unmount();
    const [{ createApp, h, ref, nextTick }, { default: Library }, { default: Mapping }] = await Promise.all([
      import('/node_modules/.vite/deps/vue.js'),
      import('/src/components/code-tip/TypeLibraryPanel.vue'),
      import('/src/components/code-tip/TypeMappingPanel.vue')
    ]);
    if (options.clear) localStorage.clear();
    for (const [key, value] of Object.entries(options.storage || {})) localStorage.setItem(key, value);
    const libraries = ref(null), mappings = ref(null);
    const libraryEvents = [], mappingEvents = [];
    const app = createApp({
      render: () => h('div', { class: 'ct-side-panels-grid' }, [
        h('section', { id: 'type-library' }, h(Library, {
          ref: libraries, initialLibs: options.initialLibs,
          onChange: payload => libraryEvents.push(payload)
        })),
        h('section', { id: 'type-mapping' }, h(Mapping, {
          ref: mappings, initialMappings: options.initialMappings,
          onChange: payload => mappingEvents.push(payload)
        }))
      ])
    });
    app.mount(document.getElementById('test-root'));
    window.__panelApp = app;
    window.__panels = { libraries, mappings, libraryEvents, mappingEvents };
    await nextTick();
  }, options);
}

async function exportedText(page, button) {
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
  const filename = download.suggestedFilename();
  const file = path.join(output, filename);
  await download.saveAs(file);
  return { filename, text: fs.readFileSync(file, 'utf8') };
}

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ headless: true, channel: process.env.COO_BROWSER_CHANNEL || 'msedge' });
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 1000 }, acceptDownloads: true });
    const errors = [], alerts = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => { alerts.push(dialog.message()); return dialog.accept(); });
    await page.route('**/__code-tip-panels-test__', route => route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html><head><link rel="stylesheet" href="/editors/assets/code_tip/css/code_tip.css"></head><body class="ct-demo-page"><main id="test-root"></main></body></html>'
    }));
    await page.goto(`${base}/__code-tip-panels-test__`);
    await mount(page, { clear: true, initialMappings: [
      { id: 'a', type: 'alias', ts: 'Vec3', kotlin: 'Vec3d', description: 'vector', enabled: true },
      { id: 'b', type: 'template', ts: 'List<${T}>', kotlin: 'List<${T}>', enabled: true },
      { id: 'c', type: 'alias', ts: 'Other', kotlin: 'OtherK', enabled: false }
    ] });
    const library = page.locator('#type-library'), mapping = page.locator('#type-mapping');
    assert.deepEqual(await page.evaluate(() => [__panels.libraryEvents.length, __panels.mappingEvents.length]), [1, 1]);
    assert.equal(await library.locator('.ct-side-empty').count(), 1);
    assert.equal(await library.getByRole('button', { name: '删除类型', exact: true }).isDisabled(), true);
    await library.getByRole('button', { name: '添加类型', exact: true }).click();
    assert.match(await library.getByRole('textbox', { name: '文件名', exact: true }).inputValue(), /^custom-\d+\.d\.ts$/);
    await library.getByRole('textbox', { name: '文件名', exact: true }).fill('  api.d.ts  ');
    assert.equal(await page.evaluate(() => __panels.libraries.value.getLibraries()[0].name), 'api.d.ts');
    assert.equal(await library.getByRole('textbox', { name: '文件名', exact: true }).inputValue(), '  api.d.ts  ');
    await library.getByRole('textbox', { name: '声明内容 (.d.ts)', exact: true }).fill('declare const custom: number;');
    await library.locator('.ct-side-item input[type=checkbox]').uncheck();
    assert.equal(await library.locator('.ct-checkbox-line input').isChecked(), false);
    await library.locator('.ct-checkbox-line input').check();
    assert.equal(await library.locator('.ct-side-item input[type=checkbox]').isChecked(), true);
    await library.getByRole('button', { name: '添加类型', exact: true }).click();
    const libraryEventCount = await page.evaluate(() => __panels.libraryEvents.length);
    await library.locator('.ct-side-item input[type=radio]').first().check();
    assert.equal(await page.evaluate(() => __panels.libraryEvents.length), libraryEventCount);
    assert.equal(await library.getByRole('textbox', { name: '文件名', exact: true }).inputValue(), 'api.d.ts');
    const libraryExport = await exportedText(page, library.getByRole('button', { name: '导出类型', exact: true }));
    assert.equal(libraryExport.filename, 'type_libraries.json');
    assert.deepEqual(JSON.parse(libraryExport.text).libs, await page.evaluate(() => __panels.libraries.value.getLibraries()));
    await library.getByRole('button', { name: '删除类型', exact: true }).click();
    assert.equal(await library.locator('.ct-side-item').count(), 1);
    await library.locator('input[type=file]').setInputFiles({ name: 'type_libraries.json', mimeType: 'application/json', buffer: Buffer.from(libraryExport.text) });
    await page.waitForFunction(() => __panels.libraries.value.getLibraries().length === 2);
    assert.equal(await library.locator('input[type=file]').inputValue(), '');
    await library.locator('input[type=file]').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"libs":{}}') });
    await page.waitForFunction(() => __panels.libraryEvents.length > 0);
    await page.waitForTimeout(30);
    assert.ok(alerts.some(text => text.includes('缺少 libs 数组')));
    assert.equal(await library.locator('.ct-side-item').count(), 2);
    console.log('PASS libraries: add/edit/toggles/selection/removal/import/export and event parity');

    const combo = mapping.getByRole('combobox', { name: '映射类型', exact: true });
    const selectGeometry = await mapping.locator('select').evaluate(select => {
      const rect = select.getBoundingClientRect();
      const style = getComputedStyle(select);
      return { width: rect.width, height: rect.height, clip: style.clipPath, pointerEvents: style.pointerEvents };
    });
    assert.ok(selectGeometry.width <= 1 && selectGeometry.height <= 1, JSON.stringify(selectGeometry));
    assert.equal(selectGeometry.pointerEvents, 'none');
    assert.equal(selectGeometry.clip, 'inset(50%)');
    assert.equal((await combo.boundingBox()).height, 36, 'shared trigger retains the original select footprint');
    await combo.click();
    await page.getByRole('option', { name: '模板映射', exact: true }).click();
    assert.equal(await page.evaluate(() => __panels.mappings.value.getMappings()[0].type), 'template');
    assert.equal(await mapping.getByRole('textbox', { name: 'TS 表达式', exact: true }).getAttribute('placeholder'), '例如：List<${T}>');
    await mapping.getByRole('textbox', { name: 'TS 表达式', exact: true }).fill(' List<${T}> ');
    await mapping.getByRole('textbox', { name: 'Kotlin 表达式', exact: true }).fill(' kotlin.collections.List<${T}> ');
    await mapping.getByRole('textbox', { name: '中文说明', exact: true }).fill(' list ');
    const mappingPayload = await page.evaluate(() => __panels.mappingEvents.at(-1));
    assert.equal(mappingPayload.mappings[0].ts, ' List<${T}> ', 'change payload keeps untrimmed edits');
    assert.match(mappingPayload.dts, /type List<\$T> = \$T\[\];/);
    const storedMappings = await page.evaluate(() => JSON.parse(localStorage.getItem('code_tip.type_mapping.v1')).mappings);
    assert.equal(storedMappings[0].ts, 'List<${T}>', 'persisted mappings normalize edits');
    await mapping.locator('.ct-side-item input[type=checkbox]').first().uncheck();
    assert.equal(await mapping.locator('.ct-checkbox-line input').isChecked(), false);
    const mappingEventCount = await page.evaluate(() => __panels.mappingEvents.length);
    await mapping.locator('.ct-side-item input[type=radio]').nth(1).check();
    assert.equal(await page.evaluate(() => __panels.mappingEvents.length), mappingEventCount);
    await mapping.getByRole('button', { name: '删除映射', exact: true }).click();
    assert.equal(await mapping.getByRole('textbox', { name: 'TS 表达式', exact: true }).inputValue(), 'Other');
    await mapping.getByRole('button', { name: '删除映射', exact: true }).click();
    assert.equal(await mapping.getByRole('textbox', { name: 'TS 表达式', exact: true }).inputValue(), ' List<${T}> ');
    const mappingExport = await exportedText(page, mapping.getByRole('button', { name: '导出映射', exact: true }));
    assert.equal(mappingExport.filename, 'mapping.json');
    assert.deepEqual(JSON.parse(mappingExport.text).mappings, await page.evaluate(() => __panels.mappings.value.getMappings()));
    const markdown = await exportedText(page, mapping.getByRole('button', { name: '导出文档', exact: true }));
    assert.equal(markdown.filename, 'kotlin_mapping.md');
    assert.match(markdown.text, /\| 否 \| 模板映射 \| `List<\$\{T\}>`/);
    const stub = await exportedText(page, mapping.getByRole('button', { name: '导出Kotlin Stub', exact: true }));
    assert.equal(stub.filename, 'kotlin_stub_template.kt');
    assert.match(stub.text, /"List<\$\{T\}>" to "kotlin.collections.List<\$\{T\}>"/);
    await mapping.locator('input[type=file]').setInputFiles({ name: 'mapping.json', mimeType: 'application/json', buffer: Buffer.from(mappingExport.text) });
    await page.waitForFunction(() => __panels.mappings.value.getMappings()[0].ts === 'List<${T}>');
    assert.equal(await mapping.locator('input[type=file]').inputValue(), '');
    await mapping.locator('input[type=file]').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"mappings":{}}') });
    await page.waitForTimeout(30);
    assert.ok(alerts.some(text => text.includes('缺少 mappings 数组')));
    console.log('PASS mappings: shared custom select, editing, normalized persistence, payload DTS, selection/removal and three export formats');

    const originalSnapshot = await page.evaluate(() => {
      const lib = __panels.libraries.value.getLibraries(), map = __panels.mappings.value.getMappings();
      lib[0].name = 'mutated';
      map[0].ts = 'mutated';
      return [__panels.libraries.value.getLibraries()[0].name, __panels.mappings.value.getMappings()[0].ts];
    });
    assert.deepEqual(originalSnapshot, ['api.d.ts', 'List<${T}>']);
    const beforeRefresh = await page.evaluate(() => [__panels.libraryEvents.length, __panels.mappingEvents.length]);
    await library.getByRole('button', { name: '刷新类型', exact: true }).click();
    await mapping.getByRole('button', { name: '刷新映射', exact: true }).click();
    assert.deepEqual(await page.evaluate(() => [__panels.libraryEvents.length, __panels.mappingEvents.length]), beforeRefresh.map(count => count + 1));
    await mount(page, { initialLibs: [{ name: 'fallback.d.ts' }], initialMappings: [{ ts: 'Fallback', kotlin: 'Fallback' }] });
    assert.equal(await library.getByRole('textbox', { name: '文件名', exact: true }).inputValue(), 'api.d.ts');
    assert.equal(await mapping.getByRole('textbox', { name: 'TS 表达式', exact: true }).inputValue(), 'List<${T}>');
    await page.evaluate(() => {
      __panels.libraries.value.setLibraries([]);
      __panels.mappings.value.setMappings([]);
    });
    assert.equal(await library.getByRole('button', { name: '删除类型', exact: true }).isDisabled(), true);
    assert.equal(await combo.isDisabled(), true);
    await mount(page, { initialLibs: [{ name: 'fallback.d.ts' }], initialMappings: [{ ts: 'Fallback', kotlin: 'Fallback' }] });
    assert.equal(await library.getByRole('textbox', { name: '文件名', exact: true }).inputValue(), 'fallback.d.ts', 'empty stored array still falls back to initial data');
    assert.equal(await mapping.getByRole('textbox', { name: 'TS 表达式', exact: true }).inputValue(), 'Fallback');

    for (const width of [1600, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.screenshot({ path: path.join(output, `panels-${width}.png`), fullPage: true });
      const structure = await page.evaluate(() => [...document.querySelectorAll('.ct-side-shell')].map(shell => ({
        header: shell.children[0].className, body: shell.children[1].className,
        bodyChildren: [...shell.children[1].children].map(child => child.className)
      })));
      for (const panel of structure) assert.deepEqual(panel, { header: 'ct-side-header', body: 'ct-side-body', bodyChildren: ['ct-side-list', 'ct-side-editor'] });
    }
    // A deferred file read must not resurrect state or emit after dispose.
    await page.evaluate(() => {
      window.__originalFileText = File.prototype.text;
      File.prototype.text = () => new Promise(resolve => { window.__resolvePanelFile = resolve; });
    });
    await library.locator('input[type=file]').setInputFiles({ name: 'delayed.json', mimeType: 'application/json', buffer: Buffer.from('{"libs":[]}') });
    const stopped = await page.evaluate(async () => {
      const libraries = __panels.libraries.value, mappings = __panels.mappings.value;
      const counts = [__panels.libraryEvents.length, __panels.mappingEvents.length];
      libraries.dispose();
      mappings.dispose();
      __resolvePanelFile('{"libs":[{"name":"late.d.ts"}]}');
      File.prototype.text = __originalFileText;
      await new Promise(resolve => setTimeout(resolve, 30));
      libraries.refresh();
      mappings.refresh();
      return { counts, after: [__panels.libraryEvents.length, __panels.mappingEvents.length], shells: document.querySelectorAll('.ct-side-shell').length, popups: document.querySelectorAll('.cp-select-panel').length };
    });
    assert.deepEqual(stopped.after, stopped.counts);
    assert.equal(stopped.shells, 0);
    assert.equal(stopped.popups, 0);
    await page.evaluate(() => __panelApp.unmount());
    assert.deepEqual(errors, []);
    console.log('PASS persistence/default fallback, cloned APIs, refresh emissions, layout structure and pending-import/disposal cleanup');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
