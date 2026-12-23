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
    const editor = tool.locator('#cardsRoot [data-shape-tick-flow] .tick-actions');
    const checkOffset = async () => {
      const toggle = editor.locator('.collapsible-card__toggle').first();
      const block = editor.locator('.block-scene');
      await block.waitFor();
      const original = await block.elementHandle();
      await toggle.click();
      await editor.locator('.editor-fold--closed').first().waitFor({ state: 'attached' });
      const enabled = tool.getByLabel('开启相对角度偏移', { exact: true });
      await enabled.check();
      const verify = async () => {
        assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
        assert.ok(await block.evaluate((el, first) => el === first, original), 'same shape keeps its Blockly viewport');
      };
      await verify();
      assert.ok(await enabled.evaluate(() => {
        const app = window.__compositionBuilderApp;
        const card = app.getFocusedCard();
        return (app.getCurrentViewNode(card) || card).angleOffsetEnabled;
      }));
      const mode = tool.locator('#cardsRoot .field').filter({ hasText: '总角度模式' }).getByRole('combobox');
      await mode.click();
      await tool.getByRole('option', { name: '表达式', exact: true }).click();
      await tool.getByLabel('总角度表达式', { exact: true }).waitFor();
      await verify();
      await mode.click();
      await tool.getByRole('option', { name: '角度输入', exact: true }).click();
      await enabled.uncheck();
      await verify();
      await toggle.click();
      await block.waitFor();
      await original.dispose();
    };
    await checkOffset();
    await editor.getByRole('button', { name: '展开积木', exact: true }).click();
    const dialog = tool.getByRole('dialog', { name: '子组合显示行为', exact: true });
    await dialog.waitFor();
    assert.match(await dialog.getAttribute('aria-labelledby'), /^shape-tick-flow-/);
    const pieces = dialog.locator('.block-scene');
    const addBlock = async (name, owner, arm, index) => {
      await dialog.locator('.block-catalog').getByRole('button', { name, exact: true }).click();
      const id = await owner.getAttribute('data-tick-id');
      await pieces.locator(`.tick-snap[data-owner="${id}"][data-port="${arm}"][data-index="${index}"]`).click();
    };
    const entry = pieces.locator('[data-tick-kind="entry"]');
    await addBlock('绕组合轴旋转', entry, 'next', 0);
    const angle = dialog.getByRole('spinbutton', { name: '弧度 (rad)', exact: true });
    await angle.fill('0.75');
    await angle.press('Enter');
    await addBlock('条件判断', entry, 'next', 1);
    const branch = entry.locator('g[data-owner="entry"][data-tick-kind="branch"]');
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
    await addBlock('条件判断', branch, 'otherwise', 0);
    const nested = branch.locator(`g[data-owner="${await branch.getAttribute('data-tick-id')}"][data-arm="otherwise"][data-tick-kind="branch"]`);
    await nested.waitFor();
    await page.waitForFunction(() => {
      const actions = JSON.parse(localStorage.getItem('shape-tick-file')).cards[0].shapeChildren[1].tickActions;
      const outer = actions.find(action => action.expressions?.condition === 'order >= 0');
      return actions.filter(action => action.kind === 'branch').length === 2
        && actions.some(action => action.id === outer?.otherwise && action.kind === 'branch');
    });
    await nested.getByRole('button', { name: '删除条件判断', exact: true }).click();
    await nested.waitFor({ state: 'detached' });
    assert.equal(await condition.inputValue(), 'order >= 0');
    await branch.getByRole('button', { name: '删除条件判断', exact: true }).click();
    await dialog.locator('[data-tick-kind="branch"]').waitFor({ state: 'detached' });
    await dialog.getByRole('button', { name: '关闭积木', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => {
      const actions = JSON.parse(localStorage.getItem('shape-tick-file') || '{}').cards?.[0]?.shapeChildren?.[1]?.tickActions;
      return actions?.some(action => action.kind === 'composeRotate' && action.amount === 0.75)
        && !actions.some(action => action.kind === 'branch');
    });
    assert.equal(await editor.locator('[data-tick-kind="composeRotate"]').isVisible(), true,
      'project autosave must not clear the inline editor');
    await row('First branch').click();
    assert.equal(await editor.count(), 0, 'particle leaves have no child composition editor');
    await row('Shape layer').click();
    assert.equal(await editor.isVisible(), true, 'the top-level card uses dataType rather than a stale legacy type');
    await checkOffset();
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
    await editor.getByRole('button', { name: '展开积木', exact: true }).click();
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
    console.log('PASS child composition blocks: offset toggle and mode keep folded viewport, autosave, catalog refresh, nested branch, Kotlin reload and migration');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
