const { _electron } = require('C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

(async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'coo-window-controls-'));
  const app = await _electron.launch({
    executablePath: require('electron'),
    args: [path.resolve(__dirname, 'fixtures/window-controls-app.cjs')],
    env: { ...process.env, COO_WINDOW_TEST_DIR: userData }
  });
  try {
    const page = await app.firstWindow();
    await page.getByRole('button', { name: '最大化窗口', exact: true }).waitFor();
    assert.equal(await page.locator('.app-titlebar-menu-button').count(), 0, 'empty menu does not hide controls');
    await page.getByRole('button', { name: '最大化窗口', exact: true }).click();
    await page.getByRole('button', { name: '还原窗口', exact: true }).waitFor();
    assert.equal(await app.evaluate(() => global.testWindow.isMaximized()), true);
    await page.getByRole('button', { name: '还原窗口', exact: true }).click();
    await page.getByRole('button', { name: '最大化窗口', exact: true }).waitFor();
    assert.equal(await app.evaluate(() => global.testWindow.isMaximized()), false);
    const folder = path.resolve(__dirname, '../../../test-results/emitter-path');
    fs.mkdirSync(folder, { recursive: true });
    await page.screenshot({ path: path.join(folder, 'electron-window-controls.png') });
    await page.getByRole('button', { name: '最小化窗口', exact: true }).click();
    assert.equal(await app.evaluate(() => global.testWindow.isMinimized()), true);
    await app.evaluate(() => { global.testWindow.restore(); global.testWindow.showInactive(); });
    await page.getByRole('button', { name: '关闭窗口', exact: true }).click();
    assert.equal(await app.evaluate(() => global.closeRequests), 1);
    assert.equal(await app.evaluate(() => global.testWindow.isDestroyed()), false, 'close remains cancellable');
    console.log('PASS: real isolated Electron preload/IPC, frameless custom controls, maximize/restore/minimize and guarded close.');
  } finally {
    await app.evaluate(() => { global.allowClose = true; });
    await app.close();
    const target = path.resolve(userData);
    assert.equal(path.dirname(target), path.resolve(os.tmpdir()));
    assert.ok(path.basename(target).startsWith('coo-window-controls-'));
    fs.rmSync(target, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
