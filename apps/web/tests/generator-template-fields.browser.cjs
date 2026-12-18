const assert = require('node:assert/strict');
const { mkdir } = require('node:fs/promises');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');

const storageKey = 'vue_emitter_generator_state_v2';

async function assertColorLayout(color, columns = 3) {
  const grid = color.locator('.color-channel-grid');
  const layout = await grid.evaluate(el => ({
    display: getComputedStyle(el).display,
    columns: getComputedStyle(el).gridTemplateColumns.split(' ').length,
    channels: [...el.children].map(child => {
      const r = child.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width };
    }),
    fits: el.scrollWidth <= el.clientWidth + 1
  }));
  assert.equal(layout.display, 'grid');
  assert.equal(layout.columns, columns);
  assert.equal(layout.channels.length, 3);
  assert.ok(layout.fits, 'RGB controls must not overflow their container');
  if (columns === 3) {
    assert.ok(layout.channels.every(channel => Math.abs(channel.y - layout.channels[0].y) < 1));
    assert.ok(layout.channels[0].x < layout.channels[1].x && layout.channels[1].x < layout.channels[2].x);
  } else {
    assert.ok(layout.channels[0].y < layout.channels[1].y && layout.channels[1].y < layout.channels[2].y);
  }
  const picker = await color.locator('.color-picker-input').boundingBox();
  const text = await color.locator('.color-text-input').boundingBox();
  assert.ok(Math.abs(picker.y + picker.height - text.y - text.height) < 1);
  assert.ok(text.x >= picker.x + picker.width, 'Swatch and color text share a row');
}

(async () => {
  const { createGeneratorProject } = await import(pathToFileURL(resolve(__dirname, '../src/modules/generator/defaults.js')));
  const { createRespawnStage, createRespawnSuccessor } = await import(pathToFileURL(resolve(__dirname, '../src/modules/generator/death-respawn.js')));
  const project = createGeneratorProject();
  project.leftTab = 'death';
  project.deathRespawn.enabled = true;
  const template = project.emitters[0];
  const stage = createRespawnStage(template.id);
  stage.successors.push(createRespawnSuccessor(template.id));
  project.deathRespawn.stages = [stage];
  const output = resolve(__dirname, '../../../test-results/generator-template-fields');
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1480, height: 980 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(({ key, value }) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(value));
    }, { key: storageKey, value: project });
    await page.goto(`${process.env.COO_TEST_URL || 'http://127.0.0.1:7606'}/generator`);
    const editor = page.locator('.death-respawn-editor');
    await editor.waitFor({ state: 'visible' });
    const fields = editor.locator('.template-fields').first();
    const effect = fields.getByText('Effect', { exact: true }).locator('..').getByRole('combobox');
    await effect.focus();
    const suggestions = page.locator('.generator-autocomplete-listbox');
    await suggestions.waitFor({ state: 'visible' });
    assert.equal(await effect.getAttribute('aria-expanded'), 'true');
    await effect.fill('Control');
    assert.ok(await suggestions.getByRole('option').count() > 1);
    await effect.fill('ControlableCloud');
    await suggestions.getByRole('option', { name: 'ControlableCloudEffect', exact: true }).click();
    assert.equal(await effect.inputValue(), 'ControlableCloudEffect');
    await effect.fill('ControlableEndRod');
    await effect.press('Enter');
    assert.equal(await effect.inputValue(), 'ControlableEndRodEffect');
    await effect.fill('ControlableCloud');
    await effect.press('Tab');
    assert.equal(await effect.inputValue(), 'ControlableCloudEffect');
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key)).deathRespawn.stages[0].successors[0].overrides['render.effectClass'] === 'ControlableCloudEffect', storageKey);
    const read = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), storageKey);
    let saved = await read();
    assert.equal(saved.emitters[0].render.effectClass, template.render.effectClass);
    assert.equal(saved.deathRespawn.stages[0].successors[1].overrides['render.effectClass'], undefined);
    assert.ok(!saved.deathRespawn.stages[0].successors[0].bindings?.['render.effectClass']);

    const color = fields.locator('.bindable-color-vector-row').first();
    await color.scrollIntoViewIfNeeded();
    await assertColorLayout(color);
    const red = color.locator('.color-channel-number').first().locator('input');
    await red.fill('64');
    await red.press('Tab');
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key)).deathRespawn.stages[0].successors[0].overrides['particle.colorStart'] === '#40ffff', storageKey);
    assert.equal(await color.locator('.color-text-input').inputValue(), '64, 255, 255');
    assert.equal(await color.locator('.color-picker-input').inputValue(), '#40ffff');
    saved = await read();
    assert.equal(saved.emitters[0].particle.colorStart, template.particle.colorStart);
    assert.equal(saved.deathRespawn.stages[0].successors[1].overrides['particle.colorStart'], undefined);
    await fields.getByLabel('颜色渐变', { exact: true }).check();
    await assertColorLayout(fields.locator('.bindable-color-vector-row').nth(1));
    await page.screenshot({ path: resolve(output, 'death-color-desktop.png') });
    await effect.fill('Controlable');
    await suggestions.waitFor({ state: 'visible' });
    assert.ok(await suggestions.evaluate(el => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + 20, r.y + 20));
    }), 'Completion must be visible above dock panels');
    await page.screenshot({ path: resolve(output, 'death-effect-desktop.png') });
    await effect.press('Escape');
    assert.equal(await suggestions.count(), 0);
    await effect.fill('CustomParticleEffect');
    await effect.press('Tab');
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key)).deathRespawn.stages[0].successors[0].overrides['render.effectClass'] === 'CustomParticleEffect', storageKey);
    await page.reload();
    await editor.waitFor({ state: 'visible' });
    assert.equal(await effect.inputValue(), 'CustomParticleEffect');
    assert.equal(await red.inputValue(), '64');

    await page.setViewportSize({ width: 390, height: 844 });
    await editor.waitFor({ state: 'visible' });
    await color.scrollIntoViewIfNeeded();
    const constant = color.locator('.bindable-color-constant');
    const width = (await constant.boundingBox()).width;
    await assertColorLayout(color, width <= 239 ? 1 : 3);
    await page.screenshot({ path: resolve(output, 'death-color-mobile.png') });
    await page.setViewportSize({ width: 1480, height: 980 });
    await constant.evaluate(el => { el.style.width = '220px'; });
    await assertColorLayout(color, 1);
    await constant.evaluate(el => { el.style.removeProperty('width'); });
    await assertColorLayout(color);

    await page.locator('.generator-topbar').getByRole('button', { name: '返回发射器', exact: true }).click();
    const categories = page.locator('.inspector-categories');
    await categories.getByRole('button', { name: '形状', exact: true }).click();
    const shape = page.locator('.base-param-grid');
    const rootEffect = shape.getByText('Effect', { exact: true }).locator('..').getByRole('combobox');
    await rootEffect.fill('ControlableCloud');
    await suggestions.getByRole('option', { name: 'ControlableCloudEffect', exact: true }).click();
    assert.equal(await rootEffect.inputValue(), 'ControlableCloudEffect');
    const renderType = shape.getByText('RenderType', { exact: true }).locator('..').getByRole('combobox');
    await renderType.fill('PARTICLE_SHEET_LIT');
    await renderType.press('Enter');
    assert.equal(await renderType.inputValue(), 'PARTICLE_SHEET_LIT');
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key)).emitters[0].render.textureSheet === 'PARTICLE_SHEET_LIT', storageKey);
    await categories.getByRole('button', { name: '外观', exact: true }).click();
    const appearanceColor = page.locator('.generator-right .bindable-color-vector-row:visible').first();
    assert.equal(await appearanceColor.locator('.color-text-input').count(), 1);
    assert.equal(await appearanceColor.locator('.color-channel-grid').count(), 0);
    assert.deepEqual(errors, []);
    console.log('PASS Effect focus/filter/click/Enter/Tab/Escape/custom value, isolated overrides and reload, nested RGB layout/editing, container fallback, desktop/mobile, emitter Effect/RenderType regression');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
