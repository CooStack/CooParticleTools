const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const runtime = createRequire(`${process.env.COO_BROWSER_MODULES || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'}/_test.cjs`);
const { chromium } = runtime('playwright');

const longName = 'LongParticleCompositionNameForHorizontalScrolling';
const workspace = {
  ok: true, root: 'C:/ParticleWorkspace', name: 'ParticleWorkspace',
  modules: [{
    path: 'common',
    tree: {
      name: 'effects', packageName: 'cn.coostack.effects', files: [],
      folders: [{
        name: 'particles', packageName: 'cn.coostack.effects.particles', folders: [],
        files: [{ name: `${longName}.cpc`, filePath: `C:/ParticleWorkspace/${longName}.cpc` }]
      }]
    }
  }]
};

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', ignoreDefaultArgs: ['--hide-scrollbars'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 720 }, reducedMotion: 'no-preference' });
    await page.addInitScript((fixture) => {
      window.cooParticlesShell = { listParticleWorkspace: async () => fixture };
    }, workspace);
    await page.goto(`${process.env.COO_TEST_URL || 'http://127.0.0.1:5174'}/project-workspace`);

    const tree = page.locator('.particle-project-tree');
    const folder = page.getByRole('treeitem', { name: 'particles' });
    const file = page.getByRole('treeitem', { name: longName });
    const handle = page.locator('.explorer-handle');
    const divider = page.getByRole('separator', { name: '调整项目树宽度' });
    await folder.waitFor();
    assert.equal(await tree.evaluate((node) => node.scrollWidth - node.clientWidth), 0);
    const scrollbarHeight = () => tree.evaluate((node) => node.offsetHeight - node.clientHeight);
    const noOverflowHeight = await scrollbarHeight();
    await folder.click();
    const scroll = await file.evaluate((row) => {
      const scrollport = row.closest('.particle-project-tree');
      const label = row.querySelector('.tree-label');
      const viewport = scrollport.getBoundingClientRect();
      const startReachable = label.getBoundingClientRect().left >= viewport.left;
      scrollport.scrollLeft = scrollport.scrollWidth;
      return {
        startReachable,
        endReachable: label.getBoundingClientRect().right <= viewport.left + scrollport.clientWidth + 1,
        scrollLeft: scrollport.scrollLeft
      };
    });
    assert.ok(scroll.startReachable && scroll.endReachable && scroll.scrollLeft > 0, JSON.stringify(scroll));
    assert.ok(await scrollbarHeight() > noOverflowHeight, 'overflow displays a scrollbar at the bottom of the tree');

    const edge = await divider.boundingBox();
    const grip = await handle.boundingBox();
    assert.ok(Math.abs(grip.y + grip.height / 2 - (edge.y + edge.height / 2)) < 1);
    assert.equal(grip.x, edge.x + edge.width);

    async function verifySlide(expanding) {
      const { start, end, widths } = await handle.evaluate(async (button, expanding) => {
        const explorer = document.querySelector('#particle-explorer');
        const width = () => explorer.getBoundingClientRect().width;
        const start = width();
        const widths = [];
        button.click();
        // Respect the monitor refresh rate. A fixed frame count cuts the slide short on 240 Hz displays.
        const deadline = performance.now() + 2000;
        while (performance.now() < deadline) {
          await new Promise(requestAnimationFrame);
          widths.push(width());
          if (expanding ? width() >= 288 : width() === 0) break;
        }
        return { start, end: width(), widths };
      }, expanding);
      assert.equal(start, expanding ? 0 : 288);
      assert.equal(end, expanding ? 288 : 0);
      assert.ok(widths.some((width) => width > 0 && width < 288), 'drawer moves through intermediate widths');
    }

    await verifySlide(false);
    assert.equal(await handle.getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('#particle-explorer').evaluate((node) => node.inert), true);
    assert.equal(await file.count(), 0);
    assert.equal(await divider.count(), 0);
    await verifySlide(true);
    assert.equal(await handle.getAttribute('aria-expanded'), 'true');
    assert.equal(await tree.evaluate((node) => node.scrollLeft), scroll.scrollLeft);
    assert.equal(await file.count(), 1);

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 480, height: 650 });
    const explorer = page.locator('#particle-explorer');
    await page.waitForFunction(() => document.querySelector('#particle-explorer').clientWidth < 288);
    assert.ok(await tree.evaluate((node) => node.scrollWidth > node.clientWidth));
    await handle.press('Enter');
    assert.equal(await explorer.evaluate((node) => node.clientWidth), 0);
    assert.equal(await handle.evaluate((node) => document.activeElement === node), true);
    await handle.press('Space');
    const before = await explorer.evaluate((node) => node.clientWidth);
    await divider.press('ArrowLeft');
    assert.equal(await explorer.evaluate((node) => node.clientWidth), before - 16);
    const resizeEdge = await divider.boundingBox();
    await page.mouse.move(resizeEdge.x + 0.5, resizeEdge.y + 80);
    await page.mouse.down();
    await page.mouse.move(resizeEdge.x + 12.5, resizeEdge.y + 80, { steps: 3 });
    await page.mouse.up();
    assert.equal(await explorer.evaluate((node) => node.clientWidth), before - 4);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 480);
    console.log('PASS particle explorer: local horizontal scroll, centered drawer, two-way animation, keyboard and reduced motion.');
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
