const assert = require('node:assert/strict');
const { resetWorkspace } = require('./workspace-reset-helpers.cjs');
const { chromium } = require('C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const base = process.env.COO_TEST_URL || 'http://127.0.0.1:7604';
  try {
    for (const route of [
      'generator',
      'editors/composition_builder.html',
      'editors/pointsbuilder.html',
      'editors/composition_pointsbuilder.html'
    ]) {
      const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(`${base}/${route}`);
      await page.locator('.coo-docking-workspace').waitFor();
      if (route.startsWith('editors/')) {
        await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
      }
      const canvas = page.locator('.coo-docking-workspace canvas').first();
      await canvas.waitFor();
      const before = await canvas.boundingBox();
      assert.ok(before && before.width > 100 && before.height > 100, JSON.stringify({ route, before }));

      assert.equal(await page.getByRole('button', { name: /^重置工作区/ }).count(), 0);
      const objects = page.locator('.dv-tab').filter({ hasText: route === 'editors/composition_builder.html' ? /^构建列表$/ : /^对象$/ }).first();
      const preview = page.locator('.dv-tab').filter({ hasText: /^3D 视口$/ }).first();
      const merged = () => objects.evaluate(tab => [...tab.closest('.dv-groupview').querySelectorAll('.dv-tab')].some(t => t.textContent === '3D 视口'));
      await objects.dragTo(preview, { targetPosition: { x: 30, y: 15 } });
      assert.equal(await merged(), true);
      await resetWorkspace(page, { accept: false });
      assert.equal(await merged(), true, 'cancel keeps the custom layout');
      await resetWorkspace(page);
      assert.equal(await merged(), false, 'confirm restores the default layout');
      await page.waitForTimeout(120);
      const after = await canvas.boundingBox();
      assert.ok(after && after.width > 100 && after.height > 100, JSON.stringify({ route, after }));
      assert.deepEqual(errors, []);
      console.log(`PASS ${route}: dock workspace and reset keep canvas visible`);
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
