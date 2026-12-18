import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createProjectPayload } from '../src/modules/projects/project-types.js';
import { newClip, newPath } from '../src/modules/animation/score.js';

const runtime=createRequire(`${process.env.COO_BROWSER_MODULES || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'}/_test.cjs`);
const browser=await runtime('playwright').chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']});
try {
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const p=createProjectPayload('animation','Clips'),a={id:'asset',name:'Trail',type:'generator',ref:'trail-ref'};
  p.assets=[a];p.previewEnd=120;
  p.branches=[{id:'main',name:'Main',parent:'',after:'',delay:0}];
  p.clips=[{...newClip(a),id:'first',branch:'main',start:5,end:15,localPath:newPath('Local')},
    {...newClip(a),id:'second',branch:'main',start:19,end:27}];
  p.variables=[{id:'local-variable',owner:'first',name:'X',type:'Double',value:0,keys:[{id:'key',tick:8,value:1}]}];
  await page.route(url=>url.pathname.startsWith('/api/projects'),route=>route.abort());
  await page.addInitScript(records=>{if(!localStorage.getItem('blogs_local_projects_v1'))localStorage.setItem('blogs_local_projects_v1',JSON.stringify(records));},
    [{id:'clips',tool:'animation',name:'Clips',payload:p},
      {id:'trail-ref',tool:'generator',name:'Trail',payload:createProjectPayload('generator','Trail')}]);
  await page.goto(`${process.env.COO_TEST_URL||'http://127.0.0.1:5173'}/animation?projectId=clips`);
  const score=page.locator('.score-scroll'),lane=score.locator('.branch-lane'),ruler=score.locator('.ruler');
  const bar=id=>lane.locator(`[data-clip="${id}"]`),bars=()=>lane.locator('[data-clip]');
  const selected=()=>lane.locator('.bar.selected');
  const starts=()=>bars().evaluateAll(nodes=>nodes.map(n=>Number(n.title.match(/(\d+) :/)[1])).sort((a,b)=>a-b));
  const expectStarts=async expected=>{
    await page.waitForFunction(values=>{
      const current=[...document.querySelectorAll('.branch-lane [data-clip]')].map(n=>Number(n.title.match(/(\d+) :/)[1])).sort((a,b)=>a-b);
      return String(current)===String(values);
    },expected);
    assert.deepEqual(await starts(),expected);
  };
  const key=keys=>page.keyboard.press(keys);
  const body=id=>bar(id).locator(':scope > span');
  await bar('first').waitFor();
  await score.focus();await key('\\');await expectStarts([5,19]);
  const scale=Number(await ruler.getAttribute('data-px-per-tick'));
  const pos=async(t,dy=11)=>{
    const r=await lane.boundingBox();return {x:r.x+t*scale,y:r.y+dy};
  };
  const at=async(t,options)=>{const {x,y}=await pos(t);await page.mouse.click(x,y,options);};
  const head=page.getByRole('spinbutton',{name:'播放头'});

  const target=await pos(11),data=await page.evaluateHandle(()=>{
    const data=new DataTransfer();data.setData('application/x-coo-animation-asset','trail-ref');return data;
  });
  await body('first').dispatchEvent('dragover',{clientX:target.x,clientY:target.y,dataTransfer:data});
  const ghost=lane.locator('.asset-ghost');
  assert.equal(await ghost.getAttribute('data-drop-tick'),'11');
  assert.ok(Math.abs((await ghost.boundingBox()).x-target.x)<2);
  assert.ok(Math.abs((await ghost.boundingBox()).width-40*scale)<2);
  assert.match(await score.locator('.snap-hint').innerText(),/Main · 11 t/);
  await body('first').dispatchEvent('drop',{clientX:target.x,clientY:target.y,dataTransfer:data});
  await expectStarts([5,11,19]);assert.equal(await ghost.count(),0);
  await key('Control+z');await expectStarts([5,19]);

  const a0=await pos(3,27),a1=await pos(28,3);
  await page.mouse.move(a0.x,a0.y);await page.mouse.down();await page.mouse.move(a1.x,a1.y,{steps:5});await page.mouse.up();
  assert.equal(await selected().count(),2);
  await key('Control+Shift+a');assert.equal(await selected().count(),0);
  await body('first').click();await body('second').click({modifiers:['Shift']});
  assert.equal(await selected().count(),2);
  await key('Control+c');await at(40);assert.equal(await head.inputValue(),'40');
  await key('Control+v');await expectStarts([5,19,40,54]);assert.equal(await selected().count(),2);
  await key('Alt+ArrowRight');await expectStarts([5,19,41,55]);
  await key('Alt+Shift+ArrowRight');await expectStarts([5,19,46,60]);
  await key('Control+z');await expectStarts([5,19,41,55]);
  await key('Control+Shift+z');await expectStarts([5,19,46,60]);
  await key('Control+a');assert.equal(await selected().count(),4);
  await key('Control+Shift+a');assert.equal(await selected().count(),0);

  const original=await body('first').boundingBox(),x=original.x+original.width/2,y=original.y+4;
  const dragAlt=async(cancel=false)=>{
    await page.keyboard.down('Alt');await page.mouse.move(x,y);await page.mouse.down();
    await page.mouse.move(x+74*scale,y,{steps:6});
    await score.locator('.snap-hint').filter({hasText:'复制至 Main'}).waitFor();
    await expectStarts([5,19,46,60]);
    if(cancel)await key('Escape');
    await page.mouse.up();await page.keyboard.up('Alt');
  };
  await dragAlt(true);await expectStarts([5,19,46,60]);assert.equal(await score.locator('.clip-ghost').count(),0);
  await dragAlt();await expectStarts([5,19,46,60,79]);
  await key('Control+x');await expectStarts([5,19,46,60]);
  await at(90,{button:'right'});
  await page.getByRole('menuitem',{name:'粘贴到此处'}).click();
  await expectStarts([5,19,46,60,90]);
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('blogs_local_projects_v1')).find(r=>r.id==='clips').payload.clips.some(c=>c.start===90));
  const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('blogs_local_projects_v1')).find(r=>r.id==='clips').payload);
  const copy=saved.clips.find(c=>c.start===90);
  assert.notEqual(copy.localPath.id,saved.clips.find(c=>c.id==='first').localPath.id);
  assert.equal(saved.variables.find(v=>v.owner===copy.id).keys[0].tick,93);
  await key('Backspace');await expectStarts([5,19,46,60]);
  await key('Control+z');await expectStarts([5,19,46,60,90]);
  await key('s');assert.equal(await page.getByTitle('吸附 (S)').getAttribute('aria-pressed'),'false');
  await key('s');assert.equal(await page.getByTitle('吸附 (S)').getAttribute('aria-pressed'),'true');
  await at(32);await key('ArrowUp');assert.equal(await head.inputValue(),'27');
  await key('ArrowDown');assert.equal(await head.inputValue(),'46');
  await key('j');
  await page.waitForFunction(()=>Number(document.querySelector('input[aria-label="播放头"]').value)<46);
  await key('k');await page.getByTitle('播放',{exact:true}).waitFor();
  await key('Control+a');assert.equal(await selected().count(),5);
  await head.focus();await key('Control+a');assert.equal(await selected().count(),5);
  assert.deepEqual(errors,[]);
  console.log('PASS: exact asset ghost, placement, multi-selection, clipboard, Alt drag, nudge, snap, playback, undo');
}finally{await browser.close();}
