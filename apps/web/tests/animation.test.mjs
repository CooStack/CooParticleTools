import test from 'node:test';
import assert from 'node:assert/strict';
import { createProjectPayload, parseProjectText } from '../src/modules/projects/project-types.js';
import { newAnimationVariable, nextVariableName, newClip, newPath, compileScore, positionAt } from '../src/modules/animation/score.js';
import { createPlayback, interpolatePlaybackPoints } from '../src/modules/animation/playback.js';
import { animationKotlin } from '../src/modules/animation/kotlin.js';
import { withBranches } from '../src/modules/animation/branches.js';
import { placeAsset } from '../src/modules/animation/drop.js';
import { removeAssetReferences } from '../src/modules/animation/assets.js';
import { sequenceLayout } from '../src/modules/animation/sequence-layout.js';
import { activeKeys, variableAt, setCurveMode, progressAt, vectorTrace, setSpatialControl, setVariableDefault } from '../src/modules/animation/keyframes.js';
import { parseGeneratorVectorLiteral as vec } from '../src/modules/generator/bindings.js';
function fixture() {
  const p=createProjectPayload('animation','Show',{packageName:'test.fx',mapping:'mojmap'});
  const a={id:'em',type:'generator',name:'Trail',ref:'Trail.cpe'};
  const src=createProjectPayload('generator',a.name,{packageName:'test.fx',mapping:'mojmap'});
  src.rootLifecycle={mode:'interval_n_tick',intervalTick:1,maxTick:2};
  src.parameters.variables.push({name:'gain',type:'Double',value:1});
  const c=newClip(a);Object.assign(c,{start:3,end:13,pathEnd:5});
  const path=newPath('Curve');c.path=path.id;p.paths.push(path);
  p.assets.push(a);p.clips.push(c);
  p.variables.push({id:'v',name:'gain',value:2,type:'Double',keys:[{tick:6,value:4}]});
  c.writes.push({target:'gain',type:'Double',mode:'drive',driver:'v',tick:0});
  return {p,c,src,sources:new Map([[a.id,src]])};
}
test('removing asset references detaches surviving timeline users and keeps public paths and variables',()=>{
  const {p,c,src,sources}=fixture(),project=withBranches(p),original=project.clips[0];
  const other={...p.assets[0],id:'keep'};project.assets.push(other);sources.set(other.id,src);
  const follower={...newClip(other),branch:original.branch,link:{clip:c.id,edge:'end'},start:2,end:12};
  follower.writes.push({mode:'drive',driver:`state:${c.id}`});
  project.clips.push(follower);
  project.variables.push({id:'owned',owner:c.id,type:'Int',value:1,keys:[]});
  project.branches.push({id:'next',parent:original.branch,delay:3,after:`clip:${c.id}`,condition:{source:`state:${c.id}`}});
  const before=compileScore(project,sources);
  removeAssetReferences(project,new Set([c.asset]),before);
  const after=compileScore(project,sources);
  assert.deepEqual(after.errors,[]);
  assert.deepEqual(project.assets,[other]);assert.deepEqual(project.clips,[follower]);
  assert.equal(follower.link,undefined);assert.deepEqual(follower.writes,[]);
  assert.equal(after.entries[0].start,before.entries[1].start);
  assert.equal(after.starts.get('next'),before.starts.get('next'));
  assert.equal(project.branches[1].condition,undefined);
  assert.deepEqual(project.variables.map(v=>v.id),['v']);assert.equal(project.paths.length,1);
});
test('incoming curves use time, preserve flat endpoint tangents, and replay after seeking',()=>{
  const {p,sources}=fixture(),v=p.variables[0];
  v.value=2;v.keys=[{tick:0,value:2},{tick:10,value:2,interpolation:'bezier',handles:[1/3,0,2/3,1],offsets:[8,8]}];
  assert.ok(Math.abs(variableAt(v,5)-8)<1e-7);
  const sim=createPlayback(p,compileScore(p,sources));
  const at5=structuredClone(sim.seek(5));assert.ok(Math.abs(at5.instances[0].variables.gain-8)<1e-6);
  sim.seek(10);assert.deepEqual(sim.seek(5),at5);
  assert.match(animationKotlin(p,sources),/private fun ease/);
  v.keys[1].handles[0]=9;assert.match(compileScore(p,sources).errors.join(),/gain.*控制柄/);
});
test('the earliest key supplies the default even when it is not at tick zero',()=>{
  const v=newAnimationVariable('gain','clip');
  assert.equal(v.owner,'clip');
  assert.deepEqual(v.keys.map(({tick,value})=>[tick,value]),[[0,0]]);
  assert.ok(v.keys[0].id);
  const first=v.keys[0],later={id:'later',tick:18,value:15,interpolation:'linear'};
  Object.assign(first,{tick:8,value:5,interpolation:'linear'});
  v.keys.unshift(later);
  assert.deepEqual([0,5,8,13,18].map(tick=>variableAt(v,tick)),[5,5,5,10,15]);
  setVariableDefault(v,7);
  assert.equal(first.value,7);assert.equal(later.value,15);
  later.tick=4;
  assert.deepEqual([0,4,6,8].map(tick=>variableAt(v,tick)),[15,15,11,7]);
});
test('vector progress and three independent curves have distinct clocks and survive changing modes/reopen',()=>{
  const {p,sources,src,c}=fixture(),v=p.variables[0];
  for(const type of ['Vec3','Vector3f','RelativeLocation']){
    Object.assign(v,{type,value:`${type}(0,0,0)`,keys:[{id:'start',tick:0,value:`${type}(0,0,0)`},{id:'a',tick:8,value:`${type}(8,16,-8)`,interpolation:'bezier',handles:[1/3,0,2/3,0]}]});
    delete v.axisKeys;delete v.curveMode;
    src.parameters.variables[0].type=c.writes[0].type=type;
    assert.deepEqual(vec(variableAt(v,4)),{x:1,y:2,z:-1});
    setCurveMode(v,'axes');
    v.axisKeys.x[1].tick=4;v.axisKeys.y[1].interpolation='linear';
    v.axisKeys.z=[];
    assert.deepEqual(vec(variableAt(v,4)),{x:8,y:8,z:0});
    const code=animationKotlin(p,sources);assert.match(code,/tick < 4/);assert.match(code,/tick < 8/);
    if(type==='Vector3f')assert.match(code,/\.toFloat\(\)/);
    const saved=JSON.parse(JSON.stringify(v));assert.equal(variableAt(saved,6),variableAt(v,6));
    setCurveMode(v,'shared');assert.deepEqual(vec(variableAt(v,4)),{x:1,y:2,z:-1});
    setCurveMode(v,'axes');assert.deepEqual(vec(variableAt(v,4)),{x:8,y:8,z:0});
  }
  assert.ok(progressAt({interpolation:'bezier',handles:[.9,0,1,.1]},.5)<.1);
});
test('private routes use local ticks without moving source or shared references',()=>{
  const {p,c,sources}=fixture(),copy=structuredClone(c);copy.id='private';copy.localPath=structuredClone(p.paths[0]);
  copy.localPath.anchors[1].point.x=41;copy.path='';copy.pathStart=2;copy.pathEnd=6;p.clips.push(copy);
  const s=compileScore(p,sources);assert.deepEqual(s.errors,[]);
  assert.deepEqual(positionAt(s.entries[1],0),positionAt(s.entries[1],2));
  assert.equal(positionAt(s.entries[1],7).x,41);assert.equal(positionAt(s.entries[0],7).x,3);
  assert.equal(s.entries[0].stop,s.entries[1].stop);
  assert.match(animationKotlin(p,sources),/sample\(path1, \(age - 2\).toDouble\(\) \/ 4.0\)/);
});
test('vector viewport samples the three channels without connecting held jumps',()=>{
  const v={type:'Vec3',value:'Vec3(99,99,99)',keys:[{id:'start',tick:2,value:'Vec3(0,0,0)'},{id:'end',tick:5,value:'Vec3(5,3,1)'}]};
  assert.deepEqual(vectorTrace(v),{markers:[{x:0,y:0,z:0},{x:5,y:3,z:1}],markerKeys:[['start'],['end']],lines:[]});
  setCurveMode(v,'axes');v.axisKeys.x[1].interpolation='linear';
  const trace=vectorTrace(v);assert.ok(trace.lines.every(p=>p.y===0 && p.z===0));assert.equal(trace.lines.at(-1).x,5);
  assert.deepEqual(trace.markerKeys,[0,1].map(i=>['x','y','z'].map(axis=>v.axisKeys[axis][i].id)));
  assert.deepEqual(vectorTrace({...v,external:true}).markerKeys,[[]]);
});
test('space controls bend spatial segments without changing shared or held interpolation',()=>{
  const {p,c,src,sources}=fixture(),v=p.variables[0];
  src.parameters.variables[0].type=c.writes[0].type='Vec3';
  Object.assign(v,{type:'Vec3',curveMode:'space',value:'Vec3(0,0,0)',keys:[{id:'start',tick:0,value:'Vec3(0,0,0)'},{id:'key',tick:1,value:'Vec3(8,0,0)',interpolation:'linear'}]});
  assert.deepEqual(vec(variableAt(v,.5)),{x:4,y:0,z:0});
  setSpatialControl(v,'key','outgoing',{x:0,y:4,z:0});
  setSpatialControl(v,'key','incoming',{x:8,y:4,z:4});
  assert.deepEqual(vec(variableAt(v,.5)),{x:4,y:3,z:1.5});
  assert.ok(vectorTrace(v).lines.some(p=>p.y===3));
  assert.deepEqual(vec(variableAt(structuredClone(v),1)),{x:8,y:0,z:0});
  setCurveMode(v,'shared');assert.deepEqual(vec(variableAt(v,.5)),{x:4,y:0,z:0});
  setCurveMode(v,'axes');assert.equal(v.axisKeys.x[1].spatialHandles,undefined);
  setCurveMode(v,'space');assert.deepEqual(vec(variableAt(v,.5)),{x:4,y:3,z:1.5});
  assert.deepEqual(compileScore(p,sources).errors,[]);
  v.keys[1].interpolation='hold';
  assert.deepEqual(vectorTrace(v).lines,[]);
  v.keys[1].spatialHandles.incoming.z=NaN;
  assert.match(compileScore(p,sources).errors.join(),/空间控制柄无效/);
});
test('external settings use defaults in preview and export typed per-play inputs instead of keyframes',()=>{
  const {p,c,sources}=fixture(),v=p.variables[0];
  p.clips[0].branch='main';
  p.branches=[{id:'main',name:'Main',parent:'',after:'',delay:0,condition:{source:'flag',equals:true}}];
  p.variables.push({id:'flag',external:true,name:'enabled',type:'Boolean',value:true,keys:[]});
  const keys=v.keys;
  v.external=true;
  assert.deepEqual(activeKeys(v),[]);
  assert.equal(variableAt(v,50),2);
  const score=compileScore(p,sources);
  assert.deepEqual(score.errors,[]);
  assert.equal(createPlayback(p,score).seek(7).instances[0].variables.gain,2);
  const code=animationKotlin(p,sources);
  assert.match(code,/fun play\(world: ServerLevel, gain: Double = 2\.0, enabled: Boolean = true\): Animate/);
  assert.match(code,/val input0 = gain/);
  assert.match(code,/val value = input0/);
  assert.match(code,/thenWhen\(case\(\{ input1 \}/);
  assert.doesNotMatch(code,/private fun variable0/);
  v.external=false;
  assert.equal(v.keys,keys);
  assert.equal(variableAt(v,50),4);
});
test('Java names are quoted only when Kotlin requires it, for inputs and both write paths',()=>{
  const {p,c,src,sources}=fixture(),v=p.variables[0],field=src.parameters.variables[0];
  v.external=true;
  for(const name of ['end','变量5','_count2','value','when','object','var','$speed','__']) {
    v.name=field.name=c.writes[0].target=name;
    const symbol=['when','object','var','$speed','__'].includes(name)?'`'+name+'`':name;
    const code=animationKotlin(p,sources);
    assert.ok(code.includes(`, ${symbol}: Double = 2.0): Animate`));
    assert.ok(code.includes(`val input0 = ${symbol}\n`));
    assert.ok(code.includes(`if (effect.${symbol} != value) { effect.${symbol} = value;`));
    const client=animationKotlin({...p,playSide:'client'},sources);
    assert.ok(client.includes(`effect.${symbol} = input0`));
    assert.match(client,/origin: Vec3, .*\): Animate \{/);
    assert.match(client,/displayAnimateClient\(animate\)\s+return animate/);
  }
});
test('invalid Java names and duplicate play parameters are diagnosed before export',()=>{
  const {p,c,src,sources}=fixture(),v=p.variables[0];
  assert.equal(nextVariableName([{name:'变量2'}]),'变量3');
  for(const name of ['', '2x', 'bad name', 'a.b', 'a-b', '`end`', '_', 'class', 'int', 'true', 'null']) {
    v.name=name;
    assert.match(compileScore(p,sources).errors.join(),/变量名.*Java/);
    assert.throws(()=>animationKotlin(p,sources),/变量名.*Java/);
  }
  v.external=true;v.name='world';
  assert.throws(()=>animationKotlin(p,sources),/world.*重复/);
  v.name='origin';
  assert.throws(()=>animationKotlin({...p,playSide:'client'},sources),/origin.*重复/);
  p.variables.push({...v,id:'copy',owner:c.id});
  assert.throws(()=>animationKotlin(p,sources),/origin.*重复/);
  v.name='input1';
  assert.match(animationKotlin(p,sources),/val input1_ = origin/);
  src.parameters.variables[0].name=c.writes[0].target='for';
  assert.throws(()=>animationKotlin(p,sources),/for.*源变量名.*Java/);
});
test('asset imports use real names once and qualify collisions without aliases',()=>{
  const {p,c,src,sources}=fixture();
  src.kotlin={packageName:'test.particle',className:'EmitterGenerator'};
  p.clips.push({...c,id:'again'});
  for(const name of ['EmitterGenerator','Animate','Show']) {
    const asset={id:name,name,type:'composition'};
    p.assets.push(asset);p.clips.push(newClip(asset));
    sources.set(name,{projectName:name,packageName:'other.fx'});
  }
  const code=animationKotlin(p,sources);
  assert.doesNotMatch(code,/^import .* as |\bAsset\d+\b|`/m);
  assert.equal(code.match(/^import test\.particle\.EmitterGenerator$/gm)?.length,1);
  assert.match(code,/var clip0: EmitterGenerator\? = null/);
  assert.match(code,/clip1 \?: EmitterGenerator\(pos, world\)/);
  assert.doesNotMatch(code,/^import other\.fx\./m);
  for(const name of ['EmitterGenerator','Animate','Show']) {
    assert.ok(code.includes(`: other.fx.${name}? = null`));
    assert.ok(code.includes(`?: other.fx.${name}(pos, world)`));
  }
});
test('instance variables can drive their owner but not another copy or the parent gate',()=>{
  const {p,c,sources}=fixture();p.variables[0].owner=c.id;
  assert.deepEqual(compileScore(p,sources).errors,[]);
  p.clips.push({...c,id:'other'});assert.match(compileScore(p,sources).errors.join(),/other.*gain.*缺失/);
  const normalized=withBranches(p);p.variables.push({id:'flag',type:'Boolean',name:'local',value:true,keys:[],owner:c.id});
  normalized.branches[0].condition={source:'flag',equals:true};
  assert.match(compileScore(normalized,sources).errors.join(),/启动判定/);
});
test('inline siblings share lanes and a nested expansion pushes the next parent lane down',()=>{
  const {p,c,sources}=fixture();c.branch='main';c.start=11;c.end=17;
  p.branches=[{id:'main',delay:0},{id:'a',parent:'main',delay:10},
    {id:'b',parent:'main',delay:30},{id:'inner',parent:'a',delay:0}];
  const score=compileScore(p,sources);assert.equal(score.finishes.get('inner'),30);
  const arrange=open=>sequenceLayout({...score,branches:p.branches,end:100},new Set(open));
  const find=(tree,id)=>tree.elements.find(x=>(x.branch?.id||x.e?.clip.id)===id);
  const closed=arrange([]),expanded=arrange(['a','inner','b']);
  assert.equal(find(closed,'b').row,find(closed,'a').row);
  assert.equal(find(expanded,'b').row,find(expanded,'a').row);
  assert.equal(find(expanded,'inner').row,1);assert.equal(find(expanded,c.id).row,3);
  assert.equal(find(expanded,'a').height,3);assert.equal(find(closed,c.id).row,1);
  assert.throws(()=>placeAsset(p,p.assets[0],{branch:'a',mode:'at',tick:9},score.starts),/起点之前/);
  assert.equal(placeAsset(p,p.assets[0],{branch:'a',mode:'at',tick:10},score.starts).start,0);
});
test('independent short/long lifetimes, path completion, tail and deterministic seek',()=>{
  for(const original of [2,100]){
    const {p,c,src,sources}=fixture();src.rootLifecycle.maxTick=original;
    const score=compileScore(p,sources);assert.deepEqual(score.errors,[]);
    const player=createPlayback(p,score);
    const at=t=>JSON.parse(JSON.stringify(player.seek(t)));
    const first=at(10);
    assert.equal(first.instances[0].active,true);assert.equal(first.instances[0].variables.gain,4);
    assert.deepEqual(first.instances[0].position,positionAt(score.entries[0],5));
    assert.ok(first.points.length>0);
    const stop=at(13);assert.equal(stop.instances[0].active,false);assert.ok(stop.points.length>0);
    at(2);assert.deepEqual(at(10),first);assert.equal(src.rootLifecycle.maxTick,original);
    assert.equal(parseProjectText(JSON.stringify(p),'Show.cpa').type,'animation');
    const kotlin=animationKotlin(p,sources);
    assert.match(kotlin,/effect.maxTick = 10\b/);assert.match(kotlin,/waitTicks\(3\)[\s\S]*durationTicks = 11, onDone = \{ clip0\?\.stop\(\)/);
    c.autoStop=false;
    assert.equal(compileScore(p,sources).entries[0].stop,3+original);
    assert.doesNotMatch(animationKotlin(p,sources),/clip0\?\.stop/);
  }
});
test('parallel stage barrier and overlapping/invalid writes identify the affected instance',()=>{
  const {p,c,sources,src}=fixture();
  p.clips.push({...c,id:'sibling',end:21},{...c,id:'next',stage:1,start:2,end:8});
  assert.equal(compileScore(p,sources).entries[2].start,23);
  c.writes.push({target:'gain',type:'Int',mode:'key',tick:3,value:2});
  src.parameters.variables[0].mutable=false;
  c.writes.push({target:'removed',type:'Double',mode:'initial',value:1});
  const errors=compileScore(p,sources).errors.join('\n');
  for(const word of ['Trail','gain','只读','重叠','removed','缺失'])assert.ok(errors.includes(word));
  assert.throws(()=>animationKotlin(p,sources));
});
test('only a transformable emitter can export LOCAL particle space, including old animation clips',()=>{
  const {p,c,sources,src}=fixture();
  src.emitters[0].useGPU=true;
  c.followParticles=true;
  c.orbit={axis:{x:0,y:1,z:0},radius:1,startAngle:0,endAngle:90,facing:'center'};
  const standard=animationKotlin(p,sources);
  assert.match(standard,/effect\.teleportTo\(pos\)/);
  assert.doesNotMatch(standard,/CParticleEmitterSpace|effect\.space/);
  assert.equal(c.followParticles,true);
  src.sharedGpuSpace.enabled=true;
  assert.throws(()=>animationKotlin(p,sources),/仅支持整体平移/);
  c.orbit.facing='fixed';
  assert.match(animationKotlin(p,sources),/effect\.space = CParticleEmitterSpace\.LOCAL/);
  c.followParticles=false;
  assert.match(animationKotlin(p,sources),/effect\.space = CParticleEmitterSpace\.WORLD/);
});
test('moving a shared GPU emitter detaches births without changing its source settings',()=>{
  const {p,c,sources,src}=fixture();
  src.sharedGpuSpace={ enabled:true };
  src.rootLifecycle.mode='once';
  const code=animationKotlin(p,sources);
  assert.match(code,/effect\.space = CParticleEmitterSpace\.WORLD/);
  assert.match(code,/effect\.delay = 10/);
  assert.ok(code.indexOf('effect.space') < code.indexOf('spawnEmitters(effect)'));
  c.path='';
  assert.doesNotMatch(animationKotlin(p,sources),/CParticleEmitterSpace/);
});
test('composition releases via DISABLE while dependencies and path/driver stop on the scheduled tick',()=>{
  const {p,c,src,sources}=fixture();
  p.assets[0].type='composition';c.pathEnd=24;
  const halo={projectName:'Halo',packageName:'test.fx',globalVars:src.parameters.variables,
    projectAlpha:{type:'alpha',tick:5,decreaseOnDisable:true},disabledInterval:0,enableRemoveStatusOverride:true};
  sources.set(c.asset,halo);
  p.clips.push({...c,id:'next',stage:1,start:0,end:6,writes:[]});
  const s=compileScore(p,sources);
  assert.deepEqual(s.errors,[]);assert.equal(s.entries[0].release,5);assert.equal(s.entries[1].start,13);
  const calls=[];
  const sim=createPlayback(p,s,(_,life,initial,release)=>(age,writes)=>{
    if(life===10)calls.push({age,writes});
    return {variables:{...initial},points:[{x:0,y:0,z:0,alpha:Math.min(1,(life+release-age)/release)}]};
  });
  const last=sim.seek(12).instances[0],stop=sim.seek(13);
  assert.equal(stop.instances[0].active,false);assert.deepEqual(stop.instances[0].position,last.position);
  const midway=structuredClone(sim.seek(15));assert.equal(midway.points[0].alpha,.6);
  assert.equal(sim.seek(18).instances[0].count,0);
  assert.deepEqual(calls.slice(10),Array.from({length:5},(_,i)=>({age:i+10,writes:{}})));
  assert.deepEqual(sim.seek(15),midway);
  for(const override of [false,true]){
    halo.enableRemoveStatusOverride=override;
    const code=animationKotlin(p,sources);
    assert.match(code,/durationTicks = 11, onDone = \{[^}]*clip0\?\.status\?\.disable\(\)/);
    assert.match(code,/clip0\?\.setDisabledInterval\(5\)/);assert.doesNotMatch(code,/clear\(true\)|\.remove\(\)/);
    assert.equal(halo.disabledInterval,0);
  }
  halo.disabledInterval=2;assert.equal(compileScore(p,sources).entries[0].release,2);
  assert.doesNotMatch(animationKotlin(p,sources),/setDisabledInterval/);
  halo.disabledInterval=0;halo.projectAlpha.runMode='manual';assert.equal(compileScore(p,sources).entries[0].release,0);
  halo.cards=[{dataType:'particle_shape',useCParticle:true,shapeChildren:[{type:'sequenced_shape',cparticleAlpha:{fadeOut:{enabled:true,durationTicks:7}}}]}];
  assert.equal(compileScore(p,sources).entries[0].release,7);
  c.autoStop=false;assert.equal(compileScore(p,sources).entries[0].release,0);
});
test('an optimized single-burst source releases a waiting stage when auto stop is off',()=>{
  const {p,c,sources,src}=fixture();
  c.autoStop=false;
  src.rootLifecycle={mode:'interval',intervalTick:5};
  src.emitters[0].emission.mode='once';
  src.emitters[0].emission.startTick=2;
  p.clips.push({...c,id:'next',stage:1,autoStop:true,start:0,end:3});
  const score=compileScore(p,sources);
  assert.deepEqual(score.errors,[]);
  assert.equal(score.entries[1].start,c.start+6);
});
test('nested branch waits follow the chosen instance or the entire subtree, including delays',()=>{
  const {p,c,sources}=fixture();
  const make=(id,parent='',after='',delay=0)=>({id,name:id,parent,after,delay});
  p.branches=[make('join','','branch:root',3),make('root'),make('follow','root',`clip:${c.id}`,5)];
  c.branch='root';
  const extra=(id,branch,start,end)=>({...c,id,name:id,branch,start,end,writes:[]});
  p.clips.push(extra('long','root',0,40),extra('continuation','follow',1,31),extra('last','join',2,10));
  function verify(expected){
    const score=compileScore(p,sources);assert.deepEqual(score.errors,[]);
    assert.deepEqual(score.entries.map(e=>e.start),expected);
    assert.match(animationKotlin(p,sources),new RegExp(`waitTicks\\(${expected[3]-2}\\)\\s+waitTicks\\(2\\)`));
    const sim=createPlayback(p,score);
    assert.ok(!sim.seek(expected[2]-1).instances.some(i=>i.id==='continuation'));
    assert.ok(sim.seek(expected[2]).instances.find(i=>i.id==='continuation').active);
  }
  verify([3,0,19,54]);
  c.end=17;verify([3,0,23,58]);
  c.autoStop=false;c.lifetime=4;verify([3,0,13,48]);
  p.branches[1].after='branch:join';assert.match(compileScore(p,sources).errors.join(),/循环/);
  p.branches[1].after='';p.clips.shift();assert.match(compileScore(p,sources).errors.join(),/等待目标缺失/);
});
test('legacy stage migration preserves parallelism and independent waits across a save',()=>{
  const {p,c,sources}=fixture();p.clips.push({...c,id:'b',end:19},{...c,id:'c',stage:2});
  const migrated=withBranches(p);assert.equal(migrated.branches.filter(b=>b.parent).length,2);
  assert.equal(migrated.clips[1].branch,migrated.clips[0].branch);
  assert.equal(compileScore(JSON.parse(JSON.stringify(migrated)),sources).entries[2].start,22);
  assert.equal(p.clips[0].branch,undefined);
});
test('legacy peer becomes a real child of main without moving its subtree',()=>{
  const {p,c,sources}=fixture();
  p.branches=[{id:'stage-0',name:'主分支',delay:0},{id:'b',name:'分支 2',delay:7},{id:'leaf',parent:'b',delay:12}];
  c.branch='leaf';
  const fixed=withBranches(p);
  assert.equal(fixed.branches[1].parent,'stage-0');assert.equal(p.branches[1].parent,undefined);
  assert.equal(fixed.branches[2].parent,'b');assert.equal(withBranches(fixed),fixed);
  const score=compileScore(fixed,sources);
  assert.equal(score.entries[0].start,22);assert.equal(score.finishes.get('stage-0'),32);
  fixed.branches[0]={...fixed.branches[0],duration:26};
  assert.equal(compileScore(fixed,sources).entries[0].stop,26);
});
test('normalizing gated, delayed or waited-on roots preserves their original scope',()=>{
  const {p,c,sources}=fixture();c.branch='other';
  p.branches=[{id:'stage-0',delay:4,duration:2},{id:'other',delay:7},{id:'after',delay:1,after:'branch:stage-0'}];
  const fixed=withBranches(p),s=compileScore(fixed,sources);
  assert.deepEqual(s.errors,[]);assert.equal(s.starts.get('after'),5);assert.equal(s.entries[0].start,10);
  assert.equal(fixed.branches.filter(b=>!b.parent).length,1);
});
test('nested sequences trim running grandchildren, skip late tasks, and restore their original durations',()=>{
  const {p,c,sources}=fixture();
  c.branch='leaf';c.autoStop=false;c.lifetime=20;
  p.branches=[{id:'root',delay:0},{id:'sub',parent:'root',delay:2,duration:10},{id:'leaf',parent:'sub',delay:1}];
  p.clips.push({...c,id:'later',start:14,end:22});
  let score=compileScore(p,sources);assert.deepEqual(score.errors,[]);
  assert.equal(score.naturalEnds.get('sub'),37);assert.equal(score.finishes.get('root'),12);
  assert.equal(score.entries[0].life,6);assert.equal(score.entries[1].life,0);
  assert.match(animationKotlin(p,sources),/durationTicks = 7, onDone = \{ clip0\?\.stop/);
  assert.doesNotMatch(animationKotlin(p,sources),/var clip1/);
  const sim=createPlayback(p,score);assert.ok(sim.seek(11).instances[0].active);
  assert.equal(sim.seek(30).instances.length,1);assert.equal(sim.seek(30).instances[0].active,false);
  p.branches[1].duration=1000;score=compileScore(p,sources);assert.equal(score.finishes.get('root'),37);
  assert.equal(score.entries[0].life,20);assert.equal(score.entries[1].life,20);
});
test('insert-before and after rewire successors; parallel starts stay linked across edits',()=>{
  const {p,c,sources}=fixture();p.branches=[{id:'root',delay:0}];c.branch='root';
  const add=(mode,clip)=>placeAsset(p,p.assets[0],{mode,branch:'root',clip:clip.id},new Map([['root',0]]));
  const next=add('after',c),between=add('after',c),side=add('above',between),first=add('before',c);
  first.end+=4;
  const s=compileScore(p,sources);assert.deepEqual(s.errors,[]);
  const t=id=>s.entries.find(e=>e.clip.id===id);
  assert.equal(t(first.id).stop,t(c.id).start);assert.equal(t(c.id).stop,t(between.id).start);
  assert.equal(t(between.id).start,t(side.id).start);assert.equal(t(next.id).start,t(between.id).stop);
});
test('public state drives a boolean parameter and a latched branch decision across seeks',()=>{
  const {p,c,sources,src}=fixture();c.branch='root';c.publicState=true;
  src.parameters.variables.push({name:'enabledFlag',type:'Boolean',value:false});
  p.branches=[{id:'root',delay:0},{id:'yes',delay:6,condition:{source:`state:${c.id}`,equals:true}},
    {id:'no',delay:6,condition:{source:`state:${c.id}`,equals:false}}];
  for(const branch of ['yes','no'])p.clips.push({...c,id:branch,branch,publicState:false,start:0,end:18,writes:[
    {target:'enabledFlag',type:'Boolean',mode:'drive',tick:0,driver:`state:${c.id}`} ]});
  const s=compileScore(p,sources);assert.deepEqual(s.errors,[]);const sim=createPlayback(p,s);
  assert.equal(sim.seek(7).instances.find(i=>i.id==='yes').variables.enabledFlag,true);
  assert.ok(!sim.seek(16).instances.some(i=>i.id==='no'));
  assert.equal(sim.seek(16).instances.find(i=>i.id==='yes').variables.enabledFlag,false);
  assert.equal(sim.seek(7).instances.find(i=>i.id==='yes').variables.enabledFlag,true);
  const code=animationKotlin(p,sources);assert.match(code,/thenWhen\(case\(\{ active0\(animate.timestamp\)/);assert.match(code,/val value = active0\(animate.timestamp\)/);
  assert.match(code,/thenParallel\(/);assert.match(code,/AnimateManager.displayAnimateServer\(animate\)/);assert.doesNotMatch(code,/runTaskTimer|scheduler/);
});

test('server is the default for old and new projects and client export keeps the local origin',()=>{
  const {p,sources}=fixture();assert.equal(p.playSide,'server');delete p.playSide;
  for(const [mapping,world,client] of [['yarn','ServerWorld','ClientWorld'],['mojmap','ServerLevel','ClientLevel']]){
    p.mapping=mapping;
    const code=animationKotlin(p,sources);
    assert.match(code,new RegExp(`fun play\\(world: ${world}\\)`));assert.doesNotMatch(code,/net\.minecraft\.client|origin|displayAnimateClient/);
    assert.match(code,/spawnEmitters\(effect\)/);assert.match(code,/effect\.markDirty\(\)/);
    const local=animationKotlin({...p,playSide:'client'},sources);
    assert.match(local,new RegExp(`fun play\\(world: ${client}, origin:`));assert.match(local,/addEmitters\(effect\)/);
    assert.match(local,/displayAnimateClient/);assert.doesNotMatch(local,/spawnEmitters|markDirty/);
  }
});
test('motion interpolation matches world positions by instance and leaf and preserves emitter births',()=>{
  const a={compositionKey:'a:1',x:4,y:5,z:6,size:.8},b={compositionKey:'b:1',x:14,y:15,z:16,size:.2};
  const born={compositionKey:'a:4',x:23,y:0,z:1},emitter={x:7,prevX:6};
  const next=[born,{...b,x:12,size:1},emitter,{...a,y:9,size:.4}];
  const rendered=interpolatePlaybackPoints(next,[a,b]);
  assert.deepEqual(rendered,[born,{...next[1],prevX:14,prevY:15,prevZ:16,prevSize:.2},emitter,{...next[3],prevX:4,prevY:5,prevZ:6,prevSize:.8}]);
  assert.equal(next[1].prevX,undefined);
});

test('time-sliced seeking can switch targets and hit cached frames without replay',()=>{
  const {p,sources}=fixture(),s=compileScore(p,sources),sim=createPlayback(p,s);
  assert.equal(sim.seek(20,()=>true),null);
  let frame;
  while(!(frame=sim.seek(10,()=>true))){}
  assert.deepEqual(frame,createPlayback(p,s).seek(10));
  sim.seek(19);
  assert.equal(sim.seek(10,()=>{throw Error('unexpected replay');}),frame);
  assert.deepEqual(sim.seek(11),createPlayback(p,s).seek(11));
});
