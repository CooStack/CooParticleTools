const { chromium } = require(`${process.env.COO_BROWSER_MODULES || `${require('node:os').homedir()}/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules`}/playwright`);
const assert = require('node:assert/strict');
const { mkdir } = require('node:fs/promises');
const base = process.env.COO_TEST_URL || 'http://127.0.0.1:7597';
const output = 'test-results/parchment';

async function checkPanel(page, label) {
  const root = page.locator('#projectSection');
  await root.locator('.section-block').first().waitFor();
  const layout = await root.evaluate(panel => {
    const boxes = [...panel.querySelectorAll('.project-inspector > .section-block')];
    const insets = boxes.map(card => {
      const rect = card.getBoundingClientRect();
      const bounds = [...card.querySelectorAll('.section-title, .field, .chk, .btn, .cp-select-trigger, .input, .kv-row')]
        .filter(el => el.offsetWidth && el.offsetHeight && el.tagName !== 'SELECT').map(el => el.getBoundingClientRect());
      return Math.min(...bounds.flatMap(b => [b.left - rect.left, rect.right - b.right, b.top - rect.top, rect.bottom - b.bottom]));
    });
    return { width: panel.clientWidth, overflow: panel.scrollWidth - panel.clientWidth, insets,
      rows: boxes.slice(1).map(card => [.5 * card.querySelector('.section-title').offsetHeight + card.querySelector('.section-title').getBoundingClientRect().top,
        .5 * card.querySelector('button').offsetHeight + card.querySelector('button').getBoundingClientRect().top]),
      columns: getComputedStyle(panel.querySelector('.section-block > .grid2')).gridTemplateColumns.split(' ').length };
  });
  console.log(label, layout);
  assert.equal(layout.overflow, 0);
  assert.equal(layout.insets.length, 3);
  assert.ok(layout.insets.every(n => n >= 8));
  if (layout.width > 290) assert.ok(layout.rows.every(([a,b]) => Math.abs(a - b) < 2));
  if (layout.width > 550) assert.equal(layout.columns, 2);
  if (layout.width <= 360) assert.equal(layout.columns, 1);
  await root.screenshot({ path:`${output}/${label}.png`, animations:'disabled' });
}

(async () => {
  const browser = await chromium.launch({ channel: 'msedge' });
  await mkdir(output, { recursive: true });
  try {
    for (const theme of ['claude-parchment-light', 'claude-parchment-dark', 'claude-light']) {
      const page = await browser.newPage({ viewport: { width: 1740, height: 1120 } });
      page.setDefaultTimeout(8000);
      await page.addInitScript(id => localStorage.setItem('coo-particles:app-theme', id), theme);
      await page.goto(`${base}/editors/composition_builder.html`);
      await page.locator('.dv-tab').getByText('项目设置', { exact: true }).click();
      const root = page.locator('#projectSection');
      await root.waitFor();
      const resize = async width => {
        const sash = await page.locator('.dv-sash.dv-enabled').last().boundingBox();
        const start = sash.x + sash.width / 2;
        await page.mouse.move(start, sash.y + 150);
        await page.mouse.down();
        await page.mouse.move(start + (await root.boundingBox()).width - width, sash.y + 150, { steps: 8 });
        await page.mouse.up();
        await page.waitForFunction(width => Math.abs(document.querySelector('#projectSection').offsetWidth - width) < 6, width, { timeout: 3500 });
      };
      await resize(740);
      await checkPanel(page, theme);
      await root.locator('[data-act="add-global-var"]').click();
      await root.locator('[data-act="add-global-const"]').click();
      await root.locator('.grid-const').first().waitFor();
      await checkPanel(page, theme+'-filled');
      await resize(318);
      await checkPanel(page, theme+'-narrow');
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
