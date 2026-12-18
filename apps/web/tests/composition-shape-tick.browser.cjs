const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { join } = require('node:path');
const runtimeRequire = createRequire(join(process.env.COO_BROWSER_MODULES
  || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', '_composition.cjs'));
const { chromium } = runtimeRequire('playwright');
const base = (process.env.COO_TEST_URL || 'http://127.0.0.1:5175').replace(/\/$/, '');
const model = {
  projectName: 'ShapeTick',
  compositionType: 'particle',
  cards: [{
    id: 'top', name: 'Shape layer', type: 'single', dataType: 'sequenced_shape', bindMode: 'point',
    shapeDisplayActions: [{ type: 'rotateToPoint', toExpr: 'RelativeLocation.yAxis()' }],
    shapeChildren: [
      { id: 'first', name: 'First branch', type: 'single', bindMode: 'point' },
      {
        id: 'nested', name: 'Nested branch', type: 'particle_shape', bindMode: 'point',
        children: [
          { id: 'leaf', name: 'Leaf', type: 'single', bindMode: 'point', point: { x: 1, y: 0, z: 0 } }
        ]
      }
    ]
  }]
};

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const releaseCatalog = Promise.withResolvers();
    await page.route('**/assets/particles/data/index.json*', async route => {
      await releaseCatalog.promise;
      await route.continue();
    });
    await page.addInitScript((state) => {
      if (window.parent !== window) return;
      const filePath = 'C:/workspace/particle-tools/ShapeTick.cpc';
      sessionStorage.setItem('coo-particles-shell:workspace-project:shape-tick', JSON.stringify({
        root: 'C:/workspace', filePath, type: 'composition'
      }));
      window.cooParticlesShell = {
        readTextFile: async () => ({ ok: true, text: localStorage.getItem('shape-tick-file') || JSON.stringify(state) }),
        saveProjectFile: async ({ text }) => {
          localStorage.setItem('shape-tick-file', text);
          return { ok: true, filePath };
        }
      };
    }, model);
    await page.goto(`${base}/composition?workspaceProject=shape-tick&projectType=composition&__perfDebug=1`);
    const tool = page.frameLocator('.editor-page-frame');
    await tool.locator('html[data-editor-ready="true"]').waitFor();
    const row = (label) => tool.locator('.composition-tree-row').filter({ hasText: label }).first();
    await row('Shape layer').click();
    const expand = row('Shape layer').locator('[aria-expanded="false"]');
    if (await expand.count()) await expand.click();
    await row('Nested branch').click();
    const flow = tool.locator('#cardsRoot [data-shape-tick-flow] .tick-actions');
    await flow.getByRole('button', { name: '展开流程图', exact: true }).click();
    const dialog = tool.getByRole('dialog', { name: '子组合显示行为', exact: true });
    await dialog.waitFor();
    assert.match(await dialog.getAttribute('aria-labelledby'), /^shape-tick-flow-/);
    const addNode = async (name) => {
      await dialog.locator('.tick-toolbar .cp-select-trigger').click();
      await tool.getByRole('option', { name, exact: true }).click();
      await dialog.getByRole('button', { name: '添加节点', exact: true }).click();
    };
    await addNode('绕组合轴旋转');
    const angle = dialog.getByRole('spinbutton', { name: '弧度 (rad)', exact: true });
    await angle.fill('0.75');
    await angle.press('Enter');
    await addNode('条件判断');
    const branch = dialog.locator('[data-tick-kind="branch"].flow-node--active');
    const condition = branch.getByRole('combobox', { name: '条件', exact: true });
    await condition.fill('order >= 0');
    await condition.press('Enter');
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('shape-tick-file') || '{}')
      .cards?.[0]?.shapeChildren?.[1]?.tickActions?.some(action => action.expressions?.condition === 'order >= 0'));
    assert.equal(await dialog.isVisible(), true, 'project autosave must not close the expanded editor');
    releaseCatalog.resolve();
    const frame = await (await page.locator('.editor-page-frame').elementHandle()).contentFrame();
    await frame.waitForFunction(async () => {
      const loader = await import('/src/modules/preview/particles/particle_data_loader.ts');
      return loader.isParticleDataLoaded();
    });
    await frame.evaluate(() => new Promise(requestAnimationFrame));
    assert.equal(await dialog.isVisible(), true, 'particle catalog completion must not close the expanded editor');
    assert.equal(await condition.inputValue(), 'order >= 0');
    assert.match(await tool.locator('#cardsRoot .node-inspector-panel .card-editor-panel-title').innerText(), /Nested branch/);
    await dialog.getByRole('button', { name: '删除选中节点', exact: true }).click();
    await dialog.locator('[data-tick-kind="branch"]').waitFor({ state: 'detached' });
    await dialog.getByRole('button', { name: '关闭流程图', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => {
      const actions = JSON.parse(localStorage.getItem('shape-tick-file') || '{}').cards?.[0]?.shapeChildren?.[1]?.tickActions;
      return actions?.some(action => action.kind === 'composeRotate' && action.amount === 0.75)
        && !actions.some(action => action.kind === 'branch');
    });
    assert.equal(await flow.locator('[data-tick-kind="composeRotate"]').isVisible(), true,
      'project autosave must not clear the inline editor');
    await row('First branch').click();
    assert.equal(await flow.count(), 0, 'particle leaves have no child composition flow');
    await row('Shape layer').click();
    assert.equal(await flow.isVisible(), true, 'the top-level card uses dataType rather than a stale legacy type');
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('shape-tick-file')));
    assert.equal(stored.cards[0].shapeTickActions.length, 0);
    assert.equal(stored.cards[0].shapeChildren[1].tickActions.find(action => action.kind === 'composeRotate').amount, 0.75);
    await page.reload();
    await tool.locator('html[data-editor-ready="true"]').waitFor();
    const after = await tool.locator('body').evaluate(() => {
      const app = globalThis.__compositionBuilderApp;
      return app.generateKotlin();
    });
    assert.match(after, /val shapeOrder1 = order[\s\S]*?addPreTickAction \{\s*rotateAsAxis\(0\.75\)/);
    assert.equal((after.match(/rotateAsAxis\(/g) || []).length, 1);

    await row('Shape layer').click();
    await flow.getByRole('button', { name: '展开流程图', exact: true }).click();
    const convert = dialog.getByRole('button', { name: '转换旧动作', exact: true });
    await convert.click();
    await dialog.locator('[data-tick-kind="composeFace"]').waitFor();
    await convert.waitFor({ state: 'detached' });
    assert.equal(await tool.locator('#cardsRoot [data-legacy-shape-display]').count(), 0);
    await page.waitForFunction(() => {
      const card = JSON.parse(localStorage.getItem('shape-tick-file') || '{}').cards?.[0];
      return card?.shapeDisplayActions?.length === 0 && card.shapeTickActions.some(action => action.kind === 'composeFace');
    });
    assert.equal(await dialog.isVisible(), true, 'converting old actions must keep the expanded editor open');
    assert.deepEqual(errors, []);
    console.log('Composition shape flow remains open across workspace autosave and catalog refresh, saves edits and reloads');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
