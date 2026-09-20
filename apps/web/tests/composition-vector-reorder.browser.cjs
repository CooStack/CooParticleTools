const { chromium } = require('C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('http://127.0.0.1:5176/legacy/composition_builder.html?__perfDebug=1');
    await page.getByRole('button', { name: '添加合成', exact: true }).click();
    await page.getByRole('button', { name: '添加合成', exact: true }).click();
    const order = () => page.evaluate(() => globalThis.__compositionBuilderApp.state.cards.map(card => card.id));
    const before = await order();
    const rootRow = id => page.locator(`.composition-tree-row:has(> [data-act="select-card"][data-card-id="${id}"])`);
    const drag = async (source, target, cancel = false) => {
      const grip = await source.locator('.tree-handle').boundingBox();
      const drop = await target.boundingBox();
      await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
      await page.mouse.down();
      await page.mouse.move(drop.x + 60, drop.y + drop.height - 4, { steps: 10 });
      if (cancel) await page.keyboard.press('Escape');
      await page.mouse.up();
    };
    await drag(rootRow(before[0]), rootRow(before[2]));
    assert.deepEqual(await order(), [before[1], before[2], before[0]]);
    await page.evaluate(() => globalThis.__compositionBuilderApp.undo());
    assert.deepEqual(await order(), before);
    await page.evaluate(() => globalThis.__compositionBuilderApp.redo());
    assert.deepEqual(await order(), [before[1], before[2], before[0]]);
    await drag(rootRow(before[1]), rootRow(before[0]), true);
    assert.deepEqual(await order(), [before[1], before[2], before[0]]);
    await rootRow(before[1]).locator('.composition-tree-pick').click();
    await rootRow(before[1]).getByRole('button', { name: '添加子卡片' }).click();
    await page.getByRole('menuitem', { name: '粒子', exact: true }).click();
    const child = index => page.locator(`.composition-tree-row:has(> [data-tree-action="select"][data-tree-card="${before[1]}"][data-tree-path="${index}"])`);
    const ids = await page.evaluate(() => globalThis.__compositionBuilderApp.getFocusedCard().shapeChildren.map(node => node.id));
    await drag(child(0), child(1));
    assert.deepEqual(await page.evaluate(() => globalThis.__compositionBuilderApp.getFocusedCard().shapeChildren.map(node => node.id)), ids.toReversed());
    await child(0).locator('.composition-tree-pick').click();
    const vector = page.getByRole('group', { name: '位置偏移', exact: true });
    await vector.scrollIntoViewIfNeeded();
    await vector.locator('.cp-number').first().waitFor();
    assert.equal(await vector.locator('.cp-number').count(), 3);
    const x = vector.getByLabel('位置偏移 X');
    await x.fill('3');
    await x.press('Tab');
    assert.equal(await page.evaluate(() => globalThis.__compositionBuilderApp.getTreeTarget().translation.x), 3);
    const rail = vector.locator('.cp-number-stepper').first();
    await rail.click();
    assert.equal(await x.inputValue(), '3', 'rail click is inert');
    const r = await rail.boundingBox();
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    await page.mouse.down();
    await page.mouse.move(r.x + r.width / 2, r.y - 20, { steps: 5 });
    await page.mouse.up();
    assert.notEqual(await x.inputValue(), '3', 'rail drag updates value');
    fs.mkdirSync('test-results/composition-vector-reorder', { recursive: true });
    for (const width of [1600, 1200, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await vector.scrollIntoViewIfNeeded();
      const cells = await vector.locator('.cp-vector-input__axis').evaluateAll(elements => elements.map(el => {
        const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width };
      }));
      assert.ok(cells.every(cell => Math.abs(cell.y - cells[0].y) < 1), 'three axes share one row');
      assert.ok(cells[1].x >= cells[0].x + cells[0].width);
      await page.screenshot({ path: `test-results/composition-vector-reorder/${width}.png` });
    }
    assert.deepEqual(errors, []);
    console.log('PASS: pointer root/child sorting, undo/redo/cancel, shared numeric enhancement/scrubbing, responsive vector rows.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
