const assert = require('node:assert/strict');
const { mkdir } = require('node:fs/promises');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');

async function checkSpacing(editor) {
  const toggle = editor.locator(':scope > .check-row input');
  for (const enabled of [false, true]) {
    await toggle.setChecked(enabled);
    const layout = await editor.evaluate(root => {
      const rect = selector => root.querySelector(selector).getBoundingClientRect();
      const panel = root.getBoundingClientRect();
      const heading = rect('.death-event-heading');
      const chip = rect('.chip');
      const row = rect(':scope > .check-row');
      const card = rect(':scope > .collapsible-card');
      const mode = rect('.legacy-death .field > span');
      const trigger = rect('.legacy-death .cp-select-trigger');
      const controls = [...root.querySelectorAll('.legacy-death .cp-select-trigger, .respawn-grid .numeric-input__field, .successor-section > .field .cp-select-trigger')];
      return {
        insets: [heading.top - panel.top, heading.left - panel.left, panel.right - heading.right, panel.bottom - card.bottom],
        chipRight: panel.right - chip.right,
        aligned: [rect(':scope > .check-row input').left - heading.left, card.left - heading.left,
          rect(':scope > .collapsible-card .collapsible-card__title').left - mode.left, rect('.legacy-death input').left - mode.left],
        gaps: [row.top - heading.bottom, rect(':scope > .check-row + *').top - row.bottom,
          rect('.legacy-death .field').top - rect('.legacy-death .check-row').bottom],
        modeGap: trigger.left - mode.right,
        disabled: root.querySelector('.legacy-death').disabled,
        controls: controls.map(node => {
          const style = getComputedStyle(node);
          const value = node.querySelector('.cp-select-value');
          return [node.getBoundingClientRect().height, value ? value.getBoundingClientRect().left - node.getBoundingClientRect().left : parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft)];
        }),
      };
    });
    assert.equal(layout.disabled, enabled);
    assert.ok(layout.insets.every(n => n >= 10 && Math.abs(n - layout.insets[0]) < 1) && layout.chipRight >= 10, JSON.stringify(layout));
    assert.ok(layout.aligned.every(n => Math.abs(n) < 1), JSON.stringify(layout));
    assert.ok(layout.gaps.every(n => n >= 10 && Math.abs(n - layout.gaps[0]) < 1), JSON.stringify(layout));
    assert.ok(layout.modeGap >= 6 && layout.modeGap <= 12, JSON.stringify(layout));
    assert.ok(enabled ? layout.controls.length >= 7 : layout.controls.length === 1);
    for (const control of layout.controls) assert.deepEqual(control, [34, 11]);
  }
}

(async () => {
  const { createGeneratorProject, createEmitterCard } = await import(pathToFileURL(resolve(__dirname, '../src/modules/generator/defaults.js')));
  const { createRespawnStage } = await import(pathToFileURL(resolve(__dirname, '../src/modules/generator/death-respawn.js')));
  const project = createGeneratorProject();
  project.leftTab = 'death';
  project.emitters.push(createEmitterCard({ id: 'gpu-child', name: 'GPU child', useGPU: true, enabled: false }));
  project.deathRespawn.enabled = true;
  project.deathRespawn.maxRespawns = 3;
  project.deathRespawn.stages = [createRespawnStage('gpu-child')];
  const output = resolve(__dirname, '../../../test-results/emitter-respawn');
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1480, height: 980 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(value => {
      localStorage.setItem('coo-particles:app-theme', 'glass-dark-blue');
      localStorage.setItem('vue_emitter_generator_state_v2', JSON.stringify(value));
    }, project);
    await page.goto(`${process.env.COO_TEST_URL || 'http://127.0.0.1:7606'}/generator`);
    const editor = page.locator('.death-respawn-editor');
    await editor.waitFor({ state: 'visible' });
    if (process.argv.includes('--spacing')) {
      await page.setViewportSize({ width: 3000, height: 1650 });
      const review = resolve(__dirname, '../../../layout-review');
      await mkdir(review, { recursive: true });
      for (const width of [745, 350]) {
        await editor.evaluate((root, width) => {
          root.closest('.emitter-inspector-stack').style.width = `${width}px`;
          root.style.width = `${width}px`;
        }, width);
        await checkSpacing(editor);
        for (const enabled of width === 745 ? [false, true] : [false]) {
          await editor.locator(':scope > .check-row input').setChecked(enabled);
          if (!enabled) await editor.locator('.legacy-death input').check();
          await editor.locator('.death-event-heading').evaluate(node => node.scrollIntoView({ block: 'start' }));
          await page.mouse.move(0, 0);
          const metrics = await editor.evaluate(root => {
            const box = selector => root.querySelector(selector).getBoundingClientRect();
            const label = box('.legacy-death .field > span');
            const control = box('.legacy-death .cp-select-trigger');
            const gaps = [...root.querySelectorAll(':scope > .check-row, .legacy-death .check-row, .respawn-content > .check-row')].map(row => {
              const text = document.createRange();
              text.selectNodeContents(row.lastChild);
              return text.getBoundingClientRect().left - row.firstElementChild.getBoundingClientRect().right;
            });
            return { gaps, overflow: root.scrollWidth - root.clientWidth, center: (label.top + label.bottom - control.top - control.bottom) / 2 };
          });
          console.log(width, enabled, metrics);
          assert.ok(Math.abs(metrics.center) < 1 && metrics.overflow <= 1);
          assert.ok(metrics.gaps.every(gap => gap >= 6 && gap === metrics.gaps[0]));
          const clip = await editor.boundingBox();
          assert.equal(clip.width, width);
          clip.height = Math.min(clip.height, 960);
          const state = enabled ? 'enabled' : width === 745 ? 'dark' : 'narrow';
          await page.screenshot({ clip, animations: 'disabled', path: resolve(review, `emitter-death-${state}.png`) });
        }
      }
      assert.deepEqual(errors, []);
      console.log('PASS death editor spacing at 745px and 350px, legacy and command modes');
      return;
    }
    assert.equal(await page.locator('.generator-context-label').innerText(), '死亡事件工作区');
    assert.equal(await page.locator('.generator-right .death-event-heading').count(), 1);
    await page.locator('.death-event-tree').waitFor({ state: 'visible' });
    for (let index = 0; index < 3; index++) {
      await page.locator('.generator-topbar').getByRole('button', { name: '返回发射器', exact: true }).click();
      await page.locator('.generator-context-label').filter({ hasText: '粒子发射器工作区' }).waitFor();
      await page.locator('.emitter-list-card').first().waitFor({ state: 'visible' });
      await page.locator('.inspector-categories').waitFor({ state: 'visible' });
      await page.locator('.view-switch').getByRole('button', { name: '路径', exact: true }).click();
      await page.locator('.path-inspector').waitFor({ state: 'visible' });
      await page.locator('.generator-topbar').getByRole('button', { name: '死亡事件', exact: true }).click();
      await page.locator('.generator-context-label').filter({ hasText: '死亡事件工作区' }).waitFor();
      await page.locator('.death-event-tree').waitFor({ state: 'visible' });
      await editor.waitFor({ state: 'visible' });
      assert.equal(await page.locator('.view-switch').count(), 1);
      assert.equal(await page.locator('.emitter-list-card').first().isVisible(), false);
      await page.locator('.dv-tab').filter({ hasText: /^死亡事件编辑$/ }).waitFor({ state: 'visible' });
    }
    await editor.getByRole('button', { name: '复制阶段', exact: true }).click();
    assert.equal(await editor.getByRole('button', { name: '复制阶段', exact: true }).count(), 2);
    await editor.getByRole('button', { name: '阶段上移', exact: true }).nth(1).click();
    await editor.getByRole('button', { name: '复制后继', exact: true }).first().click();
    assert.equal(await editor.locator('.successor-section').count(), 3);
    const life = editor.locator('.bindable-field').filter({ has: page.locator('span', { hasText: /^最短寿命 Tick$/ }) }).first().locator('input').first();
    await life.fill('42'); await life.press('Tab');
    const read = () => page.evaluate(() => JSON.parse(localStorage.getItem('vue_emitter_generator_state_v2')));
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('vue_emitter_generator_state_v2')).deathRespawn.stages[0].successors[0].overrides['particle.lifeMin'] === 42);
    let saved = await read();
    assert.equal(saved.emitters[1].particle.lifeMin, project.emitters[1].particle.lifeMin);
    assert.equal(saved.deathRespawn.stages[0].successors[1].overrides['particle.lifeMin'], undefined);
    await editor.getByLabel('maxRespawns', { exact: true }).fill('1');
    await editor.getByLabel('maxRespawns', { exact: true }).press('Tab');
    await editor.getByRole('alert').waitFor();
    assert.match(await editor.getByRole('alert').innerText(), /阶段数超过/);
    await editor.getByLabel('maxRespawns', { exact: true }).fill('3');
    await editor.getByLabel('maxRespawns', { exact: true }).press('Tab');
    await editor.getByRole('alert').waitFor({ state: 'hidden' });
    const opacity = editor.locator('label').filter({ hasText: /^不透明度曲线$/ }).first().locator('input[type=checkbox]');
    await opacity.check();
    assert.ok(await editor.locator('.curve-editor:visible').count());
    const visibleNativeSelects = await editor.locator('select').evaluateAll(nodes => nodes.filter(node => {
      const style = getComputedStyle(node);
      const r = node.getBoundingClientRect();
      return r.width > 5 && r.height > 5 && style.visibility !== 'hidden' && style.opacity !== '0' && style.pointerEvents !== 'none';
    }).length);
    assert.equal(visibleNativeSelects, 0);
    await checkSpacing(editor);
    await editor.locator('.death-event-heading').scrollIntoViewIfNeeded();
    await page.screenshot({ path: resolve(output, 'desktop.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    const compactPanels = page.getByRole('navigation', { name: '死亡事件面板', exact: true });
    await compactPanels.waitFor({ state: 'visible' });
    await page.waitForFunction(() => document.querySelector('.death-respawn-editor')?.getBoundingClientRect().width > 250);
    await compactPanels.getByRole('button', { name: '规则树', exact: true }).click();
    await page.locator('.death-event-tree').waitFor({ state: 'visible' });
    assert.ok((await page.locator('.death-event-tree').boundingBox()).width > 250);
    await compactPanels.getByRole('button', { name: '预览', exact: true }).click();
    await page.locator('.generator-canvas canvas').waitFor({ state: 'visible' });
    assert.ok((await page.locator('.generator-canvas canvas').boundingBox()).width > 300);
    await compactPanels.getByRole('button', { name: '配置', exact: true }).click();
    await editor.waitFor({ state: 'visible' });
    await checkSpacing(editor);
    await editor.locator('.death-event-heading').scrollIntoViewIfNeeded();
    await page.screenshot({ path: resolve(output, 'mobile.png'), fullPage: true });
    await page.setViewportSize({ width: 1480, height: 980 });
    await page.locator('.death-event-tree').waitFor({ state: 'visible' });
    await page.locator('.generator-canvas canvas').waitFor({ state: 'visible' });
    await editor.waitFor({ state: 'visible' });
    assert.deepEqual(errors, []);
    saved = await read();
    assert.equal(saved.deathRespawn.stages[0].successors[0].overrides['particle.lifeMin'], 42);
    console.log('PASS workspace separation, repeated emitter/path/death navigation, compact panels, desktop restoration, stage copy/order, siblings, isolated overrides, limits, curves, custom controls, no page errors');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
