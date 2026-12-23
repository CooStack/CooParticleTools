const assert = require('node:assert/strict');
const { join } = require('node:path');
const { mkdtemp } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { chromium } = require('C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');

(async () => {
  const output = await mkdtemp(join(tmpdir(), 'emitter-preview-'));
  const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
  try {
    for (const [name, viewport] of Object.entries({ desktop: { width: 1180, height: 760 }, mobile: { width: 390, height: 844 } })) {
      const page = await browser.newPage({ viewport });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', message => {
        if (message.type() === 'error' && /WebGLProgram|Shader Error/.test(message.text())) errors.push(message.text());
      });
      await page.goto(`${process.env.COO_TEST_URL || 'http://127.0.0.1:5174'}/generator`);
      await page.evaluate(async () => {
        const { createThreePointsPreview } = await import('/src/modules/preview/three-points-preview.js');
        const host = document.createElement('div');
        host.style.cssText = 'position:fixed;inset:0;z-index:1000000';
        const canvas = document.createElement('canvas');
        // The preview applies its theme to the host. Count white pixels against a fixed canvas background.
        canvas.style.cssText = 'display:block;width:100%;height:100%;background:#000';
        canvas.id = 'render-options-test';
        host.append(canvas);
        document.body.append(host);
        const preview = createThreePointsPreview({ canvas, host });
        const { camera, controls } = preview.getInteractionContext();
        camera.position.set(0, 0, 6);
        controls.target.set(0, 0, 0);
        controls.update();
        preview.setGridVisible(false);
        preview.setAxesVisible(false);
        preview.setInterpolationDuration(0);
        window.renderOption = (mode, roll, followMotion = false) => {
          const point = { x: 0, y: 0, z: 0, prevX: -1, r: 1, g: 1, b: 1, scaleX: 0.35, scaleY: 1.2,
            scalePivot: 'BOTTOM', roll, billboardMode: mode, followMotion };
          if (mode === 'face_camera') {
            preview.updatePoints({
              kind: 'preview-buffers', count: 1, length: 1, effectSignature: '', textureSheet: 'PARTICLE_SHEET_TRANSLUCENT',
              positions: new Float32Array(3), prevPositions: Float32Array.of(-1, 0, 0),
              colors: Float32Array.of(1, 1, 1), alphas: Float32Array.of(1), sizes: Float32Array.of(1),
              scaleXs: Float32Array.of(0.56), scaleYs: Float32Array.of(1.92), scalePivots: Int8Array.of(0, -1),
              rolls: Float32Array.of(roll * Math.PI / 180), lifeProgresses: Float32Array.of(0)
            });
          } else preview.updatePoints([mode === 'none' && followMotion ? { ...point, prevX: 0, prevY: -1 } : point]);
        };
      });
      const canvas = page.locator('#render-options-test');
      const capture = async (label, ...options) => {
        await page.evaluate(async options => {
          window.renderOption(...options);
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        }, options);
        const png = await canvas.screenshot({ path: join(output, `${name}-${label}.png`) });
        return page.evaluate(async data => {
          const image = new Image();
          image.src = `data:image/png;base64,${data}`;
          await image.decode();
          const buffer = document.createElement('canvas');
          buffer.width = image.width;
          buffer.height = image.height;
          const context = buffer.getContext('2d');
          context.drawImage(image, 0, 0);
          const pixels = context.getImageData(0, 0, image.width, image.height).data;
          let count = 0, sumX = 0, sumY = 0;
          for (let i = 0; i < image.width * image.height; i++) {
            if (pixels[i * 4] < 40) continue;
            count++;
            sumX += i % image.width;
            sumY += Math.floor(i / image.width);
          }
          return { count, x: sumX / count - image.width / 2, y: sumY / count - image.height / 2 };
        }, png.toString('base64'));
      };
      const up = await capture('billboard-up', 'face_camera', 0, true);
      const left = await capture('billboard-left', 'face_camera', 90, true);
      const right = await capture('axis-right', 'axis_billboard', 0, true);
      const free = await capture('rotation-up', 'none', 0, true);
      assert.ok(up.count > 100 && Math.abs(up.x) < 8 && up.y < -14, `${name} up: ${JSON.stringify(up)}`);
      assert.ok(left.count > 100 && Math.abs(left.y) < 8 && left.x < -14, `${name} left: ${JSON.stringify(left)}`);
      assert.ok(right.count > 100 && Math.abs(right.y) < 8 && right.x > 14, `${name} right: ${JSON.stringify(right)}`);
      assert.ok(free.count > 100 && Math.abs(free.x) < 8 && free.y < -14, `${name} free: ${JSON.stringify(free)}`);
      assert.deepEqual(errors, []);
      await page.close();
    }
    console.log(`Emitter render screenshots: ${output}`);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
