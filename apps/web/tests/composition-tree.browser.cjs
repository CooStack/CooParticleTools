const { chromium } = require('C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const base = (process.env.COO_TEST_URL || 'http://127.0.0.1:7597').replace(/\/$/, '');

(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'msedge', args: ['--enable-webgl', '--ignore-gpu-blocklist'] });
  const errors = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`${base}/editors/composition_builder.html?__perfDebug=1`);
    await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
    await page.waitForFunction(() => !!globalThis.__compositionBuilderApp);
    await page.getByRole('button', { name: '添加合成', exact: true }).click();
    await page.locator('.composition-tree-row.selected').getByRole('button', { name: '添加子卡片', exact: true }).click();
    await page.getByRole('menuitem', { name: '合成', exact: true }).click();
    await page.locator('.composition-tree-row.selected').getByRole('button', { name: '添加子卡片', exact: true }).click();
    await page.getByRole('menuitem', { name: '粒子', exact: true }).click();
    assert.ok(await page.locator('.composition-tree-children .composition-tree-children').count());
    const position = page.locator('[data-composition-translation="x"]');
    await position.fill('3');
    await position.press('Tab');
    assert.equal(await page.evaluate(() => globalThis.__compositionBuilderApp.getTreeTarget().translation.x), 3);
    await page.getByRole('button', { name: '移动合成', exact: true }).click();
    assert.equal(await page.evaluate(() => !!globalThis.__compositionBuilderApp.moveControl.object), true);
    await page.evaluate(() => {
      const app = globalThis.__compositionBuilderApp;
      app.moveControl.dispatchEvent({ type: 'mouseDown' });
      app.moveProxy.position.x += 2;
      app.moveControl.dispatchEvent({ type: 'objectChange' });
      app.moveControl.dispatchEvent({ type: 'mouseUp' });
    });
    assert.equal(await page.evaluate(() => globalThis.__compositionBuilderApp.getTreeTarget().translation.x), 5);
    await page.evaluate(() => globalThis.__compositionBuilderApp.undo());
    assert.equal(await page.evaluate(() => globalThis.__compositionBuilderApp.getTreeTarget().translation.x), 3);
    await page.evaluate(() => globalThis.__compositionBuilderApp.redo());
    assert.equal(await page.evaluate(() => globalThis.__compositionBuilderApp.getTreeTarget().translation.x), 5);
    await page.evaluate(() => {
      const app = globalThis.__compositionBuilderApp;
      app.moveControl.dispatchEvent({ type: 'mouseDown' });
      app.moveProxy.position.x += 2;
      app.moveControl.dispatchEvent({ type: 'objectChange' });
    });
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => globalThis.__compositionBuilderApp.getTreeTarget().translation.x), 5);
    assert.equal(await page.evaluate(() => globalThis.__compositionBuilderApp.controls.enabled), true);
    await page.waitForFunction(() => !globalThis.__compositionBuilderApp.previewBuildInProgress);
    const preview = await page.evaluate(() => {
      const app = globalThis.__compositionBuilderApp;
      app.generateCodeAndRender(true);
      return { points: app.previewBasePoints, code: app.dom.kotlinOut.textContent };
    });
    assert.ok(preview.points.some((point) => point.x === 5), 'nested offset reaches particle geometry');
    assert.ok(preview.code.includes('5.0'), 'nested offset reaches Kotlin output');
    let grip;
    for (const distance of [0.75, 1, 1.5, 2, 2.5, 3]) {
      const p = await page.evaluate((d) => {
        const app = globalThis.__compositionBuilderApp;
        const point = app.moveProxy.position.clone();
        point.x += d;
        point.project(app.camera);
        const rect = app.renderer.domElement.getBoundingClientRect();
        return { x: rect.x + (point.x + 1) * rect.width / 2, y: rect.y + (1 - point.y) * rect.height / 2 };
      }, distance);
      await page.mouse.move(p.x, p.y);
      if (await page.evaluate(() => globalThis.__compositionBuilderApp.moveControl.axis === 'X')) { grip = p; break; }
    }
    assert.ok(grip, 'X translation handle is reachable');
    await page.mouse.down();
    await page.mouse.move(grip.x + 35, grip.y + 10, { steps: 6 });
    await page.mouse.up();
    const draggedX = await page.evaluate(() => globalThis.__compositionBuilderApp.getTreeTarget().translation.x);
    assert.notEqual(draggedX, 5, 'real pointer drag moves the selected nested node');
    await page.evaluate(() => globalThis.__compositionBuilderApp.undo());
    assert.equal(await page.evaluate(() => globalThis.__compositionBuilderApp.getTreeTarget().translation.x), 5);
    await page.waitForFunction(() => !globalThis.__compositionBuilderApp.previewBuildInProgress);
    const pixels = await page.evaluate(() => {
      const app = globalThis.__compositionBuilderApp;
      app.renderer.render(app.scene, app.camera);
      const gl = app.renderer.getContext();
      const values = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
      gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, values);
      let colorful = 0;
      for (let i = 0; i < values.length; i += 4) {
        if (Math.max(values[i], values[i + 1], values[i + 2]) - Math.min(values[i], values[i + 1], values[i + 2]) > 70) colorful++;
      }
      return colorful;
    });
    assert.ok(pixels > 100, 'rendered canvas contains colored scene pixels');
    const selectedRow = page.locator('.composition-tree-row.selected');
    assert.equal(await selectedRow.locator('.composition-tree-actions button').count(), 2);
    const rowBox = await selectedRow.boundingBox();
    assert.ok(rowBox.height <= 42, 'tree rows remain single-line and match PointsBuilder density');
    await selectedRow.locator('.composition-tree-pick').click({ button: 'right' });
    await page.getByRole('menuitem', { name: '复制', exact: true }).click();
    assert.equal(await page.evaluate(() => globalThis.__compositionBuilderApp.getTreeTarget().name), '粒子 1 副本');
    await page.evaluate(() => globalThis.__compositionBuilderApp.undo());
    await page.locator('[data-act="select-card"]').last().click();
    await page.locator('.composition-tree-row.selected .composition-tree-pick').click({ button: 'right' });
    await page.getByRole('menuitemcheckbox', { name: '隐藏合成', exact: true }).click();
    assert.equal(await page.evaluate(() => globalThis.__compositionBuilderApp.getFocusedCard().previewVisible), false);
    await page.locator('.composition-tree-row.selected .composition-tree-pick').click({ button: 'right' });
    await page.getByRole('menuitemcheckbox', { name: '显示合成', exact: true }).click();
    const fold = page.locator('[data-tree-action="fold-card"]').last();
    await fold.click();
    assert.equal(await fold.getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('[data-tree-action="select"]:not([inert] *)').count(), 0);
    await page.locator('[data-tree-action="fold-card"]').last().click();
    await page.locator('[data-tree-action="select"]').last().click();
    fs.mkdirSync('test-results/composition-tree', { recursive: true });
    await page.screenshot({ path: 'test-results/composition-tree/desktop.png', fullPage: true });
    await page.locator('.composition-layer-sidebar').screenshot({ path: 'test-results/composition-tree/sidebar.png' });
    console.log('desktop', await page.locator('#threeHost canvas').boundingBox());
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: 'test-results/composition-tree/mobile.png', fullPage: true });
    await position.scrollIntoViewIfNeeded();
    const mobileField = await position.boundingBox();
    assert.ok(mobileField.x >= 0 && mobileField.x + mobileField.width <= 390);
    await page.screenshot({ path: 'test-results/composition-tree/mobile-inspector.png', fullPage: true });
    assert.deepEqual(errors, []);
    console.log('Composition tree, translation, history and cancel: passed');
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
