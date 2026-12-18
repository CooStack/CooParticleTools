const assert = require('node:assert/strict');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { createRequire } = require('node:module');
const runtimeRequire = createRequire(join(process.env.COO_BROWSER_MODULES
  || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', '_flow.cjs'));
const { chromium } = runtimeRequire('playwright');
const base = process.env.COO_TEST_URL || 'http://127.0.0.1:5175';

async function choose(page, field, name) {
  await field.locator('.cp-select-trigger').click();
  await page.getByRole('option', { name, exact: true }).click();
}

async function drawWire(page, source, target, outwardOffset = 0) {
  await Promise.all([waitForStableNode(source), waitForStableNode(target)]);
  const from = await source.boundingBox();
  const to = await target.boundingBox();
  assert.ok(from && to);
  const fromY = from.y + from.height / 2 + outwardOffset;
  const toY = to.y + to.height / 2 - outwardOffset;
  for (const [locator, bounds, y] of [[source, from, fromY], [target, to, toY]]) {
    const hit = await locator.evaluate((element, { x, y }) => {
      const top = document.elementFromPoint(x, y);
      return top === element ? null : top?.outerHTML.slice(0, 200);
    }, { x: bounds.x + bounds.width / 2, y });
    assert.equal(hit, null, `Handle ${await locator.getAttribute('data-handleid')} is not clickable at ${JSON.stringify(bounds)}`);
  }
  await page.mouse.move(from.x + from.width / 2, fromY);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, toY, { steps: 12 });
  await page.mouse.up();
}

async function waitForStableNode(locator) {
  await locator.waitFor();
  const stable = await locator.evaluate(async element => {
    let last = '';
    let steady = 0;
    for (let frame = 0; frame < 45; frame++) {
      await new Promise(requestAnimationFrame);
      const { x, y, width, height } = element.getBoundingClientRect();
      const current = `${x},${y},${width},${height}`;
      steady = current === last ? steady + 1 : 0;
      if (steady >= 4) return true;
      last = current;
    }
    return false;
  });
  assert.equal(stable, true, 'node geometry did not settle');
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
    assert.equal(await page.locator('#projectSection .tick-actions').count(), 0);
    const card = page.locator('#compositionBehaviorSection .tick-actions');
    const open = card.getByRole('button', { name: '展开流程图', exact: true });
    assert.match(await open.locator('.shared-icon').getAttribute('style'), /maximize/);
    assert.match(await card.getByRole('button', { name: '适应流程图', exact: true }).locator('.shared-icon').getAttribute('style'), /circle-dot/);
    await open.click();
    const dialog = page.getByRole('dialog', { name: '根组合显示行为' });
    await dialog.waitFor();
    const size = await dialog.boundingBox();
    assert.ok(size.x > 0 && size.y > 0 && size.width >= 1300 && size.height < 980);
    assert.ok((await dialog.locator('.tick-flow').boundingBox()).height >= 700);
    assert.equal(await page.evaluate(() => document.fullscreenElement), null);
    assert.equal(await dialog.locator('[data-tick-kind="end"]').count(), 1);
    assert.equal(await dialog.locator('.tick-edge-exec').count(), 1);

    await page.evaluate(() => {
      globalThis.__compositionBuilderApp.updateTickActions([
        { id: 'entry', kind: 'entry', x: 390, y: 65 },
        { id: 'end', kind: 'end', x: 480, y: 180 }
      ]);
    });
    await dialog.getByRole('button', { name: '适应流程图', exact: true }).click();
    const entry = dialog.locator('[data-tick-kind="entry"]');
    await waitForStableNode(entry);
    await drawWire(page, entry.locator('[data-handleid="next"]'),
      dialog.locator('[data-tick-kind="end"] [data-handleid="exec"]'), 12);
    await dialog.locator('.tick-edge-exec').waitFor({ state: 'attached' });

    const toolbar = dialog.locator('.tick-toolbar');
    const add = toolbar.getByRole('button', { name: '添加节点', exact: true });
    await choose(page, toolbar, '临时变量');
    await add.click();
    await choose(page, toolbar, '设置变量');
    await add.click();
    const assignment = dialog.locator('[data-tick-kind="set"]');
    assert.equal(await assignment.locator('select[aria-label="赋值目标"]').inputValue(), 'temp');
    await assignment.getByRole('spinbutton', { name: '值' }).fill('2');
    await assignment.getByRole('spinbutton', { name: '值' }).press('Enter');
    await choose(page, toolbar, '条件判断');
    await add.click();
    const branch = dialog.locator('[data-tick-kind="branch"]');
    const condition = branch.getByRole('combobox', { name: '条件', exact: true });
    await condition.fill('te');
    const completion = page.getByRole('listbox', { name: '表达式补全' });
    await completion.getByRole('option', { name: 'temp Double' }).waitFor();
    await condition.press('Tab');
    assert.equal(await condition.inputValue(), 'temp');
    await condition.fill('tick + mp >= 2.0');
    await condition.evaluate(el => {
      const caret = el.value.indexOf('mp') + 2;
      el.setSelectionRange(caret, caret);
    });
    await condition.press('Control+Space');
    await completion.getByRole('option', { name: 'temp Double' }).waitFor();
    await condition.press('Tab');
    assert.equal(await condition.inputValue(), 'tick + temp >= 2.0');
    await condition.fill('(temp + 2.0 >= 2.0) && tick == 0');
    await condition.press('Home');
    await condition.press('Delete');
    assert.equal(await branch.count(), 1);
    await condition.fill('(temp + 2.0 >= 2.0) && tick == 0');
    await condition.press('Enter');
    await choose(page, toolbar, '结束 Tick');
    await add.click();
    const exit = dialog.locator('[data-tick-kind="end"]');
    assert.equal(await exit.count(), 2);
    assert.equal(await exit.locator('.vue-flow__handle.source').count(), 0);
    assert.equal(await dialog.locator('.tick-edge-exec.animated').count(), 5);
    await page.waitForFunction(() => document.querySelector('.tick-edge-exec.animated .vue-flow__edge-path')
      && getComputedStyle(document.querySelector('.tick-edge-exec.animated .vue-flow__edge-path')).animationName !== 'none');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await dialog.locator('.tick-edge-exec .vue-flow__edge-path').first().evaluate(el => getComputedStyle(el).animationName), 'none');

    await page.evaluate(() => {
      const app = globalThis.__compositionBuilderApp;
      app.updateTickActions([
        { id: 'entry', kind: 'entry', next: 'rotate', x: 400, y: 20 },
        { id: 'rotate', kind: 'composeRotate', x: 400, y: 120, amount: 20 },
        { id: 'value', kind: 'value', x: 20, y: 115, valueType: 'Double', expressions: { value: 'if (tick >= 2) 5.0 else 1.0' } }
      ]);
    });
    await dialog.getByRole('button', { name: '适应流程图', exact: true }).click();
    const value = dialog.locator('[data-tick-kind="value"]');
    const rotate = dialog.locator('[data-tick-kind="composeRotate"]');
    await waitForStableNode(rotate);
    await drawWire(page, value.locator('[data-handleid="value"]'), rotate.locator('[data-handleid="input-angle"]'));
    const wire = dialog.locator('.tick-edge-value');
    await wire.waitFor({ state: 'attached' });
    assert.equal(await wire.evaluate(node => node.classList.contains('animated')), false);
    await value.getByRole('button', { name: /参数值/ }).click();
    await page.keyboard.press('Delete');
    assert.equal(await value.count(), 0);
    assert.equal(await wire.count(), 0);
    await rotate.getByRole('spinbutton', { name: '弧度 (rad)' }).waitFor();
    await rotate.getByRole('button', { name: 'Tick 范围' }).click();
    assert.equal(await rotate.getByRole('spinbutton', { name: '开始 Tick' }).inputValue(), '');
    assert.equal(await rotate.getByRole('spinbutton', { name: '结束 Tick' }).inputValue(), '');
    await rotate.getByRole('spinbutton', { name: '开始 Tick' }).fill('3');
    await rotate.getByRole('spinbutton', { name: '开始 Tick' }).press('Enter');
    assert.equal(await page.evaluate(() => globalThis.__compositionBuilderApp.state.tickActions.find(n => n.kind === 'composeRotate').from), 3);
    await dialog.screenshot({ path: join(tmpdir(), 'coo-tick-canvas-dialog.png') });

    const menuCanvas = dialog.locator('.tick-flow');
    await menuCanvas.click({ button: 'right', position: { x: 100, y: 120 } });
    const menu = page.getByRole('dialog', { name: '添加流程块' });
    const category = menu.getByRole('button', { name: '向量', exact: true });
    await category.hover();
    const vectors = menu.getByRole('group', { name: '向量', exact: true });
    await vectors.waitFor();
    assert.equal(await menu.getByRole('button', { name: '项目动作', exact: true }).isVisible(), true);
    assert.equal(await menu.locator('.tick-menu-panel').first().evaluate(el => el.scrollHeight <= el.clientHeight + 1), true);
    assert.equal(await vectors.evaluate(el => el.scrollHeight <= el.clientHeight + 1), true);
    assert.ok((await vectors.boundingBox()).x > (await category.boundingBox()).x);
    await vectors.getByRole('button', { name: '归一化', exact: true }).click();
    await dialog.locator('[data-tick-kind="vectorNormalize"]').waitFor();
    const menuCanvasBounds = await menuCanvas.boundingBox();
    await menuCanvas.click({ button: 'right', position: { x: menuCanvasBounds.width - 25, y: menuCanvasBounds.height - 25 } });
    const mathCategory = menu.getByRole('button', { name: '数学函数', exact: true });
    await mathCategory.focus();
    await mathCategory.press('ArrowRight');
    const mathMenu = menu.getByRole('group', { name: '数学函数', exact: true });
    const submenuBounds = await mathMenu.boundingBox();
    assert.ok(submenuBounds.x + submenuBounds.width <= (await mathCategory.boundingBox()).x);
    assert.ok(submenuBounds.y >= 0 && submenuBounds.y + submenuBounds.height <= page.viewportSize().height);
    await page.keyboard.press('Escape');
    assert.equal(await mathMenu.count(), 0);
    assert.equal(await menu.getByRole('searchbox').isVisible(), true);
    assert.equal(await dialog.isVisible(), true);
    await mathCategory.press('ArrowRight');
    await mathMenu.getByRole('button', { name: '正弦 (sin)', exact: true }).click();
    await dialog.locator('[data-tick-kind="mathSin"]').waitFor();

    await page.evaluate(() => {
      globalThis.__compositionBuilderApp.updateTickActions([
        { id: 'entry', kind: 'entry', next: 'rotate', x: 640, y: 20 },
        { id: 'rotate', kind: 'composeRotate', x: 640, y: 190, amount: 20 },
        { id: 'vector', kind: 'value', x: 20, y: 110, valueType: 'Vec3', expressions: { value: 'Vec3(3,4,0)' } },
        { id: 'double', kind: 'value', x: 20, y: 330, valueType: 'Double', expressions: { value: '2.0' } },
        { id: 'sum', kind: 'expression', x: 340, y: 190, expressions: { value: '%1.length() + %2' } }
      ]);
    });
    await dialog.getByRole('button', { name: '适应流程图', exact: true }).click();
    const expression = dialog.locator('[data-tick-kind="expression"]');
    const template = expression.getByRole('combobox', { name: '表达式模板' });
    assert.equal(await expression.locator('select[aria-label="数据类型"]').count(), 0);
    await waitForStableNode(expression);
    await drawWire(page, value.nth(0).locator('[data-handleid="value"]'), expression.locator('[data-handleid="input-slot-1"]'));
    await drawWire(page, value.nth(1).locator('[data-handleid="value"]'), expression.locator('[data-handleid="input-slot-2"]'));
    await drawWire(page, expression.locator('[data-handleid="value"]'), rotate.locator('[data-handleid="input-angle"]'));
    assert.equal(await dialog.locator('.tick-edge-value').count(), 3);
    await template.fill('%1.ngt() + %2');
    await template.evaluate(el => el.setSelectionRange(6, 6));
    await template.press('Control+Space');
    await completion.getByRole('option', { name: 'length() Double' }).waitFor();
    await template.press('Tab');
    assert.equal(await template.inputValue(), '%1.length() + %2');
    await template.fill('%');
    await completion.getByRole('option', { name: '%1 Vec3' }).waitFor();
    await template.press('Tab');
    assert.equal(await template.inputValue(), '%1');
    await template.fill('%1.length() + %2');
    await template.press('Enter');
    await dialog.screenshot({ path: join(tmpdir(), 'coo-tick-data-flow.png') });
    await template.fill('30.0');
    await template.press('Enter');
    assert.equal(await expression.locator('.vue-flow__handle.target').count(), 0);
    assert.equal(await dialog.locator('.tick-edge-value').count(), 1);
    const disconnect = rotate.getByRole('button', { name: '断开弧度 (rad)连线' });
    await disconnect.focus();
    await disconnect.press('Enter');
    assert.equal(await rotate.getByRole('button', { name: '断开弧度 (rad)连线' }).count(), 0,
      JSON.stringify(await page.evaluate(() => globalThis.__compositionBuilderApp.state.tickActions.find(node => node.kind === 'composeRotate'))));
    await rotate.locator('button[aria-label="弧度 (rad)表达式"]').click();
    const angle = rotate.getByRole('combobox', { name: '弧度 (rad)', exact: true });
    await angle.fill('PI');
    await angle.press('Control+Space');
    await completion.getByRole('option', { name: 'PI Double', exact: true }).waitFor();
    await angle.press('Tab');
    await angle.fill('PI / 32 + E * 1e-2');
    await angle.press('Enter');
    assert.doesNotMatch(await dialog.locator('.tick-workspace').innerText(), /doTick #/);
    await angle.fill('%1 + 5.0');
    await angle.press('Enter');
    await dialog.getByRole('button', { name: '适应流程图', exact: true }).click();
    await waitForStableNode(rotate);
    assert.equal(await rotate.locator('[data-handleid="input-angle"]').count(), 0);
    await drawWire(page, expression.locator('[data-handleid="value"]'), rotate.locator('[data-handleid="input-angle-slot-1"]'));
    await dialog.locator('.tick-edge-value').waitFor({ state: 'attached' });
    await page.evaluate(() => globalThis.__compositionBuilderApp.updateTickActions([
      { id: 'entry', kind: 'entry', next: 'rotate', x: 400, y: 20 },
      { id: 'rotate', kind: 'composeRotate', x: 400, y: 120, amount: 20 }
    ]));

    await dialog.getByRole('button', { name: '关闭流程图' }).click();
    assert.equal(await dialog.isVisible(), false);
    assert.equal(await card.locator('[data-tick-kind="composeRotate"]').count(), 1);
    await page.setViewportSize({ width: 440, height: 700 });
    await open.click();
    const small = await dialog.boundingBox();
    assert.ok(small.x >= 8 && small.width <= 424 && small.height <= 684);
    assert.equal(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
    const smallCanvas = await menuCanvas.boundingBox();
    await menuCanvas.click({ button: 'right', position: { x: smallCanvas.width - 18, y: 50 } });
    await category.press('ArrowRight');
    const smallMenu = await menu.locator('.tick-menu-panel').first().boundingBox();
    const smallSubmenu = await vectors.boundingBox();
    assert.ok(smallSubmenu.x >= 8 && smallSubmenu.x + smallSubmenu.width <= smallMenu.x + 1);
    assert.ok(smallSubmenu.y >= 8 && smallSubmenu.y + smallSubmenu.height <= 692);
    await page.keyboard.press('ArrowLeft');
    assert.equal(await category.evaluate(el => el === document.activeElement), true);
    await page.keyboard.press('Escape');
    assert.equal(await menu.count(), 0);
    assert.equal(await dialog.isVisible(), true);
    await page.keyboard.press('Escape');
    assert.equal(await dialog.isVisible(), false);
    assert.deepEqual(errors, []);
    console.log('PASS default flow, Delete, two-level palette, data wires, placeholders and caret-scoped completion');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
