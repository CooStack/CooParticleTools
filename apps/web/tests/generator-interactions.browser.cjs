const assert = require('node:assert/strict');
const { mkdir, readFile } = require('node:fs/promises');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');

const storageKey = 'vue_emitter_generator_state_v2';
const layoutKey = 'coo-docking-workspace-v2:generator';
const output = resolve(__dirname, '../../../test-results/generator-interactions');
const base = process.env.COO_TEST_URL || 'http://127.0.0.1:7606';

async function readProject(page) {
  return page.evaluate(key => JSON.parse(localStorage.getItem(key)), storageKey);
}

async function assertOverlay(page, curve) {
  const geometry = await curve.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const stage = el.querySelector('.curve-stage').getBoundingClientRect();
    const frame = el.querySelector('.curve-frame-grid').getBoundingClientRect();
    return {
      parent: el.parentElement.className,
      width: rect.width,
      viewport: innerWidth,
      inside: rect.x >= 0 && rect.y >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight,
      fits: stage.top >= rect.top && stage.bottom <= frame.top && frame.bottom <= rect.bottom,
      hit: el.contains(document.elementFromPoint(stage.x + stage.width / 2, stage.y + stage.height / 2)),
      backdrop: getComputedStyle(el).backdropFilter,
      boundsFit: [...el.querySelectorAll('.curve-range-input input')].every(input => {
        const r = input.getBoundingClientRect();
        return r.top >= stage.top && r.bottom <= stage.bottom;
      }),
      overflow: el.scrollWidth > el.clientWidth + 1
    };
  });
  assert.ok(geometry.parent.includes('generator-page'), JSON.stringify(geometry));
  assert.ok(geometry.width > geometry.viewport * 0.85, JSON.stringify(geometry));
  assert.ok(geometry.inside && geometry.fits && geometry.hit && !geometry.overflow, JSON.stringify(geometry));
  assert.notEqual(geometry.backdrop, 'none');
  assert.ok(geometry.boundsFit, 'Range inputs must not be clipped by the graph');
}

async function dragHandle(page, curve) {
  const handle = curve.locator('.curve-handle').first();
  await handle.scrollIntoViewIfNeeded();
  const box = await handle.boundingBox();
  const before = await curve.locator('.curve-path').getAttribute('d');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 20, box.y + box.height / 2 - 15, { steps: 8 });
  await page.mouse.up();
  assert.notEqual(await curve.locator('.curve-path').getAttribute('d'), before);
}

(async () => {
  const { createGeneratorProject } = await import(pathToFileURL(resolve(__dirname, '../src/modules/generator/defaults.js')));
  const { createRespawnStage, createRespawnSuccessor } = await import(pathToFileURL(resolve(__dirname, '../src/modules/generator/death-respawn.js')));
  const project = createGeneratorProject();
  project.playing = false;
  const template = project.emitters[0];
  template.useGPU = true;
  template.externalData = true;
  template.externalTemplate = true;
  template.curves.opacity.enabled = true;
  template.curves.opacity.mode = 'bezier';
  template.curves.opacity.keyframes[0].value = 30;
  template.curves.opacity.keyframes.at(-1).value = 60;
  project.deathRespawn.enabled = true;
  project.deathRespawn.stages = [createRespawnStage(template.id)];
  project.deathRespawn.stages[0].successors.push(createRespawnSuccessor(template.id));
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1800, height: 1000 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(({ key, value }) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(value));
      localStorage.setItem('coo-particles:app-theme', 'glass-dark-blue');
    }, { key: storageKey, value: project });
    await page.goto(`${base}/generator`);
    await page.waitForFunction(key => localStorage.getItem(key), layoutKey);
    // Match the reported layout: force panels above the object list.
    await page.evaluate(key => {
      const layout = JSON.parse(localStorage.getItem(key));
      layout.grid.root.data[0].type = 'branch';
      layout.grid.root.data[0].data = [
        { type: 'leaf', data: { views: ['left-queues', 'left-force_commands', 'left-cparticle_masks', 'left-project'], activeView: 'left-force_commands', id: '4' }, size: 450 },
        { type: 'leaf', data: { views: ['objects', 'left-death', 'left-resources', 'left-tick'], activeView: 'objects', id: '2' }, size: 450 }
      ];
      localStorage.setItem(key, JSON.stringify(layout));
    }, layoutKey);
    await page.reload();
    const categories = page.locator('.inspector-categories');
    await categories.getByRole('button', { name: '高级', exact: true }).click();
    const variable = page.getByText('粒子数据变量名', { exact: true }).locator('..').locator('input');
    await variable.fill('templateTabRegression');
    let reachedForcePanel = false;
    for (let i = 0; i < 70; i++) {
      await page.keyboard.press('Tab');
      assert.equal((await readProject(page)).leftTab, 'emitters', `Tab ${i} changed the inspected object`);
      assert.ok(await categories.isVisible(), `Tab ${i} hid the inspector`);
      reachedForcePanel = await page.evaluate(() => document.activeElement?.closest('[data-dock-tab="left-force_commands"]') !== null);
      if (reachedForcePanel) break;
    }
    assert.ok(reachedForcePanel, 'Tab must remain free to leave the inspector');
    for (let i = 0; i < 35; i++) {
      await page.keyboard.press('Shift+Tab');
      assert.equal((await readProject(page)).leftTab, 'emitters', `Shift+Tab ${i} changed the inspected object`);
    }
    await page.screenshot({ path: resolve(output, 'tab-inspector.png') });
    // Explicit activation still edits the newly created force after keyboard focus.
    await variable.focus();
    reachedForcePanel = false;
    for (let i = 0; i < 70; i++) {
      await page.keyboard.press('Tab');
      assert.equal((await readProject(page)).leftTab, 'emitters');
      reachedForcePanel = await page.evaluate(() => document.activeElement?.closest('[data-dock-tab="left-force_commands"]') !== null);
      if (reachedForcePanel) break;
    }
    assert.ok(reachedForcePanel);
    await page.keyboard.press('Enter');
    assert.equal((await readProject(page)).leftTab, 'force_commands');
    assert.equal((await readProject(page)).forceCommands.length, 1);
    console.log('PASS split docking layout: Tab/Shift+Tab preserve inspector; explicit force selection works');

    await page.locator('.generator-topbar').getByRole('button', { name: '死亡事件', exact: true }).click();
    let curve = page.locator('.death-respawn-editor .curve-editor').first();
    await curve.scrollIntoViewIfNeeded();
    await dragHandle(page, curve);
    assert.equal(await curve.getAttribute('class'), 'curve-editor');
    await curve.locator('.curve-handle').first().dblclick();
    assert.equal(await page.locator('.curve-editor.expanded').count(), 0, 'Repeated handle drags must not expand the editor');
    await curve.getByRole('button', { name: '展开', exact: true }).click();
    curve = page.locator('.curve-editor.expanded');
    await assertOverlay(page, curve);
    await dragHandle(page, curve);
    await assertOverlay(page, curve);
    await page.screenshot({ path: resolve(output, 'curve-desktop.png') });
    let saved = await readProject(page);
    assert.ok(saved.deathRespawn.stages[0].successors[0].overrides.curves);
    assert.equal(saved.deathRespawn.stages[0].successors[1].overrides.curves, undefined);
    assert.deepEqual(saved.emitters[0].curves, template.curves);
    const handleBeforeMove = saved.deathRespawn.stages[0].successors[0].overrides.curves;
    const heading = await curve.locator('.curve-drag-handle').boundingBox();
    await page.mouse.move(heading.x + 100, heading.y + 10);
    await page.mouse.down();
    await page.mouse.move(heading.x + 116, heading.y + 20, { steps: 5 });
    await page.mouse.up();
    assert.deepEqual((await readProject(page)).deathRespawn.stages[0].successors[0].overrides.curves, handleBeforeMove);
    await curve.getByRole('button', { name: '收起', exact: true }).click();
    assert.equal(await page.locator('.death-respawn-editor .curve-editor').count(), 2);
    await page.setViewportSize({ width: 390, height: 844 });
    curve = page.locator('.death-respawn-editor .curve-editor').first();
    await curve.getByRole('button', { name: '展开', exact: true }).click();
    curve = page.locator('.curve-editor.expanded');
    await assertOverlay(page, curve);
    await dragHandle(page, curve);
    await page.screenshot({ path: resolve(output, 'curve-mobile.png') });
    await curve.getByRole('button', { name: '收起', exact: true }).click();
    await page.reload();
    await page.locator('.death-respawn-editor').waitFor();
    saved = await readProject(page);
    assert.ok(saved.deathRespawn.stages[0].successors[0].overrides.curves);
    assert.equal(saved.deathRespawn.stages[0].successors[1].overrides.curves, undefined);
    console.log('PASS inline/expanded Bezier drag, sibling/template isolation, desktop/mobile overlay, collapse and reload');

    await page.setViewportSize({ width: 1800, height: 1000 });
    curve = page.locator('.death-respawn-editor .curve-editor').first();
    await curve.getByRole('button', { name: '展开', exact: true }).click();
    await page.locator('.generator-topbar').getByRole('button', { name: '代码', exact: true }).click({ position: { x: 8, y: 2 } });
    await page.locator('.curve-editor.expanded').waitFor({ state: 'hidden' });
    await page.locator('.generator-topbar').getByRole('button', { name: '编辑', exact: true }).click();
    assert.equal(await page.locator('.death-respawn-editor .curve-editor').count(), 2);
    await page.locator('.generator-topbar').getByRole('button', { name: '代码', exact: true }).click();
    const text = await page.locator('.kotlin-output').innerText();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: '保存代码', exact: true }).click()
    ]);
    assert.equal(download.suggestedFilename(), `${project.kotlin.className}.kt`);
    const file = resolve(output, download.suggestedFilename());
    await download.saveAs(file);
    assert.equal(await readFile(file, 'utf8'), text);
    await page.evaluate(() => {
      window.savedCode = [];
      window.cooParticlesShell = { saveTextFile: async payload => { window.savedCode.push(payload); return { ok: true }; } };
      window.copiedCode = [];
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => window.copiedCode.push(text) } });
    });
    await page.getByRole('button', { name: '保存代码', exact: true }).click();
    const payload = await page.evaluate(() => window.savedCode[0]);
    assert.equal(payload.defaultPath, download.suggestedFilename());
    assert.equal(payload.text, text);
    assert.equal(payload.addToRecent, false);
    await page.getByRole('button', { name: '复制代码', exact: true }).click();
    assert.deepEqual(await page.evaluate(() => window.copiedCode), [text]);
    await page.screenshot({ path: resolve(output, 'code-actions.png') });
    assert.deepEqual(errors, []);
    console.log('PASS Kotlin download contents/filename, desktop save bridge and separate clipboard action; no page errors');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
