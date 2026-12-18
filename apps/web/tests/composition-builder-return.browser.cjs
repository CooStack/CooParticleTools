const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { join } = require('node:path');
const runtimeRequire = createRequire(join(process.env.COO_BROWSER_MODULES
  || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', '_composition.cjs'));
const { chromium } = runtimeRequire('playwright');
const base = process.env.COO_TEST_URL || 'http://127.0.0.1:5175';
const draftKey = 'cpb_pb_state_v1:parent:tree_node%3A%5B1%5D';
const model = { projectName: 'BuilderRoundTrip', cards: [{
  id: 'parent', name: 'Parent', dataType: 'particle_shape', bindMode: 'point',
  viewPath: [1],
  shapeChildren: [
    { id: 'sibling', name: 'Sibling', type: 'single', bindMode: 'builder' },
    { id: 'child', name: 'Child', type: 'single', bindMode: 'builder' }
  ]
}] };

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const filePath = 'C:/workspace/particle-tools/BuilderRoundTrip.cpc';
    await page.addInitScript(({ model, filePath }) => {
      if (window.parent === window) {
        sessionStorage.setItem('coo-particles-shell:workspace-project:builder-roundtrip', JSON.stringify({ root: 'C:/workspace', filePath, type: 'composition' }));
        window.cooParticlesShell = {
          readTextFile: async () => ({ ok: true, text: localStorage.getItem('roundtrip-file') || JSON.stringify(model) }),
          saveProjectFile: async ({ text }) => {
            localStorage.setItem('roundtrip-file', text);
            return { ok: true, filePath };
          }
        };
      } else if (new URLSearchParams(window.parent.location.search).has('workspaceDraft')) {
        // Keep the draft read in flight when the Composition iframe finishes loading.
        const open = IDBFactory.prototype.open;
        IDBFactory.prototype.open = function (...args) {
          const request = open.apply(this, args);
          if (args[0] === 'coo-particles-points-builder-v1') {
            const setter = Object.getOwnPropertyDescriptor(IDBRequest.prototype, 'onsuccess').set;
            Object.defineProperty(request, 'onsuccess', { set(fn) {
              setter.call(this, event => {
                localStorage.setItem('roundtrip-draft-delayed', '1');
                setTimeout(() => fn(event), 500);
              });
            } });
          }
          return request;
        };
      }
    }, { model, filePath });
    await page.goto(`${base}/composition?workspaceProject=builder-roundtrip&projectType=composition`);
    const tool = () => page.frameLocator('iframe').first();
    const editChild = async () => {
      const row = tool().locator('.composition-tree-row').filter({ hasText: 'Child' });
      await row.first().click();
      await tool().locator('[data-act="open-node-builder-editor"]').click();
      await page.waitForURL(url => url.pathname.endsWith('/composition-pointsbuilder'));
      await tool().locator('html[data-editor-ready="true"]').waitFor();
      await tool().locator('#btnBackComposition').waitFor();
    };
    await editChild();
    await tool().locator('#fileJson').setInputFiles({
      name: 'shape.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ root: { id: 'root', kind: 'ROOT', children: [
        { id: 'saved-point', kind: 'add_point', params: { x: 1, y: 2, z: 3 } }
      ] } }))
    });
    await tool().locator('.card[data-id="saved-point"]').waitFor();
    await tool().locator('body').evaluate(() => {
      const setItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === 'cpb_builder_return_v2') {
          Storage.prototype.setItem = setItem;
          throw new DOMException('Return marker write failed', 'QuotaExceededError');
        }
        return setItem.call(this, key, value);
      };
    });
    const warning = page.waitForEvent('dialog');
    const returnClick = tool().locator('#btnBackComposition').click();
    const dialog = await warning;
    assert.match(dialog.message(), /草稿/);
    await Promise.all([dialog.dismiss(), returnClick]);
    assert.ok(page.url().includes('/composition-pointsbuilder'));
    await tool().locator('body').evaluate((key) => {
      const setItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (name, value) {
        if (name === 'cpb_builder_return_v2') this.removeItem(key);
        return setItem.call(this, name, value);
      };
    }, draftKey);
    await tool().locator('#btnBackComposition').click();
    await page.waitForURL(url => url.pathname.endsWith('/composition'), { timeout: 8000 });
    await page.waitForFunction(() => {
      const state = JSON.parse(localStorage.getItem('cb_state_v1') || '{}');
      return state.cards?.[0]?.shapeChildren?.[1]?.builderState?.root?.children?.length === 1;
    }, undefined, { timeout: 5000 });
    await page.waitForURL(url => !url.searchParams.has('workspaceDraft'));
    assert.equal(await page.evaluate(() => localStorage.getItem('roundtrip-draft-delayed')), '1');
    assert.equal(await page.evaluate(() => localStorage.getItem('cpb_builder_return_v2')), null);
    const file = await page.evaluate(() => JSON.parse(localStorage.getItem('roundtrip-file') || '{}'));
    assert.equal(file.cards[0].shapeChildren[1].builderState.root.children.length, 1);
    await page.reload();
    await editChild();
    await tool().locator('.card[data-id="saved-point"]').waitFor();
    const saved = await page.evaluate(() => {
      const project = JSON.parse(localStorage.getItem('roundtrip-file') || '{}');
      const nodes = project.cards?.[0]?.shapeChildren;
      return { child: nodes?.[1]?.builderState?.root?.children, sibling: nodes?.[0]?.builderState?.root?.children };
    });
    assert.deepEqual(saved.child.map(point => point.params), [{ x: 1, y: 2, z: 3 }]);
    assert.deepEqual(saved.sibling, []);
    assert.deepEqual(errors, []);
    console.log('PASS nested PointsBuilder edit, save, return and reopen without losing points');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
