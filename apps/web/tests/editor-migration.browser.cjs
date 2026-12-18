const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');

const root = path.resolve(__dirname, '../../..');
const moduleRoots = [
  process.env.COO_BROWSER_MODULES,
  path.join(root, 'recovery/node/node_modules'),
  'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules',
].filter(Boolean);
let runtimeRequire;
for (const directory of moduleRoots) {
  const candidate = createRequire(path.join(directory, '_migration.cjs'));
  try {
    candidate.resolve('playwright');
    candidate.resolve('pngjs');
    runtimeRequire = candidate;
    break;
  } catch {}
}
assert.ok(runtimeRequire, 'Set COO_BROWSER_MODULES to a directory containing playwright and pngjs');
const { chromium } = runtimeRequire('playwright');
const { PNG } = runtimeRequire('pngjs');
const base = (process.env.CO_TEST_URL || process.env.COO_TEST_URL || 'http://127.0.0.1:7597').replace(/\/$/, '');
const output = path.resolve(process.env.COO_TEST_OUTPUT || path.join(root, 'test-results/editor-migration'));
const timeout = Number(process.env.COO_TEST_TIMEOUT || 60000);
const routes = [
  { name: 'pointsbuilder', url: 'editors/pointsbuilder.html', canvas: '#threeHost canvas', controls: ['#btnSaveJson', '#btnResetCamera'], json: ['#btnSaveJson', '#fileJson'] },
  { name: 'composition-pointsbuilder', url: 'editors/composition_pointsbuilder.html', canvas: '#threeHost canvas', controls: ['#btnBackComposition', '#btnSaveJson'], json: ['#btnSaveJson', '#fileJson'] },
  { name: 'generator-pointsbuilder', url: 'editors/pointsbuilder.html?pointsBuilderContext=generator', canvas: '#threeHost canvas', controls: ['#btnPointsBuilderEmitterReturn', '#btnSaveJson'], json: ['#btnSaveJson', '#fileJson'] },
  { name: 'composition', url: 'editors/composition_builder.html?__perfDebug=1', canvas: '#threeHost canvas', controls: ['#btnProjectEditorTab', '#btnPausePreview'] },
  { name: 'shader', url: 'editors/shader_builder.html', canvas: '#threeHost canvas', controls: ['#btnExportProject', '#btnPagePost'], json: ['#btnExportProject', '#fileProject'] },
  { name: 'generator', url: 'editors/generator.html', canvas: '#viewport canvas', controls: ['#btnPlay', '#btnExportJson'], json: ['#btnExportJson', '#importJsonFile'] },
  { name: 'bezier', url: 'editors/bezier.html', canvas: '#c', controls: ['#btnReset', '#btnExport'] },
  { name: 'composition-bezier', url: 'editors/assets/composition_builder/bezier_tool.html', canvas: '#chart', controls: ['#btnResetLinear'] },
  { name: 'code-tip', url: 'editors/assets/code_tip/index.html', controls: ['#editor .monaco-editor', '#preview iframe'] },
];
const selectedRoutes = process.env.COO_TEST_ROUTES
  ? routes.filter(route => process.env.COO_TEST_ROUTES.split(',').includes(route.name)) : routes;
assert.ok(selectedRoutes.length, 'COO_TEST_ROUTES must select at least one route');
const report = { base, startedAt: new Date().toISOString(), cases: [] };

function colorCount(buffer) {
  const image = PNG.sync.read(buffer);
  const colors = new Set();
  for (let i = 0; i < image.data.length; i += 16) {
    colors.add(image.data.subarray(i, i + 3).join(','));
  }
  return { width: image.width, height: image.height, colors: colors.size };
}

async function downloadJson(page, selector, filename) {
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 20000 }),
    page.locator(selector).click(),
  ]);
  await download.saveAs(filename);
  return JSON.parse(fs.readFileSync(filename, 'utf8'));
}

function stablePayload(payload, route) {
  const clone = JSON.parse(JSON.stringify(payload));
  // Export timestamps are transport metadata, not project state.
  delete clone.exportedAt;
  delete clone.savedAt;
  if (route.name === 'shader') {
    // syncNodeParamsFromShaderSource recreates implicit input samplers on import.
    // Graph node/link identities and all sampler values remain part of the check.
    for (const node of clone.post?.nodes || []) {
      for (const param of node.params || []) {
        if (param.type === 'texture' && param.sourceType === 'connection' && param.name === 'uParam') {
          delete param.id;
        }
      }
    }
  }
  return clone;
}

async function jsonRoundTrip(page, route, result) {
  if (!route.json) {
    result.json = { skipped: 'No standalone project JSON button/input pair on this document' };
    return;
  }
  const [button, input] = route.json;
  const firstPath = path.join(output, `${route.name}-before.json`);
  const first = await downloadJson(page, button, firstPath);
  assert.ok(first && typeof first === 'object', 'Export must contain a JSON object');
  result.json = { stage: 'exported', keys: Object.keys(first) };
  // Record short-lived import notifications before setInputFiles returns.
  await page.evaluate(() => {
    window.__migrationImportMessages = [];
    window.__migrationImportObserver?.disconnect();
    window.__migrationImportObserver = new MutationObserver(() => {
      for (const element of document.querySelectorAll('.toast')) {
        const text = element.textContent;
        if (text && !window.__migrationImportMessages.includes(text)) window.__migrationImportMessages.push(text);
      }
    });
    window.__migrationImportObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  await page.locator(input).setInputFiles(firstPath);
  result.json.stage = 'file-submitted';
  await page.waitForFunction(selector => document.querySelector(selector).value === '', input, { timeout: 20000 });
  if (route.name === 'shader') {
    await page.waitForFunction(() => window.__migrationImportMessages
      .some(text => text.includes('\u9879\u76ee\u5df2\u5bfc\u5165')), undefined, { timeout: 20000 });
  }
  result.json.stage = 'import-completed';
  const second = await downloadJson(page, button, path.join(output, `${route.name}-after.json`));
  assert.deepEqual(stablePayload(second, route), stablePayload(first, route), 'JSON import/export preserves project state');
  result.json = {
    passed: true, keys: Object.keys(first),
    ignoredMetadata: route.name === 'shader'
      ? ['exportedAt', 'implicit uParam input-sampler id'] : ['exportedAt', 'savedAt'],
  };
}

async function codeTipChecks(page, result) {
  await page.waitForFunction(() => Boolean(window.codeTipDemo?.editorApi));
  await page.evaluate(async limit => {
    const api = window.codeTipDemo.editorApi;
    api.setValue('const migrationAnswer: number = 6 * 7; console.log("MIGRATION_WORKER_OK", migrationAnswer);');
    let timer;
    try {
      await Promise.race([
        api.run(),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('CodeTip run timeout')), limit); }),
      ]);
    } finally { clearTimeout(timer); }
  }, 30000);
  await page.waitForFunction(() => [...document.querySelectorAll('.ct-console-item')]
    .some(row => row.textContent.includes('MIGRATION_WORKER_OK') && row.textContent.includes('42')));
  result.codeTip = await page.evaluate(() => ({
    workers: window.__migrationWorkers,
    sampleLoaded: performance.getEntriesByType('resource')
      .some(entry => entry.name.includes('/editors/assets/code_tip/dts/sample-api.d.ts')),
  }));
  assert.ok(result.codeTip.sampleLoaded, 'Public sample declarations requested');
  const compiler = result.codeTip.workers.find(worker => worker.url.includes('compilerWorker'));
  assert.ok(compiler, 'Compiler worker constructed');
  assert.equal(compiler.type, 'classic');
  assert.ok(compiler.messages.some(message => message.type === 'compile:result'), 'Worker returned a compile result');
}

async function productionWorkerChecks(page, result) {
  const assets = path.join(root, 'apps/web/dist/assets');
  const names = fs.existsSync(assets)
    ? fs.readdirSync(assets).filter(name => /^compilerWorker-.*\.js$/.test(name)) : [];
  if (!names.length) {
    result.productionWorker = { skipped: 'No compiled compilerWorker chunk yet; rerun after production build' };
    return;
  }
  const compilerAsset = fs.readdirSync(assets).find(name => /^typescript-.*\.js$/.test(name));
  assert.ok(compilerAsset, 'Pinned TypeScript compiler is emitted as a local asset');
  const compilerPath = `/__migration_worker__/${compilerAsset}`;
  await page.route(`**${compilerPath}`, route => route.fulfill({
    status: 200, contentType: 'text/javascript',
    body: fs.readFileSync(path.join(assets, compilerAsset), 'utf8'),
  }));
  result.productionWorker = [];
  for (const name of names) {
    const source = fs.readFileSync(path.join(assets, name), 'utf8');
    new vm.Script(source, { filename: name });
    assert.match(source, /importScripts\s*\(/, 'Compiled classic worker retains importScripts');
    assert.match(source, /typescript@5\.9\.3\/lib\/typescript\.js/, 'Standalone worker compatibility fallback remains pinned');
    const workerPath = `/__migration_worker__/${name}`;
    await page.route(`**${workerPath}`, route => route.fulfill({
      status: 200, contentType: 'text/javascript', body: source,
    }));
    const compiled = await page.evaluate(({ url, compilerUrl }) => new Promise((resolve, reject) => {
      const worker = new Worker(url, { type: 'classic' });
      const timer = setTimeout(() => { worker.terminate(); reject(new Error('Production worker timeout')); }, 45000);
      const finish = () => { clearTimeout(timer); worker.terminate(); };
      worker.onerror = event => { finish(); reject(new Error(event.message)); };
      worker.onmessage = event => { finish(); resolve(event.data); };
      worker.postMessage({ type: 'compile', id: 'production-check', compilerUrl, payload: {
        language: 'typescript', code: 'const answer: number = 42;', sourceMap: true,
      } });
    }), { url: workerPath, compilerUrl: new URL(compilerPath, base).href });
    assert.equal(compiled.type, 'compile:result', JSON.stringify(compiled));
    assert.deepEqual(compiled.result.errors, []);
    assert.match(compiled.result.code, /answer\s*=\s*42/);
    assert.ok(compiled.result.sourcemap);
    result.productionWorker.push({ name, passed: true });
  }
}

async function exerciseControls(page, route) {
  if (route.name === 'composition') {
    await page.locator('#btnProjectEditorTab').click();
    assert.equal(await page.locator('#projectSection').isVisible(), true);
    await page.locator('#btnCardEditorTab').click();
  } else if (route.name === 'shader') {
    await page.locator('#btnPagePost').click();
    assert.equal(await page.locator('#graphCanvasWrap').isVisible(), true);
    await page.locator('#btnPageModel').click();
  } else if (route.name === 'generator') {
    await page.locator('#btnPlay').click();
    await page.locator('#btnPause').click();
  } else if (route.name.includes('pointsbuilder')) {
    await page.locator('#btnResetCamera').click();
  } else if (route.name.includes('bezier')) {
    await page.locator(route.name === 'bezier' ? '#btnReset' : '#btnResetLinear').click();
  }
}

async function codeTipLifecycleChecks(page, result) {
  result.lifecycle = await page.evaluate(async () => {
    const api = window.codeTipDemo.editorApi;
    await document.fonts.ready;
    const editor = api.editor;
    const originalLayout = editor.layout;
    let layouts = 0;
    editor.layout = function (...args) {
      layouts += 1;
      return originalLayout.apply(this, args);
    };
    document.fonts.dispatchEvent(new Event('loadingdone'));
    const activeLayouts = layouts;
    editor.dispose();
    const afterEditorDispose = layouts;
    document.fonts.dispatchEvent(new Event('loadingdone'));
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const afterFontEvent = layouts;
    api.dispose();
    api.dispose();
    document.fonts.dispatchEvent(new Event('loadingdone'));
    return {
      activeLayouts, afterEditorDispose, afterFontEvent,
      modelDisposed: api.model.isDisposed(),
      editorIsDisposedMethod: typeof editor.isDisposed,
    };
  });
  assert.ok(result.lifecycle.activeLayouts > 0, 'Font completion still remeasures and lays out a live editor');
  assert.equal(result.lifecycle.afterFontEvent, result.lifecycle.afterEditorDispose, 'Disposed editors ignore queued font/layout callbacks');
  assert.equal(result.lifecycle.modelDisposed, true, 'Core disposal releases the model even when the editor was disposed directly');
}

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const response = await fetch(`${base}/editors/pointsbuilder.html`, { signal: AbortSignal.timeout(5000) });
  assert.ok(response.ok, `Dev server unavailable: ${response.status}`);
  const browser = await chromium.launch({
    headless: true, channel: process.env.COO_BROWSER_CHANNEL || 'msedge',
    args: ['--enable-webgl', '--ignore-gpu-blocklist'],
  });
  try {
    for (const route of selectedRoutes) {
      const result = { name: route.name, url: route.url, errors: [], consoleErrors: [], failedRequests: [], checks: [] };
      report.cases.push(result);
      const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true });
      // Exercise the existing download fallback instead of an OS-native save dialog.
      await context.addInitScript(() => {
        Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true });
        window.__migrationWorkers = [];
        const NativeWorker = window.Worker;
        window.Worker = class extends NativeWorker {
          constructor(url, options) {
            super(url, options);
            const record = { url: String(url), type: options?.type || 'classic', messages: [], errors: [] };
            window.__migrationWorkers.push(record);
            this.addEventListener('message', event => record.messages.push({ type: event.data?.type, id: event.data?.id }));
            this.addEventListener('error', event => record.errors.push(event.message));
          }
        };
      });
      const page = await context.newPage();
      page.setDefaultTimeout(timeout);
      page.on('pageerror', error => result.errors.push(error.stack || error.message));
      page.on('console', message => {
        if (message.type() === 'error') result.consoleErrors.push(message.text());
      });
      page.on('requestfailed', request => result.failedRequests.push({ url: request.url(), error: request.failure()?.errorText }));
      page.on('dialog', dialog => dialog.accept());
      const check = async (name, action) => {
        try { await action(); result.checks.push({ name, passed: true }); }
        catch (error) { result.checks.push({ name, passed: false, error: error.message }); }
      };
      try {
        await page.goto(`${base}/${route.url}`, { waitUntil: 'domcontentloaded', timeout });
        await page.waitForFunction(() => ['true', 'error'].includes(document.documentElement.dataset.editorReady));
        result.ready = await page.evaluate(() => document.documentElement.dataset.editorReady);
        assert.equal(result.ready, 'true', result.consoleErrors.join('\n'));
        assert.equal(new URL(page.url()).pathname, new URL(`${base}/${route.url}`).pathname, 'Canonical URL stays canonical');
        if (route.canvas) await page.locator(route.canvas).first().waitFor({ state: 'visible' });
        await check('DOM controls', async () => {
          for (const selector of route.controls) await page.locator(selector).first().waitFor({ state: 'visible' });
          await exerciseControls(page, route);
        });
        await check('JSON round trip', () => jsonRoundTrip(page, route, result));
        if (route.name === 'code-tip') {
          await check('CodeTip CDN and classic worker', () => codeTipChecks(page, result));
          await check('Compiled classic worker', () => productionWorkerChecks(page, result));
        }
        for (const viewport of [{ width: 1600, height: 1000 }, { width: 390, height: 844 }]) {
          await check(`render ${viewport.width}`, async () => {
            await page.setViewportSize(viewport);
            await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
            if (route.canvas) {
              const canvas = page.locator(route.canvas).first();
              await canvas.waitFor({ state: 'visible' });
              const bounds = await canvas.boundingBox();
              assert.ok(bounds.width > 100 && bounds.height > 100, 'Canvas must not collapse');
              const file = path.join(output, `${route.name}-${viewport.width}-canvas.png`);
              const pixels = colorCount(await canvas.screenshot({ path: file }));
              result[`canvas${viewport.width}`] = { ...pixels, bounds };
              assert.ok(pixels.colors > 8, `Canvas is blank: ${pixels.colors} colors`);
            }
          });
          await check(`screenshot ${viewport.width}`, () => page.screenshot({
            path: path.join(output, `${route.name}-${viewport.width}.png`), fullPage: true,
          }));
        }
        if (route.name === 'code-tip') await check('CodeTip font and disposal lifecycle', () => codeTipLifecycleChecks(page, result));
      } catch (error) {
        result.checks.push({ name: 'readiness', passed: false, error: error.message });
        await page.screenshot({ path: path.join(output, `${route.name}-failed.png`), fullPage: true }).catch(() => {});
      } finally {
        await check('no page errors', async () => assert.deepEqual(result.errors, []));
        await check('no initialization console errors', async () => assert.deepEqual(
          result.consoleErrors.filter(message => /Editor initialization failed|Error when evaluating|Failed to fetch dynamically imported module/i.test(message)), [],
        ));
        result.passed = result.checks.every(item => item.passed);
        console.log(`${result.passed ? 'PASS' : 'FAIL'} ${route.name}: ${result.checks.filter(item => !item.passed).map(item => `${item.name}: ${item.error}`).join('; ')}`);
        fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
        await context.close();
      }
    }
    for (const route of [
      { name: 'editor-index-redirect', url: 'editors/index.html', target: 'workbench' },
    ]) {
      const context = await browser.newContext();
      const page = await context.newPage();
      const redirect = { name: route.name, errors: [], consoleErrors: [], checks: [] };
      report.cases.push(redirect);
      page.on('pageerror', error => redirect.errors.push(error.message));
      page.on('console', message => {
        if (message.type() === 'error') redirect.consoleErrors.push(message.text());
      });
      try {
        await page.goto(`${base}/${route.url}`, { waitUntil: 'domcontentloaded', timeout });
        await page.waitForURL(`${base}/${route.target}`, { waitUntil: 'commit', timeout });
        if (route.target === 'workbench') {
          await page.locator('.workspace-nav').waitFor({ timeout });
        } else {
          await page.waitForFunction(() => ['true', 'error'].includes(document.documentElement.dataset.editorReady), undefined, { timeout });
          assert.equal(await page.evaluate(() => document.documentElement.dataset.editorReady), 'true');
        }
        assert.deepEqual(redirect.errors, []);
        assert.deepEqual(redirect.consoleErrors.filter(message => /Editor initialization failed/i.test(message)), []);
        redirect.passed = true;
      } catch (error) {
        redirect.passed = false;
        redirect.error = error.message;
      } finally {
        redirect.finalUrl = page.url();
        console.log(`${redirect.passed ? 'PASS' : 'FAIL'} ${route.name}: ${redirect.error || ''}`);
        fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
        await context.close();
      }
    }
  } finally {
    report.finishedAt = new Date().toISOString();
    fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
    await browser.close();
  }
  const failed = report.cases.filter(result => !result.passed);
  console.log(`${report.cases.length - failed.length}/${report.cases.length} cases passed. Report: ${path.join(output, 'report.json')}`);
  assert.equal(failed.length, 0, failed.map(result => result.name).join(', '));
})().catch(error => { console.error(error); process.exitCode = 1; });
