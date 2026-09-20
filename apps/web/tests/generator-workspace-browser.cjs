const { chromium } = require('C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  const output = path.resolve('test-results/emitter-path');
  fs.mkdirSync(output, { recursive: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('http://127.0.0.1:5175/generator');
    await page.locator('.generator-canvas canvas').waitFor();
    await page.getByRole('button', { name: '暂停', exact: true }).click();
    const vm = fn => page.evaluate(fn);
    const readPath = () => vm(() => JSON.parse(localStorage.getItem('vue_emitter_generator_state_v2')).emitters[0].path);
    const rect = selector => page.locator(selector).boundingBox();
    const drag = async (from, to) => {
      await page.mouse.move(from.x, from.y); await page.mouse.down();
      await page.mouse.move(to.x, to.y, { steps: 12 }); await page.mouse.up();
    };
    const initialLeft = await rect('.generator-left');
    const initialRight = await rect('.generator-right');
    for (const [label, delta] of [['调整对象区宽度', 42], ['调整编辑区宽度', -58]]) {
      const r = await page.getByRole('separator', { name: label }).boundingBox();
      await drag({ x: r.x + 4, y: r.y + 200 }, { x: r.x + 4 + delta, y: r.y + 200 });
    }
    assert.ok((await rect('.generator-left')).width > initialLeft.width + 30);
    assert.ok((await rect('.generator-right')).width > initialRight.width + 40);
    for (const name of ['对象', '编辑区', '3D 视口']) {
      const grip = page.getByRole('button', { name: `拖动${name}`, exact: true });
      const r = await grip.boundingBox();
      await drag({ x: r.x + 20, y: r.y + 12 }, { x: r.x + 100, y: r.y + 80 });
      await page.locator('.wl-floating').first().waitFor();
      const win = await grip.locator('xpath=ancestor::section[contains(@class,"dock-window")]').boundingBox();
      assert.ok(win.x >= 0 && win.y >= 0 && win.x + win.width <= 1920 && win.y + win.height <= 1080);
      await page.getByRole('button', { name: '工作区', exact: true }).click();
      await page.getByRole('button', { name: '恢复当前编辑器默认布局', exact: true }).click();
      await page.getByRole('button', { name: '关闭工作区菜单', exact: true }).click();
    }
    assert.equal(await page.locator('.dock-window.wl-floating').count(), 0);
    const canvas = await rect('.generator-canvas canvas'), viewport = await rect('.generator-preview');
    assert.ok(Math.abs(canvas.width - viewport.width) < 4 && Math.abs(canvas.height - viewport.height) < 4, 'canvas fills viewport behind islands');
    assert.equal(await page.locator('.path-time-editor, .emission-time-editor').count(), 0);
    await page.getByRole('button', { name: '生命周期', exact: true }).click();
    await page.getByText('最小大小', { exact: true }).waitFor();
    assert.equal(await page.locator('.curve-editor').count(), 1);
    await page.locator('.curve-enable input').check();
    const value = page.locator('.curve-frame-row').first().getByRole('spinbutton').last();
    await value.fill('1.7'); await value.press('Enter');
    assert.equal(await vm(() => JSON.parse(localStorage.getItem('vue_emitter_generator_state_v2')).emitters[0].curves.size.x.keyframes[0].value), 1.7);
    await page.screenshot({ path: path.join(output, 'lifecycle-workspace.png'), fullPage: true });
    await page.locator('.view-switch').getByRole('button', { name: '路径', exact: true }).click();
    await page.getByText('启用路径', { exact: true }).locator('input').check();
    assert.equal(await vm(() => document.querySelector('.generator-page').__vueParentComponent.setupState.pathEditing), true);
    const pathTabs = page.getByRole('navigation', { name: '路径属性上下文' });
    await pathTabs.getByRole('button', { name: '运动', exact: true }).click();
    await page.getByRole('button', { name: '运动朝向', exact: true }).click();
    const facing = page.getByRole('checkbox', { name: '朝向跟随运动（接管粒子姿态）', exact: true });
    const readCamera = () => vm(() => JSON.parse(localStorage.getItem('vue_emitter_generator_state_v2')).emitters[0].render.billboardMode);
    await facing.check();
    assert.equal(await readCamera(), 'none');
    await page.getByRole('button', { name: '撤销', exact: true }).click();
    assert.equal((await readPath()).faceMotion, false);
    assert.equal(await readCamera(), 'face_camera', 'one undo restores both path facing and camera');
    await page.getByRole('button', { name: '重做', exact: true }).click();
    assert.equal((await readPath()).faceMotion, true);
    assert.equal(await readCamera(), 'none');
    await page.locator('.view-switch').getByRole('button', { name: '发射器', exact: true }).click();
    await page.getByRole('button', { name: '外观', exact: true }).click();
    const cameraMode = page.locator('.field').filter({ has: page.getByText('相机模式', { exact: true }) });
    assert.equal(await cameraMode.locator('select').inputValue(), 'none');
    assert.equal(await cameraMode.getByRole('combobox').isDisabled(), true);
    await page.locator('.view-switch').getByRole('button', { name: '路径', exact: true }).click();
    const tree = page.getByRole('region', { name: '路径锚点', exact: true });
    assert.equal(await page.getByRole('button', { name: '添加锚点', exact: true }).count(), 1);
    assert.equal(await page.locator('.generator-right').getByRole('button', { name: '添加锚点', exact: true }).count(), 0);
    const originalPath = await readPath();
    await tree.getByRole('button', { name: '添加锚点', exact: true }).click();
    assert.equal((await readPath()).points.length, 3);
    await page.getByRole('button', { name: '撤销', exact: true }).click();
    assert.deepEqual(await readPath(), originalPath);
    await page.getByRole('button', { name: '重做', exact: true }).click();
    assert.equal((await readPath()).points.length, 3);
    await tree.getByRole('button', { name: '删除锚点', exact: true }).click();
    assert.deepEqual(await readPath(), originalPath);
    assert.equal(await tree.getByRole('button', { name: '删除锚点', exact: true }).isDisabled(), true);
    await page.getByRole('button', { name: '锚点 1', exact: true }).click();
    await tree.focus();
    await page.keyboard.press('Insert');
    assert.equal((await readPath()).points.length, 3);
    await page.locator('.anchor-editor').focus();
    await page.keyboard.press('Insert');
    assert.equal((await readPath()).points.length, 4);
    const anchorLayout = await tree.locator('.tree-point-row').evaluateAll(elements => elements.map(el => {
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, radius: parseFloat(getComputedStyle(el).borderRadius) };
    }));
    assert.ok(anchorLayout.every((r, i) => r.radius >= 8 && (!i || r.top - anchorLayout[i - 1].bottom >= 5)));
    await page.getByRole('button', { name: '聚焦路径', exact: true }).click();
    const screen = position => page.locator('.generator-canvas').evaluate((el, p) => {
      const { camera, canvas } = el.__vueParentComponent.setupState.threePreview.getInteractionContext();
      const v = camera.position.clone().set(p.x, p.y, p.z).project(camera), r = canvas.getBoundingClientRect();
      return { x: r.left + (v.x + 1) * r.width / 2, y: r.top + (1 - v.y) * r.height / 2 };
    }, position);
    const points = (await readPath()).points;
    const projected = await Promise.all(points.map(p => screen(p.position)));
    await page.getByRole('navigation', { name: '路径属性上下文' }).getByRole('button', { name: '路径', exact: true }).click();
    await page.mouse.click(projected[0].x, projected[0].y);
    assert.equal(await vm(() => document.querySelector('.generator-page').__vueParentComponent.setupState.pathPanel), 'path', 'viewport selection never changes inspector tab');
    await page.getByRole('button', { name: '锚点 4', exact: true }).click();
    await pathTabs.getByRole('button', { name: '路径', exact: true }).click();
    const low = { x: Math.min(...projected.map(p => p.x)) - 25, y: Math.min(...projected.map(p => p.y)) - 25 };
    const high = { x: Math.max(...projected.map(p => p.x)) + 25, y: Math.max(...projected.map(p => p.y)) + 25 };
    await drag(low, high);
    assert.equal(await vm(() => document.querySelector('.generator-page').__vueParentComponent.setupState.pathPanel), 'path', 'marquee keeps the inspector context');
    const selected = await vm(() => document.querySelector('.generator-page').__vueParentComponent.setupState.pathSelection.indices);
    assert.deepEqual([...selected].sort(), [0, 1, 2, 3]);
    const before = await readPath();
    const gizmo = await page.locator('.generator-canvas').evaluate(el => {
      const { scene, camera, canvas } = el.__vueParentComponent.setupState.threePreview.getInteractionContext();
      const origin = scene.getObjectByName('particle-path-selection').position.clone();
      const size = origin.distanceTo(camera.position) * Math.min(1.9 * Math.tan(Math.PI * camera.fov / 360) / camera.zoom, 7) * .7 / 4;
      const project = n => {
        const p = origin.clone(); p.y += size * n; p.project(camera);
        const r = canvas.getBoundingClientRect(); return { x: r.left + (p.x + 1) * r.width / 2, y: r.top + (1 - p.y) * r.height / 2 };
      };
      return { from: project(.45), to: project(.8) };
    });
    await drag(gizmo.from, gizmo.to);
    const after = await readPath(), delta = after.points[0].position.y - before.points[0].position.y;
    assert.ok(Math.abs(delta) > .01);
    for (let i = 0; i < points.length; i++) {
      assert.ok(Math.abs(after.points[i].position.y - before.points[i].position.y - delta) < 1e-9);
      assert.deepEqual(after.points[i].inHandle, before.points[i].inHandle);
      assert.deepEqual(after.points[i].outHandle, before.points[i].outHandle);
    }
    await page.getByRole('button', { name: '撤销', exact: true }).click();
    assert.deepEqual(await readPath(), before);
    await page.getByRole('button', { name: '重做', exact: true }).click();
    assert.deepEqual(await readPath(), after);
    await page.mouse.move(low.x, low.y); await page.mouse.down();
    await page.mouse.move(low.x + 10, low.y + 10, { steps: 3 });
    await page.keyboard.press('Escape'); await page.mouse.up();
    assert.deepEqual(await vm(() => document.querySelector('.generator-page').__vueParentComponent.setupState.pathSelection.indices), selected);
    assert.equal(await page.locator('.generator-canvas').evaluate(el => el.__vueParentComponent.setupState.threePreview.getInteractionContext().controls.enabled), true);
    // 路径修改不能重演或重置大 Tick；普通配置编辑从起点生成且保持暂停。
    await vm(() => {
      const vm = document.querySelector('.generator-page').__vueParentComponent.setupState;
      vm.previewTick = 12000;
    });
    await page.getByRole('button', { name: '锚点 1', exact: true }).click();
    const x = page.locator('.path-inspector .vector-input').first().getByRole('spinbutton', { name: 'X', exact: true });
    const start = Date.now();
    await x.fill('1.1'); await x.press('Enter');
    assert.ok(Date.now() - start < 1000);
    assert.equal(await vm(() => document.querySelector('.generator-page').__vueParentComponent.setupState.previewTick), 12000);
    assert.equal(await vm(() => document.querySelector('.generator-page').__vueParentComponent.setupState.project.playing), false);
    await page.keyboard.press('Insert');
    assert.equal((await readPath()).points.length, 4, 'text input never creates an anchor');
    await page.getByRole('button', { name: '播放', exact: true }).click();
    const runtimeTick = await vm(() => document.querySelector('.generator-page').__vueParentComponent.setupState.previewRuntime.getTick());
    await x.fill('1.2'); await x.press('Enter');
    await page.waitForFunction(tick => document.querySelector('.generator-page').__vueParentComponent.setupState.previewRuntime.getTick() > tick, runtimeTick, { timeout: 1000 });
    await page.getByRole('button', { name: '暂停', exact: true }).click();
    await page.screenshot({ path: path.join(output, 'workspace-selection.png'), fullPage: true });
    await page.locator('.view-switch').getByRole('button', { name: '发射器', exact: true }).click();
    await page.getByRole('button', { name: '生命周期', exact: true }).click();
    await value.fill('1.8'); await value.press('Enter');
    assert.equal(await vm(() => document.querySelector('.generator-page').__vueParentComponent.setupState.previewTick), 1);
    assert.equal(await vm(() => document.querySelector('.generator-page').__vueParentComponent.setupState.project.playing), false);
    for (const width of [360, 768, 1024, 1920]) {
      await page.setViewportSize({ width, height: 1080 });
      assert.equal(await vm(() => document.documentElement.scrollWidth <= innerWidth), true);
      await page.screenshot({ path: path.join(output, `workspace-${width}.png`), fullPage: true });
    }
    assert.deepEqual(errors, []);
    console.log('PASS: three-column resizing, detached panels/redock, full-bleed canvas/islands, lifecycle size editing, focused Insert, marquee multi-select/gizmo/undo, immediate path refresh, restart without replay, responsive.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
