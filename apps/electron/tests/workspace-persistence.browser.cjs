const { _electron } = require('C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const assert = require('node:assert/strict');
const { resetWorkspace } = require('../../web/tests/workspace-reset-helpers.cjs');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const cases = [
  ['generator', '/generator'],
  ['composition', '/editors/composition_builder.html'],
  ['pointsbuilder', '/editors/pointsbuilder.html'],
  ['composition-pointsbuilder', '/editors/composition_pointsbuilder.html'],
];
const listTab = (page, editor) => page.locator('.dv-tab')
  .filter({ hasText: editor === 'composition' ? /^构建列表$/ : /^对象$/ }).first();
const merged = (page, editor) => listTab(page, editor).evaluate(node => {
  const preview = [...document.querySelectorAll('.dv-tab')].find(tab => tab.textContent === '3D 视口');
  return node.closest('.dv-groupview') === preview?.closest('.dv-groupview');
});

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'coo-workspace-persistence-'));
  const temp = path.join(profile, 'build-temp');
  fs.mkdirSync(temp);
  const env = {
    ...process.env,
    TEMP: temp,
    TMP: temp,
    COO_PARTICLES_PYTHON: process.env.COO_PARTICLES_PYTHON || 'python',
    COO_PARTICLES_NODE: process.execPath,
    COO_PARTICLES_CLIENT_DATA_DIR: path.join(profile, 'projects'),
    COO_WINDOW_TEST_DIR: profile,
  };
  delete env.COO_PARTICLES_PORT;
  delete env.COO_PARTICLES_SKIP_BUILD;
  delete env.COO_PARTICLES_REBUILD;
  let app;
  const errors = [];
  const launch = async () => {
    app = await _electron.launch({
      executablePath: require('electron'),
      args: [
        process.env.COO_TEST_PRODUCTION
          ? path.resolve(__dirname, '..')
          : path.resolve(__dirname, 'fixtures/workspace-persistence-app.cjs'),
        `--user-data-dir=${profile}`,
      ],
      env, timeout: 90000,
    });
    if (process.env.COO_TEST_PRODUCTION) {
      app.process().stdout.on('data', data => process.stdout.write(data));
      app.process().stderr.on('data', data => process.stderr.write(data));
    }
    const page = await app.firstWindow();
    assert.equal(path.resolve(await app.evaluate(({ app }) => app.getPath('userData'))), path.resolve(profile));
    page.on('pageerror', error => errors.push(error.message));
    await page.waitForURL('**/workbench', { timeout: 90000 });
    return page;
  };
  const visit = async (page, origin, route) => {
    await page.goto(new URL(route, origin).href);
    await page.locator('.coo-docking-workspace').waitFor();
    if (route.startsWith('/editors/')) {
      await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
    }
  };
  try {
    let page = await launch();
    const firstOrigin = new URL(page.url()).origin;
    for (const [editor, route] of cases) {
      await visit(page, firstOrigin, route);
      const source = listTab(page, editor);
      const target = page.locator('.dv-tab').filter({ hasText: /^3D 视口$/ }).first();
      await source.dragTo(target, { targetPosition: { x: 30, y: 15 } });
      assert.equal(await merged(page, editor), true, `${editor}: merge changes the layout`);
      // Navigation must flush the pending debounce instead of cancelling the edit.
      await page.reload();
      await page.locator('.coo-docking-workspace').waitFor();
      assert.equal(await merged(page, editor), true, `${editor}: immediate reload retains layout`);
      const stored = await page.evaluate(key => window.cooParticlesShell.readPreferences(key),
        `coo-docking-workspace-v2:${editor}`);
      assert.equal(stored.ok, true);
      assert.ok(stored.value?.grid && stored.value?.panels);
    }
    await app.close();
    app = null;
    page = await launch();
    const secondOrigin = new URL(page.url()).origin;
    assert.notEqual(secondOrigin, firstOrigin, 'relaunch allocates a new backend origin');
    for (const [editor, route] of cases) {
      await visit(page, secondOrigin, route);
      assert.equal(await merged(page, editor), true, `${editor}: fresh-origin restart restores layout`);
    }
    await resetWorkspace(page, { desktop: true });
    await page.reload();
    await page.locator('.coo-docking-workspace').waitFor();
    assert.equal(await merged(page), false, 'explicit reset persists too');
    await visit(page, secondOrigin, '/generator');
    await resetWorkspace(page, { desktop: true });
    const positions = [];
    for (const [index, title] of ['对象', '编辑区'].entries()) {
      const group = page.locator('.dv-groupview').filter({
        has: page.locator('.dv-tab').filter({ hasText: new RegExp(`^${title}$`) }),
      }).first();
      const [childPage] = await Promise.all([
        app.waitForEvent('window'),
        group.getByRole('button', { name: '浮动面板', exact: true }).click(),
      ]);
      childPage.on('pageerror', error => errors.push(error.message));
      await childPage.locator('.coo-dock-popout-root .coo-docked-content').first().waitFor();
      const bounds = await app.evaluate(({ BrowserWindow, screen }, { index, title }) => {
        const child = BrowserWindow.getAllWindows().find(win => win.getParentWindow() && win.getTitle().startsWith(title));
        const displays = screen.getAllDisplays();
        const area = (displays[1] || displays[0]).workArea;
        child.setBounds({
          x: area.x + 40 + index * 480, y: area.y + 60 + index * 40, width: 450, height: 600,
        });
        return child.getBounds();
      }, { index, title });
      positions.push(bounds);
    }
    await page.waitForTimeout(1200);
    positions.splice(0, positions.length, ...await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().filter(win => win.getParentWindow()).map(win => win.getBounds())));
    await page.waitForFunction(async () => {
      const result = await window.cooParticlesShell.readPreferences('coo-docking-workspace-v2:generator');
      return result.value?.popoutGroups?.length === 2;
    });
    // Quit with both children still open. Closing them individually means dock-back.
    await app.close();
    app = null;
    page = await launch();
    const thirdOrigin = new URL(page.url()).origin;
    assert.notEqual(thirdOrigin, secondOrigin);
    await visit(page, thirdOrigin, '/generator');
    await page.waitForFunction(() => {
      const result = JSON.parse(localStorage.getItem('coo-docking-workspace-v2:generator'));
      return result?.popoutGroups?.length === 2 && !result?.floatingGroups?.length;
    });
    const children = app.windows().filter(child => child !== page);
    assert.equal(children.length, 2, 'all native children restore without dragging or clicking');
    for (const child of children) {
      await child.locator('.coo-dock-popout-root .coo-docked-content').first().waitFor();
    }
    await page.waitForTimeout(800);
    const restoredBounds = await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().filter(win => win.getParentWindow()).map(win => win.getBounds()));
    for (const position of positions) {
      assert.ok(restoredBounds.some(bounds =>
        ['x', 'y', 'width', 'height'].every(key => Math.abs(bounds[key] - position[key]) <= 2)),
      JSON.stringify({ position, restoredBounds }));
    }
    await children[0].getByRole('button', { name: '停靠回主窗口', exact: true }).click();
    await page.waitForFunction(async () => {
      const result = await window.cooParticlesShell.readPreferences('coo-docking-workspace-v2:generator');
      return result.value?.popoutGroups?.length === 1;
    });
    assert.deepEqual(errors, []);
    console.log('PASS desktop: layouts, two native popouts and their screen bounds survive a fresh-origin restart without dragging; explicit dock-back persists.');
  } finally {
    if (app) await app.close();
    assert.equal(path.dirname(path.resolve(profile)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(profile).startsWith('coo-workspace-persistence-'));
    fs.rmSync(profile, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
