const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { join } = require('node:path');
const runtimeRequire = createRequire(join(process.env.COO_BROWSER_MODULES
  || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', '_emitter.cjs'));
const { chromium } = runtimeRequire('playwright');
const base = process.env.COO_TEST_URL || 'http://127.0.0.1:7617';
const key = 'coo-docking-workspace-v2:generator';

function workspace(page, name) {
  return page.getByRole('navigation', { name: '发射器工作区', exact: true }).getByRole('button', { name, exact: true });
}

async function checkObjectSpacing(page, screenshotName) {
  const objects = page.locator('.emitter-objects');
  const geometry = await objects.evaluate(element => {
    const box = node => node.getBoundingClientRect();
    const header = box(element.querySelector('.emitter-objects-header'));
    const title = box(element.querySelector('h2'));
    const counter = box(element.querySelector('.generator-browser-count'));
    const card = box(element.querySelector('.emitter-list-card.selected'));
    const actions = element.querySelector('.row-actions');
    const buttons = [...actions.querySelectorAll('button')].map(box);
    return {
      headerInset: title.left - header.left,
      titleGap: counter.left - title.right,
      cardGap: card.top - header.bottom,
      actionGap: buttons[1].left - buttons[0].right,
      actionInset: card.right - buttons.at(-1).right,
    };
  });
  for (const [name, spacing] of Object.entries(geometry)) {
    assert.ok(spacing >= 5, `${name} needs room, got ${spacing}px`);
  }
  if (process.env.COO_EMITTER_SCREENSHOTS) {
    await objects.screenshot({ path: join(process.env.COO_EMITTER_SCREENSHOTS, screenshotName) });
    await page.evaluate(() => window.scrollTo(0, 0));
  }
}

async function checkScene(page, screenshotName) {
  const canvas = page.locator('.generator-preview canvas.preview-canvas');
  const box = await canvas.boundingBox();
  assert.ok(box?.width >= 300 && box.height >= 270, JSON.stringify(box));
  await page.waitForFunction(() => Number(document.querySelector('[data-stat="particles"]')?.textContent.match(/\d+/)?.[0]) > 0);
  const screenshot = await canvas.screenshot({ timeout: 7000 });
  const colors = await page.evaluate(async data => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 48;
    const context = canvas.getContext('2d');
    context.drawImage(image, image.width * 0.1, image.height * 0.22, image.width * 0.8, image.height * 0.55, 0, 0, 48, 48);
    const pixels = context.getImageData(0, 0, 48, 48).data;
    const colors = new Set();
    for (let i = 0; i < pixels.length; i += 4) colors.add(pixels.slice(i, i + 3).join(','));
    return colors.size;
  }, screenshot.toString('base64'));
  assert.ok(colors > 12, `Expected rendered scene, got ${colors} colors`);
  if (process.env.COO_EMITTER_SCREENSHOTS) await page.screenshot({ path: join(process.env.COO_EMITTER_SCREENSHOTS, screenshotName) });
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
  try {
    const desktop = await browser.newPage({ viewport: { width: 1440, height: 940 } });
    const errors = [];
    desktop.on('pageerror', error => errors.push(error.message));
    await desktop.goto(`${base}/workbench`);
    await desktop.getByRole('link', { name: '发射器工作台', exact: true }).click();
    await workspace(desktop, '发射器列表').waitFor();
    assert.equal(await desktop.locator('.dv-tab:visible').count(), 3);
    assert.equal(await desktop.locator('.inspector-categories button').count(), 6);
    assert.equal(await workspace(desktop, '发射器列表').getAttribute('aria-current'), 'true');
    await checkObjectSpacing(desktop, 'emitter-objects-desktop.png');
    await checkScene(desktop, 'emitter-workbench-desktop.png');
    const dock = desktop.locator('.generator-right .dock-content');
    await dock.getByRole('button', { name: '外观', exact: true }).click();
    await dock.getByRole('button', { name: '预览 Effect', exact: true }).waitFor();
    await dock.getByRole('button', { name: '形状', exact: true }).click();
    assert.equal(await dock.getByRole('button', { name: '预览 Effect', exact: true }).count(), 0);

    await desktop.getByRole('button', { name: '增加发射器', exact: true }).click();
    assert.equal(await desktop.locator('.emitter-list-card').count(), 2);
    await workspace(desktop, '路径与运动').click();
    const path = desktop.locator('.path-inspector');
    await path.getByLabel('启用路径', { exact: true }).check();
    await desktop.getByRole('button', { name: '发射器运动预览', exact: true }).click();
    await desktop.getByRole('button', { name: '粒子路径', exact: true }).click();
    assert.equal(await path.getByLabel('启用路径', { exact: true }).isChecked(), true);
    await workspace(desktop, 'GPU 粒子处理力').click();
    assert.equal(await desktop.locator('.path-command-panel-disabled').evaluate(node => node.inert), true);
    for (const name of ['CPU 粒子处理力', '死亡与重生', '每 Tick 行为', '项目与变量', 'Force 资源', 'CParticle 标记与掩码']) {
      await workspace(desktop, name).click();
      assert.equal(await workspace(desktop, name).getAttribute('aria-current'), 'true');
      await desktop.locator('.dv-tab:visible').getByText(name, { exact: true }).waitFor();
    }
    await desktop.getByRole('button', { name: 'Kotlin', exact: true }).click();
    await desktop.getByRole('button', { name: '保存代码', exact: true }).waitFor();
    assert.match(await desktop.locator('.kotlin-output').innerText(), /class /);
    await desktop.getByRole('button', { name: '编辑', exact: true }).click();
    await workspace(desktop, 'CParticle 标记与掩码').waitFor();
    assert.deepEqual(errors, []);
    await desktop.close();

    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    await mobile.goto(`${base}/generator`);
    await workspace(mobile, '发射器列表').waitFor();
    const panels = mobile.getByRole('navigation', { name: '工作台面板', exact: true });
    assert.equal(await panels.getByRole('button', { name: '浏览', exact: true }).getAttribute('aria-pressed'), 'true');
    await checkObjectSpacing(mobile, 'emitter-objects-mobile.png');
    await workspace(mobile, '路径与运动').click();
    await mobile.locator('.path-inspector:visible').waitFor();
    assert.equal(await panels.getByRole('button', { name: '检查器', exact: true }).getAttribute('aria-pressed'), 'true');
    await panels.getByRole('button', { name: '预览', exact: true }).click();
    await checkScene(mobile, 'emitter-workbench-mobile.png');
    assert.ok((await mobile.locator('.generator-topbar').boundingBox()).y >= 0);
    const playback = await mobile.getByRole('group', { name: '预览时间条', exact: true }).boundingBox();
    assert.ok(playback.y + playback.height <= 844, 'Playback needs to fit without scrolling the whole workbench');
    const pause = mobile.getByRole('button', { name: '暂停', exact: true });
    await pause.click();
    const tick = mobile.locator('[data-stat="tick"]');
    const before = Number((await tick.innerText()).replace('Tick ', ''));
    await mobile.getByRole('button', { name: '单步前进', exact: true }).click();
    assert.equal(await tick.innerText(), `Tick ${before + 1}`);
    assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth), 390);
    await mobile.close();

    const migrated = await browser.newPage({ viewport: { width: 1440, height: 940 } });
    await migrated.addInitScript(({ key }) => {
      const panel = id => ({ id, contentComponent: id, title: id });
      const leaf = (id, views, size) => ({ type: 'leaf', data: { id, views, activeView: views.at(-1) }, size });
      localStorage.setItem(key, JSON.stringify({
        grid: { orientation: 'HORIZONTAL', width: 1416, height: 840, root: { type: 'branch', data: [
          leaf('1', ['objects', 'left-death'], 330),
          leaf('2', ['preview'], 690),
          leaf('3', ['inspector', 'emitter-motion'], 396),
        ] } }, activeGroup: '1',
        panels: Object.fromEntries(['objects', 'left-death', 'preview', 'inspector', 'emitter-motion'].map(id => [id, panel(id)])),
      }));
    }, { key });
    await migrated.goto(`${base}/generator`);
    await workspace(migrated, '发射器列表').waitFor();
    assert.equal(await migrated.locator('.dv-tab:visible').count(), 3);
    assert.ok((await migrated.locator('.coo-dock-content.generator-left').boundingBox()).width > 300);
    console.log('PASS Emitter entry, desktop and mobile layouts, preview playback, workflows and dock migration');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
