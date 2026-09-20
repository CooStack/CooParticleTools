const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');
const runtimeRequire = process.env.COO_BROWSER_MODULES
  ? createRequire(path.join(process.env.COO_BROWSER_MODULES, '_toolbar.cjs')) : require;
const { chromium } = runtimeRequire('playwright');
const { PNG } = runtimeRequire('pngjs');

(async () => {
  const browser = await chromium.launch({ headless: true, channel: process.env.COO_BROWSER_CHANNEL || 'msedge' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.addInitScript(() => localStorage.setItem('pb_hotkeys_v2', JSON.stringify({
      version: 13, actions: { pickPoint: 'KeyE', triggerFocusedMove: '' }
    })));
    const errors = [];
    const failedAssets = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('response', (response) => {
      if (response.url().includes('/icons/lucide/') && !response.ok()) failedAssets.push(response.url());
    });
    await page.goto(`${process.env.COO_TEST_URL || 'http://127.0.0.1:5174'}/legacy/pointsbuilder.html?pb_debug=1`);
    await page.waitForSelector('#threeHost canvas', { timeout: 60000 });
    const tool = (name) => page.locator(`[data-point-tool="${name}"]`);
    await tool('line').click();
    await page.waitForFunction(() => document.querySelector('[data-point-tool="line"]').getAttribute('aria-pressed') === 'true');
    await tool('triangle').click();
    assert.equal(await tool('line').getAttribute('aria-pressed'), 'false');
    assert.equal(await tool('triangle').getAttribute('aria-pressed'), 'true');
    await page.keyboard.press('Escape');
    assert.equal(await tool('triangle').getAttribute('aria-pressed'), 'false');
    await tool('move').focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await tool('rotate').evaluate((el) => el === document.activeElement), true);
    await page.locator('#fileJson').setInputFiles({
      name: 'toolbar-fixture.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({
        root: { id: 'root', kind: 'ROOT', children: [
          { id: 'toolbar-circle', kind: 'add_circle', params: { r: 2, count: 32, ox: 0, oy: 0, oz: 0 }, children: [] }
        ] }
      }))
    });
    await page.locator('.card[data-id="toolbar-circle"]').waitFor();
    await page.locator('.card[data-id="toolbar-circle"] .card-head').click();
    await tool('move').click();
    await page.waitForTimeout(150);
    assert.equal(await tool('move').getAttribute('aria-pressed'), 'true');
    await tool('rotate').click();
    assert.equal(await tool('move').getAttribute('aria-pressed'), 'false');
    assert.equal(await tool('rotate').getAttribute('aria-pressed'), 'true');
    await page.keyboard.press('v');
    assert.equal(await tool('move').getAttribute('aria-pressed'), 'true');
    assert.equal(await tool('rotate').getAttribute('aria-pressed'), 'false');
    await page.keyboard.press('Escape');
    await tool('scale').click();
    assert.equal(await tool('scale').getAttribute('aria-pressed'), 'true');
    await page.waitForFunction(() => window.__pointsBuilderDebug.getGizmo()?.control.object);
    // Exercise the exact TransformControls event path with deterministic 3D deltas.
    const transform = async (mode, values) => {
      await tool({ translate: 'move', rotate: 'rotate', scale: 'scale' }[mode]).click();
      await page.evaluate(({ mode, values }) => {
        const gizmo = window.__pointsBuilderDebug.getGizmo();
        gizmo.control.dispatchEvent({ type: 'mouseDown' });
        if (mode === 'translate') gizmo.pivot.position.add({ x: values[0], y: values[1], z: values[2] });
        if (mode === 'scale') gizmo.pivot.scale.set(...values);
        if (mode === 'rotate') gizmo.pivot.rotation.set(...values);
        gizmo.control.dispatchEvent({ type: 'objectChange' });
        gizmo.control.dispatchEvent({ type: 'mouseUp' });
      }, { mode, values });
      await page.waitForTimeout(150);
    };
    const initialPoints = await page.evaluate(() => window.__pointsBuilderDebug.getPoints());
    await transform('translate', [1, 2, 3]);
    const movedPoints = await page.evaluate(() => window.__pointsBuilderDebug.getPoints());
    assert.equal(movedPoints.length, initialPoints.length);
    for (const axis of ['x', 'y', 'z']) {
      assert.ok(Math.abs(movedPoints[0][axis] - initialPoints[0][axis] - ({ x: 1, y: 2, z: 3 }[axis])) < 1e-6);
    }
    await transform('scale', [2, 1, 0.5]);
    const scaledPoints = await page.evaluate(() => window.__pointsBuilderDebug.getPoints());
    assert.ok(Math.abs(scaledPoints[0].x - (1 + (movedPoints[0].x - 1) * 2)) < 1e-6);
    await transform('rotate', [0, Math.PI / 2, 0]);
    await page.evaluate(() => window.__pointsBuilderDebug.undo());
    await page.waitForTimeout(150);
    const undone = await page.evaluate(() => window.__pointsBuilderDebug.getPoints());
    assert.ok(Math.abs(undone[0].x - scaledPoints[0].x) < 1e-6);
    await page.evaluate(() => window.__pointsBuilderDebug.redo());
    await page.waitForTimeout(150);

    // Verify real pointer dragging on a projected axis, including OrbitControls arbitration.
    await tool('move').click();
    const axis = await page.evaluate(() => {
      const debug = window.__pointsBuilderDebug;
      const gizmo = debug.getGizmo();
      const candidates = [];
      gizmo.helper.traverse((object) => {
        if (object.name === 'X' && object.isMesh && object.visible) {
          object.geometry.computeBoundingBox();
          const position = gizmo.pivot.position.clone();
          object.geometry.boundingBox.getCenter(position);
          object.localToWorld(position);
          const screen = debug.projectPoint(position);
          if (screen) candidates.push(screen);
        }
      });
      return candidates;
    });
    let dragged = false;
    for (const point of axis) {
      await page.mouse.move(point.x, point.y);
      const hit = await page.evaluate(() => window.__pointsBuilderDebug.getGizmo().control.axis);
      if (hit !== 'X') continue;
      await page.mouse.down();
      await page.mouse.move(point.x + 45, point.y, { steps: 8 });
      await page.mouse.up();
      dragged = true;
      break;
    }
    await page.screenshot({ path: '.probe/pointsbuilder-gizmo-debug.png' });
    assert.ok(dragged, `X axis must be pointer-pickable: ${JSON.stringify(axis)}`);
    // Cancel must roll back the entire gesture without leaving a transform node behind.
    const beforeCancel = await page.evaluate(() => JSON.stringify(window.__pointsBuilderDebug.getState()));
    await page.evaluate(() => {
      const gizmo = window.__pointsBuilderDebug.getGizmo();
      gizmo.control.dispatchEvent({ type: 'mouseDown' });
      gizmo.pivot.position.y += 8;
      gizmo.control.dispatchEvent({ type: 'objectChange' });
    });
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => JSON.stringify(window.__pointsBuilderDebug.getState())), beforeCancel);

    // A spatial Bezier handle uses its owner's local space, including affine ancestors.
    await page.locator('#fileJson').setInputFiles({
      name: 'bezier-fixture.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ root: { id: 'root', kind: 'ROOT', children: [{
        id: 'curve', kind: 'add_bezier_curve_multi', params: { count: 40, nodes: [
          { x: 0, y: 0, z: 0, shx: 1, shy: 1, shz: 0, ehx: -1, ehy: -1, ehz: 0 },
          { x: 4, y: 1, z: 2, shx: 1, shy: 0, shz: 0, ehx: -1, ehy: 1, ehz: 0 }
        ] }, children: []
      }] } }))
    });
    await page.waitForFunction(() => window.__pointsBuilderDebug.getState().root.children.some((node) => node.id === 'curve'));
    await page.evaluate(() => window.__pointsBuilderDebug.selectCard('curve'));
    await transform('scale', [2, 3, 0.5]);
    await page.evaluate(() => window.__pointsBuilderDebug.selectHandle('curve', 0, 'sh'));
    await tool('move').click();
    await page.waitForTimeout(120);
    const beforeHandle = await page.evaluate(() => window.__pointsBuilderDebug.getGizmoTargets()[0].position);
    await transform('translate', [0, 2, 0]);
    const afterHandle = await page.evaluate(() => window.__pointsBuilderDebug.getGizmoTargets()[0].position);
    assert.ok(Math.abs(afterHandle.y - beforeHandle.y - 2) < 1e-6);
    assert.ok(Math.abs(afterHandle.x - beforeHandle.x) < 1e-6);
    // Rotate and scale a handle around its anchor, not around the handle tip.
    await transform('scale', [2, 2, 2]);
    const scaledHandle = await page.evaluate(() => window.__pointsBuilderDebug.getGizmoTargets()[0].position);
    assert.ok(Math.abs(scaledHandle.x - afterHandle.x) > 0.5);
    await page.evaluate(() => window.__pointsBuilderDebug.selectBezierNode('curve', 1));
    await tool('move').click();
    const beforeNode = await page.evaluate(() => window.__pointsBuilderDebug.getGizmoTargets()[0].position);
    await transform('translate', [1, -1, 3]);
    const afterNode = await page.evaluate(() => window.__pointsBuilderDebug.getGizmoTargets()[0].position);
    for (const [axis, delta] of [['x', 1], ['y', -1], ['z', 3]]) {
      assert.ok(Math.abs(afterNode[axis] - beforeNode[axis] - delta) < 1e-6);
    }
    await page.screenshot({ path: '.probe/pointsbuilder-bezier-gizmo.png' });
    // Shift+V selects coordinate points; V retains the point selection.
    await page.locator('#fileJson').setInputFiles({
      name: 'selection-fixture.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ root: { id: 'root', kind: 'ROOT', children: [
        { id: 'line-a', kind: 'add_line', params: { sx: -2, sy: 0, sz: 0, ex: 2, ey: 0, ez: 0, count: 16 }, children: [] },
        { id: 'line-b', kind: 'add_line', params: { sx: -2, sy: 3, sz: 0, ex: 2, ey: 3, ez: 0, count: 16 }, children: [] }
      ] } }))
    });
    await page.waitForFunction(() => window.__pointsBuilderDebug.getState().root.children.some((node) => node.id === 'line-a'));
    const beforePointShortcut = await page.evaluate(() => window.__pointsBuilderDebug.getState().root.children);
    await page.keyboard.press('Shift+KeyV');
    assert.equal(await page.evaluate(() => window.__pointsBuilderDebug.getSelectionMode()), 'points');
    assert.equal(await page.evaluate(() => window.__pointsBuilderDebug.getGizmo().control.mode), 'translate');
    assert.deepEqual(await page.evaluate(() => window.__pointsBuilderDebug.getState().root.children), beforePointShortcut);
    await page.waitForTimeout(120);
    const startPoint = await page.evaluate(() => {
      const debug = window.__pointsBuilderDebug;
      return debug.projectPoint(debug.getEditablePoints().find((point) => point.nodeId === 'line-a' && point.keys?.[0] === 'sx').position);
    });
    await page.mouse.move(startPoint.x - 12, startPoint.y - 12);
    await page.mouse.down();
    await page.mouse.move(startPoint.x + 12, startPoint.y + 12, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(120);
    assert.equal(await page.evaluate(() => window.__pointsBuilderDebug.getGizmoTargets().length), 1);
    await page.keyboard.press('Shift+KeyV');
    await page.keyboard.press('v');
    assert.equal(await page.evaluate(() => window.__pointsBuilderDebug.getSelectionMode()), 'points');
    await transform('translate', [1, 2, 3]);
    const lineState = await page.evaluate(() => window.__pointsBuilderDebug.getState().root.children);
    assert.deepEqual(['sx', 'sy', 'sz'].map((key) => lineState[0].params[key]), [-1, 2, 3]);
    assert.deepEqual(['ex', 'ey', 'ez'].map((key) => lineState[0].params[key]), [2, 0, 0]);
    assert.deepEqual(['sx', 'sy', 'sz'].map((key) => lineState[1].params[key]), [-2, 3, 0]);
    assert.equal(lineState[0].kind, 'add_line');

    await page.evaluate(() => {
      const debug = window.__pointsBuilderDebug;
      debug.selectEditPoints(debug.getEditablePoints().filter((point) => point.keys?.[0] === 'ex'));
    });
    const beforeMulti = await page.evaluate(() => window.__pointsBuilderDebug.getGizmoTargets().map((point) => point.position));
    await transform('translate', [0.5, -0.5, 1]);
    const afterMulti = await page.evaluate(() => window.__pointsBuilderDebug.getGizmoTargets().map((point) => point.position));
    assert.equal(afterMulti.length, 2);
    for (let index = 0; index < 2; index++) {
      assert.ok(Math.abs(afterMulti[index].x - beforeMulti[index].x - 0.5) < 1e-6);
      assert.ok(Math.abs(afterMulti[index].z - beforeMulti[index].z - 1) < 1e-6);
    }
    await page.screenshot({ path: '.probe/pointsbuilder-point-selection.png' });
    await tool('select-cards').click();
    assert.equal(await page.evaluate(() => window.__pointsBuilderDebug.getSelectionMode()), 'cards');
    assert.ok(await page.evaluate(() => window.__pointsBuilderDebug.getGizmoTargets().every((target) => target.type === 'card')));
    await transform('translate', [0, 1, 0]);
    const directLines = await page.evaluate(() => window.__pointsBuilderDebug.getState().root.children);
    assert.deepEqual(directLines.map((node) => node.kind), ['add_line', 'add_line']);
    await transform('rotate', [0, Math.PI / 4, 0]);
    await transform('scale', [2, 1, 0.5]);
    const transformedLines = await page.evaluate(() => window.__pointsBuilderDebug.getState().root.children);
    assert.deepEqual(transformedLines.map((node) => node.kind), ['add_line', 'add_line']);
    assert.deepEqual(transformedLines.map((node) => node.id), ['line-a', 'line-b']);
    assert.ok(transformedLines.every((node) => !node.children?.length));
    const beforeDirectUndo = JSON.stringify(transformedLines);
    await page.evaluate(() => window.__pointsBuilderDebug.undo());
    await page.waitForTimeout(120);
    assert.notEqual(await page.evaluate(() => JSON.stringify(window.__pointsBuilderDebug.getState().root.children)), beforeDirectUndo);
    await page.evaluate(() => window.__pointsBuilderDebug.redo());
    await page.waitForTimeout(120);
    assert.equal(await page.evaluate(() => JSON.stringify(window.__pointsBuilderDebug.getState().root.children)), beforeDirectUndo);
    // Previously generated wrappers for point-defined cards are baked back into coordinates.
    await page.locator('#fileJson').setInputFiles({
      name: 'old-wrapper.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ root: { id: 'root', kind: 'ROOT', children: [{
        id: 'old-wrapper', kind: 'add_builder', gizmoSourceId: 'old-line', params: { ox: 0, oy: 0, oz: 0 },
        children: [
          { id: 'old-line', kind: 'add_line', params: { sx: 0, sy: 0, sz: 0, ex: 2, ey: 0, ez: 0, count: 16 }, children: [] },
          { id: 'old-affine', kind: 'affine_transform', gizmoSourceId: 'old-line',
            params: { matrix: [2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 3, 4, 5, 1] }, children: [] }
        ]
      }] } }))
    });
    await page.waitForFunction(() => window.__pointsBuilderDebug.getState().root.children.some((node) => node.id === 'old-wrapper'));
    await page.evaluate(() => window.__pointsBuilderDebug.selectCard('old-line'));
    await transform('translate', [1, 2, 3]);
    const baked = await page.evaluate(() => window.__pointsBuilderDebug.getState().root.children);
    assert.equal(baked.length, 1);
    assert.equal(baked[0].kind, 'add_line');
    assert.deepEqual(['sx', 'sy', 'sz'].map((key) => baked[0].params[key]), [4, 6, 8]);
    assert.deepEqual(['ex', 'ey', 'ez'].map((key) => baked[0].params[key]), [8, 6, 8]);
    await page.screenshot({ path: '.probe/pointsbuilder-toolbar-desktop.png' });
    async function assertCanvasPixels() {
      const png = PNG.sync.read(await page.locator('#threeHost canvas').screenshot());
      const colors = new Set();
      for (let index = 0; index < png.data.length; index += 64) {
        colors.add(`${png.data[index]},${png.data[index + 1]},${png.data[index + 2]}`);
      }
      assert.ok(colors.size > 30, '3D canvas must contain rendered geometry');
    }
    await assertCanvasPixels();
    for (const width of [820, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.locator('#btnSnapTools').click();
      assert.equal(await page.locator('#btnSnapTools').getAttribute('aria-expanded'), 'true');
      const bounds = await page.locator('#snapToolsPopover').boundingBox();
      assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width + 1);
      await page.keyboard.press('Escape');
      await tool('move').focus();
      await page.keyboard.press('Home');
      await page.screenshot({ path: `.probe/pointsbuilder-toolbar-${width}.png` });
      const toolbar = await page.locator('#pointsTools').boundingBox();
      assert.ok(toolbar.width <= width);
      const canvas = await page.locator('#threeHost canvas').boundingBox();
      assert.ok(canvas.height > 200 && canvas.width > 200, 'mobile canvas must not collapse');
      await assertCanvasPixels();
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(failedAssets, []);
    console.log('Toolbar interaction, transforms, keyboard, popovers and responsive checks passed.');
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
