const assert = require('node:assert/strict');
const { chromium } = require('C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
(async () => {
 const browser = await chromium.launch({channel:'chrome'});
 try {
  const page = await browser.newPage({viewport:{width:1480,height:940}});
  const errors=[]; page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`${process.env.COO_TEST_URL || 'http://127.0.0.1:7604'}/generator`);
  await page.locator('.inspector-categories').waitFor();
  assert.equal(await page.locator('.inspector-categories button').count(),6);
  assert.equal(await page.locator('.coo-dock-content.generator-preview .dock-header').isVisible(),false);
  await page.locator('.view-switch').getByRole('button',{name:'路径',exact:true}).click();
  await page.locator('.path-inspector').getByLabel('启用路径',{exact:true}).check();
  await page.locator('.dv-tabs-overflow-dropdown-root').first().click();
  const menu=page.locator('.dv-tabs-overflow-container');
  await menu.waitFor({state:'visible'});
  assert.ok(await menu.evaluate(el=>{
   const r=el.getBoundingClientRect();
   return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+15));
  }));
  await menu.locator('.dv-tab').filter({hasText:'GPU 粒子处理力'}).click();
  const commandPanel = page.locator('[data-dock-tab="left-force_commands"] .path-command-panel-disabled');
  await commandPanel.waitFor({state:'visible'});
  assert.ok(await commandPanel.evaluate(el=>el.inert));
  assert.deepEqual(errors,[]);
  console.log('PASS grouped categories, path enable, disabled command UI, overflow menu hit testing');
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
