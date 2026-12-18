const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const runtime = createRequire(`${process.env.COO_BROWSER_MODULES || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'}/_test.cjs`);
const { chromium } = runtime('playwright');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1480, height: 940 } });
    const errors = [];
    const external = [];
    page.on('pageerror', error => errors.push(error.message));
    // A stalled external font request must never block the desktop editor.
    await page.route(/https:\/\/(fonts.googleapis.com|fonts.gstatic.com)\//, route => {
      external.push(route.request().url());
      return new Promise(() => {});
    });
    await page.goto(`${process.env.COO_TEST_URL || 'http://127.0.0.1:7602'}/composition`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.querySelector('.editor-page-frame')?.contentDocument?.documentElement.dataset.editorReady === 'true', null, { timeout: 10000 });
    const frame = await page.locator('.editor-page-frame').elementHandle().then(el => el.contentFrame());
    await frame.locator('#btnProjectEditorTab').click();
    await frame.locator('[data-pf="projectName"]').first().fill('ProductionReady');
    await frame.locator('[data-pf="projectName"]').first().press('Tab');
    const canvas = await frame.locator('#threeHost canvas').boundingBox();
    assert.ok(canvas.width > 300 && canvas.height > 400);
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    const response = await page.request.get(`${process.env.COO_TEST_URL || 'http://127.0.0.1:7602'}/editors/assets/particles/data/index.json`);
    assert.ok(response.ok());
    await response.json();
    await page.screenshot({ path: 'test-results/composition-production.png' });
    console.log('PASS: production SPA Composition mounts and accepts edits without external fonts');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
