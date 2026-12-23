const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');
const runtime = createRequire(path.join(process.env.COO_BROWSER_MODULES ||
  'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', '_motion.cjs'));
const { chromium } = runtime('playwright');
const base = process.env.COO_TEST_URL || 'http://127.0.0.1:7597';

async function testPreferences(page) {
  await page.goto(`${base}/workbench`);
  const peer = await page.context().newPage();
  await peer.goto(`${base}/plugins`);
  const picker = page.getByRole('combobox', { name: '动效程度' });
  const open = () => page.locator('.workspace-preferences').click();
  await open();
  assert.equal(await picker.innerText(), '完全动效');
  for (const [level, label] of [['low', '低动效'], ['none', '无动效'], ['full', '完全动效']]) {
    await picker.click();
    await page.getByRole('option', { name: label, exact: true }).click();
    await peer.waitForFunction(value => document.documentElement.dataset.motion === value, level);
    assert.equal(await page.locator('.project-section').evaluate(el =>
      getComputedStyle(el).transitionProperty.includes('translate')), level === 'full');
    await page.reload();
    await open();
    assert.equal(await picker.innerText(), label);
    if (level === 'none') {
      await page.keyboard.press('Escape');
      await page.locator('.app-preferences-modal').waitFor({ state: 'detached' });
      await testWorkbench(page, true);
      await testSharedMotion(page, true);
      await page.reload();
      await open();
    }
  }
  await peer.close();
}

async function testEditorWindows(page) {
  for (const [route, trigger] of [['composition', '#btnSettings'], ['pointsbuilder', '#btnHotkeys']]) {
    await page.goto(`${base}/${route}`);
    const editor = page.frameLocator('iframe.editor-page-frame');
    await editor.locator('.coo-docking-workspace').first().waitFor();
    const button = editor.locator(trigger);
    const dialog = editor.locator('#settingsModal');
    await button.click();
    const sample = el => {
      const transitions = el.getAnimations();
      const scale = transitions.find(a => a.transitionProperty === 'scale');
      if (!scale) return null;
      scale.pause();
      scale.currentTime = scale.effect.getTiming().duration * .35;
      const style = getComputedStyle(el);
      const state = { scale: parseFloat(style.scale), pointer: style.pointerEvents, display: style.display };
      for (const a of transitions) a.finish();
      return state;
    };
    const enter = await dialog.evaluate(sample);
    assert.ok(enter && enter.scale > .92 && enter.scale < 1.04, `${route} enter: ${JSON.stringify(enter)}`);
    await editor.locator('#btnCloseSettings').click();
    const exit = await dialog.evaluate(sample);
    assert.ok(exit && exit.scale > .94 && exit.scale < 1 && exit.pointer === 'none' && exit.display !== 'none',
      `${route} exit: ${JSON.stringify(exit)}`);
    await dialog.waitFor({ state: 'hidden' });
    await button.evaluate(el => { el.click(); el.ownerDocument.querySelector('#btnCloseSettings').click(); el.click(); });
    await dialog.waitFor();
    await editor.locator('#btnCloseSettings').click();
    await dialog.waitFor({ state: 'hidden' });
    await button.evaluate(el => { el.ownerDocument.documentElement.dataset.motion = 'none'; });
    await button.click();
    assert.equal(await dialog.evaluate(el => el.getAnimations().length), 0);
    await editor.locator('#btnCloseSettings').click();
    assert.equal(await dialog.isVisible(), false);
  }
}

async function testWorkbench(page, reduced) {
  await page.goto(`${base}/workbench`);
  const launcher = page.getByRole('button', { name: '新建项目', exact: true });
  const backdrop = page.locator('.dialog-backdrop');
  await launcher.press('Enter');
  await page.getByRole('dialog', { name: '新建项目' }).waitFor();
  if (reduced) {
    assert.equal(await backdrop.evaluate(el => el.getAnimations().length), 0);
  } else {
    await page.waitForFunction(() => document.querySelector('.dialog-backdrop')
      ?.getAnimations().some(animation => animation.transitionProperty === 'opacity'));
  }
  await page.keyboard.press('Escape');
  assert.equal(await launcher.evaluate(el => document.activeElement === el), true);
  assert.equal(await page.evaluate(() => document.querySelector('.dialog-backdrop')?.inert ?? true), true);
  await backdrop.waitFor({ state: 'detached' });
}

async function testSharedMotion(page, reduced) {
  await page.evaluate(async () => {
    const { installCustomSelects } = await import('/src/modules/controls/custom-select.ts');
    const { animateEditorFold } = await import('/src/modules/workspace/editor-fold.ts');
    await import('/src/assets/styles/editor-fold.css');
    const host = document.createElement('section');
    host.id = 'motion-fixture';
    host.style.cssText = 'position:fixed;inset:auto 12px 12px;z-index:9999';
    host.innerHTML = `
      <select aria-label="Motion choice"></select>
      <div class="editor-fold"><div class="editor-fold__clip"><div style="height:80px"></div></div></div>
      <div id="legacy-body" style="display:flex;height:80px"></div>
      <dialog><button autofocus>Inside dialog</button></dialog>`;
    const select = host.querySelector('select');
    for (let i = 0; i < 18; i++) select.add(new Option(`Option ${i}`, i));
    document.body.append(host);
    installCustomSelects(host);
    const body = host.querySelector('#legacy-body');
    animateEditorFold(body, true, () => { body.style.display = 'none'; });
  });

  const fold = page.locator('#motion-fixture .editor-fold');
  const folded = await fold.evaluate(el => {
    el.getBoundingClientRect();
    el.classList.add('editor-fold--closed');
    const animation = el.getAnimations().find(item => item.transitionProperty === 'grid-template-rows');
    if (animation) {
      animation.pause();
      animation.currentTime = animation.effect.getTiming().duration / 2;
    }
    return { animated: !!animation, height: el.getBoundingClientRect().height };
  });
  assert.equal(folded.animated, !reduced);
  if (reduced) assert.equal(folded.height, 0);
  else assert.ok(folded.height > 0 && folded.height < 80, String(folded.height));
  await fold.evaluate(el => {
    for (const animation of el.getAnimations()) animation.finish();
    el.classList.remove('editor-fold--closed');
  });
  if (!reduced) await page.waitForFunction(() => document.querySelector('#motion-fixture .editor-fold')
    ?.getAnimations().some(animation => animation.transitionProperty === 'grid-template-rows'));

  const legacyFold = await page.locator('#legacy-body').evaluate(async el => {
    const { animateEditorFold } = await import('/src/modules/workspace/editor-fold.ts');
    animateEditorFold(el, false, () => { el.style.display = 'flex'; });
    return { animated: el.getAnimations().length > 0, inert: el.inert };
  });
  assert.deepEqual(legacyFold, { animated: !reduced, inert: false });

  const trigger = page.getByRole('combobox', { name: 'Motion choice' });
  await trigger.press('Enter');
  const panel = page.locator('.cp-select-panel').filter({ hasText: 'Option 17' });
  assert.equal(await panel.getAttribute('data-placement'), 'above');
  if (!reduced) {
    await page.waitForFunction(() => document.querySelector('.cp-select-panel[data-state="open"]')
      ?.getAnimations().some(animation => animation.transitionProperty === 'translate'));
  }
  await panel.evaluate(el => {
    for (const animation of el.getAnimations()) animation.finish();
  });
  const selectState = await trigger.evaluate(el => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const popup = [...document.querySelectorAll('.cp-select-panel')].find(panel => panel.textContent.includes('Option 17'));
    const close = { hidden: popup.hidden, inert: popup.inert, display: getComputedStyle(popup).display };
    el.click();
    return { close, reopened: !popup.hidden && !popup.inert && popup.dataset.state === 'open' };
  });
  assert.equal(selectState.close.hidden, true);
  assert.equal(selectState.close.inert, true);
  assert.equal(selectState.close.display === 'none', reduced);
  assert.equal(selectState.reopened, true);
  await trigger.press('Escape');

  const native = await page.locator('#motion-fixture dialog').evaluate(el => {
    el.showModal();
    for (const animation of el.getAnimations()) animation.finish();
    el.close();
    const display = getComputedStyle(el).display;
    el.querySelector('button').focus();
    return { open: el.open, display, focusInside: el.contains(document.activeElement) };
  });
  assert.equal(native.open, false);
  assert.equal(native.display === 'none', reduced);
  assert.equal(native.focusInside, false);
}

(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 820 } });
    const settings = await context.newPage();
    settings.setDefaultTimeout(6000);
    await settings.addInitScript(() => localStorage.setItem('coo-particles:app-theme', 'glass-dark'));
    await testPreferences(settings);
    await context.close();
    const editors = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' });
    editors.setDefaultTimeout(10000);
    await testEditorWindows(editors);
    await editors.close();
    for (const [width, reduced] of [[1280, false], [390, false], [390, true]]) {
      const page = await browser.newPage({
        reducedMotion: reduced ? 'reduce' : 'no-preference',
        viewport: { width, height: 820 }
      });
      await testWorkbench(page, reduced);
      await testSharedMotion(page, reduced);
      await page.close();
    }
    console.log('PASS UI motion: folds, custom select direction and reversal, dialog focus, reduced motion');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
