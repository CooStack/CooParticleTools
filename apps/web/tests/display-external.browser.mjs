import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { createServer } from 'vite';
import { strToU8, zipSync } from 'three/addons/libs/fflate.module.js';

const runtime = createRequire(`${process.env.COO_BROWSER_MODULES || `${homedir()}/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules`}/display.cjs`);
const server = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
let browser;
try {
  await server.listen();
  browser = await runtime('playwright').chromium.launch({ channel: 'msedge', args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(12000);
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/display`);
  const panel = page.locator('.external-items');
  const resources = async () => {
    if (!await panel.isVisible()) await page.locator('.dv-tab').filter({ hasText: '资源' }).click();
    await panel.waitFor();
  };
  const select = async files => {
    const picker = page.waitForEvent('filechooser');
    await panel.getByText('选择纹理或模型').click();
    await (await picker).setFiles(files);
    await panel.getByText('导入到工程').click();
  };
  const image = async color => Buffer.from(await page.evaluate(color => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 16;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = color;
    ctx.fillRect(1, 1, 14, 14);
    return canvas.toDataURL().split(',')[1];
  }, color), 'base64');
  async function visibleColor(channel) {
    const canvas = page.locator('[data-display-panel=preview] canvas');
    await page.waitForFunction(() => !document.querySelector('.display-alert'));
    const data = await canvas.screenshot();
    const count = await page.evaluate(async ([src, channel]) => {
      const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(src), c => c.charCodeAt(0))]));
      const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
      ctx.drawImage(bitmap, 0, 0);
      const pixels = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
      let count = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + channel] > 120 && pixels[i + (channel + 1) % 3] < 40 && pixels[i + (channel + 2) % 3] < 40) count++;
      }
      return count;
    }, [data.toString('base64'), channel]);
    assert.ok(count > 400, `视口颜色通道 ${channel} 仅 ${count} 像素`);
  }
  await resources();
  const green = await image('#00ff00');
  const red = await image('#ff0000');
  await select({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('broken') });
  await panel.getByRole('alert').filter({ hasText: 'PNG 无效' }).waitFor();
  assert.equal(await panel.locator('.external-row').count(), 0);
  await select({ name: 'green.png', mimeType: 'image/png', buffer: green });
  await panel.locator('.external-row').press('Enter');
  const resource = page.getByLabel('资源 ID', { exact: true });
  const first = await resource.inputValue();
  assert.match(first, /^cpd_external:/);
  await visibleColor(1);
  const model = { textures: { all: 'test:item/red' }, elements: [{ from: [0,0,0], to: [16,16,16],
    faces: Object.fromEntries(['up','down','north','south','east','west'].map(key => [key, { texture: '#all' }])) }] };
  const path = `assets/test/models/item/${'a'.repeat(70)}.json`;
  const pack = zipSync({ [path]: strToU8(JSON.stringify(model)), 'assets/test/textures/item/red.png': red });
  await select({ name: 'test.zip', mimeType: 'application/zip', buffer: Buffer.from(pack) });
  await page.getByLabel('替换当前物品').check();
  await panel.locator('.external-row').nth(1).click();
  const second = await resource.inputValue();
  assert.notEqual(second, first);
  await visibleColor(0);
  await page.getByLabel('撤销', { exact: true }).click();
  assert.equal(await resource.inputValue(), first);
  await page.getByLabel('重做', { exact: true }).click();
  assert.equal(await resource.inputValue(), second);
  await page.locator('.display-bar small').getByText('已保存').waitFor();
  await page.reload();
  await resources();
  assert.equal(await panel.locator('.external-row').count(), 2);
  await visibleColor(0);
  const download = page.waitForEvent('download');
  await page.getByLabel('导出 Kotlin', { exact: true }).click();
  const code = await readFile(await (await download).path(), 'utf8');
  assert.ok(code.includes(`"${second}" -> ItemStack(Items.PAPER)`));
  assert.ok(!code.includes(red.toString('base64')));
  await panel.locator('.external-row').first().dragTo(page.locator('[data-display-panel=preview] canvas'));
  await page.locator('.display-foot').filter({ hasText: '2 个可见展示物' }).waitFor();
  assert.equal(await resource.inputValue(), first);
  await page.getByLabel('撤销', { exact: true }).click();
  await page.locator('.display-foot').filter({ hasText: '1 个可见展示物' }).waitFor();
  await page.setViewportSize({ width: 690, height: 780 });
  await page.evaluate(() => { document.body.dataset.theme = 'light-1'; });
  await resources();
  assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  assert.deepEqual(errors, []);
  console.log('外部纹理和资源包模型：错误恢复、两种颜色实绘、拖入、替换、撤销重做、重开、导出、窄布局通过');
} finally {
  await browser?.close();
  await server.close();
}
