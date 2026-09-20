const { chromium } = require('C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = process.env.WORKSPACE_TEST_URL || 'http://127.0.0.1:5175';
const output = path.resolve('test-results/workspace-layout');
const near = (a, b, message) => assert.ok(Math.abs(a - b) < 3, `${message}: ${a} != ${b}`);

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const drag = async (locator, dx, dy) => {
      const rect = await locator.boundingBox();
      assert.ok(rect, 'drag target visible');
      await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
      await page.mouse.down();
      await page.mouse.move(rect.x + rect.width / 2 + dx, rect.y + rect.height / 2 + dy, { steps: 8 });
      await page.mouse.up();
    };
    for (const [editor, url] of [
      ['generator', '/generator'],
      ['composition', '/legacy/composition_builder.html'],
      ['pointsbuilder', '/legacy/pointsbuilder.html'],
      ['composition-pointsbuilder', '/legacy/composition_pointsbuilder.html'],
      ['shader', '/legacy/shader_builder.html'],
    ]) {
      await page.goto(`${base}${url}`);
      const windows = page.locator('[data-workspace-window]');
      await windows.first().waitFor();
      await page.waitForFunction(() => document.querySelectorAll('[data-workspace-window]').length === 3);
      await page.waitForTimeout(1200);
      assert.equal(await page.locator('.wl-floating').count(), 0, `${editor} defaults unchanged`);
      const original = await page.locator('[data-workspace-window="inspector"]').boundingBox();
      await page.getByRole('button', { name: '工作区', exact: true }).click();
      await page.getByRole('button', { name: '自由布局', exact: true }).click();
      await page.getByRole('button', { name: '关闭工作区菜单' }).click();
      assert.equal(await page.locator('.wl-floating').count(), 3);
      const inspector = page.locator('[data-workspace-window="inspector"]');
      const size = await inspector.boundingBox();
      near(size.width, original.width, `${editor} entry preserves width`);
      await drag(page.locator('[data-workspace-frame="inspector"] [data-edge="nw"]'), -50, 80);
      const resized = await inspector.boundingBox();
      near(resized.width, size.width + 50, `${editor} resize width`);
      near(resized.height, size.height - 80, `${editor} resize height`);
      near(resized.x + resized.width, size.x + size.width, `${editor} anchored right`);
      const header = inspector.locator('.wl-drag-handle');
      await drag(header, -160, -30);
      const moved = await inspector.boundingBox();
      near(moved.x, resized.x - 160, `${editor} move horizontally`);
      near(moved.y, resized.y - 30, `${editor} move vertically`);
      await page.screenshot({ path: path.join(output, `${editor}-canvas.png`) });
      const grip = await header.boundingBox();
      await page.mouse.move(grip.x + 50, grip.y + 15);
      await page.mouse.down();
      await page.mouse.move(grip.x - 50, grip.y + 60, { steps: 5 });
      await page.keyboard.press('Escape');
      await page.mouse.up();
      near((await inspector.boundingBox()).x, moved.x, `${editor} Escape cancels`);
      await page.getByRole('button', { name: '工作区', exact: true }).click();
      await page.getByRole('textbox', { name: '工作区名称' }).fill(`布局-${editor}`);
      await page.getByRole('button', { name: '另存为', exact: true }).click();
      const downloadPromise = page.waitForEvent('download');
      await page.getByRole('button', { name: '导出工作区', exact: true }).click();
      const download = await downloadPromise;
      const file = path.join(output, `${editor}.json`);
      await download.saveAs(file);
      const exported = JSON.parse(fs.readFileSync(file, 'utf8'));
      assert.equal(exported.format, 'coo-workspace');
      assert.equal(exported.layouts[editor].windows.length, 3);
      await page.getByRole('button', { name: '恢复当前编辑器默认布局' }).click();
      assert.equal(await page.locator('.wl-floating').count(), 0);
      await page.locator('.wl-popover input[type="file"]').setInputFiles(file);
      await page.waitForFunction(() => document.querySelectorAll('.wl-floating').length === 3);
      await page.getByRole('button', { name: '关闭工作区菜单' }).click();
      near((await inspector.boundingBox()).x, moved.x, `${editor} import restores x`);
      await page.reload();
      await page.locator('.wl-floating').first().waitFor();
      near((await inspector.boundingBox()).width, resized.width, `${editor} reload restores width`);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(300);
      for (const box of await page.locator('.wl-floating').evaluateAll(nodes => nodes.map(node => {
        const r = node.getBoundingClientRect(); return { x: r.x, y: r.y, right: r.right, bottom: r.bottom };
      }))) {
        assert.ok(box.x >= 0 && box.y >= 0 && box.right <= 391 && box.bottom <= 845, `${editor} mobile containment ${JSON.stringify(box)}`);
      }
      await page.screenshot({ path: path.join(output, `${editor}-mobile.png`) });
      await page.setViewportSize({ width: 1600, height: 1000 });
      await page.getByRole('button', { name: '工作区', exact: true }).click();
      await page.getByRole('button', { name: '恢复当前编辑器默认布局' }).click();
    }
    assert.deepEqual(errors, []);
    console.log('PASS: five editors, default/canvas layouts, resize, move, Escape, save/export/import, reload and mobile bounds.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
