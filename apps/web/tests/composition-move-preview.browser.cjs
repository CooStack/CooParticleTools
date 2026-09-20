const { chromium } = require('C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');

(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error' && message.text().includes('Shader')) errors.push(message.text()); });
    await page.goto('http://127.0.0.1:5176/legacy/composition_builder.html?__perfDebug=1');
    await page.getByRole('button', { name: '添加合成', exact: true }).click();
    await page.waitForFunction(() => !globalThis.__compositionBuilderApp.previewBuildInProgress);
    await page.keyboard.press('v');
    const read = () => page.evaluate(() => {
      const app = globalThis.__compositionBuilderApp;
      return { mode: app.compositionTool, snap: app.moveControl.translationSnap, paused: app.previewPaused,
        delta: app.compositionMoveOffset.value.x, value: app.getTreeTarget().translation.x,
        rebuilds: app.moveTestRebuilds, builds: app.moveTestBuilds };
    });
    assert.equal((await read()).mode, 'move');
    assert.equal((await read()).snap, null);
    await page.keyboard.down('Control');
    assert.equal((await read()).snap, 0.1);
    await page.keyboard.down('Shift');
    assert.equal((await read()).snap, 0.01);
    await page.keyboard.up('Shift');
    assert.equal((await read()).snap, 0.1);
    await page.keyboard.up('Control');
    assert.equal((await read()).snap, null);
    await page.evaluate(() => {
      const app = globalThis.__compositionBuilderApp;
      app.setPreviewPaused(false);
      const rebuild = app.rebuildPreview.bind(app), build = app.buildPreviewNow.bind(app);
      app.moveTestRebuilds = 0; app.moveTestBuilds = 0;
      app.rebuildPreview = (...args) => { app.moveTestRebuilds++; return rebuild(...args); };
      app.buildPreviewNow = (...args) => { app.moveTestBuilds++; return build(...args); };
      app.moveControl.dispatchEvent({ type: 'mouseDown' });
      for (let i = 0; i < 100; i++) {
        app.moveProxy.position.x += 0.01;
        app.moveControl.dispatchEvent({ type: 'objectChange' });
      }
      app.renderer.render(app.scene, app.camera);
    });
    let state = await read();
    assert.equal(state.paused, true);
    assert.equal(state.rebuilds, 0);
    assert.equal(state.builds, 0);
    assert.equal(state.value, 0, 'uncommitted drag does not leak into saved state');
    assert.ok(Math.abs(state.delta - 1) < 1e-8);
    const shaders = await page.evaluate(() => {
      const app = globalThis.__compositionBuilderApp;
      return { mask: Array.from(app.compositionMoveMask.value.image.data),
        shader: app._pointsShaderRef.vertexShader.includes('texelFetch(uCompositionMoveMask') };
    });
    assert.ok(shaders.mask.includes(255));
    assert.ok(shaders.shader);
    const changedPixels = await page.evaluate(() => {
      const app = globalThis.__compositionBuilderApp;
      const helper = app.moveControl.getHelper();
      helper.visible = false;
      const gl = app.renderer.getContext();
      const readPixels = () => {
        app.renderer.render(app.scene, app.camera);
        const data = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
        gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, data);
        return data;
      };
      const delta = app.compositionMoveOffset.value.clone();
      app.compositionMoveOffset.value.set(0, 0, 0);
      const before = readPixels();
      app.compositionMoveOffset.value.copy(delta);
      const after = readPixels();
      helper.visible = true;
      let changed = 0;
      for (let i = 0; i < before.length; i += 4) {
        if (before[i] !== after[i] || before[i + 1] !== after[i + 1] || before[i + 2] !== after[i + 2]) changed++;
      }
      return changed;
    });
    assert.ok(changedPixels > 0, 'the move uniform visibly moves particles without changing the gizmo');
    fs.mkdirSync('test-results/composition-move', { recursive: true });
    await page.screenshot({ path: 'test-results/composition-move/drag.png' });
    await page.evaluate(() => globalThis.__compositionBuilderApp.moveControl.dispatchEvent({ type: 'mouseUp' }));
    await page.waitForFunction(() => !globalThis.__compositionBuilderApp.previewBuildInProgress);
    state = await read();
    assert.equal(state.paused, false);
    assert.equal(state.rebuilds, 1);
    assert.equal(state.builds, 1);
    assert.ok(Math.abs(state.value - 1) < 1e-8);
    await page.evaluate(() => {
      const app = globalThis.__compositionBuilderApp;
      app.setPreviewPaused(true);
      app.moveControl.dispatchEvent({ type: 'mouseDown' });
      app.moveProxy.position.x += 2;
      app.moveControl.dispatchEvent({ type: 'objectChange' });
    });
    await page.keyboard.press('Escape');
    state = await read();
    assert.equal(state.paused, true, 'a manually paused preview stays paused');
    assert.ok(Math.abs(state.value - 1) < 1e-8);
    assert.equal(state.delta, 0);
    assert.equal(state.rebuilds, 1, 'cancel does not rebuild');
    await page.getByRole('button', { name: '选择', exact: true }).click();
    assert.equal((await read()).mode, 'select');
    const input = page.locator('[data-composition-translation="x"]');
    await input.focus();
    await page.keyboard.press('v');
    assert.equal((await read()).mode, 'select', 'typing V cannot switch tools');
    await input.press('Escape');
    await page.locator('.composition-tree-row.selected .composition-tree-pick').click();
    await page.keyboard.press('v');
    const canvas = await page.locator('#threeHost canvas').boundingBox();
    await page.mouse.move(canvas.x + 100, canvas.y + 130);
    await page.mouse.down();
    await page.mouse.move(canvas.x + 180, canvas.y + 210, { steps: 5 });
    await page.mouse.up();
    assert.equal((await read()).mode, 'select', 'marquee switches out of movement');
    assert.deepEqual(errors, []);
    console.log('PASS: V/editing guard, select/marquee exit, free/Ctrl/Shift snapping, pause preservation, 100 drag events with zero rebuilds, one commit rebuild, cancellation, shader preview.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
