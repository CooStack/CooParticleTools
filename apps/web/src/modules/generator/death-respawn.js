import { analyzeGeneratorExpression, evaluateGeneratorExpressionDetailed } from './expression-runtime.js';
import { collectGeneratorValueEntries, createGeneratorBindingResolver } from './bindings.js';
import { isParticleScalePivot } from './render-options.js';

/** @typedef {{id: string, templateId: string, parentBackend: 'any'|'cpu'|'gpu', condition: string, conditionTiming: 'configuration'|'death', positionMode: 'death'|'offset'|'absolute', position: {x: number|string,y: number|string,z: number|string}, inheritVelocity: number|string, overrides: Record<string, unknown>}} RespawnSuccessor */
/** @typedef {{id: string, successors: RespawnSuccessor[]}} RespawnStage */
/** @typedef {{enabled: boolean,maxRespawns: number,includeManualRemoval: boolean,maxPreparedParticles: number,stages: RespawnStage[]}} DeathRespawnConfig */
const clone = (value) => JSON.parse(JSON.stringify(value));
let sequence = 0;
const id = (prefix) => `${prefix}_${Date.now().toString(36)}_${++sequence}`;

// These are editor data paths, not arbitrary Kotlin statements. Shared template controls edit them.
export const RESPAWN_OVERRIDE_PATHS = new Set([
  'age', 'particle.lifeMin', 'particle.lifeMax', 'particle.sizeMin', 'particle.sizeMax',
  'particle.colorStart', 'particle.colorEnd', 'particle.colorGradientEnabled',
  'particle.velocity', 'particle.visibleRange', 'render.effectClass', 'render.textureSheet',
  'render.billboardMode', 'render.axis', 'render.scaleMode', 'render.baseScale.x', 'render.baseScale.y',
  'render.scalePivot', 'render.followMotion',
  'render.alpha', 'render.light', 'render.roll', 'render.yaw', 'render.pitch', 'render.relativeRotation', 'render.sign', 'render.speedLimit',
  'gpu.updateMode', 'gpu.randomSeed', 'gpu.signRef', 'gpu.commandMaskRefs', 'gpu.metadataFlags',
  'gpu.charge', 'gpu.radius', 'gpu.useDataColorCurve', 'physics.collision', 'curves'
]);
export const RESPAWN_CONTEXT = [
  { name: 'parentRespawnCount', type: 'Int' }, { name: 'parentSign', type: 'Int' },
  { name: 'parentAge', type: 'Int' }, { name: 'parentMaxAge', type: 'Int' },
  { name: 'parentPosition', type: 'Vec3' }, { name: 'parentVelocity', type: 'Vec3' },
  { name: 'preparingGpu', type: 'Boolean' }, { name: 'manualRemoval', type: 'Boolean' }
];

export function createRespawnSuccessor(templateId = '') {
  return { id: id('successor'), templateId, parentBackend: 'any', condition: '',
    conditionTiming: 'configuration', positionMode: 'death', position: { x: 0, y: 0, z: 0 },
    inheritVelocity: 0, overrides: {} };
}
export function createRespawnStage(templateId = '') {
  return { id: id('stage'), successors: [createRespawnSuccessor(templateId)] };
}
export function copyRespawnStage(stage) {
  return { ...clone(stage), id: id('stage'), successors: stage.successors.map(s => ({ ...clone(s), id: id('successor') })) };
}
export function normalizeDeathRespawn(raw = {}) {
  raw = raw && typeof raw === 'object' ? raw : {};
  return { ...raw, enabled: raw.enabled === true, maxRespawns: raw.maxRespawns ?? 1,
    includeManualRemoval: raw.includeManualRemoval !== false, maxPreparedParticles: raw.maxPreparedParticles ?? 4096,
    stages: Array.isArray(raw.stages) ? raw.stages.map(stage => ({ ...stage, id: stage.id || id('stage'),
      successors: Array.isArray(stage.successors) ? stage.successors.map(s => ({ ...createRespawnSuccessor(), ...s,
        position: { x: 0, y: 0, z: 0, ...s.position }, overrides: clone(s.overrides || {}) })) : []
    })) : [] };
}
export function respawnSymbols(project) {
  return [...collectGeneratorValueEntries(project.parameters).map(({ value }) => value), ...RESPAWN_CONTEXT];
}
export function readTemplatePath(card, path) {
  return path.split('.').reduce((value, key) => value?.[key], card);
}
export function writeTemplatePath(card, path, value) {
  const parts = path.split('.');
  const leaf = parts.pop();
  const parent = parts.reduce((value, key) => value[key] ||= {}, card);
  parent[leaf] = value;
}
export function respawnTemplate(project, successor) {
  const template = project.emitters.find(card => card.id === successor.templateId);
  if (!template) return null;
  const result = clone(template);
  for (const [path, value] of Object.entries(successor.overrides || {})) {
    if (!RESPAWN_OVERRIDE_PATHS.has(path)) continue;
    writeTemplatePath(result, path, clone(value));
    for (const binding of Object.keys(result.bindings || {})) {
      if (binding === path || binding.startsWith(`${path}.`)) delete result.bindings[binding];
    }
  }
  for (const [path, value] of Object.entries(successor.bindings || {})) {
    if (value) result.bindings[path] = value;
    else delete result.bindings[path];
  }
  return result;
}
export function respawnExpression(source, project, scope) {
  if (typeof source !== 'string') return source;
  const result = evaluateGeneratorExpressionDetailed(source, scope, respawnSymbols(project));
  if (!result.valid) throw new Error(result.message || `无法求值：${source}`);
  return result.value;
}
export function collectDeathRespawnErrors(project) {
  const config = project.deathRespawn;
  if (!config?.enabled) return [];
  const errors = [];
  const integer = (value, min) => Number.isSafeInteger(value) && value >= min && value <= 2147483647;
  if (!integer(config.maxRespawns, 0)) errors.push('死亡重生：maxRespawns 必须是非负 Int 整数。');
  if (!integer(config.maxPreparedParticles, 1)) errors.push('死亡重生：maxPreparedParticles 必须是正 Int 整数。');
  if (/Transformable/.test(project.kotlin?.baseClass || '')) errors.push('整组 Transformable emitter 尚不支持 deathCommand。');
  if (config.stages.length > config.maxRespawns && config.maxRespawns !== 0) errors.push('死亡重生：阶段数超过 maxRespawns，请提高代数上限或移除不可达阶段。');
  const symbols = respawnSymbols(project);
  for (const { value } of collectGeneratorValueEntries(project.parameters)) {
    if (RESPAWN_CONTEXT.some(context => context.name === value.name)) errors.push(`死亡重生：参数 ${value.name} 与父上下文名称冲突，请重命名参数。`);
  }
  const checkExpression = (value, type, label) => {
    const result = analyzeGeneratorExpression(String(value), symbols, { expectedType: type, allowEmpty: false });
    if (!result.valid) errors.push(`${label}：${result.message || '表达式类型不匹配'}`);
  };
  let parents = project.emitters.filter(card => card.enabled !== false).map(card => card.useGPU ? 'gpu' : 'cpu');
  const ids = new Set();
  for (const [index, stage] of config.stages.entries()) {
    const prefix = `阶段 ${index + 1}（父 respawnCount=${index}）`;
    if (ids.has(stage.id)) errors.push(`${prefix}：阶段 ID 重复。`);
    ids.add(stage.id);
    const nextParents = [];
    const childIds = new Set();
    for (const [childIndex, child] of stage.successors.entries()) {
      const label = `${prefix} / 后继 ${childIndex + 1}`;
      if (childIds.has(child.id)) errors.push(`${label}：后继 ID 重复。`);
      childIds.add(child.id);
      const template = project.emitters.find(card => card.id === child.templateId);
      if (!template) errors.push(`${label}：来源模板引用已失效，请重新选择模板。`);
      if (!['any', 'cpu', 'gpu'].includes(child.parentBackend)) errors.push(`${label}：未知父后端。`);
      if (!['configuration', 'death'].includes(child.conditionTiming)) errors.push(`${label}：未知条件求值时机。`);
      if (!['death', 'offset', 'absolute'].includes(child.positionMode)) errors.push(`${label}：未知位置模式。`);
      const reachable = parents.filter(backend => child.parentBackend === 'any' || backend === child.parentBackend);
      if (reachable.length && template) nextParents.push(template.useGPU ? 'gpu' : 'cpu');
      if (child.conditionTiming === 'death' && reachable.includes('gpu')) errors.push(`${label}：GPU 父粒子不支持死亡时条件，请使用出生预计算条件或显式限定 CPU 父粒子。`);
      if (typeof child.condition !== 'string') errors.push(`${label}：条件必须是表达式文本。`);
      else if (child.condition.trim()) checkExpression(child.condition, 'Boolean', `${label}条件`);
      if (child.positionMode !== 'death') for (const axis of ['x', 'y', 'z']) checkExpression(child.position[axis], 'Double', `${label}位置 ${axis}`);
      checkExpression(child.inheritVelocity, 'Double', `${label}速度继承倍率`);
      if (child.positionMode !== 'offset' && Number(child.inheritVelocity) !== 0) errors.push(`${label}：速度继承需要选择死亡位置偏移模式。`);
      for (const [path, value] of Object.entries(child.overrides || {})) {
        if (!RESPAWN_OVERRIDE_PATHS.has(path)) errors.push(`${label}：不支持的属性覆盖 ${path}，未丢弃原值。`);
        if (path.startsWith('gpu.') && template && !template.useGPU) errors.push(`${label}：普通粒子不支持 GPU 属性 ${path}。`);
        if (value === undefined || (typeof value === 'number' && !Number.isFinite(value))) errors.push(`${label}：${path} 必须为有限值。`);
        if (path === 'age') checkExpression(value, 'Int', `${label}年龄`);
        const original = readTemplatePath(template, path);
        if (typeof original === 'number' && (typeof value !== 'number' || !Number.isFinite(value))) errors.push(`${label}：${path} 需要数值；表达式请使用属性绑定。`);
        if (typeof original === 'boolean' && typeof value !== 'boolean') errors.push(`${label}：${path} 需要布尔值。`);
        if (path === 'render.scalePivot' && !isParticleScalePivot(value)) errors.push(`${label}：未知渲染锚点 ${value}。`);
        if (['particle.velocity', 'render.axis'].includes(path) && !['x', 'y', 'z'].every(axis => Number.isFinite(value?.[axis]))) errors.push(`${label}：${path} 需要有限三维向量。`);
        if (['particle.colorStart', 'particle.colorEnd'].includes(path) && !/^#[0-9a-f]{6}$/i.test(value)) errors.push(`${label}：颜色必须是六位十六进制颜色。`);
      }
      if (template) {
        const effective = respawnTemplate(project, child);
        if (Object.hasOwn(child.overrides, 'curves')) {
          const curves = child.overrides.curves;
          const paths = ['opacity', 'color', 'light', 'size.x', 'size.y', 'rotation.roll', 'rotation.yaw', 'rotation.pitch'];
          if (!paths.every(path => {
            const curve = readTemplatePath(curves, path);
            return curve && typeof curve.enabled === 'boolean' && ['linear', 'bezier'].includes(curve.mode)
              && Array.isArray(curve.keyframes) && curve.keyframes.length >= 2
              && curve.keyframes.every(frame => Number.isFinite(frame.time) && Number.isFinite(frame.value));
          })) errors.push(`${label}：曲线覆盖数据无效。`);
        }
        if (effective.useGPU && (effective.curves?.light?.enabled || ['roll', 'yaw', 'pitch'].some(axis => effective.curves?.rotation?.[axis]?.enabled))) errors.push(`${label}：GPU 模板不支持 CPU 亮度/旋转生命周期曲线，请明确关闭这些曲线后再导出。`);
        const resolver = createGeneratorBindingResolver(project.parameters);
        for (const [path, value] of Object.entries(child.bindings || {})) {
          if (['render.scalePivot', 'render.followMotion'].includes(path) || (!RESPAWN_OVERRIDE_PATHS.has(path) && !['particle.velocity', 'render.axis', 'particle.colorStart', 'particle.colorEnd'].some(p => path.startsWith(`${p}.`)))) errors.push(`${label}：不支持的覆盖绑定 ${path}。`);
          if (value) {
            const type = ['particle.lifeMin', 'particle.lifeMax', 'render.light', 'render.sign'].includes(path) ? 'Int'
              : ['particle.velocity', 'render.axis'].includes(path) ? 'Vec3'
                : ['particle.colorStart', 'particle.colorEnd'].includes(path) ? 'Vector3f'
                  : ['particle.visibleRange', 'render.baseScale.x', 'render.baseScale.y'].includes(path) ? 'Float' : 'Double';
            const binding = resolver.resolve(effective.bindings, path, type);
            if (!['resolved', 'expression'].includes(binding.status)) errors.push(`${label}：${path} 绑定无效或类型不匹配。`);
          }
        }
        for (const path of ['particle.lifeMin', 'particle.lifeMax']) if (!integer(readTemplatePath(effective, path), 1)) errors.push(`${label}：${path} 必须是正 Int。`);
        for (const path of ['gpu.randomSeed', 'gpu.metadataFlags']) if (effective.useGPU && readTemplatePath(effective, path) !== null && !Number.isInteger(readTemplatePath(effective, path))) errors.push(`${label}：${path} 必须是整数。`);
        if (effective.useGPU && (effective.gpu.charge !== null && !Number.isFinite(effective.gpu.charge) || !Number.isFinite(effective.gpu.radius) || effective.gpu.radius < 0)) errors.push(`${label}：GPU charge/radius 必须是有限值，radius 不可为负。`);
        if (effective.useGPU && effective.gpu.signRef && !project.signs.some(s => s.id === effective.gpu.signRef)) errors.push(`${label}：GPU sign 引用已失效。`);
        if (effective.useGPU && effective.gpu.commandMaskRefs.some(ref => !project.commandMasks.some(m => m.id === ref))) errors.push(`${label}：commandMask 引用已失效。`);
      }
    }
    parents = [...new Set(nextParents)];
  }
  return errors;
}

/** GPU 调用只准备数据，不提前应用真实死亡运动状态。 */
export function createRespawnRequests(project, parent, variables, createChild, reason = 'LIFECYCLE') {
  const config = parent.respawnConfig;
  if (!config?.enabled || parent.respawnCount >= config.maxRespawns || reason === 'QUEUE'
    || (reason === 'CALL' && !config.includeManualRemoval)) return [];
  const stage = config.stages[parent.respawnCount];
  if (!stage) return [];
  const preparingGpu = parent.cparticleEnabled;
  const scope = { ...variables, parentRespawnCount: parent.respawnCount, parentSign: parent.sign,
    parentAge: parent.age, parentMaxAge: parent.life, parentPosition: parent.pos, parentVelocity: parent.vel,
    preparingGpu, manualRemoval: !preparingGpu && reason === 'CALL' };
  const requests = [];
  for (const successor of stage.successors) {
    if (successor.parentBackend !== 'any' && (successor.parentBackend === 'gpu') !== preparingGpu) continue;
    if (successor.condition && !respawnExpression(successor.condition, project, scope)) continue;
    const template = respawnTemplate(project, successor);
    if (!template) throw new Error(`死亡重生模板不存在：${successor.templateId}`);
    const position = successor.positionMode === 'death' ? { x: 0, y: 0, z: 0 }
      : Object.fromEntries(['x', 'y', 'z'].map(axis => [axis, Number(respawnExpression(successor.position[axis], project, scope))]));
    const inheritVelocity = Number(respawnExpression(successor.inheritVelocity, project, scope));
    if (![...Object.values(position), inheritVelocity].every(Number.isFinite)) throw new Error('死亡重生位置与速度继承倍率必须有限。');
    const child = createChild(template, scope);
    child.age = Number(respawnExpression(successor.overrides.age ?? 0, project, scope));
    child.respawnCount = parent.respawnCount + 1;
    child.respawnConfig = config;
    child.sourceId = parent.sourceId;
    const request = { particle: child, position, relativeToDeath: successor.positionMode !== 'absolute', inheritVelocity };
    // 下一层 GPU context 使用出生参考，不能预先叠加死亡速度继承。
    child.pos = Object.fromEntries(['x', 'y', 'z'].map(axis => [axis, position[axis] + (request.relativeToDeath ? parent.pos[axis] : 0)]));
    requests.push(request);
  }
  return requests;
}

export function prepareGpuRespawns(project, root, variables, createChild) {
  if (!root.cparticleEnabled || !root.respawnConfig?.enabled) return;
  const queue = [root];
  let count = 0;
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const parent = queue[cursor];
    parent.preparedRespawns = createRespawnRequests(project, parent, variables, createChild);
    count += parent.preparedRespawns.length;
    if (count > root.respawnConfig.maxPreparedParticles) throw new Error('GPU 重生树超过 maxPreparedParticles，整条出生链已拒绝。');
    for (const request of parent.preparedRespawns) if (request.particle.cparticleEnabled) queue.push(request.particle);
  }
  root.preparedCount = count;
  // GPU slots only; CPU leaves are materialized after asynchronous readback.
  for (let index = queue.length - 1; index >= 0; index--) {
    queue[index].reservedGpuCount = queue[index].preparedRespawns.reduce((sum, request) =>
      sum + (request.particle.cparticleEnabled ? 1 + (request.particle.reservedGpuCount || 0) : 0), 0);
  }
}

export function activateRespawnRequest(request, parent) {
  const child = request.particle;
  child.pos = Object.fromEntries(['x', 'y', 'z'].map(axis => [axis, request.position[axis] + (request.relativeToDeath ? parent.pos[axis] : 0)]));
  child.vel = Object.fromEntries(['x', 'y', 'z'].map(axis => [axis, child.vel[axis] + parent.vel[axis] * request.inheritVelocity]));
  child.prev = { ...child.pos };
  child.spawnPos = { ...child.pos };
  return child;
}
export const DEATH_RESPAWN_NOTES = [
  'CPU 父粒子在死亡时求值；GPU 在根粒子出生时预展开有限后继树，每个可继续重生的节点只求值一次。CPU 子粒子是预展开边界。',
  '根粒子 respawnCount=0；阶段下标对应父代数，同阶段所有后继同时生成且代数均加 1。阶段不足、无匹配或达到上限时结束。',
  'GPU 配置中的 parentPosition、parentVelocity、parentAge 仅为出生参考；manualRemoval 固定为 false。死亡位置偏移和速度继承在死亡时应用。',
  '模板 ID 仅用于 TOOL 引用；运行时来源可用 parentSign 判断。不会分配或覆盖 sign，也不会按模板对象身份比较。',
  'GPU 预留后继计入全局容量，多代和分支增加出生计算及内存开销。4096 是单根后继总数限制，不是每帧死亡事件上限。',
  '已提交 GPU 链不随模板后续修改变化。GPU→CPU 通过异步死亡快照生成，有延迟且开销更大。',
  'GPU 预提交生命解除 DYNAMIC 源绑定，纹理和初始光照在准备时解析，不在死亡时重新查询环境。',
  '浏览器仅近似预览，不代表实际 CParticle compute、碰撞、性能或 Iris 渲染结果。QUEUE 清理不触发重生。'
];
