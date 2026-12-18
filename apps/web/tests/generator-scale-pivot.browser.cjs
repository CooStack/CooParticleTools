const assert = require('node:assert/strict');
const { join, resolve } = require('node:path');
const { createRequire } = require('node:module');
const { pathToFileURL } = require('node:url');
const runtimeRequire = createRequire(join(process.env.COO_BROWSER_MODULES
  || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', '_pivot.cjs'));
const { chromium } = runtimeRequire('playwright');

async function particleBounds(page, canvas) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const png = await canvas.screenshot();
  return page.evaluate(async data => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const target = new OffscreenCanvas(image.width, image.height);
    const context = target.getContext('2d');
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, image.width, image.height).data;
    let top = image.height, bottom = -1, count = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 1] < 65 || pixels[i + 1] < 2 * Math.max(pixels[i], pixels[i + 2])) continue;
      const y = Math.floor(i / 4 / image.width);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      count++;
    }
    return { count, top, bottom };
  }, png.toString('base64'));
}

(async () => {
  const { createGeneratorProject, createEmitterCard } = await import(pathToFileURL(resolve(__dirname, '../src/modules/generator/defaults.js')));
  const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
  try {
    for (const [useGPU, billboardMode] of [[false, 'axis_billboard'], [true, 'face_camera']]) {
      const project = createGeneratorProject({
        playing: false,
        settings: { showGrid: false, showAxes: false, showSkybox: false, particleRenderScale: 1.25 },
        emitters: [createEmitterCard({
          useGPU,
          emitter: { type: 'point' },
          emission: { mode: 'once', startTick: 2 },
          particle: {
            countMin: 1, countMax: 1, lifeMin: 40, lifeMax: 40, sizeMin: 0.3, sizeMax: 0.3,
            speedMin: 0.1, speedMax: 0.1, velocity: { x: 0, y: 1, z: 0 },
            colorGradientEnabled: false, colorStart: '#00ff00'
          },
          physics: { gravity: 0 },
          render: { billboardMode, followMotion: true, scaleMode: 'xyz', baseScale: { x: 1, y: 1 } }
        })]
      });
      const page = await browser.newPage({ viewport: { width: 1500, height: 990 } });
      page.setDefaultTimeout(7000);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      // A solid texture makes the visible pixel edge coincide with the quad edge.
      await page.route('**/assets/particles/data/index.json', route => route.fulfill({ json: ['pivot-test.json'] }));
      await page.route('**/assets/particles/data/pivot-test.json', route => route.fulfill({
        json: { name: project.emitters[0].render.effectClass, textures: ['pivot-test.svg'] }
      }));
      await page.route('**/editors/pivot-test.svg', route => route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="white"/></svg>'
      }));
      await page.addInitScript(value => localStorage.setItem('vue_emitter_generator_state_v2', JSON.stringify(value)), project);
      await page.goto(`${process.env.COO_TEST_URL || 'http://127.0.0.1:5174'}/generator`);
      await page.evaluate(async () => {
        const { loadAllParticleTextures } = await import('/src/modules/preview/particle-textures.js');
        await loadAllParticleTextures();
      });
      await page.getByRole('button', { name: '外观', exact: true }).click();
      const timeline = page.getByRole('group', { name: '预览时间条' });
      await timeline.getByRole('button', { name: '跳到首次发射' }).click();
      await timeline.getByRole('button', { name: '单步前进' }).click();
      const tick = page.locator('[data-stat="tick"]');
      assert.equal(await tick.textContent(), 'Tick 3');

      const canvas = page.locator('.generator-canvas canvas');
      const height = page.locator('.emitter-inspector-stack .field').filter({ hasText: '高度倍率' }).locator('input');
      const resize = async value => {
        await height.fill(String(value));
        await height.press('Enter');
        assert.equal(await tick.textContent(), 'Tick 3', 'editing the size should keep the paused frame');
        return particleBounds(page, canvas);
      };
      const center = await particleBounds(page, canvas);
      const tallCenter = await resize(2.4);
      const pivot = page.locator('.emitter-inspector-stack .field').filter({ hasText: '渲染锚点' });
      await pivot.locator('.cp-select-trigger').click();
      await page.getByRole('option', { name: '下边中点', exact: true }).click();
      assert.equal(await tick.textContent(), 'Tick 3', 'editing the pivot should keep the paused frame');
      const tallBottom = await particleBounds(page, canvas);
      const bottom = await resize(1);
      const details = `${billboardMode}: ${JSON.stringify({ center, tallCenter, tallBottom, bottom })}`;
      assert.ok([center, tallCenter, tallBottom, bottom].every(bounds => bounds.count > 15), details);
      assert.ok(tallCenter.top < center.top - 5 && tallCenter.bottom > center.bottom + 5, details);
      assert.ok(tallBottom.top < bottom.top - 10 && Math.abs(tallBottom.bottom - bottom.bottom) <= 2, details);
      assert.match(await page.locator('.kotlin-output').textContent(), /scalePivot = ParticleScalePivot\.BOTTOM/);
      assert.deepEqual(errors, []);
      await page.close();
      console.log(`PASS live Emitter preview fixed bottom edge (${billboardMode}, ${useGPU ? 'GPU' : 'CPU'})`);
    }
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
