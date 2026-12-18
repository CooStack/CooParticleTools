const assert = require('node:assert/strict');
const { mkdtemp } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { createRequire } = require('node:module');
const runtime = createRequire(join(process.env.COO_BROWSER_MODULES
  || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', '_test.cjs'));
const { chromium } = runtime('playwright');
const base = process.env.COO_TEST_URL || 'http://127.0.0.1:5186';
const endRod = '[data-preview-value="ControlableEndRodEffect"]';
const cherry = '[data-preview-value="ControlableCherryLeavesEffect"]';

async function assertFits(dialog) {
  assert.ok(await dialog.evaluate(node => {
    const { left, right, top, bottom } = node.getBoundingClientRect();
    return left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight
      && node.scrollWidth <= node.clientWidth + 1;
  }));
}

(async () => {
  const output = await mkdtemp(join(tmpdir(), 'coo-particle-gallery-'));
  const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1460, height: 920 }, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${base}/generator`);
    await page.getByRole('button', { name: '外观', exact: true }).click();
    const effect = page.getByRole('button', { name: '预览 Effect', exact: true });
    await effect.click();
    const gallery = page.locator('dialog.particle-gallery');
    const endRodImage = gallery.locator(`${endRod} img`);
    await endRodImage.waitFor();
    assert.ok(await gallery.locator('[data-preview-value]').count() > 80);
    assert.match(await endRodImage.getAttribute('src'), /glitter_7\.png$/);
    const tick = gallery.getByRole('spinbutton', { name: '预览 Tick' });
    await tick.fill('100');
    assert.match(await endRodImage.getAttribute('src'), /glitter_0\.png$/);
    await gallery.getByRole('button', { name: '回到起点' }).click();
    await gallery.getByRole('button', { name: '播放', exact: true }).click();
    await page.waitForFunction(() => Number(document.querySelector('dialog [aria-label="预览 Tick"]').value) > 0);
    await gallery.getByRole('button', { name: '暂停', exact: true }).click();
    await assertFits(gallery);
    await gallery.screenshot({ path: join(output, 'effect-desktop.png') });
    await gallery.getByRole('searchbox').fill('cherry');
    assert.equal(await gallery.locator('[data-preview-value]').count(), 1);
    await gallery.locator(cherry).click();
    await gallery.getByRole('button', { name: '应用', exact: true }).click();
    await gallery.waitFor({ state: 'hidden' });
    assert.equal(await effect.evaluate(node => node.parentElement.querySelector('input').value), 'ControlableCherryLeavesEffect');
    assert.ok(await effect.evaluate(node => node === document.activeElement));

    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await effect.click();
    await page.waitForFunction(() => Number(document.querySelector('dialog [aria-label="预览 Tick"]')?.value) >= 3);
    await page.keyboard.press('Escape');
    await gallery.waitFor({ state: 'hidden' });
    await page.emulateMedia({ reducedMotion: 'reduce' });

    const render = page.getByRole('button', { name: '预览 RenderType', exact: true });
    await render.click();
    await gallery.locator('canvas').first().waitFor();
    const pixels = await gallery.locator('canvas').evaluateAll(nodes => Object.fromEntries(nodes.map(node => [
      node.closest('button').dataset.previewValue,
      node.toDataURL()
    ])));
    assert.notEqual(pixels.NO_RENDER, pixels.PARTICLE_SHEET_TRANSLUCENT);
    assert.notEqual(pixels.ADDITION_BLEND_TRANSLUCENT, pixels.ADDITION_BLEND_TRANSLUCENT_NOT_HDR);
    assert.notEqual(pixels.ADDITION_BLEND_TRANSLUCENT, pixels.ADDITION_BLEND_TRANSLUCENT_NO_DEPTH_WRITE);
    await gallery.screenshot({ path: join(output, 'render-desktop.png') });
    await page.setViewportSize({ width: 390, height: 740 });
    await assertFits(gallery);
    await gallery.screenshot({ path: join(output, 'render-mobile.png') });
    await gallery.locator('[data-preview-value="ADDITION_BLEND_TRANSLUCENT"]').click();
    await gallery.getByRole('button', { name: '应用', exact: true }).click();
    await gallery.waitFor({ state: 'hidden' });
    await page.setViewportSize({ width: 1460, height: 920 });
    assert.equal(await render.evaluate(node => node.parentElement.querySelector('input').value), 'ADDITION_BLEND_TRANSLUCENT');

    await page.goto(`${base}/composition`);
    const frame = page.frameLocator('.editor-page-frame');
    await frame.locator('html[data-editor-ready="true"]').waitFor();
    const card = frame.locator('#cardsRoot');
    await card.getByRole('button', { name: '预览 Effect', exact: true }).first().click();
    const compositionGallery = frame.locator('dialog.particle-gallery');
    await compositionGallery.locator(cherry).click();
    await compositionGallery.getByRole('button', { name: '应用', exact: true }).click();
    await compositionGallery.waitFor({ state: 'hidden' });
    assert.equal(await card.locator('select[data-card-field="singleEffectClass"]').first().inputValue(), 'ControlableCherryLeavesEffect');
    await card.getByRole('button', { name: '预览 Effect', exact: true }).first().click();
    await compositionGallery.locator(endRod).click();
    await page.keyboard.press('Escape');
    await compositionGallery.waitFor({ state: 'hidden' });
    assert.equal(await card.locator('select[data-card-field="singleEffectClass"]').first().inputValue(), 'ControlableCherryLeavesEffect');

    await frame.locator('.dv-tab').filter({ hasText: '项目设置' }).click();
    await frame.locator('#chkGlobalCParticle').check();
    await frame.locator('.dv-tab').filter({ hasText: /^属性$/ }).click();
    await card.getByRole('button', { name: '预览 Effect', exact: true }).first().click();
    await compositionGallery.locator(endRod).click();
    await compositionGallery.getByRole('button', { name: '应用', exact: true }).click();
    await compositionGallery.waitFor({ state: 'hidden' });
    assert.equal(await card.locator('select[data-card-field="singleEffectClass"]').first().inputValue(), 'ControlableEndRodEffect');
    await card.getByRole('button', { name: '预览 RenderType', exact: true }).first().click();
    await compositionGallery.locator('[data-preview-value="ADDITION_BLEND_NOT_HDR"]').click();
    await compositionGallery.getByRole('button', { name: '应用', exact: true }).click();
    await compositionGallery.waitFor({ state: 'hidden' });
    assert.equal(await card.locator('select[data-card-field="cparticleRenderLayer"]').first().inputValue(), 'ADDITION_BLEND_NOT_HDR');

    assert.deepEqual(errors, []);
    console.log(`PASS particle gallery playback, selection, render pixels, responsive layout and Composition event contract. Screenshots: ${output}`);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
