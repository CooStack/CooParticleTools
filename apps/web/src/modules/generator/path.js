import { add, sub, mul, len, dot, cross, normalize, cubicBezierPoint, splitCubicAtHalf } from '../pointsbuilder/geometry.js';
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { createGeneratorBindingResolver } from './bindings.js';
import { respawnTemplate } from './death-respawn.js';

const copy = (value) => JSON.parse(JSON.stringify(value));
const zero = () => ({ x: 0, y: 0, z: 0 });
const point = (x, y, z, incoming = zero(), outgoing = zero()) => ({
  position: { x, y, z }, inHandle: incoming, outHandle: outgoing, handleMode: 'free'
});

export function createParticlePath() {
  return {
    enabled: false, segmentType: 'LINEAR', closed: false,
    selector: { type: 'All', signRef: '', commandMaskRefs: [] },
    playMode: 'ONCE', progressMode: 'ARC_LENGTH', endMode: 'HOLD', playPeriodTicks: 40,
    offsetRadius: 0, phaseRadians: 0, angularVelocityRadiansPerTick: 0,
    offsetMode: 'NONE', faceMotion: false, forwardAxis: 'MODEL_POSITIVE_X',
    customForwardAxis: { x: 1, y: 0, z: 0 }, binding: null,
    points: [point(0, 0, 0, zero(), { x: 1, y: 0, z: 0 }), point(3, 0, 0, { x: -1, y: 0, z: 0 })],
    mutedCommandIds: []
  };
}

export function normalizeParticlePath(raw) {
  const defaults = createParticlePath();
  if (!raw || typeof raw !== 'object') return defaults;
  return {
    ...defaults, ...copy(raw),
    enabled: raw.enabled === true,
    selector: { ...defaults.selector, ...(raw.selector || {}) },
    points: Array.isArray(raw.points) ? raw.points.map((p) => ({
      ...p, inHandle: p.inHandle || zero(), outHandle: p.outHandle || zero(),
      handleMode: ['free', 'aligned', 'mirrored'].includes(p.handleMode) ? p.handleMode : 'free'
    })) : defaults.points,
    mutedCommandIds: Array.isArray(raw.mutedCommandIds) ? [...new Set(raw.mutedCommandIds.map(String))] : []
  };
}

export function insertPathAnchor(path, index) {
  const next = copy(path);
  if (next.points.length >= 16 || !next.points[index]) return next;
  const a = next.points[index], b = next.points[(index + 1) % next.points.length];
  let added;
  if (index === next.points.length - 1 && !path.closed) {
    const direction = sub(a.position, next.points[index - 1].position);
    const tangent = mul(len(direction) > 1e-9 ? normalize(direction) : { x: 1, y: 0, z: 0 }, 1 / 3);
    if (len(a.outHandle) < 1e-9) a.outHandle = tangent;
    added = point(...['x', 'y', 'z'].map((axis) => a.position[axis] + tangent[axis] * 3), mul(tangent, -1), tangent);
  } else if (path.segmentType === 'BEZIER') {
    const { left, right } = splitCubicAtHalf(a.position, add(a.position, a.outHandle), add(b.position, b.inHandle), b.position);
    a.outHandle = sub(left[1], left[0]);
    b.inHandle = sub(right[2], right[3]);
    if (a.handleMode === 'mirrored') a.handleMode = 'aligned';
    if (b.handleMode === 'mirrored') b.handleMode = 'aligned';
    added = { position: left[3], inHandle: sub(left[2], left[3]), outHandle: sub(right[1], right[0]), handleMode: 'mirrored' };
  } else {
    const middle = mul(add(a.position, b.position), 0.5), tangent = mul(sub(b.position, a.position), 1 / 6);
    added = { position: middle, inHandle: mul(tangent, -1), outHandle: tangent, handleMode: 'mirrored' };
  }
  next.points.splice(index + 1, 0, added);
  return next;
}

export function remapPathPointBindings(bindings, oldIndices) {
  return Object.fromEntries(Object.entries(bindings || {}).flatMap(([key, value]) => {
    const match = /^path\.points\.(\d+)\.(.+)$/.exec(key);
    if (!match) return [[key, value]];
    const index = oldIndices.indexOf(Number(match[1]));
    return index < 0 ? [] : [[`path.points.${index}.${match[2]}`, value]];
  }));
}

export function validateParticlePath(path) {
  const errors = [];
  if (path?.selector && !['All', 'SignEquals', 'CommandMask'].includes(path.selector.type)) {
    errors.push('路径作用范围必须为所有粒子、指定 Sign 或 commandMask');
  }
  if (path?.selector?.type === 'SignEquals' && !path.selector.signRef && Object.hasOwn(path.selector, 'sign') && (!Number.isInteger(path.selector.sign)
    || path.selector.sign < -2147483648 || path.selector.sign > 2147483647)) {
    errors.push('路径 Sign 必须为 32 位整数');
  }
  // 编辑器限制低于网络上限，保证默认采样表能装入 API 的 8192-float 槽位。
  if (!Array.isArray(path?.points) || path.points.length < 2 || path.points.length > 16) {
    return ['路径需要 2–16 个锚点'];
  }
  for (const [index, p] of path.points.entries()) {
    for (const key of ['position', 'inHandle', 'outHandle']) {
      if (!['x', 'y', 'z'].every((axis) => typeof p?.[key]?.[axis] === 'number' && Number.isFinite(p[key][axis]) && Number.isFinite(Math.fround(p[key][axis])))) {
        errors.push(`锚点 ${index + 1} 的 ${key} 必须为有限数值`);
      }
    }
  }
  for (const [key, allowed] of Object.entries({
    segmentType: ['BEZIER', 'LINEAR'], playMode: ['ONCE', 'LOOP', 'PING_PONG'],
    progressMode: ['ARC_LENGTH', 'PARAMETER'], endMode: ['HOLD', 'DISAPPEAR'],
    offsetMode: ['NONE', 'BIRTH_POSITION', 'BIRTH_FRAME'],
    forwardAxis: ['MODEL_POSITIVE_X', 'MODEL_POSITIVE_Y', 'MODEL_POSITIVE_Z', 'MODEL_NEGATIVE_X', 'MODEL_NEGATIVE_Y', 'MODEL_NEGATIVE_Z', 'CUSTOM']
  })) if (!allowed.includes(path[key])) errors.push(`不支持的路径 ${key}: ${path[key]}`);
  for (const key of ['playPeriodTicks', 'offsetRadius', 'phaseRadians', 'angularVelocityRadiansPerTick']) {
    if (!Number.isFinite(path[key]) || !Number.isFinite(Math.fround(path[key]))) errors.push(`${key} 必须为有限 Float 范围数值`);
  }
  const finiteVector = (p) => ['x', 'y', 'z'].every((a) => Number.isFinite(p?.[a]) && Number.isFinite(Math.fround(p[a])));
  if (!finiteVector(path.customForwardAxis)) errors.push('自定义前向轴必须为有限 XYZ');
  if (path.binding && (!finiteVector(path.binding.rotation) || !finiteVector(path.binding.scale)
    || ['x', 'y', 'z'].some((a) => path.binding.scale[a] <= 1e-9))) {
    errors.push('绑定需要有限 XYZ 旋转与正缩放；反射、剪切或零缩放不属于编辑器绑定格式');
  }
  if (typeof path.closed !== 'boolean' || typeof path.faceMotion !== 'boolean') errors.push('闭合和朝向接管必须为布尔值');
  return errors;
}

export function pathPositionAt(path, parameter) {
  const segments = path.points.length - (path.closed ? 0 : 1);
  const scaled = Math.max(0, Math.min(1, parameter)) * segments;
  const index = Math.min(segments - 1, Math.floor(scaled));
  const t = scaled - index;
  const a = path.points[index], b = path.points[(index + 1) % path.points.length];
  return path.segmentType === 'LINEAR'
    ? add(a.position, mul(sub(b.position, a.position), t))
    : cubicBezierPoint(t, a.position, add(a.position, a.outHandle), add(b.position, b.inHandle), b.position);
}

export function linearizeParticlePath(path) {
  const count = 16;
  return { ...copy(path), segmentType: 'LINEAR', approximation: '16 个均匀参数采样点构成的折线近似',
    points: Array.from({ length: count }, (_, i) => ({
      position: pathPositionAt(path, i / (path.closed ? count : count - 1)),
      inHandle: zero(), outHandle: zero(), handleMode: 'free'
    })) };
}

export function pathBackendErrors(path, useGPU) {
  if (!useGPU) return path.selector?.type === 'CommandMask' ? ['commandMask 路径仅支持 GPU 粒子'] : [];
  const errors = [];
  if (path.faceMotion && path.forwardAxis === 'CUSTOM') errors.push('GPU 朝向跟随仅支持六个坐标轴；自定义前向轴仅支持传统 CPU 粒子');
  return errors;
}

export function buildPathSampler(path) {
  const errors = validateParticlePath(path);
  if (errors.length) throw new Error(errors.join('\n'));
  // 复用已有三次曲线求值；采样表和参考帧严格适配本地 CParticlePathDefinition/CPU evaluator。
  const steps = (path.points.length - (path.closed ? 0 : 1)) * Math.max(8, Math.min(64, path.points.length * 2));
  const count = steps + (path.closed ? 0 : 1);
  const positions = Array.from({ length: count }, (_, i) => pathPositionAt(path, i / steps));
  // Definition 使用 Minecraft Vec3.normalize；它会把长度小于 1e-4 的向量归零。
  const unit = (v) => len(v) >= 1e-4 ? normalize(v, zero()) : zero();
  const tangents = positions.map((_, i) => unit(sub(
    positions[i === count - 1 ? (path.closed ? 0 : i) : i + 1],
    positions[i === 0 ? (path.closed ? count - 1 : 0) : i - 1]
  )));
  for (const indices of [Array.from({ length: count }, (_, i) => i), Array.from({ length: count }, (_, i) => count - i - 1)]) {
    let latest = zero();
    for (const i of indices) { if (len(tangents[i]) > 1e-9) latest = tangents[i]; else tangents[i] = latest; }
  }
  const candidate = (t) => {
    const a = [Math.abs(t.x), Math.abs(t.y), Math.abs(t.z)];
    const axis = a[0] <= a[1] && a[0] <= a[2] ? { x: 1, y: 0, z: 0 }
      : a[1] <= a[2] ? { x: 0, y: 1, z: 0 } : { x: 0, y: 0, z: 1 };
    return unit(sub(axis, mul(t, dot(axis, t))));
  };
  let latest = zero();
  const frames = tangents.map((tangent) => {
    if (len(tangent) <= 1e-9) return { tangent, normal: zero(), binormal: zero() };
    if (len(latest) <= 1e-9) latest = candidate(tangent);
    const projected = sub(latest, mul(tangent, dot(latest, tangent)));
    const normal = len(projected) > 1e-9 ? unit(projected) : candidate(tangent);
    latest = normal;
    return { tangent: fvec(tangent), normal: fvec(normal), binormal: fvec(unit(cross(tangent, normal))) };
  });
  const distances = [0];
  for (let i = 1; i < count; i++) distances.push(distances[i - 1] + len(sub(positions[i], positions[i - 1])));
  const total = Math.fround(distances[count - 1] + (path.closed ? len(sub(positions[0], positions[count - 1])) : 0));
  for (let i = 0; i < count; i++) distances[i] = Math.fround(distances[i]);
  const geometry = { ...path, points: path.points.map((p) => ({
    ...p, position: fvec(p.position), inHandle: fvec(p.inHandle), outHandle: fvec(p.outHandle)
  })) };
  const parameter = (progress) => {
    const tau = clamp01(progress);
    if (path.progressMode === 'PARAMETER' || total <= 1e-9) return tau;
    const target = tau * total;
    let low = 0, high = count - 1;
    while (high - low > 1) {
      const mid = (low + high) >> 1;
      if (distances[mid] <= target) low = mid;
      else high = mid;
    }
    const span = distances[high] - distances[low];
    return (low + clamp01(span > 1e-12 ? (target - distances[low]) / span : 0)) / steps;
  };
  const sampler = (progress) => pathPositionAt(geometry, parameter(progress));
  sampler.frame = (progress) => {
    const scaled = parameter(progress) * steps;
    const i = Math.min(count - 1, Math.floor(scaled));
    const next = path.closed ? (i + 1) % count : Math.min(i + 1, count - 1);
    return frames[scaled - i > 0.5 ? next : i];
  };
  return sampler;
}

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const fvec = (v) => ({ x: Math.fround(v.x), y: Math.fround(v.y), z: Math.fround(v.z) });
const vector = (v) => new Vector3(v.x, v.y, v.z);
const plain = (v) => ({ x: v.x, y: v.y, z: v.z });
function wrapPathProgress(raw, mode) {
  const fraction = raw - Math.floor(raw);
  return mode === 'ONCE' ? clamp01(raw) : mode === 'LOOP' ? fraction : fraction <= 0.5 ? fraction * 2 : 2 - fraction * 2;
}

export function pathBinding(path) {
  if (!path.binding) return { quaternion: new Quaternion(), scale: new Vector3(1, 1, 1) };
  const r = path.binding.rotation, s = path.binding.scale;
  const quaternion = new Quaternion().setFromEuler(new Euler(r.x * Math.PI / 180, r.y * Math.PI / 180, r.z * Math.PI / 180, 'XYZ'));
  const matrix = new Matrix4().compose(new Vector3(), quaternion, vector(s));
  const e = matrix.elements;
  // 当前 API 从矩阵行长度提取缩放，而非通常的列长度；必须与生成的 R*S 矩阵一致。
  const scale = new Vector3(Math.hypot(e[0], e[4], e[8]), Math.hypot(e[1], e[5], e[9]), Math.hypot(e[2], e[6], e[10]));
  return { quaternion, scale };
}

export function transformPathPosition(path, position, inverse = false) {
  if (!path.binding) return { ...position };
  const { quaternion, scale } = pathBinding(path);
  const v = vector(position);
  return plain(inverse ? v.applyQuaternion(quaternion.conjugate()).divide(scale) : v.multiply(scale).applyQuaternion(quaternion));
}

export function evaluateParticlePath(path, ageAfterStep, lifetime, sampler = buildPathSampler(path), birth = { position: zero(), age: 0 }) {
  const cycle = path.playPeriodTicks > 0 ? path.playPeriodTicks : lifetime;
  const progressAt = (age) => wrapPathProgress(cycle > 0 ? age / cycle : 0, path.playMode);
  const progress = progressAt(ageAfterStep);
  const orbitAt = (age) => {
    const tau = progressAt(age), frame = sampler.frame(tau);
    const angle = path.phaseRadians + path.angularVelocityRadiansPerTick * age;
    return add(sampler(tau), add(mul(frame.normal, Math.cos(angle) * Math.max(0, path.offsetRadius)),
      mul(frame.binormal, Math.sin(angle) * Math.max(0, path.offsetRadius))));
  };
  let offset = zero();
  if (path.offsetMode !== 'NONE') {
    offset = sub(transformPathPosition(path, birth.position, true), orbitAt(birth.age));
    if (path.offsetMode === 'BIRTH_FRAME') {
      const f = sampler.frame(progressAt(birth.age));
      offset = { x: dot(offset, f.normal), y: dot(offset, f.binormal), z: dot(offset, f.tangent) };
    }
  }
  const localAt = (age) => {
    const base = orbitAt(age);
    if (path.offsetMode === 'BIRTH_FRAME') {
      const f = sampler.frame(progressAt(age)), spin = path.angularVelocityRadiansPerTick * (age - birth.age);
      return add(base, add(add(mul(f.normal, offset.x * Math.cos(spin) - offset.y * Math.sin(spin)),
        mul(f.binormal, offset.x * Math.sin(spin) + offset.y * Math.cos(spin))), mul(f.tangent, offset.z)));
    }
    return add(base, offset);
  };
  const delta = Math.abs(progressAt(ageAfterStep + 1) - progressAt(ageAfterStep - 1)) <= 1e-9 ? zero()
    : transformPathPosition(path, sub(localAt(ageAfterStep + 1), localAt(ageAfterStep - 1)));
  const direction = len(delta) > 1e-9 ? normalize(delta, zero()) : zero();
  let rotation = null;
  if (path.faceMotion && len(direction) > 1e-6) {
    const axis = path.forwardAxis;
    const forward = axis === 'CUSTOM' ? vector(path.customForwardAxis) : new Vector3(
      axis.endsWith('_X') ? 1 : 0, axis.endsWith('_Y') ? 1 : 0, axis.endsWith('_Z') ? 1 : 0
    ).multiplyScalar(axis.includes('NEGATIVE') ? -1 : 1);
    if (forward.lengthSq() <= 1e-12) forward.set(1, 0, 0);
    forward.normalize();
    const target = vector(direction);
    const rotationQuaternion = new Quaternion();
    if (forward.dot(target) < -1 + 1e-6) {
      let axis = new Vector3(forward.y, -forward.x, 0);
      if (axis.lengthSq() === 0) axis = new Vector3(0, forward.z, -forward.y);
      axis.normalize();
      rotationQuaternion.set(axis.x, axis.y, axis.z, 0);
    } else rotationQuaternion.setFromUnitVectors(forward, target);
    const euler = new Euler().setFromQuaternion(rotationQuaternion, 'XYZ');
    rotation = { pitch: euler.x * 180 / Math.PI, yaw: euler.y * 180 / Math.PI, roll: euler.z * 180 / Math.PI };
  }
  return {
    position: transformPathPosition(path, localAt(ageAfterStep)), progress, direction, rotation,
    wrapped: path.playMode === 'LOOP' && progressAt(ageAfterStep - 1) > progress,
    disappear: path.playMode === 'ONCE' && progress >= 1 && path.endMode === 'DISAPPEAR'
  };
}

export function movePathPoint(path, index, part, value) {
  const next = copy(path);
  const p = next.points[index];
  p[part] = { ...value };
  if (part !== 'position' && p.handleMode !== 'free') {
    const other = part === 'inHandle' ? 'outHandle' : 'inHandle';
    const length = len(value);
    p[other] = length > 1e-12
      ? mul(value, -(p.handleMode === 'mirrored' ? 1 : len(p[other]) / length))
      : p.handleMode === 'mirrored' ? zero() : p[other];
  }
  return next;
}

export function movePathPoints(path, indices, delta) {
  const next = copy(path);
  for (const index of new Set(indices)) {
    if (next.points[index]) next.points[index].position = add(next.points[index].position, delta);
  }
  return next;
}

export function gpuSign(project, card) {
  return Number(project.signs?.find((s) => s.id === card.gpu?.signRef)?.value || 0);
}

export function pathSignValue(project, path) {
  const selector = path?.selector || {};
  if (selector.signRef) return project.signs?.find(item => item.id === selector.signRef)?.value;
  return selector.sign;
}

export function pathCommandMask(project, refs = []) {
  return (Array.isArray(refs) ? refs : []).reduce((mask, id) => mask | Number(project.commandMasks?.find(item => item.id === id)?.value || 0), 0);
}

export function validatePathSelector(project, path) {
  const selector = path?.selector;
  if (selector?.type === 'SignEquals') {
    const value = pathSignValue(project, path);
    if (!Number.isInteger(value) || value < -2147483648 || value > 2147483647) return ['路径需要选择有效的 Sign 逻辑标签'];
  }
  if (selector?.type === 'CommandMask') {
    if (!Array.isArray(selector.commandMaskRefs) || !selector.commandMaskRefs.length) return ['路径需要选择至少一个 commandMask 类别'];
    if (selector.commandMaskRefs.some(id => !project.commandMasks?.some(mask => mask.id === id))) return ['路径引用的 commandMask 类别已失效'];
  }
  return [];
}

export function pathMatchesParticle(project, path, particle) {
  const selector = path?.selector;
  if (!selector || selector.type === 'All') return true;
  if (selector.type === 'SignEquals') {
    const sign = pathSignValue(project, path);
    return Number.isInteger(sign) && particle.sign === sign;
  }
  if (selector.type === 'CommandMask') return (particle.commandMask & pathCommandMask(project, selector.commandMaskRefs)) !== 0;
  return false;
}

export function matchingParticlePaths(project, cards, particle) {
  return cards.filter(card => card.enabled !== false && card.path?.enabled
    && Boolean(card.useGPU) === Boolean(particle.cparticleEnabled) && pathMatchesParticle(project, card.path, particle));
}

// 后继模板也属于运行时粒子集合，不能只枚举开启出生的卡片。
export function gpuParticleTemplates(project) {
  const children = project.deathRespawn?.enabled
    ? (project.deathRespawn.stages || []).flatMap(stage => (stage.successors || [])
      .map(successor => respawnTemplate(project, successor)).filter(Boolean)) : [];
  return [...(project.emitters || []).filter(card => card.enabled !== false), ...children].filter(card => card.useGPU);
}

export function forceMatchesEmitter(project, command, card) {
  const s = command.selector || {};
  const sign = gpuSign(project, card);
  if (s.type === 'SignEquals') return sign === Number(project.signs?.find((v) => v.id === s.signRef)?.value || 0);
  if (s.type === 'SignMask') return (sign & Number(s.signMask)) === (Number(project.signs?.find((v) => v.id === s.signRef)?.value || 0) & Number(s.signMask));
  if (s.type === 'CommandMask') {
    const mask = (refs) => (refs || []).reduce((value, id) => value | Number(project.commandMasks?.find((m) => m.id === id)?.value || 0), 0);
    return (mask(card.gpu?.commandMaskRefs) & mask(s.commandMaskRefs)) !== 0;
  }
  // 运行时 Source 无法由编辑器序号推断，保守视为可能匹配，并由导出校验阻止。
  return true;
}

export function pathConflicts(project, card) {
  if (card.useGPU) return (project.forceCommands || [])
    .filter((c) => c.enabled !== false && (!card.path?.selector || card.path.selector.type === 'All'
      || card.path.selector.type === 'CommandMask'
      || gpuForceMayMatchSign(project, c, pathSignValue(project, card.path))))
    .map((c) => ({ id: c.id, label: c.label || c.name || c.force?.type || c.id }));
  return (project.commandQueues || []).flatMap((q) => (
    !q.signs?.length || !card.path?.selector || card.path.selector.type === 'All' || q.signs.includes(pathSignValue(project, card.path))
      ? (q.commands || []).filter((c) => c.enabled !== false).map((c) => ({ id: c.id, label: `${q.name} / ${c.label || c.type}` }))
      : []
  ));
}

function gpuForceMayMatchSign(project, command, sign) {
  const selector = command.selector || {};
  const value = Number(project.signs?.find(item => item.id === selector.signRef)?.value || 0);
  if (selector.type === 'SignEquals') return sign === value;
  if (selector.type === 'SignMask') return (sign & Number(selector.signMask)) === (value & Number(selector.signMask));
  return true;
}

export function scopedGpuForceSigns(project, command) {
  const paths = (project.emitters || []).filter(card => card.enabled !== false && card.useGPU && commandMuted(card, command.id));
  if (!paths.length) return null;
  if (paths.some(card => !card.path?.selector || card.path.selector.type === 'All')) return [];
  return [...new Set(gpuParticleTemplates(project).filter(card => forceMatchesEmitter(project, command, card)
    && !paths.some(owner => pathMatchesParticle(project, owner.path, { sign: gpuSign(project, card), commandMask: pathCommandMask(project, card.gpu?.commandMaskRefs) }))).map(card => gpuSign(project, card)))];
}

export function commandMuted(card, id) {
  return card.path?.mutedCommandIds?.includes(id) === true;
}

export function pathCommandScopes(project, id) {
  const candidate = {
    ...project,
    commandQueues: (project.commandQueues || []).map((q) => ({ ...q,
      commands: q.commands.map((c) => c.id === id ? { ...c, enabled: true } : c) })),
    forceCommands: (project.forceCommands || []).map((c) => c.id === id ? { ...c, enabled: true } : c)
  };
  return (project.emitters || []).filter((card) => card.enabled !== false && card.path?.enabled
    && pathConflicts(candidate, card).some((c) => c.id === id));
}

export function enableParticlePath(project, card) {
  const path = normalizeParticlePath(card.path);
  path.enabled = true;
  path.mutedCommandIds = [...new Set([...path.mutedCommandIds, ...pathConflicts(project, card).map((c) => c.id)])];
  return path;
}

export function collectPathErrors(project) {
  const errors = [];
  const resolver = createGeneratorBindingResolver(project.parameters);
  const active = (project.emitters || []).filter((c) => c.enabled !== false && c.path?.enabled);
  for (const card of (project.emitters || []).filter(card => card.enabled !== false && !card.path?.enabled && card.path?.mutedCommandIds?.length)) {
    errors.push(...validatePathSelector(project, card.path).map(message => `${card.name}: ${message}`));
    errors.push(...pathBackendErrors(card.path, card.useGPU).map(message => `${card.name}: ${message}`));
  }
  for (const card of active) {
    errors.push(...validateParticlePath(card.path).map((message) => `${card.name}: ${message}`));
    errors.push(...validatePathSelector(project, card.path).map((message) => `${card.name}: ${message}`));
    errors.push(...pathBackendErrors(card.path, card.useGPU).map((message) => `${card.name}: ${message}`));
    for (const key of Object.keys(card.bindings || {}).filter(key => key.startsWith('path.'))) {
      const pointField = /^path\.points\.(\d+)\.(position|inHandle|outHandle)(?:\.([xyz]))?$/.exec(key);
      const scalarField = /^path\.(playPeriodTicks|offsetRadius|phaseRadians|angularVelocityRadiansPerTick)$/.test(key);
      if ((!pointField && !scalarField) || (pointField && !card.path.points[Number(pointField[1])])) {
        errors.push(`${card.name}: 不支持的路径变量字段 ${key}`);
        continue;
      }
      const binding = resolver.resolve(card.bindings, key, pointField && !pointField[3] ? 'Vec3' : 'Double');
      if (!['resolved', 'expression'].includes(binding.status)) errors.push(`${card.name}: ${key} 变量无效：${binding.message || binding.name}`);
    }
    const conflicts = pathConflicts(project, card).filter((c) => !commandMuted(card, c.id));
    if (conflicts.length) errors.push(`${card.name}: 路径与 ${conflicts.map((c) => c.label).join('、')} 冲突，请确认停用作用于路径目标粒子的命令`);
  }
  if (active.length || (project.emitters || []).some((c) => c.path?.mutedCommandIds?.length)) {
    for (const item of [...(project.parameters?.variables || []), ...(project.parameters?.constants || [])]) {
      if (/^particlePath(?:Geometry|Slot|Built)?\d+$/.test(item.name)) errors.push(`参数 ${item.name} 与路径生成成员重名，请重命名`);
    }
  }
  const scopedGpu = (project.emitters || []).some((c) => c.enabled !== false && c.useGPU && (c.path?.enabled || c.path?.mutedCommandIds?.length));
  if (scopedGpu) {
    const cards = gpuParticleTemplates(project);
    if (cards.some((c) => Object.keys(c.bindings || {}).some((key) => /sign|commandMask/.test(key)))) {
      errors.push('动态 sign / commandMask 绑定可能导致粒子作用范围重叠，请先解除绑定再启用 GPU 路径');
    }
    if ((project.forceCommands || []).some((c) => c.enabled !== false && /^Source/.test(c.selector?.type))) {
      errors.push('Source ID 在运行时分配。使用 GPU 路径前，请停用采用 Source 选择器的命令');
    }
    const commands = (project.forceCommands || []).filter(c => c.enabled !== false);
    for (const command of commands) {
      const signs = scopedGpuForceSigns(project, command);
      if (signs?.some(sign => {
        const paths = project.emitters.filter(owner => owner.enabled !== false && owner.useGPU && commandMuted(owner, command.id));
        const matches = cards.filter(card => gpuSign(project, card) === sign).map(card => forceMatchesEmitter(project, command, card)
          && !paths.some(owner => pathMatchesParticle(project, owner.path, { sign, commandMask: pathCommandMask(project, card.gpu?.commandMaskRefs) })));
        return matches.some(Boolean) && matches.some(value => !value);
      })) errors.push('GPU 路径停用范围中的相同 Sign 使用了不同 CommandMask，请为这些粒子设置不同 Sign');
    }
    const submissions = active.filter(c => c.useGPU).length + commands
      .reduce((count, command) => count + (scopedGpuForceSigns(project, command)?.length ?? 1), 0);
    if (submissions > 125) errors.push('路径与分范围 GPU Command 超过 125 条；需为 API 内建物理预留 3 个槽位');
  }
  return errors;
}

export function pathWarnings(project) {
  return (project.emitters || []).filter((c) => c.path?.enabled).flatMap((card) => [
    `${card.name}: 路径接管粒子位置，初速度、重力和碰撞不参与路径运动；原配置保留`,
    ...(card.path.closed && card.path.progressMode === 'ARC_LENGTH'
      ? [`${card.name}: 当前 API 的闭合弧长表在最后采样点截断；参数均匀模式可完整经过接缝`] : []),
    ...(card.path.selector?.type === 'SignEquals' ? [`${card.name}: 路径仅作用于 Sign = ${pathSignValue(project, card.path)} 的${card.useGPU ? 'GPU' : 'CPU'}粒子，包含死亡重生后继`] : []),
    ...(card.path.selector?.type === 'CommandMask' ? [`${card.name}: 路径按选中的 commandMask 类别匹配 GPU 粒子，包含死亡重生后继`] : [])
  ]);
}

export function createPathPresets() {
  const make = (id, name, points, closed = false, description = '') => ({
    id, name, description, builtin: true,
    path: { ...createParticlePath(), points, closed, segmentType: id === 'line' ? 'LINEAR' : 'BEZIER' }
  });
  const k = 0.5522847498307936 * 2;
  const ring = [
    point(2, 0, 0, { x: 0, y: 0, z: -k }, { x: 0, y: 0, z: k }),
    point(0, 0, 2, { x: k, y: 0, z: 0 }, { x: -k, y: 0, z: 0 }),
    point(-2, 0, 0, { x: 0, y: 0, z: k }, { x: 0, y: 0, z: -k }),
    point(0, 0, -2, { x: -k, y: 0, z: 0 }, { x: k, y: 0, z: 0 })
  ];
  const helix = Array.from({ length: 9 }, (_, i) => {
    const angle = i * Math.PI / 2;
    const handle = { x: -Math.sin(angle) * k, y: 0.5 / 3, z: Math.cos(angle) * k };
    return point(2 * Math.cos(angle), i * 0.5, 2 * Math.sin(angle), mul(handle, -1), handle);
  });
  const presets = [
    make('line', '直线', createParticlePath().points),
    make('arch', '拱形', [point(-2, 0, 0, zero(), { x: 0, y: 3, z: 0 }), point(2, 0, 0, { x: 0, y: 3, z: 0 })]),
    make('s', 'S 形', [point(-2, 0, 0, zero(), { x: 0, y: 3, z: 0 }), point(2, 0, 0, { x: 0, y: -3, z: 0 })]),
    make('ring', '圆环', ring, true, '四段三次 Bezier 近似圆'),
    make('helix', '螺旋', helix, false, '八段三次 Bezier 近似两圈螺旋')
  ];
  const variant = (id, name, base, patch, description) => ({ ...copy(base), id, name, description, path: { ...copy(base.path), ...patch } });
  presets.push(
    variant('orbit', '沿程环绕', presets[0], { offsetRadius: 0.7, angularVelocityRadiansPerTick: Math.PI / 10 }, '沿直线中心以 0.7 半径环绕；角速度单位 rad/Tick'),
    variant('birth-position', '出生偏移', presets[2], { offsetMode: 'BIRTH_POSITION' }, '保留每粒子出生位置与路径初始位置的固定偏移'),
    variant('birth-frame', '出生帧旋绕', presets[1], { offsetMode: 'BIRTH_FRAME', angularVelocityRadiansPerTick: Math.PI / 20 }, '出生偏移随路径横截面参考帧旋转；半径来自真实出生分布')
  );
  return presets;
}

export function exportPathPresets(presets) {
  return JSON.stringify({ format: 'coo-particle-path-presets', version: 1, presets: presets.map(({ name, description, path }) => ({
    name, description, path: { ...copy(path), enabled: false, mutedCommandIds: [] }
  })) }, null, 2);
}

export function importPathPresets(text) {
  const data = JSON.parse(text);
  if (data?.format !== 'coo-particle-path-presets' || data.version !== 1 || !Array.isArray(data.presets) || data.presets.length > 100) {
    throw new Error('不是有效的路径预设集（最多 100 项）');
  }
  return data.presets.map((preset, index) => {
    const path = normalizeParticlePath(preset.path);
    const errors = validateParticlePath(path);
    if (errors.length) throw new Error(errors.join('\n'));
    return { id: `custom_${Date.now()}_${index}`, name: String(preset.name || '自定义路径').slice(0, 80),
      description: String(preset.description || '').slice(0, 200), path: { ...path, enabled: false, mutedCommandIds: [] } };
  });
}
