const assert = require('node:assert/strict');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { createRequire } = require('node:module');
const runtime = createRequire(join(process.env.COO_BROWSER_MODULES
  || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', '_editor_islands.cjs'));
const { chromium } = runtime('playwright');
const base = process.env.COO_TEST_URL || 'http://127.0.0.1:7612';

async function checkLens(page) {
  const probe = await page.evaluateHandle(() => {
    const root = document.querySelector('.coo-editor-islands');
    const test = document.createElement('div');
    test.style.cssText = 'position:fixed;left:12px;top:100px;z-index:99999;width:300px;height:180px;'
      + 'background:repeating-linear-gradient(90deg, #15272a 0 12px, #e1fbff 12px 24px)';
    const lens = document.createElement('div');
    lens.className = 'viewport-island viewport-tool-surface';
    lens.style.cssText = 'position:absolute;inset:10px;background:none;border:0;box-shadow:none;--cp-glass-blur:0px';
    test.append(lens);
    root.append(test);
    return test;
  });
  const clip = await probe.asElement().boundingBox();
  const displaced = await page.screenshot({ clip });
  await probe.evaluate(node => { node.firstElementChild.style.backdropFilter = 'saturate(145%)'; });
  const plain = await page.screenshot({ clip });
  const changed = await page.evaluate(async ([a, b]) => {
    const read = async bytes => {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)]));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(bitmap, 0, 0);
      return ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
    };
    const [first, second] = await Promise.all([read(a), read(b)]);
    let count = 0;
    for (let i = 0; i < first.length; i += 4) if (Math.abs(first[i] - second[i]) > 30) count++;
    return count;
  }, [[...displaced], [...plain]]);
  await probe.evaluate(node => node.remove());
  assert.ok(changed > 500, `lens bends the backdrop stripe positions (${changed} pixels changed)`);
}

async function checkFold(toggle, body, page) {
  const openHeight = (await body.boundingBox()).height;
  assert.ok(openHeight > 24);
  await body.evaluate(node => {
    const sample = event => {
      if (event.propertyName !== 'grid-template-rows') return;
      node.removeEventListener('transitionrun', sample);
      const size = node.getAnimations().find(animation => animation.transitionProperty === event.propertyName);
      size.pause();
      size.currentTime = 100;
      node.dataset.sampledFoldHeight = node.getBoundingClientRect().height;
      size.play();
    };
    node.addEventListener('transitionrun', sample);
  });
  await toggle.press('Enter');
  await page.waitForFunction(node => node.hasAttribute('data-sampled-fold-height'), await body.elementHandle());
  const during = Number(await body.getAttribute('data-sampled-fold-height'));
  assert.ok(during > 0 && during < openHeight, `${during} should be inside (0, ${openHeight})`);
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(await body.getAttribute('inert'), '');
  await toggle.press('Enter');
  await page.waitForFunction(node => node.getBoundingClientRect().height > 24 && !node.inert, await body.elementHandle());
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await toggle.press('Enter');
  assert.equal((await body.boundingBox())?.height ?? 0, 0);
  await toggle.press('Enter');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-webgl', '--ignore-gpu-blocklist'] });
  try {
    for (const [route, width] of [['generator', 1600], ['generator', 390], ['editors/composition_builder.html', 1600], ['editors/pointsbuilder.html', 1600]]) {
      const page = await browser.newPage({ viewport: { width, height: 940 } });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.addInitScript(() => localStorage.setItem('coo-particles:app-theme', 'glass-dark-green'));
      if (route.includes('pointsbuilder')) {
        await page.addInitScript(() => localStorage.setItem('pb_state_v1', JSON.stringify({
          root: { children: [{ id: 'parent', kind: 'add_builder', params: {},
            children: [{ id: 'child', kind: 'add_circle', params: { r: 2, count: 12 } }] }] }
        })));
      }
      await page.goto(`${base}/${route}`);
      const workspace = page.locator('.coo-editor-islands');
      await workspace.waitFor();
      const header = page.locator('.dv-tabs-and-actions-container:visible').first();
      const separation = await header.evaluate(node => {
        const style = getComputedStyle(node);
        const group = getComputedStyle(node.parentElement);
        return { gap: parseFloat(style.marginBottom), radius: parseFloat(style.borderTopLeftRadius), frame: group.backgroundColor };
      });
      assert.ok(separation.gap >= 6 && separation.radius > 0);
      assert.equal(separation.frame, 'rgba(0, 0, 0, 0)');

      if (route === 'generator') {
        if (width === 390) await page.getByRole('navigation', { name: '发射器面板' }).getByRole('button', { name: '配置' }).click();
        const group = page.getByRole('navigation', { name: '发射器属性分类' });
        await group.evaluate(node => {
          const observer = new MutationObserver(() => {
            if (!node.querySelector('.liquid-tab-fusion g[filter] rect')) return;
            node.dataset.fusionObserved = 'yes';
            observer.disconnect();
          });
          observer.observe(node, { childList: true });
        });
        await group.getByRole('button', { name: '形状', exact: true }).click();
        await page.waitForFunction(() => document.querySelector('.inspector-categories')?.dataset.fusionObserved === 'yes');
        await group.getByRole('button', { name: '运动', exact: true }).click();
        const blocks = page.locator('.collision-blocks');
        await blocks.getByRole('button', { name: '添加碰撞块' }).click();
        const vectors = await blocks.locator('.block-fields > div').evaluateAll(rows => rows.map(row => {
          const label = row.firstElementChild.getBoundingClientRect();
          const fields = [...row.querySelectorAll('.vector-input__cell')].map(cell => ({
            axis: cell.firstElementChild.getBoundingClientRect().toJSON(),
            field: cell.lastElementChild.getBoundingClientRect().toJSON()
          }));
          return { label: label.toJSON(), fields };
        }));
        for (const { label, fields } of vectors) {
          assert.equal(fields.length, 3);
          assert.ok(fields.every(({ axis, field }) => axis.right <= field.left && axis.top < field.bottom));
          assert.ok(fields.every(({ field }) => Math.abs(field.top - fields[0].field.top) < 1));
          if (width > 390) assert.ok(label.right < fields[0].axis.left && label.top < fields[0].field.bottom);
        }
        await checkFold(blocks.locator('.collapsible-card__toggle'), blocks.locator('.editor-fold'), page);
        await blocks.screenshot({ path: join(tmpdir(), `coo-islands-collision-${width}.png`) });
        if (width > 390) {
          await checkLens(page);
          await page.getByRole('button', { name: '设置', exact: true }).click();
          await page.locator('.generator-settings-modal').waitFor();
          await page.locator('.generator-settings-modal').evaluate(node => Promise.all(node.getAnimations().map(animation => animation.finished)));
          await page.screenshot({ path: join(tmpdir(), 'coo-islands-settings.png') });
          await page.emulateMedia({ contrast: 'more' });
          assert.equal(await page.locator('.generator-settings-modal').evaluate(node => getComputedStyle(node).backdropFilter), 'none');
        }
      } else if (route.includes('composition')) {
        await page.getByRole('button', { name: '添加合成', exact: true }).click();
        await page.locator('.composition-tree-row.selected').getByRole('button', { name: '添加子卡片' }).click();
        await page.getByRole('menuitem', { name: '粒子', exact: true }).click();
        const subgroup = page.locator('.node-inspector-body .subgroup').filter({ hasText: '粒子初始化' });
        await checkFold(subgroup.locator('.subgroup-toggle'), subgroup.locator('.editor-fold'), page);
        const toggle = page.locator('.tree-disclosure').last();
        await checkFold(toggle, toggle.locator('xpath=../following-sibling::div[1]'), page);
        await page.screenshot({ path: join(tmpdir(), 'coo-islands-composition.png') });
      } else {
        assert.ok(await page.locator('.builder-column-title').evaluate(node => parseFloat(getComputedStyle(node).borderRadius) > 0));
        const toggle = page.locator('[data-id="parent"] .tree-toggle-btn');
        const children = page.locator('[data-id="parent"] + .pb-tree-children');
        await children.waitFor();
        const fullHeight = (await children.boundingBox()).height;
        await children.evaluate(node => {
          const original = node.animate;
          node.animate = function (...args) {
            const animation = original.apply(this, args);
            animation.currentTime = 100;
            this.dataset.sampledFoldHeight = this.getBoundingClientRect().height;
            return animation;
          };
        });
        await toggle.press('Enter');
        const during = Number(await children.getAttribute('data-sampled-fold-height'));
        assert.ok(during > 0 && during < fullHeight, `${during} should be inside (0, ${fullHeight})`);
        assert.equal(await children.getAttribute('inert'), '');
        await children.waitFor({ state: 'hidden' });
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await toggle.press('Enter');
        assert.equal(await children.getAttribute('inert'), null);
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await page.screenshot({ path: join(tmpdir(), 'coo-islands-pointsbuilder.png') });
      }
      assert.deepEqual(errors, []);
      await page.close();
      console.log(`PASS ${route} (${width}px)`);
    }
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
