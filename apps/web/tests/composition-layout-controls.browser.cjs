const { chromium } = require('C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');

(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('http://127.0.0.1:5176/legacy/composition_builder.html?__perfDebug=1');
    await page.waitForFunction(() => !!globalThis.__compositionBuilderApp);
    const toolbar = page.getByRole('toolbar', { name: '添加节点' });
    await toolbar.waitFor({ state: 'visible' });
    assert.equal(await toolbar.getByRole('button').count(), 2);
    const heading = await page.locator('.composition-tree-heading').boundingBox();
    const tools = await toolbar.boundingBox();
    assert.ok(tools.y >= heading.y + heading.height - 1);
    const icons = await toolbar.locator('.tree-icon').evaluateAll(elements => elements.map(el => {
      const r = el.getBoundingClientRect(); return r.y + r.height / 2;
    }));
    assert.ok(Math.abs(icons[0] - icons[1]) < 1);
    await toolbar.getByRole('button', { name: '添加合成', exact: true }).click();
    const parentId = await page.evaluate(() => globalThis.__compositionBuilderApp.focusedCardId);
    const addChild = async name => {
      await page.locator('.composition-tree-row.selected').getByRole('button', { name: '添加子卡片' }).click();
      await page.getByRole('menuitem', { name, exact: true }).click();
    };
    await addChild('合成');
    assert.equal(await page.locator('.composition-editor-head').isVisible(), false);
    const nameField = page.locator('[data-tree-node-field="name"]');
    await nameField.fill('Nested editable');
    await nameField.press('Tab');
    assert.equal(await page.evaluate(() => globalThis.__compositionBuilderApp.getTreeTarget().name), 'Nested editable');
    await addChild('粒子');
    assert.equal(await page.locator('.composition-tree-row.selected [data-tree-action="add-child-menu"]').count(), 0);
    await page.locator('[data-tree-node-field="pointX"]').fill('7');
    await page.locator('[data-tree-node-field="pointX"]').press('Tab');
    assert.equal(await page.evaluate(() => globalThis.__compositionBuilderApp.getTreeTarget().point.x), 7);
    // Row-local creation must target that row, not the currently selected leaf.
    await page.locator(`[data-tree-action="add-child-menu"][data-tree-card="${parentId}"][data-tree-path=""]`).click();
    await page.getByRole('menuitem', { name: '粒子', exact: true }).click();
    assert.equal(await page.evaluate(() => globalThis.__compositionBuilderApp.getFocusedCard().viewPath.length), 1);
    await toolbar.getByRole('button', { name: '添加粒子', exact: true }).click();
    assert.equal(await page.evaluate(() => globalThis.__compositionBuilderApp.getFocusedCard().dataType), 'single');
    assert.equal(await page.locator('.composition-tree-row.selected [data-tree-action="add-child-menu"]').count(), 0);
    const panel = page.locator('#compositionInspector');
    const splitter = page.getByRole('separator', { name: '调整属性栏宽度' });
    const initial = (await panel.boundingBox()).width;
    const grip = await splitter.boundingBox();
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(grip.x - 120, grip.y + grip.height / 2, { steps: 6 });
    await page.mouse.up();
    const wider = (await panel.boundingBox()).width;
    assert.ok(wider > initial + 110, 'right panel grows while dragging left');
    assert.ok((await page.locator('.composition-editor-head').boundingBox()).height < 60, 'wide header stays on one row');
    await splitter.focus();
    await page.keyboard.press('ArrowRight');
    assert.ok(Math.abs((await panel.boundingBox()).width - wider + 10) < 2);
    await page.keyboard.press('Home');
    assert.equal(Math.round((await panel.boundingBox()).width), 320);
    assert.ok((await page.locator('.composition-editor-head').boundingBox()).height < 105, 'narrow header uses at most two rows');
    const smallGrip = await splitter.boundingBox();
    await page.mouse.move(smallGrip.x + 8, smallGrip.y + 100);
    await page.mouse.down();
    await page.mouse.move(smallGrip.x - 80, smallGrip.y + 100);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    assert.equal(Math.round((await panel.boundingBox()).width), 320, 'Escape cancels resizing');
    await splitter.focus();
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(700);
    await page.reload();
    await page.waitForFunction(() => !!globalThis.__compositionBuilderApp);
    assert.equal(Math.round((await panel.boundingBox()).width), 330, 'width persists across reload');
    fs.mkdirSync('test-results/composition-layout', { recursive: true });
    for (const width of [1600, 1200, 768, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.waitForTimeout(200);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.equal(await splitter.isVisible(), width > 1100);
      await page.screenshot({ path: `test-results/composition-layout/${width}.png` });
    }
    assert.deepEqual(errors, []);
    console.log('PASS: labeled toolbar, nested child creation/editing, row targeting, particle guard, inspector drag/keyboard/cancel/persistence, responsive headers.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
