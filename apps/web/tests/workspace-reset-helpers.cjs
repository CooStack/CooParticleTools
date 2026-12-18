const assert = require('node:assert/strict');

async function resetWorkspace(page, { accept = true, desktop = false } = {}) {
  await page.getByRole('button', { name: '设置', exact: true }).click();
  const settings = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: '重置工作区布局' }) });
  const reset = settings.getByRole('button', { name: '重置工作区布局' });
  let message;
  if (desktop) {
    // Electron implements confirm with an OS dialog outside Playwright's page.
    await page.evaluate(accept => {
      const original = window.confirm;
      window.confirm = text => {
        window.confirm = original;
        window.testResetPrompt = text;
        return accept;
      };
    }, accept);
    await reset.click();
    message = await page.evaluate(() => window.testResetPrompt);
  } else {
    const [prompt] = await Promise.all([
      page.waitForEvent('dialog').then(async dialog => {
        await (accept ? dialog.accept() : dialog.dismiss());
        return dialog.message();
      }),
      reset.click(),
    ]);
    message = prompt;
  }
  assert.match(message, /当前自定义布局将被替换/);
  await settings.locator('.generator-settings-close, #btnCloseSettings').click();
}

module.exports = { resetWorkspace };
