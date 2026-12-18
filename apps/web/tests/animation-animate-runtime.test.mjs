import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp,readdir,writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { animationKotlin } from '../src/modules/animation/kotlin.js';
import { createProjectPayload } from '../src/modules/projects/project-types.js';
import { newClip } from '../src/modules/animation/score.js';

test('exported branches run on the supplied CPAPI AnimateManager at the scheduled ticks',async t=>{
  const api=process.env.COO_ANIMATE_JAR;
  if(!api)return t.skip('Set COO_ANIMATE_JAR to the target CPAPI mod jar');
  const lib=path.join(process.env.GRADLE_HOME,'lib'),stdlib=path.join(lib,(await readdir(lib)).find(s=>/^kotlin-stdlib-\d.*\.jar$/.test(s)));
  const dir=await mkdtemp(path.join(tmpdir(),'cpa-animate-')),out=path.join(dir,'out');
  const p=createProjectPayload('animation','Show',{packageName:'test.fx',mapping:'yarn'});
  const a={id:'halo',name:'Halo',type:'composition'},b={id:'trail',name:'Trail',type:'generator'};
  const trail=createProjectPayload('generator','Trail',{packageName:'test.fx',mapping:'yarn'});
  const sources=new Map([[a.id,{projectName:'Halo',packageName:'test.fx'}],[b.id,trail]]);
  const clip=(asset,id,branch,start,end)=>({...newClip(asset),id,branch,start,end});
  const first=clip(a,'a','root',1,4);first.publicState=true;
  p.assets=[a,b];p.clips=[first,clip(b,'b','allowed',1,5),clip(b,'skip','denied',1,5),clip(a,'last','after',0,1)];
  p.variables=[{id:'gain',name:'when',type:'Double',external:true,value:2,keys:[{tick:3,value:99}]}];
  trail.parameters.variables.push({name:'end',type:'Double',value:1,codec:false});
  p.clips[1].writes.push({target:'end',type:'Double',mode:'drive',tick:0,driver:'gain'});
  p.branches=[{id:'root',delay:0},{id:'allowed',parent:'root',delay:2,condition:{source:'state:a',equals:true}},
    {id:'denied',parent:'root',delay:2,condition:{source:'state:a',equals:false}},
    {id:'after',parent:'root',after:'branch:allowed',delay:2}];
  const files={
    'Show.kt':animationKotlin(p,sources),
    'Vec3d.kt':'package net.minecraft.util.math\nclass Vec3d(val x:Double,val y:Double,val z:Double){fun add(v:Vec3d)=Vec3d(x+v.x,y+v.y,z+v.z)}',
    'World.kt':'package net.minecraft.server.world\nclass ServerWorld',
    'FX.kt':`package test.fx
import net.minecraft.util.math.Vec3d
import net.minecraft.server.world.ServerWorld
import cn.coostack.cooparticlesapi.animation.AnimateManager
val events=mutableListOf<String>()
var now=0
class Halo(p:Vec3d,w:ServerWorld){val canceled=false;val status=this;fun disable(){events+="disable:$now"}}
class Trail(p:Vec3d,w:ServerWorld){val canceled=false;var maxTick=0;var delay=0;var end=0.0;fun stop(){events+="stop:$now:$end"}}
fun main(){
  fun run(){
    repeat(14){ now=it; AnimateManager.tickServer() }
    check(AnimateManager.displayedServerAnimates.isEmpty())
  }
  val first = Show.play(ServerWorld())
  check(AnimateManager.displayedServerAnimates.single() === first)
  run()
  val second = Show.play(ServerWorld(), \`when\` = 8.0)
  check(second !== first && AnimateManager.displayedServerAnimates.single() === second)
  run()
  print(events.joinToString(","))
}`,
    'Emit.kt':'package cn.coostack.cooparticlesapi.network.particle.emitters\nimport test.fx.*\nobject ParticleEmittersManager{fun spawnEmitters(e:Trail){events+="emit:$now:${e.maxTick}"}}',
    'Comp.kt':'package cn.coostack.cooparticlesapi.network.particle.composition.manager\nimport test.fx.*\nobject ParticleCompositionManager{fun spawn(e:Halo){events+="spawn:$now"}}'
  };
  const java=path.join(process.env.JAVA_HOME,'bin','java'),cp=[stdlib,api].join(path.delimiter);
  for(const [name,text] of Object.entries(files))await writeFile(path.join(dir,name),text);
  execFileSync(java,['-cp',path.join(lib,'*'),'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler','-nowarn','-no-stdlib','-no-reflect','-classpath',cp,'-d',out,...Object.keys(files)],{cwd:dir});
  assert.equal(execFileSync(java,['-cp',[out,cp].join(path.delimiter),'test.fx.FXKt'],{encoding:'utf8'}),
    'spawn:1,emit:3:4,disable:4,stop:7:2.0,spawn:9,disable:10,spawn:1,emit:3:4,disable:4,stop:7:8.0,spawn:9,disable:10');
});
