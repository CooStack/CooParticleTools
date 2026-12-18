const assert = require('node:assert/strict');
const { chromium } = require('C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const route of ['generator', 'editors/composition_builder.html', 'editors/pointsbuilder.html', 'editors/composition_pointsbuilder.html']) {
      const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(`${process.env.COO_TEST_URL || 'http://127.0.0.1:7604'}/${route}`);
      await page.locator('.dv-tab').first().waitFor();
      if (route.startsWith('editors/')) await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
      await page.waitForTimeout(500);
      const canvas = page.locator('.coo-docking-workspace canvas').first();
      await canvas.waitFor();
      await canvas.evaluate(node => { window.__originalDockCanvas = node; });
      const tabs = page.locator('.dv-tab');
      const title = route === 'editors/composition_builder.html' ? '构建列表' : '对象';
      const source = tabs.filter({ hasText: new RegExp(`^${title}$`) }).first();
      const target = tabs.filter({ hasText: /^3D 视口$/ }).first();
      await source.dragTo(target);
      await page.waitForTimeout(300);
      assert.equal(await source.evaluate(el => el.closest('.dv-groupview') === [...document.querySelectorAll('.dv-tab')].find(tab => tab.textContent === '3D 视口').closest('.dv-groupview')), true);
      await target.click();
      assert.equal(await canvas.evaluate(node => node === window.__originalDockCanvas), true);
      await source.click();
      const [floating] = await Promise.all([
        page.waitForEvent('popup'),
        source.locator('xpath=ancestor::*[contains(@class,"dv-groupview")][1]').getByRole('button', { name: '浮动面板', exact: true }).click(),
      ]);
      await floating.locator('.coo-dock-popout-root .dv-tab').waitFor();
      assert.equal(await floating.locator('.dv-tab').textContent(), title);
      assert.equal(await canvas.evaluate(node => node === window.__originalDockCanvas), true);
      await floating.getByRole('button', { name: '停靠回主窗口' }).click();
      await source.waitFor();
      assert.deepEqual(errors, []);
      console.log(`PASS ${route}: merge tab, float selected panel, retain canvas`);
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
