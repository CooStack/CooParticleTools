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
    await page.evaluate(() => {
      const app = globalThis.__compositionBuilderApp;
      app.getFocusedCard().shapeDisplayActions = [{ type: 'rotateToWithAngle', toExpr: 'RelativeLocation.yAxis()', angleValue: 0.05 }];
      app.renderCards();
    });
    const target = page.locator('input[data-card-shape-display-field="toExpr"]');
    await target.scrollIntoViewIfNeeded();
    assert.equal(await page.locator('[data-card-shape-display-field="toPreset"]').count(), 0);
    assert.equal(await page.locator('[data-card-shape-display-field="toManualX"]').count(), 0);
    assert.equal(await page.locator('[data-card-shape-axis-field="axisPreset"]').count(), 0);
    await target.fill('Re');
    await page.locator('.expr-suggest:not(.hidden)').waitFor();
    const suggestions = await page.locator('.expr-suggest-item').allTextContents();
    assert.ok(suggestions.length >= 4);
    assert.ok(suggestions.every(text => text.trim().startsWith('RelativeLocation')));
    await page.locator('.expr-suggest-item').filter({ hasText: 'RelativeLocation.xAxis()' }).click();
    assert.equal(await target.inputValue(), 'RelativeLocation.xAxis()');
    await target.press('Tab');
    assert.equal(await page.evaluate(() => globalThis.__compositionBuilderApp.getFocusedCard().shapeDisplayActions[0].toExpr), 'RelativeLocation.xAxis()');
    await target.fill('RelativeLocation(1.0, 2.0, 3.0)');
    await target.press('Tab');
    assert.equal(await page.evaluate(() => globalThis.__compositionBuilderApp.getFocusedCard().shapeDisplayActions[0].toExpr), 'RelativeLocation(1.0, 2.0, 3.0)');
    await page.evaluate(() => {
      const app = globalThis.__compositionBuilderApp;
      app.generateCodeAndRender(true);
    });
    assert.ok((await page.locator('#kotlinOut').textContent()).includes('RelativeLocation(1.0, 2.0, 3.0)'));
    // The other scopes share the same value/event contracts.
    const counts = await page.evaluate(() => {
      const app = globalThis.__compositionBuilderApp, card = app.getFocusedCard();
      const action = { type: 'rotateToWithAngle', toExpr: 'RelativeLocation.yAxis()' };
      return [
        app.renderDisplayActionRow(action, 0),
        app.renderShapeChildDisplayActionRow(card.id, action, 0),
        app.renderTreeNodeDisplayActionRow(card.id, '[0]', action, 0)
      ].map(html => {
        const root = document.createElement('div');
        root.innerHTML = html;
        return root.querySelectorAll('[data-expression-type="RelativeLocation"]').length;
      });
    });
    assert.deepEqual(counts, [1, 1, 1]);
    fs.mkdirSync('test-results/composition-vector', { recursive: true });
    for (const width of [1600, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await target.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `test-results/composition-vector/${width}.png` });
    }
    assert.deepEqual(errors, []);
    console.log('PASS: single direction input, typed completion, selection/commit/export, project/card/child scope rendering, desktop/mobile.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
