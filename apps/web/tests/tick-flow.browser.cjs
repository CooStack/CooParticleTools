const assert = require('node:assert/strict');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { createRequire } = require('node:module');
const runtimeRequire = createRequire(join(process.env.COO_BROWSER_MODULES
  || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', '_flow.cjs'));
const { chromium } = runtimeRequire('playwright');
const base = process.env.COO_TEST_URL || 'http://127.0.0.1:5175';

async function select(page, field, text) {
  await field.locator('.cp-select-trigger').click();
  await page.getByRole('option', { name: text, exact: true }).click();
}

async function connectPorts(page, source, target) {
  await source.scrollIntoViewIfNeeded();
  const a = await source.boundingBox();
  const b = await target.boundingBox();
  assert.ok(a && b, 'ports are drawn');
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 10 });
  await page.mouse.up();
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1536, height: 980 } });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${base}/editors/composition_builder.html?__perfDebug=1`);
    await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
    await page.locator('.dv-tab').getByText('根组合行为', { exact: true }).click();
    const editor = page.locator('#compositionBehaviorSection .tick-actions');
    await editor.waitFor();
    assert.equal(await editor.getByText('根组合显示行为', { exact: true }).count(), 1);
    await editor.getByRole('button', { name: '展开流程图' }).click();
    const workspace = page.getByRole('dialog', { name: '根组合显示行为' });
    const nodeKind = workspace.locator('.tick-toolbar');
    const add = workspace.getByRole('button', { name: '添加节点', exact: true });
    await add.click();
    await select(page, nodeKind, '绕组合轴旋转');
    await add.click();
    const angle = workspace.getByRole('spinbutton', { name: '弧度 (rad)', exact: true });
    await angle.fill(String(Math.PI / 2));
    await angle.press('Enter');
    const entry = workspace.locator('[data-tick-kind="entry"]');
    const branch = workspace.locator('[data-tick-kind="branch"]');
    const rotation = workspace.locator('[data-tick-kind="composeRotate"]');
    await workspace.getByRole('button', { name: '适应流程图' }).click();
    assert.equal(await workspace.locator('.vue-flow__edge').count(), 3);
    await branch.locator('.flow-node-label').click();
    const trueField = workspace.locator('.tick-inspector label').filter({ has: page.getByText('是', { exact: true }) });
    await select(page, trueField, '未连接');
    await page.waitForFunction(() => document.querySelectorAll('.vue-flow__edge').length === 2);
    await connectPorts(page, branch.locator('[data-handleid="next"]'), rotation.locator('[data-handleid="exec"]'));
    await page.waitForFunction(() => document.querySelectorAll('.vue-flow__edge').length === 3);
    const result = await page.evaluate(() => {
      const app = globalThis.__compositionBuilderApp;
      const { tickActions } = app.state;
      const vars = {};
      app.applyExpressionGlobalsOnce(app.buildPreviewRuntimeActions(0), 0, 0, vars);
      app.generateCodeAndRender(true);
      return { tickActions, savedFlow: JSON.parse(localStorage.getItem('cb_state_v1')).tickActions, quaternion: vars.__tickFlowQuaternion, kotlin: app.dom.kotlinOut.textContent };
    });
    assert.equal(result.tickActions.find(node => node.kind === 'branch').next, result.tickActions.find(node => node.kind === 'composeRotate').id);
    assert.deepEqual(result.savedFlow, result.tickActions);
    assert.ok(Math.abs(result.quaternion[1] - Math.SQRT1_2) < 1e-12);
    assert.match(result.kotlin, /if \(visualTickIndex >= 0\)/);
    assert.match(result.kotlin, /rotateAsAxis\(1\.5707963267948966\)/);
    assert.doesNotMatch(result.kotlin, /visualFlowNode|Math\.toRadians/);
    assert.equal(await entry.count(), 1);
    await workspace.locator('.tick-flow').screenshot({ path: join(tmpdir(), 'coo-composition-tick-flow.png') });
    await select(page, nodeKind, '角度转弧度');
    await add.click();
    await workspace.locator('[data-tick-kind="mathDegToRad"]').getByRole('combobox', { name: '角度 (°)', exact: true }).waitFor();
    await page.reload();
    await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
    await page.locator('.dv-tab').getByText('根组合行为', { exact: true }).click();
    await editor.locator('.vue-flow__edge').nth(1).waitFor({ state: 'attached' });
    assert.equal(await editor.locator('.vue-flow__edge').count(), 3);
    await page.evaluate(async () => {
      const app = globalThis.__compositionBuilderApp;
      const { normalizeCompositionDisplayAction } = await import('/src/modules/composition/editor/model.ts');
      app.state.displayActions = [normalizeCompositionDisplayAction({ type: 'rotateAsAxis', angleValue: 30, angleUnit: 'deg' })];
      app.syncProjectInspector();
    });
    await editor.getByRole('button', { name: '转换为流程块', exact: true }).click();
    const migrated = await page.evaluate(() => {
      const { displayActions, tickActions } = globalThis.__compositionBuilderApp.state;
      return { displayActions, head: tickActions.find(node => node.id === tickActions[0].next) };
    });
    assert.deepEqual(migrated.displayActions, []);
    assert.equal(migrated.head.kind, 'composeRotate');
    assert.equal(migrated.head.amount, 30 * (Math.PI / 180));

    await page.evaluate(async () => {
      const app = globalThis.__compositionBuilderApp;
      const { normalizeCompositionProject } = await import('/src/modules/composition/editor/model.ts');
      const effect = 'ControlableEndRodEffect';
      await app._particleDataFns.ensureParticleAtlas(effect);
      globalThis.setCompositionFixture = (gpu, sequenced = false) => {
        const points = Array.from({ length: 8 }, (_, index) => ({ x: 0, y: index * 0.2, z: 0 }));
        app.state = normalizeCompositionProject({
          compositionType: sequenced ? 'sequenced' : 'particle',
          cards: gpu ? [{
            bindMode: 'point', dataType: 'particle_shape', useCParticle: true,
            shapeChildren: points.map(point => ({ bindMode: 'point', point, effectClass: effect }))
          }] : points.map(point => ({ bindMode: 'point', point, singleEffectClass: effect })),
          globalConsts: sequenced ? [{ name: 'batch', type: 'Int', value: '2' }] : [],
          tickActions: sequenced ? [{ kind: 'composeReveal', from: 2, until: 3, operand: 'batch' }] : []
        });
        app.buildPreviewNow();
      };
      app.onResize();
    });
    const lifecycle = await page.evaluate(() => {
      const app = globalThis.__compositionBuilderApp;
      const cycle = app.getPreviewCycleConfig();
      const renderHash = () => {
        app.renderer.render(app.scene, app.camera);
        const gl = app.renderer.getContext();
        const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
        gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        let hash = 2166136261;
        for (const byte of pixels) hash = Math.imul(hash ^ byte, 16777619);
        return hash;
      };
      const capture = (gpu) => {
        globalThis.setCompositionFixture(gpu);
        const shader = app._pointsShaderRef;
        const gpuPath = app.previewGpuParticlePathEnabled;
        const frames = [0, 24, cycle.total + 1].map(elapsedTick => {
          let state;
          if (gpuPath) {
            app.updatePreviewGpuParticleAnimation(app.previewAnimStart + elapsedTick * 50);
            state = {
              visible: app.previewGpuActivePointCount,
              positions: Array.from(app.pointsGeom.getAttribute('position').array),
              frameIndices: Array.from(app.pointsGeom.getAttribute('aFrameIndex').array)
            };
          } else {
            const frame = app.computePreviewFrame({ elapsedTick, outputToGeometry: true });
            app.applyPreviewFrame(frame, { attributesAlreadyWritten: true });
            state = { visible: frame.visible, positions: Array.from(frame.positions), frameIndices: Array.from(frame.frameIndices) };
          }
          return { ...state, hash: renderHash() };
        });
        app.pointsMesh.visible = false;
        const hiddenHash = renderHash();
        app.pointsMesh.visible = true;
        return { gpuPath, textured: app._mergedAtlasOffsets.has('ControlableEndRodEffect'), frames, shader: !!shader, hiddenHash };
      };
      const cpu = capture(false), gpu = capture(true);
      globalThis.setCompositionFixture(false, true);
      const visible = [0, 1, 2, 3, 4].map(elapsedTick => app.computePreviewFrame({ elapsedTick }).visible);
      return { cpu, gpu, visible };
    });
    assert.equal(lifecycle.cpu.gpuPath, false);
    assert.equal(lifecycle.gpu.gpuPath, true);
    for (const result of [lifecycle.cpu, lifecycle.gpu]) {
      assert.ok(result.textured && result.shader);
      assert.equal(result.frames[0].visible, 8);
      assert.notEqual(result.frames[0].hash, result.hiddenHash);
      assert.deepEqual(result.frames[1], result.frames[0]);
      assert.deepEqual(result.frames[2], result.frames[0]);
    }
    assert.deepEqual(lifecycle.visible, [0, 0, 2, 4, 4]);

    await page.goto(`${base}/generator`);
    await page.locator('.dv-tab').getByText('每 Tick', { exact: true }).click();
    const emitterFlow = page.locator('.tick-actions:visible');
    await emitterFlow.getByRole('button', { name: '添加节点', exact: true }).click();
    assert.equal(await emitterFlow.locator('.vue-flow__edge').count(), 2);
    assert.match(await page.locator('.kotlin-output').textContent(), /if \(this\.tick >= 0\)/);
    const expand = emitterFlow.getByRole('button', { name: '展开流程图', exact: true });
    await expand.click();
    const expanded = page.getByRole('dialog', { name: 'Tick 流程' });
    const bounds = await expanded.boundingBox();
    assert.ok(bounds.width < 1536 && bounds.height < 980 && bounds.x > 0 && bounds.y > 0);
    assert.equal(await page.evaluate(() => document.fullscreenElement), null);
    await expanded.locator('.tick-flow').click({ button: 'right', position: { x: 230, y: 85 } });
    const menu = page.getByRole('dialog', { name: '添加流程块' });
    await menu.getByRole('searchbox').fill('pos');
    await menu.getByRole('button', { name: '设置变量', exact: true }).click();
    assert.equal(await expanded.locator('[data-tick-kind="set"] select').inputValue(), 'pos');
    await expanded.getByText('流程修改 pos 后，发射源路径预览将暂停。', { exact: true }).waitFor();
    assert.equal(await expanded.locator('.vue-flow__node').count(), 4);
    await expanded.getByRole('button', { name: '变量与常量', exact: true }).click();
    await expanded.getByRole('button', { name: '增加变量', exact: true }).click();
    await expanded.getByRole('button', { name: '增加常量', exact: true }).click();
    await page.keyboard.press('Escape');
    assert.equal(await expanded.isVisible(), false);
    assert.deepEqual(errors, []);
    console.log('PASS Composition and Emitter flow: wiring, legacy migration, static CPU/GPU playback, timed reveal, persistence and Kotlin export');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
