const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const runtime = createRequire(path.join(process.env.COO_BROWSER_MODULES ||
  'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', '_codetip.cjs'));
const { chromium } = runtime('playwright');
const base = (process.env.COO_TEST_URL || 'http://127.0.0.1:7597').replace(/\/$/, '');
const output = path.resolve(__dirname, '../../../test-results/code-tip-vue-interactions');

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      const NativeWorker = window.Worker;
      window.codeTipWorkerAudit = [];
      window.Worker = class extends NativeWorker {
        constructor(url, options) {
          super(url, options);
          this.audit = { url: String(url), terminated: false };
          window.codeTipWorkerAudit.push(this.audit);
        }
        terminate() { this.audit.terminated = true; return super.terminate(); }
      };
    });
    await page.goto(`${base}/editors/assets/code_tip/index.html`);
    await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true', null, { timeout: 60000 });
    assert.equal(await page.evaluate(() => !!window.codeTipDemo?.editorApi), true, 'ready implies the API is already installed');
    await page.evaluate(async () => {
      const api = window.codeTipDemo.editorApi;
      api.setValue('console.log("<strong>text-only</strong>", 42); console.warn("warning-row"); console.error("error-row");');
      await api.run();
    });
    await page.getByText('<strong>text-only</strong> 42', { exact: true }).waitFor();
    assert.equal(await page.locator('.ct-console-list strong').count(), 0, 'console output is text, not injected markup');
    assert.equal(await page.locator('.ct-console-warn').last().textContent(), 'warning-row');
    assert.equal(await page.locator('.ct-console-error').last().textContent(), 'error-row');
    await page.getByRole('button', { name: '清空控制台', exact: true }).click();
    assert.equal(await page.locator('.ct-console-item').count(), 0);

    await page.evaluate(async () => {
      const api = window.codeTipDemo.editorApi;
      api.setValue('const impossible: = ;');
      await api.run();
    });
    await page.locator('.ct-status-error').waitFor();
    assert.ok(await page.locator('.ct-problem-error').count(), 'compiler errors appear in the Vue problem list');
    await page.evaluate(async () => {
      const api = window.codeTipDemo.editorApi;
      api.setValue('throw new Error("runtime-vue-check");');
      await api.run();
    });
    await page.waitForFunction(() => [...document.querySelectorAll('.ct-problem-message')]
      .some(element => element.textContent.includes('runtime-vue-check')));
    await page.getByRole('button', { name: '清空问题', exact: true }).click();
    await page.waitForFunction(() => ![...document.querySelectorAll('.ct-problem-message')]
      .some(element => element.textContent.includes('runtime-vue-check')));

    await page.evaluate(() => window.codeTipDemo.editorApi.setValue('console.log("keyboard-run-ok");'));
    await page.locator('.monaco-editor textarea').focus();
    await page.keyboard.press('Control+Enter');
    await page.waitForFunction(() => [...document.querySelectorAll('.ct-console-item')]
      .some(element => element.textContent.includes('keyboard-run-ok')));
    await page.screenshot({ path: path.join(output, 'desktop.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: path.join(output, 'mobile.png'), fullPage: true });

    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false })));
    assert.equal(await page.locator('.monaco-editor').count(), 0);
    assert.equal(await page.locator('.ct-preview-frame').count(), 0);
    assert.equal(await page.evaluate(() => window.codeTipDemo), undefined);
    assert.ok(await page.evaluate(() => window.codeTipWorkerAudit
      .filter(worker => worker.url.includes('compilerWorker')).every(worker => worker.terminated)));
    assert.deepEqual(errors, []);
    console.log('PASS CodeTip Vue compile, problems, console, shortcut, readiness and disposal');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
