import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const runtime = createRequire(`${process.env.COO_BROWSER_MODULES || `${homedir()}/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules`}/display.cjs`);
const server = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
let browser;
try {
  await server.listen();
  browser = await runtime('playwright').chromium.launch({ channel: 'msedge', args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  const errors = [], dialogs = [];
  page.setDefaultTimeout(6000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', dialog => { dialogs.push(dialog.message()); return dialog.accept(); });
  const button = name => page.getByRole('button', { name, exact: true });
  const pick = text => page.locator('.display-tree-pick').filter({ has: page.getByText(text, { exact: true }) });
  async function add(parent, kind) {
    await button(`添加到${parent ? ` ${parent}` : '场景根'}`).click();
    await page.getByRole('menuitem', { name: `添加${kind}`, exact: true }).click();
  }
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/display`);
  await add('', '组');
  await add('组 1', '挂点');
  await add('挂点 2', '物品');
  const item = pick('物品 3');
  assert.equal(await item.getAttribute('title'), '场景根 / 组 1 / 挂点 2 / 物品 3');
  await item.press('Delete');
  await item.waitFor({ state: 'detached' });
  assert.equal(await page.locator('.display-tree :focus').count(), 1);
  await page.keyboard.press('Control+z');
  await item.click();
  await button('创建排列').click();
  await button('展开 物品 3').click();
  const fourth = pick('第 4 个');
  await fourth.click();
  const resource = page.getByLabel('资源 ID', { exact: true });
  assert.equal(await resource.inputValue(), 'minecraft:diamond_sword');
  await resource.fill('minecraft:netherite_sword');
  await resource.press('Tab');
  await pick('第 5 个').click();
  assert.equal(await resource.inputValue(), 'minecraft:diamond_sword');
  await fourth.click();
  assert.equal(await resource.inputValue(), 'minecraft:netherite_sword');
  await page.keyboard.press('Delete');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Delete');
  assert.equal(dialogs.length, 1);
  assert.equal(await page.locator('.display-tree-pick[data-id*="#"]').count(), 24);
  await button('＋ 新建动作').click();
  await page.getByTitle('旋转关键帧', { exact: true }).click();
  assert.equal(await page.locator('.diamond').count(), 1);
  await pick('组 1').click();
  assert.equal(await page.locator('.diamond').count(), 0);
  assert.equal(await page.getByRole('button', { name: /[◇◆] (资源|方块状态)/ }).count(), 0);
  assert.equal(await page.locator('[data-field=modelRotation]').count(), 0);
  await fourth.click();
  assert.equal(await page.locator('.diamond').count(), 1);
  assert.deepEqual(errors, []);
  console.log('Display tree browser passed');
} finally {
  await browser?.close();
  await server.close();
}
