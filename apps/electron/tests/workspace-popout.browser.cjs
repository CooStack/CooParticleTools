const { _electron } = require('C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

(async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'coo-popout-'));
  const app = await _electron.launch({
    executablePath: require('electron'),
    args: [path.resolve(__dirname, 'fixtures/workspace-popout-app.cjs')],
    env: { ...process.env, COO_WINDOW_TEST_DIR: userData },
  });
  try {
    const page = await app.firstWindow();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.locator('.dv-tab').first().waitFor();
    const group = page.locator('.dv-groupview').filter({ has: page.locator('.dv-tab').filter({ hasText: /^编辑区$/ }) }).first();
    await page.locator('.coo-dock-content.generator-right .numeric-input__field:visible').first().evaluate(node => { window.__numeric = node; });
    const [popup] = await Promise.all([
      app.waitForEvent('window'),
      group.getByRole('button', { name: '浮动面板', exact: true }).click(),
    ]);
    popup.on('pageerror', error => errors.push(error.message));
    await popup.locator('.coo-dock-popout-root .numeric-input__field:visible').first().waitFor();
    assert.equal(await popup.evaluate(() => document.contains(opener.__numeric)), true);
    assert.equal(await app.evaluate(({ BrowserWindow }) => {
      const child = BrowserWindow.getAllWindows().find(win => win !== global.testWindow);
      const parent = global.testWindow;
      parent.setBounds({ x: 0, y: 0, width: 1120, height: 720 });
      child.setBounds({ x: 1150, y: 40, width: 400, height: 620 });
      return child.getParentWindow() === parent && child.getBounds().x >= parent.getBounds().width;
    }), true, 'native child can be positioned outside the main window');
    assert.equal(await popup.evaluate(() => typeof require), 'undefined');
    const input = popup.locator('.numeric-input__field:visible').first();
    await input.fill('4');
    await input.press('Tab');
    assert.equal(await input.inputValue(), '4');
    const rail = popup.locator('.numeric-input:visible .numeric-input__stepper').first();
    const box = await rail.boundingBox();
    await popup.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await popup.mouse.down();
    await popup.mouse.move(box.x + box.width / 2, box.y - 20, { steps: 8 });
    await popup.mouse.up();
    assert.notEqual(await input.inputValue(), '4', 'scrub rail remains functional in the external document');
    const value = await input.inputValue();
    const combo = popup.locator('.cp-select-trigger:visible').first();
    await combo.click();
    await popup.locator('.cp-select-panel:not([hidden])').waitFor();
    await popup.locator('.cp-select-panel:not([hidden]) .cp-select-option').last().click();
    assert.equal(await combo.getAttribute('aria-expanded'), 'false');
    await popup.screenshot({ path: path.resolve(__dirname, '../../../test-results/workspace-popout/electron-inspector.png') });
    await popup.getByRole('button', { name: '停靠回主窗口', exact: true }).click();
    await page.waitForFunction(() => document.contains(window.__numeric));
    assert.equal(await page.locator('.coo-dock-content.generator-right .numeric-input__field:visible').first().inputValue(), value);
    assert.deepEqual(errors, []);
    console.log('PASS Electron: real sandboxed native child outside parent, live Vue editing, scrubbing, shared select, dock-back retains values.');
  } finally {
    await app.close();
    assert.equal(path.dirname(path.resolve(userData)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(userData).startsWith('coo-popout-'));
    fs.rmSync(userData, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
