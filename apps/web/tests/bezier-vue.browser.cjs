const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '../../..');
const runtime = createRequire(path.join(process.env.COO_BROWSER_MODULES ||
  'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', '_bezier.cjs'));
const { chromium } = runtime('playwright');
const { PNG } = runtime('pngjs');
const base = process.env.COO_TEST_URL || 'http://127.0.0.1:7597';
const output = path.join(root, 'test-results/bezier-vue');

function pixelDifference(a, b) {
  const first = PNG.sync.read(a), second = PNG.sync.read(b);
  assert.equal(first.width, second.width);
  assert.equal(first.height, second.height);
  let changed = 0;
  for (let i = 0; i < first.data.length; i += 4) {
    if (first.data[i] !== second.data[i] || first.data[i + 1] !== second.data[i + 1] || first.data[i + 2] !== second.data[i + 2]) changed++;
  }
  return { changed, pixels: first.width * first.height, fraction: changed / (first.width * first.height) };
}

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ headless: true, channel: process.env.COO_BROWSER_CHANNEL || 'msedge' });
  const report = { checks: [], screenshots: [], errors: [] };
  const check = async (name, action) => {
    await action();
    report.checks.push(name);
    console.log(`PASS ${name}`);
  };
  try {
    const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
    const page = await context.newPage();
    page.on('pageerror', error => report.errors.push(error.message));
    await page.addInitScript(() => {
      window.__bezierCopied = '';
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async value => { window.__bezierCopied = value; },
      } });
    });
    await page.goto(`${base}/editors/bezier.html`);
    await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
    await page.evaluate(() => document.fonts.ready);
    const canvas = page.locator('#c');
    const field = id => page.locator(`#${id}`).evaluateHandle(element => element.matches('input') ? element : element.querySelector('input'));
    const fill = async (id, value) => {
      const handle = await field(id);
      await handle.asElement().fill(value);
      await handle.asElement().press('Tab');
      await handle.dispose();
    };
    const original = await page.locator('#out').inputValue();
    await check('initial output and synchronous shared select', async () => {
      assert.equal(original, 'Math3DUtil.generateBezierCurve(RelativeLocation(1.0,1.0,0.0),RelativeLocation(0.33,0.0,0.0),RelativeLocation(-0.34,0.0,0.0),256)');
      assert.equal(await page.locator('#format').getAttribute('data-cp-select'), 'on');
      assert.ok(await canvas.evaluate(element => element.width > 0 && element.height > 0));
    });
    for (const width of [1600, 390]) {
      await page.setViewportSize({ width, height: width === 1600 ? 1000 : 844 });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const image = await canvas.screenshot({ path: path.join(output, `bezier-${width}-canvas.png`) });
      const baseline = path.join(root, `test-results/bezier-vue-before/bezier-${width}-canvas.png`);
      const comparison = fs.existsSync(baseline) ? pixelDifference(fs.readFileSync(baseline), image) : null;
      // Font availability can alter labels, but the curve, grid and handle pixels must agree.
      if (comparison) assert.ok(comparison.fraction < .01, JSON.stringify(comparison));
      const png = PNG.sync.read(image);
      const colors = new Set();
      for (let i = 0; i < png.data.length; i += 16) colors.add(png.data.subarray(i, i + 3).join(','));
      assert.ok(colors.size > 100, 'canvas must be nonblank');
      const bounds = await canvas.boundingBox();
      report.screenshots.push({ width, colors: colors.size, bounds, comparison });
      await page.screenshot({ path: path.join(output, `bezier-${width}.png`), fullPage: true });
    }
    await page.setViewportSize({ width: 1600, height: 1000 });
    const drag = async (x, y, dx, dy) => {
      const rect = await canvas.boundingBox();
      const sx = rect.x + 52 + (x + .5) / 2 * (rect.width - 104);
      const sy = rect.y + rect.height - 52 - (y + .5) / 2 * (rect.height - 104);
      await page.mouse.move(sx, sy);
      await page.mouse.down();
      await page.mouse.move(sx + dx, sy + dy);
      await page.mouse.up();
    };
    await check('value drag, reset, hidden helpers and editable output', async () => {
      await drag(.33, 0, 20, -30);
      assert.notEqual(await page.locator('#out').inputValue(), original);
      await page.locator('#btnReset').click();
      assert.equal(await page.locator('#out').inputValue(), original);
      const visible = await canvas.screenshot();
      await page.locator('#btnToggleHelpers').click();
      const hidden = await canvas.screenshot();
      assert.ok(pixelDifference(visible, hidden).changed > 100);
      await drag(.33, 0, 10, -20);
      assert.notEqual(await page.locator('#out').inputValue(), original);
      await page.locator('#btnReset').click();
      await page.locator('#btnToggleHelpers').click();
      await page.locator('#out').fill('manual text');
      await page.locator('#btnExport').click();
      assert.equal(await page.locator('#out').inputValue(), original);
    });
    await check('speed drag inverse and mode switching preserve canonical exports', async () => {
      await page.locator('#tabSpeed').click();
      assert.equal(await page.locator('#modeBadge').innerText(), 'SPEED');
      assert.equal(await page.locator('#out').inputValue(), original);
      await drag(.33, 0, 12, -30);
      const speedExport = await page.locator('#out').inputValue();
      assert.notEqual(speedExport, original);
      await page.locator('#tabValue').click();
      assert.equal(await page.locator('#out').inputValue(), speedExport);
      await page.locator('#btnReset').click();
    });
    await check('numeric input, negative-target clamp, range and sample bounds', async () => {
      await fill('tx', '-2');
      assert.equal(await page.locator('#targetBadge').innerText(), 'target=(-2.00,1.00)');
      assert.match(await page.locator('#out').inputValue(), /RelativeLocation\(0\.0,0\.0,0\.0\),RelativeLocation\(2\.0,0\.0,0\.0\)/);
      await fill('tx', '1');
      await page.locator('#btnReset').click();
      const samples = (await field('countNum')).asElement();
      await samples.fill('9999');
      assert.equal(await samples.inputValue(), '4096', 'sample draft clamps before blur');
      await samples.fill('4096.8');
      assert.equal(await samples.inputValue(), '4096', 'same normalized model still resets the draft');
      await samples.fill('');
      assert.equal(await samples.inputValue(), '2', 'empty sample draft follows Number(empty) clamping');
      await samples.dispose();
      await fill('countNum', '9999');
      assert.match(await page.locator('#out').inputValue(), /,4096\)$/);
      await fill('countNum', '1');
      assert.match(await page.locator('#out').inputValue(), /,2\)$/);
      await fill('countNum', '256');
      await fill('viewMin', '2');
      await fill('viewMax', '2');
      assert.equal(await page.locator('#viewLabel').innerText(), '[2.00, 3.00]');
      assert.equal(await page.locator('#out').inputValue(), original);
      await fill('viewMin', '-.5');
      await fill('viewMax', '1.5');
    });
    await check('shared dropdown keyboard selects every export format', async () => {
      const prefixes = ['Math3DUtil.generateBezierCurve(', 'PointsBuilder().addBezierCurve(', '.addBezierCurve(',
        'HelperUtil.bezierValueScaleStyle(', 'HelperUtil.bezierValueScaleGroup(', 'HelperUtil.bezierValueScaleComposition('];
      const trigger = page.locator('.cp-select-trigger');
      for (let i = 0; i < prefixes.length; i++) {
        await trigger.focus();
        await trigger.press('Enter');
        await trigger.press('Home');
        for (let j = 0; j < i; j++) await trigger.press('ArrowDown');
        await trigger.press('Enter');
        assert.ok((await page.locator('#out').inputValue()).startsWith(prefixes[i]));
      }
    });
    await check('clipboard success and failure feedback', async () => {
      await page.locator('#btnCopy').click();
      assert.equal(await page.locator('#btnCopy').innerText(), 'Copied');
      assert.equal(await page.evaluate(() => window.__bezierCopied), await page.locator('#out').inputValue());
      await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw new Error('denied'); }; });
      await page.locator('#btnCopy').click();
      assert.equal(await page.locator('#btnCopy').innerText(), 'Copy failed');
    });
    await check('renderer dispose cancels queued work and releases listeners', async () => {
      const result = await page.evaluate(async () => {
        const { createBezierRenderer } = await import('/src/modules/bezier/renderer.ts');
        const source = document.querySelector('#c');
        const canvas = source.cloneNode();
        source.parentElement.append(canvas);
        let reads = 0;
        const renderer = createBezierRenderer(canvas, () => {
          reads++;
          return {
            curve: { target: { x: 1, y: 1 }, p1: { x: .33, y: 0 }, p2: { x: .66, y: 1 }, mode: 'value', count: 256, clampOn: true, showHelpers: true },
            range: { min: -.5, max: 1.5 },
          };
        });
        const initial = reads;
        renderer.invalidate();
        renderer.dispose();
        renderer.dispose();
        window.dispatchEvent(new Event('resize'));
        document.fonts.dispatchEvent(new Event('loadingdone'));
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        canvas.remove();
        return { initial, final: reads };
      });
      assert.equal(result.initial, 1);
      assert.equal(result.final, 1);
    });
    await check('typed shared controls preserve attrs, drafts, Long precision and vector/color events', async () => {
      const result = await page.evaluate(async () => {
        const { createApp, h, nextTick, reactive } = await import('/node_modules/.vite/deps/vue.js');
        const { default: NumericInput } = await import('/src/components/NumericInput.vue');
        const { default: VectorInput } = await import('/src/components/VectorInput.vue');
        const host = document.createElement('div');
        document.body.append(host);
        const numeric = reactive({ value: '0', long: false });
        const vector = reactive({ value: 'Vec3(1.0, 2.0, 3.0)', type: 'Vec3', color: false });
        const commits = [], vectorCommits = [], updates = [];
        const app = createApp({
          render: () => [
            h(NumericInput, {
              id: 'numeric-contract', 'data-contract': 'attrs', modelValue: numeric.value, long: numeric.long,
              'onUpdate:modelValue': value => { numeric.value = value; updates.push(value); },
              onCommit: value => commits.push(value),
            }),
            h(VectorInput, {
              id: 'vector-contract', modelValue: vector.value, type: vector.type, colorMode: vector.color,
              'onUpdate:modelValue': value => { vector.value = value; },
              onCommit: value => vectorCommits.push(value),
            }),
          ],
        });
        app.mount(host);
        try {
          const input = host.querySelector('#numeric-contract input');
          const write = async (field, value, event = 'input') => {
            field.value = value;
            field.dispatchEvent(new Event(event, { bubbles: true }));
            await nextTick();
          };
          await write(input, '0.6');
          const draftUpdate = updates.at(-1);
          input.dispatchEvent(new FocusEvent('blur'));
          await nextTick();
          const committedNumber = commits.at(-1);
          input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
          await nextTick();
          const stepped = numeric.value;
          const rail = host.querySelector('.numeric-input__stepper');
          // Synthetic events have no browser-owned pointer to capture.
          rail.setPointerCapture = () => {};
          rail.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientY: 100, bubbles: true }));
          rail.dispatchEvent(new PointerEvent('pointerup', { button: 0, clientY: 100, bubbles: true }));
          const inertRailClick = numeric.value;
          await write(input, '');
          const emptyRailDisabled = rail.classList.contains('numeric-input__stepper--disabled');
          numeric.long = true;
          await nextTick();
          await write(input, '9223372036854775807');
          input.dispatchEvent(new FocusEvent('blur'));
          await nextTick();
          const longValue = commits.at(-1);
          const axis = host.querySelector('#vector-contract .numeric-input input');
          await write(axis, '4.5');
          axis.dispatchEvent(new FocusEvent('blur'));
          await nextTick();
          const vectorValue = vector.value;
          const vectorCommit = vectorCommits.at(-1);
          vector.type = 'Vector3f';
          vector.color = true;
          vector.value = 'Vector3f(0F, 0F, 0F)';
          await nextTick();
          const text = host.querySelector('.vector-input__color-text');
          await write(text, '#ff8000');
          text.dispatchEvent(new FocusEvent('blur'));
          await nextTick();
          return {
            draftUpdate, committedNumber, stepped, inertRailClick, emptyRailDisabled, longValue,
            vectorValue, vectorCommit, colorValue: vector.value,
            colorCommit: vectorCommits.at(-1),
            attrs: host.querySelector('#numeric-contract').getAttribute('data-contract'),
            gridColumns: getComputedStyle(host.querySelector('.vector-input__grid')).gridTemplateColumns,
          };
        } finally { app.unmount(); host.remove(); }
      });
      assert.equal(result.attrs, 'attrs');
      assert.equal(result.draftUpdate, '0.6');
      assert.equal(result.committedNumber, .6);
      assert.equal(result.stepped, .61);
      assert.equal(result.inertRailClick, .61);
      assert.equal(result.emptyRailDisabled, true);
      assert.equal(result.longValue, '9223372036854775807');
      assert.equal(result.vectorValue, 'Vec3(4.5, 2.0, 3.0)');
      assert.equal(result.vectorCommit, result.vectorValue);
      assert.equal(result.colorValue, result.colorCommit);
      assert.equal(result.colorValue, 'Vector3f(1.0F, 0.501961F, 0.0F)');
      assert.equal(result.gridColumns.split(' ').length, 3);
    });
    assert.deepEqual(report.errors, []);
    await context.close();
  } finally {
    fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
