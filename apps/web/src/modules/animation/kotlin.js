import { compileScore, fields, sourceLife, syncsVariable, valueTypes } from './score.js';
import { withBranches } from './branches.js';
import { emitsDisplays, exportMotion } from './kotlin-motion.ts';
import { emitterSpace } from './space.ts';
import { formatGeneratorKotlinLiteral, parseGeneratorVectorLiteral } from '../generator/bindings.js';
import { activeKeys, channels, controlValues, defaultHandles, independent, initialFor, segments, spatial, spatialControls, vectorTypes } from './keyframes.js';
import { kotlinMapping, kotlinMappingMismatch } from '../minecraft/kotlin-mapping.ts';
import { normalizeCompositionMapping } from '../composition/kotlin-mapping.ts';

const identifier = /^[A-Za-z_][A-Za-z0-9_]*$/;
const kotlinKeywords = new Set('as break class continue do else false for fun if in interface is null object package return super this throw true try typealias typeof val var when while'.split(' '));
function kotlinName(name) {
  return kotlinKeywords.has(name) || /^_+$/.test(name) || !/^[\p{L}_][\p{L}\p{Nd}_]*$/u.test(name) ? `\`${name}\`` : name;
}
const kotlinPackage = pkg => pkg.split('.').map(kotlinName).join('.');
const d = n => /^-?\d+$/.test(String(n)) ? `${n}.0` : String(n);
export function animationKotlin(project, sources, target) {
  project=withBranches(project);
  const { entries, errors, starts, finishes, limits, lineage } = compileScore(project, sources);
  if (errors.length) throw new Error(errors.join('\n'));
  const mapping = kotlinMapping(project.mapping);
  // 保持普通粒子动画的导出行为；展示联动中的所有运行实例必须使用同一套编译映射。
  const active = entries.filter(entry => entry.life !== 0);
  if (active.some(entry => entry.asset.type === 'display' || emitsDisplays(entry))) {
    for (const { clip, asset, source } of active) {
      const sourceMapping = asset.type === 'generator' ? (source.kotlin?.mapping === 'yarn' ? 'yarn' : 'mojmap')
        : asset.type === 'composition' ? normalizeCompositionMapping(source.mapping) : source.mapping;
      const mismatch = kotlinMappingMismatch(project.mapping, sourceMapping, asset.name);
      if (mismatch) throw new Error(`${clip.name} [${clip.id.slice(0, 8)}]：${mismatch}`);
    }
  }
  const vec = mapping.vec3Type;
  const server = project.playSide !== 'client';
  const worldImport = server ? mapping.serverWorld : mapping.clientWorld;
  const world = worldImport.slice(worldImport.lastIndexOf('.') + 1);
  const imports = new Set([mapping.vec3Import, worldImport,
    'cn.coostack.cooparticlesapi.animation.Animate','cn.coostack.cooparticlesapi.animation.AnimateManager']);
  const name = target?.name || project.projectName, pkg = target?.packageName || project.packageName;
  if (!identifier.test(name) || (pkg && !pkg.split('.').every(x => identifier.test(x)))) throw new Error('Kotlin 类名或包名无效');
  const literal = (type, value) => {
    if (type === 'String') return JSON.stringify(String(value)).replaceAll('$','\\$');
    if (type === 'RelativeLocation') imports.add('cn.coostack.cooparticlesapi.utils.RelativeLocation');
    if (type === 'Vector3f') imports.add('org.joml.Vector3f');
    return formatGeneratorKotlinLiteral(type, value).replace(/^Vec3\(/, `${vec}(`);
  };
  const external=project.variables.filter(v=>v.external);
  const parameterNames=new Set(external.map(v=>v.name));
  const inputNames=new Map();
  const parameters=external.map(v=>`${kotlinName(v.name)}: ${v.type==='Vec3'?vec:v.type} = ${literal(v.type,v.value)}`);
  // Capture parameters before entering the timeline's nested DSL scopes.
  const inputs=external.map((v,index)=>{
    let name=`input${index}`;
    while(parameterNames.has(name))name+='_';
    inputNames.set(v,name);
    return `        val ${name} = ${kotlinName(v.name)}`;
  });
  const coords = v => `${vec}(${['x','y','z'].map(k => d(v[k])).join(', ')})`;
  const plus = (v,h) => ({ x:v.x+h.x,y:v.y+h.y,z:v.z+h.z });
  const declarations = [], actions = new Map();
  // Keep generated types and DSL imports unambiguous, even when added later.
  const occupied = new Set([name, world, vec, ...valueTypes, ...parameterNames, 'Array', 'Animate', 'AnimateManager',
    'ParticleEmittersManager', 'ParticleCompositionManager', 'DisplayEntityManager', 'CParticleEmitterSpace', 'action', 'case', 'branch']);
  const assetTypes = new Map();
  const motion = exportMotion(entries, lineage, server, vec, coords);
  const allPaths=[...new Set(entries.map((e,i)=>!motion[i] && e.path).filter(Boolean))];
  const paths = allPaths.map((p, i) => {
    const controls = p.anchors.slice(1).map((b,j) => {
      const a = p.anchors[j];
      return `arrayOf(${[a.point,plus(a.point,a.outgoing),plus(b.point,b.incoming),b.point].map(coords).join(', ')})`;
    });
    return `        val path${i} = arrayOf(${controls.join(', ')})`;
  });
  const curves=new Map();
  let usesBezier=false,usesSpatial=false;
  function curve(v){
    const name=`variable${project.variables.indexOf(v)}`;
    if(curves.has(name))return `${name}(tick)`;
    const vector=vectorTypes.includes(v.type);
    const channel=axis=>{
      const lane=independent(v)?axis:'',track=segments(v,lane);
      const val=x=>vector?d(Number(independent(v)?x:parseGeneratorVectorLiteral(x)[axis])):literal(v.type,x);
      const initial=initialFor(v,lane);
      const lines=track.length?[`tick <= ${track[0].a.tick} -> ${val(initial)}`]:[];
      for(const {a,b} of track){
        if(b.tick===a.tick)continue;
        let expr=val(a.value);
        if(['linear','bezier'].includes(b.interpolation)){
          let t=`((tick - ${a.tick}).toDouble() / ${d(b.tick-a.tick)})`;
          const component=x=>vector&&!independent(v)?parseGeneratorVectorLiteral(x)[axis]:Number(x);
          const l=component(a.value),r=component(b.value);
          if(spatial(v)){
            usesSpatial=true;
            if(b.interpolation==='bezier'){
              usesBezier=true;
              const h=b.handles||defaultHandles;
              t=`ease(${t}, ${[h[0],h[1],h[2],h[3],0,1].map(d).join(', ')})`;
            }
            expr=`spatialAxis(${t}, ${spatialControls(a,b).map(p=>d(p[axis])).join(', ')})`;
          }else if(b.interpolation==='bezier'){
            usesBezier=true;
            const h=b.handles||defaultHandles,[p,q]=controlValues(b,l,r);
            expr=`ease(${t}, ${[h[0],p,h[2],q,l,r].map(d).join(', ')})`;
          }else expr=`run { val f = ${t}; ${d(l)} * (1.0 - f) + ${d(r)} * f }`;
          if(v.type==='Float')expr+='.toFloat()';
          if(v.type==='Int'||v.type==='Long'){
            const round=v.type==='Int'?'roundToInt':'roundToLong';imports.add(`kotlin.math.${round}`);expr+=`.${round}()`;
          }
        }
        lines.push(`tick < ${b.tick} -> ${expr}`);
      }
      const last=val(track.at(-1)?.b.value??initial);
      return lines.length?`(when { ${lines.join('; ')}; else -> ${last} })`:last;
    };
    literal(v.type,v.value); // Register the mapped vector constructor/import.
    const type=v.type==='Vec3'?vec:v.type;
    const expression=vector?`${type}(${channels.map(axis=>channel(axis)+(v.type==='Vector3f'?'.toFloat()':'')).join(', ')})`:channel('');
    curves.set(name,`    private fun ${name}(tick: Int): ${type} = ${expression}`);
    return `${name}(tick)`;
  }
  const driver = (w,tick='animate.timestamp') => {
    if (w.mode !== 'drive') return literal(w.type, w.value);
    if(w.driver.startsWith('state:'))return `active${entries.findIndex(e=>'state:'+e.clip.id===w.driver)}(${tick})`;
    const v = project.variables.find(v => v.id === w.driver);
    if(v.external){
      const input=inputNames.get(v);
      return vectorTypes.includes(v.type)?`${v.type==='Vec3'?vec:v.type}(${channels.map(axis=>`${input}.${axis}`).join(', ')})`:input;
    }
    curve(v);
    return `variable${project.variables.indexOf(v)}(${tick})`;
  };
  entries.forEach((e,i) => {
    if(e.life===0)return;
    const c = e.clip, gen = e.asset.type === 'generator', source = e.source;
    const display = e.asset.type === 'display', track = motion[i];
    const className = gen ? source.kotlin?.className : source.projectName;
    const packageName = gen ? source.kotlin?.packageName : source.packageName;
    if (!className || !identifier.test(className) || !packageName?.split('.').every(n => identifier.test(n))) throw new Error(`${e.asset.name}：请先设置源项目的 Kotlin 类名和包名`);
    const qualified = `${kotlinPackage(packageName)}.${kotlinName(className)}`;
    if (!assetTypes.has(qualified)) {
      if (occupied.has(className)) assetTypes.set(qualified, qualified);
      else {
        imports.add(qualified);
        occupied.add(className);
        assetTypes.set(qualified, kotlinName(className));
      }
    }
    const cls = assetTypes.get(qualified);
    imports.add(display ? 'cn.coostack.cooparticlesapi.display.DisplayEntityManager' :
      gen ? 'cn.coostack.cooparticlesapi.network.particle.emitters.ParticleEmittersManager' :
      'cn.coostack.cooparticlesapi.network.particle.composition.manager.ParticleCompositionManager');
    declarations.push(`        var clip${i}: ${cls}? = null`);
    const p = track ? -1 : allPaths.indexOf(e.path);
    const emission = emitsDisplays(e);
    const endUpdates = Math.max(c.pathEnd,...c.writes.map(w => w.mode === 'drive' ? w.until ??
      Math.max(w.tick, ...project.variables.filter(v=>v.id===w.driver).flatMap(activeKeys).map(k => k.tick - e.start)) : w.tick || 0));
    const stopping=Number.isFinite(e.stop) && (c.autoStop || c.lifetime != null || e.cut || !!track || emission);
    const continuous=!Number.isFinite(e.stop) && c.writes.some(w=>w.mode==='drive' && w.until==null);
    const duration=Number.isFinite(e.stop)?e.life:continuous?'Int.MAX_VALUE':Math.max(1,endUpdates+1);
    const program=[],cleanup=[];
    const stop = `clip${i}?.${display ? 'remove()' : gen ? 'stop()' : 'status?.disable()'}`;
    if(stopping) {
      if(!gen && e.release && !Number(source.disabledInterval))cleanup.push(`clip${i}?.setDisabledInterval(${e.release})`);
      cleanup.push(stop);
      if (emission && !server) cleanup.push(`if (tickCount <= ${e.life}) clip${i}?.cancelEmittedDisplays()`);
      if (track || emission) cleanup.push(`clip${i} = null`);
    }
    const base = track ? 'location' : coords(c.position);
    const pos = (server ? base : `origin.add(${base})`) + (p < 0 ? '' : `.add(sample(path${p}, (age - ${c.pathStart}).toDouble() / ${d(c.pathEnd-c.pathStart)}))`);
    const offset=e.start-starts.get(c.branch);
    if(offset)program.push(`waitTicks(${offset})`);
    // 停止在半开区间的右端执行，而不是最后一个活跃 tick。
    program.push(`then(action(durationTicks = ${stopping?duration+1:duration}${cleanup.length?`, onDone = { ${cleanup.join('; ')} }`:''}) {`,
      '    val age = tickCount');
    if(stopping)program.push(`    if (age == ${e.life}) return@action`);
    if (track) program.push(`    val location = ${track.position}`,
      `    if (location == null) { ${stop}; clip${i} = null; return@action }`, `    val starting = clip${i} == null`);
    const starting = track ? 'starting' : 'age == 0';
    program.push(`    val pos = ${pos}`,`    val effect = clip${i} ?: ${cls}(pos, world).also { clip${i} = it }`);
    if (continuous)program.push('    if (effect.canceled) { cancel(); return@action }');
    if (display) program.push('    effect.pos = pos', `    effect.setFrame(${track.frame})`);
    else if (p >= 0 || track) program.push('    effect.teleportTo(pos)');
    const space = emitterSpace(e);
    if (space && (p >= 0 || track || space === 'LOCAL')) {
      imports.add('cn.coostack.cooparticlesapi.network.particle.emitters.CParticleEmitterSpace');
      program.push(`    if (${starting}) effect.space = CParticleEmitterSpace.${space}`);
    }
    if (gen && stopping) program.push(`    if (${starting}) effect.maxTick = ${e.life}${track ? ' - age' : ''}`);
    if (gen && sourceLife(e.asset, source) === 1 && e.life > 1 && source.rootLifecycle?.mode !== 'interval_n_tick')
      program.push(`    if (${starting}) effect.delay = ${e.life}`);
    for (const w of c.writes) {
      const field=fields(e.asset,source).find(f => f.name === w.target);
      const when = w.mode === 'drive' ? `age >= ${w.tick}${w.until != null ? ` && age <= ${w.until}` : ''}` : `age == ${w.mode === 'initial' ? 0 : w.tick}`;
      const member=`effect.${kotlinName(w.target)}`;
      if(server && syncsVariable(e.asset,field)){
        program.push(`    if (${when}) {`, `        val value = ${driver(w)}`,
          `        if (${member} != value) { ${member} = value; effect.markDirty() }`, '    }');
      }else program.push(`    if (${when}) ${member} = ${driver(w)}`);
    }
    const spawn = gen ? `ParticleEmittersManager.${server?'spawnEmitters':'addEmitters'}` :
      `${display ? 'DisplayEntityManager' : 'ParticleCompositionManager'}.${server?'spawn':'addClient'}`;
    program.push(`    if (${starting}) ${spawn}(effect)`, '})');
    imports.add('cn.coostack.cooparticlesapi.animation.action');
    actions.set(c.id,program);
  });
  entries.forEach((e,i)=>{
    const valid = e.asset.type === 'display' ? 'isValid() == true' : 'canceled == false';
    if(e.clip.publicState)declarations.push(`        fun active${i}(tick: Int) = ${e.life===0?'false':`tick > ${e.start}${Number.isFinite(e.stop)?` && tick < ${e.stop}`:''} && clip${i}?.${valid}`}`);
  });
  const indent=lines=>lines.map(line=>'    '+line);
  function sequence(b,parentStart){
    const start=starts.get(b.id);
    if(start>=limits.get(b.id))return [];
    const tracks=entries.filter(e=>e.clip.branch===b.id && actions.has(e.clip.id)).map(e=>actions.get(e.clip.id));
    for(const child of project.branches.filter(child=>child.parent===b.id)){
      const lines=sequence(child,start);if(lines.length)tracks.push(lines);
    }
    let body;
    if(tracks.length>1){
      imports.add('cn.coostack.cooparticlesapi.animation.branch');
      body=['thenParallel(',...tracks.flatMap(lines=>['    branch {',...indent(indent(lines)),'    },']),')'];
    }else body=tracks[0]||[];
    if(!body.length && finishes.get(b.id)>start)body=[`waitTicks(${Math.min(finishes.get(b.id),limits.get(b.id))-start})`];
    if(b.condition && body.length){
      imports.add('cn.coostack.cooparticlesapi.animation.case');
      const value=driver({mode:'drive',driver:b.condition.source});
      body=[`thenWhen(case({ ${b.condition.equals?value:`!${value}`} }) {`,...indent(body),'})'];
    }
    return start>parentStart?[`waitTicks(${start-parentStart})`,...body]:body;
  }
  const timeline=project.branches.filter(b=>!b.parent).flatMap(b=>sequence(b,0));
  const sample = paths.length ? [
    `    private fun sample(path: Array<Array<${vec}>>, progress: Double): ${vec} {`,
    '        val u = progress.coerceIn(0.0, 1.0) * path.size',
    '        val i = u.toInt().coerceAtMost(path.lastIndex)', '        val p = path[i]',
    '        val t = u - i', '        val s = 1.0 - t',
    `        fun axis(a: Double, b: Double, c: Double, d: Double) = s*s*s*a + 3*s*s*t*b + 3*s*t*t*c + t*t*t*d`,
    `        return ${vec}(${['x','y','z'].map(k => `axis(${[0,1,2,3].map(j=>`p[${j}].${k}`).join(', ')})`).join(', ')})`, '    }',''] : [];
  return [...(pkg ? [`package ${kotlinPackage(pkg)}`, ''] : []), ...[...imports].sort().map(s=>`import ${s}`),
    '',`object ${kotlinName(name)} {`, ...sample, ...motion.flatMap(track => track?.lines ?? []),
    ...(usesBezier?['    private fun ease(x: Double, x1: Double, y1: Double, x2: Double, y2: Double, a: Double, b: Double): Double {',
      '        if (x <= 0.0) return a; if (x >= 1.0) return b',
      '        fun cubic(t: Double, p: Double, q: Double, l: Double = 0.0, r: Double = 1.0) = (1-t)*(1-t)*(1-t)*l + 3*(1-t)*(1-t)*t*p + 3*(1-t)*t*t*q + t*t*t*r',
      '        var lo = 0.0; var hi = 1.0','        repeat(32) { val m = (lo + hi)/2; if (cubic(m, x1, x2) < x) lo = m else hi = m }',
      '        return cubic((lo + hi)/2, y1, y2, a, b)','    }']:[]),
    ...(usesSpatial?['    private fun spatialAxis(t: Double, a: Double, b: Double, c: Double, d: Double): Double {',
      '        val s = 1.0 - t','        return s*s*s*a + 3*s*s*t*b + 3*s*t*t*c + t*t*t*d','    }']:[]),...curves.values(),
    `    fun play(world: ${world}${server?'':`, origin: ${vec}`}${parameters.length?', '+parameters.join(', '):''}): Animate {`,...inputs,...paths,...declarations,'        val animate = Animate()',
    ...(timeline.length?['        animate.apply {',...indent(indent(indent(timeline))),'        }']:[]),
    `        AnimateManager.displayAnimate${server?'Server':'Client'}(animate)`,'        return animate','    }','}',''].join('\n');
}
