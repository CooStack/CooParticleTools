const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const path = require('node:path');
const runtime = createRequire(path.join(process.env.COO_BROWSER_MODULES ||
  'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', '_dock.cjs'));
const { chromium } = runtime('playwright');
const base = process.env.COO_TEST_URL || 'http://127.0.0.1:7597';

async function reveals(page) {
  return page.evaluate(async () => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return window.dockReveals.splice(0);
  });
}

(async () => {
  const browser = await chromium.launch({ channel: 'msedge' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' });
    page.setDefaultTimeout(8000);
    await page.addInitScript(() => {
      const animate = Element.prototype.animate;
      window.dockReveals = [];
      Element.prototype.animate = function (...args) {
        const animation = animate.apply(this, args);
        if (animation.id === 'coo-dock-reveal') {
          window.dockReveals.push(this.firstElementChild.dataset.displayPanel || this.className);
        }
        return animation;
      };
    });
    await page.goto(`${base}/display`);
    const tab = text => page.locator('.dv-tab').filter({ hasText: text });
    await tab('资源').click();
    assert.deepEqual(await reveals(page), ['resources']);
    await page.getByTitle('收起动作时间线').click();
    assert.ok((await reveals(page)).includes('preview'));
    await page.getByTitle('展开动作时间线').click();
    assert.ok((await reveals(page)).includes('timeline'));
    await page.getByTitle('重置布局').click();
    await page.getByRole('button', { name: '恢复默认布局', exact: true }).click();
    assert.ok((await reveals(page)).includes('scene'));
    await page.setViewportSize({ width: 1280, height: 820 });
    assert.deepEqual(await reveals(page), []);
    for (const [motion, reduced, title] of [['low', false, '资源'], ['none', false, '场景'], ['full', true, '资源']]) {
      await page.evaluate(value => document.documentElement.dataset.motion = value, motion);
      await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
      await tab(title).click();
      assert.deepEqual(await reveals(page), []);
    }
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto(`${base}/generator`);
    await tab('3D 视口').waitFor();
    const left = page.locator('.coo-dock-content.generator-left');
    const original = await left.boundingBox();
    const sash = await page.locator('.dv-sash').first().boundingBox();
    const x = sash.x + sash.width / 2, y = sash.y + sash.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 45, y, { steps: 5 });
    await page.mouse.up();
    assert.deepEqual(await reveals(page), []);
    assert.ok((await left.boundingBox()).width > original.width + 25);
    await page.setViewportSize({ width: 550, height: 820 });
    await page.locator('.compact-panel-switch').getByText('预览').click();
    assert.ok((await reveals(page)).some(name => name.includes('generator-preview')));
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator('.compact-panel-switch').waitFor({ state: 'hidden' });
    assert.ok((await reveals(page)).some(name => name.includes('generator-right')));
    console.log('PASS Dockview tabs, timeline, reset, maximize, restore, resize and motion levels');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
