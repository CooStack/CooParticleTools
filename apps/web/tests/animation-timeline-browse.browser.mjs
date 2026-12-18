import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const runtime=createRequire(`${process.env.COO_BROWSER_MODULES || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'}/_test.cjs`);
const browser=await runtime('playwright').chromium.launch({channel:'msedge'});
try{
  const page=await browser.newPage({viewport:{width:1300,height:920}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route(url=>url.pathname.startsWith('/api/projects'),route=>route.abort());
  await page.addInitScript(()=>{
    const payload={tool:'animation',schemaVersion:1,projectName:'Browse',assets:[],variables:[],paths:[],clips:[],previewEnd:100,
      branches:[{id:'main',name:'Main',parent:'',after:'',delay:0},{id:'child',name:'Child',parent:'main',after:'',delay:5}]};
    localStorage.setItem('blogs_local_projects_v1',JSON.stringify([{tool:'animation',id:'browse',payload}]));
  });
  await page.goto(`${process.env.COO_TEST_URL||'http://127.0.0.1:5173'}/animation?projectId=browse`);
  const score=page.locator('.score-scroll'),lane=score.locator('.branch-lane'),ruler=score.locator('.ruler');
  const head=page.getByRole('spinbutton',{name:'播放头'}),preview=page.getByRole('spinbutton',{name:'预览结束'});
  await lane.locator('.branch-span button').click();
  const boxes=()=>lane.locator('.main-region,.branch-span,.branch-region').evaluateAll(nodes=>nodes.map(n=>[n.offsetTop,n.offsetHeight]));
  const before=await boxes(),h=await lane.evaluate(n=>n.clientHeight);
  await lane.locator('.branch-span').hover();
  await page.keyboard.down('Shift');await page.mouse.wheel(0,-400);await page.keyboard.up('Shift');
  await page.waitForFunction(h=>document.querySelector('.branch-lane').clientHeight>h*2,h);
  assert.deepEqual(await boxes(),before);
  await score.locator('.track-name[data-height-track=main] button').last().click({modifiers:['Control']});
  assert.equal(await lane.evaluate(n=>n.clientHeight),h);

  const scale=await ruler.getAttribute('data-px-per-tick');
  const {x,y}=await ruler.boundingBox(),right=await score.evaluate(n=>n.getBoundingClientRect().left+n.clientWidth-4);
  await page.mouse.move(x+20,y+10);await page.mouse.down();await page.mouse.move(right,y+10,{steps:5});
  await page.waitForFunction(()=>+document.querySelector('input[aria-label="播放头"]').value>220);
  await page.mouse.up();
  const tick=Number(await head.inputValue());
  await page.getByTitle('播放',{exact:true}).click();
  await page.waitForFunction(t=>+document.querySelector('input[aria-label="播放头"]').value>t+3,tick);
  await page.getByTitle('暂停',{exact:true}).click();
  const left=await score.evaluate(n=>n.scrollLeft);
  await page.mouse.move(right-20,y+10);await page.mouse.wheel(0,4000);
  await page.waitForFunction(v=>document.querySelector('.score-scroll').scrollLeft>v+3500,left);
  assert.equal(await ruler.getAttribute('data-px-per-tick'),scale);
  assert.equal(await preview.inputValue(),'100');
  assert.deepEqual(errors,[]);
  console.log('PASS: fixed branch blocks, continuous edge scrubbing, empty playback and wheel panning at unchanged scale');
}finally{await browser.close();}
