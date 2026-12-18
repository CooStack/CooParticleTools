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
  const page = await browser.newPage({ viewport: { width: 1800, height: 1320 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(10000);
  const button = name => page.getByRole('button', { name, exact: true });
  const field = name => page.getByLabel(name, { exact: true });
  const timeline = page.getByLabel('动作时间线', { exact: true });
  const position = page.locator('.display-timeline [data-track=position]');
  const key = at => position.getByRole('button', { name: `位置 · ${at} tick`, exact: true });
  async function set(input, value) {
    await input.fill(String(value));
    await input.press('Enter');
  }
  async function seek(tick) { await set(field('播放头'), tick); }
  async function addItem() {
    await button('添加到场景根').click();
    await page.getByRole('menuitem', { name: '添加物品', exact: true }).click();
  }
  async function scrubFrame(from, to, { cancel = false, end = 20 } = {}) {
    await key(from).scrollIntoViewIfNeeded();
    const point = await key(from).boundingBox();
    const lane = await position.getByLabel('位置轨道').boundingBox();
    const x = point.x + point.width / 2;
    const y = point.y + point.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + (to - from) * lane.width / end, y, { steps: 6 });
    if (cancel) await page.keyboard.press('Escape');
    await page.mouse.up();
  }

  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/display`);
  await addItem();
  await page.evaluate(() => { document.body.dataset.theme = 'glass-dark'; });
  await button('创建排列').click();
  await button('＋ 新建动作').click();
  await timeline.getByText('作用对象：场景根 / 物品 1 · 共享', { exact: true }).waitFor();
  await position.getByText('无关键帧 · 双击打帧').waitFor();
  const geometry = () => timeline.locator('.track-row').evaluateAll(rows => rows.map(el => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return [x, y, width, height];
  }));
  const initial = await geometry();
  await button('添加位置关键帧').click();
  await key(0).waitFor();
  assert.deepEqual(await geometry(), initial, 'selecting a frame must not displace any lane');
  assert.ok((await field('关键帧 X').boundingBox()).width < 150);
  if (process.env.TIMELINE_SHOT) await timeline.screenshot({ path: process.env.TIMELINE_SHOT + '-wide.png' });
  assert.equal(await key(0).getAttribute('aria-pressed'), 'true');
  await set(field('关键帧 X'), 2.5);
  await set(field('关键帧 Y'), -3);
  await set(field('关键帧 Z'), 4);
  const xyz = async () => Promise.all(['X', 'Y', 'Z'].map(axis => field(`关键帧 ${axis}`).inputValue()));
  assert.deepEqual(await xyz(), ['2.5', '-3', '4']);

  const lane = position.getByLabel('位置轨道');
  const laneBounds = await lane.boundingBox();
  await lane.dblclick({ position: { x: Math.round(laneBounds.width / 2), y: 9 } });
  await key(10).waitFor();
  assert.deepEqual(await xyz(), ['2.5', '-3', '4']);
  await set(field('关键帧 X'), 12.5);
  await set(field('关键帧时间'), 12);
  await key(12).waitFor();
  await set(field('关键帧时间'), 0);
  await timeline.getByRole('status').getByText(/未覆盖/).waitFor();
  assert.equal(await key(12).count(), 1);
  await button('上一帧').click();
  assert.deepEqual(await xyz(), ['2.5', '-3', '4']);
  await button('下一帧').click();
  assert.deepEqual(await xyz(), ['12.5', '-3', '4']);
  await page.locator('select[aria-label="到达插值"]').selectOption('bezier', { force: true });
  await set(field('X1'), 0.75);
  assert.deepEqual(await geometry(), initial, 'curve controls must not move tracks');
  await button('复制帧').click();
  await key(13).waitFor();
  assert.equal(await field('X1').inputValue(), '0.75');
  await set(field('X1'), 0.2);
  await key(12).click();
  assert.equal(await field('X1').inputValue(), '0.75');
  await key(13).press('Delete');
  await key(13).waitFor({ state: 'detached' });
  assert.equal(await page.locator('.display-tree-pick[data-id]').count(), 1);
  await page.keyboard.press('Control+z');
  await key(13).waitFor();
  await page.keyboard.press('Control+Shift+z');
  await key(13).waitFor({ state: 'detached' });

  await scrubFrame(12, 16);
  await key(16).waitFor();
  await page.keyboard.press('Control+z');
  await key(12).waitFor();
  await page.keyboard.press('Control+Shift+z');
  await key(16).waitFor();
  await scrubFrame(16, 9, { cancel: true });
  assert.equal(await key(16).count(), 1);
  assert.equal(await key(9).count(), 0);

  await page.locator('select[aria-label="播放顺序"]').selectOption('forward', { force: true });
  await page.locator('.cp-select-trigger').filter({ hasText: '开始间隔' }).click();
  await page.getByRole('option', { name: '完成总时长', exact: true }).click();
  await set(page.locator('[data-display-panel=inspector]').getByText('tick', { exact: true }).locator('input'), 48);
  await timeline.getByText('可编辑 0–20 tick · 整阵预览 48 tick，超出单动作的区间只读。', { exact: true }).waitFor();
  await seek(30);
  assert.equal(await button('添加位置关键帧').isDisabled(), true);
  const staggerBounds = await lane.boundingBox();
  await lane.dblclick({ position: { x: Math.round(staggerBounds.width * 0.75), y: 9 } });
  assert.equal(await position.locator('.diamond').count(), 2);
  await scrubFrame(16, 27, { end: 48 });
  assert.equal(await key(16).count(), 1);
  await page.locator('.members button').last().click();
  await timeline.getByText('作用对象：场景根 / 物品 1 [24] · 成员', { exact: true }).waitFor();
  assert.equal(await position.locator('.diamond').count(), 0);
  await seek(20);
  await button('添加位置关键帧').click();
  await key(20).waitFor();
  assert.deepEqual(await xyz(), ['12.5', '-3', '4'], 'the delayed last member samples its action-local pose, not its waiting pose');

  await page.emulateMedia({ colorScheme: 'light' });
  await page.evaluate(() => { document.body.dataset.theme = 'glass-light'; });
  await page.setViewportSize({ width: 430, height: 820 });
  await page.locator('.dv-tab').filter({ hasText: '动作时间线' }).click();
  await key(20).click();
  await set(field('关键帧 Y'), 8);
  const panel = await timeline.boundingBox();
  const scale = await field('时间标尺').boundingBox();
  const target = await timeline.locator('.target-row').boundingBox();
  assert.ok(target.y + target.height <= scale.y, 'target cannot cover ruler');
  for (const label of ['关键帧 X', '关键帧 Y', '关键帧 Z', '播放头']) {
    const box = await field(label).boundingBox();
    assert.ok(box.y >= panel.y && box.y + box.height <= panel.y + panel.height, `${label} fits vertically`);
    assert.ok(box.x >= panel.x && box.x + box.width <= panel.x + panel.width, `${label} fits horizontally`);
  }
  if (process.env.TIMELINE_SHOT) await timeline.screenshot({ path: process.env.TIMELINE_SHOT + '-narrow.png' });
  assert.equal(await field('关键帧 Y').inputValue(), '8');
  assert.equal(await timeline.evaluate(el => el.closest('section').scrollWidth <= el.closest('section').clientWidth), true);
  await key(20).press('Control+z');
  await key(20).click();
  assert.equal(await field('关键帧 Y').inputValue(), '-3');
  assert.deepEqual(errors, []);
  console.log('Display timeline browser: XYZ/time, interpolation, duplicate/delete, drag/cancel/undo, 20/48 boundary, member scope, narrow panel passed');
} finally {
  await browser?.close();
  await server.close();
}
