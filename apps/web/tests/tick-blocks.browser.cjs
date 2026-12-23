const assert = require('node:assert/strict');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { createRequire } = require('node:module');
const runtimeRequire = createRequire(join(process.env.COO_BROWSER_MODULES
  || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', '_blocks.cjs'));
const { chromium } = runtimeRequire('playwright');
const base = process.env.COO_TEST_URL || 'http://127.0.0.1:5175';
const screenshots = process.env.COO_TICK_SCREENSHOTS || tmpdir();
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const piece = (scope, kind) => scope.locator(`[data-tick-kind="${kind}"]`);
const gap = (scope, id, port, index) => scope.locator(`.tick-snap[data-owner="${id}"][data-port="${port}"][data-index="${index}"]`);
const palette = (scope, name) => button(scope.locator('.block-catalog'), name);
const saved = page => page.evaluate(() => JSON.parse(localStorage.getItem('vue_emitter_generator_state_v2')).doTick.actions);

async function drag(page, source, destination, cancel = false) {
  await source.scrollIntoViewIfNeeded();
  await destination.scrollIntoViewIfNeeded();
  const from = await source.boundingBox();
  const to = await destination.boundingBox();
  assert.ok(from && to);
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
  await destination.and(page.locator('.snap-active')).waitFor({ state: 'attached' });
  const preview = page.locator('.block-ghost.is-docked');
  await preview.waitFor();
  await preview.evaluate(async el => {
    await new Promise(resolve => requestAnimationFrame(resolve));
    await Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished));
  });
  const slot = await destination.evaluate(el => {
    const { x, y, width, height } = (el.querySelector('.flow-parameter-value') || el).getBoundingClientRect();
    return { x, y, width, height, active: el.closest('.block-editor').querySelectorAll('.snap-active').length };
  });
  assert.equal(slot.active, 1);
  const dock = await preview.boundingBox();
  closeTo(dock.x, slot.x);
  closeTo(dock.y + dock.height / 2, slot.y + slot.height / 2);
  closeTo(dock.width, slot.width);
  assert.equal(await page.locator('[data-dragging] .tick-snap').evaluateAll(els => els.every(el => getComputedStyle(el).opacity === '0')), true);
  if (cancel) await page.keyboard.press('Escape');
  await page.mouse.up();
  await page.locator('.block-ghost').waitFor({ state: 'detached' });
}
async function fill(field, text) {
  await field.fill(text);
  await field.press('Enter');
}

async function pan(page, point, dx, dy, button = 'left', cancel = false) {
  await page.mouse.move(point.x, point.y);
  await page.mouse.down({ button });
  await page.mouse.move(point.x + dx, point.y + dy, { steps: 9 });
  if (cancel) await page.keyboard.press('Escape');
  await page.mouse.up({ button });
}
const closeTo = (actual, expected) => assert.ok(Math.abs(actual - expected) < 2, `${actual} not near ${expected}`);

// 直接按下 SVG 轮廓，不走 Vue 工具箱或十字手柄的插入逻辑。
async function dragBlocklyEdge(page, block, x, y, cancel = false) {
  const edge = block.locator(':scope > path.blocklyPath');
  const { box, origin, hit } = await edge.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const origin = { x: rect.x + 5, y: rect.y + 22 };
    return { box: rect.toJSON(), origin, hit: document.elementFromPoint(origin.x, origin.y) === el };
  });
  assert.ok(hit, 'snap animation must not intercept the next drag');
  await page.mouse.move(origin.x, origin.y);
  await page.mouse.down();
  await page.mouse.move(x + 5, y + 22, { steps: 20 });
  if (cancel) await page.keyboard.press('Escape');
  await page.mouse.up();
  return box;
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1536, height: 1000 } });
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(`${base}/generator`);
    const tickTab = button(page, '每 Tick 行为');
    await tickTab.click();
    const card = page.locator('.tick-actions:visible');
    const original = await saved(page);
    assert.equal(await card.locator('.vue-flow,.tick-views').count(), 0);
    await card.locator('.snap-empty').waitFor();
    assert.deepEqual(await saved(page), original, 'view selection is not an edit');
    assert.equal(await card.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
    await button(card, '展开积木').click();
    const editor = page.getByRole('dialog', { name: 'Tick 流程' });
    const root = piece(editor, 'entry');
    const scene = editor.locator('.block-scene');
    await scene.locator('.blocklyBlockCanvas[transform]').waitFor();
    const first = gap(scene, 'entry', 'next', 0);
    const view = await scene.boundingBox();
    const initial = await root.boundingBox();
    closeTo(initial.x + initial.width / 2, view.x + await scene.evaluate(el => el.clientWidth) / 2);
    assert.ok(initial.y >= view.y && initial.y < view.y + 50);
    const blank = { x: view.x + 48, y: view.y + 100 };
    const toolbar = editor.locator('.block-bar');
    const bar = await toolbar.boundingBox();
    await pan(page, blank, 110, 140);
    closeTo((await root.boundingBox()).x, initial.x + 110);
    closeTo((await root.boundingBox()).y, initial.y + 140);
    assert.deepEqual(await toolbar.boundingBox(), bar);
    await pan(page, blank, 40, 50, 'middle', true);
    closeTo((await root.boundingBox()).x, initial.x + 110);
    closeTo((await root.boundingBox()).y, initial.y + 140);
    const head = await root.locator(':scope > g > foreignObject .piece-label').boundingBox();
    await pan(page, { x: head.x + 20, y: head.y + 12 }, -160, -100);
    closeTo((await root.boundingBox()).x, initial.x - 50);
    closeTo((await root.boundingBox()).y, initial.y + 40);
    await pan(page, blank, 30, -20, 'middle');
    const shifted = await root.boundingBox();
    closeTo(shifted.x, initial.x - 20);
    closeTo(shifted.y, initial.y + 20);
    await page.mouse.move(shifted.x + 55, shifted.y + 10);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -120);
    await page.keyboard.up('Control');
    await button(editor, '回到入口').getByText('110%').waitFor();
    const waitZoom = () => page.locator('.block-scene[data-zooming]').waitFor({ state: 'detached' });
    await waitZoom();
    const enlarged = await root.boundingBox();
    closeTo(enlarged.width, initial.width * 1.1);
    closeTo(enlarged.x + 55 * 1.1, shifted.x + 55);
    closeTo(enlarged.y + 10 * 1.1, shifted.y + 10);
    await button(editor, '回到入口').click();
    await waitZoom();
    closeTo((await root.boundingBox()).x, initial.x);
    await button(editor, '缩小积木').click();
    await waitZoom();
    await pan(page, blank, 32, 48);
    await drag(page, palette(editor, '条件判断'), first, true);
    assert.ok(await editor.isVisible());
    assert.deepEqual(await saved(page), original);
    await drag(page, palette(editor, '条件判断'), first);
    const branch = piece(editor, 'branch');
    await branch.waitFor();
    await button(editor, '回到入口').click();
    await fill(branch.getByRole('combobox', { name: '条件', exact: true }), 'tick % 4 == 0');
    const branchId = await branch.getAttribute('data-tick-id');
    await drag(page, palette(editor, '设置变量'), gap(scene, branchId, 'next', 0));
    const set = piece(editor, 'set');
    await set.locator('.cp-select-trigger').click();
    await page.getByRole('option', { name: 'delay · Int', exact: true }).click();
    await fill(set.getByRole('spinbutton', { name: '值', exact: true }), '8');
    const beforeUnplug = await saved(page);
    const beforeCode = await page.locator('.kotlin-output').innerText();
    assert.match(beforeCode, /this\.delay = 8/);
    const detached = scene.locator('.blocklyBlockCanvas > g[data-tick-kind="set"]');
    const origin = await dragBlocklyEdge(page, set, view.x + 45, view.y + 190);
    await editor.locator('.block-loose .block-sample').waitFor();
    await detached.waitFor();
    assert.doesNotMatch(await page.locator('.kotlin-output').innerText(), /this\.delay = 8/);
    assert.equal((await saved(page)).find(action => action.id === branchId).next, 'end');
    await dragBlocklyEdge(page, detached, origin.x, origin.y);
    await editor.locator('.block-loose').waitFor({ state: 'detached' });
    assert.deepEqual(await saved(page), beforeUnplug);
    assert.equal(await page.locator('.kotlin-output').innerText(), beforeCode);
    await dragBlocklyEdge(page, set, view.x + 45, view.y + 190, true);
    await branch.locator('g[data-tick-kind="set"]').waitFor();
    assert.deepEqual(await saved(page), beforeUnplug);
    const search = editor.getByRole('searchbox', { name: '搜索积木' });
    await search.fill('加法');
    await drag(page, palette(editor, '加法 (+)'), set.locator('[data-socket="value"]'));
    const sum = piece(editor, 'mathAdd');
    await fill(sum.getByRole('combobox', { name: '%2', exact: true }), '2');
    await search.fill('tick');
    await palette(editor, 'tick').press('Enter');
    await button(sum, '放入%1').press('Enter');
    assert.equal(await piece(sum, 'value').getByRole('combobox', { name: '值', exact: true }).inputValue(), 'tick');
    assert.equal(await editor.locator('.tick-problems').count(), 0);
    const connected = await saved(page);
    const kotlin = await page.locator('.kotlin-output').innerText();
    assert.match(kotlin, /this\.tick % 4/);
    assert.match(kotlin, /this\.delay = .*this\.tick \+ 2/);
    await search.fill('');
    await button(editor, '放大积木').click();
    await button(editor, '适应画布').click();
    await waitZoom();
    const fit = await root.boundingBox();
    assert.ok(fit.y >= view.y && fit.y + fit.height <= view.y + view.height);
    assert.ok(fit.x >= view.x && fit.x + fit.width <= view.x + view.width);
    await editor.screenshot({ path: join(screenshots, 'tick-blocks-emitter.png') });
    await button(editor, '回到入口').click();
    assert.deepEqual(await saved(page), connected);
    assert.equal(await page.locator('.kotlin-output').innerText(), kotlin);
    await button(set, '取出值积木').first().click();
    assert.equal(await set.getByRole('spinbutton', { name: '值', exact: true }).inputValue(), '8');
    await editor.locator('.block-loose .block-sample').click();
    await button(set, '放入值').click();
    assert.equal(await page.locator('.kotlin-output').innerText(), kotlin);
    await button(editor, '适应画布').click();
    await waitZoom();
    await drag(page, button(set, '移动设置变量'), gap(scene, branchId, 'otherwise', 0));
    const assignment = arm => `g[data-owner="${branchId}"][data-arm="${arm}"][data-tick-kind="set"]`;
    assert.equal(await branch.locator(assignment('otherwise')).count(), 1);
    await button(editor, '关闭积木').click();
    await button(page, '撤销').click();
    await card.locator(assignment('next')).waitFor();
    await button(page, '重做').click();
    await card.locator(assignment('otherwise')).waitFor();
    const moved = await saved(page);
    await page.reload();
    await tickTab.click();
    await card.locator('.block-scene').waitFor();
    assert.deepEqual(await saved(page), moved);
    await button(card, '展开积木').click();
    await button(set, 'Tick 范围').click();
    await fill(set.getByRole('spinbutton', { name: '结束 Tick' }), '12');
    await button(editor, '关闭积木').click();
    await button(card, '展开积木').click();
    assert.equal(await set.getByRole('spinbutton', { name: '结束 Tick' }).inputValue(), '12');
    await fill(set.getByRole('spinbutton', { name: '结束 Tick' }), '');
    await button(set, 'Tick 范围').click();
    await button(branch, '删除条件判断').click();
    await button(editor, '取消').click();
    assert.deepEqual(await saved(page), moved);
    await button(branch, '删除条件判断').click();
    await button(editor, '确认删除').click();
    assert.equal(await branch.count(), 0);
    await button(editor, '关闭积木').click();

    await page.evaluate(() => localStorage.setItem('coo-particles:app-theme', 'glass-dark'));
    await page.goto(`${base}/editors/composition_builder.html?__perfDebug=1`);
    await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
    await page.locator('.dv-tab').getByText('根组合行为', { exact: true }).click();
    const composition = page.locator('#compositionBehaviorSection .tick-actions');
    await button(composition, '展开积木').click();
    const dialog = page.getByRole('dialog', { name: '根组合显示行为' });
    await palette(dialog, 'For 循环').click();
    const mainGap = index => gap(dialog, 'entry', 'next', index);
    await mainGap(0).click();
    await gap(dialog, await piece(dialog, 'for').getAttribute('data-tick-id'), 'body', 0).click();
    await palette(dialog, '绕组合轴旋转').click();
    const rotate = piece(dialog, 'composeRotate');
    await button(rotate, '弧度 (rad)表达式').click();
    await fill(rotate.getByRole('combobox', { name: '弧度 (rad)', exact: true }), 'i * 0.2');
    assert.equal(await dialog.locator('.tick-problems').count(), 0);
    await palette(dialog, '跳出循环 (break)').click();
    await mainGap(1).click();
    await dialog.getByText(/只能放在循环体内/).waitFor();
    await page.keyboard.press('Escape');
    assert.ok(await dialog.isVisible());
    const inspect = () => page.evaluate(() => {
      const app = globalThis.__compositionBuilderApp;
      const variables = {};
      app.applyExpressionGlobalsOnce(app.buildPreviewRuntimeActions(0), 0, 0, variables);
      return { quaternion: variables.__tickFlowQuaternion, kotlin: app.generateKotlin(), actions: app.state.tickActions };
    });
    const loop = await inspect();
    assert.ok(Math.abs(loop.quaternion[1] - Math.sin(1)) < 1e-9);
    assert.match(loop.kotlin, /for \(visualLocal\d+ in /);
    await palette(dialog, '条件判断').click();
    await mainGap(0).click();
    const condition = piece(dialog, 'branch');
    await fill(condition.getByRole('combobox', { name: '条件', exact: true }), 'tick % 4 == 0');
    await button(dialog, '移动For 循环').click();
    await gap(dialog, await condition.getAttribute('data-tick-id'), 'next', 0).click();
    await piece(condition, 'composeRotate').waitFor();
    const wrapped = await inspect();
    assert.deepEqual(wrapped.quaternion, loop.quaternion);
    assert.match(wrapped.kotlin, /visualTickIndex % 4/);
    await button(dialog, '适应画布').click();
    await waitZoom();
    await dialog.screenshot({ path: join(screenshots, 'tick-blocks-composition.png') });
    assert.deepEqual(await inspect(), wrapped);
    await page.evaluate(() => globalThis.__compositionBuilderApp.updateTickActions([
      { id: 'entry', kind: 'entry', next: 'outer' },
      { id: 'outer', kind: 'branch', next: 'inner', otherwise: 'rot' },
      { id: 'inner', kind: 'branch', next: 'rot', otherwise: 'end' },
      { id: 'rot', kind: 'composeRotate', amount: 1, angleUnit: 'rad', next: 'end' },
      { id: 'end', kind: 'end' }
    ]));
    const crossed = await inspect();
    await dialog.getByText(/交叉分支/).waitFor();
    assert.deepEqual(await inspect(), crossed);
    await dialog.locator('.block-repair .cp-select-trigger').first().click();
    await page.getByRole('option', { name: '#3 条件判断', exact: true }).click();
    await dialog.locator('.block-repair .cp-select-trigger').nth(1).click();
    await page.locator('.cp-select-panel[data-state="open"]').getByRole('option', { name: '#5 结束 Tick', exact: true }).click();
    await dialog.locator('.block-scene').waitFor();
    assert.equal((await inspect()).actions.find(a => a.id === 'inner').next, 'end');
    await page.evaluate(() => globalThis.__compositionBuilderApp.updateTickActions([
      { id: 'entry', kind: 'entry', next: 'end' },
      { id: 'end', kind: 'end' },
      { id: 'draft', kind: 'composeRotate', next: 'other', x: 120, y: 80 },
      { id: 'other', kind: 'composeRotate', amount: 0.6, angleUnit: 'rad' }
    ]));
    const orphan = dialog.locator('.block-loose .block-sample');
    await orphan.click();
    await mainGap(0).click();
    assert.equal(await orphan.count(), 0);
    const recovered = (await inspect()).actions;
    assert.equal(recovered.length, 4);
    assert.deepEqual(recovered.map(item => item.next || ''), ['draft', '', 'other', 'end']);
    assert.equal(recovered[2].x, 120);
    await page.setViewportSize({ width: 440, height: 700 });
    await page.evaluate(() => globalThis.__compositionBuilderApp.updateTickActions([]));
    await palette(dialog, '条件判断').click();
    await mainGap(0).click();
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await condition.waitFor();
    await button(dialog, '适应画布').click();
    await waitZoom();
    const mobileScene = await dialog.locator('.block-scene').boundingBox();
    const mobileStack = await piece(dialog, 'entry').boundingBox();
    assert.ok(mobileStack.x >= mobileScene.x && mobileStack.x + mobileStack.width <= mobileScene.x + mobileScene.width);
    await dialog.screenshot({ path: join(screenshots, 'tick-blocks-mobile.png') });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const old = await inspect();
    await drag(page, palette(dialog, '条件判断'), gap(dialog, await condition.getAttribute('data-tick-id'), 'next', 0), true);
    assert.deepEqual(await inspect(), old);
    assert.deepEqual(errors, []);
    console.log('PASS Tick blocks: pan, anchored zoom, drag, cancel, sockets, history, persistence, loops, repair, draft recovery, preview and export');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
