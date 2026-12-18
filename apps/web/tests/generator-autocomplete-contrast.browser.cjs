const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { join } = require('node:path');

const runtime = createRequire(join(process.env.COO_BROWSER_MODULES
  || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', '_test.cjs'));
const { chromium } = runtime('playwright');
const base = process.env.COO_TEST_URL || 'http://127.0.0.1:7618';

async function measureCompletion(listbox) {
  return listbox.evaluate(menu => {
    const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const rgba = (color, base) => {
      context.clearRect(0, 0, 1, 1);
      for (const paint of base ? [base, color] : [color]) {
        context.fillStyle = paint;
        context.fillRect(0, 0, 1, 1);
      }
      return Array.from(context.getImageData(0, 0, 1, 1).data);
    };
    const luminance = channels => channels.slice(0, 3).reduce((total, channel, index) => {
      const srgb = channel / 255;
      const linear = srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
      return total + [0.2126, 0.7152, 0.0722][index] * linear;
    }, 0);
    const contrast = (first, second) => {
      const levels = [luminance(first), luminance(second)].sort((a, b) => b - a);
      return (levels[0] + 0.05) / (levels[1] + 0.05);
    };
    const surface = getComputedStyle(menu).backgroundColor;
    const normal = menu.querySelector('[aria-selected="false"]:not(:hover)');
    const selected = menu.querySelector('[aria-selected="true"]');
    const rect = menu.getBoundingClientRect();
    return {
      opacity: rgba(surface)[3],
      fits: rect.x >= 0 && rect.y >= 0 && rect.right <= innerWidth + 1 && rect.bottom <= innerHeight + 1,
      rows: [normal, selected].map(row => {
        const background = rgba(getComputedStyle(row).backgroundColor, surface);
        const rgb = `rgb(${background.slice(0, 3).join(',')})`;
        return {
          marker: getComputedStyle(row).boxShadow,
          ratios: ['main', 'kind', 'label'].map(part => {
            const ink = getComputedStyle(row.querySelector(`.mc-suggestion-${part}`)).color;
            return contrast(rgba(ink, rgb), background);
          }),
        };
      }),
    };
  });
}

async function assertReadable(menu, label) {
  const measurement = await measureCompletion(menu);
  assert.equal(measurement.opacity, 255, `${label}: changing content behind the menu must not affect contrast`);
  assert.ok(measurement.fits, `${label}: menu outside the viewport`);
  assert.notEqual(measurement.rows[1].marker, 'none', `${label}: selected row needs a visible marker`);
  for (const [index, row] of measurement.rows.entries()) {
    for (const [part, ratio] of row.ratios.entries()) {
      assert.ok(ratio >= 4.5, `${label}, ${['normal', 'selected'][index]}, ${['name', 'type', 'detail'][part]}: ${ratio.toFixed(2)}:1`);
    }
  }
  return Math.min(...measurement.rows.flatMap(row => row.ratios));
}

(async () => {
  const { THEME_IDS, APP_THEME_STORAGE_KEY } = await import('../src/modules/theme/options.js');
  const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
  try {
    for (const width of [1460, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 880 }, reducedMotion: 'reduce' });
      page.setDefaultTimeout(8000);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(`${base}/generator`);
      for (const theme of THEME_IDS) {
        await page.evaluate(([key, value]) => localStorage.setItem(key, value), [APP_THEME_STORAGE_KEY, theme]);
        await page.reload();
        await page.waitForFunction(id => document.body.dataset.theme === id, theme);
        if (width < 400) {
          await page.getByRole('navigation', { name: '工作台面板' }).getByRole('button', { name: '检查器' }).click();
        }
        const field = page.locator('.bindable-field').filter({ hasText: '最多数量' }).getByRole('combobox');
        const menu = page.getByRole('listbox', { name: '代码补全', exact: true });
        const currentOption = menu.getByRole('option', { selected: true });
        const original = await field.inputValue();

        await field.click();
        await menu.waitFor();
        assert.match(await currentOption.innerText(), /abs\(value\)/);
        const initial = await assertReadable(menu, `${theme} ${width}px`);

        await field.press('ArrowDown');
        assert.match(await currentOption.innerText(), /max\(a, b\)/);
        assert.equal(await field.getAttribute('aria-activedescendant'), await currentOption.getAttribute('id'));
        const keyboard = await assertReadable(menu, `${theme} ${width}px keyboard`);

        const min = menu.getByRole('option', { name: /min\(a, b\)/ });
        await min.hover();
        assert.equal(await min.getAttribute('aria-selected'), 'true');
        const pointer = await assertReadable(menu, `${theme} ${width}px pointer`);
        await field.press('Escape');
        await menu.waitFor({ state: 'hidden' });
        assert.equal(await field.inputValue(), original);

        await field.fill('ma');
        await menu.waitFor();
        await field.press('Enter');
        await menu.waitFor({ state: 'hidden' });
        assert.match(await field.inputValue(), /^max\(/);
        await field.fill(original);
        await menu.getByRole('option', { name: /min\(a, b\)/ }).click();
        assert.match(await field.inputValue(), /^min\(/, 'Picking a completion replaces the default numeric value');
        await field.fill(original);
        await field.press('Escape');
        await field.blur();
        console.log(`${theme} ${width}px: ${Math.min(initial, keyboard, pointer).toFixed(2)}:1 minimum`);
      }
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
