import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { tickDouble } from '../tick-actions.ts';

const minScale = 0.000001;
const maxScale = 1000000;
const limitScale = value => Math.min(maxScale, Math.max(minScale, value));
const radians = degrees => (degrees % 360) * Math.PI / 180;
const baseMembers = new Set([
  'pos', 'world', 'tick', 'maxTick', 'delay', 'uuid', 'canceled', 'playing', 'trackingRange', 'space',
  'emitterRotation', 'particleRotation', 'scale', 'airDensity', 'gravity', 'mass', 'wind',
  'enableInterpolator', 'emittersInterpolator', 'emitterVelocity'
]);

export function isSharedGpuBaseMember(name) {
  return baseMembers.has(name);
}

export function normalizeSharedGpuSpace(raw) {
  const vector = value => Object.fromEntries(['x', 'y', 'z'].map(axis => {
    const n = Number(value?.[axis]);
    return [axis, Number.isFinite(n) ? n : 0];
  }));
  return {
    enabled: raw?.enabled === true,
    translation: vector(raw?.translation),
    rotation: vector(raw?.rotation),
    scale: limitScale(Number(raw?.scale) || 1)
  };
}

export function effectiveGeneratorProject(project) {
  if (!project?.sharedGpuSpace?.enabled || !Array.isArray(project.emitters) || project.emitters.every(card => card.useGPU)) return project;
  return { ...project, emitters: project.emitters.map(card => card.useGPU ? card : { ...card, useGPU: true }) };
}

export function sharedGpuSpaceErrors(project) {
  if (!project?.sharedGpuSpace?.enabled) return [];
  const errors = [];
  if (project.deathRespawn?.enabled) errors.push('共享空间 GPU 不支持死亡后继；请停用死亡事件或切回常规模式。');
  if (project.commandQueues?.some(queue => queue.commands.some(command => command.enabled !== false))) {
    errors.push('共享空间 GPU 不执行 CPU 处理力；请停用 CPU 命令或改用 GPU 力场。');
  }
  for (const parameter of [...(project.parameters?.variables ?? []), ...(project.parameters?.constants ?? [])]) {
    if (isSharedGpuBaseMember(parameter.name)) errors.push(`参数 ${parameter.name} 与共享空间 GPU 基类成员重名。`);
  }
  return errors;
}

function quaternion({ x, y, z }) {
  return new Quaternion().setFromEuler(new Euler(radians(x), radians(y), radians(z), 'XYZ'));
}

export function createSharedGpuPreviewSpace(raw) {
  const space = normalizeSharedGpuSpace(raw);
  const state = { position: new Vector3(space.translation.x, space.translation.y, space.translation.z),
    rotation: quaternion(space.rotation), scale: space.scale, matrix: new Matrix4(), delta: new Matrix4() };
  updateSharedGpuMatrix(state);
  return state;
}

export function applySharedGpuAction(space, { kind, vector, amount }) {
  if (kind === 'translate') space.position.add(new Vector3(vector.x, vector.y, vector.z));
  if (kind === 'rotate') space.rotation.multiply(quaternion(vector)).normalize();
  if (kind === 'scale') space.scale = limitScale(amount);
  if (kind === 'scaleBy') space.scale = limitScale(space.scale * amount);
}

export function updateSharedGpuMatrix(space) {
  space.delta.copy(space.matrix).invert();
  space.matrix.compose(space.position, space.rotation, new Vector3().setScalar(space.scale));
  return space.delta.premultiply(space.matrix);
}

export function updateSharedGpuParticle(particle, matrix) {
  const e = matrix.elements;
  const transform = (vector, w) => {
    const { x, y, z } = vector;
    vector.x = e[0] * x + e[4] * y + e[8] * z + e[12] * w;
    vector.y = e[1] * x + e[5] * y + e[9] * z + e[13] * w;
    vector.z = e[2] * x + e[6] * y + e[10] * z + e[14] * w;
  };
  transform(particle.pos, 1);
  transform(particle.prev, 1);
  transform(particle.spawnPos, 1);
  transform(particle.vel, 0);
}

function rotationKotlin(vector) {
  const args = [vector.x, vector.y, vector.z].map(value => `${tickDouble(radians(value))}.toFloat()`);
  return `Quaternionf().rotationXYZ(${args.join(', ')})`;
}

export function emitSharedGpuAction({ kind, vector, amount }, input) {
  if (input !== undefined) {
    if (kind === 'translate') return `this.pos = this.pos.add(${input})`;
    if (kind === 'rotate') {
      const args = ['x', 'y', 'z'].map(axis => `((visualRotation.${axis} % 360.0) * kotlin.math.PI / 180.0).toFloat()`);
      return `run {\n    val visualRotation = ${input}\n    emitterRotation = Quaternionf(emitterRotation).mul(Quaternionf().rotationXYZ(${args.join(', ')}))\n}`;
    }
    const scale = kind === 'scale' ? `(${input})` : `(scale * (${input}))`;
    return `scale = ${scale}.coerceIn(${tickDouble(minScale)}, ${tickDouble(maxScale)})`;
  }
  if (kind === 'translate') return `this.pos = this.pos.add(${[vector.x, vector.y, vector.z].map(tickDouble).join(', ')})`;
  if (kind === 'rotate') return `emitterRotation = Quaternionf(emitterRotation).mul(${rotationKotlin(vector)})`;
  if (kind === 'scale') return `scale = ${tickDouble(limitScale(amount))}`;
  return `scale = (scale * ${tickDouble(amount)}).coerceIn(${tickDouble(minScale)}, ${tickDouble(maxScale)})`;
}

export function emitSharedGpuInit(space) {
  return [
    'space = CParticleEmitterSpace.LOCAL',
    ...(Object.values(space.translation).some(Boolean) ? [emitSharedGpuAction({ kind: 'translate', vector: space.translation })] : []),
    ...(Object.values(space.rotation).some(Boolean) ? [`emitterRotation = ${rotationKotlin(space.rotation)}`] : []),
    ...(space.scale !== 1 ? [emitSharedGpuAction({ kind: 'scale', amount: space.scale })] : [])
  ];
}
