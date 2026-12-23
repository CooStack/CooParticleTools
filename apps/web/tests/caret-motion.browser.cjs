const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { join } = require('node:path');
const { homedir } = require('node:os');
const runtime = createRequire(join(process.env.COO_BROWSER_MODULES ||
  `${homedir()}/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules`, '_caret.cjs'));
const base = process.env.COO_TEST_URL || 'http://127.0.0.1:7597';

async function testCaret(page) {
  await page.goto(`${base}/workbench`);
  await page.evaluate(async () => {
    const { installCaretMotion } = await import('/src/modules/controls/caret-motion.ts');
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;inset:0;width:520px;height:350px;z-index:9999';
    document.body.append(frame);
    const doc = frame.contentDocument;
    doc.documentElement.dataset.motion = 'full';
    doc.body.innerHTML = `<style>textarea,input{display:block;width:220px;padding:5px 10px;font:16px/24px monospace}</style>
      <input value="Hello 世界 end"><textarea rows="4">第一行\nsecond\n第三行</textarea><input type="password" value="test">`;
    window.disposeCaret = installCaretMotion(doc);
  });
  const frame = page.frameLocator('iframe').last();
  const input = frame.locator('input:not([type])');
  const area = frame.locator('textarea');
  const password = frame.locator('input[type=password]');
  const sample = field => field.evaluate(async el => {
    const win = el.ownerDocument.defaultView;
    await new Promise(resolve => win.requestAnimationFrame(() => win.requestAnimationFrame(() => win.requestAnimationFrame(resolve))));
    const active = el.getAnimations().find(animation => animation.id === 'coo-caret');
    if (!active) return null;
    const points = active.effect.getKeyframes().map(k => k.backgroundPosition.split(',')[0].split(' ').map(parseFloat));
    active.pause();
    active.currentTime = 35;
    const current = getComputedStyle(el).backgroundPosition.split(',')[0].split(' ').map(parseFloat);
    active.finish();
    return { from: points[0], current, to: points[1] };
  });
  await input.focus();
  await input.press('Home');
  await sample(input);
  await input.press('End');
  const row = await sample(input);
  assert.ok(row.from[0] < row.current[0] && row.current[0] < row.to[0]);
  assert.equal(row.from[0], 10);
  await input.press('Shift+ArrowLeft');
  assert.equal(await sample(input), null);
  await page.keyboard.insertText('替换');
  assert.equal(await input.inputValue(), 'Hello 世界 en替换');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition', { text: '输入', selectionStart: 2, selectionEnd: 2 });
  assert.equal(await sample(input), null);
  await cdp.send('Input.insertText', { text: '中文' });
  assert.equal(await input.inputValue(), 'Hello 世界 en替换中文');
  await cdp.detach();
  await input.fill('wide '.repeat(25));
  await input.press('End');
  await sample(input);
  assert.ok(await input.evaluate(el => el.scrollLeft > 0));
  await input.press('ArrowLeft');
  const scroll = await sample(input);
  assert.ok(scroll.to[0] < scroll.from[0] && scroll.to[0] > 0 && scroll.to[0] < 220);
  await area.focus();
  await area.press('Control+Home');
  await sample(area);
  await area.press('ArrowDown');
  const lines = await sample(area);
  assert.equal(lines.to[1] - lines.from[1], 24);
  assert.ok(lines.from[1] < lines.current[1] && lines.current[1] < lines.to[1]);
  await area.press('End');
  await password.focus();
  assert.equal(await sample(area), null);
  await password.press('Home');
  assert.equal(await sample(password), null);
  await input.fill('abc');
  for (const [level, reduced] of [['none', false], ['low', false], ['full', true]]) {
    await input.evaluate((el, level) => el.ownerDocument.documentElement.dataset.motion = level, level);
    await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
    await input.press('Home');
    await sample(input);
    await input.press('End');
    assert.equal(await sample(input), null);
  }
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.evaluate(() => window.disposeCaret());
  await input.press('Home');
  await sample(input);
  await input.press('End');
  assert.equal(await sample(input), null);
  console.log('PASS caret: horizontal/vertical motion, selection, IME, scrolling, blur, password, preferences, cleanup');
}

module.exports = testCaret;
if (require.main === module) (async () => {
  const browser = await runtime('playwright').chromium.launch({ channel: 'msedge' });
  try { await testCaret(await browser.newPage()); } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
