import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { homedir } from 'node:os';
const runtime = createRequire(`${process.env.COO_BROWSER_MODULES || `${homedir()}/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules`}/display.cjs`);
const server = await createServer({ root:fileURLToPath(new URL('..', import.meta.url)), logLevel:'error', server:{ host:'127.0.0.1',port:0 } });
let browser, page;
const errors = [], nativeDialogs = [];
try {
  await server.listen();
  browser = await runtime('playwright').chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']});
  page = await browser.newPage({viewport:{width:1440,height:940}});
  page.setDefaultTimeout(12000);
  page.on('pageerror', e => { errors.push(e.message); console.error(e.stack); });
  page.on('console', message => { if (message.type() === 'error') console.error(message.text()); });
  page.on('dialog', dialog => { nativeDialogs.push(dialog.message()); return dialog.dismiss(); });
  const click = name => page.getByRole('button',{name,exact:true}).click();
  async function fill(input,value) {
    await input.fill(String(value));
    await input.press('Tab');
  }
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/display`);
  const objects = page.locator('.display-tree-pick[data-id]:not([data-id*="#"])');
  async function add(kind) {
    await click('添加到场景根');
    await page.getByRole('menuitem',{name:`添加${kind}`,exact:true}).click();
  }
  await add('物品');
  const viewport = page.locator('[data-display-panel=preview] canvas');
  const box = await viewport.boundingBox();
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  await page.mouse.move(cx,cy-33);
  await page.mouse.down();
  await page.mouse.move(cx,cy-74,{steps:5});
  await page.mouse.up();
  const height = page.locator('[data-field=position] input').nth(1);
  assert.ok(Number(await height.inputValue()) > 0,'gizmo changes Y');
  await click('撤销');
  assert.equal(Number(await height.inputValue()),0);
  await click('创建排列');
  const member = n => page.locator('.members button').nth(n-1);
  assert.equal(await page.locator('.members button').count(),24);
  await member(5).click();
  const resource = page.getByLabel('资源 ID',{exact:true});
  await fill(resource, 'minecraft:netherite_sword');
  await member(3).click();
  assert.equal(await resource.inputValue(),'minecraft:diamond_sword');
  await click('共享配置');
  const editor = () => page.frameLocator('iframe[title="排列 PointsBuilder"]');
  const pointsDialog = page.getByRole('dialog',{name:'排列 PointsBuilder 编辑器'});
  const back = pointsDialog.getByRole('button',{name:'返回 Display',exact:true});
  async function openPoints() {
    await click('编辑点集');
    await editor().locator('html[data-editor-ready="true"]').waitFor({state:'attached'});
    assert.deepEqual(await pointsDialog.getByRole('button').allTextContents(), ['返回 Display']);
    await editor().locator('.card[data-id]').first().click();
    return editor().locator('#paramEditorHost .row').filter({ hasText: /count|点数|数量/ }).first().locator('input').first();
  }
  const closePoints = async () => {
    await back.click();
    await pointsDialog.waitFor({state:'hidden'});
    await page.getByRole('button',{name:'编辑点集',exact:true}).evaluate(button => {
      if (button !== document.activeElement) throw new Error('返回后焦点没有回到编辑点集');
    });
  };
  let field = await openPoints();
  assert.equal(Number(await field.inputValue()),24);
  await closePoints();
  assert.equal(await page.locator('.members button').count(),24);
  await page.locator('.display-bar small').getByText('已保存').waitFor();
  field = await openPoints();
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if ((window.failDisplayDraft && key.startsWith('display-points-draft:')) ||
          (window.failDisplayProject && key === 'blogs_local_projects_v1')) {
        throw new DOMException('测试写入失败', 'QuotaExceededError');
      }
      return setItem.call(this, key, value);
    };
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, ...args) {
      if (window.failDisplayDraft && value.key?.startsWith('display-points-draft:')) {
        throw new DOMException('测试草稿写入失败', 'QuotaExceededError');
      }
      return put.call(this, value, ...args);
    };
    window.failDisplayDraft = window.failDisplayProject = true;
  });
  await fill(field,4);
  await back.click();
  await pointsDialog.getByRole('alert').getByText(/未能保存草稿/).waitFor();
  assert.equal(Number(await field.inputValue()),4);
  assert.equal(await page.locator('.members button').count(),24);
  await page.evaluate(() => { window.failDisplayDraft = false; });
  await back.click();
  await pointsDialog.getByRole('alert').getByText(/Display.*保存失败/).waitFor();
  assert.equal(Number(await field.inputValue()),4);
  assert.equal(await page.locator('.members button').count(),24);
  await page.reload();
  field = await openPoints();
  await pointsDialog.getByRole('status').getByText(/已恢复未交回的草稿/).waitFor();
  assert.equal(Number(await field.inputValue()),4);
  await closePoints();
  await page.getByRole('status').getByText(/排列点数 24 → 4。.*1 个已配置序号越界/).waitFor();
  assert.equal(await page.locator('.members button').count(),4);
  await click('撤销');
  assert.equal(await page.locator('.members button').count(),24);
  await click('重做');
  assert.equal(await page.locator('.members button').count(),4);
  field = await openPoints();
  await field.fill('24');
  await closePoints();
  await member(5).click();
  assert.equal(await resource.inputValue(),'minecraft:netherite_sword');
  await fill(height, 3);
  await member(6).click({modifiers:['Shift']});
  await fill(page.getByLabel('位置 x',{exact:true}), 2);
  await member(6).click();
  assert.equal(Number(await height.inputValue()),0);
  await member(5).click();
  assert.equal(Number(await height.inputValue()),3);
  await click('恢复位置');
  await click('共享配置');
  await click('＋ 新建动作');
  await fill(page.getByLabel('动作时长'),10);
  await page.getByTitle('旋转关键帧',{exact:true}).click();
  await fill(page.getByLabel('播放头',{exact:true}),10);
  const y = page.locator('[data-field=rotation] input').nth(1);
  await fill(y,1080);
  assert.equal(await page.locator('.diamond').count(),2);
  await fill(page.getByLabel('播放头',{exact:true}),5);
  assert.equal(Number(await y.inputValue()),540);
  const order = page.locator('select[aria-label=播放顺序]');
  await order.selectOption('forward',{force:true});
  await page.getByText('首个 0 · 末个 46 → 56 tick').waitFor();
  await click('布局');
  assert.equal(Number(await y.inputValue()),0);
  await add('挂点');
  const anchor = objects.filter({ hasText: '挂点' });
  await anchor.waitFor();
  await click('撤销');
  // 场景树会短暂保留正在退出的 inert 行，等动画结束再统计 DOM。
  await anchor.waitFor({ state: 'detached' });
  assert.equal(await objects.count(),1);
  await click('重做');
  assert.equal(await objects.count(),2);
  await objects.first().click();
  await page.evaluate(() => new Promise(resolve => window.dispatchEvent(new CustomEvent('coo-project-close-request',{detail:{respondWith:p=>p.then(resolve)}}))));
  await page.reload();
  await member(5).click();
  assert.equal(await resource.inputValue(),'minecraft:netherite_sword');
  await page.locator('.display-bar small').getByText('已保存').waitFor();
  await page.setViewportSize({width:560,height:780});
  await page.waitForFunction(()=>document.querySelector('[data-display-panel=preview] canvas')?.clientWidth > 480);
  await page.locator('.dv-tab').filter({hasText:'场景'}).click();
  await add('组');
  assert.equal(await objects.count(),3);
  await page.setViewportSize({width:1440,height:940});
  await page.locator('[data-display-panel=inspector]').waitFor();
  assert.deepEqual(nativeDialogs,[]);
  assert.deepEqual(errors,[]);
  console.log('Display scene / single return / write failures / recovery / focus / keys / undo / reopen OK');
} catch (error) {
  console.error((await page?.locator('body').innerText())?.slice(-1600));
  console.error(await page?.locator('dialog[open]').allTextContents());
  throw error;
} finally {
  if(page && process.env.DISPLAY_SCREENSHOT) await page.screenshot({path:process.env.DISPLAY_SCREENSHOT});
  await browser?.close();
  await server.close();
}
