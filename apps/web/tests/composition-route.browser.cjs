const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const runtime = createRequire(`${process.env.COO_BROWSER_MODULES || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'}/_test.cjs`);
const { chromium } = runtime('playwright');
const { PNG } = runtime('pngjs');
const base = process.env.COO_TEST_URL || 'http://127.0.0.1:7601';

(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 2048, height: 1152 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => dialog.accept());
    await page.goto(base);
    await page.evaluate(async () => {
      const { createCompositionProject, createCompositionCard } = await import('/src/modules/composition/editor/model.ts');
      const payload = createCompositionProject({ projectName: 'RouteRegression' });
      payload.cards = [createCompositionCard(0)];
      payload.cards[0].name = 'PreservedCard';
      localStorage.setItem('blogs_local_projects_v1', JSON.stringify([{
        id: 'route-regression', tool: 'composition', name: 'RouteRegression', payload,
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
      }]));
    });
    await page.reload();
    await page.locator('.project-open').filter({ hasText: 'RouteRegression' }).click();
    const ready = async () => {
      await page.waitForSelector('.editor-page-frame');
      await page.waitForFunction(() => document.querySelector('.editor-page-frame')?.contentDocument?.documentElement.dataset.editorReady === 'true');
      const frame = await page.locator('.editor-page-frame').elementHandle().then(el => el.contentFrame());
      await frame.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
      return frame;
    };
    let frame = await ready();
    await frame.getByText('PreservedCard', { exact: true }).first().waitFor();
    fs.mkdirSync('test-results/composition-route', { recursive: true });
    for (const size of [{ width: 2048, height: 1152 }, { width: 1440, height: 900 }]) {
      await page.setViewportSize(size);
      await frame.waitForTimeout(300);
      const boxes = await frame.evaluate(() => {
        const rect = selector => {
          const r = document.querySelector(selector).getBoundingClientRect();
          return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
        };
        return { preview: rect('#viewerWrap'), inspector: rect('#compositionInspector'), width: innerWidth, height: innerHeight };
      });
      assert.ok(boxes.inspector.x >= boxes.preview.right, JSON.stringify(boxes));
      assert.ok(Math.abs(boxes.preview.y - boxes.inspector.y) < 3, JSON.stringify(boxes));
      assert.ok(boxes.preview.h > size.height * 0.7, JSON.stringify(boxes));
      assert.ok(boxes.inspector.right <= boxes.width + 1, JSON.stringify(boxes));
      await page.screenshot({ path: `test-results/composition-route/${size.width}.png` });
    }
    const image = PNG.sync.read(await frame.locator('#threeHost canvas').screenshot());
    const colors = new Set();
    for (let i = 0; i < image.data.length; i += 16) colors.add(image.data.subarray(i, i + 3).join(','));
    assert.ok(colors.size > 10, 'Preview canvas must not be blank');
    await frame.locator('[data-tree-action="add-root-particle"]').click();
    await frame.locator('#btnProjectEditorTab').click();
    const name = frame.locator('[data-pf="projectName"]').first();
    await name.fill('RouteEdited');
    await name.press('Tab');
    await frame.locator('a[data-spa-route="workbench"]').click();
    await page.locator('.project-open').filter({ hasText: 'RouteEdited' }).waitFor();
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('blogs_local_projects_v1'))[0]);
    assert.equal(saved.payload.cards.length, 2);
    assert.equal(saved.payload.cards[0].name, 'PreservedCard');
    await page.locator('.project-open').filter({ hasText: 'RouteEdited' }).click();
    frame = await ready();
    await frame.locator('#btnProjectEditorTab').click();
    assert.equal(await frame.locator('[data-pf="projectName"]').first().inputValue(), 'RouteEdited');
    await frame.locator('[data-tree-action="add-root-particle"]').click();
    await frame.locator('a[data-spa-route="workbench"]').click();
    await page.locator('.project-open').waitFor();
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('blogs_local_projects_v1'))[0].payload.cards.length), 3);
    const beforeFailure = await page.evaluate(() => localStorage.getItem('blogs_local_projects_v1'));
    await page.goto(`${base}/composition?projectId=does-not-exist`);
    await page.locator('.project-open').waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem('blogs_local_projects_v1')), beforeFailure);
    await page.route('**/composition.entry.ts', route => route.abort());
    await page.locator('.project-open').filter({ hasText: 'RouteEdited' }).click();
    await page.waitForFunction(() => document.querySelector('.editor-page-frame')?.contentDocument?.documentElement.dataset.editorReady === 'error');
    await page.waitForTimeout(800);
    assert.equal(await page.evaluate(() => localStorage.getItem('blogs_local_projects_v1')), beforeFailure);
    await page.goto(base);
    await page.unroute('**/composition.entry.ts');
    assert.deepEqual(errors, []);
    console.log('PASS: actual SPA route, desktop layout, canvas, UI edits, save, reopen, edits after remount, missing project and failed initialization preserve saved data');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
