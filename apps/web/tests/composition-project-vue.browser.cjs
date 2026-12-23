const { chromium } = require('C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const base = (process.env.COO_TEST_URL || 'http://127.0.0.1:7597').replace(/\/$/, '');
const baseline = process.env.COO_PROJECT_BASELINE === '1';

(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${base}/editors/composition_builder.html?__perfDebug=1`);
    await page.waitForFunction(() => !!globalThis.__compositionBuilderApp);
    await page.locator('.dv-tab').getByText('项目设置', { exact: true }).click();
    const root = page.locator('#projectSection');
    const scope = page.locator('#compositionBehaviorSection');
    const input = async (selector, value, panel = root) => {
      const control = panel.locator(selector).first();
      const field = await control.evaluate(el => el.matches('input,textarea')) ? control : control.locator('input').first();
      await field.fill(value);
      await field.press('Tab');
    };
    const select = async (selector, value, panel = root) => {
      await panel.locator(selector).first().evaluate((el, value) => {
        const select = el.matches('select') ? el : el.querySelector('select');
        select.value = value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }, value);
    };
    await input('[data-pf="projectName"]', 'InspectorParity');
    await input('[data-pf="disabledInterval"]', '14');
    await select('[data-pf="compositionType"]', 'sequenced');
    assert.equal(await root.locator('.tick-actions').count(), 0);
    await select('[data-project-scale-field="type"]', 'bezier');
    await input('[data-project-scale-field="tick"]', '24');
    await select('[data-project-alpha-field="type"]', 'alpha');
    await input('[data-project-alpha-field="min"]', '0.25');
    await root.getByText('项目变量', { exact: true }).waitFor();
    await root.locator('[data-act="add-global-var"]').click();
    const index = await page.evaluate(() => globalThis.__compositionBuilderApp.state.globalVars.length - 1);
    await input(`[data-var-idx="${index}"][data-var-field="name"]`, 'parityValue');
    await select(`[data-var-idx="${index}"][data-var-field="type"]`, 'Vector3f');
    await input(`[data-var-idx="${index}"][data-var-field="value"] .vector-input__color-text`, '#336699');
    assert.equal(await root.getByRole('checkbox', { name: '@CodecField', exact: true }).isChecked(), true);
    await root.locator('[data-act="add-global-const"]').click();

    await page.locator('.dv-tab').getByText('根组合行为', { exact: true }).click();
    const flow = scope.locator('.tick-actions');
    const chooseNode = async (label) => {
      await flow.getByRole('button', { name: '适应画布', exact: true }).click();
      await flow.locator('.block-catalog').getByRole('button', { name: label, exact: true }).click();
      await flow.locator('.tick-snap[data-owner="entry"][data-port="next"]').last().click();
    };
    assert.equal(await flow.getByRole('button', { name: '变量与常量', exact: true }).count(), 0);
    assert.equal(await scope.locator('[data-act="add-global-var"]').count(), 0);
    await chooseNode('临时变量');
    await input('[data-tick-kind="local"] input[aria-label="变量名称"]', 'tickLocal', scope);
    await chooseNode('显示下一批粒子');
    await chooseNode('绕组合轴旋转');
    const angle = flow.getByRole('spinbutton', { name: '弧度 (rad)', exact: true });
    await angle.fill('0.75');
    await angle.press('Enter');
    const state = await page.evaluate(() => {
      const app = globalThis.__compositionBuilderApp;
      app.generateCodeAndRender(true);
      return { state: app.state, code: app.dom.kotlinOut.textContent };
    });
    assert.equal(state.state.projectName, 'InspectorParity');
    assert.equal(state.state.disabledInterval, 14);
    assert.equal(state.state.projectScale.tick, 24);
    assert.equal(state.state.projectAlpha.min, 0.25);
    assert.deepEqual(state.state.displayActions, []);
    assert.equal(state.state.tickActions.find(node => node.kind === 'composeRotate').amount, 0.75);
    assert.match(state.code, /addMultiple\(1\)[\s\S]*rotateAsAxis\(0\.75\)/);
    assert.equal(state.state.globalVars[index].name, 'parityValue');
    assert.match(state.code, /^    @CodecField\n    var parityValue: Vector3f = /m);
    assert.match(state.code, /addPreTickAction \{[\s\S]*?var tickLocal: Double = 0\.0/);
    assert.equal(state.state.globalVars.some(item => item.name === 'tickLocal'), false);
    assert.ok(state.code.includes('InspectorParity'));
    fs.mkdirSync('test-results/composition-project', { recursive: true });
    await page.screenshot({ path: `test-results/composition-project/${baseline ? 'baseline' : 'vue'}-desktop.png`, fullPage: true });
    fs.writeFileSync(`test-results/composition-project/${baseline ? 'baseline' : 'vue'}-state.json`, JSON.stringify(state, null, 2));
    assert.deepEqual(errors, []);
    console.log(`Composition project ${baseline ? 'baseline' : 'Vue'} parity passed`);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
