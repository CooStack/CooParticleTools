const { _electron } = require('C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const assert = require('node:assert/strict');
const { resetWorkspace } = require('../../web/tests/workspace-reset-helpers.cjs');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'coo-desktop-startup-'));
  const env = {
    ...process.env,
    COO_PARTICLES_PYTHON: process.env.COO_PARTICLES_PYTHON || 'python',
    COO_PARTICLES_NODE: process.execPath,
    COO_PARTICLES_CLIENT_DATA_DIR: path.join(profile, 'projects'),
  };
  delete env.COO_PARTICLES_REBUILD;
  delete env.COO_PARTICLES_SKIP_BUILD;
  delete env.COO_PARTICLES_PORT;
  const app = await _electron.launch({
    executablePath: require('electron'),
    args: [path.resolve(__dirname, '..'), `--user-data-dir=${profile}`],
    env,
    timeout: 60000,
  });
  try {
    assert.equal(path.resolve(await app.evaluate(({ app }) => app.getPath('userData'))), path.resolve(profile));
    const page = await app.firstWindow();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.waitForURL('**/project-workspace');
    await page.waitForLoadState('networkidle');
    await page.goto(new URL('/generator', page.url()).href);
    await page.locator('.coo-docking-workspace').waitFor();
    assert.equal(await page.locator('script[src*="/src/"]').count(), 0, 'uses built frontend, not the Vite dev server');
    const info = await page.evaluate(() => window.cooParticlesShell.getBackendInfo());
    assert.ok(info?.url?.startsWith('http://127.0.0.1:'));
    const group = page.locator('.dv-groupview').filter({ has: page.locator('.dv-tab').filter({ hasText: /^对象$/ }) }).first();
    const [popup] = await Promise.all([
      app.waitForEvent('window'),
      group.getByRole('button', { name: '浮动面板', exact: true }).click(),
    ]);
    popup.on('pageerror', error => errors.push(error.message));
    await popup.locator('.coo-dock-popout-root .coo-docked-content').waitFor();
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 2);
    await popup.getByRole('button', { name: '停靠回主窗口', exact: true }).click();
    await group.waitFor();
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].setBounds({ x: 360, y: 60, width: 1200, height: 800 });
    });
    await resetWorkspace(page, { desktop: true });
    await page.waitForTimeout(250);
    await page.evaluate(() => {
      const key = 'coo-docking-workspace-v2:generator';
      const layout = JSON.parse(localStorage.getItem(key));
      const leaf = layout.grid.root.data.find(node => node.data?.views?.includes('objects'));
      leaf.data.views = leaf.data.views.filter(id => id !== 'objects');
      if (leaf.data.activeView === 'objects') leaf.data.activeView = leaf.data.views[0];
      layout.floatingGroups = [{
        data: { id: 'legacy-floating-object', views: ['objects'], activeView: 'objects' },
        position: { left: 150, top: 80, width: 420, height: 400 },
      }];
      localStorage.setItem(key, JSON.stringify(layout));
    });
    await page.reload();
    const oldFloating = page.locator('.dv-resize-container').filter({ has: page.locator('.dv-tab').filter({ hasText: /^对象$/ }) });
    await oldFloating.waitFor();
    const header = oldFloating.locator('.dv-void-container');
    const box = await header.boundingBox();
    assert.ok(box?.width > 20, JSON.stringify(box));
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 300, y + 10, { steps: 20 });
    const [dragged] = await Promise.all([
      app.waitForEvent('window'),
      page.mouse.up(),
    ]);
    await dragged.locator('.coo-dock-popout-root .coo-docked-content').waitFor();
    assert.equal(await app.evaluate(({ BrowserWindow }) => {
      const child = BrowserWindow.getAllWindows().find(window => window.getParentWindow());
      return child.getBounds().x < child.getParentWindow().getBounds().x;
    }), true, 'dragging the old floating header past the edge creates a native window outside its parent');
    const folder = path.resolve(__dirname, '../../../test-results/workspace-popout');
    fs.mkdirSync(folder, { recursive: true });
    await dragged.screenshot({ path: path.join(folder, 'desktop-dragged-outside.png') });
    await dragged.getByRole('button', { name: '停靠回主窗口', exact: true }).click();
    assert.deepEqual(errors, []);
    await page.screenshot({ path: path.join(folder, 'desktop-production-startup.png') });
    console.log('PASS real desktop startup: native float action, old floating header dragged outside parent, preserved content and dock-back.');
  } finally {
    await app.close();
    assert.equal(path.dirname(path.resolve(profile)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(profile).startsWith('coo-desktop-startup-'));
    fs.rmSync(profile, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
