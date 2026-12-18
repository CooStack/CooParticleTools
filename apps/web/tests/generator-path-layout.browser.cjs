const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');

const origin = process.env.COO_TEST_URL || 'http://127.0.0.1:5189';
const layoutKey = 'coo-docking-workspace-v2:generator';
const projectKey = 'vue_emitter_generator_state_v2';

async function dockState(page) {
  return page.locator('.generator-page').evaluate(async root => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const frame = node => {
      const { x, y, width, height } = node.getBoundingClientRect();
      const { borderTopWidth, boxShadow, paddingInlineStart } = getComputedStyle(node);
      return { x, y, width, height, borderTopWidth, boxShadow, paddingInlineStart };
    };
    return {
      docked: root.classList.contains('coo-dock-enabled'),
      islands: root.classList.contains('coo-editor-islands'),
      groups: [...root.querySelectorAll('.dv-groupview')].map(frame),
      browser: frame(root.querySelector('.generator-browser')),
      canvas: frame(root.querySelector('.generator-preview canvas.preview-canvas')),
    };
  });
}

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${origin}/generator`);
    const nav = page.getByRole('navigation', { name: '发射器工作区', exact: true });
    const workspace = name => nav.getByRole('button', { name, exact: true });
    const pathInspector = page.locator('.generator-path-window');
    const canvas = page.locator('.generator-preview canvas.preview-canvas');
    await canvas.waitFor();
    const originalCanvas = await canvas.elementHandle();
    const initial = await dockState(page);
    assert.equal(initial.docked, true);
    assert.equal(initial.islands, true);
    assert.equal(initial.groups.length, 3);
    assert.ok(initial.canvas.width > 300 && initial.canvas.height > 300);

    const openPath = async () => {
      await workspace('路径与运动').click();
      await pathInspector.getByRole('button', { name: '粒子路径', exact: true }).waitFor();
      await page.getByRole('checkbox', { name: '辅助线', exact: true }).waitFor();
    };
    for (let i = 0; i < 3; i++) {
      await openPath();
      assert.deepEqual(await dockState(page), initial, 'opening paths must not reposition or restyle the docks');
      await pathInspector.getByRole('button', { name: '发射器运动预览', exact: true }).click();
      await pathInspector.getByRole('button', { name: '发射器运动预览', exact: true, pressed: true }).waitFor();
      assert.deepEqual(await dockState(page), initial, 'changing the path tool must keep the same dock layout');
      await workspace('发射器列表').click();
      assert.deepEqual(await dockState(page), initial, 'closing paths must keep the same dock layout');
    }
    assert.equal(await canvas.evaluate((node, original) => node === original, originalCanvas), true);

    // User-adjusted panel widths and actual path edits must survive a refresh.
    const sash = await page.locator('.coo-docking-workspace .dv-sash').first().boundingBox();
    const x = sash.x + sash.width / 2;
    const y = sash.y + sash.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 45, y, { steps: 5 });
    await page.mouse.up();
    const resized = await dockState(page);
    assert.ok(resized.groups[0].width > initial.groups[0].width + 25, 'the browser dock was resized');
    await page.waitForFunction(({ key, width }) => {
      const layout = JSON.parse(localStorage.getItem(key) || 'null');
      return Math.abs(layout?.grid.root.data[0]?.size - width) <= 1;
    }, { key: layoutKey, width: resized.groups[0].width });

    await openPath();
    const enabled = pathInspector.getByRole('checkbox', { name: '启用路径', exact: true });
    await enabled.check();
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key) || 'null')?.emitters[0]?.path.enabled, projectKey);
    assert.deepEqual(await dockState(page), resized);
    await page.reload();
    await canvas.waitFor();
    assert.equal(await workspace('发射器列表').getAttribute('aria-current'), 'true', 'reload keeps the default emitter list');
    const restored = await dockState(page);
    assert.equal(restored.groups.length, resized.groups.length);
    restored.groups.forEach((group, index) => {
      assert.ok(Math.abs(group.width - resized.groups[index].width) <= 3, 'reload restores custom dock widths within sash rounding');
    });
    assert.equal(restored.docked, true);
    assert.equal(restored.islands, true);
    await openPath();
    assert.equal(await enabled.isChecked(), true, 'reload preserves the edited path');
    assert.deepEqual(await dockState(page), restored, 'reopened paths preserve the restored layout');
    assert.deepEqual(errors, []);
    console.log('PASS: repeated path switching retains dock styles and canvas; custom width and path edit survive reload');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
