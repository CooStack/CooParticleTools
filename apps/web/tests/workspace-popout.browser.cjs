const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');

const base = process.env.COO_TEST_URL || 'http://127.0.0.1:7604';
const groupFor = (page, title) => page.locator('.dv-groupview').filter({
  has: page.locator('.dv-tab').filter({ hasText: new RegExp(`^${title}$`) }),
}).first();

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  fs.mkdirSync('test-results/workspace-popout', { recursive: true });
  try {
    for (const route of ['generator', 'editors/composition_builder.html', 'editors/pointsbuilder.html', 'editors/composition_pointsbuilder.html']) {
      const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('popup', popup => popup.on('pageerror', error => errors.push(error.message)));
      await page.goto(`${base}/${route}`);
      await page.locator('.dv-tab').first().waitFor();
      if (route.startsWith('editors/')) await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
      await page.waitForTimeout(300);
      const title = route === 'editors/composition_builder.html' ? '构建列表' : '对象';
      const group = groupFor(page, title);
      await page.locator('.coo-dock-content.generator-left > .coo-docked-content:visible, .coo-dock-content > .panel.left:visible').first()
        .evaluate(node => { window.__originalPanel = node; });
      const [popup] = await Promise.all([
        page.waitForEvent('popup'),
        group.getByRole('button', { name: '浮动面板', exact: true }).click(),
      ]);
      await popup.locator('.coo-dock-popout-root .coo-docked-content').waitFor();
      assert.equal(await popup.evaluate(() => document.querySelector('.coo-docked-content') === opener.__originalPanel), true);
      assert.equal(await popup.locator('.dv-tab').getByText(title, { exact: true }).isVisible(), true);
      assert.equal(await groupFor(popup, title).getByRole('button', { name: '停靠回主窗口' }).isVisible(), true);
      const bounds = await popup.locator('.coo-docked-content').boundingBox();
      assert.ok(bounds.width > 250 && bounds.height > 200, JSON.stringify({ route, bounds }));
      assert.equal(await popup.evaluate(() => getComputedStyle(document.querySelector('.coo-dock-popout-root')).getPropertyValue('--text').trim()), await page.locator('.coo-dock-content').first().evaluate(node => getComputedStyle(node).getPropertyValue('--text').trim()));
      await popup.screenshot({ path: `test-results/workspace-popout/${route.replaceAll('/', '-')}.png` });
      await groupFor(popup, title).getByRole('button', { name: '停靠回主窗口' }).click();
      await page.waitForFunction(() => document.querySelector('.coo-docking-workspace').contains(window.__originalPanel));
      assert.equal(popup.isClosed(), true);
      const canvas = page.locator('.coo-docking-workspace canvas').first();
      await canvas.evaluate(node => { window.__originalCanvas = node; });
      const [viewport] = await Promise.all([
        page.waitForEvent('popup'),
        groupFor(page, '3D 视口').getByRole('button', { name: '浮动面板', exact: true }).click(),
      ]);
      await viewport.locator('.coo-dock-popout-root canvas').waitFor();
      await viewport.waitForTimeout(200);
      assert.equal(await viewport.evaluate(() => document.contains(opener.__originalCanvas)), true);
      const size = await viewport.locator('canvas').first().boundingBox();
      assert.ok(size.width > 200 && size.height > 200, JSON.stringify({ route, size }));
      await viewport.screenshot({ path: `test-results/workspace-popout/viewport-${route.replaceAll('/', '-')}.png` });
      await viewport.close({ runBeforeUnload: true });
      await page.waitForFunction(() => document.querySelector('.coo-docking-workspace').contains(window.__originalCanvas));
      assert.deepEqual(errors, [], route);
      console.log(`PASS ${route}: native popout shell, same live node/canvas, theme, dock-back/OS close`);
      await page.close();
    }

    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    await page.goto(`${base}/generator`);
    await page.locator('.dv-tab').first().waitFor();
    const source = page.locator('.dv-tab').filter({ hasText: /^对象$/ }).first();
    const target = page.locator('.dv-tab').filter({ hasText: /^3D 视口$/ }).first();
    const from = await source.boundingBox();
    const to = await target.boundingBox();
    await page.mouse.move(from.x + 25, from.y + 15);
    await page.mouse.down();
    await page.mouse.move(from.x + 50, from.y + 30, { steps: 8 });
    await page.mouse.move(to.x + 30, to.y + 15, { steps: 12 });
    await page.mouse.move(to.x + 34, to.y + 15, { steps: 2 });
    await page.waitForTimeout(150);
    assert.equal(await page.locator('.coo-dock-drag-preview').count(), 1);
    assert.equal(await page.locator('.coo-dock-drag-preview').textContent(), '对象');
    assert.equal(await page.locator('[data-dock-kind="tab"]').count(), 1);
    await page.screenshot({ path: 'test-results/workspace-popout/drag-preview.png' });
    await page.mouse.up();
    await page.waitForTimeout(150);
    assert.equal(await page.locator('.coo-dock-drag-preview').count(), 0);
    assert.equal(await source.evaluate(node => node.closest('.dv-groupview') === [...document.querySelectorAll('.dv-tab')].find(tab => tab.textContent === '3D 视口').closest('.dv-groupview')), true);
    console.log('PASS drag: compact ghost, dock hint, merge, cleanup');
    await page.close();
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
