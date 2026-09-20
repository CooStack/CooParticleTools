const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const runtimeRequire = process.env.COO_BROWSER_MODULES
  ? createRequire(path.join(process.env.COO_BROWSER_MODULES, '_contrast.cjs'))
  : require;
const { chromium } = runtimeRequire('playwright');
const { PNG } = runtimeRequire('pngjs');
const base = process.env.COO_TEST_URL || 'http://127.0.0.1:5174';
const themes = ['dark-1', 'light-1', ...['dark', 'light'].flatMap((mode) =>
  ['blue', 'green', 'violet', 'neutral'].map((hue) => `glass-${mode}-${hue}`))];
const luminance = (rgb) => rgb.slice(0, 3).map((v) => {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
const contrast = (a, b) => {
  const l1 = luminance(a), l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
};

(async () => {
  const browser = await chromium.launch({ headless: true, channel: process.env.COO_BROWSER_CHANNEL || 'msedge' });
  const failures = [];
  const report = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 1 });
    // Exercise real markup and the complete CSS cascade without starting editor
    // simulations or reading/writing a user's projects.
    await page.route('**/*', (route) => route.request().resourceType() === 'script'
      ? route.abort() : route.continue());
    for (const file of ['composition_builder', 'pointsbuilder', 'composition_pointsbuilder', 'shader_builder']) {
      await page.goto(`${base}/legacy/${file}.html`, { waitUntil: 'networkidle' });
      await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; animation: none !important; }' });
      await page.evaluate(() => {
        document.querySelectorAll('#settingsMask, #settingsModal').forEach((node) => node.classList.remove('hidden'));
        const panel = document.querySelector('#settingsModal .modal-body');
        const fixture = document.createElement('div');
        fixture.style.cssText = 'display:flex;gap:12px;align-items:center;margin-top:12px';
        fixture.innerHTML = '<button class="btn primary" data-probe="primary">主操作</button>'
          + '<button class="btn danger" data-probe="danger">删除</button>'
          + '<button class="tab active" data-probe="tab">已选中</button>'
          + '<span data-probe="muted" style="color:var(--muted)">辅助文字</span>'
          + '<span data-probe="muted2" style="color:var(--muted2)">提示文字</span>';
        panel.prepend(fixture);
      });
      for (const theme of themes) {
        await page.evaluate((value) => { document.body.dataset.theme = value; }, theme);
        for (const state of ['normal', 'hover', 'focus']) {
          await page.mouse.move(1, 1);
          await page.evaluate(() => document.activeElement?.blur());
          const primary = page.locator('[data-probe="primary"]');
          if (state === 'hover') await primary.hover();
          if (state === 'focus') await primary.focus();
          await page.waitForTimeout(180);
          const samples = await page.evaluate(() => {
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 1;
            const ctx = canvas.getContext('2d');
            return [...document.querySelectorAll('[data-probe], #settingsModal .settings-label, #settingsModal .settings-panel-title, #settingsModal .settings-toggle span, #settingsModal button, #settingsModal input:not([type="checkbox"]):not([type="range"]), #settingsModal select')]
              .filter((node) => node.getClientRects().length)
              .map((node, index) => {
                const rect = node.getBoundingClientRect();
                ctx.clearRect(0, 0, 1, 1);
                ctx.fillStyle = getComputedStyle(node).color;
                ctx.fillRect(0, 0, 1, 1);
                const ink = [...ctx.getImageData(0, 0, 1, 1).data];
                node.dataset.contrastSample = index;
                return { label: node.dataset.probe || node.id || node.textContent.trim(), ink,
                  x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
              });
          });
          // Remove only ink; screenshot now exposes the actual composited fill,
          // including gradients, transparency and the surfaces underneath.
          const hide = await page.addStyleTag({ content: '[data-contrast-sample] { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; }' });
          const image = PNG.sync.read(await page.screenshot());
          await hide.evaluate((node) => node.remove());
          for (const sample of samples) {
            const x = Math.floor(sample.x), y = Math.floor(sample.y);
            if (x < 0 || y < 0 || x >= image.width || y >= image.height) continue;
            const offset = (y * image.width + x) * 4;
            const background = [...image.data.subarray(offset, offset + 3)];
            const alpha = sample.ink[3] / 255;
            const foreground = sample.ink.slice(0, 3).map((value, i) => value * alpha + background[i] * (1 - alpha));
            const ratio = contrast(foreground, background);
            const result = { file, theme, state, label: sample.label, ratio: +ratio.toFixed(2) };
            report.push(result);
            if (ratio < 4.5) failures.push(result);
          }
        }
        if (file === 'composition_builder' && ['dark-1', 'light-1', 'glass-light-green'].includes(theme)) {
          fs.mkdirSync(path.resolve('.probe'), { recursive: true });
          await page.locator('#settingsModal').screenshot({ path: `.probe/contrast-${theme}.png` });
        }
      }
    }
    fs.writeFileSync('.probe/legacy-contrast-report.json', JSON.stringify(report, null, 2));
    console.log(`${report.length} rendered contrast checks; ${failures.length} failures.`);
    assert.equal(failures.length, 0, JSON.stringify(failures.slice(0, 20), null, 2));
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
