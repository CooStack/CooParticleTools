const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { join } = require('node:path');
const runtime = createRequire(join(process.env.COO_BROWSER_MODULES ||
  'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', '_tick_window.cjs'));
const { chromium } = runtime('playwright');
const base = process.env.COO_TEST_URL || 'http://127.0.0.1:7597';
const button = (page, name) => page.getByRole('button', { name, exact: true });

async function verifyTravel(page, from, to) {
  const result = await page.waitForFunction(() => {
    const animations = document.getAnimations();
    const group = animations.find(a => a.effect.pseudoElement === '::view-transition-group(tick-window)');
    if (!group) return;
    const frames = group.effect.getKeyframes();
    return {
      root: animations.some(a => a.effect.pseudoElement?.endsWith('(root)')),
      dimensions: frames.map(frame => [parseFloat(frame.width), parseFloat(frame.height),
        new DOMMatrix(frame.transform).e, new DOMMatrix(frame.transform).f])
    };
  });
  const { root, dimensions } = await result.jsonValue();
  assert.equal(root, false);
  for (const [index, rect] of [from, to].entries()) {
    const expected = [rect.width, rect.height, rect.x, rect.y];
    assert.ok(dimensions[index].every((v, i) => Math.abs(v - expected[i]) < 2), JSON.stringify({ expected, dimensions }));
  }
  await page.waitForFunction(() => !document.activeViewTransition);
}

(async () => {
  const browser = await chromium.launch({ channel: 'msedge' });
  try {
    const page = await browser.newPage({ viewport: { width: 1536, height: 980 }, reducedMotion: 'no-preference' });
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${base}/generator`);
    await button(page, '每 Tick 行为').click();
    const card = page.locator('.tick-actions:visible');
    const dialog = page.getByRole('dialog', { name: 'Tick 流程' });
    const open = button(card, '展开积木');
    await card.locator('.snap-empty').waitFor();
    await open.scrollIntoViewIfNeeded();
    const inline = card.locator('.tick-inline');
    const origin = await inline.boundingBox();
    const scene = page.locator('.tick-workspace:visible .block-scene');
    const camera = () => scene.locator('.blocklyBlockCanvas').evaluate(el => {
      const { a, e, f } = el.getCTM();
      return [a, e, f].map(value => Math.round(value * 1000) / 1000);
    });
    await button(card, '放大积木').click();
    const scales = await scene.evaluate(async el => {
      const canvas = el.querySelector('.blocklyBlockCanvas');
      const samples = [];
      while (el.hasAttribute('data-zooming')) {
        await new Promise(requestAnimationFrame);
        samples.push(canvas.getCTM().a);
      }
      return samples;
    });
    assert.ok(scales.some(s => s > 1 && s < 1.099), JSON.stringify(scales));
    const cameraBefore = await camera();
    assert.equal(cameraBefore[0], 1.1);
    for (const dismiss of ['escape', 'click']) {
      await open.click();
      await dialog.waitFor();
      const expanded = await dialog.boundingBox();
      assert.ok(expanded.width > 2 * origin.width);
      await verifyTravel(page, origin, expanded);
      assert.ok(await dialog.evaluate(el => el.contains(document.activeElement)));
      if (dismiss === 'escape') await page.keyboard.press('Escape');
      else await button(dialog, '关闭积木').click();
      await dialog.waitFor({ state: 'hidden' });
      await verifyTravel(page, expanded, origin);
      assert.deepEqual(await camera(), cameraBefore);
      assert.ok(await open.evaluate(el => el === document.activeElement));
    }
    for (const [level, reduced] of [['low', false], ['none', false], ['full', true]]) {
      await page.evaluate(value => document.documentElement.dataset.motion = value, level);
      await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
      await open.click();
      await dialog.waitFor();
      assert.equal(await page.evaluate(() => Boolean(document.activeViewTransition)), false);
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
    }
    assert.deepEqual(errors, []);
    console.log('PASS Tick window: real geometry in both directions, focus, zoom, Escape, click and all motion levels');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
