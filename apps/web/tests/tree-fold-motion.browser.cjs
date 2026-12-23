const assert = require('node:assert/strict');
const { join } = require('node:path');
const { createRequire } = require('node:module');
const runtime = createRequire(join(process.env.COO_BROWSER_MODULES ||
  'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', '_motion.cjs'));
const { chromium } = runtime('playwright');
const base = process.env.COO_TEST_URL || 'http://127.0.0.1:7597';

async function flatTrees(page) {
  await page.goto(`${base}/workbench`);
  await page.evaluate(async () => {
    const { createApp } = await import('/node_modules/.vite/deps/vue.js');
    const { default: ProjectTree } = await import('/src/components/ParticleProjectTree.vue');
    const { default: DisplayTree } = await import('/src/components/display/DisplaySceneTree.vue');
    const { buildDisplayTree } = await import('/src/modules/display/tree.ts');
    const root = document.createElement('div');
    root.style.cssText = 'position:fixed;inset:0;z-index:9999';
    document.body.append(root);
    const tree = { name: 'demo', packageName: 'demo', folders: [], files: [{ name: 'wave.cpe', filePath: 'wave.cpe' }] };
    createApp(ProjectTree, { modules: [{ path: 'common', packageName: 'demo', tree }] }).mount(root.appendChild(document.createElement('div')));
    const nodes = [{ id: 'a', name: '组', kind: 'group' }, { id: 'b', name: '物品', kind: 'item', parentId: 'a' }];
    createApp(DisplayTree, { project: { nodes }, tree: buildDisplayTree(nodes, []), selection: [], evaluated: false })
      .mount(root.appendChild(document.createElement('div')));
  });
  for (const [trigger, child] of [
    ['.kind-module', '.project-tree-row[aria-level="2"]'],
    ['button.display-tree-disclosure', '.display-tree-row[aria-level="3"]']
  ]) {
    const height = (await page.locator(child).boundingBox()).height;
    for (const mode of ['full', 'low', 'none']) {
      for (const closing of [true, false]) {
        const mid = await page.evaluate(async ({ trigger, child, mode }) => {
          document.documentElement.dataset.motion = mode;
          document.querySelector(trigger).click();
          await Promise.resolve();
          const el = document.querySelector(child);
          if (!el) return null;
          const animation = el.getAnimations().find(a => a.effect.getKeyframes().some(k => k.height));
          if (animation) {
            animation.pause();
            animation.currentTime = animation.effect.getTiming().duration / 2;
          }
          const result = { height: el.getBoundingClientRect().height, inert: el.inert };
          animation?.finish();
          return result;
        }, { trigger, child, mode });
        if (mode === 'full') {
          assert.ok(mid && mid.height > 0 && mid.height < height, `${trigger} ${closing}: ${JSON.stringify(mid)}`);
          assert.equal(mid.inert, closing);
        } else assert.deepEqual(mid, closing ? null : { height, inert: false });
        await page.locator(child).waitFor({ state: closing ? 'detached' : 'visible' });
      }
    }
  }
}

async function editorTrees(page) {
  await page.addInitScript(() => localStorage.setItem('pb_state_v1', JSON.stringify({ root: { children: [
    { id: 'parent', kind: 'add_builder', params: {}, children: [{ id: 'child', kind: 'add_circle', params: { r: 2, count: 12 } }] }
  ] } })));
  await page.goto(`${base}/editors/pointsbuilder.html`);
  const children = page.locator('[data-id="parent"] + .pb-tree-children');
  await page.locator('.coo-editor-islands').waitFor();
  await page.waitForFunction(() => document.querySelector('[data-id="parent"] + .pb-tree-children')?.offsetHeight > 24);
  const height = await children.evaluate(el => el.offsetHeight);
  for (const closed of [true, false]) {
    const sample = await children.evaluate(el => {
      el.previousElementSibling.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      const animation = el.getAnimations().find(a => a.effect.getKeyframes().some(k => k.height));
      animation.pause();
      animation.currentTime = animation.effect.getTiming().duration / 2;
      const result = { height: el.offsetHeight, inert: el.inert };
      animation.finish();
      return result;
    });
    assert.equal(sample.inert, closed);
    assert.ok(sample.height > 0 && sample.height < height, JSON.stringify({closed, height, sample}));
  }
  await page.goto(`${base}/editors/composition_builder.html`);
  await page.locator('.composition-tree-pick').first().waitFor();
  await page.locator('.coo-editor-islands').waitFor();
  await page.getByRole('button', { name: '添加合成', exact: true }).click();
  await page.locator('.tree-disclosure').last().waitFor();
  for (const trigger of [page.locator('.subgroup-toggle:visible').first(), page.locator('.tree-disclosure').last()]) {
    for (const closed of [true, false]) {
      const sample = await trigger.evaluate(async el => {
        const fold = el.parentElement.nextElementSibling;
        el.click();
        await Promise.resolve();
        const animation = fold.getAnimations().find(a => a.transitionProperty === 'grid-template-rows');
        animation.pause();
        animation.currentTime = animation.effect.getTiming().duration / 2;
        const result = { height: fold.getBoundingClientRect().height, full: fold.firstElementChild.scrollHeight, inert: fold.inert };
        animation.finish();
        return result;
      });
      assert.equal(sample.inert, closed);
      assert.ok(sample.height > 0 && sample.height < sample.full);
    }
  }
}

(async () => {
  const browser = await chromium.launch({ channel: 'msedge' });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 940 }, reducedMotion: 'no-preference' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(8000);
    await flatTrees(page);
    await editorTrees(page);
    assert.deepEqual(errors, []);
    console.log('PASS project, display, PointsBuilder, composition hierarchy and inspector folds');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
