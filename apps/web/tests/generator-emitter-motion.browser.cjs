const assert = require('node:assert/strict');
const { resetWorkspace } = require('./workspace-reset-helpers.cjs');
const { join, resolve } = require('node:path');
const { mkdir } = require('node:fs/promises');
const { chromium } = require('C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');

(async () => {
  const output = resolve(__dirname, '../../../test-results/emitter-motion');
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-webgl', '--ignore-gpu-blocklist'] });
  try {
    for (const [name, viewport] of Object.entries({ desktop: { width: 1480, height: 960 }, mobile: { width: 390, height: 844 } })) {
      const page = await browser.newPage({ viewport });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      const unexpectedDialog = async dialog => { errors.push(dialog.message()); await dialog.dismiss(); };
      page.on('dialog', unexpectedDialog);
      await page.goto(`${process.env.COO_TEST_URL || 'http://127.0.0.1:7608'}/generator`);
      const openMotion = async () => {
        await page.getByRole('button', { name: '路径工作区', exact: true }).click();
        await page.getByRole('button', { name: '发射器运动预览', exact: true }).click();
      };
      await openMotion();
      const window = page.locator('.generator-motion-window');
      await window.getByRole('checkbox', { name: '启用运动预览' }).waitFor();
      assert.equal(await window.getByRole('combobox', { name: '路径播放模式' }).innerText(), '单次');
      await window.getByRole('button', { name: '预设', exact: true }).click();
      for (const label of ['直线', '圆环', '往返']) await window.getByRole('button', { name: new RegExp(label) }).waitFor();
      await window.getByRole('button', { name: /圆环/ }).click();
      await window.getByRole('button', { name: '替换路径' }).click();
      const waitMotion = mode => page.waitForFunction(mode => {
        const card = JSON.parse(localStorage.getItem('vue_emitter_generator_state_v2')).emitters[0];
        return card.previewMotion.enabled && card.previewMotion.playMode === mode && !card.path.enabled;
      }, mode);
      await waitMotion('LOOP');
      await page.screenshot({ path: join(output, `${name}-presets.png`) });

      const compact = page.getByRole('navigation', { name: '路径面板', exact: true });
      if (name === 'mobile') await compact.getByRole('button', { name: '路径树' }).click();
      await page.getByRole('button', { name: '添加锚点', exact: true }).click();
      if (name === 'mobile') await compact.getByRole('button', { name: '配置' }).click();
      await window.getByText('锚点 2 / 5', { exact: true }).waitFor();
      await page.getByRole('button', { name: '撤销', exact: true }).click();
      await window.getByText('锚点 2 / 4', { exact: true }).waitFor();

      if (name === 'mobile') await compact.getByRole('button', { name: '预览' }).click();
      await page.getByRole('button', { name: '聚焦路径', exact: true }).click();
      if (await page.getByRole('button', { name: '播放', exact: true }).isVisible()) {
        await page.getByRole('button', { name: '播放', exact: true }).click();
      }
      const canvas = page.locator('.generator-canvas canvas');
      const first = await canvas.screenshot({ path: join(output, `${name}-viewport.png`), animations: 'disabled' });
      const tick = await page.locator('[data-stat="tick"]').textContent();
      await page.waitForFunction(tick => document.querySelector('[data-stat="tick"]').textContent !== tick, tick);
      const next = await canvas.screenshot();
      assert.notDeepEqual(next, first, `${name} viewport should change while playing`);
      const colors = await page.evaluate(async png => {
        const image = new Image();
        image.src = `data:image/png;base64,${png}`;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0);
        const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
        let pathPixels = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i] < 140 && data[i + 1] > 155 && data[i + 2] > 145 && data[i + 1] > data[i] + 55) pathPixels++;
        }
        return pathPixels;
      }, first.toString('base64'));
      assert.ok(colors > 20, `${name} viewport should render the path guide (${colors} pixels)`);

      if (name === 'desktop') {
        await page.addInitScript(() => {
          const key = 'coo-docking-workspace-v2:generator';
          const layout = JSON.parse(localStorage.getItem(key));
          if (!layout?.panels['emitter-motion']) return;
          delete layout.panels['emitter-motion'];
          layout.panels.objects.title = '自定义对象';
          function removeMotion(node) {
            if (node.type === 'branch') node.data.forEach(removeMotion);
            else {
              node.data.views = node.data.views.filter(id => id !== 'emitter-motion');
              if (node.data.activeView === 'emitter-motion') node.data.activeView = 'inspector';
            }
          }
          removeMotion(layout.grid.root);
          localStorage.setItem(key, JSON.stringify(layout));
        });
      }
      await page.reload();
      await waitMotion('LOOP');
      if (name === 'desktop') await page.locator('.dv-tab').getByText('自定义对象', { exact: true }).waitFor();
      await openMotion();
      await window.getByRole('checkbox', { name: '启用运动预览' }).waitFor();
      assert.equal(await window.getByRole('checkbox', { name: '启用运动预览' }).isChecked(), true);
      if (name === 'desktop') {
        const group = page.locator('.dv-groupview').filter({
          has: page.locator('.dv-tab').filter({ hasText: /^发射器运动预览$/ })
        });
        const [popup] = await Promise.all([
          page.waitForEvent('popup', { timeout: 8000 }).catch(error => { throw new Error([...errors, error.message].join('\n')); }),
          group.getByRole('button', { name: '浮动面板', exact: true }).click()
        ]);
        await popup.getByRole('checkbox', { name: '启用运动预览' }).uncheck();
        await page.waitForFunction(() => !JSON.parse(localStorage.getItem('vue_emitter_generator_state_v2')).emitters[0].previewMotion.enabled);
        await popup.getByRole('checkbox', { name: '启用运动预览' }).check();
        await waitMotion('LOOP');
        await Promise.all([
          popup.waitForEvent('close'),
          popup.getByRole('button', { name: '停靠回主窗口' }).evaluate(button => { setTimeout(() => button.click(), 0); })
        ]);
        await window.getByRole('checkbox', { name: '启用运动预览' }).waitFor();
        page.off('dialog', unexpectedDialog);
        await resetWorkspace(page);
        page.on('dialog', unexpectedDialog);
        await window.getByRole('checkbox', { name: '启用运动预览' }).waitFor();
      }
      assert.deepEqual(errors, []);
      await page.close();
    }
    console.log('PASS motion presets, anchor editing, undo, project persistence, and animated desktop/mobile WebGL');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
