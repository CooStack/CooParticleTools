const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const runtimeRequire = createRequire(path.join(process.env.COO_BROWSER_MODULES
  || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', '_audit.cjs'));
const { chromium } = runtimeRequire('playwright');
const output = path.resolve('test-results/application-islands');
const base = process.env.COO_TEST_URL || 'http://127.0.0.1:5175';

(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  fs.mkdirSync(output, { recursive: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
    await context.addInitScript(() => localStorage.setItem('coo-particles:app-theme', 'glass-dark-blue'));
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const shot = async name => page.screenshot({ path: path.join(output, `subview-${name}.png`), fullPage: true });
    const round = async locator => {
      const data = await locator.evaluateAll(els => els.filter(el => el.getClientRects().length).map(el => ({
        class: el.className, radius: parseFloat(getComputedStyle(el).borderTopLeftRadius)
      })));
      assert.ok(data.length);
      assert.ok(data.every(el => el.radius >= 8), JSON.stringify(data));
    };
    await page.goto(`${base}/generator`);
    await page.locator('.generator-canvas canvas').waitFor();
    await page.getByRole('button', { name: '暂停', exact: true }).click();
    for (const name of ['发射', '形状', '运动', '外观', '生命周期', '高级']) {
      await page.getByRole('navigation', { name: '发射器属性分类' }).getByRole('button', { name, exact: true }).click();
      await round(page.locator('.generator-right .editor-section'));
      await shot(`emitter-${name}`);
    }
    for (const name of ['CPU 粒子处理力', 'GPU 粒子处理力', '死亡行为', '资源声明', 'CParticle 掩码', '每 Tick', '项目与变量']) {
      await page.getByRole('navigation', { name: '功能' }).getByRole('button', { name, exact: true }).click();
      await shot(`emitter-${name}`);
    }
    await page.locator('.view-switch').getByRole('button', { name: '路径', exact: true }).click();
    for (const name of ['路径', '运动', '锚点', '预设']) {
      await page.getByRole('navigation', { name: '路径属性上下文' }).getByRole('button', { name, exact: true }).click();
      await round(page.locator('.path-inspector .collapsible-card'));
      await shot(`path-${name}`);
    }
    await page.getByRole('button', { name: '设置', exact: true }).click();
    await round(page.locator('.generator-settings-modal'));
    await shot('emitter-settings');
    await page.locator('.generator-settings-close').click();

    for (const route of ['pointsbuilder', 'composition', 'shader-builder']) {
      await page.goto(`${base}/${route}`);
      await page.waitForFunction(() => document.querySelector('iframe')?.contentDocument?.querySelector('#threeHost canvas'));
      const frame = page.frames().find(frame => frame !== page.mainFrame());
      if (route === 'pointsbuilder') {
        for (const id of ['btnRightParamsTab', 'btnRightPresetsTab', 'btnRightInstancesTab', 'btnRightKotlinTab']) {
          await frame.locator(`#${id}`).click();
          await shot(`${route}-${id}`);
        }
      } else if (route === 'composition') {
        for (const id of ['btnProjectEditorTab', 'btnCardEditorTab', 'btnPageCode', 'btnPageEditor']) {
          await frame.locator(`#${id}`).click();
          await shot(`${route}-${id}`);
        }
      } else {
        await frame.locator('#btnPagePost').click();
        assert.equal(await frame.locator('body').getAttribute('data-workspace-page'), 'post');
        assert.ok(await frame.locator('.layout').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length === 1));
        await shot('shader-post');
        await frame.locator('#btnPageModel').click();
      }
      await frame.locator(route === 'pointsbuilder' ? '#btnHotkeys' : '#btnSettings').click();
      await frame.locator('#settingsModal').waitFor({ state: 'visible' });
      await round(frame.locator('#settingsModal'));
      for (const width of [1600, 390]) {
        await page.setViewportSize({ width, height: 1000 });
        await shot(`${route}-settings-${width}`);
        const r = await frame.locator('#settingsModal').boundingBox();
        assert.ok(r.x >= 0 && r.x + r.width <= width + 1, `${route}: settings outside viewport`);
      }
      await frame.locator('#btnCloseSettings').click();
      await page.setViewportSize({ width: 1600, height: 1000 });
    }

    await page.goto(`${base}/workbench`);
    await page.getByRole('button', { name: '新建项目', exact: true }).click();
    await round(page.locator('.create-dialog'));
    await shot('workbench-create');
    await page.locator('.dialog-close').click();
    await page.getByRole('button', { name: '首选项', exact: true }).click();
    await round(page.locator('.app-preferences-modal'));
    await shot('preferences');
    assert.deepEqual(errors, []);
    console.log('PASS: emitter categories/functions, path contexts, PointsBuilder tabs, Composition project/card/code, Shader post layout, settings dialogs and app preferences in glass theme.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
