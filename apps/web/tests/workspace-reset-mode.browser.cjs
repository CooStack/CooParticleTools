const assert = require('node:assert/strict');
const { resetWorkspace } = require('./workspace-reset-helpers.cjs');
const { chromium } = require('C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
(async () => {
 const browser = await chromium.launch({channel:'chrome'});
 try {
  for (const route of ['generator','editors/composition_builder.html']) {
   const page = await browser.newPage({viewport:{width:1600,height:1000}});
   const errors=[]; page.on('pageerror', e=>errors.push(e.message));
   await page.goto(`${process.env.COO_TEST_URL || 'http://127.0.0.1:7604'}/${route}`);
   await page.locator('.coo-docking-workspace').waitFor();
   for(let i=0;i<3;i++) {
    await resetWorkspace(page);
    await page.waitForTimeout(200);
    const rects=await page.locator('.coo-dock-content').evaluateAll(es=>es.filter(e=>e.getBoundingClientRect().width>0).map(e=>{const r=e.getBoundingClientRect();return {y:r.y,bottom:r.bottom,w:r.width,h:r.height};}));
    assert.ok(rects.length>=3);
    assert.ok(rects.every(r=>r.y<200 && r.bottom<=1001 && r.h>300),JSON.stringify(rects));
   }
   if(route==='generator') {
    assert.equal(await page.locator('.dv-tab').filter({hasText:/^发射器$/}).count(),0);
    const objects=page.locator('.dv-tab').filter({hasText:/^对象$/});
    await objects.click();
    await page.getByRole('button',{name:'增加发射器',exact:true}).waitFor({state:'visible'});
    await page.locator('.emitter-list-card').first().waitFor({state:'visible'});
    const bounds=await page.locator('.coo-docking-workspace').boundingBox();
    for(let i=0;i<3;i++) {
     await page.getByRole('button',{name:'路径工作区',exact:true}).click();
     await page.waitForTimeout(150);
     await page.locator('.path-inspector').waitFor({state:'visible',timeout:3000});
     await page.getByRole('button',{name:'路径工作区',exact:true}).click();
     await page.waitForTimeout(150);
     assert.deepEqual(await page.locator('.coo-docking-workspace').boundingBox(),bounds);
     await page.locator('.inspector-categories').waitFor({state:'visible'});
    }
    const settings = page.getByRole('button', { name: '设置', exact: true });
    const name = page.getByLabel('类名', { exact: true });
    const projectReset = page.getByRole('button', { name: '重置发射器项目', exact: true });
    assert.equal(await projectReset.count(), 0);
    await settings.click();
    const original = await name.inputValue();
    await name.fill('MyCustomEmitter');
    await page.locator('.generator-settings-close').click();
    await resetWorkspace(page);
    await settings.click();
    assert.equal(await name.inputValue(), 'MyCustomEmitter', 'layout reset preserves project parameters');
    for (const accept of [false, true]) {
     const [prompt] = await Promise.all([
      page.waitForEvent('dialog').then(async dialog => {
       await (accept ? dialog.accept() : dialog.dismiss());
       return dialog.message();
      }),
      projectReset.click(),
     ]);
     assert.match(prompt, /重置当前发射器项目/);
     if (accept) await settings.click();
     assert.equal(await name.inputValue(), accept ? original : 'MyCustomEmitter');
    }
   }
   assert.deepEqual(errors,[]);
   console.log('PASS',route,'reset without window resize; mode switch and merged objects');
   await page.close();
  }
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
