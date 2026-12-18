const assert = require('node:assert/strict');
const { mkdir } = require('node:fs/promises');
const { join } = require('node:path');
const { createRequire } = require('node:module');
const runtime = createRequire(`${process.env.COO_BROWSER_MODULES || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'}/_test.cjs`);
const { chromium } = runtime('playwright');
const { PNG } = runtime('pngjs');
const base = process.env.COO_TEST_URL || 'http://127.0.0.1:7618';
const output = process.env.COO_TEST_SCREENSHOTS || 'test-results/composition-workstation';

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist'] });
  await mkdir(output, { recursive: true });
  try {
    for (const { width, height } of [{ width: 1600, height: 950 }, { width: 390, height: 844 }]) {
      const page = await browser.newPage({ viewport: { width, height } });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(`${base}/editors/composition_builder.html?__perfDebug=1`);
      await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
      const tree = page.locator('#compositionLayersRoot');
      const viewer = page.locator('#viewerWrap');
      const canvas = viewer.locator('canvas');
      const inspector = page.locator('#cardsRoot');
      const listTab = page.locator('.dv-tab').filter({ hasText: /^构建列表$/ });
      const settingsTab = page.locator('.dv-tab').filter({ hasText: /^项目设置$/ });
      const project = page.locator('#projectSection');
      await listTab.waitFor();
      const [t, v] = await Promise.all([tree.boundingBox(), viewer.boundingBox()]);
      if (width > 760) {
        const i = await inspector.boundingBox();
        assert.ok(t.x + t.width <= v.x && v.x + v.width <= i.x, 'tree, viewport, inspector are separate columns');
        assert.ok(v.width > i.width && v.width > t.width, 'viewport receives the most width');
      } else {
        assert.ok(v.y + v.height <= t.y && Math.abs(v.width - t.width) < 10, 'narrow screens stack the viewport above the editors');
      }
      const primary = tree.locator('.composition-tree-row.is-primary-card');
      assert.equal(await tree.locator('.composition-tree-row').count(), 1, 'root and the first card share one row');
      assert.equal(await primary.locator('.tree-node-name').textContent(), 'NewComposition');
      assert.equal(await primary.getByText('卡片 1', { exact: true }).count(), 0);
      await primary.getByRole('button', { name: /主卡片/ }).click();
      assert.equal(await inspector.getByRole('textbox', { name: '卡片名称' }).inputValue(), '卡片 1');
      if (width < 760) await listTab.click();
      const pixels = PNG.sync.read(await canvas.screenshot());
      const colors = new Set();
      for (let i = 0; i < pixels.data.length; i += 16) colors.add(pixels.data.subarray(i, i + 3).join(','));
      assert.ok(colors.size > 10, 'viewport has rendered scene pixels');
      const pause = viewer.getByRole('button', { name: '暂停', exact: true });
      await pause.click();
      await viewer.getByRole('button', { name: '继续', exact: true }).click();
      await tree.getByRole('button', { name: '添加合成', exact: true }).click();
      await inspector.waitFor();
      if (width < 760) await listTab.click();
      await tree.locator('.composition-tree-row.selected').getByRole('button', { name: '添加子卡片' }).click();
      await page.getByRole('menuitem', { name: '粒子', exact: true }).click();
      await inspector.locator('[data-tree-node-field="name"]').waitFor();
      if (width < 760) await listTab.click();
      await tree.locator('[data-tree-action="project"]').click();
      await project.waitFor();
      assert.ok(await settingsTab.evaluate(node => node.classList.contains('dv-active-tab')));
      if (width < 760) await listTab.click();
      await tree.getByRole('button', { name: '添加粒子', exact: true }).click();
      await inspector.locator('[data-card-field="singleEffectClass"]').waitFor({ state: 'attached' });
      const properties = await inspector.locator('.inspector-panel').boundingBox();
      const effects = await inspector.locator('.effect-stack-panel').boundingBox();
      assert.ok(properties.y + properties.height <= effects.y, 'properties and effects follow a single vertical flow');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.screenshot({ path: join(output, `${width}.png`) });
      assert.deepEqual(errors, []);
      await page.close();
    }
    console.log('PASS: workstation geometry, nonblank canvas, playback, tree creation, inspector routing and responsive widths');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
