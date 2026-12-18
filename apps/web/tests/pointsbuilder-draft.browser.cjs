const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { join } = require('node:path');
const runtime = createRequire(join(process.env.COO_BROWSER_MODULES
  || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', '_builder.cjs'));
const { chromium } = runtime('playwright');
const base = process.env.COO_TEST_URL || 'http://127.0.0.1:5175';

async function exercise(browser, generator) {
  const page = await browser.newPage();
  try {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const route = generator ? 'pointsbuilder.html?pointsBuilderContext=generator&emitterId=e&emitterDraftScope=project-e'
      : 'composition_pointsbuilder.html?card=c&target=root&compositionRevision=r';
    const back = page.locator(generator ? '#btnPointsBuilderEmitterReturn' : '#btnBackComposition');
    await page.goto(`${base}/editors/${route}`);
    await page.locator('html[data-editor-ready="true"]').waitFor();
    await page.evaluate(() => {
      window.calls = [];
      window.alert = text => calls.push(text);
      window.__PB_ELECTRON_CHILD_WINDOW = true;
      window.cooParticlesShell = {
        isElectron: true,
        notifyLegacyReturn: async type => calls.push(type),
        closeWindow: async () => calls.push('close')
      };
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (window.failLocal && key.startsWith('pb_state_v1')) throw new DOMException('quota', 'QuotaExceededError');
        return set.call(this, key, value);
      };
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args) {
        const request = put.apply(this, args);
        if (window.failIndexed && this.name === 'drafts') this.transaction.abort();
        return request;
      };
      window.failLocal = window.failIndexed = true;
    });
    const importPoint = async id => {
      await page.locator('#fileJson').setInputFiles({
        name: 'shape.json', mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify({ root: { id: 'root', kind: 'ROOT', children: [
          { id, kind: 'add_point', params: { x: 1, y: 2, z: 3 } }
        ] } }))
      });
      await page.locator(`.card[data-id="${id}"]`).waitFor();
    };
    await importPoint('not-saved');
    await back.click();
    await page.waitForFunction(() => calls.length > 0);
    assert.deepEqual(await page.evaluate(() => [calls.length, /草稿/.test(calls[0]),
      localStorage.getItem('cpb_builder_return_v2'), localStorage.getItem('egpb_return_emitter_v1')]), [1, true, null, null]);
    await page.evaluate(() => { window.failIndexed = false; });
    await back.click();
    await page.waitForFunction(() => calls.includes('close'));
    assert.deepEqual(await page.evaluate(() => calls.slice(1)), [generator ? 'egpb-builder-return' : 'cpb-builder-return', 'close']);
    await page.reload();
    await page.locator('.card[data-id="not-saved"]').waitFor();
    await page.evaluate(() => {
      IDBObjectStore.prototype.put = () => { throw new Error('IndexedDB unavailable'); };
    });
    await importPoint('local-only');
    assert.equal(await page.evaluate(() => window.__PB_flushAutoStateSave()), true);
    await page.reload();
    await page.locator('.card[data-id="local-only"]').waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
  try {
    await exercise(browser, false);
    await exercise(browser, true);
    console.log('PASS Composition and Generator draft failure, retry without edits, restore and single-store saves');
  } finally {
    await browser.close();
  }
})();
