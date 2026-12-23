const { chromium } = require('C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const { PNG } = require('C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/pngjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = process.env.WORKSPACE_TEST_URL || 'http://127.0.0.1:5175';

(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  const output = path.resolve('test-results/workspace-layout');
  fs.mkdirSync(output, { recursive: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    for (const url of ['/generator', '/composition', '/pointsbuilder']) {
      await page.goto(base + url);
      const ui = url === '/generator' ? page : page.frameLocator('.editor-page-frame');
      await ui.locator('[data-workspace-window="preview"] canvas').first().waitFor();
      await ui.getByRole('button', { name: '工作区', exact: true }).click();
      await ui.getByRole('button', { name: '自由布局', exact: true }).click();
      await ui.getByRole('button', { name: '关闭工作区菜单' }).click();
      const preview = ui.locator('[data-workspace-window="preview"]');
      for (const edge of ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se']) {
        const handle = ui.locator(`[data-workspace-frame="preview"] [data-edge="${edge}"]`);
        await handle.focus();
        await handle.press(edge.includes('w') ? 'ArrowRight' : edge.includes('e') ? 'ArrowLeft' : edge === 'n' ? 'ArrowDown' : 'ArrowUp');
      }
      await page.waitForTimeout(300);
      const canvas = preview.locator('canvas').first();
      const dimensions = await canvas.evaluate(node => ({
        width: node.width, height: node.height, cssWidth: node.clientWidth, cssHeight: node.clientHeight,
      }));
      assert.ok(Math.abs(dimensions.width / dimensions.cssWidth - dimensions.height / dimensions.cssHeight) < 0.04,
        `${url} resized renderer keeps aspect ${JSON.stringify(dimensions)}`);
      const png = PNG.sync.read(await canvas.screenshot());
      const colors = new Set();
      for (let index = 0; index < png.data.length; index += 64) colors.add(png.data.subarray(index, index + 3).toString('hex'));
      assert.ok(colors.size > 8, `${url} canvas is nonblank (${colors.size} colors)`);
      await ui.getByRole('button', { name: '工作区', exact: true }).click();
      await page.screenshot({ path: path.join(output, `${url.slice(1)}-menu.png`) });
      await ui.getByRole('button', { name: '关闭工作区菜单' }).click();
      if (url === '/generator') {
        await page.getByRole('button', { name: '代码', exact: true }).click();
        await page.waitForTimeout(100);
        assert.equal(await page.locator('.wl-window-frame:visible').count(), 0);
        await page.getByRole('button', { name: '编辑', exact: true }).click();
        await page.locator('.wl-floating').first().waitFor();
        assert.equal(await page.locator('.wl-floating').count(), 3);
        assert.equal(await page.locator('.wl-controls').count(), 1);
        const inspector = page.locator('[data-workspace-window="inspector"]');
        const current = await inspector.boundingBox();
        const grip = inspector.locator('.dock-grip');
        await grip.focus();
        await grip.press('ArrowLeft');
        assert.ok((await inspector.boundingBox()).x < current.x);
        // Import errors must preserve the active windows and remain visible to the user.
        await page.getByRole('button', { name: '工作区', exact: true }).click();
        await page.locator('.wl-popover input[type=file]').setInputFiles({
          name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{"format":"project"}'),
        });
        await page.locator('.wl-status:visible').waitFor();
        assert.equal(await page.locator('.wl-floating').count(), 3);
        await page.getByRole('button', { name: '关闭工作区菜单' }).click();
      }
      if (url === '/pointsbuilder') {
        const inspector = ui.locator('[data-workspace-window="inspector"]');
        // The default PointsBuilder tab may fit entirely inside the inspector.
        const spacer = await inspector.evaluateHandle(node => {
          const spacer = document.createElement('div');
          spacer.style.minHeight = '120%';
          node.append(spacer);
          node.scrollTop = node.scrollHeight;
          return spacer;
        });
        assert.ok(await inspector.evaluate(node => node.scrollTop > 0), 'inspector must scroll before testing its border');
        const bounds = await inspector.boundingBox();
        const border = ui.locator('[data-workspace-frame="inspector"] [data-edge="e"]');
        const hit = await border.boundingBox();
        assert.ok(Math.abs(hit.x + hit.width - bounds.x - bounds.width) < 2, 'resize border stays at edge after scrolling');
        await border.focus();
        await border.press('ArrowLeft');
        assert.ok((await inspector.boundingBox()).width < bounds.width);
        await spacer.evaluate(node => node.remove());
      }
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(300);
      const visibleFrames = await ui.locator('.wl-window-frame:visible').count();
      assert.equal(visibleFrames, 3);
      await ui.getByRole('button', { name: '工作区', exact: true }).click();
      await ui.getByRole('button', { name: '显示3D 视口窗口', exact: true }).click();
      assert.equal(await preview.evaluate(node => getComputedStyle(node).zIndex), '42', 'covered window is reachable from window list');
      await page.setViewportSize({ width: 1600, height: 1000 });
    }
    assert.deepEqual(errors, []);
    console.log('PASS: actual SPA iframe routes, eight resize handles, renderer aspect/nonblank pixels, view remount, keyboard movement, invalid import and scrolled borders.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
