import { createEmitterLifecyclePlan } from '../generator/lifecycle.js';
import { scheduleBranches, withBranches } from './branches.js';
import { variableAt, vectorTypes, lanesFor, keysFor, canCurve } from './keyframes.js';
export { variableAt, vectorTypes };

export const id = () => crypto.randomUUID();
export const vector = (x = 0, y = 0, z = 0) => ({ x, y, z });
export const axes = ['x', 'y', 'z'];
export const valueTypes = ['Double', 'Float', 'Int', 'Long', 'Boolean', 'Vec3', 'RelativeLocation', 'Vector3f', 'String'];
export const defaultValue = type => vectorTypes.includes(type) ? `${type}(0, 0, 0)` : type === 'Boolean' ? false : type === 'String' ? '' : 0;
export const newAnimationVariable = (name,owner) => ({
  id:id(),name,...(owner&&{owner}),type:'Double',value:0,keys:[{id:id(),tick:0,value:0}]
});
export function nextVariableName(variables) {
  const names = new Set(variables.map(v => v.name));
  let n = variables.length + 1;
  while (names.has(`变量${n}`)) n++;
  return `变量${n}`;
}

const javaReserved = new Set(`abstract assert boolean break byte case catch char class const continue default do double
  else enum extends final finally float for goto if implements import instanceof int interface long native new package
  private protected public return short static strictfp super switch synchronized this throw throws transient try void
  volatile while _ true false null`.split(/\s+/));
// Java identifier categories, excluding invisible control and format characters.
const javaIdentifier = /^[\p{L}\p{Nl}\p{Sc}\p{Pc}][\p{L}\p{Nl}\p{Sc}\p{Pc}\p{Nd}\p{Mc}\p{Mn}]*$/u;
function variableNameError(name) {
  if (typeof name !== 'string' || !javaIdentifier.test(name)) return '变量名必须是 Java 标识符，不能以数字开头或包含空格、标点等非法字符';
  if (javaReserved.has(name)) return '变量名不能使用 Java 关键字、保留字或字面量';
  return '';
}
export const anchor = (x = 0, y = 0, z = 0) => ({
  point: vector(x, y, z), incoming: vector(-0.75, 0, 0), outgoing: vector(0.75, 0, 0)
});
export const newPath = name => ({ id: id(), name, anchors: [anchor(), anchor(3, 1, 0)] });
export const defaultClipDuration = 40;
export const newClip = asset => ({ id: id(), name: asset.name, asset: asset.id, stage: 0,
  start: 0, end: defaultClipDuration, autoStop: true, lifetime: null, position: vector(), path: '',
  pathStart: 0, pathEnd: defaultClipDuration, writes: [] });

export function samplePath(path, progress, offset = vector()) {
  if (!path?.anchors?.length) return { ...offset };
  const nodes = path.anchors;
  const u = Math.max(0, Math.min(1, progress)) * (nodes.length - 1);
  const i = Math.max(0, Math.min(nodes.length - 2, Math.floor(u)));
  const a = nodes[i], b = nodes[i + 1] || a, t = u - i, s = 1 - t;
  return Object.fromEntries(axes.map(k => [k, offset[k] + s ** 3 * a.point[k]
    + 3 * s * s * t * (a.point[k] + a.outgoing[k])
    + 3 * s * t * t * (b.point[k] + b.incoming[k]) + t ** 3 * b.point[k]]));
}

export function fields(asset, source) {
  if (!source) return [];
  const gen = asset.type === 'generator';
  return [...(gen ? source.parameters?.variables || [] : source.globalVars || []),
    ...(gen ? source.parameters?.constants || [] : source.globalConsts || []).map(v => ({ ...v, mutable: false }))];
}

export function syncsVariable(asset, field) {
  return asset?.type === 'generator' ? field.codec !== false : !!field.codec;
}

export function sourceLife(asset, source) {
  const life = source?.rootLifecycle;
  if (asset?.type !== 'generator' || !life) return Infinity;
  const plan = createEmitterLifecyclePlan(source, (source.emitters || []).filter(c => c.enabled !== false));
  return plan.maxTick ?? (life.mode === 'interval_n_tick' && life.maxTick > 0 ? life.maxTick : Infinity);
}

// CPAPI removes a disabled composition after closedInternal ticks. A fade-only
// source with the default zero interval needs a release window on this instance.
function compositionReleaseTicks(source) {
  const ticks = (value, fallback = 0) => Math.max(0, Math.trunc(Number(value) || fallback));
  const explicit = ticks(source.disabledInterval);
  if (explicit) return explicit;
  const alpha = source.projectAlpha;
  let release = alpha?.type === 'alpha' && alpha.runMode !== 'manual' && alpha.decreaseOnDisable
    ? ticks(alpha.tick, 20) : 0;
  function scale(helper) {
    if (['linear', 'bezier'].includes(helper?.type) && helper.runMode !== 'manual' && helper.reversedOnDisable)
      release = Math.max(release, ticks(helper.tick, 18));
  }
  function shape(node, inheritedGpu) {
    if (!['particle_shape', 'sequenced_shape'].includes(node?.dataType || node?.type)) return;
    const gpu = inheritedGpu || node.useCParticle;
    const fade = node.cparticleAlpha?.fadeOut;
    if (gpu && fade?.enabled) release = Math.max(release, ticks(fade.durationTicks, 10));
    scale(node.shapeScale || node.scale);
    if (node.angleOffsetEnabled && node.angleOffsetCount > 1 && node.angleOffsetReverseOnDisable)
      release = Math.max(release, ticks(node.angleOffsetGlowTick, 20));
    for (const child of node.shapeChildren || node.children || []) shape(child, gpu);
  }
  scale(source.projectScale);
  for (const card of source.cards || []) shape(card, source.useCParticle || source.globalUseCParticle);
  return release;
}

export function validValue(type, value) {
  if (vectorTypes.includes(type)) {
    const m = /^(\w+)\(([^()]*)\)$/.exec(String(value));
    return m?.[1] === type && m[2].split(',').length === 3 &&
      m[2].split(',').every(x => validValue('Double', x.trim().replace(/f$/i, '')));
  }
  if (type === 'Boolean') return [true, false, 'true', 'false'].includes(value);
  if (type === 'String') return typeof value === 'string';
  if (type === 'Long') {
    if (!/^-?\d+$/.test(String(value))) return false;
    const n = BigInt(value);
    return n >= -(2n ** 63n) && n < 2n ** 63n;
  }
  if (!['Double', 'Float', 'Int'].includes(type) || !['number','string'].includes(typeof value)
      || !String(value).trim() || !Number.isFinite(Number(value))) return false;
  return type === 'Int' ? Number.isInteger(+value) && +value >= -2147483648 && +value <= 2147483647
    : type !== 'Float' || Number.isFinite(Math.fround(+value));
}

const isTick = n => Number.isSafeInteger(n) && n >= 0 && n < 2147483647;
export function compileScore(project, sources) {
  project = withBranches(project);
  const errors = [], entries = [];
  const variables = new Map(project.variables.map(v => [v.id, v]));
  const parameters = new Set(project.playSide === 'client' ? ['world', 'origin'] : ['world']);
  const driverType=(id,owner)=>id?.startsWith('state:') ? (project.clips.some(c=>c.publicState && `state:${c.id}`===id)?'Boolean':null) :
    (!variables.get(id)?.owner || variables.get(id)?.owner===owner ? variables.get(id)?.type : null);
  for(const b of project.branches)if(b.condition && driverType(b.condition.source)!=='Boolean')
    errors.push(`${b.name}：启动判定需要布尔变量或公共实例状态`);
  for (const v of project.variables) {
    const issue = variableNameError(v.name);
    if (issue) errors.push(`${v.name || '未命名变量'}：${issue}`);
    if (v.external) {
      if (parameters.has(v.name)) errors.push(`${v.name}：外部参数名称与其他 play 参数重复`);
      parameters.add(v.name);
    }
    if (!validValue(v.type, v.value)) errors.push(`${v.name}：初始值与 ${v.type} 不匹配`);
    for(const axis of lanesFor(v)){
      const times=new Set(),name=axis?`${v.name}.${axis.toUpperCase()}`:v.name;
      for(const key of keysFor(v,axis)){
        if(!isTick(key.tick)||times.has(key.tick)||!validValue(axis?'Double':v.type,key.value))errors.push(`${name}：关键帧 ${key.tick} 重复或无效`);
        if(![undefined,'hold','linear','bezier'].includes(key.interpolation) ||
          (['linear','bezier'].includes(key.interpolation)&&!canCurve(v)))errors.push(`${name}：关键帧 ${key.tick} 的插值无效`);
        if(key.handles && (!Array.isArray(key.handles)||key.handles.length!==4||!key.handles.every(Number.isFinite)||
          [0,2].some(i=>key.handles[i]<0||key.handles[i]>1)))errors.push(`${name}：关键帧 ${key.tick} 的控制柄无效`);
        if(key.offsets && (!Array.isArray(key.offsets)||key.offsets.length!==2||!key.offsets.every(Number.isFinite)||
          (!axis&&vectorTypes.includes(v.type))))errors.push(`${name}：关键帧 ${key.tick} 的控制柄偏移无效`);
        if(key.spatialHandles && !['incoming','outgoing'].every(part=>!key.spatialHandles[part]||
          axes.every(axis=>Number.isFinite(key.spatialHandles[part][axis]))))errors.push(`${name}：关键帧 ${key.tick} 的空间控制柄无效`);
        times.add(key.tick);
      }
    }
  }
  const lives = new Map(project.clips.map(c => [c.id,c.autoStop ? c.end-c.start : c.lifetime ??
    sourceLife(project.assets.find(a=>a.id===c.asset),sources.get(c.asset))]));
  const schedule = scheduleBranches(project,c=>lives.get(c.id));
  errors.push(...schedule.errors);
  for (const c of project.clips) {
      const base = schedule.starts.get(c.branch) ?? Infinity;
      const asset = project.assets.find(a => a.id === c.asset), source = sources.get(c.asset);
      const path = c.localPath || project.paths.find(p => p.id === c.path);
      const fail = msg => errors.push(`${c.name} [${c.id.slice(0, 8)}]：${msg}`);
      if (!source || !asset) fail(`找不到素材 ${asset?.name || c.asset}`);
      if (!isTick(base)) fail('所属分支缺失或没有有效启动时间');
      if (![c.start,c.end,c.pathStart,c.pathEnd].every(isTick) || c.end <= c.start || c.pathEnd <= c.pathStart
        || (c.lifetime != null && (!isTick(c.lifetime) || c.lifetime < 1))) fail('时间区间无效');
      if (c.path && !path) fail('路径不存在');
      const sourceDuration = lives.get(c.id);
      const start = schedule.clipStarts.get(c.id) ?? Infinity;
      const limit=schedule.limits.get(c.branch)??Infinity;
      const life=Math.max(0,Math.min(sourceDuration,limit-start)),stop=start+life;
      const end = start+(c.end-c.start);
      if (!isTick(start) || !isTick(end) || (Number.isFinite(stop) && !isTick(stop))) fail('实例超出 tick 范围或等待目标未结束');
      const targetFields = fields(asset, source);
      const spans = new Map();
      for (const w of c.writes) {
        const target = targetFields.find(v => v.name === w.target);
        const driver = driverType(w.driver,c.id);
        const issue = msg => fail(`${w.target || '未选择变量'}：${msg}`);
        const nameError = variableNameError(w.target);
        if (!target) issue('源变量缺失');
        else if (nameError) issue(`源${nameError}`);
        else if (target.mutable === false) issue('只读变量');
        else if (!valueTypes.includes(target.type) || target.type !== w.type) issue(`类型不匹配（${w.type} → ${target.type}）`);
        if (w.mode === 'drive' && (!driver || driver !== w.type)) issue(driver ? '驱动变量类型不匹配' : '驱动变量缺失');
        if (w.mode !== 'drive' && !validValue(w.type, w.value)) issue('赋值类型不匹配');
        const a = w.mode === 'initial' ? 0 : w.tick;
        const b = w.mode === 'drive' ? w.until ?? sourceDuration - 1 : a;
        if (!isTick(a) || b < a || a >= sourceDuration || (w.mode === 'drive' && w.until != null && !isTick(b))) issue('写入时间无效');
        const previous = spans.get(w.target) || [];
        if (previous.some(([l,r]) => a <= r && b >= l)) issue('写入轨道重叠');
        spans.set(w.target, [...previous, [a,b]]);
      }
      const release = source && asset?.type === 'composition' && life > 0 && Number.isFinite(stop)
        ? compositionReleaseTicks(source) : 0;
      if (release && !isTick(stop + release)) fail('消散结束时间超出 tick 范围');
      entries.push({ clip: c, asset, source, path, start, stop, life, end, release, cut:life<sourceDuration, limit });
  }
  const lineage=new Map();
  function gates(b,seen=new Set()){
    if(!b||seen.has(b.id))return [];
    seen.add(b.id);
    return [...gates(project.branches.find(p=>p.id===b.parent),seen),...(b.condition?[b]:[])];
  }
  for(const b of project.branches)lineage.set(b.id,gates(b));
  return { entries, errors, lineage, starts:schedule.starts, finishes:schedule.finishes, naturalEnds:schedule.naturalEnds, limits:schedule.limits };
}

export function driverAt(project,id,tick,states) {
  if(id.startsWith('state:'))return states.has(id.slice(6));
  return variableAt(project.variables.find(v=>v.id===id),tick);
}
export function writesAt(project, entry, age, states=new Set()) {
  const values = Object.create(null);
  for (const w of entry.clip.writes) {
    if (w.mode === 'drive') {
      if (age >= w.tick && age <= (w.until ?? Infinity)) values[w.target] = driverAt(project,w.driver,entry.start+age,states);
    } else if (age === (w.mode === 'initial' ? 0 : w.tick)) values[w.target] = w.value;
  }
  return values;
}
export function positionAt(entry, age) {
  const c = entry.clip;
  return samplePath(entry.path, (age - c.pathStart) / (c.pathEnd - c.pathStart), c.position);
}
