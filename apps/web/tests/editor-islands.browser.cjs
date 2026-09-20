const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const runtimeRequire = process.env.COO_BROWSER_MODULES
  ? createRequire(path.join(process.env.COO_BROWSER_MODULES, '_islands.cjs')) : require;
const { chromium } = runtimeRequire('playwright');
const { PNG } = runtimeRequire('pngjs');

(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  const output = path.resolve('test-results/editor-islands');
  fs.mkdirSync(output, { recursive: true });
  try {
    for (const name of ['pointsbuilder', 'composition_builder', 'composition_pointsbuilder']) {
      const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(`${process.env.COO_TEST_URL || 'http://127.0.0.1:5176'}/legacy/${name}.html`);
      await page.locator('#threeHost canvas').waitFor({ timeout: 60000 });
      const composition = name === 'composition_builder';
      for (const width of [1600, 1200, 768, 390]) {
        await page.setViewportSize({ width, height: 1000 });
        await page.waitForTimeout(300);
        const bounds = await page.locator('#threeHost canvas').boundingBox();
        assert.ok(bounds.width > 150 && bounds.height >= 250, `${name}/${width}: usable canvas`);
        assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width + 1, 'canvas stays in viewport');
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}/${width}: no page overflow`);
        if (composition) {
          const viewer = await page.locator('#viewerWrap').boundingBox();
          assert.ok(Math.abs(bounds.height - viewer.height) <= 2, 'canvas fills preview island');
          const toolbar = await page.locator('.preview-title-row').boundingBox();
          const tools = await page.locator('#compositionTools').boundingBox();
          assert.ok(tools.y >= toolbar.y + toolbar.height, 'tool islands do not overlap');
          await page.locator('#btnProjectEditorTab').click();
          assert.equal(await page.locator('#projectSection').isVisible(), true);
          await page.locator('#btnCardEditorTab').click();
        }
        // Inspect the actual rendered canvas, excluding surrounding UI chrome.
        const image = PNG.sync.read(await page.locator('#threeHost canvas').screenshot());
        const colors = new Set();
        for (let i = 0; i < image.data.length; i += 16) {
          colors.add(`${image.data[i]},${image.data[i + 1]},${image.data[i + 2]}`);
        }
        assert.ok(colors.size > 8, `${name}/${width}: nonblank scene`);
        await page.screenshot({ path: path.join(output, `${name}-${width}.png`) });
      }
      await page.setViewportSize({ width: 1600, height: 1000 });
      await page.evaluate(() => { document.body.dataset.theme = 'glass-light-neutral'; });
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(output, `${name}-glass.png`) });
      assert.deepEqual(errors, []);
      await page.close();
    }
    console.log('PASS: three editor entries, four widths, full-size nonblank canvases, island spacing, tabs, glass theme.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
