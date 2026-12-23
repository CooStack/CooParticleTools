import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createProjectPayload } from '../src/modules/projects/project-types.js';
import { newClip } from '../src/modules/animation/score.js';

const runtime = createRequire(`${process.env.COO_BROWSER_MODULES || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'}/_test.cjs`);
const browser = await runtime('playwright').chromium.launch({channel:'msedge', args:['--enable-unsafe-swiftshader']});
try {
  const page = await browser.newPage({ viewport: {width:1440, height:980} });
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on('pageerror', error => { errors.push(error.message); console.error(error.message); });
  const project = createProjectPayload('animation','FollowDrag');
  const emitter = {id:'g',name:'EmitterGenerator',type:'generator',ref:'generator'};
  const display = {id:'d',name:'NewDisplay',type:'display',ref:'display'};
  project.assets = [emitter, display];
  project.branches = [{id:'main',name:'主时间线',parent:'',after:'',delay:0}];
  project.clips = [
    {...newClip(emitter),id:'first',branch:'main',end:219},
    {...newClip(emitter),id:'second',branch:'main',end:61},
    {...newClip(display),id:'source',branch:'main',start:8,end:48},
    {...newClip(emitter),id:'future',branch:'main',start:68,end:72},
  ];
  await page.route(url => url.pathname.startsWith('/api/projects'), route => route.abort());
  await page.addInitScript(records => {
    if (!localStorage.getItem('blogs_local_projects_v1')) localStorage.setItem('blogs_local_projects_v1', JSON.stringify(records));
  }, [{tool:'animation',id:'anim',name:'FollowDrag',payload:project}, ...project.assets.map(a => ({
    tool:a.type,id:a.ref,name:a.name,payload:createProjectPayload(a.type,a.name),
  }))]);
  await page.goto(`${process.env.COO_TEST_URL || 'http://127.0.0.1:5173'}/animation?projectId=anim`);
  const timeline = page.locator('[data-animation-panel=timeline]');
  const bar = id => timeline.locator(`.bar[data-clip="${id}"]`);
  const handle = id => bar(id).locator('.follow-handle');
  const panel = page.locator('.follow-panel');
  const wire = page.locator('.follow-wire');
  const head = page.getByRole('spinbutton',{name:'播放头'});
  const button = name => page.getByRole('button',{name,exact:true});
  const shot = async name => {
    if (process.env.COO_FOLLOW_SHOTS) await page.screenshot({path:`test-results/wire-${name}.png`,animations:'disabled'});
  };
  const point = async (loc, fraction=.5) => {
    const {x,y,width,height} = await loc.boundingBox();
    return [x+width*fraction,y+height/2];
  };
  async function press(loc) {
    await page.mouse.move(...await point(loc));
    await page.mouse.down();
    await wire.waitFor();
  }
  async function over(loc, fraction) {
    await page.mouse.move(...await point(loc,fraction),{steps:5});
    assert.ok(await loc.evaluate(el=>el.hasAttribute('data-follow-hover')));
    assert.equal(await page.locator('[data-follow-hover]').count(),1);
  }
  async function release() {
    await page.mouse.up();
    await wire.waitFor({state:'detached'});
    assert.equal(await page.locator('[data-follow-hover]').count(),0);
  }
  async function savedBinding(target) {
    await page.waitForFunction(id => JSON.parse(localStorage.getItem('blogs_local_projects_v1')).find(r=>r.id==='anim')
      .payload.clips.find(c=>c.id==='source').bindings?.[0]?.target===id, target);
    const clips = await page.evaluate(() => JSON.parse(localStorage.getItem('blogs_local_projects_v1')).find(r=>r.id==='anim').payload.clips);
    assert.deepEqual(clips.map(c=>[c.id,c.start,c.end]),project.clips.map(c=>[c.id,c.start,c.end]));
    assert.deepEqual(clips.find(c=>c.id==='source').bindings,[{tick:12,keepWorld:true,target}]);
    assert.equal(clips.filter(c=>c.bindings?.length).length,1);
  }
  await page.locator('[data-rendered-tick="0"]').waitFor();
  await page.evaluate(()=>document.body.dataset.theme='glass-dark');
  assert.equal(await handle('source').getAttribute('aria-disabled'),'true');
  assert.equal(await handle('future').count(),0);
  await bar('second').click();
  await head.fill('20'); await head.press('Enter');
  await page.locator('[data-rendered-tick="20"]').waitFor();
  const position = await handle('first').evaluate(e=>({
    edge:e.getBoundingClientRect().right, viewport:e.closest('.score-scroll').getBoundingClientRect().right,
    nameRight:e.closest('.bar').querySelector('.clip-caption').getBoundingClientRect().right,
    handleLeft:e.getBoundingClientRect().left,
  }));
  assert.ok(position.edge<=position.viewport && position.nameRight<=position.handleLeft,JSON.stringify(position));
  for (const mode of ['escape','blank','self','lost','blur','cancel']) {
    await press(handle('source'));
    await over(bar('first'),.12);
    if (mode==='escape') await page.keyboard.press('Escape');
    if (mode==='blank') await page.mouse.move(...await point(page.locator('.stage canvas')));
    if (mode==='self') await page.mouse.move(...await point(bar('source')));
    if (mode==='lost') await handle('source').dispatchEvent('lostpointercapture');
    if (mode==='blur') await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
    if (mode==='cancel') await handle('source').dispatchEvent('pointercancel');
    await release();
    assert.equal(await timeline.locator('.bar.selected').getAttribute('data-clip'),'second');
    assert.equal(await head.inputValue(),'20');
    assert.equal(await timeline.locator('.follow-target,.linked,.pick-target').count(),0);
  }
  await press(handle('source'));
  await over(bar('first'),.12);
  await over(bar('second'),.35);
  assert.match(await wire.innerText(),/松开跟随 EmitterGenerator · 0–61 t/);
  await shot('drag');
  await release();
  await savedBinding('second');
  assert.equal(await timeline.locator('.bar.selected').getAttribute('data-clip'),'source');
  assert.equal(await timeline.locator('.follow-target').getAttribute('data-clip'),'second');
  await shot('bound');
  await page.keyboard.press('Control+z');
  assert.equal(await panel.locator('.follow-state strong').innerText(),'未跟随');
  await page.keyboard.press('Control+y');
  assert.equal(await timeline.locator('.follow-target').getAttribute('data-clip'),'second');
  await press(handle('second'));
  await over(bar('source'));
  await release();
  await panel.getByRole('alert').filter({hasText:/循环跟随/}).waitFor();
  await shot('cycle');
  await bar('source').click();
  await press(panel.locator('.follow-handle'));
  await over(bar('future'));
  assert.match(await wire.innerText(),/出场前隐藏/);
  await release();
  await savedBinding('future');
  await page.getByText('实例',{exact:true}).first().click();
  await press(handle('source'));
  await over(page.locator('.instance-row [data-instance="first"]'));
  await release();
  await savedBinding('first');
  await page.reload();
  await page.locator('[data-rendered-tick="20"]').waitFor();
  assert.equal(await timeline.locator('.follow-target').getAttribute('data-clip'),'first');
  await handle('source').press('Enter');
  await bar('second').locator('.pick-target').press('Enter');
  await savedBinding('second');
  const end = bar('source').locator('i[title="调整结束"]');
  const [x,y] = await point(end);
  await page.mouse.move(x,y); await page.mouse.down();
  await page.mouse.move(x+24,y,{steps:4}); await page.mouse.up();
  assert.match(await bar('source').innerText(),/8 : 50/);
  await page.keyboard.press('Control+z');
  assert.match(await bar('source').innerText(),/8 : 48/);
  await bar('source').click({button:'right'});
  await page.getByRole('menuitem',{name:'创建临时路径'}).click();
  const path = bar('source').locator('.local-path-bar');
  await path.waitFor();
  const spiral = await handle('source').boundingBox(), pathBox = await path.boundingBox();
  assert.ok(spiral.y + spiral.height <= pathBox.y);
  const [px,py] = await point(path.locator('i[title="调整临时路径终点"]'));
  await page.mouse.move(px,py); await page.mouse.down();
  await page.mouse.move(px-24,py,{steps:4}); await page.mouse.up();
  assert.match(await path.innerText(),/0 : 38/);
  assert.match(await bar('source').innerText(),/8 : 48/);
  await page.keyboard.press('Control+z');
  assert.match(await path.innerText(),/0 : 40/);
  await page.evaluate(()=>document.body.dataset.theme='corporate-dark');
  await page.mouse.move(12,130);
  await shot('layout');
  await page.evaluate(()=>document.body.dataset.theme='glass-light');
  await press(handle('source'));
  await over(bar('first'),.12);
  await shot('path');
  await release();
  await savedBinding('first');
  await button('播放').click();
  await press(handle('source'));
  await button('播放').waitFor();
  await page.keyboard.press('Escape'); await release();
  assert.deepEqual(errors,[]);
  console.log('PASS: exact same-name drop, cancellation, local tick, undo/redo, cycles, inspector, instance list, persistence, trim, local path and pause');
} finally { await browser.close(); }
