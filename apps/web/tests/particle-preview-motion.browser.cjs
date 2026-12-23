const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { join } = require('node:path');
const runtime = createRequire(join(process.env.COO_BROWSER_MODULES ||
  'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', '_gallery.cjs'));
const { chromium } = runtime('playwright');
const base = process.env.COO_TEST_URL || 'http://127.0.0.1:7597';

async function checkGallery(page, host, name, dismiss, level) {
  const trigger = host.getByRole('button', { name: `预览 ${name}`, exact: true }).first();
  const doc = host.locator('html');
  await doc.evaluate((root, level) => {
    root.dataset.motion = level;
    root.ownerDocument.defaultView.gallerySamples = [];
  }, level);
  await trigger.click();
  const dialog = host.locator('dialog.particle-gallery');
  const tile = dialog.locator('[data-preview-value][aria-pressed="false"]').first();
  await tile.click();
  if (dismiss === 'Escape') await page.keyboard.press('Escape');
  else await dialog.getByRole('button', { name: dismiss, exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  if (host === page) assert.ok(await trigger.evaluate(button => document.activeElement === button), 'return focus');
  const samples = await doc.evaluate(root => root.ownerDocument.defaultView.gallerySamples);
  if (level === 'none') return assert.deepEqual(samples, []);
  assert.deepEqual(samples.map(frame => frame.closing), [false, true], JSON.stringify(samples));
  for (const sample of samples) {
    assert.ok(sample.scale > (level === 'full' ? .55 : .985) && sample.scale < 1, JSON.stringify(sample));
    assert.ok(sample.opacity > 0 && sample.opacity < 1, JSON.stringify(sample));
    if (level === 'full') assert.ok(sample.scale < .98, JSON.stringify(sample));
  }
}

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1460, height: 920 }, reducedMotion: 'no-preference' });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      document.addEventListener('transitionrun', event => {
        if (event.propertyName !== 'scale' || !event.target.matches('dialog.particle-gallery[open]')) return;
        const panel = event.target;
        for (const animation of panel.getAnimations()) {
          if (animation instanceof CSSTransition) animation.currentTime = animation.effect.getTiming().duration / 2;
        }
        const style = getComputedStyle(panel);
        window.gallerySamples.push({ closing: panel.inert, scale: parseFloat(style.scale), opacity: +style.opacity });
      });
    });
    await page.goto(`${base}/generator`);
    await page.getByRole('button', { name: '外观', exact: true }).click();
    for (const level of ['full', 'low', 'none']) {
      await checkGallery(page, page, 'Effect', '应用', level);
      await checkGallery(page, page, 'RenderType', '关闭预览', level);
      await checkGallery(page, page, 'Effect', 'Escape', level);
    }
    await page.goto(`${base}/composition`);
    const frame = page.frameLocator('iframe.editor-page-frame');
    await frame.locator('html[data-editor-ready="true"]').waitFor();
    await checkGallery(page, frame, 'Effect', '关闭预览', 'full');
    await frame.locator('.dv-tab').filter({ hasText: '项目设置' }).click();
    await frame.locator('#chkGlobalCParticle').check();
    await frame.locator('.dv-tab').filter({ hasText: /^属性$/ }).click();
    await checkGallery(page, frame, 'RenderType', '应用', 'full');
    await checkGallery(page, frame, 'RenderType', 'Escape', 'full');
    assert.deepEqual(errors, []);
    console.log('PASS gallery motion: generator, composition, midpoint, apply, close, Escape, full/low/none');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
