const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const base = process.env.COO_TEST_URL || 'http://127.0.0.1:5189';
const output = path.resolve('test-results/fluent-theme');
const routes = {
  workbench: '.workbench-header',
  plugins: '.plugins-header',
  generator: '.generator-topbar',
  composition: '.composition-tree-toolbar',
  pointsbuilder: '.topbar',
  'generator-pointsbuilder': '.topbar',
  'composition-pointsbuilder': '.topbar',
  animation: '.animation-header',
  bezier: '.bezier-editor'
};
const framed = new Set(['composition', 'pointsbuilder', 'generator-pointsbuilder', 'composition-pointsbuilder']);
const themes = {
  'glass-light': ['rgb(243, 242, 241)', 'rgb(32, 31, 30)', /Segoe UI Variable/],
  'glass-dark': ['rgb(27, 27, 27)', 'rgb(243, 242, 241)', /Segoe UI Variable/],
  'corporate-light': ['rgb(248, 250, 252)', 'rgb(15, 23, 42)', /Inter/],
  'corporate-dark': ['rgb(21, 24, 30)', 'rgb(230, 234, 240)', /Inter/],
  'macos-vibrancy-light': ['rgb(232, 232, 237)', 'rgb(32, 32, 36)', /SF Pro Text/],
  'macos-vibrancy-dark': ['rgb(28, 28, 30)', 'rgb(241, 241, 243)', /SF Pro Text/],
  'japanese-fresh-light': ['rgb(250, 250, 248)', 'rgb(74, 74, 70)', /Inter/],
  'japanese-fresh-dark': ['rgb(37, 43, 41)', 'rgb(238, 238, 230)', /Inter/],
  'claude-light': ['rgb(250, 249, 245)', 'rgb(40, 38, 33)', /Inter/],
  'claude-dark': ['rgb(38, 38, 36)', 'rgb(245, 244, 237)', /Inter/],
  'claude-parchment-light': ['rgb(244, 234, 213)', 'rgb(53, 41, 30)', /Inter/],
  'claude-parchment-dark': ['rgb(40, 34, 28)', 'rgb(245, 232, 205)', /Inter/]
};
const waitForCanvasPaint = (page) =>
  page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));

(async () => {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true });
  fs.mkdirSync(output, { recursive: true });
  try {
    for (const [theme, [background, color, font]] of Object.entries(themes)) {
      for (const width of [1440, 390]) {
        const page = await browser.newPage({ viewport: { width, height: 900 } });
        await page.addInitScript(theme => localStorage.setItem('coo-particles:app-theme', theme), theme);
        for (const [route, ready] of Object.entries(routes)) {
          const errors = [];
          const onError = error => errors.push(error.message);
          page.on('pageerror', onError);
          await page.goto(`${base}/${route}`, { waitUntil: 'domcontentloaded' });
          const scope = framed.has(route) ? page.frameLocator('iframe.editor-page-frame') : page;
          await scope.locator(ready).first().waitFor({ timeout: 15_000 });
          const styles = await scope.locator('body').evaluate(el => {
            const body = getComputedStyle(el);
            return {
              scheme: body.colorScheme,
              color: body.color,
              background: body.backgroundColor,
              font: body.fontFamily,
              width: document.documentElement.scrollWidth
            };
          });
          const light = theme.endsWith('-light');
          assert.equal(styles.scheme, light ? 'light' : 'dark', route);
          assert.equal(styles.color, color, route);
          assert.equal(styles.background, background, route);
          assert.match(styles.font, font, route);
          assert.ok(styles.width <= width, `${route}: horizontal overflow (${styles.width} > ${width})`);
          assert.deepEqual(errors, [], route);
          if (route === 'workbench' || route === 'generator') {
            await page.screenshot({ animations: 'disabled', path: path.join(output, `${route}-${theme}-${width}.png`) });
          }
          page.off('pageerror', onError);
          console.log(`PASS ${theme} ${width} ${route}`);
        }
        await page.close();
      }
    }

    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.addInitScript(() => {
      if (!localStorage.getItem('coo-particles:app-theme')) {
        localStorage.setItem('coo-particles:app-theme', 'glass-dark-violet');
      }
    });
    await page.goto(`${base}/workbench`);
    await page.getByRole('button', { name: '首选项', exact: true }).click();
    const trigger = page.getByRole('combobox', { name: '主题' });
    await page.keyboard.press('Tab');
    await trigger.focus();
    const field = await trigger.evaluate(el => {
      const css = getComputedStyle(el);
      return [css.borderRadius, css.outlineWidth, css.outlineOffset, css.backgroundColor];
    });
    assert.deepEqual(field, ['2px', '2px', '2px', 'rgb(35, 35, 35)']);
    await trigger.press('Space');
    const options = page.getByRole('option');
    assert.deepEqual(await options.allTextContents(), [
      'Fluent 浅色', 'Fluent 深色', '企业浅色', '企业深色',
      'macOS 亮色', 'macOS 暗色', '日系亮色', '日系暗色', 'Claude Light', 'Claude Dark',
      'Claude 羊皮纸亮色', 'Claude 羊皮纸暗色'
    ]);
    const panel = page.locator('.cp-select-panel[data-state="open"]');
    assert.equal(await panel.evaluate(el => getComputedStyle(el).backdropFilter), 'blur(30px)');
    await trigger.press('ArrowUp');
    await trigger.press('Enter');
    await page.waitForFunction(() => document.body.dataset.theme === 'glass-light');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await trigger.evaluate(el => getComputedStyle(el).transitionDuration), '0s');
    await page.reload();
    assert.equal(await page.locator('body').getAttribute('data-theme'), 'glass-light');
    const editorWindow = await context.newPage();
    await editorWindow.goto(`${base}/editors/composition_builder.html`, { waitUntil: 'domcontentloaded' });
    await editorWindow.locator('html[data-editor-ready="true"]').waitFor({ state: 'attached' });
    await page.getByRole('button', { name: '首选项', exact: true }).click();
    const newThemes = Object.keys(themes).slice(4);
    for (const [index, theme] of newThemes.entries()) {
      await trigger.press('Space');
      await trigger.press('End');
      for (let step = index; step < newThemes.length - 1; step += 1) await trigger.press('ArrowUp');
      await trigger.press('Enter');
      await page.locator(`body[data-theme="${theme}"]`).waitFor();
      await editorWindow.locator(`body[data-theme="${theme}"]`).waitFor();
      assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
      assert.ok(await trigger.evaluate(el => el.matches(':focus-visible')));
      assert.ok(await trigger.evaluate(el => parseFloat(getComputedStyle(el).outlineWidth) >= 2));
      assert.equal(await trigger.evaluate(el => getComputedStyle(el).transitionDuration), '0s');
      assert.equal(await page.getByRole('slider', { name: '玻璃模糊度' }).count(), 0);
      console.log(`PASS ${theme} keyboard selection, focus, and live editor sync`);
    }
    await editorWindow.close();
    await page.reload();
    assert.equal(await page.locator('body').getAttribute('data-theme'), newThemes.at(-1));
    const dock = await context.newPage();
    await dock.goto(`${base}/generator`);
    const opened = context.waitForEvent('page');
    await dock.locator('.coo-dock-action:visible').first().click();
    const popout = await opened;
    await popout.locator('.coo-dock-popout-root').waitFor();
    await page.getByRole('button', { name: '首选项', exact: true }).click();
    for (const [label, id] of [
      ['Claude Light', 'claude-light'], ['Claude Dark', 'claude-dark'],
      ['Claude 羊皮纸亮色', 'claude-parchment-light'], ['Claude 羊皮纸暗色', 'claude-parchment-dark']
    ]) {
      await trigger.click();
      await page.getByRole('option', { name: label, exact: true }).click();
      for (const view of [page, dock, popout]) {
        const body = view.locator(`body[data-theme="${id}"]`);
        await body.waitFor({ state: 'attached' });
        assert.equal(await body.evaluate(el => getComputedStyle(el).backgroundColor), themes[id][0]);
      }
      await popout.screenshot({ animations: 'disabled', path: path.join(output, `popout-${id}.png`) });
      console.log(`PASS ${id} live popout sync`);
    }
    await popout.close();
    await context.close();

    for (const theme of ['glass-dark', 'corporate-dark', ...newThemes]) {
      const editor = await browser.newPage();
      await editor.addInitScript(theme => localStorage.setItem('coo-particles:app-theme', theme), theme);
      await editor.route('**/src/modules/editor-host/bootstrap.ts*', route => route.abort());
      await editor.goto(`${base}/editors/composition_builder.html`);
      assert.equal(await editor.locator('body').getAttribute('data-theme'), theme);
      assert.equal(
        await editor.locator('body').evaluate(el => getComputedStyle(el).colorScheme),
        theme.endsWith('-light') ? 'light' : 'dark'
      );
      assert.equal(await editor.locator('html').getAttribute('data-editor-ready'), null, 'runtime deliberately blocked');
      await editor.close();
      console.log(`PASS ${theme} Composition first paint before editor runtime`);
    }

    for (const theme of Object.keys(themes)) {
      const editor = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      await editor.addInitScript(theme => localStorage.setItem('coo-particles:app-theme', theme), theme);
      await editor.goto(`${base}/editors/pointsbuilder.html?__perfDebug=1`);
      await editor.locator('html[data-editor-ready="true"]').waitFor({ state: 'attached' });
      await editor.waitForFunction(() => window.__pointsBuilderPreviewDebug?.().gridVisible);
      await waitForCanvasPaint(editor);
      const canvas = editor.locator('.viewer canvas').first();
      const { x, y, width, height } = await canvas.boundingBox();
      assert.ok(width > 200 && height > 200);
      const clip = { x: x + 24, y: y + height * .58, width: Math.floor(width * .32), height: Math.floor(height * .27) };
      const withGrid = await editor.screenshot({ clip, path: path.join(output, `grid-${theme}.png`) });
      await editor.locator('#chkGrid').evaluate(el => {
        el.checked = false;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await editor.waitForFunction(() => !window.__pointsBuilderPreviewDebug?.().gridVisible);
      await waitForCanvasPaint(editor);
      const withoutGrid = await editor.screenshot({ clip });
      const metrics = await editor.evaluate(async ([a, b, light]) => {
        async function pixels(base64) {
          const image = new Image();
          image.src = `data:image/png;base64,${base64}`;
          await image.decode();
          const canvas = document.createElement('canvas');
          canvas.width = image.width;
          canvas.height = image.height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(image, 0, 0);
          return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        }
        const [visible, hidden] = await Promise.all([pixels(a), pixels(b)]);
        let changed = 0;
        let peak = 0;
        for (let i = 0; i < visible.length; i += 4) {
          const delta = (visible[i] - hidden[i] + visible[i + 1] - hidden[i + 1] + visible[i + 2] - hidden[i + 2]) / 3 * (light ? -1 : 1);
          if (delta >= 24) changed += 1;
          peak = Math.max(peak, delta);
        }
        return { changed, peak };
      }, [withGrid.toString('base64'), withoutGrid.toString('base64'), theme.endsWith('-light')]);
      assert.ok(metrics.peak >= 48 && metrics.changed >= 120, `${theme}: expected visible grid contrast: ${JSON.stringify(metrics)}`);
      console.log(`PASS ${theme} grid pixels ${JSON.stringify(metrics)}`);
      await editor.close();
    }
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
