import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const runtime=createRequire(`${process.env.COO_BROWSER_MODULES || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'}/_test.cjs`);
const browser=await runtime('playwright').chromium.launch({channel:'msedge',args:['--enable-webgl','--ignore-gpu-blocklist']});

try{
  for(const viewport of [{width:1440,height:960},{width:540,height:900}]){
    const page=await browser.newPage({viewport});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.route(url=>url.pathname.startsWith('/api/projects'),route=>route.abort());
    await page.addInitScript(()=>{
      const payload={tool:'animation',schemaVersion:1,projectName:'Move points',assets:[],paths:[],clips:[],previewEnd:100,
        branches:[{id:'main',name:'Main',parent:'',after:'',delay:0}],
        variables:[
          {id:'p',name:'Point',type:'RelativeLocation',value:'RelativeLocation(1.0, 2.0, 3.0)',
            keys:[{id:'start',tick:3,value:'RelativeLocation(1.0, 2.0, 3.0)'},{id:'shared',tick:20,value:'RelativeLocation(2.0, 4.0, 1.0)',interpolation:'linear'}]},
          {id:'axes',name:'Axes',type:'Vector3f',value:'Vector3f(1.0f, 2.0f, 3.0f)',curveMode:'axes',keys:[],
            axisKeys:{x:[{id:'x',tick:5,value:2}],y:[{id:'y',tick:20,value:4}],z:[{id:'z',tick:20,value:1}]}},
          {id:'direction',name:'direction',type:'RelativeLocation',value:'RelativeLocation(1, 0, 0)',keys:[]},
          {id:'scalar',name:'Number',type:'Double',value:7,keys:[]}
        ]};
      localStorage.setItem('blogs_local_projects_v1',JSON.stringify([{tool:'animation',id:'move-points',payload}]));
    });
    await page.goto(`${process.env.COO_TEST_URL||'http://127.0.0.1:5173'}/animation?projectId=move-points`);
    await page.getByText('动画变量',{exact:true}).first().click();
    const point=page.locator('[data-variable=p]'),axes=page.locator('[data-variable=axes]');
    const initial=point.getByRole('button',{name:'在 3D 视口移动默认值'});
    const canvas=page.locator('.stage canvas');
    const state=(mode,axis)=>canvas.evaluate((el,{mode,axis})=>{
      const {scene,camera,controls}=el.__vueParentComponent.setupState.threePreview.getInteractionContext();
      const gizmo=scene.getObjectByName('animation-point-transform').controls;
      if(mode==='state')return {enabled:controls.enabled,visible:!!gizmo.object,position:gizmo.object?.position.toArray(),
        axes:[gizmo.showX,gizmo.showY,gizmo.showZ]};
      const pivot=camera.position.clone(),rect=el.getBoundingClientRect();
      const projectPoint=point=>{
        point.project(camera);
        return {x:rect.left+(point.x+1)*rect.width/2,y:rect.top+(1-point.y)*rect.height/2};
      };
      if(mode==='control'){
        const guide=scene.getObjectByName('animation-spatial-controls');
        return projectPoint(pivot.fromBufferAttribute(guide.children[1].geometry.attributes.position,0));
      }
      if(mode==='markers'){
        camera.updateMatrixWorld();
        const position=scene.getObjectByName('animation-vector-trace').children[1].geometry.attributes.position;
        const markers=Array.from({length:position.count},(_,i)=>projectPoint(pivot.fromBufferAttribute(position,i)));
        const [first,last]=markers;
        // A real axis handle keeps priority outside a marker's visible center.
        const near=Array.from({length:8},(_,i)=>({x:last.x+8*Math.cos(i*Math.PI/4),y:last.y+8*Math.sin(i*Math.PI/4)})).find(({x,y})=>{
          if(document.elementFromPoint(x,y)!==el||Math.hypot(x-first.x,y-first.y)<=9)return false;
          if(!gizmo.object)return true;
          gizmo.pointerHover({x:(x-rect.left)/rect.width*2-1,y:1-(y-rect.top)/rect.height*2,button:0});
          return !gizmo.axis;
        });
        return {markers,near};
      }
      pivot.copy(gizmo.object.position);
      const size=pivot.distanceTo(camera.position)*Math.min(1.9*Math.tan(Math.PI*camera.fov/360)/camera.zoom,7)*gizmo.size/4;
      for(let i=5;i<=10;i++){
        const start=pivot.clone();start[axis]+=i*.1*size;
        const end=pivot.clone();end[axis]+=1.55*size;
        const a=projectPoint(start),b=projectPoint(end);
        gizmo.pointerHover({x:(a.x-rect.left)/rect.width*2-1,y:1-(a.y-rect.top)/rect.height*2,button:0});
        if(gizmo.axis===axis.toUpperCase())return [a,b];
      }
      throw new Error(`Missing ${axis} translation handle`);
    },{mode,axis});
    async function drag(axis,cancel=false,modifiers=[]){
      await page.getByTitle('聚焦变量轨迹').click();
      await canvas.screenshot();
      const [start,end]=await state('handle',axis);
      await page.mouse.move(start.x,start.y);await page.mouse.down();
      assert.equal((await state('state')).enabled,false);
      for(const key of modifiers)await page.keyboard.down(key);
      await page.mouse.move(end.x,end.y,{steps:6});
      if(cancel)await page.keyboard.press('Escape');
      await page.mouse.up();
      for(const key of modifiers)await page.keyboard.up(key);
      assert.equal((await state('state')).enabled,true);
    }

    const initialX=point.getByRole('spinbutton',{name:'X',exact:true}).first();
    const enter=async (input,value)=>{await input.fill(String(value));await input.press('Enter');};
    const choose=async (label,option)=>{
      await point.locator('label').filter({hasText:label}).locator('.cp-select-trigger').click();
      await page.getByRole('option',{name:option,exact:true}).click();
    };
    assert.equal(await page.locator('[data-variable=scalar]').getByRole('spinbutton').inputValue(),'7');
    const direction=page.getByRole('button',{name:'direction',exact:true});
    const playhead=page.getByRole('spinbutton',{name:'播放头'});
    await enter(playhead,16);
    await direction.click();
    assert.equal(await direction.getAttribute('aria-pressed'),'true');
    assert.equal(await playhead.inputValue(),'16');
    assert.deepEqual((await state('state')).position,[1,0,0]);
    assert.match(await page.locator('.stage-readout').textContent(),/direction/);
    await page.locator('.variable-name').getByText('Number',{exact:true}).click();
    assert.equal((await state('state')).visible,false);
    const directionLane=page.locator('[data-height-track="direction:"].variable-lane .key-plot');
    await directionLane.click({position:{x:30,y:10}});
    assert.deepEqual((await state('state')).position,[1,0,0]);
    assert.equal(await directionLane.locator('.key-point').count(),0);
    await page.getByRole('button',{name:'Point',exact:true}).click();
    await page.getByTitle('聚焦变量轨迹').click();
    await canvas.screenshot();
    const key=page.locator('[data-key-id=shared]');
    const bounds=await canvas.boundingBox();
    const empty={x:bounds.x+12,y:bounds.y+12};
    const beforeClick=await playhead.inputValue();
    const {markers,near}=await state('markers');
    assert.ok(markers.every(p=>Math.hypot(p.x-empty.x,p.y-empty.y)>12));
    assert.ok(near,`no clickable 8px offset at ${viewport.width}px: ${JSON.stringify({markers,bounds})}`);
    await page.mouse.click(empty.x,empty.y);
    assert.equal(await key.getAttribute('aria-pressed'),'false');
    assert.equal(await playhead.inputValue(),beforeClick);
    await page.mouse.click(near.x,near.y);
    await page.locator('[data-key-id=shared][aria-pressed=true]').waitFor({timeout:2000}).catch(async error=>{
      const snapshot={width:viewport.width,bounds,markers,near,after:await state('markers'),value:await playhead.inputValue(),gizmo:await state('state'),errors};
      throw new Error(JSON.stringify(snapshot),{cause:error});
    });
    assert.equal(await playhead.inputValue(),'20');
    assert.deepEqual((await state('state')).position,[2,4,1]);
    // Focusing a field on the already selected track intentionally retains its key.
    await page.locator('.variable-name').getByText('Number',{exact:true}).click();
    await initialX.click();
    assert.equal(await initial.getAttribute('aria-pressed'),'true');
    assert.deepEqual((await state('state')).position,[1,2,3]);
    await enter(initialX,1.27);
    assert.deepEqual((await state('state')).position,[1.27,2,3]);
    assert.match(await page.locator('[data-key-id=start]').getAttribute('title'),/1\.27/);
    await drag('x');
    const moved=await state('state');
    assert.ok(moved.position[0]>1.27);
    assert.deepEqual(moved.position.slice(1),[2,3]);
    await drag('x',true);
    assert.deepEqual(await state('state'),moved);

    const screenshot=await canvas.screenshot({path:join(tmpdir(),`coo-animation-point-${viewport.width}.png`)});
    const red=await page.evaluate(async base64=>{
      const image=await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
      const context=new OffscreenCanvas(image.width,image.height).getContext('2d');
      context.drawImage(image,0,0);
      const {data}=context.getImageData(0,0,image.width,image.height);
      let count=0;
      for(let i=0;i<data.length;i+=4)if(data[i]>180 && data[i+1]<100 && data[i+2]<100)count++;
      return count;
    },screenshot.toString('base64'));
    assert.ok(red>8,`No visible red translation handle at ${viewport.width}px`);

    for(const [modifiers,step] of [[['Shift'],1],[['Control'],5],[['Shift','Control'],10]]){
      await enter(initialX,7.23);
      await drag('x',false,modifiers);
      const {position}=await state('state');
      assert.equal(position[0]%step,0);
      assert.deepEqual(position.slice(1),[2,3]);
    }
    await choose('来源','外部参数');
    assert.equal(await point.getByTitle('在播放头添加关键帧').count(),0);
    assert.equal(await page.locator('[data-key-id=shared]').count(),0);
    assert.equal(await point.getByText('默认值',{exact:true}).count(),1);
    await choose('来源','关键帧动画');
    await choose('曲线模式','空间贝塞尔');
    await page.locator('[data-key-id=shared]').click();
    assert.deepEqual((await state('state')).position,[2,4,1]);
    const outgoing=point.getByTitle('在 3D 视口移动出发控制点');
    const outY=outgoing.locator('..').getByRole('spinbutton',{name:'Y',exact:true});
    await enter(outY,6);
    await page.getByTitle('聚焦变量轨迹').click();
    await canvas.screenshot({path:join(tmpdir(),`coo-animation-space-${viewport.width}.png`)});
    const control=await state('control');
    await page.mouse.click(control.x,control.y);
    assert.equal(await outgoing.getAttribute('aria-pressed'),'true');
    assert.equal((await state('state')).position[1],6);
    await drag('y');
    assert.ok(Number(await outY.inputValue())>6);
    const {markers:[,sharedPoint]}=await state('markers');
    await page.mouse.click(sharedPoint.x,sharedPoint.y);
    assert.equal(await point.getByTitle('在 3D 视口移动关键帧').getAttribute('aria-pressed'),'true');
    assert.deepEqual((await state('state')).position,[2,4,1]);
    await enter(point.getByTitle('在 3D 视口移动关键帧').locator('..').getByRole('spinbutton',{name:'Y',exact:true}),4.25);
    await drag('y');
    assert.ok((await state('state')).position[1]>4.25);
    await page.locator('[data-key-id=y]').click();
    assert.deepEqual((await state('state')).axes,[false,true,false]);
    assert.deepEqual((await state('state')).position,[2,4,1]);
    await drag('y');
    const axisPosition=(await state('state')).position;
    assert.ok(axisPosition[1]>4);
    assert.equal(axisPosition[0],2);assert.equal(axisPosition[2],1);
    assert.equal(Number(await axes.getByRole('spinbutton',{name:'Y 值'}).inputValue()),axisPosition[1]);
    await page.getByTitle('新增动画变量').click();
    const created=page.getByRole('button',{name:'变量5',exact:true}).locator('..');
    const createdTrack=await created.getAttribute('data-height-track');
    const createdKey=page.locator(`.variable-lane[data-height-track="${createdTrack}"] .key-point`);
    assert.equal(await createdKey.count(),1);
    assert.match(await createdKey.getAttribute('title'),/ · 0 t · 0$/);
    assert.deepEqual(errors,[]);
    await page.close();
  }
  console.log('PASS: manual input, modifier snap, spatial controls, external mode, independent axis, Escape and desktop/compact pixels');
}finally{await browser.close();}
