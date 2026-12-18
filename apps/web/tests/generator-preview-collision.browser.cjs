const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const { createRequire } = require('node:module');
const runtime = createRequire(`${process.env.COO_BROWSER_MODULES || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'}/_test.cjs`);
const { chromium } = runtime('playwright');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-webgl', '--ignore-gpu-blocklist'] });
  try {
    const url = process.env.COO_TEST_URL || 'http://127.0.0.1:5174';
    for (const [name, viewport] of Object.entries({ desktop: { width: 1440, height: 900 }, compact: { width: 390, height: 844 } })) {
      const page = await browser.newPage({ viewport });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(`${url}/generator`);
      const compact = page.getByRole('navigation', { name: '发射器面板' });
      if (name === 'compact') await compact.getByRole('button', { name: '配置' }).click();
      const motion = page.getByRole('navigation', { name: '发射器属性分类' }).getByRole('button', { name: '运动', exact: true });
      await motion.click();
      const editor = page.locator('.collision-blocks');
      await editor.getByRole('button', { name: '添加碰撞块' }).click();
      const center = editor.getByRole('group', { name: '中心位置' });
      const y = center.getByRole('spinbutton', { name: 'Y', exact: true });
      await y.fill('-0.75');
      await y.press('Enter');
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('vue_emitter_generator_state_v2'))
        .previewCollisionBlocks[0]?.center.y === -0.75);
      await editor.screenshot({ path: path.join(os.tmpdir(), `coo-collision-${name}-controls.png`) });
      if (name === 'compact') await compact.getByRole('button', { name: '预览' }).click();
      const canvas = page.locator('.generator-canvas canvas');
      const png = await canvas.screenshot({ path: path.join(os.tmpdir(), `coo-collision-${name}-preview.png`) });
      const orangePixels = await page.evaluate(async (base64) => {
        const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
        const canvas = new OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0);
        const { data } = context.getImageData(0, 0, image.width, image.height);
        let count = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i] > 165 && data[i] - data[i + 1] > 25 && data[i + 1] - data[i + 2] > 30) count++;
        }
        return count;
      }, png.toString('base64'));
      assert.ok(orangePixels > 30, `${name}: collision bounds visible (${orangePixels} pixels)`);
      const tick = await page.locator('[data-stat="tick"]').textContent();
      await page.waitForFunction((value) => document.querySelector('[data-stat="tick"]')?.textContent !== value, tick);
      assert.notDeepEqual(await canvas.screenshot(), png, `${name}: preview continues animating`);

      await page.reload();
      if (name === 'compact') await compact.getByRole('button', { name: '配置' }).click();
      await motion.click();
      assert.equal(await y.inputValue(), '-0.75');
      await editor.getByRole('button', { name: '删除碰撞块 1' }).click();
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('vue_emitter_generator_state_v2')).previewCollisionBlocks.length === 0);
      assert.deepEqual(errors, []);
      await page.close();
    }
    console.log('PASS collision controls, reload and rendered 3D bounds on desktop and compact layouts.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
