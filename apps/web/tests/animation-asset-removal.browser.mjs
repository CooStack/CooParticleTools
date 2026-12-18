import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createProjectPayload } from '../src/modules/projects/project-types.js';
import { newClip } from '../src/modules/animation/score.js';

const runtime=createRequire(`${process.env.COO_BROWSER_MODULES || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'}/_test.cjs`);
const browser=await runtime('playwright').chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']});
try {
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const project=createProjectPayload('animation','Show');
  project.assets=['Live','Missing','Unused'].map(name=>({id:name,name,type:'generator',ref:`ref-${name}`}));
  project.clips=[0,1,1].map(i=>newClip(project.assets[i]));
  await page.addInitScript(records=>{
    if(!localStorage.getItem('blogs_local_projects_v1'))localStorage.setItem('blogs_local_projects_v1',JSON.stringify(records));
  },[{id:'show',tool:'animation',name:'Show',payload:project},
    {id:'ref-Live',tool:'generator',name:'Live',payload:createProjectPayload('generator','Live')}]);
  await page.route(url=>url.pathname.startsWith('/api/projects'),route=>route.abort());
  await page.goto(`${process.env.COO_TEST_URL||'http://127.0.0.1:5173'}/animation?projectId=show`);
  const panel=page.locator('[data-animation-panel=assets]'),row=name=>panel.getByRole('button',{name:new RegExp(name)});
  const clear=panel.getByRole('button',{name:'清除失效素材'}),dialog=page.getByRole('dialog');
  const bars=page.locator('[data-animation-panel=timeline] .bar[data-clip]');
  await row('Missing').waitFor();
  await row('Live').click();
  await row('Missing').click({button:'right'});
  await page.getByRole('menuitem',{name:'删除素材引用'}).click();
  assert.match(await dialog.innerText(),/2 个实例/);
  await dialog.getByRole('button',{name:'取消'}).click();
  assert.equal(await bars.count(),3);
  await row('Unused').click();await page.keyboard.press('Delete');
  await row('Unused').waitFor({state:'detached'});
  assert.equal(await dialog.count(),0);
  await row('Live').click();await page.keyboard.press('Control+z');await row('Unused').waitFor();
  await clear.click();assert.match(await dialog.innerText(),/2 个失效素材引用/);
  await dialog.press('Escape');await dialog.waitFor({state:'detached'});
  assert.equal(await panel.locator('.item').count(),3);
  await clear.click();await dialog.getByRole('button',{name:'确认删除'}).click();
  await row('Missing').waitFor({state:'detached'});
  assert.equal(await bars.count(),1);assert.equal(await clear.isDisabled(),true);
  assert.equal(await page.locator('.issues').count(),0);
  await row('Live').click();await page.keyboard.press('Control+z');await row('Missing').waitFor();
  assert.equal(await bars.count(),3);await page.locator('.issues').waitFor();
  await clear.waitFor();await page.waitForFunction(()=>!document.querySelector('[data-animation-panel=assets] .actions button:last-child').disabled);
  await row('Live').click();await page.keyboard.press('Control+y');await row('Missing').waitFor({state:'detached'});
  assert.equal(await bars.count(),1);await page.locator('.issues').waitFor({state:'detached'});
  await row('Live').click();await page.keyboard.press('Delete');
  assert.match(await dialog.innerText(),/1 个实例/);
  await dialog.getByRole('button',{name:'确认删除'}).click();
  await bars.waitFor({state:'detached'});
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('blogs_local_projects_v1')).find(p=>p.id==='show').payload.assets.length===0);
  await page.reload();await clear.waitFor();
  assert.equal(await panel.locator('.item').count(),0);
  assert.equal(await panel.locator('select option').filter({hasText:'Live'}).count(),1);
  assert.deepEqual(errors,[]);
  console.log('PASS: asset context menu, Delete, batch cleanup, cancellation, undo, timeline and persistence');
} finally {await browser.close();}
