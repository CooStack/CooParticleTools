import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const runtime = createRequire(`${process.env.COO_BROWSER_MODULES || 'C:/Users/CooStack/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'}/_scale.cjs`);
const server = await createServer({root:fileURLToPath(new URL('..',import.meta.url)),logLevel:'error',server:{host:'127.0.0.1',port:0}});
let browser;
try {
  await server.listen();
  browser = await runtime('playwright').chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']});
  const page = await browser.newPage();
  await page.route('**/scale-test',route=>route.fulfill({contentType:'text/html',body:'<div style="width:400px;height:300px"><canvas style="width:400px;height:300px"></canvas></div>'}));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/scale-test`);
  const result = await page.evaluate(async()=>{
    const {createThreePointsPreview} = await import('/src/modules/preview/three-points-preview.js');
    const {createPlayback,interpolatePlaybackPoints} = await import('/src/modules/animation/playback.js');
    const {loadAllParticleTextures} = await import('/src/modules/preview/particle-textures.js');
    await loadAllParticleTextures();
    const canvas=document.querySelector('canvas');
    let draw;
    window.requestAnimationFrame=fn=>{draw=fn;return 1;};
    const view=createThreePointsPreview({canvas,host:canvas.parentElement});
    const {camera,controls,scene}=view.getInteractionContext();
    camera.position.set(0,0,10);controls.target.set(0,0,0);controls.update();
    view.setGridVisible(false);view.setAxesVisible(false);
    const clip={id:'scale',branch:'main',position:{x:0,y:0,z:0},writes:[]};
    const e={asset:{type:'composition'},clip,start:0,life:10,release:0};
    const sim=createPlayback({branches:[]},{entries:[e],errors:[],lineage:new Map()},()=>age=>({
      variables:{},points:[{pointIndex:0,x:age,y:0,z:0,size:.4+age*.8,r:0,g:1,b:0,alpha:1}]
    }));
    const first=sim.seek(0),next=sim.seek(1);
    let bounds;
    scene.onAfterRender=renderer=>{
      const gl=renderer.getContext(),w=gl.drawingBufferWidth,h=gl.drawingBufferHeight,rgba=new Uint8Array(w*h*4);
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
      let lo=w,hi=-1;
      for(let i=0;i<rgba.length;i+=4)if(rgba[i+1]>64 && rgba[i+1]>2*Math.max(rgba[i],rgba[i+2])){
        const x=(i/4)%w;lo=Math.min(lo,x);hi=Math.max(hi,x);
      }
      bounds=[hi-lo+1,(hi+lo)/2];
    };
    view.setInterpolationDuration(50);
    view.updatePoints(interpolatePlaybackPoints(next.points,first.points));
    const start=performance.now(),samples=[];
    for(const ms of [0,12.5,25,37.5,50]){draw(start+ms);samples.push(bounds);}
    view.setInterpolationDuration(0);view.updatePoints(next.points);draw(start+51);
    const paused=bounds;view.dispose();return {samples,paused};
  });
  for(let i=0;i<result.samples.length;i++){
    const [width,center]=result.samples[i];assert.ok(width>0);
    if(i){assert.ok(width>result.samples[i-1][0],JSON.stringify(result));assert.ok(center>result.samples[i-1][1],JSON.stringify(result));}
  }
  assert.deepEqual(result.paused,result.samples.at(-1));
  console.log('WebGL particle widths and centers at 0/25/50/75/100%:',result.samples);
} finally {await browser?.close();await server.close();}
