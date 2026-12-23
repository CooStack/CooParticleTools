const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const runtimeRequire = createRequire(path.join(process.env.COO_BROWSER_MODULES
  || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', '_audit.cjs'));
const { chromium } = runtimeRequire('playwright');
const { PNG } = runtimeRequire('pngjs');

const routes = ['workbench', 'plugins', 'generator', 'pointsbuilder', 'composition',
  'composition-pointsbuilder', 'generator-pointsbuilder'];
const themes = ['light-1', 'glass-dark-blue', 'glass-light-neutral'];
const output = path.resolve('test-results/application-islands');
const base = process.env.COO_TEST_URL || 'http://127.0.0.1:5175';

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  const report = [];
  try {
    for (const route of routes) {
      for (const theme of themes) {
        const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
        await context.addInitScript(theme => localStorage.setItem('coo-particles:app-theme', theme), theme);
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(`${base}/${route}`);
        let surface = page;
        if (!['workbench', 'plugins', 'generator'].includes(route)) {
          await page.locator('iframe').waitFor();
          await page.waitForFunction(() => document.querySelector('iframe')?.contentDocument?.querySelector('#threeHost canvas'));
          surface = page.frames().find(frame => frame !== page.mainFrame());
        } else if (route === 'generator') {
          await page.locator('.generator-canvas canvas').waitFor();
          await page.getByRole('button', { name: '暂停', exact: true }).click();
          await page.getByRole('button', { name: '外观', exact: true }).click();
        } else {
          await page.locator('.workspace-nav').waitFor();
        }
        await surface.waitForFunction(theme => document.body.dataset.theme === theme, theme);
        for (const width of [1920, 390]) {
          await page.setViewportSize({ width, height: 1080 });
          await page.waitForTimeout(250);
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${route}/${width}: shell overflow`);
          assert.ok(await surface.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${route}/${width}: editor overflow`);
          const selectors = route === 'generator'
            ? '.generator-right .editor-section, .generator-workspace .dock-window'
            : ['workbench', 'plugins'].includes(route)
              ? '.workspace-nav, .workbench-header, .plugins-header, .project-row'
              : route === 'composition'
                ? '#app > .topbar, .viewer-wrap, .preview-editor-column, .preview-editor-tabs, .composition-editor-head'
                : '#app > .topbar, .layout > .panel, .layout > .viewer';
          const islands = await surface.locator(selectors).evaluateAll(els => els.filter(el => el.getClientRects().length).map(el => {
            const s = getComputedStyle(el), r = el.getBoundingClientRect();
            return { name: el.className, radius: parseFloat(s.borderTopLeftRadius), width: r.width, height: r.height };
          }));
          assert.ok(islands.length >= 1);
          assert.ok(islands.every(island => island.radius >= 8), `${route}/${theme}/${width}: square island ${JSON.stringify(islands)}`);
          const canvas = surface.locator(route === 'generator' ? '.generator-canvas canvas' : '#threeHost canvas');
          if (await canvas.count()) {
            const bounds = await canvas.boundingBox();
            assert.ok(bounds.width > 150 && bounds.height >= 250, `${route}/${width}: canvas collapsed`);
            const image = PNG.sync.read(await canvas.screenshot());
            const colors = new Set();
            for (let i = 0; i < image.data.length; i += 16) colors.add(image.data.subarray(i, i + 3).join(','));
            assert.ok(colors.size > 8, `${route}/${width}: blank canvas`);
          }
          await page.screenshot({ path: path.join(output, `${route}-${theme}-${width}.png`), fullPage: true });
          report.push({ route, theme, width, islands });
        }
        // Audit painted square regions separately: code layers, rails and clipped headers
        // are not automatically rounded because their owning surface defines the boundary.
        const squareRegions = await surface.locator('section, aside, nav, header, div').evaluateAll(els => els.filter(el => {
          const r = el.getBoundingClientRect(), s = getComputedStyle(el);
          return r.width >= 120 && r.height >= 35 && r.height < innerHeight && el.getClientRects().length
            && s.borderRadius === '0px' && (s.backgroundImage !== 'none' || !['rgba(0, 0, 0, 0)', 'transparent'].includes(s.backgroundColor));
        }).map(el => ({ tag: el.tagName, id: el.id, class: el.className })));
        report.push({ route, theme, squareRegions, errors });
        assert.deepEqual(errors, [], `${route}: page errors`);
        await context.close();
      }
    }
    console.log(`PASS: ${routes.length} routes x ${themes.length} themes x 2 widths; rounded islands, no horizontal page overflow, nonblank preview pixels.`);
  } finally {
    fs.writeFileSync(path.join(output, 'audit.json'), JSON.stringify(report, null, 2));
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
