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
    await page.locator('.generator-canvas canvas').waitFor();
    await page.getByRole('button', { name: '暂停', exact: true }).click();
    await page.locator('.view-switch').getByRole('button', { name: '路径', exact: true }).click();
    await page.getByText('启用路径', { exact: true }).locator('input').check();
    const toolbar = page.locator('.generator-preview .dock-toolbar');
    const geometry = await toolbar.evaluate(el => ({
      width: el.clientWidth, scroll: el.scrollWidth,
      heights: [...el.children].map(child => child.getBoundingClientRect().height)
    }));
    assert.equal(geometry.scroll, geometry.width, 'all three compact islands fit without scrolling at 1920px');
    assert.equal(geometry.heights.length, 3);
    assert.ok(geometry.heights.every(h => h <= 36));
    const runtime = () => page.locator('.generator-canvas').evaluate(el => {
      const vm = document.querySelector('.generator-page').__vueParentComponent.setupState;
      const { camera, controls } = el.__vueParentComponent.setupState.threePreview.getInteractionContext();
      return { tick: vm.previewTick, playing: vm.project.playing, position: camera.position.toArray(), target: controls.target.toArray() };
    });
    const initial = await runtime();
    await page.screenshot({ path: path.join(output, 'compact-toolbar.png'), fullPage: true });
    await page.getByRole('button', { name: '设置', exact: true }).click();
    const selectTheme = async theme => {
      await page.locator('.generator-settings-row').filter({ has: page.locator('select') }).filter({ hasText: '主题' }).getByRole('combobox').click();
      await page.locator(`.cp-select-option[data-value="${theme}"]:visible`).click();
      await page.waitForFunction(theme => document.body.dataset.theme === theme
        && document.querySelector('.generator-page').dataset.theme === theme
        && document.documentElement.dataset.generatorTheme === theme, theme);
    };
    const readColors = () => page.evaluate(() => {
      const colors = ['.generator-page', '.generator-canvas', '.generator-canvas canvas', '.generator-preview .dock-header'].map(selector => {
        const s = getComputedStyle(document.querySelector(selector));
        return { background: s.background, color: s.color };
      });
      return colors;
    });
    const checkBackgroundPixels = async light => {
      await page.locator('.generator-settings-close').click();
      const r = await page.locator('.generator-canvas canvas').boundingBox();
      const png = await page.screenshot({ clip: { x: r.x + r.width - 120, y: r.y + r.height - 200, width: 80, height: 80 } });
      const brightness = await page.evaluate(async encoded => {
        const image = new Image();
        image.src = `data:image/png;base64,${encoded}`;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width; canvas.height = image.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(image, 0, 0);
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let total = 0;
        for (let i = 0; i < pixels.length; i += 4) total += (pixels[i] + pixels[i + 1] + pixels[i + 2]) / 3;
        return total / (pixels.length / 4);
      }, png.toString('base64'));
      assert.ok(light ? brightness > 160 : brightness < 100, `actual ${light ? 'light' : 'dark'} canvas pixels, brightness ${brightness}`);
      await page.getByRole('button', { name: '设置', exact: true }).click();
    };
    for (const theme of ['glass-dark-blue', 'glass-dark-green', 'glass-dark-violet', 'glass-dark-neutral']) {
      await selectTheme(theme);
      const direct = await readColors();
      await selectTheme('light-1');
      const light = await readColors();
      await checkBackgroundPixels(true);
      await selectTheme(theme);
      const switched = await readColors();
      assert.deepEqual(switched, direct, `${theme}: no stale light background or text`);
      assert.notDeepEqual(switched, light);
      await checkBackgroundPixels(false);
      // Also exercise the application-level picker/store, which does not emit a storage event in this document.
      await selectTheme('light-1');
      await page.evaluate(async theme => {
        // Use the same Vite module instance as the mounted page, including its HMR timestamp.
        const source = await (await fetch('/src/pages/GeneratorPage.vue')).text();
        const url = source.match(/from "(\/src\/modules\/theme\/app-theme\.js[^"]*)"/)[1];
        const { writeAppTheme } = await import(url);
        writeAppTheme(theme);
      }, theme);
      await page.waitForFunction(theme => document.querySelector('.generator-page').dataset.theme === theme, theme);
      assert.deepEqual(await readColors(), direct, `${theme}: external preference updates the emitter too`);
    }
    const opacity = page.getByRole('spinbutton', { name: '视口工具背景不透明度', exact: true });
    for (const value of [40, 90]) {
      await opacity.fill(String(value)); await opacity.press('Enter');
      const material = await toolbar.locator('.viewport-tool-surface').first().evaluate(el => {
        const s = getComputedStyle(el);
        const probe = document.createElement('canvas').getContext('2d');
        probe.fillStyle = s.backgroundColor;
        probe.fillRect(0, 0, 1, 1);
        return { alpha: probe.getImageData(0, 0, 1, 1).data[3] / 255, opacity: s.opacity, shadow: s.boxShadow };
      });
      assert.ok(Math.abs(material.alpha - value / 100) < .01);
      assert.equal(material.opacity, '1', 'only the background, not the controls, becomes translucent');
      assert.equal(material.shadow, 'none', 'flat material has no raised shadow');
    }
    await opacity.fill('72'); await opacity.press('Enter');
    await page.locator('.generator-settings-close').click();
    assert.deepEqual(await runtime(), initial, 'appearance edits preserve time, playback and camera');
    await page.screenshot({ path: path.join(output, 'compact-glass-dark.png'), fullPage: true });
    await page.reload();
    await page.locator('.generator-canvas canvas').waitFor();
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('vue_emitter_generator_state_v2')).settings.viewportToolbarOpacity), 72);
    assert.equal(await page.locator('.generator-page').getAttribute('data-theme'), 'glass-dark-neutral');
    assert.deepEqual(errors, []);
    console.log('PASS: compact three-island fit/height, real light-to-glass picker transitions and screenshot pixels, application theme sync, adjustable flat background alpha, persistence, paused camera/time.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
