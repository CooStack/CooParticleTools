const assert = require('node:assert/strict');
const { chromium } = require('C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    for (const theme of ['light-1', 'glass-light-blue', 'glass-dark-green']) {
      for (const route of ['generator', 'editors/composition_builder.html', 'editors/pointsbuilder.html']) {
        const page = await browser.newPage({ viewport: { width: 1480, height: 940 } });
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        await page.addInitScript(theme => localStorage.setItem('coo-particles:app-theme', theme), theme);
        await page.goto(`${process.env.COO_TEST_URL || 'http://127.0.0.1:7604'}/${route}`);
        await page.locator('.dv-groupview').first().waitFor();
        const tab = page.locator('.dv-tabs-container > .dv-active-tab').first();
        const style = await tab.evaluate(el => {
          const s = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          const g = el.closest('.dv-groupview').getBoundingClientRect();
          return { border: s.borderTopWidth, radius: s.borderRadius, inset: r.x - g.x, image: s.backgroundImage };
        });
        assert.equal(style.border, '1px');
        assert.notEqual(style.radius, '0px');
        assert.ok(style.inset >= 4);
        const shells = await page.locator('.coo-docking-workspace').evaluate(host => {
          const structural = [...host.querySelectorAll('.dv-split-view-container, .dv-view-container, .dv-view')];
          return {
            backgrounds: structural.map(el => {
              const s = getComputedStyle(el);
              return { color: s.backgroundColor, image: s.backgroundImage };
            }),
            headers: [...host.querySelectorAll('.dv-groupview > .dv-tabs-and-actions-container')]
              .map(el => getComputedStyle(el).borderRadius),
          };
        });
        for (const background of shells.backgrounds) {
          assert.equal(background.color, 'rgba(0, 0, 0, 0)', `${route}: split must not stack translucent fills`);
          assert.equal(background.image, 'none', `${route}: split must not repeat gradients`);
        }
        assert.ok(shells.headers.every(radius => radius === '0px'), `${route}: outer shell alone clips header corners`);
        if (theme === 'light-1') {
          const field = page.locator('.cp-select-trigger').first();
          await field.waitFor({ state: 'attached' });
          assert.notEqual(await field.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(20, 25, 34)');
        } else {
          assert.notEqual(style.image, 'none', `${route}: glass tab material`);
          const button = page.locator('button.btn').first();
          assert.ok((await button.evaluate(el => getComputedStyle(el).transitionProperty)).includes('scale'));
          await page.emulateMedia({ reducedMotion: 'reduce' });
          assert.ok(await button.evaluate(el => getComputedStyle(el).transitionDuration.split(',').every(value => parseFloat(value) === 0)));
        }
        assert.deepEqual(errors, []);
        await page.screenshot({ path: `test-results/surface-${theme}-${route.replaceAll('/', '-')}.png` });
        await page.close();
        console.log(`PASS ${theme} ${route}: framed tabs, control theme, reduced motion`);
      }
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
