const { chromium } = require('C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const output = path.resolve('test-results/emitter-path');
  fs.mkdirSync(output, { recursive: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(process.env.PATH_TEST_URL || 'http://127.0.0.1:5175/generator');
    await page.waitForFunction(() => {
      const vm = document.querySelector('.generator-page')?.__vueParentComponent.setupState;
      return vm?.previewPoints.length > 0 && Number(vm.fpsText) > 0;
    });
    await page.getByRole('button', { name: '暂停', exact: true }).click();
    const checkValues = () => page.evaluate(() => {
      const vm = document.querySelector('.generator-page').__vueParentComponent.setupState;
      return {
        particles: document.querySelector('[data-stat="particles"]').textContent === `粒子 ${vm.previewPoints.length}`,
        tick: document.querySelector('[data-stat="tick"]').textContent === `项目 Tick ${vm.previewTick}`,
        fps: document.querySelector('[data-stat="fps"]').textContent === `${vm.fpsText} FPS`
      };
    });
    assert.deepEqual(await checkValues(), { particles: true, tick: true, fps: true });
    const paused = await page.evaluate(() => {
      const vm = document.querySelector('.generator-page').__vueParentComponent.setupState;
      vm.fpsText = '--';
      return { count: vm.previewPoints.length, tick: vm.previewTick };
    });
    await page.waitForFunction(() => Number(document.querySelector('.generator-page').__vueParentComponent.setupState.fpsText) > 0);
    assert.deepEqual(await page.evaluate(() => {
      const vm = document.querySelector('.generator-page').__vueParentComponent.setupState;
      return { count: vm.previewPoints.length, tick: vm.previewTick };
    }), paused, 'render FPS continues updating without advancing paused particles');

    for (const mode of ['发射器', '路径']) {
      await page.locator('.view-switch').getByRole('button', { name: mode, exact: true }).click();
      for (const width of [1920, 1280, 960, 768, 390, 360]) {
        await page.setViewportSize({ width, height: 1080 });
        await page.locator('.preview-stats').scrollIntoViewIfNeeded();
        const layout = await page.locator('.preview-stats').evaluate(el => {
          const bounds = node => {
            const r = node.getBoundingClientRect();
            return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
          };
          const canvas = document.querySelector('.generator-canvas canvas');
          return {
            stats: bounds(el), canvas: bounds(canvas),
            toolbar: bounds(document.querySelector('.generator-preview .dock-toolbar')),
            overflow: el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight,
            radius: parseFloat(getComputedStyle(el).borderRadius),
            items: [...el.children].map(item => ({ ...bounds(item), display: getComputedStyle(item).display })),
            hit: document.elementFromPoint(bounds(el).left + 12, bounds(el).top + 12) === canvas
          };
        });
        assert.ok(!layout.overflow, `${mode} ${width}: no clipped statistics`);
        assert.ok(layout.radius > 0, 'shared rounded island material');
        assert.ok(layout.stats.top >= layout.toolbar.bottom, 'statistics do not overlap the tools');
        assert.ok(layout.stats.left >= layout.canvas.left && layout.stats.right <= layout.canvas.right);
        assert.ok(layout.stats.bottom <= layout.canvas.bottom, 'statistics stay inside the preview');
        assert.ok(layout.hit, 'statistics allow canvas pointer interaction underneath');
        for (const item of layout.items) {
          assert.notEqual(item.display, 'none', `${mode} ${width}: every statistic remains visible`);
          assert.ok(item.width > 0 && item.height > 0);
          assert.ok(item.left >= layout.stats.left && item.right <= layout.stats.right);
        }
        if (mode === '路径' && [1920, 390].includes(width)) {
          await page.screenshot({ path: path.join(output, `preview-stats-${width}.png`), fullPage: true });
        }
      }
    }
    await page.evaluate(() => {
      const vm = document.querySelector('.generator-page').__vueParentComponent.setupState;
      vm.previewErrors = [{ message: 'Regression fixture: configuration error' }];
      vm.previewWarnings = [{ message: 'Regression fixture: preview warning' }];
    });
    const alerts = await page.locator('.preview-footer').evaluate(el =>
      [...el.children].map(child => {
        const r = child.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom };
      }));
    assert.equal(alerts.length, 3);
    assert.ok(alerts[0].bottom < alerts[1].top && alerts[1].bottom < alerts[2].top, 'alerts and statistics never overlap');
    await page.getByRole('button', { name: '清理粒子', exact: true }).click();
    assert.equal(await page.locator('[data-stat="particles"]').textContent(), '粒子 0');
    await page.getByRole('button', { name: '重播', exact: true }).click();
    await page.getByRole('button', { name: '播放', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.generator-page').__vueParentComponent.setupState.previewPoints.length > 0);
    assert.deepEqual(await checkValues(), { particles: true, tick: true, fps: true });
    assert.deepEqual(errors, []);
    console.log('PASS: live FPS/count/Tick, paused rendering, clear/restart, emitter/path visibility at six widths, rounded nonblocking statistics, alert spacing.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
