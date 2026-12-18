import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { evaluateScene } from '../src/modules/display/scene.ts';
import { encodeDisplayFrame } from '../src/modules/display/kotlin.ts';

const runtime = createRequire(`${process.env.COO_BROWSER_MODULES || `${homedir()}/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules`}/display.cjs`);
const server = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
const decode = value => JSON.parse(Buffer.from(value, 'base64').toString('utf8'));
let browser;
try {
  await server.listen();
  browser = await runtime('playwright').chromium.launch({ channel: 'msedge', args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const button = name => page.getByRole('button', { name, exact: true });
  const pick = name => page.locator('.display-tree-pick').filter({ has: page.getByText(name, { exact: true }) });
  const field = (name, axis) => page.locator(`[data-field=${name}] input`).nth(axis);
  async function fill(input, value) {
    await input.fill(String(value));
    await input.press('Tab');
  }
  async function add(parent, kind) {
    await button(`添加到${parent ? ` ${parent}` : '场景根'}`).click();
    await page.getByRole('menuitem', { name: `添加${kind}`, exact: true }).click();
  }
  async function download(name, suffix) {
    const [file] = await Promise.all([page.waitForEvent('download'), button(name).click()]);
    assert.ok(file.suggestedFilename().endsWith(suffix));
    const stream = await file.createReadStream();
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    return Buffer.concat(chunks).toString('utf8');
  }

  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/display`);
  await add('', '组');
  await add('组 1', '方块');
  await pick('组 1').click();
  await add('组 1', '物品');
  await fill(field('position', 0), 1.5);
  await fill(field('pivot', 0), -0.5);
  await button('创建排列').click();
  const item = pick('物品 3');
  const itemId = await item.getAttribute('data-id');
  const member = page.locator('.members button').nth(4);
  await member.click();
  await fill(page.getByLabel('资源 ID', { exact: true }), 'minecraft:apple');
  await button('编辑排列整体').press('Enter');
  const control = pick('整体 · 物品 3');
  await control.waitFor();
  const controllerId = await control.getAttribute('data-id');
  assert.equal(await button('返回排列共享配置').evaluate(el => document.activeElement === el), true);
  await button('撤销').click();
  await control.waitFor({ state: 'detached' });
  assert.equal(await item.getAttribute('title'), '场景根 / 组 1 / 物品 3');
  await button('重做').click();
  await control.waitFor();
  await item.click();
  await button('编辑排列整体').click();
  assert.equal(await control.getAttribute('data-id'), controllerId);
  assert.equal(await control.count(), 1);
  assert.equal(Number(await field('pivot', 0).inputValue()), 1);
  await fill(field('rotation', 1), 90);
  await fill(field('scale', 2), 2);
  await fill(field('position', 0), 3);
  await button('返回排列共享配置').click();
  await member.click();
  assert.equal(await page.getByLabel('资源 ID', { exact: true }).inputValue(), 'minecraft:apple');
  await button('共享配置').click();
  await page.locator('select[aria-label=播放顺序]').selectOption('forward', { force: true });
  await button('＋ 新建动作').click();
  await page.getByText('首个 0 · 末个 46 → 66 tick').waitFor();
  await button('编辑排列整体').click();
  await page.getByTitle('旋转关键帧', { exact: true }).click();
  await fill(page.getByLabel('播放头', { exact: true }), 5);
  await fill(field('rotation', 1), 180);
  assert.equal(await page.locator('.diamond').count(), 2);
  await fill(page.getByLabel('播放头', { exact: true }), 3);
  assert.equal(Number(await field('rotation', 1).inputValue()), 144);
  const snapshot = JSON.parse(await download('保存', '.cpd'));
  const code = await download('导出 Kotlin', '.kt');
  const [header, ...frames] = Array.from(code.matchAll(/^ +"([A-Za-z0-9+/=:]+)",?$/gm), match => match[1]).join('').split(':');
  const clip = decode(header)[0];
  assert.equal(clip[3].length, 67);
  const preview = evaluateScene(snapshot, 3, clip[0]);
  const ctrl = preview.find(node => node.id === controllerId);
  assert.equal(ctrl.rotation.y, 144);
  assert.deepEqual(ctrl.position, { x: 3, y: 0, z: 0 });
  assert.deepEqual(ctrl.scale, { x: 1, y: 1, z: 2 });
  assert.deepEqual(decode(frames[clip[3][3]]), decode(encodeDisplayFrame(preview, { x: 0, y: 0, z: 0 })));
  assert.equal(preview.find(node => node.id === `${itemId}#4`).resource, 'minecraft:apple');
  await page.reload();
  await control.click();
  assert.equal(Number(await field('rotation', 1).inputValue()), 90);
  await button('返回排列共享配置').click();
  await member.click();
  assert.equal(await page.getByLabel('资源 ID', { exact: true }).inputValue(), 'minecraft:apple');
  await page.setViewportSize({ width: 560, height: 780 });
  await page.locator('.dv-tab').filter({ hasText: '属性' }).click();
  await button('编辑排列整体').click();
  await button('返回排列共享配置').waitFor();
  assert.deepEqual(errors, []);
  console.log('Display formation: member entry, focus, undo/redo, layout/action, stagger, export, reopen, narrow panel OK');
} finally {
  await browser?.close();
  await server.close();
}
