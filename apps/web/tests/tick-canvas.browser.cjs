const assert = require('node:assert/strict');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { createRequire } = require('node:module');
const runtimeRequire = createRequire(join(process.env.COO_BROWSER_MODULES
  || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', '_flow.cjs'));
const { chromium } = runtimeRequire('playwright');
const base = process.env.COO_TEST_URL || 'http://127.0.0.1:5175';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const piece = (scope, kind) => scope.locator(`[data-tick-kind="${kind}"]`);
const gap = (scope, id, port, index) => scope.locator(`.tick-snap[data-owner="${id}"][data-port="${port}"][data-index="${index}"]`);
const palette = (scope, name) => button(scope.locator('.block-catalog'), name);

async function addBlock(editor, name, destination) {
  await palette(editor, name).click();
  await destination.click();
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
    const open = button(card, '展开积木');
    assert.match(await open.locator('.shared-icon').getAttribute('style'), /maximize/);
    await card.locator('.block-scene').waitFor();
    assert.equal(await button(card, '流程图').count(), 0);
    await open.click();
    const dialog = page.getByRole('dialog', { name: '根组合显示行为' });
    await dialog.waitFor();
    const size = await dialog.boundingBox();
    assert.ok(size.x > 0 && size.y > 0 && size.width >= 1300 && size.height < 980);
    const scene = dialog.locator('.block-scene');
    assert.ok((await scene.boundingBox()).height >= 700);
    assert.equal(await page.evaluate(() => document.fullscreenElement), null);
    const entry = piece(scene, 'entry');
    const exit = piece(scene, 'end');
    await entry.waitFor();
    assert.equal(await exit.count(), 1);
    const entryGap = index => gap(scene, 'entry', 'next', index);
    assert.equal(await entryGap(0).isVisible(), true);
    assert.equal(await entryGap(1).count(), 0, 'no action can be added after the exit');
    await exit.locator('.piece-label').press('Delete');
    await exit.waitFor({ state: 'detached' });
    await addBlock(dialog, '结束 Tick', entryGap(0));
    const actions = () => page.evaluate(() => globalThis.__compositionBuilderApp.state.tickActions);
    assert.equal((await actions())[0].next, await exit.getAttribute('data-tick-id'));
    await addBlock(dialog, '临时变量', entryGap(0));
    await addBlock(dialog, '设置变量', entryGap(1));
    const assignment = piece(scene, 'set');
    assert.equal(await assignment.locator('select[aria-label="赋值目标"]').inputValue(), 'temp');
    await assignment.getByRole('spinbutton', { name: '值' }).fill('2');
    await assignment.getByRole('spinbutton', { name: '值' }).press('Enter');
    await addBlock(dialog, '条件判断', entryGap(2));
    const branch = piece(scene, 'branch');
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
    const branchId = await branch.getAttribute('data-tick-id');
    await addBlock(dialog, '结束 Tick', gap(scene, branchId, 'next', 0));
    assert.equal(await exit.count(), 2);
    assert.equal(await gap(scene, branchId, 'next', 1).count(), 0);
    assert.equal(await gap(scene, branchId, 'otherwise', 1).count(), 0);
    const program = await actions();
    const split = program.find(action => action.kind === 'branch');
    assert.deepEqual([split.next, split.otherwise].sort(), program.filter(action => action.kind === 'end').map(action => action.id).sort());
    assert.equal(program.filter(action => action.next).length, 4);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await branch.evaluate(el => getComputedStyle(el).animationName), 'none');

    await page.evaluate(() => {
      const app = globalThis.__compositionBuilderApp;
      app.updateTickActions([
        { id: 'entry', kind: 'entry', next: 'rotate', x: 400, y: 20 },
        { id: 'rotate', kind: 'composeRotate', x: 400, y: 120, amount: 20 },
        { id: 'value', kind: 'value', x: 20, y: 115, valueType: 'Double', expressions: { value: 'if (tick >= 2) 5.0 else 1.0' } }
      ]);
    });
    const loose = dialog.locator('.block-loose .block-sample');
    const rotate = piece(scene, 'composeRotate');
    const value = piece(rotate, 'value');
    await loose.click();
    await button(rotate, '放入弧度 (rad)').click();
    assert.equal(await value.getByRole('combobox', { name: '值', exact: true }).inputValue(), 'if (tick >= 2) 5.0 else 1.0');
    assert.equal((await actions()).find(node => node.id === 'rotate').inputs.angle, 'value');
    await value.locator('.piece-label').press('Delete');
    assert.equal(await value.count(), 0);
    assert.equal((await actions()).find(node => node.id === 'rotate').inputs?.angle, undefined);
    await rotate.getByRole('spinbutton', { name: '弧度 (rad)' }).waitFor();
    await rotate.getByRole('button', { name: 'Tick 范围' }).click();
    assert.equal(await rotate.getByRole('spinbutton', { name: '开始 Tick' }).inputValue(), '');
    assert.equal(await rotate.getByRole('spinbutton', { name: '结束 Tick' }).inputValue(), '');
    await rotate.getByRole('spinbutton', { name: '开始 Tick' }).fill('3');
    await rotate.getByRole('spinbutton', { name: '开始 Tick' }).press('Enter');
    assert.equal((await actions()).find(node => node.kind === 'composeRotate').from, 3);
    await dialog.screenshot({ path: join(tmpdir(), 'coo-tick-canvas-dialog.png') });

    const search = dialog.getByRole('searchbox', { name: '搜索积木' });
    await search.fill('项目动作');
    await palette(dialog, '绕组合轴旋转').waitFor();
    assert.equal(await palette(dialog, '归一化').count(), 0);
    await search.fill('数学函数');
    const sine = palette(dialog, '正弦 (sin)');
    await sine.press('Enter');
    await button(rotate, '放入弧度 (rad)').waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await button(rotate, '放入弧度 (rad)').count(), 0);
    assert.equal(await dialog.isVisible(), true);
    await sine.press('Enter');
    await button(rotate, '放入弧度 (rad)').press('Enter');
    const sin = piece(rotate, 'mathSin');
    await search.fill('向量');
    await addBlock(dialog, '向量长度', button(sin, '放入%1'));
    const length = piece(sin, 'vectorLength');
    await button(dialog, '适应画布').click();
    await addBlock(dialog, '归一化', button(length, '放入%1'));
    await piece(length, 'vectorNormalize').waitFor();
    assert.doesNotMatch(await dialog.locator('.tick-workspace').innerText(), /doTick #/);
    await search.fill('');

    await page.evaluate(() => {
      globalThis.__compositionBuilderApp.updateTickActions([
        { id: 'entry', kind: 'entry', next: 'rotate', x: 640, y: 20 },
        { id: 'rotate', kind: 'composeRotate', x: 640, y: 190, amount: 20 },
        { id: 'vector', kind: 'value', x: 20, y: 110, valueType: 'Vec3', expressions: { value: 'Vec3(3,4,0)' } },
        { id: 'double', kind: 'value', x: 20, y: 330, valueType: 'Double', expressions: { value: '2.0' } },
        { id: 'sum', kind: 'expression', x: 340, y: 190, expressions: { value: '%1.length() + %2' } }
      ]);
    });
    await loose.filter({ hasText: '表达式' }).click();
    await button(rotate, '放入弧度 (rad)').click();
    await button(dialog, '适应画布').click();
    const expression = piece(rotate, 'expression');
    const template = expression.getByRole('combobox', { name: '表达式模板' });
    assert.equal(await expression.locator('select[aria-label="数据类型"]').count(), 0);
    assert.equal(await loose.count(), 2);
    await loose.first().click();
    await button(expression, '放入%1').click();
    assert.deepEqual((await actions()).find(node => node.id === 'sum').inputs, { 'slot-1': 'vector' });
    assert.equal(await loose.count(), 1, await dialog.locator('.tick-workspace').innerText());
    await loose.click();
    await button(expression, '放入%2').click();
    const connected = await actions();
    assert.deepEqual(connected.find(node => node.id === 'sum').inputs, { 'slot-1': 'vector', 'slot-2': 'double' });
    assert.equal(connected.find(node => node.id === 'rotate').inputs.angle, 'sum');
    assert.equal(await loose.count(), 0);
    // 缩放后插入按钮可能正好位于补全弹层下方；移开指针，单独验证键盘默认项。
    await search.hover();
    await template.fill('%1.ngt() + %2');
    await template.evaluate(el => el.setSelectionRange(6, 6));
    await template.press('Control+Space');
    await completion.getByRole('option', { name: 'length() Double' }).waitFor();
    await template.press('Tab');
    assert.equal(await template.inputValue(), '%1.length() + %2');
    await template.fill('%');
    await completion.getByRole('option', { name: '%1 Vec3', selected: true }).waitFor();
    await template.press('Tab');
    assert.equal(await template.inputValue(), '%1');
    await template.fill('%1.length() + %2');
    await template.press('Enter');
    await dialog.screenshot({ path: join(tmpdir(), 'coo-tick-data-blocks.png') });
    await template.fill('30.0');
    await template.press('Enter');
    assert.equal(await expression.locator('[data-socket]').count(), 0);
    assert.equal(await value.count(), 0);
    assert.equal(await loose.count(), 2, 'removing placeholders must not discard the nested values');
    assert.equal((await actions()).find(node => node.id === 'rotate').inputs.angle, 'sum');
    const disconnect = button(rotate, '取出弧度 (rad)积木');
    await disconnect.focus();
    await disconnect.press('Enter');
    assert.equal(await disconnect.count(), 0);
    assert.equal(await loose.count(), 3);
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
    assert.equal(await rotate.locator('[data-socket="angle"]').count(), 0);
    await loose.filter({ hasText: '表达式' }).click();
    await button(rotate, '放入弧度 (rad) %1').click();
    await expression.waitFor();
    assert.deepEqual((await actions()).find(node => node.id === 'rotate').inputs, { 'angle-slot-1': 'sum' });
    assert.doesNotMatch(await dialog.locator('.tick-workspace').innerText(), /doTick #/);
    await page.evaluate(() => globalThis.__compositionBuilderApp.updateTickActions([
      { id: 'entry', kind: 'entry', next: 'rotate', x: 400, y: 20 },
      { id: 'rotate', kind: 'composeRotate', x: 400, y: 120, amount: 20 }
    ]));

    await button(dialog, '关闭积木').click();
    assert.equal(await dialog.isVisible(), false);
    assert.equal(await card.locator('[data-tick-kind="composeRotate"]').count(), 1);
    await page.setViewportSize({ width: 440, height: 700 });
    await open.click();
    const small = await dialog.boundingBox();
    assert.ok(small.x >= 8 && small.width <= 424 && small.height <= 684);
    assert.equal(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
    await search.fill('归一化');
    const normalize = palette(dialog, '归一化');
    await normalize.click();
    const bounds = await normalize.boundingBox();
    assert.ok(bounds.x >= small.x && bounds.x + bounds.width <= small.x + small.width);
    assert.ok(bounds.y >= small.y && bounds.y + bounds.height <= small.y + small.height);
    assert.equal(await normalize.getAttribute('aria-pressed'), 'true');
    await page.keyboard.press('Escape');
    assert.equal(await normalize.getAttribute('aria-pressed'), 'false');
    assert.equal(await dialog.isVisible(), true);
    await page.keyboard.press('Escape');
    assert.equal(await dialog.isVisible(), false);
    assert.deepEqual(errors, []);
    console.log('PASS block canvas: Delete, scoped variables, palette search, nested inputs, placeholders and caret-scoped completion');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
