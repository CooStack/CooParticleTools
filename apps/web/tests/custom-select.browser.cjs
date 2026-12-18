const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');
const runtime = createRequire(path.join(process.env.COO_BROWSER_MODULES ||
  'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', '_controls.cjs'));
const { chromium } = runtime('playwright');
const base = process.env.COO_TEST_URL || 'http://127.0.0.1:7597';

(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${base}/editors/bezier.html`);
    await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
    await page.evaluate(async () => {
      const controls = await import('/src/modules/controls/custom-select.ts');
      const host = document.createElement('section');
      host.id = 'control-fixture';
      Object.assign(host.style, { position: 'fixed', inset: '20px', zIndex: '9999', background: '#202020' });
      host.innerHTML = `<select id="test-select" aria-label="Test choice">
        <optgroup label="Group"><option value="a">Alpha</option><option value="b">Beta</option></optgroup>
        <option value="c" disabled>Disabled</option></select>
        <input id="test-number" class="input" type="number" value="5" step="1" min="0" max="10">
        <input id="test-expression" class="input" data-pb-expression-input value="x + 1">`;
      document.body.append(host);
      window.controlEvents = [];
      for (const event of ['input', 'change']) {
        host.addEventListener(event, e => window.controlEvents.push([e.target.id, event, e.target.value]));
      }
      controls.installCustomSelects(host);
      window.controlFixture = { host, controls };
    });
    const trigger = page.getByRole('combobox', { name: 'Test choice' });
    await trigger.click();
    await trigger.press('ArrowDown');
    await trigger.press('Enter');
    assert.equal(await page.locator('#test-select').inputValue(), 'b');
    assert.deepEqual(await page.evaluate(() => window.controlEvents), [
      ['test-select', 'input', 'b'], ['test-select', 'change', 'b']
    ]);
    await page.evaluate(() => {
      const select = document.querySelector('#test-select');
      select.value = 'a';
      select.options[0].textContent = 'Updated alpha';
      window.controlFixture.controls.refreshCustomSelects();
    });
    await trigger.click();
    await page.getByRole('option', { name: 'Updated alpha' }).waitFor({ state: 'visible' });
    assert.equal(await page.getByRole('option', { name: 'Disabled', exact: true }).getAttribute('aria-disabled'), 'true');
    await trigger.press('Escape');
    await page.evaluate(() => {
      const select = document.querySelector('#test-select');
      const clone = select.cloneNode(true);
      select.replaceWith(clone);
      window.controlFixture.controls.installCustomSelects(window.controlFixture.host);
      window.controlFixture.controls.refreshCustomSelects();
    });
    assert.equal(await page.locator('#control-fixture .cp-select').count(), 1);
    await trigger.click();
    await page.getByRole('option', { name: 'Beta', exact: true }).click();
    assert.equal(await page.locator('#test-select').inputValue(), 'b');

    const number = page.locator('#test-number');
    const body = await number.boundingBox();
    await page.mouse.move(body.x + body.width / 2, body.y + body.height / 2);
    await page.mouse.down();
    await page.mouse.move(body.x + body.width / 2, body.y - 20);
    await page.mouse.up();
    assert.equal(await number.inputValue(), '5', 'number body must not scrub');
    const rail = page.locator('.cp-number').filter({ has: number }).locator('.cp-number-stepper');
    await rail.click();
    assert.equal(await number.inputValue(), '5', 'rail click must be inert');
    const railBox = await rail.boundingBox();
    await page.mouse.move(railBox.x + railBox.width / 2, railBox.y + railBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(railBox.x + railBox.width / 2, railBox.y - 30);
    await page.mouse.up();
    assert.equal(await number.inputValue(), '10', 'rail drag must apply explicit bounds');
    const expression = page.locator('#test-expression');
    assert.equal(await expression.locator('..').getAttribute('class'), 'cp-number cp-number--disabled');
    await page.evaluate(() => {
      window.controlFixture.host.remove();
      window.controlFixture.controls.refreshCustomSelects();
    });
    assert.equal(await page.getByRole('combobox', { name: 'Test choice' }).count(), 0);
    assert.deepEqual(errors, []);
    console.log('PASS custom-select keyboard, model sync, cloning, events and numeric rail contracts');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
