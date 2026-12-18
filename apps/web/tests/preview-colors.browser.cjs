const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { join } = require('node:path');
const runtime = createRequire(join(process.env.COO_BROWSER_MODULES
  || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', '_preview-colors.cjs'));
const { chromium } = runtime('playwright');
const base = process.env.COO_TEST_URL || 'http://127.0.0.1:7618';
const screenshotDir = process.env.COO_PREVIEW_SCREENSHOTS;

async function palettePixels(page, canvas, background) {
  const box = await canvas.boundingBox();
  assert.ok(box?.width > 280 && box.height > 250, JSON.stringify(box));
  const png = await page.screenshot({ clip: {
    x: Math.ceil(box.x + box.width * 0.1), y: Math.ceil(box.y + box.height * 0.22),
    width: Math.floor(box.width * 0.8), height: Math.floor(box.height * 0.61),
  } });
  return page.evaluate(async ({ png, background }) => {
    const image = new Image();
    image.src = `data:image/png;base64,${png}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, image.width, image.height).data;
    const rgb = background.match(/[\da-f]{2}/gi).map(hex => Number.parseInt(hex, 16));
    const counts = { background: 0, red: 0, green: 0, total: pixels.length / 4 };
    for (let i = 0; i < pixels.length; i += 4) {
      const [r, g, b] = pixels.subarray(i, i + 3);
      if (rgb.every((value, channel) => Math.abs(value - pixels[i + channel]) <= 1)) counts.background++;
      if (r > Math.max(g, b) * 1.7 && r > 80) counts.red++;
      if (g > Math.max(r, b) * 1.7 && g > 80) counts.green++;
    }
    return counts;
  }, { png: png.toString('base64'), background });
}

async function openPreferences(page) {
  await page.getByRole('button', { name: '首选项', exact: true }).click();
  return page.getByRole('dialog', { name: '首选项', exact: true });
}

async function chooseTheme(page, dialog, label, id) {
  await dialog.getByRole('combobox', { name: '主题', exact: true }).click();
  await page.getByRole('option', { name: label, exact: true }).click();
  await page.waitForFunction(id => document.body.dataset.theme === id, id);
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 930 }, reducedMotion: 'reduce' });
    const settings = await context.newPage();
    await settings.goto(`${base}/workbench`);
    let dialog = await openPreferences(settings);
    const background = dialog.getByLabel('预览背景颜色', { exact: true });
    const grid = dialog.getByLabel('网格颜色', { exact: true });
    const reset = dialog.getByRole('button', { name: '恢复主题默认' });
    const lightDefaults = [await background.inputValue(), await grid.inputValue()];
    assert.equal(await reset.isDisabled(), true);
    await background.fill('#182032');
    await grid.fill('#ff2700');
    if (screenshotDir) await settings.screenshot({ path: join(screenshotDir, 'viewport-color-preferences.png') });

    const editor = await context.newPage();
    await editor.goto(`${base}/generator`);
    const emitter = editor.locator('.generator-preview canvas.preview-canvas');
    await emitter.waitFor();
    const warm = await palettePixels(editor, emitter, '#182032');
    assert.ok(warm.background > warm.total * 0.2 && warm.red > warm.total * 0.02, JSON.stringify(warm));
    await grid.fill('#00ff38');
    const green = await palettePixels(editor, emitter, '#182032');
    assert.ok(green.green > green.total * 0.02 && green.red < warm.red / 2, JSON.stringify(green));

    await chooseTheme(settings, dialog, 'Fluent 深色', 'glass-dark');
    assert.deepEqual([await background.inputValue(), await grid.inputValue()], ['#202020', '#969593']);
    await background.fill('#26314c');
    await grid.fill('#f1b800');
    await chooseTheme(settings, dialog, 'Fluent 浅色', 'glass-light');
    assert.deepEqual([await background.inputValue(), await grid.inputValue()], ['#182032', '#00ff38']);
    await settings.reload();
    dialog = await openPreferences(settings);
    assert.deepEqual([await background.inputValue(), await grid.inputValue()], ['#182032', '#00ff38']);

    const animation = await context.newPage();
    await animation.goto(`${base}/animation`);
    const animationCanvas = animation.locator('.stage canvas.preview-canvas');
    await animationCanvas.waitFor();
    const anim = await palettePixels(animation, animationCanvas, '#182032');
    assert.ok(anim.background > anim.total * 0.2 && anim.green > anim.total * 0.01, JSON.stringify(anim));

    await reset.click();
    assert.deepEqual([await background.inputValue(), await grid.inputValue()], lightDefaults);
    assert.equal(await reset.isDisabled(), true);
    const restored = await palettePixels(editor, emitter, '#182032');
    assert.equal(restored.background, 0);
    await chooseTheme(settings, dialog, 'Fluent 深色', 'glass-dark');
    assert.deepEqual([await background.inputValue(), await grid.inputValue()], ['#26314c', '#f1b800']);
    await editor.waitForFunction(() => document.body.dataset.theme === 'glass-dark');

    const points = await context.newPage();
    // PointsBuilder's existing dock setup does not size its canvas with reduced motion.
    await points.emulateMedia({ reducedMotion: 'no-preference' });
    await points.goto(`${base}/pointsbuilder`);
    const pointsFrame = points.frameLocator('iframe');
    await pointsFrame.locator('html[data-editor-ready="true"]').waitFor({ state: 'attached' });
    const pointsCanvas = pointsFrame.locator('#threeHost canvas');
    await pointsCanvas.waitFor({ state: 'visible' });
    const pointPreview = await palettePixels(points, pointsCanvas, '#26314c');
    assert.ok(pointPreview.background > pointPreview.total * 0.2, JSON.stringify(pointPreview));
    await points.close();

    await editor.getByRole('button', { name: '外观', exact: true }).click();
    for (const theme of ['glass-dark', 'glass-light']) {
      if (theme === 'glass-light') {
        await chooseTheme(settings, dialog, 'Fluent 浅色', theme);
        await editor.waitForFunction(() => document.body.dataset.theme === 'glass-light');
      }
      await editor.getByRole('button', { name: '预览 Effect', exact: true }).click();
      const gallery = editor.getByRole('dialog', { name: 'Effect 贴图预览' });
      await gallery.getByRole('searchbox').fill('endrod');
      const tile = gallery.locator('.particle-gallery-sample');
      await tile.locator('img').waitFor();
      assert.equal(await tile.evaluate(node => getComputedStyle(node).backgroundColor), 'rgb(37, 40, 46)');
      if (screenshotDir) await gallery.screenshot({ path: join(screenshotDir, `texture-${theme}.png`) });
      await gallery.getByRole('button', { name: '关闭预览' }).click();
    }
    console.log('PASS theme-specific colors, cross-tab changes, reload, reset, Emitter, Animation and PointsBuilder pixels, dark texture swatches');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
