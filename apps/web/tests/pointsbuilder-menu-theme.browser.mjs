import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { APP_THEME_STORAGE_KEY, THEME_IDS } from '../src/modules/theme/options.js';

const require = process.env.COO_BROWSER_MODULES
  ? createRequire(join(process.env.COO_BROWSER_MODULES, '_pointsbuilder-menu.cjs'))
  : createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const url = `${process.env.COO_TEST_URL || 'http://127.0.0.1:5174'}/editors/pointsbuilder.html?pb_debug=1`;

function measureRow(row) {
  return row.evaluate(button => {
    const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const surface = getComputedStyle(button.closest('.pb-context-menu')).backgroundColor;
    const style = getComputedStyle(button);
    const label = button.querySelector('.pb-context-menu-label');
    const ink = getComputedStyle(label).color;
    const sample = (backdrop, foreground) => {
      context.clearRect(0, 0, 1, 1);
      for (const paint of [backdrop, surface, style.backgroundColor, ...(foreground ? [ink] : [])]) {
        context.fillStyle = paint;
        context.fillRect(0, 0, 1, 1);
      }
      return [...context.getImageData(0, 0, 1, 1).data];
    };
    const luminance = channels => [0.2126, 0.7152, 0.0722].reduce((sum, weight, index) => {
      const value = channels[index] / 255;
      return sum + weight * (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    }, 0);
    const contrast = foreground => Math.min(...['#000', '#fff'].map(backdrop => {
      const levels = [luminance(sample(backdrop, foreground)), luminance(sample(backdrop, false))];
      return (Math.max(...levels) + 0.05) / (Math.min(...levels) + 0.05);
    }));
    const indicator = button.querySelector('.pb-context-menu-indicator');
    const indicatorInk = indicator && getComputedStyle(indicator).borderTopColor;
    return {
      ratio: contrast(ink),
      indicatorRatio: indicator ? contrast(ink) : null,
      background: style.backgroundColor,
      border: style.borderColor,
      focusRing: style.boxShadow,
      clipped: label.scrollWidth > label.clientWidth || label.scrollHeight > label.clientHeight,
      indicator: indicator && [indicator.getAttribute('aria-hidden'), getComputedStyle(indicator).borderTopColor],
      ink,
    };
  });
}

async function assertReadable(row, description) {
  const result = await measureRow(row);
  assert.ok(result.ratio >= 4.5, `${description}: ${result.ratio.toFixed(2)}:1`);
  assert.equal(result.clipped, false, `${description}: label must fit`);
  return result;
}

async function assertFits(menu, viewport) {
  const { x, y, width, height } = await menu.boundingBox();
  assert.ok(x >= 0 && y >= 0 && x + width <= viewport.width + 1 && y + height <= viewport.height + 1,
    `menu ${JSON.stringify({ x, y, width, height })} overflows viewport ${JSON.stringify(viewport)}`);
}

const browser = await chromium.launch({
  channel: process.env.COO_BROWSER_CHANNEL || 'msedge',
  args: ['--enable-unsafe-swiftshader'],
});
try {
  const viewport = { width: 1150, height: 750 };
  const page = await browser.newPage({ viewport, reducedMotion: 'reduce' });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(url);
  for (const theme of THEME_IDS) {
    await page.evaluate(([key, value]) => localStorage.setItem(key, value), [APP_THEME_STORAGE_KEY, theme]);
    await page.reload();
    await page.waitForFunction(id => document.body.dataset.theme === id && window.__pointsBuilderDebug, theme);
    await page.locator('#fileJson').setInputFiles({
      name: 'context-menu-fixture.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ root: { id: 'root', kind: 'ROOT', children: [
        { id: 'menu-circle', kind: 'add_circle', params: { r: 2, count: 12 }, children: [] },
      ] } })),
    });

    const card = page.locator('.card[data-id="menu-circle"] .card-head');
    await card.click({ button: 'right' });
    const menu = page.locator('#pbActionMenu');
    await menu.waitFor();
    await assertFits(menu, viewport);
    const insert = await assertReadable(menu.getByRole('button', { name: '向上插入卡片' }), `${theme} insert`);
    const deletion = menu.getByRole('button', { name: '删除', exact: true });
    const normal = await assertReadable(deletion, `${theme} delete`);
    assert.notEqual(normal.ink, insert.ink, `${theme}: destructive action has a distinct foreground`);
    await deletion.hover();
    const hover = await assertReadable(deletion, `${theme} delete hover`);
    assert.notEqual(hover.background, normal.background);
    const deletionRect = await deletion.boundingBox();
    await page.mouse.move(deletionRect.x + deletionRect.width / 2, deletionRect.y + deletionRect.height / 2);
    await page.mouse.down();
    await assertReadable(deletion, `${theme} delete pressed`);
    await page.mouse.move(5, 5);
    await page.mouse.up();
    await deletion.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    assert.ok(await deletion.evaluate(button => button.matches(':focus-visible')));
    const keyboard = await assertReadable(deletion, `${theme} delete focus`);
    assert.notEqual(keyboard.focusRing, 'none');

    const group = menu.getByRole('button', { name: '创建组', exact: true });
    const collapsed = await assertReadable(group, `${theme} group`);
    assert.deepEqual(collapsed.indicator, ['true', collapsed.ink]);
    assert.ok(collapsed.indicatorRatio >= 4.5, `${theme} submenu arrow: ${collapsed.indicatorRatio.toFixed(2)}:1`);
    await group.hover();
    const submenu = page.locator('.pb-context-submenu');
    await submenu.waitFor();
    assert.equal(await group.getAttribute('aria-expanded'), 'true');
    const expanded = await assertReadable(group, `${theme} group expanded`);
    assert.notEqual(expanded.border, collapsed.border);
    await assertFits(submenu, viewport);
    const rotation = submenu.getByRole('button', { name: '旋转嵌套组', exact: true });
    const submenuDefault = await assertReadable(rotation, `${theme} submenu`);
    await rotation.hover();
    const submenuHover = await assertReadable(rotation, `${theme} submenu hover`);
    assert.notEqual(submenuHover.background, submenuDefault.background);
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'hidden' });
    assert.equal(await submenu.count(), 0);
    console.log(`${theme}: ${Math.min(insert.ratio, normal.ratio, hover.ratio, keyboard.ratio, expanded.ratio, submenuHover.ratio).toFixed(2)}:1 minimum`);
  }

  // Use the isolated fixture to exercise an actual submenu action and its resulting card.
  const card = page.locator('.card[data-id="menu-circle"] .card-head');
  const menu = page.locator('#pbActionMenu');
  await card.click({ button: 'right' });
  await menu.getByRole('button', { name: '创建组', exact: true }).hover();
  await page.locator('.pb-context-submenu').getByRole('button', { name: '旋转嵌套组', exact: true }).click();
  await page.waitForFunction(() => window.__pointsBuilderDebug.getState().root.children[0]?.kind === 'add_with');
  await menu.waitFor({ state: 'hidden' });

  // Open near the right edge at a short viewport and scroll to the last command.
  const compact = { width: 420, height: 350 };
  // The editor dismisses open menus on resize. Wait for that event and the
  // layout pass before opening the compact menu, just as a user would.
  await page.evaluate(() => {
    window.addEventListener('resize', () => {
      requestAnimationFrame(() => requestAnimationFrame(() => {
        document.documentElement.dataset.testViewportSettled = 'true';
      }));
    }, { once: true });
  });
  await page.setViewportSize(compact);
  await page.waitForFunction(() => document.documentElement.dataset.testViewportSettled === 'true');
  const groupId = await page.evaluate(() => window.__pointsBuilderDebug.getState().root.children[0].id);
  assert.ok(await page.evaluate(id => window.__pointsBuilderDebug.openActionMenuForTargets(415, 345, [id]), groupId));
  await menu.waitFor({ state: 'visible' });
  await assertFits(menu, compact);
  const convert = menu.getByRole('button', { name: '转换', exact: true });
  await convert.hover();
  const submenu = page.locator('.pb-context-submenu');
  await submenu.waitFor();
  await assertFits(submenu, compact);
  assert.ok((await submenu.boundingBox()).x < (await menu.boundingBox()).x);
  const list = menu.locator('.pb-context-menu-list');
  assert.ok(await list.evaluate(el => el.scrollHeight > el.clientHeight));
  await list.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await submenu.waitFor({ state: 'hidden' });
  assert.equal(await menu.isVisible(), true);
  const deletion = menu.getByRole('button', { name: '删除', exact: true });
  assert.equal(await deletion.evaluate(el => {
    const row = el.getBoundingClientRect();
    const list = el.parentElement.getBoundingClientRect();
    return row.top >= list.top && row.bottom <= list.bottom + 1;
  }), true);

  await page.emulateMedia({ forcedColors: 'active' });
  const indicator = await convert.locator('.pb-context-menu-indicator').evaluate(el => {
    const icon = getComputedStyle(el);
    const item = getComputedStyle(el.closest('button'));
    return { adjustment: icon.forcedColorAdjust, mask: icon.maskImage, icon: icon.backgroundColor, fill: item.backgroundColor };
  });
  assert.equal(indicator.adjustment, 'none');
  assert.notEqual(indicator.mask, 'none');
  assert.notEqual(indicator.icon, indicator.fill, 'the submenu arrow must be distinguishable in system forced colors');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
