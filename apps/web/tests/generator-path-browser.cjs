const { chromium } = require('C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'msedge', args: ['--enable-webgl', '--ignore-gpu-blocklist'] });
  const errors = [];
  const output = path.resolve('test-results/emitter-path');
  fs.mkdirSync(output, { recursive: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    page.on('pageerror', (e) => { errors.push(e.message); console.log('PAGE ERROR', e.message); });
    await page.goto(process.env.PATH_TEST_URL || 'http://127.0.0.1:5175/generator');
    await page.locator('.generator-canvas canvas').waitFor();
    const defaultLayout = await page.evaluate(() => {
      const rect = (selector) => { const r = document.querySelector(selector).getBoundingClientRect(); return { x: r.x, y: r.y, right: r.right, bottom: r.bottom }; };
      return { viewport: rect('.generator-preview'), tree: rect('.generator-left'), inspector: rect('.generator-right') };
    });
    assert.ok(defaultLayout.tree.right <= defaultLayout.viewport.x);
    assert.ok(defaultLayout.viewport.right <= defaultLayout.inspector.x);
    await page.screenshot({ path: path.join(output, 'default-workspace.png'), fullPage: true });
    await page.getByRole('button', { name: '路径', exact: true }).first().click();
    await page.getByRole('checkbox', { name: '启用路径', exact: true }).check();
    await page.getByRole('button', { name: '锚点 1', exact: true }).click();
    await page.getByRole('button', { name: '预设', exact: true }).click();
    await page.locator('.path-preset').filter({ hasText: '拱形' }).click();
    const before = await page.evaluate(() => JSON.parse(localStorage.getItem('vue_emitter_generator_state_v2')));
    await page.getByRole('button', { name: '取消', exact: true }).click();
    const canceled = await page.evaluate(() => JSON.parse(localStorage.getItem('vue_emitter_generator_state_v2')));
    assert.deepEqual(canceled.emitters[0].path, before.emitters[0].path);
    await page.locator('.path-preset').filter({ hasText: '拱形' }).click();
    await page.getByRole('button', { name: '替换路径', exact: true }).click();
    await page.getByRole('button', { name: '聚焦路径', exact: true }).click();
    await page.getByRole('button', { name: '暂停', exact: true }).first().click();
    await page.waitForFunction(() => !document.querySelector('.generator-page').__vueParentComponent.setupState.previewRecomputing);
    const readPath = () => page.evaluate(() => JSON.parse(localStorage.getItem('vue_emitter_generator_state_v2')).emitters[0].path);
    const screenPoint = (position) => page.locator('.generator-canvas').evaluate((el, p) => {
      const context = el.__vueParentComponent.setupState.threePreview.getInteractionContext();
      const v = context.camera.position.clone().set(p.x, p.y, p.z).project(context.camera);
      const rect = context.canvas.getBoundingClientRect();
      return { x: rect.left + (v.x + 1) * rect.width / 2, y: rect.top + (1 - v.y) * rect.height / 2 };
    }, position);
    const cameraState = () => page.locator('.generator-canvas').evaluate((el) => {
      const { camera, controls } = el.__vueParentComponent.setupState.threePreview.getInteractionContext();
      return { position: camera.position.toArray(), target: controls.target.toArray(), enabled: controls.enabled };
    });
    const snapshot = () => page.evaluate(() => {
      const vm = document.querySelector('.generator-page').__vueParentComponent.setupState;
      const data = vm.previewRuntime.snapshot(vm.project);
      return { tick: vm.previewTick, playing: vm.project.playing, points: data.map((p) => [p.x, p.y, p.z]) };
    });
    const referenceCamera = await cameraState();
    const initial = await readPath();
    const anchor = await screenPoint(initial.points[1].position);
    await page.mouse.move(anchor.x, anchor.y);
    await page.mouse.down();
    await page.mouse.move(anchor.x + 35, anchor.y - 20, { steps: 8 });
    assert.deepEqual(await readPath(), initial, 'drag is a draft, not project data');
    await page.keyboard.press('Escape');
    await page.mouse.up();
    assert.deepEqual(await readPath(), initial, 'Escape restores geometry');
    assert.equal((await cameraState()).enabled, true);
    assert.deepEqual((await cameraState()).position, referenceCamera.position);
    // 切换到另一个锚点，避开已选点的变换手柄，验证视图平面拖动。
    const anchor0 = await screenPoint(initial.points[0].position);
    await page.mouse.move(anchor0.x, anchor0.y);
    await page.mouse.down();
    await page.mouse.move(anchor0.x + 30, anchor0.y - 25, { steps: 12 });
    await page.mouse.up();
    await page.waitForFunction((initial) => JSON.stringify(JSON.parse(localStorage.getItem('vue_emitter_generator_state_v2')).emitters[0].path) !== JSON.stringify(initial), initial);
    const dragged = await readPath();
    await page.getByRole('button', { name: '撤销', exact: true }).click();
    assert.deepEqual(await readPath(), initial, 'one drag is one undo');
    await page.getByRole('button', { name: '重做', exact: true }).click();
    assert.deepEqual(await readPath(), dragged);
    await page.waitForFunction(() => !document.querySelector('.generator-page').__vueParentComponent.setupState.previewRecomputing);
    assert.equal((await snapshot()).playing, false);
    assert.deepEqual((await cameraState()).position, referenceCamera.position);

    await page.getByRole('button', { name: '锚点 1', exact: true }).click();
    const xInput = page.locator('.path-inspector .vector-input').first().getByRole('spinbutton', { name: 'X', exact: true });
    assert.ok(Math.abs(Number(await xInput.inputValue()) - dragged.points[0].position.x) < 1e-5, `viewport vector: ${await xInput.inputValue()} vs ${dragged.points[0].position.x}`);
    await xInput.fill('-1.25');
    await xInput.press('Enter');
    assert.equal((await readPath()).points[0].position.x, -1.25);
    await page.waitForFunction(() => !document.querySelector('.generator-page').__vueParentComponent.setupState.previewRecomputing);
    const paused = await snapshot();
    assert.equal(await page.getByRole('button', { name: '前进 1 Tick', exact: true }).count(), 0);
    await page.getByRole('button', { name: '播放', exact: true }).click();
    await page.waitForFunction(tick => document.querySelector('.generator-page').__vueParentComponent.setupState.previewTick > tick, paused.tick);
    await page.getByRole('button', { name: '暂停', exact: true }).click();
    const stepped = await snapshot();
    assert.ok(stepped.tick > paused.tick);
    assert.notDeepEqual(stepped.points, paused.points, 'actual particle positions move');
    assert.equal(stepped.playing, false);
    // 实际拖动三轴 gizmo，检查非活动轴保持不变。
    for (const axis of ['x', 'y', 'z']) {
      const beforeGizmo = await readPath();
      const grab = await page.locator('.generator-canvas').evaluate((el, axis) => {
        const { scene, camera, canvas } = el.__vueParentComponent.setupState.threePreview.getInteractionContext();
        const origin = scene.getObjectByName('particle-path-selection').position.clone();
        const size = origin.distanceTo(camera.position) * Math.min(1.9 * Math.tan(Math.PI * camera.fov / 360) / camera.zoom, 7) * 0.7 / 4;
        const project = (offset) => {
          const p = origin.clone(); p[axis] += size * offset; p.project(camera);
          const r = canvas.getBoundingClientRect();
          return { x: r.left + (p.x + 1) * r.width / 2, y: r.top + (1 - p.y) * r.height / 2 };
        };
        return { start: project(0.45), end: project(0.85) };
      }, axis);
      await page.mouse.move(grab.start.x, grab.start.y);
      const gizmoState = () => page.locator('.generator-canvas').evaluate((el) => {
        const { scene } = el.__vueParentComponent.setupState.threePreview.getInteractionContext();
        const controls = scene.getObjectByName('particle-path-transform').controls;
        const vm = document.querySelector('.generator-page').__vueParentComponent.setupState;
        return { axis: controls.axis, enabled: controls.enabled, dragging: controls.dragging, target: controls.object?.position.toArray(), draft: vm.pathDraft };
      });
      assert.equal((await gizmoState()).axis, axis.toUpperCase(), `${axis} gizmo is hit`);
      await page.mouse.down();
      await page.mouse.move(grab.end.x, grab.end.y, { steps: 8 });
      await page.mouse.up();
      await page.waitForTimeout(50);
      const afterGizmo = await readPath();
      assert.notEqual(afterGizmo.points[0].position[axis], beforeGizmo.points[0].position[axis], `${axis} gizmo moves active axis`);
      for (const other of ['x', 'y', 'z'].filter((a) => a !== axis)) assert.equal(afterGizmo.points[0].position[other], beforeGizmo.points[0].position[other], `${axis} gizmo preserves ${other}`);
      assert.equal((await cameraState()).enabled, true);
    }
    await page.locator('.path-inspector label').filter({ hasText: '手柄约束' }).locator('.cp-select-trigger').click();
    await page.getByRole('option', { name: '镜像（等长）', exact: true }).click();
    await page.getByRole('button', { name: '聚焦路径', exact: true }).click();
    const handleBefore = await readPath();
    const p = handleBefore.points[0];
    const handleScreen = await screenPoint({ x: p.position.x + p.outHandle.x, y: p.position.y + p.outHandle.y, z: p.position.z + p.outHandle.z });
    await page.mouse.move(handleScreen.x, handleScreen.y);
    await page.mouse.down();
    await page.keyboard.down('Shift');
    await page.keyboard.down('Control');
    await page.mouse.move(handleScreen.x + 45, handleScreen.y + 30, { steps: 8 });
    await page.mouse.up();
    await page.keyboard.up('Control');
    await page.keyboard.up('Shift');
    const handleAfter = await readPath();
    assert.notDeepEqual(handleAfter.points[0].outHandle, p.outHandle, 'actual tangent handle moves');
    for (const axis of ['x', 'y', 'z']) {
      assert.ok(Math.abs(handleAfter.points[0].inHandle[axis] + handleAfter.points[0].outHandle[axis]) < 1e-9, 'mirror constraint');
      const world = handleAfter.points[0].position[axis] + handleAfter.points[0].outHandle[axis];
      assert.ok(Math.abs(world / 0.01 - Math.round(world / 0.01)) < 1e-8, 'Shift snap takes priority over Ctrl');
    }
    await page.getByRole('button', { name: '撤销', exact: true }).click();
    assert.deepEqual(await readPath(), handleBefore, 'one handle drag is one undo');
    const handle0 = await screenPoint({ x: p.position.x + p.inHandle.x, y: p.position.y + p.inHandle.y, z: p.position.z + p.inHandle.z });
    await page.mouse.move(handle0.x, handle0.y); await page.mouse.down();
    await page.mouse.move(handle0.x + 20, handle0.y, { steps: 5 });
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await page.mouse.up();
    assert.deepEqual(await readPath(), handleBefore, 'blur cancels spatial draft');
    assert.equal((await cameraState()).enabled, true);
    await page.getByRole('button', { name: '运动', exact: true }).click();
    const radius = page.locator('.path-inspector label').filter({ hasText: '环绕半径' }).getByRole('spinbutton');
    await radius.fill('0.75'); await radius.press('Enter');
    const angular = page.locator('.path-inspector label').filter({ hasText: '角速度' }).getByRole('spinbutton');
    await angular.fill('0.2'); await angular.press('Enter');
    assert.equal((await readPath()).offsetRadius, 0.75);
    assert.equal((await readPath()).angularVelocityRadiansPerTick, 0.2);
    const selectOption = async (label, option) => {
      await page.locator('.path-inspector label').filter({ hasText: label }).locator('.cp-select-trigger').click();
      await page.getByRole('option', { name: option, exact: true }).click();
    };
    await selectOption('出生偏移', '出生帧 · 随横截面旋转');
    assert.equal((await readPath()).offsetMode, 'BIRTH_FRAME');
    await page.getByRole('button', { name: '预设', exact: true }).click();
    await page.locator('.path-inspector input[type=text]').fill('空间测试路径');
    await page.getByRole('button', { name: '保存当前路径', exact: true }).click();
    await page.locator('.path-preset').filter({ hasText: '空间测试路径' }).click();
    await page.locator('.path-inspector input[type=text]').fill('已重命名路径');
    await page.getByRole('button', { name: '重命名', exact: true }).click();
    assert.equal(await page.locator('.path-preset').filter({ hasText: '已重命名路径' }).count(), 1);
    const downloadEvent = page.waitForEvent('download');
    await page.getByRole('button', { name: '导出 JSON', exact: true }).click();
    const download = await downloadEvent;
    const presetFile = path.join(output, 'custom-presets.json');
    await download.saveAs(presetFile);
    const exportedPresets = JSON.parse(fs.readFileSync(presetFile, 'utf8'));
    assert.equal(exportedPresets.presets[0].path.offsetMode, 'BIRTH_FRAME');
    await page.getByRole('button', { name: '删除预设', exact: true }).click();
    assert.equal(await page.locator('.path-preset').filter({ hasText: '已重命名路径' }).count(), 0);
    await page.locator('.path-inspector input[type=file]').setInputFiles(presetFile);
    await page.locator('.path-preset').filter({ hasText: '已重命名路径' }).waitFor();
    await page.getByRole('button', { name: '锚点 1', exact: true }).click();
    const readCanvasPixels = () => page.locator('.generator-canvas').evaluate(async (el) => {
      await new Promise(requestAnimationFrame);
      const source = el.querySelector('canvas');
      const copy = document.createElement('canvas'); copy.width = source.width; copy.height = source.height;
      const ctx = copy.getContext('2d'); ctx.drawImage(source, 0, 0);
      const data = ctx.getImageData(0, 0, copy.width, copy.height).data;
      let nontransparent = 0, bright = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3]) nontransparent++;
        if (data[i] + data[i + 1] + data[i + 2] > 350) bright++;
      }
      return { nontransparent, bright };
    });
    const pixels = await readCanvasPixels();
    assert.ok(pixels.nontransparent > 1000 && pixels.bright > 100, `nonblank rendered canvas: ${JSON.stringify(pixels)}`);
    await page.screenshot({ path: path.join(output, 'desktop.png'), fullPage: true });
    const code = await page.evaluate(async () => {
      const { generateEmitterKotlin } = await import('/src/modules/generator/codegen.js');
      return generateEmitterKotlin(JSON.parse(localStorage.getItem('vue_emitter_generator_state_v2')));
    });
    assert.match(code, /ParticlePathCommand/);
    fs.writeFileSync(path.join(output, 'GeneratedPathEmitter.kt'), code);
    const savedPath = await readPath();
    await page.reload();
    await page.locator('.generator-canvas canvas').waitFor();
    assert.deepEqual(await readPath(), savedPath, 'project reload preserves all variants');
    await page.getByRole('button', { name: '路径', exact: true }).first().click();
    await page.getByRole('button', { name: '聚焦路径', exact: true }).click();
    for (const width of [360, 768, 1024, 1920]) {
      await page.setViewportSize({ width, height: 1000 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      const pixels = await readCanvasPixels();
      assert.ok(pixels.nontransparent > 1000 && pixels.bright > 100, `nonblank ${width}px canvas: ${JSON.stringify(pixels)}`);
      await page.screenshot({ path: path.join(output, `viewport-${width}.png`), fullPage: true });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    const navigate = async (name) => {
      await page.locator('.view-switch').getByRole('button', { name: name === '粒子路径' ? '路径' : '发射器', exact: true }).click();
      if (name !== '粒子路径' && name !== '发射器') await page.locator('.context-navigation').getByRole('button', { name, exact: true }).click();
    };
    await navigate('CPU 粒子处理力');
    await page.locator('.generator-right').getByRole('button', { name: '增加一个处理力', exact: true }).click();
    await navigate('粒子路径');
    await page.getByRole('button', { name: '处理新增冲突', exact: true }).click();
    await page.getByRole('alertdialog', { name: '确认路径互斥' }).waitFor();
    await page.getByRole('button', { name: '取消', exact: true }).click();
    assert.equal((await readPath()).mutedCommandIds.length, 0);
    await page.getByRole('button', { name: '处理新增冲突', exact: true }).click();
    await page.getByRole('button', { name: '确认启用路径', exact: true }).click();
    const mutedPath = await readPath();
    assert.equal(mutedPath.mutedCommandIds.length, 1);
    await page.getByRole('button', { name: '撤销', exact: true }).click();
    assert.equal((await readPath()).mutedCommandIds.length, 0);
    await page.getByRole('button', { name: '重做', exact: true }).click();
    assert.deepEqual(await readPath(), mutedPath);
    await page.getByRole('checkbox', { name: '启用路径', exact: true }).uncheck();
    await page.getByRole('button', { name: /恢复此前停用的命令/ }).click();
    assert.equal((await readPath()).mutedCommandIds.length, 0);
    await page.getByRole('checkbox', { name: '启用路径', exact: true }).check();
    await page.getByRole('button', { name: '确认启用路径', exact: true }).click();
    await navigate('发射器');
    await page.getByRole('button', { name: '高级', exact: true }).click();
    await page.locator('.gpu-enable-control input').check();
    await navigate('粒子路径');
    await page.getByRole('button', { name: '路径', exact: true }).last().click();
    const bezierExport = await page.evaluate(async () => {
      const { generateEmitterKotlin } = await import('/src/modules/generator/codegen.js');
      return generateEmitterKotlin(JSON.parse(localStorage.getItem('vue_emitter_generator_state_v2')));
    });
    assert.match(bezierExport, /CParticlePathSegmentType.BEZIER/);
    assert.match(bezierExport, /CParticleForce.Path/);
    const bezier = await readPath();
    await page.getByRole('button', { name: '转换为 16 点折线近似', exact: true }).click();
    const polyline = await readPath();
    assert.equal(polyline.segmentType, 'LINEAR');
    assert.equal(polyline.points.length, 16);
    for (const field of ['offsetRadius', 'angularVelocityRadiansPerTick', 'offsetMode']) assert.equal(polyline[field], bezier[field]);
    await page.getByRole('button', { name: '撤销', exact: true }).click();
    assert.deepEqual(await readPath(), bezier);
    await page.getByRole('button', { name: '重做', exact: true }).click();
    assert.deepEqual(await readPath(), polyline);
    await page.waitForFunction(() => !document.querySelector('.generator-page').__vueParentComponent.setupState.previewRecomputing);
    const gpuCode = await page.evaluate(async () => {
      const { generateEmitterKotlin } = await import('/src/modules/generator/codegen.js');
      return generateEmitterKotlin(JSON.parse(localStorage.getItem('vue_emitter_generator_state_v2')));
    });
    assert.match(gpuCode, /CParticleForce\.Path/);
    assert.match(gpuCode, /BIRTH_FRAME/);
    const gpuBefore = await snapshot();
    await page.getByRole('button', { name: '播放', exact: true }).click();
    await page.waitForFunction(tick => document.querySelector('.generator-page').__vueParentComponent.setupState.previewTick > tick, gpuBefore.tick);
    await page.getByRole('button', { name: '暂停', exact: true }).click();
    assert.notDeepEqual((await snapshot()).points, gpuBefore.points);
    await page.screenshot({ path: path.join(output, 'gpu-workspace.png'), fullPage: true });
    assert.deepEqual(errors, []);
    console.log('PASS: three columns, scoped conflicts, presets, plane/handle/XYZ drags, Shift/Ctrl snap, mirror, Escape/blur, atomic history, vectors, paused camera, orbit/birth, pixels, persistence, responsive, GPU Bezier and optional polyline export.');
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
