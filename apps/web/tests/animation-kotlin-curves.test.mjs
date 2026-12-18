import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createProjectPayload } from '../src/modules/projects/project-types.js';
import { newClip } from '../src/modules/animation/score.js';
import { animationKotlin } from '../src/modules/animation/kotlin.js';
import { setCurveMode, variableAt } from '../src/modules/animation/keyframes.js';
import { parseGeneratorVectorLiteral } from '../src/modules/generator/bindings.js';

test('exported Kotlin curve functions match preview at every tick',async t=>{
  const lib=path.join(process.env.GRADLE_HOME||'', 'lib');
  const jars=await readdir(lib).catch(()=>[]);
  if(!jars.some(s=>/^kotlin-compiler-embeddable-.+\.jar$/.test(s)))return t.skip('No local Kotlin compiler');
  const p=createProjectPayload('animation','Curves',{packageName:'test.fx',mapping:'mojmap'});
  const asset={id:'a',type:'generator',name:'Trail'},source=createProjectPayload('generator','Trail',{packageName:'test.fx'});
  const c=newClip(asset);p.assets.push(asset);p.clips.push(c);
  const types=['Double','Float','Int','Long','Vec3','Vec3','Vector3f','RelativeLocation','Vec3','Vector3f','RelativeLocation'];
  const checks=[];
  types.forEach((type,i)=>{
    const vector=i>=4;
    const v={type,name:`v${i}`,id:`v${i}`,value:vector?`${type}(1,2,-3)`:1,
      keys:[{tick:3,value:vector?`${type}(2,4,-4)`:2},
        {tick:9,value:vector?`${type}(12,8,1)`:12,interpolation:'bezier',handles:[.1,.75,.8,.95]},
        {tick:14,value:vector?`${type}(-5,2,15)`:-5,interpolation:'linear'}]};
    if(i>=5&&i<=7){setCurveMode(v,'axes');v.axisKeys.z[1].tick=4;v.axisKeys.y[1].offsets=[3,-2];}
    if(i>=8){
      setCurveMode(v,'space');
      v.keys[1].spatialHandles={outgoing:{x:0,y:10,z:-8},incoming:{x:3,y:9,z:3}};
      v.keys[2].spatialHandles={outgoing:{x:4,y:-3,z:10}};
    }
    source.parameters.variables.push({type,name:v.name,value:v.value});
    c.writes.push({target:v.name,type,mode:'drive',tick:0,driver:v.id});p.variables.push(v);
    for(let tick=0;tick<=16;tick++){
      const exp=variableAt(v,tick);
      const values=vector?Object.entries(parseGeneratorVectorLiteral(exp)):[['',Number(exp)]];
      for(const [axis,n] of values)checks.push(`check(kotlin.math.abs(variable${i}(${tick})${axis?'.'+axis:''}.toDouble() - (${Number(n).toFixed(9)})) < 0.00001) { "${type}.${axis} at ${tick}" }`);
    }
  });
  const code=animationKotlin(p,new Map([[asset.id,source]]));
  const helpers=code.slice(code.indexOf('    private fun ease'),code.indexOf('    fun play'));
  const dir=await mkdtemp(path.join(tmpdir(),'cpa-kotlin-curves-')),src=path.join(dir,'Verify.kt');
  const vectors=['Vec3','Vector3f','RelativeLocation'].map(type=>`data class ${type}(${['x','y','z'].map(a=>`val ${a}: ${type==='Vector3f'?'Float':'Double'}`).join(',')})`);
  await writeFile(src,['import kotlin.math.*',...vectors,helpers,'fun main(){',...checks,'}'].join('\n'));
  const out=path.join(dir,'out'),stdlib=path.join(lib,jars.find(s=>/^kotlin-stdlib-\d.*\.jar$/.test(s)));
  const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,'bin','java'):'java';
  execFileSync(java,['-cp',path.join(lib,'*'),'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler','-nowarn','-no-stdlib','-no-reflect','-classpath',stdlib,'-d',out,src]);
  assert.equal(execFileSync(java,['-cp',[out,stdlib].join(path.delimiter),'VerifyKt'],{encoding:'utf8'}),'');
});
