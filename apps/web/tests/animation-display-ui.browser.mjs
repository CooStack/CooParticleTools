import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const runtime = createRequire(`${process.env.COO_BROWSER_MODULES || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'}/_test.cjs`);
const browser = await runtime('playwright').chromium.launch({channel:'msedge', args:['--enable-webgl','--ignore-gpu-blocklist']});
try {
  const page = await browser.newPage({viewport:{width:1440,height:960}});
  const errors = [];
  page.on('pageerror', error => { errors.push(error.message); console.error(error.message); });
  page.setDefaultTimeout(8000);
  await page.route(url=>url.pathname.startsWith('/api/projects'), route=>route.abort());
  await page.addInitScript(() => {
    if (localStorage.getItem('blogs_local_projects_v1')) return;
    const vec = (x=0,y=0,z=0) => ({x,y,z});
    const nodes = ['Blade','Guard'].map((id,i)=>({id,name:id,parentId:null,kind:'item',visible:true,
      position:vec(i*1.5),rotation:vec(),modelRotation:vec(),pivot:vec(),scale:vec(1,1,1),resource:'minecraft:diamond_sword',state:{},facing:'inherit'}));
    const source = {tool:'display',schemaVersion:1,projectName:'Swords',packageName:'test',mapping:'mojmap',nodes,variables:{},
      actions:[{id:'idle',name:'待机',duration:20,loop:true,tracks:[]}]};
    const payload = {tool:'animation',schemaVersion:1,projectName:'DisplayTest',mapping:'mojmap',previewEnd:100,
      branches:[{id:'main',name:'主分支',parent:'',after:'',delay:0}],variables:[],paths:[],
      assets:[{id:'set',name:'Swords',type:'display',ref:'source'}],
      clips:['left','right'].map((id,i)=>({id,name:id,asset:'set',branch:'main',start:0,end:90,autoStop:true,
        lifetime:null,position:vec(-2+4*i),path:'',pathStart:0,pathEnd:40,writes:[]}))};
    localStorage.setItem('blogs_local_projects_v1',JSON.stringify([
      {tool:'display',name:'Swords',id:'source',payload:source},{tool:'animation',name:'DisplayTest',id:'anim',payload}
    ]));
  });
  await page.goto(`${process.env.COO_TEST_URL||'http://127.0.0.1:5173'}/animation?projectId=anim`);
  const button = name => page.getByRole('button',{name,exact:true});
  async function choose(label,option) {
    await page.locator('label').filter({hasText:label}).locator('.cp-select-trigger').first().click();
    await page.getByRole('option',{name:option,exact:true}).click();
  }
  const canvas = page.locator('.stage canvas');
  const point = () => canvas.evaluate(el=>{
    const {scene,camera}=el.__vueParentComponent.setupState.threePreview.getInteractionContext();
    const pivot=scene.getObjectByName('display-layer').children.find(n=>n.userData.clipId==='left' && n.userData.displayId==='Blade');
    const p=camera.position.clone().setFromMatrixPosition(pivot.matrixWorld).project(camera);
    const r=el.getBoundingClientRect();
    return {x:r.left+(1+p.x)*r.width/2,y:r.top+(1-p.y)*r.height/2};
  });
  await page.locator('[data-rendered-tick="0"]').waitFor();
  await page.waitForFunction(()=>{
    const ctx=document.querySelector('.stage canvas')?.__vueParentComponent.setupState.threePreview?.getInteractionContext();
    return ctx?.scene.getObjectByName('display-layer')?.children.filter(n=>n.children.length).length===4;
  });
  const blade=await point();
  await page.mouse.dblclick(blade.x,blade.y);
  await page.locator('[data-member=Blade][aria-pressed=true]').waitFor();
  await choose('初始动作','待机');
  await button('隐藏所选').click();
  await page.waitForFunction(()=>document.querySelector('.stage canvas').__vueParentComponent.setupState.threePreview.getInteractionContext().scene.getObjectByName('display-layer').children.length===3);
  await page.keyboard.press('Control+z');
  await page.waitForFunction(()=>document.querySelector('.stage canvas').__vueParentComponent.setupState.threePreview.getInteractionContext().scene.getObjectByName('display-layer').children.length===4);
  await page.locator('[data-member=Blade]').click({button:'right'});
  await page.getByRole('menuitem',{name:'从此时脱离'}).click();
  await page.locator('[data-member-lane=Blade] button').waitFor();
  const playhead=page.getByRole('spinbutton',{name:'播放头'});
  await playhead.fill('20');
  await playhead.press('Enter');
  await page.locator('[data-rendered-tick="20"]').waitFor();
  await canvas.screenshot();
  const [from,to]=await canvas.evaluate(el=>{
    const {scene,camera}=el.__vueParentComponent.setupState.threePreview.getInteractionContext();
    const gizmo=scene.getObjectByName('animation-point-transform').controls;
    const pivot=gizmo.object.position, rect=el.getBoundingClientRect();
    const length=pivot.distanceTo(camera.position)*Math.min(1.9*Math.tan(Math.PI*camera.fov/360)/camera.zoom,7)*gizmo.size/4;
    const project = offset=>{
      const p=pivot.clone(); p.y+=offset*length; p.project(camera);
      return [rect.left+(1+p.x)*rect.width/2,rect.top+(1-p.y)*rect.height/2];
    };
    for(let step=5;step<=10;step++){
      const [x,y]=project(step/10);
      gizmo.pointerHover({x:(x-rect.left)/rect.width*2-1,y:1-(y-rect.top)/rect.height*2,button:0});
      if(gizmo.axis==='Y' && document.elementFromPoint(x,y)===el)return [[x,y],project(1.6)];
    }
    throw new Error(`Missing Y handle ${gizmo.axis}, ${gizmo.enabled}, ${rect.width}, ${rect.height}, ${document.elementFromPoint(...project(.75)).className}`);
  });
  await page.mouse.move(...from);
  await page.mouse.down();
  assert.equal(await canvas.evaluate(el=>el.__vueParentComponent.setupState.threePreview.getInteractionContext().scene.getObjectByName('animation-point-transform').controls.dragging), true, `drag started at ${from}`);
  await page.mouse.move(...to,{steps:5});
  await page.mouse.up();
  await page.locator('[data-member-lane=Blade] button').nth(1).waitFor({state:'attached'});
  await page.locator('[data-member=Guard]').click({modifiers:['Shift']});
  assert.equal(await page.locator('[data-member-lane]').count(),2);
  await choose('错开顺序','正序');
  await button('点选跟随').click();
  await page.locator('[data-clip=right] .pick-target').click();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('blogs_local_projects_v1')).find(p=>p.id==='anim').payload.clips[0].members.Guard?.bindings?.length===1);
  const multi=await page.evaluate(()=>JSON.parse(localStorage.getItem('blogs_local_projects_v1')).find(p=>p.id==='anim').payload.clips[0]);
  assert.equal(multi.bindings,undefined);
  assert.equal(multi.members.Blade.bindings.at(-1).tick,20);
  assert.equal(multi.members.Guard.bindings[0].tick,22);
  assert.equal(multi.members.Guard.bindings[0].target,'right');
  await page.keyboard.press('Control+z');
  await page.locator('[data-member-lane=Guard] button').waitFor({state:'detached'});
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await button('进入内部').waitFor();
  await choose('跟随目标','right');
  await choose('节点或挂点','Guard');
  if(process.env.COO_FOLLOW_SHOTS)await page.locator('.follow-panel').screenshot({path:'test-results/follow-anchor.png',animations:'disabled'});
  await button('从此时跟随 · 20 t').click();
  await button('添加环绕').click();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('blogs_local_projects_v1')).find(p=>p.id==='anim').payload.clips[0].orbit);
  const records = await page.evaluate(()=>JSON.parse(localStorage.getItem('blogs_local_projects_v1')));
  const [left,right] = records.find(p=>p.id==='anim').payload.clips;
  assert.equal(left.members.Blade.bindings[0].keepWorld,true);
  assert.equal(left.members.Blade.bindings.length,1);
  assert.equal(left.members.Guard,undefined);
  assert.equal(left.members.Blade.keys[0].tick,20);
  assert.ok(left.members.Blade.keys[0].position.y>0);
  assert.equal(left.actionId,'idle');
  assert.equal(left.bindings[0].nodeId,'Guard');
  assert.equal(left.bindings[0].target,'right');
  assert.equal(right.members,undefined);
  assert.equal(records.find(p=>p.id==='source').payload.nodes[0].visible,true);
  await page.reload();
  await page.locator('[data-member-lane=Blade] button[title="Blade · 20 t"]').waitFor();
  assert.equal(await page.locator('[data-member-lane=Blade] button').count(),2);
  await page.setViewportSize({width:540,height:900});
  await page.locator('.stage canvas').waitFor();
  assert.deepEqual(errors,[]);
  console.log('PASS: 3D picking, scoped override, undo, detach, multi-select, orbit, persistence, compact layout');
} finally {
  await browser.close();
}
