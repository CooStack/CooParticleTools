const assert = require('node:assert/strict');
const { join } = require('node:path');
const { createRequire } = require('node:module');
const runtimeRequire = createRequire(join(process.env.COO_BROWSER_MODULES
  || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', '_layout.cjs'));
const { chromium } = runtimeRequire('playwright');

async function columns(field) {
  return field.evaluate(node => {
    const label = node.firstElementChild.getBoundingClientRect();
    const control = node.lastElementChild.getBoundingClientRect();
    return { label: label.toJSON(), control: control.toJSON(), overflow: node.scrollWidth > node.clientWidth + 1 };
  });
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1540, height: 950 } });
    await page.goto(`${process.env.COO_TEST_URL || 'http://127.0.0.1:5174'}/generator`);
    await page.locator('.inspector-categories').waitFor();
    const emission = page.locator('.emitter-inspector-stack .field').filter({ hasText: '生效起点 Tick' });
    const row = await columns(emission);
    assert.ok(row.control.left - row.label.right >= 8);
    assert.ok(!row.overflow && row.label.top < row.control.bottom);

    await page.getByRole('button', { name: '外观', exact: true }).click();
    const appearance = page.locator('.emitter-inspector-stack:visible').filter({ hasText: '渲染与姿态' });
    const alignment = await appearance.evaluate(node => {
      const box = element => element.getBoundingClientRect();
      const field = text => [...node.querySelectorAll('.field')]
        .find(row => row.firstElementChild?.textContent.trim() === text);
      const fields = ['可见距离', '颜色渐变', '相机模式', '渲染锚点', '跟随粒子运动朝向', '不透明度 %', '亮度', '缩放模式', '宽度倍率', '速度上限']
        .map(text => field(text).querySelector('.cp-select-trigger') || field(text).lastElementChild);
      const swatch = node.querySelector('.color-picker-input');
      const text = node.querySelector('.color-text-input');
      const color = node.querySelector('.appearance-color-row');
      const mode = node.querySelector('.appearance-color-head .cp-select-trigger');
      return {
        starts: [...fields, swatch].map(control => box(control).left),
        textWidth: box(text).width,
        controlsWidth: box(color.lastElementChild).width,
        modeGap: box(mode).left - box(text).right,
        modeTop: box(mode).top,
        textTop: box(text).top,
        duplicateChannels: node.querySelectorAll('.color-channel-grid').length
      };
    });
    assert.ok(Math.max(...alignment.starts) - Math.min(...alignment.starts) <= 1, JSON.stringify(alignment));
    assert.ok(alignment.textWidth < alignment.controlsWidth * 0.65, JSON.stringify(alignment));
    assert.ok(alignment.modeGap >= 8 && Math.abs(alignment.modeTop - alignment.textTop) <= 3, JSON.stringify(alignment));
    assert.equal(alignment.duplicateChannels, 0);
    const colorMode = appearance.locator('.appearance-color-head .cp-select-trigger').first();
    await colorMode.click();
    await page.getByRole('option', { name: '独立变量', exact: true }).click();
    const channels = appearance.locator('.appearance-color-row .bindable-axis-grid');
    assert.deepEqual(await channels.locator('.axis-chip').allTextContents(), ['R', 'G', 'B']);
    assert.equal(await channels.evaluate(node => getComputedStyle(node).gridTemplateColumns.split(' ').length), 3);
    const compactAppearance = await appearance.evaluate(node => {
      node.style.width = '185px';
      const color = node.querySelector('.appearance-color-row');
      const [label, controls] = color.children;
      const channels = color.querySelector('.bindable-axis-grid');
      const layout = {
        stacked: controls.getBoundingClientRect().top >= label.getBoundingClientRect().bottom,
        columns: getComputedStyle(channels).gridTemplateColumns.split(' ').length,
        overflow: node.scrollWidth > node.clientWidth + 1
      };
      node.style.removeProperty('width');
      return layout;
    });
    assert.deepEqual(compactAppearance, { stacked: true, columns: 1, overflow: false });

    await page.locator('.dv-tab').getByText('项目与变量', { exact: true }).click();
    const projectSections = page.locator('.emitter-inspector-stack > .editor-section:visible')
      .filter({ has: page.locator('.section-title').filter({ hasText: /^(变量|常量)$/ }) });
    await projectSections.last().waitFor();
    const sections = await projectSections.evaluateAll(nodes =>
      nodes.map(node => node.getBoundingClientRect().toJSON()));
    assert.equal(sections.length, 2);
    assert.ok(sections[1].top - sections[0].bottom >= 8);

    await page.getByRole('button', { name: '路径工作区', exact: true }).click();
    const inspector = page.locator('.path-inspector');
    const period = inspector.locator('.field').filter({ hasText: '周期 Tick' });
    const desktop = await columns(period);
    const binding = await inspector.locator('.path-binding').first().boundingBox();
    assert.ok(desktop.control.left - desktop.label.right >= 8);
    assert.ok(Math.abs(binding.x - desktop.control.left) <= 1);
    assert.equal(await inspector.getByRole('checkbox', { name: '启用路径', exact: true }).count(), 1);
    await inspector.evaluate(node => { node.style.width = '220px'; });
    const narrow = await columns(period);
    assert.ok(narrow.control.top >= narrow.label.bottom);
    assert.ok(!narrow.overflow);
    assert.ok(await inspector.evaluate(node => node.scrollWidth <= node.clientWidth + 1));
    console.log('PASS inspector columns, field and binding alignment, project island gaps, narrow dock fallback');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
