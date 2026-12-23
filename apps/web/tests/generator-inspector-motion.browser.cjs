const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { join } = require('node:path');
const runtime = createRequire(join(process.env.COO_BROWSER_MODULES ||
  'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', '_generator.cjs'));
const { chromium } = runtime('playwright');
const base = process.env.COO_TEST_URL || 'http://127.0.0.1:7597';

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${base}/generator`);
    await page.getByRole('button', { name: '增加发射器' }).click();
    for (const [level, reduced] of [['full', false], ['low', false], ['none', false], ['full', true]]) {
      await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
      const observed = await page.evaluate(async level => {
        const $ = selector => document.querySelector(selector);
        const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
        document.documentElement.dataset.motion = level;
        await frame();
        const stack = $('.emitter-dock-tab.emitter-inspector-stack');
        const reveal = () => stack.getAnimations().some(a => a.effect.getKeyframes()[0].translate === '0px 10px');
        $('.inspector-categories button:not(.primary)').click();
        await Promise.resolve();
        const category = reveal();
        $('.emitter-list-card:not(.selected) .card-main').click();
        await Promise.resolve();
        const selection = reveal();
        await frame();
        await frame();
        const fold = $('.emitter-list-card.selected .emitter-tools').getAnimations().some(a => a.transitionProperty === 'grid-template-rows');
        return { category, selection, fold };
      }, level);
      const full = level === 'full' && !reduced;
      assert.deepEqual(observed, { category: full, selection: full, fold: full }, `${level}, reduced=${reduced}`);
      await page.locator('.emitter-tools-leave-active').waitFor({ state: 'detached' });
      assert.equal(await page.getByRole('button', { name: '复制发射器' }).count(), 1);
    }
    assert.deepEqual(errors, []);
    console.log('PASS generator inspector: selections, tabs, tool folds and reduced motion');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
