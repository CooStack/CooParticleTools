const assert = require('node:assert/strict');
const { chromium } = require('C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    let page = await browser.newPage({ viewport: { width: 1800, height: 1100 } });
    await page.goto(`${process.env.COO_TEST_URL || 'http://127.0.0.1:7604'}/generator`);
    await page.locator('.inspector-categories button').filter({ hasText: /^形状$/ }).click();
    const preview = page.locator('.coo-dock-content.generator-preview');
    assert.equal(await preview.locator('.dock-grip').isVisible(), false);
    const mode = await page.locator('.view-switch').boundingBox();
    const playback = await preview.locator('.preview-chips').boundingBox();
    assert.ok(mode && playback);
    assert.ok(mode.y < playback.y + playback.height);
    assert.ok(mode.x + mode.width < playback.x || playback.x + playback.width < mode.x);
    const shape = page.locator('.coo-dock-content.generator-right .emitter-dock-tab').first();
    const padding = await shape.evaluate(node => getComputedStyle(node).padding);
    assert.equal(padding, '0px');
    await page.screenshot({ path: 'test-results/emitter-layout-fixed.png' });
    await page.close();
    page = await browser.newPage({ viewport: { width: 1800, height: 1100 } });
    await page.goto(`${process.env.COO_TEST_URL || 'http://127.0.0.1:7604'}/editors/composition_builder.html`);
    await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
    await page.locator('[data-act="add-card"]').click();
    // Widen the actual panel to reproduce the hidden effect column gap.
    await page.locator('#cardsRoot').evaluate(node => {
      node.parentElement.style.width = '850px';
    });
    const grid = page.locator('.composition-editor-grid');
    const dimensions = await grid.evaluate(node => ({
      width: node.clientWidth,
      layer: node.querySelector('.layer-settings-panel').getBoundingClientRect().width,
      hidden: node.querySelector('.effect-stack-panel').hidden
    }));
    assert.ok(dimensions.hidden);
    assert.ok(dimensions.layer > dimensions.width * 0.9, JSON.stringify(dimensions));
    console.log('PASS: viewport controls together, single padding, hidden effect column releases width');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
