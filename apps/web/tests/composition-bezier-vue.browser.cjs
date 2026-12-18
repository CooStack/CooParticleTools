const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const runtime = createRequire(path.join(process.env.COO_BROWSER_MODULES ||
  'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', '_bezier.cjs'));
const { chromium } = runtime('playwright');
const { PNG } = runtime('pngjs');
const base = process.env.COO_TEST_URL || 'http://127.0.0.1:7597';
const output = path.resolve(__dirname, '../../../test-results/composition-bezier-vue');
const route = '/editors/assets/composition_builder/bezier_tool.html';
const frames = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ headless: true, channel: process.env.COO_BROWSER_CHANNEL || 'msedge' });
  try {
    const readinessPage = await browser.newPage();
    try {
      await readinessPage.addInitScript(() => {
        let id = 0;
        window.requestAnimationFrame = () => ++id;
        window.cancelAnimationFrame = () => {};
      });
      await readinessPage.goto(`${base}${route}?min=2&max=8&tick=18`);
      await readinessPage.waitForFunction(() => document.documentElement.dataset.editorReady === 'true', undefined, { polling: 25 });
      const readiness = await readinessPage.evaluate(() => {
        const initial = window.getBezierConfig();
        window.setBezierConfig({ min: 5, tick: 3, c1x: 9 });
        const updated = window.getBezierConfig();
        const canvas = document.getElementById('chart');
        const blank = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.every(value => value === 0);
        return { initial, updated, blank };
      });
      assert.equal(readiness.initial.min, 2);
      assert.equal(readiness.updated.min, 5);
      assert.equal(readiness.updated.tick, 3);
      assert.equal(readiness.updated.c1x, 3);
      assert.equal(readiness.blank, true, 'API is ready before the scheduled first canvas draw');
      console.log('PASS synchronous parent API readiness with animation frames withheld');
    } finally { await readinessPage.close(); }
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    for (const mode of ['scale', 'angle_ease']) {
      for (const theme of ['dark-1', 'light-1']) {
        await page.goto(`${base}${route}?mode=${mode}&theme=${theme}&min=2&max=8&tick=18&c1x=0.2&c1y=3&c1z=9&c2x=${mode === 'scale' ? 12 : -0.3}&c2y=-2&c2z=7&snapSEY=1`);
        await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
        assert.equal(await page.locator('#inpTick').count(), mode === 'scale' ? 1 : 0);
        assert.equal(await page.locator('body').getAttribute('data-theme'), theme);
        await page.locator('#btnResetLinear').click();
        let config = await page.evaluate(() => window.getBezierConfig());
        assert.equal(config.c1z, 9);
        assert.equal(config.c2z, 7);
        assert.equal(config.tick, mode === 'scale' ? 18 : 1);
        await page.getByRole('spinbutton', { name: 'C1.z', exact: true }).fill('11');
        await page.getByRole('spinbutton', { name: 'C1.z', exact: true }).blur();
        assert.equal(await page.evaluate(() => window.getBezierConfig().c1z), 11);
        await page.evaluate(() => window.setBezierConfig({ min: 2, max: 8 }));
        await frames(page);
        const box = await page.locator('#chart').boundingBox();
        const iw = box.width - 60, ih = box.height - 50;
        const startX = box.x + 44 + iw / 3;
        const startY = box.y + 16 + (1 - (4 - 1.16) / 7.68) * ih;
        await page.mouse.move(startX, startY);
        await page.mouse.down();
        await page.mouse.move(startX + 25, box.y + 16 + (1 - (2 - 1.16) / 7.68) * ih + 3);
        await page.mouse.up();
        config = await page.evaluate(() => window.getBezierConfig());
        assert.equal(config.c1y, mode === 'scale' ? 2 : 0, 'snap uses model coordinates');
        assert.equal(config.c1z, 11, '2D dragging retains Z');
        assert.match(await page.locator('#status').innerText(), /Curve updated/);
        await page.locator('#btnResetLinear').click();
        await frames(page);
        await page.mouse.move(startX, startY);
        await page.mouse.down();
        await page.keyboard.down('Shift');
        await page.mouse.move(startX, box.y + 16 + (1 - (2 - 1.16) / 7.68) * ih + 3);
        await page.mouse.up();
        await page.keyboard.up('Shift');
        config = await page.evaluate(() => window.getBezierConfig());
        assert.ok(Math.abs(config.c1y - (mode === 'scale' ? 2 : 0)) > 0.001, 'Shift bypasses snap');
        await page.mouse.dblclick(box.x + 20, box.y + 16);
        const dialog = page.getByRole('dialog');
        await dialog.waitFor();
        await dialog.getByRole('spinbutton').fill('20');
        await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
        assert.equal(await dialog.count(), 0);
        assert.equal(await page.locator('#status').innerText(), 'Y upper limit updated');
        await page.mouse.dblclick(box.x + 20, box.y + 16);
        await page.keyboard.press('Escape');
        assert.equal(await dialog.count(), 0);
        const beforeRange = await page.locator('#chart').screenshot();
        await page.mouse.move(box.x + box.width / 2, box.y + 16);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width / 2, box.y + 56);
        await page.mouse.up();
        await frames(page);
        assert.notDeepEqual(await page.locator('#chart').screenshot(), beforeRange, 'range drag repaints');
        await page.evaluate(() => window.postMessage({ type: 'cb-bezier-init', payload: { c1z: 13 } }, location.origin));
        await page.waitForFunction(() => window.getBezierConfig().c1z === 13);
        await page.evaluate(() => window.dispatchEvent(new MessageEvent('message', {
          origin: 'https://untrusted.invalid', source: window,
          data: { type: 'cb-bezier-init', payload: { c1z: 99 } }
        })));
        assert.equal(await page.evaluate(() => window.getBezierConfig().c1z), 13);
        for (const viewport of [{ width: 1600, height: 1000 }, { width: 390, height: 844 }]) {
          await page.setViewportSize(viewport);
          await frames(page);
          const geometry = await page.evaluate(() => ({
            width: document.documentElement.scrollWidth, viewport: innerWidth,
            canvas: document.getElementById('chart').getBoundingClientRect().toJSON(),
            inputWidths: [...document.querySelectorAll('.numeric-input input')].map(input => input.getBoundingClientRect().width)
          }));
          assert.ok(geometry.width <= viewport.width, JSON.stringify(geometry));
          assert.ok(geometry.canvas.height > 300, JSON.stringify(geometry));
          assert.ok(geometry.inputWidths.every(width => width >= 70));
          const pixels = PNG.sync.read(await page.locator('#chart').screenshot());
          const colors = new Set();
          for (let i = 0; i < pixels.data.length; i += 16) colors.add(pixels.data.subarray(i, i + 3).join(','));
          assert.ok(colors.size > 8);
          await page.screenshot({ path: path.join(output, `${mode}-${theme}-${viewport.width}.png`) });
        }
        await page.setViewportSize({ width: 1600, height: 1000 });
        console.log(`PASS ${mode} ${theme}: API, vectors, drag/snap/Shift, range dialog, range drag, message boundary, desktop/mobile pixels`);
      }
    }
    // Mount the SFC directly as a portable child, exercising the exposed API and disposal.
    const lifecycle = await page.evaluate(async () => {
      const { createApp, h, ref, nextTick } = await import('/node_modules/.vite/deps/vue.js');
      const { default: Editor } = await import('/src/pages/composition/CompositionBezierEditor.vue');
      const container = document.createElement('div');
      container.style.cssText = 'position:fixed;inset:0;width:700px;height:500px';
      document.body.append(container);
      const child = ref(null);
      const existing = window.getBezierConfig;
      const mounted = createApp({ render: () => h(Editor, { ref: child, parentBridge: false, query: '?min=4&max=9' }) });
      mounted.mount(container);
      await nextTick();
      const initial = child.value.getBezierConfig();
      child.value.setBezierConfig({ min: 7 });
      await nextTick();
      const changed = child.value.getBezierConfig();
      const untouched = existing === window.getBezierConfig;
      mounted.unmount();
      container.remove();
      // The document host unmounts its own app on pagehide.
      window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }));
      await nextTick();
      window.dispatchEvent(new Event('resize'));
      await new Promise(resolve => requestAnimationFrame(resolve));
      return { initial, changed, untouched, removed: !window.getBezierConfig && !window.setBezierConfig, canvasCount: document.querySelectorAll('canvas').length };
    });
    assert.equal(lifecycle.initial.min, 4);
    assert.equal(lifecycle.changed.min, 7);
    assert.equal(lifecycle.untouched, true);
    assert.equal(lifecycle.removed, true);
    assert.equal(lifecycle.canvasCount, 0);
    assert.deepEqual(errors, []);
    console.log('PASS portable exposed API and host unmount cleanup; no browser errors');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
