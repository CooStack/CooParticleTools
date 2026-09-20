const { chromium } = require('C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  const output = path.resolve('test-results/emitter-path');
  fs.mkdirSync(output, { recursive: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1.5 });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(process.env.PATH_TEST_URL || 'http://127.0.0.1:5175/generator');
    await page.locator('.generator-canvas canvas').waitFor();
    await page.getByRole('button', { name: '暂停', exact: true }).click();
    const rect = selector => page.locator(selector).boundingBox();
    const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) <= 2, `${message}: ${actual} vs ${expected}`);
    const checkToolbarRow = async () => {
      const islands = await page.locator('.generator-preview .dock-toolbar > *').evaluateAll(elements =>
        elements.map(el => {
          const r = el.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
        }));
      const toolbar = page.locator('.generator-preview .dock-toolbar');
      const row = await toolbar.boundingBox();
      near(islands[0].top, row.y, 'first row starts at toolbar top, no empty row');
      assert.ok(new Set(islands.map(island => Math.round(island.top))).size <= 2, 'at most two rows');
      for (const [index, island] of islands.entries()) {
        if (!index) continue;
        const previous = islands[index - 1];
        if (Math.abs(island.top - previous.top) < 2) {
          assert.ok(island.left >= previous.right + 5, 'islands do not overlap');
        } else {
          assert.ok(island.top >= previous.bottom + 5, 'wrapped row does not overlap');
          assert.ok(previous.right + 6 + island.right - island.left > row.x + row.width, 'wrap only when remaining space cannot fit island');
          near(island.left, row.x, 'wrapped row starts at left edge');
        }
      }
      assert.ok(await toolbar.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'toolbar itself does not overflow');
    };
    const checkIslands = async () => {
      const left = await rect('.generator-left'), center = await rect('.generator-preview'), right = await rect('.generator-right');
      assert.ok(left.x >= 10 && center.x - left.x - left.width >= 12 && right.x - center.x - center.width >= 12);
      const styles = await page.locator('.generator-dock .dock-window').evaluateAll(windows => windows.map(el => {
        const s = getComputedStyle(el);
        return { radius: parseFloat(s.borderTopLeftRadius), border: parseFloat(s.borderTopWidth), overflow: s.overflow };
      }));
      for (const style of styles) {
        assert.ok(style.radius >= 8);
        assert.equal(style.border, 1);
        assert.equal(style.overflow, 'hidden');
      }
      assert.ok(await page.locator('.emitter-list-card').first().evaluate(el => parseFloat(getComputedStyle(el).borderRadius) >= 8));
    };
    await checkIslands();
    await checkToolbarRow();
    await page.screenshot({ path: path.join(output, 'islands-desktop.png'), fullPage: true });
    await page.locator('.view-switch').getByRole('button', { name: '路径', exact: true }).click();
    await page.getByText('启用路径', { exact: true }).locator('input').check();
    const readSelection = () => page.evaluate(() => {
      const selection = document.querySelector('.generator-page').__vueParentComponent.setupState.pathSelection;
      return selection?.indices || (selection ? [selection.index] : []);
    });
    const checkMarquee = async (name, reverse = false) => {
      const canvas = await rect('.generator-canvas canvas');
      const from = { x: canvas.x + canvas.width * .15, y: canvas.y + canvas.height * .55 };
      const to = { x: canvas.x + canvas.width * .4, y: canvas.y + canvas.height * .72 };
      const before = await readSelection();
      await page.mouse.move(reverse ? to.x : from.x, reverse ? to.y : from.y);
      await page.mouse.down();
      await page.mouse.move(reverse ? from.x : to.x, reverse ? from.y : to.y, { steps: 8 });
      const box = await rect('.path-selection-box');
      assert.ok(box, `${name}: marquee started in empty canvas`);
      near(box.x, from.x, `${name}: left`);
      near(box.y, from.y, `${name}: top`);
      near(box.x + box.width, to.x, `${name}: right follows pointer`);
      near(box.y + box.height, to.y, `${name}: bottom follows pointer`);
      await page.screenshot({ path: path.join(output, `marquee-${name}.png`), fullPage: true });
      await page.keyboard.press('Escape');
      await page.mouse.up();
      assert.equal(await page.locator('.path-selection-box').isVisible(), false);
      assert.deepEqual(await readSelection(), before);
      assert.equal(await page.locator('.generator-canvas').evaluate(el => el.__vueParentComponent.setupState.threePreview.getInteractionContext().controls.enabled), true);
    };
    await checkMarquee('default');
    for (const theme of ['glass-dark-blue', 'glass-light-blue']) {
      await page.locator('.generator-page').evaluate((el, value) => { el.dataset.theme = value; }, theme);
      await checkIslands();
      await checkMarquee(theme, true);
    }
    const grip = await page.getByRole('button', { name: '拖动3D 视口', exact: true }).boundingBox();
    await page.mouse.move(grip.x + 20, grip.y + 16); await page.mouse.down();
    await page.mouse.move(grip.x + 80, grip.y + 64, { steps: 8 }); await page.mouse.up();
    await page.locator('.generator-preview .wl-floating').waitFor();
    await checkMarquee('floating');
    await page.getByRole('button', { name: '工作区', exact: true }).click();
    await page.getByRole('button', { name: '恢复当前编辑器默认布局', exact: true }).click();
    await page.getByRole('button', { name: '关闭工作区菜单', exact: true }).click();
    await page.locator('.generator-workspace').evaluate(el => { el.style.transformOrigin = 'top left'; el.style.transform = 'scale(.8)'; });
    await checkMarquee('scaled', true);
    await page.locator('.generator-workspace').evaluate(el => { el.style.transform = ''; });
    await page.locator('.generator-workspace').evaluate(el => { el.style.zoom = '1.25'; });
    await checkMarquee('zoomed');
    await page.locator('.generator-workspace').evaluate(el => { el.style.zoom = ''; });
    for (const width of [360, 768, 1024, 1920]) {
      await page.setViewportSize({ width, height: 1000 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await checkToolbarRow();
      await page.screenshot({ path: path.join(output, `islands-${width}.png`), fullPage: true });
      await checkMarquee(`width-${width}`);
      if (width === 360) {
        await page.evaluate(() => window.scrollTo(0, 120));
        await checkMarquee('scrolled', true);
        await page.evaluate(() => window.scrollTo(0, 0));
      }
    }
    assert.deepEqual(errors, []);
    console.log('PASS: island spacing, shared rounded surfaces, pointer/marquee alignment at DPR 1.5, glass themes, floating, CSS scale/zoom, scroll, four viewports, Escape cleanup.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
