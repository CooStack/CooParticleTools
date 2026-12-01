const { chromium } = require('C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const output = path.resolve('test-results/emitter-path');
  fs.mkdirSync(output, { recursive: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(process.env.PATH_TEST_URL || 'http://127.0.0.1:5175/generator');
    await page.locator('.generator-canvas canvas').waitFor();
    await page.getByRole('button', { name: '暂停', exact: true }).click();
    await page.locator('.view-switch').getByRole('button', { name: '路径', exact: true }).click();
    await page.getByRole('checkbox', { name: '启用路径', exact: true }).check();
    await page.getByRole('button', { name: '运动', exact: true }).click();
    const project = () => page.evaluate(() => JSON.parse(localStorage.getItem('vue_emitter_generator_state_v2')));
    const choose = async (label, value) => {
      const select = page.locator(`select[aria-label="${label}"]`);
      await select.locator('..').locator('.cp-select-trigger').click();
      await page.locator(`.cp-select-panel[data-state="open"] .cp-select-option[data-value="${value}"]`).click();
    };
    const beforeUnits = (await project()).emitters[0];
    await choose('初始相位单位', 'deg');
    await choose('角速度单位', 'deg');
    assert.deepEqual((await project()).emitters[0], beforeUnits, 'changing display units never edits data');
    const phase = page.getByRole('spinbutton', { name: '初始相位数值', exact: true });
    const angular = page.getByRole('spinbutton', { name: '角速度数值', exact: true });
    await phase.fill('180'); await phase.press('Enter');
    await angular.fill('90'); await angular.press('Enter');
    assert.equal((await project()).emitters[0].path.phaseRadians, Math.PI);
    assert.equal((await project()).emitters[0].path.angularVelocityRadiansPerTick, Math.PI / 2);
    await choose('初始相位单位', 'rad');
    assert.ok(Math.abs(Number(await phase.inputValue()) - Math.PI) < 1e-10);
    assert.equal(await angular.inputValue(), '90', 'units are independently selectable');
    await page.waitForFunction(() => ![...document.querySelectorAll('.cp-select-panel')].some(el => !el.hidden));
    await page.screenshot({ path: path.join(output, 'angle-units.png'), fullPage: true });
    for (const width of [1920, 1600, 1400, 1280, 1100, 960, 768, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      const rows = await page.locator('.generator-preview .viewport-island').evaluateAll(elements => elements.map(el => ({
        width: el.clientWidth, scrollWidth: el.scrollWidth, height: el.clientHeight, scrollHeight: el.scrollHeight
      })));
      for (const row of rows) {
        assert.ok(row.scrollHeight <= row.height + 1, `${width}: no hidden-control vertical overflow ${JSON.stringify(row)}`);
        if (width >= 1280) assert.ok(row.scrollWidth <= row.width + 1, `${width}: no false horizontal overflow`);
      }
      const angleRows = await page.locator('.angle-input').evaluateAll(elements => elements.map(el => {
        const select = el.querySelector('.cp-select-trigger').getBoundingClientRect();
        const input = el.querySelector('.numeric-input').getBoundingClientRect();
        return { selectRight: select.right, inputLeft: input.left, topDifference: Math.abs(select.top - input.top), overflow: el.scrollWidth > el.clientWidth + 1 };
      }));
      for (const row of angleRows) {
        assert.ok(row.selectRight < row.inputLeft && row.topDifference < 3 && !row.overflow, `${width}: [unit][input] stays aligned`);
      }
    }
    await page.screenshot({ path: path.join(output, 'angle-units-narrow.png'), fullPage: true });
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.getByRole('button', { name: '设置', exact: true }).click();
    for (const [label, value] of [['Ctrl 吸附间距', '0.2'], ['Shift 吸附间距', '0.025']]) {
      const input = page.getByRole('spinbutton', { name: label, exact: true });
      await input.fill(value); await input.press('Enter');
    }
    await page.locator('.generator-settings-close').click();
    await page.getByRole('button', { name: '锚点 1', exact: true }).click();
    await page.getByRole('button', { name: '聚焦路径', exact: true }).click();
    // 真实三轴手柄拖动验证 Ctrl、Shift 及组合优先级。
    for (const [modifiers, step] of [[['Control'], 0.2], [['Shift'], 0.025], [['Control', 'Shift'], 0.025]]) {
      const grab = await page.locator('.generator-canvas').evaluate(el => {
        const { scene, camera, canvas } = el.__vueParentComponent.setupState.threePreview.getInteractionContext();
        const origin = scene.getObjectByName('particle-path-selection').position.clone();
        const size = origin.distanceTo(camera.position) * Math.min(1.9 * Math.tan(Math.PI * camera.fov / 360) / camera.zoom, 7) * 0.7 / 4;
        const point = factor => {
          const p = origin.clone(); p.x += size * factor; p.project(camera);
          const r = canvas.getBoundingClientRect();
          return { x: r.left + (p.x + 1) * r.width / 2, y: r.top + (1 - p.y) * r.height / 2 };
        };
        return { start: point(0.45), end: point(1.1) };
      });
      const before = (await project()).emitters[0].path.points[0].position.x;
      await page.mouse.move(grab.start.x, grab.start.y);
      await page.mouse.down();
      for (const modifier of modifiers) await page.keyboard.down(modifier);
      await page.mouse.move(grab.end.x, grab.end.y, { steps: 10 });
      await page.mouse.up();
      for (const modifier of modifiers) await page.keyboard.up(modifier);
      const after = (await project()).emitters[0].path.points[0].position.x;
      assert.notEqual(after, before, `${modifiers} drag changes geometry`);
      assert.ok(Math.abs(after / step - Math.round(after / step)) < 1e-8, `${modifiers} snaps to configured ${step}`);
    }
    // 修饰键先按下再抓锚点也必须拖动；静止单击仍保留多选语义。
    const anchor1 = await page.locator('.generator-canvas').evaluate(el => {
      const vm = document.querySelector('.generator-page').__vueParentComponent.setupState;
      const { camera, canvas } = el.__vueParentComponent.setupState.threePreview.getInteractionContext();
      const point = vm.selectedEmitter.path.points[1].position;
      const p = camera.position.clone().set(point.x, point.y, point.z).project(camera), r = canvas.getBoundingClientRect();
      return { x: r.left + (p.x + 1) * r.width / 2, y: r.top + (1 - p.y) * r.height / 2 };
    });
    const beforePreheld = (await project()).emitters[0].path.points[1].position;
    await page.keyboard.down('Control');
    await page.mouse.move(anchor1.x, anchor1.y); await page.mouse.down();
    await page.mouse.move(anchor1.x - 40, anchor1.y - 25, { steps: 10 });
    await page.mouse.up(); await page.keyboard.up('Control');
    const afterPreheld = (await project()).emitters[0].path.points[1].position;
    assert.notDeepEqual(afterPreheld, beforePreheld);
    for (const value of Object.values(afterPreheld)) assert.ok(Math.abs(value / 0.2 - Math.round(value / 0.2)) < 1e-8);
    await page.locator('.path-inspector nav').getByRole('button', { name: '路径', exact: true }).click();
    await page.locator('.path-inspector label').filter({ hasText: '段类型' }).locator('.cp-select-trigger').click();
    await page.getByRole('option', { name: '三次 Bezier', exact: true }).click();
    await page.getByRole('button', { name: '锚点 1', exact: true }).click();
    assert.equal(await page.locator('.anchor-editor .vector-input').count(), 3, 'position plus both handles');
    assert.deepEqual((await project()).emitters[0].path.points[0].inHandle, { x: 0, y: 0, z: 0 });
    await page.getByRole('button', { name: '入手柄', exact: true }).click();
    const collapsed = await page.locator('.generator-canvas').evaluate(el => {
      const { scene, camera, canvas } = el.__vueParentComponent.setupState.threePreview.getInteractionContext();
      const p = scene.getObjectByName('particle-path-selection').position.clone();
      const size = p.distanceTo(camera.position) * Math.min(1.9 * Math.tan(Math.PI * camera.fov / 360) / camera.zoom, 7) * 0.7 / 4;
      const r = canvas.getBoundingClientRect();
      return [0.45, 1.1].map(factor => {
        const q = p.clone(); q.x += size * factor; q.project(camera);
        return { x: r.left + (q.x + 1) * r.width / 2, y: r.top + (1 - q.y) * r.height / 2 };
      });
    });
    await page.mouse.move(collapsed[0].x, collapsed[0].y); await page.mouse.down();
    await page.mouse.move(collapsed[1].x, collapsed[1].y, { steps: 10 }); await page.mouse.up();
    assert.notEqual((await project()).emitters[0].path.points[0].inHandle.x, 0, 'collapsed incoming handle can be pulled out with the gizmo');
    await page.getByRole('button', { name: '撤销', exact: true }).click();
    assert.deepEqual((await project()).emitters[0].path.points[0].inHandle, { x: 0, y: 0, z: 0 });
    await page.getByRole('button', { name: '锚点 1', exact: true }).click();
    await page.getByRole('button', { name: '声明锚点位置变量', exact: true }).click();
    const declared = await project();
    const variable = declared.parameters.variables.at(-1);
    assert.equal(variable.type, 'Vec3');
    assert.equal(declared.emitters[0].bindings['path.points.0.position'], variable.name);
    const defaults = declared.emitters[0].path.points[0].position;
    await page.getByRole('button', { name: '撤销', exact: true }).click();
    assert.equal((await project()).parameters.variables.length, declared.parameters.variables.length - 1, 'declaration and binding undo atomically');
    await page.getByRole('button', { name: '重做', exact: true }).click();
    assert.equal((await project()).emitters[0].bindings['path.points.0.position'], variable.name);
    await page.evaluate(name => {
      const vm = document.querySelector('.generator-page').__vueParentComponent.setupState;
      vm.project.doTick.source = `${name} = ${name} + Vec3(0.0, 0.1, 0.0)`;
    }, variable.name);
    await page.getByRole('button', { name: '播放', exact: true }).click();
    await page.waitForFunction(({ name, y }) => {
      const vm = document.querySelector('.generator-page').__vueParentComponent.setupState;
      return vm.previewRuntime.resolvePath(vm.project, vm.selectedEmitter).points[0].position.y > y + 0.3;
    }, { name: variable.name, y: defaults.y });
    await page.getByRole('button', { name: '暂停', exact: true }).click();
    const live = await page.evaluate(() => {
      const vm = document.querySelector('.generator-page').__vueParentComponent.setupState;
      const context = document.querySelector('.generator-canvas').__vueParentComponent.setupState.threePreview.getInteractionContext();
      const mesh = context.scene.getObjectByName('particle-path-overlay').children.find(item => item.userData.selection?.index === 0 && item.userData.selection?.part === 'position');
      return { path: vm.previewRuntime.resolvePath(vm.project, vm.selectedEmitter), markerY: mesh.position.y, code: vm.kotlinOutput };
    });
    assert.equal(live.markerY, live.path.points[0].position.y, 'viewport anchor follows runtime variable');
    assert.deepEqual((await project()).emitters[0].path.points[0].position, defaults, 'live geometry preserves defaults');
    assert.match(live.code, /definition\.setPoints\(points\)/);
    await page.screenshot({ path: path.join(output, 'dynamic-anchor.png'), fullPage: true });
    await page.getByRole('button', { name: '出手柄', exact: true }).click();
    assert.equal(await page.locator('.generator-canvas').evaluate(el =>
      !!el.__vueParentComponent.setupState.threePreview.getInteractionContext().scene.getObjectByName('particle-path-transform').controls.object
    ), true, 'a bound position does not disable its independent tangent');
    await page.getByRole('button', { name: '锚点 2', exact: true }).click();
    await page.getByRole('button', { name: '声明锚点位置变量', exact: true }).click();
    const endpointVariable = (await project()).parameters.variables.at(-1);
    await page.evaluate(name => {
      const vm = document.querySelector('.generator-page').__vueParentComponent.setupState;
      vm.project.parameters.variables.find(item => item.name === name).value = 'Vec3(8.0, 2.0, 1.0)';
    }, endpointVariable.name);
    await page.getByRole('button', { name: '锚点 1', exact: true }).click();
    await page.getByRole('button', { name: '添加锚点', exact: true }).click();
    assert.equal((await project()).emitters[0].bindings['path.points.2.position'], endpointVariable.name);
    assert.equal((await project()).parameters.variables.find(item => item.name === endpointVariable.name).value, 'Vec3(8.0, 2.0, 1.0)', 'inserting does not reset a shifted binding default');
    await page.getByRole('button', { name: '撤销', exact: true }).click();
    assert.equal((await project()).emitters[0].bindings['path.points.1.position'], endpointVariable.name);
    await page.getByRole('button', { name: '重做', exact: true }).click();
    await page.getByRole('button', { name: '删除锚点', exact: true }).click();
    assert.equal((await project()).emitters[0].bindings['path.points.1.position'], endpointVariable.name);
    const beforePreset = (await project()).emitters[0];
    await page.getByRole('button', { name: '预设', exact: true }).click();
    await page.locator('.path-preset').filter({ hasText: '拱形' }).click();
    await page.getByRole('button', { name: '取消', exact: true }).click();
    assert.deepEqual((await project()).emitters[0], beforePreset, 'cancel leaves geometry and bindings unchanged');
    await page.locator('.path-preset').filter({ hasText: '拱形' }).click();
    await page.getByRole('button', { name: '替换路径', exact: true }).click();
    assert.ok(!Object.keys((await project()).emitters[0].bindings).some(key => key.startsWith('path.')));
    assert.deepEqual((await project()).emitters[0].particle, beforePreset.particle);
    await page.getByRole('button', { name: '撤销', exact: true }).click();
    assert.deepEqual((await project()).emitters[0].bindings, beforePreset.bindings, 'preset replacement and removed bindings undo together');
    await page.reload();
    await page.locator('.generator-canvas canvas').waitFor();
    const restored = await project();
    assert.equal(restored.emitters[0].bindings['path.points.0.position'], variable.name);
    assert.equal(restored.settings.pathCtrlSnapStep, 0.2);
    assert.equal(restored.settings.pathShiftSnapStep, 0.025);
    assert.deepEqual(errors, []);
    console.log('PASS: angle units/conversion, responsive alignment, no false toolbar scrolling, configurable modifier snapping, dynamic point declaration/undo/redo/persistence, live viewport and setPoints export.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
