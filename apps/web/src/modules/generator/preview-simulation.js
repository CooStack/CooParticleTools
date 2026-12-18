import { evaluatePointsProject } from '../pointsbuilder/evaluator.js';
import { getBallSolidLocations, getBallSurfaceLocations, getCubeSolidLocations, getCubeSurfaceLocations } from '../pointsbuilder/geometry.js';
import {
  createGeneratorBindingResolver,
  parseGeneratorVectorLiteral
} from './bindings.js';
import {
  evaluateGeneratorExpressionDetailed,
  executeGeneratorDoTick,
  createGeneratorExpressionScope
} from './expression-runtime.js';
import { sampleBezierSegment, sampleLifecycleCurve } from './curves.js';
import { getCParticleTexturePreview } from './cparticle-forces.js';
import { buildPathSampler, evaluateParticlePath, collectPathErrors, pathWarnings, matchingParticlePaths, pathMatchesParticle, validateParticlePath } from './path.js';
import { previewRandom, trackPreviewRandom, withPreviewRandom } from '../preview/random-context.js';
import { collectDeathRespawnErrors, createRespawnRequests, prepareGpuRespawns, activateRespawnRequest, DEATH_RESPAWN_NOTES } from './death-respawn.js';
import { createPreviewCollisionScene } from './preview-collision.js';
import { particleScalePivotOffset } from '../preview/particle-quad-transform.js';
import { compileTickActions, runTickActions } from '../tick-actions.ts';
import {
  applySharedGpuAction, createSharedGpuPreviewSpace, effectiveGeneratorProject, sharedGpuSpaceErrors,
  updateSharedGpuMatrix, updateSharedGpuParticle
} from './shared-gpu-space.js';

const MAX_SIM_PARTICLES = 65536;
const MAX_PREWARM_VISUAL_SAMPLES = 16384;
const MAX_SPARSE_VISUAL_SAMPLES = 65536;
const EPSILON = 1e-8;

const COMMAND_ALIASES = {
  ParticleDragCommand: 'drag',
  ParticleGravityCommand: 'gravity',
  ParticleAttractionCommand: 'attraction',
  ParticleOrbitCommand: 'orbit',
  ParticleNoiseCommand: 'noise',
  ParticleFlowFieldCommand: 'flow_field',
  ParticleVortexCommand: 'vortex',
  ParticleRotationForceCommand: 'rotation_force',
  ParticleToroidalCirculationCommand: 'toroidal_circulation',
  ParticleDistortionCommand: 'distortion',
  ParticleInheritVelocityCommand: 'inherit_velocity',
  ParticleLifetimeMotionCommand: 'lifetime_motion',
  acceleration: 'velocity_add'
};

const CPARTICLE_PREVIEW_SUPPORTED_FORCE_TYPES = new Set([
  'Gravity',
  'EnvDrag',
  'ExpDrag',
  'Wind',
  'Vortex',
  'Attraction',
  'RotationForce',
  'Noise',
  'FlowField',
  'Radial',
  'DirectionalWind',
  'BlenderVortex',
  'Magnetic',
  'Harmonic',
  'VelocityDrag',
  'Charge',
  'LennardJones',
  'Turbulence',
  'Texture'
]);

const BINDING_PATH_LABELS = {
  'emitter.offset': '世界偏移',
  'emitter.box.x': '盒体 X',
  'emitter.box.y': '盒体 Y',
  'emitter.box.z': '盒体 Z',
  'emitter.sphere.r': '半径',
  'emitter.sphereSurface.r': '球面半径',
  'emitter.ring.r': '圆环半径',
  'emitter.ring.thickness': '圆环厚度',
  'emitter.ring.axis': '圆环法线轴',
  'emitter.line.step': '直线步长',
  'emitter.line.dir': '直线方向',
  'emitter.circle.r': '圆半径',
  'emitter.circle.axis': '圆法线轴',
  'emitter.arc.r': '弧线半径',
  'emitter.arc.start': '弧线起始角',
  'emitter.arc.end': '弧线结束角',
  'emitter.arc.rotate': '弧线整体旋转',
  'emitter.arc.axis': '弧线法线轴',
  'emitter.spiral.startR': '螺旋起始半径',
  'emitter.spiral.endR': '螺旋结束半径',
  'emitter.spiral.height': '螺旋高度',
  'emitter.spiral.rotateSpeed': '螺旋旋转速度',
  'emitter.spiral.rBias': '螺旋半径偏置',
  'emitter.spiral.hBias': '螺旋高度偏置',
  'emitter.spiral.axis': '螺旋轴',
  'particle.countMin': '最少数量',
  'particle.countMax': '最多数量',
  'particle.lifeMin': '最短寿命',
  'particle.lifeMax': '最长寿命',
  'particle.sizeMin': '最小大小',
  'particle.sizeMax': '最大大小',
  'particle.colorStart': '颜色 0%',
  'particle.colorEnd': '颜色 100%',
  'particle.visibleRange': '可见距离',
  'particle.velocity': '速度方向',
  'particle.velocityRandom': '速度随机量',
  'particle.speedMin': '最小速度',
  'particle.speedMax': '最大速度',
  'physics.gravity': '重力强度',
  'render.axis': '渲染轴',
  'render.baseScale': '基础缩放',
  'render.alpha': '透明度',
  'render.light': '亮度',
  'render.roll': 'Roll',
  'render.yaw': 'Yaw',
  'render.pitch': 'Pitch',
  'render.sign': 'Sign',
  'render.speedLimit': '速度限制'
};
const BIRTH_RENDER_CONTEXT_BINDING_PATHS = [
  'particle.colorStart',
  'particle.colorEnd',
  'render.axis',
  'render.baseScale',
  'render.alpha',
  'render.light',
  'render.roll',
  'render.yaw',
  'render.pitch'
];

function createBindingResolver(project = {}, options = {}) {
  return {
    bindings: createGeneratorBindingResolver(project.parameters),
    parameters: project.parameters || {},
    collectErrors: options.collectErrors === true,
    errors: [],
    seenErrors: new Set(),
    expressionScope: options.expressionScope || createGeneratorExpressionScope(project.parameters)
  };
}

function resolveEmitterCard(project, card, resolver, index = 0) {
  const emitter = card?.emitter || {};
  const particle = card?.particle || {};
  const physics = card?.physics || {};
  const render = card?.render || {};
  return {
    ...card,
    path: resolveParticlePath(card, resolver),
    emitter: {
      ...emitter,
      offset: resolveVectorPath(resolver, card, 'emitter.offset', emitter.offset, ['RelativeLocation']),
      box: {
        ...(emitter.box || {}),
        x: resolveNumberPath(resolver, card, 'emitter.box.x', emitter.box?.x, 1),
        y: resolveNumberPath(resolver, card, 'emitter.box.y', emitter.box?.y, 1),
        z: resolveNumberPath(resolver, card, 'emitter.box.z', emitter.box?.z, 1)
      },
      sphere: {
        ...(emitter.sphere || {}),
        r: resolveNumberPath(resolver, card, 'emitter.sphere.r', emitter.sphere?.r, 1)
      },
      sphereSurface: {
        ...(emitter.sphereSurface || {}),
        r: resolveNumberPath(resolver, card, 'emitter.sphereSurface.r', emitter.sphereSurface?.r, 1)
      },
      ring: {
        ...(emitter.ring || {}),
        r: resolveNumberPath(resolver, card, 'emitter.ring.r', emitter.ring?.r, 1),
        thickness: resolveNumberPath(resolver, card, 'emitter.ring.thickness', emitter.ring?.thickness, 0),
        axis: resolveVectorPath(resolver, card, 'emitter.ring.axis', emitter.ring?.axis, ['RelativeLocation'])
      },
      line: {
        ...(emitter.line || {}),
        step: resolveNumberPath(resolver, card, 'emitter.line.step', emitter.line?.step, 0.2),
        dir: resolveVectorPath(resolver, card, 'emitter.line.dir', emitter.line?.dir, ['RelativeLocation'])
      },
      circle: {
        ...(emitter.circle || {}),
        r: resolveNumberPath(resolver, card, 'emitter.circle.r', emitter.circle?.r, 1),
        axis: resolveVectorPath(resolver, card, 'emitter.circle.axis', emitter.circle?.axis, ['RelativeLocation'])
      },
      arc: {
        ...(emitter.arc || {}),
        r: resolveNumberPath(resolver, card, 'emitter.arc.r', emitter.arc?.r, 1),
        start: resolveNumberPath(resolver, card, 'emitter.arc.start', emitter.arc?.start, 0),
        end: resolveNumberPath(resolver, card, 'emitter.arc.end', emitter.arc?.end, 0),
        rotate: resolveNumberPath(resolver, card, 'emitter.arc.rotate', emitter.arc?.rotate, 0),
        axis: resolveVectorPath(resolver, card, 'emitter.arc.axis', emitter.arc?.axis, ['RelativeLocation'])
      },
      spiral: {
        ...(emitter.spiral || {}),
        startR: resolveNumberPath(resolver, card, 'emitter.spiral.startR', emitter.spiral?.startR, 0.5),
        endR: resolveNumberPath(resolver, card, 'emitter.spiral.endR', emitter.spiral?.endR, 2.5),
        height: resolveNumberPath(resolver, card, 'emitter.spiral.height', emitter.spiral?.height, 2),
        rotateSpeed: resolveNumberPath(resolver, card, 'emitter.spiral.rotateSpeed', emitter.spiral?.rotateSpeed, 0.35),
        rBias: resolveNumberPath(resolver, card, 'emitter.spiral.rBias', emitter.spiral?.rBias, 1),
        hBias: resolveNumberPath(resolver, card, 'emitter.spiral.hBias', emitter.spiral?.hBias, 1),
        axis: resolveVectorPath(resolver, card, 'emitter.spiral.axis', emitter.spiral?.axis, ['RelativeLocation'])
      }
    },
    particle: {
      ...particle,
      countMin: resolveNumberPath(resolver, card, 'particle.countMin', particle.countMin, 10, 'Int'),
      countMax: resolveNumberPath(resolver, card, 'particle.countMax', particle.countMax, 20, 'Int'),
      lifeMin: resolveNumberPath(resolver, card, 'particle.lifeMin', particle.lifeMin, 10, 'Int'),
      lifeMax: resolveNumberPath(resolver, card, 'particle.lifeMax', particle.lifeMax, 20, 'Int'),
      sizeMin: resolveNumberPath(resolver, card, 'particle.sizeMin', particle.sizeMin, 0.1),
      sizeMax: resolveNumberPath(resolver, card, 'particle.sizeMax', particle.sizeMax, 0.2),
      colorStart: rgbToHexObject(resolveColorPath(resolver, card, 'particle.colorStart', particle.colorStart)),
      colorEnd: rgbToHexObject(resolveColorPath(resolver, card, 'particle.colorEnd', particle.colorEnd)),
      velocity: resolveVectorPath(resolver, card, 'particle.velocity', particle.velocity || particle.vel, ['Vec3']),
      velocityRandom: resolveVectorPath(resolver, card, 'particle.velocityRandom', particle.velocityRandom || particle.velRandom, ['Vec3']),
      speedMin: resolveNumberPath(resolver, card, 'particle.speedMin', particle.speedMin ?? particle.velSpeedMin, 0.1),
      speedMax: resolveNumberPath(resolver, card, 'particle.speedMax', particle.speedMax ?? particle.velSpeedMax, 0.3),
      visibleRange: resolveNumberPath(resolver, card, 'particle.visibleRange', particle.visibleRange, 128, 'Float')
    },
    physics: {
      ...physics,
      gravity: resolveNumberPath(resolver, card, 'physics.gravity', physics.gravity, 0)
    },
    render: {
      ...render,
      axis: resolveVectorPath(resolver, card, 'render.axis', render.axis, ['Vec3']),
      baseScale: resolvePlanarScalePath(resolver, card, 'render.baseScale', render.baseScale),
      alpha: resolveNumberPath(resolver, card, 'render.alpha', render.alpha, 100),
      light: resolveNumberPath(resolver, card, 'render.light', render.light, 15, 'Int'),
      roll: resolveNumberPath(resolver, card, 'render.roll', render.roll, 0),
      yaw: resolveNumberPath(resolver, card, 'render.yaw', render.yaw, 0),
      pitch: resolveNumberPath(resolver, card, 'render.pitch', render.pitch, 0),
      sign: resolveNumberPath(resolver, card, 'render.sign', render.sign, index, 'Int'),
      speedLimit: resolveNumberPath(resolver, card, 'render.speedLimit', render.speedLimit, 32)
    }
  };
}

function resolveNumberPath(resolver, card, path, value, fallback = 0, expectedType = 'Double') {
  const binding = resolveBindingValue(resolver, card, path, [expectedType]);
  if (binding) return toFiniteNumber(binding.value?.value, fallback);
  return toFiniteNumber(value, fallback);
}

function resolveVectorPath(resolver, card, path, value = {}, allowedTypes = ['Vec3', 'RelativeLocation'], componentType = 'Double') {
  const fallback = vectorFrom(value);
  const binding = resolveBindingValue(resolver, card, path, allowedTypes);
  if (binding) return parseGeneratorVectorLiteral(binding.value?.value, fallback);
  return vec(
    resolveNumberPath(resolver, card, `${path}.x`, fallback.x, fallback.x, componentType),
    resolveNumberPath(resolver, card, `${path}.y`, fallback.y, fallback.y, componentType),
    resolveNumberPath(resolver, card, `${path}.z`, fallback.z, fallback.z, componentType)
  );
}

function resolveColorPath(resolver, card, path, hex) {
  const fallback = hexToRgb(hex);
  const binding = resolveBindingValue(resolver, card, path, ['Vector3f']);
  if (binding) {
    const vector = parseGeneratorVectorLiteral(binding.value?.value, vec(255, 255, 255));
    return {
      r: clamp(vector.x, 0, 1) * 255,
      g: clamp(vector.y, 0, 1) * 255,
      b: clamp(vector.z, 0, 1) * 255
    };
  }
  return {
    r: resolveNumberFromPaths(resolver, card, [`${path}.r`, `${path}.x`], fallback.r),
    g: resolveNumberFromPaths(resolver, card, [`${path}.g`, `${path}.y`], fallback.g),
    b: resolveNumberFromPaths(resolver, card, [`${path}.b`, `${path}.z`], fallback.b)
  };
}

function resolveNumberFromPaths(resolver, card, paths, fallback = 0) {
  const path = paths.find((item) => String(card?.bindings?.[item] || '').trim());
  if (!path) return fallback;
  return clamp(resolveNumberPath(resolver, card, path, fallback, fallback), 0, 255);
}

function resolveBindingValue(resolver, card, path, expectedTypes) {
  const binding = resolver.bindings.resolve(card?.bindings, path, expectedTypes);
  if (binding.status === 'unbound') return null;
  if (binding.status === 'missing') {
    reportBindingError(resolver, card, path, binding.name, `未找到变量 ${binding.name}`);
    return null;
  }
  if (binding.status === 'type_mismatch') {
    reportBindingError(
      resolver,
      card,
      path,
      binding.name,
      binding.message || `${binding.name} 类型是 ${binding.type || '未知'}，不适用于这里`
    );
    return null;
  }
  if (binding.status === 'invalid_expression') {
    reportBindingError(resolver, card, path, binding.name, binding.message || '表达式无效');
    return null;
  }
  if (binding.status === 'expression') {
    const analysis = evaluateGeneratorExpressionDetailed(
      binding.expression,
      resolver.expressionScope,
      resolver.parameters,
      { expectedTypes }
    );
    if (!analysis.valid) {
      reportBindingError(resolver, card, path, binding.name, analysis.message || '表达式无效');
      return null;
    }
    const value = analysis.value;
    if (isNumericType(analysis.type) && !Number.isFinite(Number(value))) {
      reportBindingError(resolver, card, path, binding.name, '表达式未得到数值');
      return null;
    }
    if (isVectorType(analysis.type) && !isVectorLike(value)) {
      reportBindingError(resolver, card, path, binding.name, '表达式未得到向量');
      return null;
    }
    return {
      name: binding.name,
      value: { type: analysis.type, value },
      expression: true,
      type: analysis.type,
      kotlin: analysis.kotlin
    };
  }
  const scope = resolver.expressionScope || {};
  const hasRuntimeValue = Object.prototype.hasOwnProperty.call(scope, binding.name);
  if (hasRuntimeValue && binding.value && typeof binding.value === 'object') {
    return {
      name: binding.name,
      type: binding.type,
      value: { ...binding.value, value: scope[binding.name] }
    };
  }
  return { name: binding.name, value: binding.value, type: binding.type };
}

function resolvePlanarScalePath(resolver, card, path, value = {}) {
  const resolved = resolveVectorPath(resolver, card, path, value, ['Vec3'], 'Float');
  return { x: resolved.x, y: resolved.y };
}

function isNumericType(type) {
  return ['Int', 'Long', 'Float', 'Double'].includes(String(type || ''));
}

function isVectorType(type) {
  return ['Vec3', 'RelativeLocation', 'Vector3f'].includes(String(type || ''));
}

function isVectorLike(value) {
  return Boolean(value && typeof value === 'object'
    && Number.isFinite(Number(value.x))
    && Number.isFinite(Number(value.y))
    && Number.isFinite(Number(value.z)));
}

function reportBindingError(resolver, card, path, name, reason) {
  if (!resolver.collectErrors) return;
  const key = `${card?.id || ''}:${path}:${name}:${reason}`;
  if (resolver.seenErrors.has(key)) return;
  resolver.seenErrors.add(key);
  resolver.errors.push({
    key,
    message: `${card?.name || '发射器'} / ${formatBindingPath(path)}：${reason}，已使用默认值`
  });
}

function formatBindingPath(path) {
  const text = String(path || '');
  const axis = text.match(/\.([xyzrgb])$/i)?.[1]?.toUpperCase();
  const base = axis ? text.slice(0, -2) : text;
  return `${BINDING_PATH_LABELS[base] || base}${axis ? `.${axis}` : ''}`;
}

function rgbToHexObject(rgb) {
  return rgbToHex(rgb.r, rgb.g, rgb.b);
}

function toFiniteNumber(value, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function attachPreviewMessages(target, errors, warnings) {
  Object.defineProperty(target, 'errors', {
    value: Array.isArray(errors) ? errors : [],
    configurable: true,
    writable: true,
    enumerable: false
  });
  Object.defineProperty(target, 'warnings', {
    value: Array.isArray(warnings) ? warnings : [],
    configurable: true,
    writable: true,
    enumerable: false
  });
  return target;
}

function resolveParticlePath(card, resolver) {
  if (!card.path) return card.path;
  const path = { ...card.path };
  for (const key of ['playPeriodTicks', 'offsetRadius', 'phaseRadians', 'angularVelocityRadiansPerTick']) {
    path[key] = resolveNumberPath(resolver, card, `path.${key}`, path[key], path[key]);
  }
  path.points = path.points.map((point, index) => ({
    ...point,
    ...Object.fromEntries(['position', 'inHandle', 'outHandle'].map((part) => [
      part, resolveVectorPath(resolver, card, `path.points.${index}.${part}`, point[part], ['Vec3'])
    ]))
  }));
  return path;
}

export function createGeneratorPreviewRuntime({ seed = 173 } = {}) {
  const motionSamplers = new WeakMap();
  const runtime = {
    tick: 0,
    particles: [],
    emitters: new Map(),
    emitterPositions: new Map(),
    emitterVelocities: new Map(),
    flowPosition: vec(),
    flowPositionActive: false,
    flowDelay: null,
    flowMaxTick: null,
    shapeCache: new Map(),
    snapshotPoints: [],
    renderBuffers: createRenderBuffers(256),
    renderPlan: null,
    variables: {},
    constants: {},
    parameterSignature: '',
    expressionError: '',
    sharedGpu: null,
    respawnError: '',
    pendingRespawns: [],
    nextCParticleSlot: 0,
    freeCParticleSlots: []
  };

  function reset() {
    runtime.tick = 0;
    runtime.particles = [];
    runtime.snapshotPoints = [];
    runtime.emitters.clear();
    runtime.emitterPositions.clear();
    runtime.emitterVelocities.clear();
    runtime.flowPosition = vec();
    runtime.flowPositionActive = false;
    runtime.flowDelay = null;
    runtime.flowMaxTick = null;
    runtime.shapeCache.clear();
    runtime.renderPlan = null;
    runtime.variables = {};
    runtime.constants = {};
    runtime.parameterSignature = '';
    runtime.expressionError = '';
    runtime.sharedGpu = null;
    runtime.respawnError = '';
    runtime.pendingRespawns = [];
    runtime.nextCParticleSlot = 0;
    runtime.freeCParticleSlots = [];
  }

  function clearParticles() {
    runtime.particles = [];
    runtime.pendingRespawns = [];
    runtime.respawnError = '';
    runtime.snapshotPoints = [];
    runtime.nextCParticleSlot = 0;
    runtime.freeCParticleSlots = [];
  }

  function step(project, tickCount = 1, instance = null) {
    project = effectiveGeneratorProject(project);
    if (collectPathErrors(project).length || collectDeathRespawnErrors(project).length || sharedGpuSpaceErrors(project).length) return;
    const tickProgram = compileGeneratorTickActions(project);
    const steps = Math.max(1, Math.trunc(Number(tickCount) || 1));
    for (let i = 0; i < steps; i += 1) withPreviewRandom(seed + Math.imul(runtime.tick, 2654435761), () => tickOnce(project, tickProgram, instance));
  }

  function seek(project, tick) {
    if (!Number.isFinite(tick)) return;
    const target = Math.max(0, Math.trunc(tick)) + 1;
    if (target < runtime.tick) reset();
    if (target > runtime.tick) step(project, target - runtime.tick);
  }

  function tickOnce(project, tickProgram, instance) {
    syncParameterRuntime(runtime, project.parameters);
    if (instance) Object.assign(runtime.variables, instance.writes);
    const lifecycleProgress = getLifecycleProgress(project.rootLifecycle, runtime.tick);
    runtime.expressionError = '';
    if (project.sharedGpuSpace?.enabled && !runtime.sharedGpu) runtime.sharedGpu = createSharedGpuPreviewSpace(project.sharedGpuSpace);
    const group = runtime.sharedGpu;
    const previousGroupPos = group?.position.clone();
    const lifecycle = project.rootLifecycle;
    const maxTick = lifecycle?.mode === 'once' ? 1 : runtime.flowMaxTick
      ?? (lifecycle?.mode === 'interval_n_tick' ? lifecycle.maxTick : -1);
    const activeTick = instance?.active ?? (maxTick === -1 || runtime.tick < Math.max(1, maxTick));
    let moved = false;
    if (instance ? activeTick : !group || activeTick) {
      const scriptResult = executeGeneratorDoTick(
        project.doTick?.source,
        runtime.variables,
        runtime.constants,
        { tick: runtime.tick, progress: lifecycleProgress },
        project.parameters
      );
      if (!scriptResult.ok) runtime.expressionError = scriptResult.message;
      if (activeTick && !tickProgram.errors.length) {
        runTickActions(tickProgram.actions, runtime.tick, runtime.variables, action => {
          if (group) {
            applySharedGpuAction(group, action);
            moved = true;
          }
        }, runtime.constants, {
          read(name) {
            if (name === 'pos') return group?.position ?? runtime.flowPosition;
            if (name === 'delay') return runtime.flowDelay ?? lifecycle?.intervalTick ?? 1;
            return runtime.flowMaxTick ?? maxTick;
          },
          write(name, value) {
            if (name === 'delay') runtime.flowDelay = value;
            else if (name === 'maxTick') runtime.flowMaxTick = value;
            else if (name === 'pos' && [value.x, value.y, value.z].every(Number.isFinite)) {
              runtime.flowPositionActive = true;
              if (group) {
                group.position.set(value.x, value.y, value.z);
                moved = true;
              } else runtime.flowPosition = value;
            }
          }
        });
        if (moved) {
          const delta = updateSharedGpuMatrix(group);
          for (const particle of instance?.worldBirths ? [] : runtime.particles) {
            const { x, y, z } = particle.pos;
            updateSharedGpuParticle(particle, delta);
            particle.prev.x = x;
            particle.prev.y = y;
            particle.prev.z = z;
          }
        }
      }
      applyVariableAutomations(runtime, project.parameters, lifecycleProgress);
    }
    const resolver = createBindingResolver(project, {
      expressionScope: createGeneratorExpressionScope(project.parameters, runtime.variables, {
        tick: runtime.tick,
        progress: lifecycleProgress
      })
    });
    const signValues = collectNamedIntValues(project.signs);
    const commandMaskValues = collectNamedIntValues(project.commandMasks);
    const previousPositions = runtime.emitterPositions;
    runtime.emitterPositions = new Map();
    runtime.emitterVelocities.clear();
    const emitters = (Array.isArray(project.emitters) ? project.emitters : [])
      .map((card, index) => {
        const resolved = resolveEmitterCard(project, card, resolver, index);
        const local = add(resolved.emitter.offset, runtime.flowPosition);
        const base = instance ? add(local, instance.position) : local;
        const motion = card.previewMotion;
        let position = base;
        if (!runtime.flowPositionActive && motion?.enabled && motion.playPeriodTicks > 0) {
          if (!motionSamplers.has(motion)) {
            motionSamplers.set(motion, validateParticlePath(motion).length ? null : buildPathSampler(motion));
          }
          const sampler = motionSamplers.get(motion);
          if (sampler) position = add(base, evaluateParticlePath(motion, runtime.tick, motion.playPeriodTicks, sampler).position);
        }
        runtime.emitterPositions.set(resolved.id, { base, position });
        runtime.emitterVelocities.set(resolved.id, {
          position, direction: resolved.particle.velocity, random: resolved.particle.velocityRandom
        });
        return {
          ...resolved,
          emitter: { ...resolved.emitter, offset: position },
          cparticleEnabled: card?.useGPU === true,
          cparticleSourceId: index,
          cparticleSign: signValues.get(String(card?.gpu?.signRef || '')) || 0,
          cparticleCommandMask: combineNamedIntRefs(card?.gpu?.commandMaskRefs, commandMaskValues)
        };
      });
    const emitterById = new Map(emitters.map((card) => [String(card.id || ''), card]));
    const respawnVariables = createGeneratorExpressionScope(project.parameters, runtime.variables, { tick: runtime.tick, progress: lifecycleProgress });
    const createRespawnChild = (template) => {
      const resolved = resolveEmitterCard(project, template, resolver);
      const card = { ...resolved, enabled: true, path: { ...resolved.path, enabled: false },
        cparticleEnabled: template.useGPU, cparticleSign: signValues.get(template.gpu.signRef) || 0,
        cparticleCommandMask: combineNamedIntRefs(template.gpu.commandMaskRefs, commandMaskValues) };
      const child = createParticle(card, [], createEmitterSnapshotContext(card));
      child.vel = { ...card.particle.velocity };
      child.frozenRespawnTemplate = true;
      return child;
    };
    const prepareBirth = (particle) => {
      if (!particle.respawnConfig && project.deathRespawn?.enabled) {
        particle.respawnConfig = JSON.parse(JSON.stringify(project.deathRespawn));
      }
      if (particle.respawnConfig && particle.cparticleEnabled) {
        particle.card = JSON.parse(JSON.stringify(particle.card));
        particle.frozenRespawnTemplate = true;
        particle.previewSpawnRenderContext = createEmitterSnapshotContext(JSON.parse(JSON.stringify(particle.card)));
        prepareGpuRespawns(project, particle, respawnVariables, createRespawnChild);
      }
    };
    runtime.pendingRespawns = runtime.pendingRespawns.filter(({ particle, readyTick }) => {
      if (readyTick > runtime.tick) return true;
      if (runtime.particles.length < MAX_SIM_PARTICLES) runtime.particles.push(particle);
      return false;
    });
    const birthContextsByEmitter = new Map();
    const birthContextFor = (card) => {
      if (!hasBirthRenderContextBinding(card)) return null;
      const id = String(card?.id || '');
      if (!birthContextsByEmitter.has(id)) {
        birthContextsByEmitter.set(id, createEmitterSnapshotContext(card));
      }
      return birthContextsByEmitter.get(id);
    };
    const builderPointsByEmitter = new Map();
    const builderPointsFor = (card) => getBuilderPointsForTick(
      card,
      builderPointsByEmitter,
      runtime.shapeCache,
      {
        ...project.parameters,
        variables: project.parameters?.variables?.map((item) => ({
          ...item,
          value: serializeRuntimeParameterValue(item.type, runtime.variables[item.name])
        }))
      }
    );
    syncEmitterRuntime(runtime, emitters);
    const tick = runtime.tick;

    const emissionLifecycle = lifecycle?.mode === 'once' ? lifecycle
      : { mode: 'interval', intervalTick: runtime.flowDelay ?? lifecycle?.intervalTick };
    if (activeTick && shouldParentEmit(emissionLifecycle, tick)) {
      const groupOffsets = [vec()];
      if (group && project.interpolator?.enabled) {
        const delta = sub(previousGroupPos, group.position);
        const distance = vectorLength(delta);
        if (distance > 256) groupOffsets[0] = delta;
        else {
          const segments = clamp(Math.round(distance * project.interpolator.refiner), 1, MAX_SIM_PARTICLES - 1);
          for (let i = 1; i <= segments; i++) groupOffsets.push(multiply(delta, i / segments));
        }
      }
      const particleBudget = { used: runtime.particles.reduce((sum, p) => sum + 1 + (p.reservedGpuCount || 0), 0) };
      emitters.forEach((card) => {
        if (!card?.enabled || !isEmitterActive(card, tick)) return;
        const state = runtime.emitters.get(String(card.id || ''));
        if (!state) return;
        const mode = card.emission?.mode || 'continuous';
        if (mode === 'once' && state.emittedOnce) return;
        if (mode === 'burst') {
          const interval = Math.max(1, Math.trunc(Number(card.emission?.burstInterval || 1)));
          if (state.burstTick++ % interval !== 0) return;
        }
        const builderPoints = builderPointsFor(card);
        const birthContext = birthContextFor(card);
        const position = card.emitter.offset;
        const previous = previousPositions.get(card.id)?.position;
        const refiner = Number(project.interpolator?.refiner ?? 1);
        const delta = previous && sub(previous, position);
        const distance = delta ? vectorLength(delta) : 0;
        const spawn = (sample) => {
          const emissionCard = sample === position ? card : { ...card, emitter: { ...card.emitter, offset: sample } };
          for (const groupOffset of groupOffsets) {
            if (!spawnFor(emissionCard, builderPoints, birthContext, prepareBirth, particleBudget, groupOffset, instance?.worldBirths)) return false;
          }
          return true;
        };
        if (project.interpolator?.enabled && Number.isFinite(refiner) && distance > EPSILON) {
          if (distance > 256) spawn(previous);
          else {
            const segments = clamp(Math.round(distance * Math.max(0.001, refiner)), 1, MAX_SIM_PARTICLES - 1);
            for (let i = 0; i <= segments && runtime.particles.length < MAX_SIM_PARTICLES; i += 1) {
              if (!spawn(i === 0 ? position : add(position, multiply(delta, i / segments)))) break;
            }
          }
        } else {
          spawn(position);
        }
        if (mode === 'once') state.emittedOnce = true;
      });
    }

    const queues = collectCommandQueues(project.commandQueues);
    const forceCommands = collectCParticleForceCommands(project, signValues, commandMaskValues);
    const gravityBySign = collectEmitterGravityBySign(emitters.filter((card) => !card.cparticleEnabled));
    const collisionScene = createPreviewCollisionScene(project.previewCollisionBlocks, emitters);
    const pathSamplers = new Map(emitters.filter((c) => c.path?.enabled).map((c) => [c.id, buildPathSampler(c.path)]));
    const scopedCards = emitters.filter(card => card.enabled !== false && card.path?.mutedCommandIds?.length);
    const activated = [];
    for (let index = runtime.particles.length - 1; index >= 0; index -= 1) {
      const particle = runtime.particles[index];
      if (particle.card.displayEmission?.enabled) {
        particle.age = runtime.tick - particle.birthTick;
        if (particle.age >= particle.life) removeParticleAt(runtime, index);
        else if (particle.age > 0) {
          Object.assign(particle.prev, particle.pos);
          addInPlace(particle.pos, particle.vel);
        }
        continue;
      }
      const paths = matchingParticlePaths(project, emitters, particle);
      particle.pathMutedIds = scopedCards.filter(card => Boolean(card.useGPU) === particle.cparticleEnabled
        && pathMatchesParticle(project, card.path, particle)).flatMap(card => card.path.mutedCommandIds);
      particle.age += 1;
      if (particle.cparticleEnabled) {
        if (forceCommands.length) applyCParticleForceCommands(forceCommands, particle, tick);
      } else {
        applyEmitterPhysics(particle, particle.frozenRespawnTemplate ? new Map([[particle.sign, particle.card.physics.gravity]]) : gravityBySign);
        if (queues.length) applyCommandQueues(queues, particle, tick);
      }
      if (!moved || particle.age === 1) {
        particle.prev.x = particle.pos.x;
        particle.prev.y = particle.pos.y;
        particle.prev.z = particle.pos.z;
      }
      if (paths.length || !collisionScene?.move(particle)) addInPlace(particle.pos, particle.vel);
      let pathDisappeared = false;
      const previousPathRotation = particle.pathRotation;
      particle.pathRotation = null;
      particle.prevPathRotation = null;
      for (const pathCard of paths) {
        const result = evaluateParticlePath(pathCard.path, particle.age, particle.life, pathSamplers.get(pathCard.id), { position: particle.spawnPos, age: 0 });
        Object.assign(particle.pos, result.position);
        particle.pathRotation = result.rotation;
        particle.prevPathRotation = result.wrapped ? result.rotation : previousPathRotation || result.rotation;
        particle.vel = vec();
        if (result.wrapped) Object.assign(particle.prev, result.position);
        pathDisappeared = result.disappear;
      }
      if (paths.length || particle.lastPathRotation) {
        const facingCard = paths.at(-1);
        const facingId = facingCard?.path.faceMotion ? facingCard.id : null;
        particle.lastPathRotation = particle.pathRotation
          || (facingId && facingId === particle.pathFacingCardId ? particle.lastPathRotation : null);
        particle.pathFacingCardId = facingId;
      }

      if (particle.age >= particle.life || pathDisappeared) {
        if (particle.respawnConfig?.enabled) {
          try {
            const requests = particle.cparticleEnabled ? particle.preparedRespawns || []
              : createRespawnRequests(project, particle, respawnVariables, createRespawnChild);
            for (const request of requests) {
              const child = activateRespawnRequest(request, particle);
              child.previewSourceId = particle.previewSourceId ?? particle.cardId;
              if (child.cparticleEnabled) {
                if (!particle.cparticleEnabled) prepareBirth(child);
                child.cparticleSlot = takeCParticlePreviewSlot(runtime);
              }
              if (particle.cparticleEnabled && !child.cparticleEnabled) runtime.pendingRespawns.push({ particle: child, readyTick: runtime.tick + 2 });
              else activated.push(child);
            }
          } catch (error) { runtime.respawnError = String(error.message || error); }
          removeParticleAt(runtime, index);
        } else if (!particle.cparticleEnabled && project.deathBehavior?.enabled && project.deathBehavior?.mode === 'respawn') {
          const currentCard = emitterById.get(particle.cardId) || particle.card || {};
          const builderPoints = builderPointsFor(currentCard);
          if (currentCard.emitter?.type === 'points_builder' && !builderPoints?.length) removeParticleAt(runtime, index);
          else respawnParticle(particle, currentCard, builderPoints, birthContextFor(currentCard));
        } else {
          removeParticleAt(runtime, index);
        }
      }
    }
    runtime.particles.push(...activated.slice(0, Math.max(0, MAX_SIM_PARTICLES - runtime.particles.length)));
    runtime.tick += 1;
  }

  function spawnFor(card, builderPoints, birthRenderContext, prepareBirth, budget, groupOffset, worldBirths) {
    const countMin = Math.max(0, Math.trunc(Number(card.particle?.countMin || 0)));
    const countMax = Math.max(countMin, Math.trunc(Number(card.particle?.countMax || countMin)));
    const count = Math.min(MAX_SIM_PARTICLES, randomInt(countMin, Math.max(countMin, countMax - 1)));
    if (!countMax) return false;
    if (!count || (card.emitter.type === 'points_builder' && !builderPoints?.length)) return true;
    const positions = buildEmitterSolidOrSurface(card, count);
    const origin = positions && vectorFrom(card.emitter.offset);
    for (let i = 0; i < (positions?.length ?? count) && runtime.particles.length < MAX_SIM_PARTICLES; i += 1) {
      const slot = card.cparticleEnabled ? takeCParticlePreviewSlot(runtime) : -1;
      const particle = createParticle(card, builderPoints, birthRenderContext, slot, positions && add(positions[i], origin));
      if (runtime.sharedGpu) {
        if (!worldBirths) updateSharedGpuParticle(particle, runtime.sharedGpu.matrix);
        for (const point of [particle.pos, particle.prev, particle.spawnPos]) addInPlace(point, groupOffset);
      }
      try {
        if (card.displayEmission?.enabled) particle.birthTick = runtime.tick;
        else prepareBirth(particle);
        const cost = 1 + (particle.reservedGpuCount || 0);
        if (budget.used + cost > MAX_SIM_PARTICLES) throw new Error('预览容量不足，整条 GPU 出生链已拒绝（含预留后继）。');
        runtime.particles.push(particle);
        budget.used += cost;
      }
      catch (error) {
        if (slot >= 0) runtime.freeCParticleSlots.push(slot);
        runtime.respawnError = String(error.message || error);
      }
    }
    return budget.used < MAX_SIM_PARTICLES;
  }

  function snapshot(project, options = {}) {
    const plan = withPreviewRandom(seed ^ runtime.tick ^ 0x51a3, () => getRenderPlan(project));
    const points = runtime.snapshotPoints;
    points.length = 0;
    const particles = runtime.particles;
    for (let index = 0; index < particles.length; index += 1) {
      const particle = particles[index];
      if (options.emitterId && (particle.previewSourceId ?? particle.cardId) !== options.emitterId) continue;
      const display = particle.card.displayEmission;
      if (display?.enabled) {
        if (display.asset?.project && (!display.action || display.asset.project.actions.some(item => item.id === display.action))) points.push({
          ...particle.pos, prevX: particle.prev.x, prevY: particle.prev.y, prevZ: particle.prev.z,
          displayEmission: display, displayTick: display.startTick + particle.age,
          displayKey: `${particle.cardId}:${particle.birthTick}:${particle.seed}`
        });
        continue;
      }
      const context = resolveParticleRenderContext(particle, plan);
      if (!context?.enabled || context.textureSheet === 'NO_RENDER') continue;
      points.push(particleToPreviewPoint(particle, context, runtime.sharedGpu?.scale));
    }
    const result = options.copy === false ? points : points.slice();
    Object.defineProperty(result, 'effectSignature', {
      value: plan.effectSignature,
      configurable: true,
      writable: true,
      enumerable: false
    });
    attachPreviewMessages(result, plan.errors, plan.warnings);
    return result;
  }

  function snapshotRenderData(project, options = {}) {
    const plan = withPreviewRandom(seed ^ runtime.tick ^ 0x51a3, () => getRenderPlan(project));
    if (!plan.effectSignature || plan.effectSignature.includes('|') || !plan.canUseBillboardBuffers) {
      return snapshot(project, options);
    }

    ensureRenderBuffers(runtime, runtime.particles.length);
    const buffers = runtime.renderBuffers;
    const particles = runtime.particles;
    let count = 0;
    for (let index = 0; index < particles.length; index += 1) {
      const particle = particles[index];
      if (options.emitterId && (particle.previewSourceId ?? particle.cardId) !== options.emitterId) continue;
      const context = resolveParticleRenderContext(particle, plan);
      if (!context?.enabled || context.textureSheet === 'NO_RENDER') continue;
      writeParticlePreviewData(particle, context, buffers, count, runtime.sharedGpu?.scale);
      count += 1;
    }
    return {
      kind: 'preview-buffers',
      length: count,
      count,
      effectSignature: plan.effectSignature,
      effectClass: plan.effectSignature,
      textureSheet: plan.textureSheet,
      positions: buffers.positions,
      prevPositions: buffers.prevPositions,
      colors: buffers.colors,
      alphas: buffers.alphas,
      sizes: buffers.sizes,
      scaleXs: buffers.scaleXs,
      scaleYs: buffers.scaleYs,
      rolls: buffers.rolls,
      scalePivots: buffers.scalePivots,
      lifeProgresses: buffers.lifeProgresses,
      errors: plan.errors,
      warnings: plan.warnings
    };
  }

  function getRenderPlan(project) {
    project = effectiveGeneratorProject(project);
    const signature = `${makeRenderPlanSignature(project, runtime.variables, runtime.tick)}:${runtime.respawnError}`;
    if (runtime.renderPlan?.signature === signature) return runtime.renderPlan;
    const resolver = createBindingResolver(project, {
      collectErrors: true,
      expressionScope: createGeneratorExpressionScope(project.parameters, runtime.variables, {
        tick: runtime.tick,
        progress: getLifecycleProgress(project.rootLifecycle, runtime.tick)
      })
    });
    const emitters = (Array.isArray(project?.emitters) ? project.emitters : [])
      .map((card, index) => resolveEmitterCard(project, card, resolver, index));
    const contexts = new Map(emitters
      .map((card) => [String(card.id || ''), createEmitterSnapshotContext(card)]));
    const resolverErrors = runtime.expressionError
      ? [...resolver.errors, { key: 'doTick', message: `doTick：${runtime.expressionError}` }]
      : resolver.errors;
    runtime.renderPlan = {
      signature,
      contexts,
      effectSignature: resolveEffectSignature(contexts),
      textureSheet: resolveTextureSheet(contexts),
      canUseBillboardBuffers: !project.deathRespawn?.enabled && canUseBillboardBuffers(contexts)
        && !emitters.some(card => card.enabled && (card.displayEmission?.enabled || (card.path?.enabled && card.path.faceMotion))),
      errors: [...resolverErrors, ...emitters.flatMap(card => {
        if (!card.enabled || !card.displayEmission?.enabled) return [];
        const { asset, action } = card.displayEmission;
        if (!asset?.project) return [{ message: `${card.name}：请选择展示素材。` }];
        if (action && !asset.project.actions.some(item => item.id === action)) return [{ message: `${card.name}：展示动作已失效，请重新选择。` }];
        if (project.sharedGpuSpace.enabled) return [{ message: `${card.name}：展示实体不支持纯 GPU 共享空间。` }];
        return [];
      }), ...collectPathErrors(project).map((message) => ({ message })),
        ...[...sharedGpuSpaceErrors(project), ...compileGeneratorTickActions(project).errors].map(message => ({ message })),
        ...collectDeathRespawnErrors(project).map(message => ({ message })), ...(runtime.respawnError ? [{ message: runtime.respawnError }] : [])],
      warnings: [...collectCParticlePreviewForceWarnings(project), ...pathWarnings(project).map((message) => ({ message })),
        ...(project.deathRespawn?.enabled ? DEATH_RESPAWN_NOTES.slice(4).map(message => ({ message })) : [])]
    };
    return runtime.renderPlan;
  }

  return {
    resolvePath(project, card) {
      syncParameterRuntime(runtime, project.parameters);
      return resolveParticlePath(card, createBindingResolver(project, {
        expressionScope: createGeneratorExpressionScope(project.parameters, runtime.variables, {
          tick: runtime.tick, progress: getLifecycleProgress(project.rootLifecycle, runtime.tick)
        })
      }));
    },
    refreshPaths(project) {
      if (collectPathErrors(project).length) return;
      syncParameterRuntime(runtime, project.parameters);
      const resolver = createBindingResolver(project, {
        expressionScope: createGeneratorExpressionScope(project.parameters, runtime.variables, {
          tick: runtime.tick, progress: getLifecycleProgress(project.rootLifecycle, runtime.tick)
        })
      });
      const cards = (project.emitters || []).map(c => ({ ...c, path: resolveParticlePath(c, resolver) }));
      const samplers = new Map();
      for (const particle of runtime.particles) {
        const card = matchingParticlePaths(project, cards, particle).at(-1);
        particle.pathRotation = null;
        particle.prevPathRotation = null;
        particle.lastPathRotation = null;
        particle.pathFacingCardId = null;
        if (!card) continue;
        if (!samplers.has(card.id)) samplers.set(card.id, buildPathSampler(card.path));
        const result = evaluateParticlePath(card.path, particle.age, particle.life, samplers.get(card.id), { position: particle.spawnPos, age: 0 });
        Object.assign(particle.pos, result.position);
        if (result.rotation) {
          particle.pathRotation = particle.prevPathRotation = particle.lastPathRotation = result.rotation;
          particle.pathFacingCardId = card.id;
        }
        Object.assign(particle.prev, result.position);
        particle.vel = vec();
      }
    },
    reset,
    clearParticles,
    step,
    seek,
    getPreviewTick: () => Math.max(0, runtime.tick - 1),
    snapshot,
    snapshotRenderData,
    getTick: () => runtime.tick,
    getEmitterPosition: (cardId) => runtime.emitterPositions.get(cardId),
    getEmitterVelocity: (cardId) => runtime.emitterVelocities.get(cardId),
    getPathMarker: (cardId) => {
      const particle = runtime.particles.find((p) => p.cardId === cardId);
      return particle ? { position: { ...particle.pos }, age: particle.age } : null;
    },
    getParticleCount: () => runtime.particles.length,
    hasPendingParticles: () => runtime.particles.length > 0 || runtime.pendingRespawns.length > 0,
    getParticleStates: () => runtime.particles.map(p => ({ cardId: p.cardId, position: { ...p.pos }, velocity: { ...p.vel }, age: p.age, life: p.life, respawnCount: p.respawnCount, useGPU: p.cparticleEnabled, sign: p.sign })),
    getVariables: () => ({ ...runtime.variables })
  };
}

function compileGeneratorTickActions(project) {
  const { variables = [], constants = [] } = project.parameters || {};
  return compileTickActions(project.doTick?.actions,
    [...variables, ...constants.map(item => ({ ...item, mutable: false }))],
    project.sharedGpuSpace?.enabled, false, { emitter: true });
}

function syncParameterRuntime(runtime, parameters = {}) {
  const signature = JSON.stringify({
    variables: Array.isArray(parameters?.variables) ? parameters.variables : [],
    constants: Array.isArray(parameters?.constants) ? parameters.constants : []
  });
  if (signature === runtime.parameterSignature) return;
  runtime.parameterSignature = signature;
  runtime.variables = {};
  runtime.constants = {};
  for (const item of Array.isArray(parameters?.variables) ? parameters.variables : []) {
    if (item?.name && !Object.prototype.hasOwnProperty.call(runtime.variables, item.name)) {
      runtime.variables[item.name] = item.value;
    }
  }
  for (const item of Array.isArray(parameters?.constants) ? parameters.constants : []) {
    if (item?.name
      && !Object.prototype.hasOwnProperty.call(runtime.variables, item.name)
      && !Object.prototype.hasOwnProperty.call(runtime.constants, item.name)) {
      runtime.constants[item.name] = item.value;
    }
  }
}

function serializeRuntimeParameterValue(type, value) {
  if (!['Vec3', 'RelativeLocation', 'Vector3f'].includes(type)
    || !value || typeof value !== 'object') return value;
  const suffix = type === 'Vector3f' ? 'F' : '';
  const component = (axis) => {
    const numeric = Number(value[axis]);
    const safe = Number.isFinite(numeric) ? numeric : 0;
    const literal = Number.isInteger(safe) ? `${safe}.0` : String(safe);
    return `${literal}${suffix}`;
  };
  return `${type}(${component('x')}, ${component('y')}, ${component('z')})`;
}

function getLifecycleProgress(lifecycle = {}, tick = 0) {
  const maxTick = Number(lifecycle?.maxTick || 0);
  return maxTick > 0 ? clamp(Number(tick) / maxTick, 0, 1) : 0;
}

function applyVariableAutomations(runtime, parameters = {}, lifecycleProgress = 0) {
  for (const item of Array.isArray(parameters?.variables) ? parameters.variables : []) {
    const automation = item?.automation;
    if (!automation?.enabled || !Object.prototype.hasOwnProperty.call(runtime.variables, item.name)) continue;
    const sourceValue = automation.source === 'variable'
      ? Number(runtime.variables[automation.sourceVariable])
      : lifecycleProgress;
    const sourceMin = Number(automation.sourceMin);
    const sourceMax = Number(automation.sourceMax);
    const denominator = Math.abs(sourceMax - sourceMin) < EPSILON ? 1 : sourceMax - sourceMin;
    const progress = clamp((sourceValue - sourceMin) / denominator, 0, 1);
    const sampled = sampleLifecycleCurve(automation.curve, progress * 100);
    const targetMin = Number(automation.targetMin);
    const targetMax = Number(automation.targetMax);
    const next = targetMin + (targetMax - targetMin) * sampled;
    if (item.type === 'Int') runtime.variables[item.name] = Math.round(next);
    else if (item.type === 'Long') runtime.variables[item.name] = Math.round(next).toString();
    else if (item.type === 'Float' || item.type === 'Double') runtime.variables[item.name] = next;
  }
}

function syncEmitterRuntime(runtime, emitters) {
  const activeIds = new Set();
  let removedEmitter = false;
  emitters.forEach((card) => {
    const id = String(card?.id || '');
    if (!id) return;
    activeIds.add(id);
    const emissionSignature = getEmissionRuntimeSignature(card);
    const state = runtime.emitters.get(id);
    if (!state) {
      runtime.emitters.set(id, { burstTick: 0, emittedOnce: false, emissionSignature });
    } else if (state.emissionSignature !== emissionSignature) {
      state.burstTick = 0;
      state.emittedOnce = false;
      state.emissionSignature = emissionSignature;
    }
  });
  Array.from(runtime.emitters.keys()).forEach((id) => {
    if (!activeIds.has(id)) {
      runtime.emitters.delete(id);
      removedEmitter = true;
    }
  });
  if (removedEmitter) {
    runtime.particles = runtime.particles.filter((particle) => particle.respawnConfig || activeIds.has(particle.cardId));
  }
}

function getEmissionRuntimeSignature(card) {
  const emission = card?.emission || {};
  const mode = ['continuous', 'burst', 'once'].includes(emission.mode) ? emission.mode : 'continuous';
  const startTick = Math.max(0, Math.trunc(Number(emission.startTick || 0)));
  const endTick = Math.trunc(Number(emission.endTick ?? -1));
  const burstInterval = Math.max(1, Math.trunc(Number(emission.burstInterval || 1)));
  return `${mode}:${startTick}:${endTick}:${burstInterval}`;
}

function shouldParentEmit(rootLifecycle = {}, tick) {
  const mode = rootLifecycle.mode || 'interval';
  if (mode === 'once') return tick === 0;
  if (mode === 'interval_n_tick') {
    const maxTick = Math.max(1, Math.trunc(Number(rootLifecycle.maxTick || 1)));
    if (tick >= maxTick) return false;
  }
  const interval = Math.max(1, Math.trunc(Number(rootLifecycle.intervalTick || 1)));
  return tick % interval === 0;
}

function isEmitterActive(card, tick) {
  const start = Math.max(0, Math.trunc(Number(card.emission?.startTick || 0)));
  const end = Math.trunc(Number(card.emission?.endTick ?? -1));
  return tick >= start && (end < 0 || tick <= end);
}

export function firstPreviewEmissionTick(card, lifecycle = {}) {
  if (!card?.enabled) return null;
  const start = Math.max(0, Math.trunc(Number(card.emission?.startTick) || 0));
  const interval = Math.max(1, Math.trunc(Number(lifecycle.intervalTick) || 1));
  const tick = Math.ceil(start / interval) * interval;
  return shouldParentEmit(lifecycle, tick) && isEmitterActive(card, tick) ? tick : null;
}

function createParticle(card, builderPoints, birthRenderContext = null, cparticleSlot = -1, spawnPosition = null) {
  const pos = spawnPosition ?? sampleEmitterPoint(card, builderPoints);
  const velocity = sampleVelocity(card, pos);
  const lifeMin = Math.max(1, Math.trunc(Number(card.particle?.lifeMin || 1)));
  const lifeMax = Math.max(lifeMin, Math.trunc(Number(card.particle?.lifeMax || lifeMin)));
  const sizeMin = Math.max(0.001, Number(card.particle?.sizeMin || card.render?.baseScale?.x || 0.08));
  const sizeMax = Math.max(sizeMin, Number(card.particle?.sizeMax || sizeMin));
  return {
    cardId: String(card.id || ''),
    card,
    cparticleEnabled: card?.cparticleEnabled === true || card?.useGPU === true,
    pos,
    spawnPos: { ...pos },
    prev: { ...pos },
    vel: velocity,
    age: 0,
    life: randomInt(lifeMin, card.displayEmission?.enabled ? Math.max(lifeMin, lifeMax - 1) : lifeMax),
    baseSize: random(sizeMin, sizeMax),
    sourceId: card?.cparticleEnabled === true ? Math.trunc(Number(card.cparticleSourceId || 0)) : -1,
    sign: card?.cparticleEnabled === true
      ? Math.trunc(Number(card.cparticleSign || 0))
      : Math.trunc(Number(card.render?.sign || 0)),
    commandMask: card?.cparticleEnabled === true ? Math.trunc(Number(card.cparticleCommandMask || 0)) : 0,
    charge: card?.cparticleEnabled === true
      ? card.gpu?.charge === null ? Number.NaN : Number(card.gpu?.charge)
      : Number.NaN,
    cparticleSlot,
    seed: Math.trunc(previewRandom() * 0x7fffffff),
    respawnCount: 0,
    previewSpawnRenderContext: birthRenderContext,
    previewPoint: {}
  };
}

function respawnParticle(particle, card, builderPoints, birthRenderContext = null) {
  const next = createParticle(card, builderPoints, birthRenderContext);
  particle.cardId = next.cardId;
  particle.card = next.card;
  particle.cparticleEnabled = next.cparticleEnabled;
  particle.pos = next.pos;
  particle.spawnPos = next.spawnPos;
  particle.pathRotation = null;
  particle.prevPathRotation = null;
  particle.lastPathRotation = null;
  particle.pathFacingCardId = null;
  particle.prev = { ...next.pos };
  particle.vel = next.vel;
  particle.age = 0;
  particle.life = next.life;
  particle.baseSize = next.baseSize;
  particle.sourceId = next.sourceId;
  particle.sign = next.sign;
  particle.commandMask = next.commandMask;
  particle.charge = next.charge;
  particle.seed = next.seed;
  particle.previewSpawnRenderContext = next.previewSpawnRenderContext;
  particle.previewRenderPlan = null;
  particle.previewRenderContext = null;
  particle.respawnCount += 1;
}

function removeParticleAt(runtime, index) {
  const last = runtime.particles.length - 1;
  const removed = runtime.particles[index];
  if (removed?.cparticleEnabled && removed.cparticleSlot >= 0) {
    runtime.freeCParticleSlots.push(removed.cparticleSlot);
  }
  if (index !== last) runtime.particles[index] = runtime.particles[last];
  runtime.particles.pop();
}

function takeCParticlePreviewSlot(runtime) {
  if (runtime.freeCParticleSlots.length) return runtime.freeCParticleSlots.pop();
  const slot = runtime.nextCParticleSlot;
  runtime.nextCParticleSlot += 1;
  return slot;
}

function collectEmitterGravityBySign(emitters) {
  const gravityBySign = new Map();
  emitters.forEach((card) => {
    if (card?.enabled === false) return;
    const sign = Math.trunc(Number(card.render?.sign || 0));
    if (gravityBySign.has(sign)) return;
    gravityBySign.set(sign, Math.max(0, Number(card.physics?.gravity || 0)));
  });
  return gravityBySign;
}

function applyEmitterPhysics(particle, gravityBySign) {
  const gravity = gravityBySign.get(particle.sign) || 0;
  if (gravity > 0) particle.vel.y -= gravity;
}

function collectCommandQueues(rawQueues) {
  return (Array.isArray(rawQueues) ? rawQueues : []).map((queue) => ({
    signs: makeSignSet(queue?.signs),
    commands: (Array.isArray(queue?.commands) ? queue.commands : [])
      .filter((command) => command && command.enabled !== false)
      .map((command) => ({ ...command, type: normalizeCommandType(command.type) }))
  })).filter((queue) => queue.commands.length);
}

function collectNamedIntValues(rawValues) {
  return new Map((Array.isArray(rawValues) ? rawValues : []).map((item) => [
    String(item?.id || ''),
    Math.trunc(Number(item?.value) || 0)
  ]));
}

function combineNamedIntRefs(rawRefs, values) {
  return (Array.isArray(rawRefs) ? rawRefs : []).reduce((result, ref) => (
    result | (values.get(String(ref)) || 0)
  ), 0);
}

function collectCParticleForceCommands(project, signValues, commandMaskValues) {
  const resources = Array.isArray(project?.forceResources) ? project.forceResources : [];
  return (Array.isArray(project?.forceCommands) ? project.forceCommands : [])
    .filter((command) => command && command.enabled !== false)
    .map((command) => normalizeCParticlePreviewCommand(command, signValues, commandMaskValues, resources))
    .filter(Boolean);
}

function collectCParticlePreviewForceWarnings(project) {
  const resources = Array.isArray(project?.forceResources) ? project.forceResources : [];
  const warnings = [];
  const missingTexture = (Array.isArray(project?.forceCommands) ? project.forceCommands : []).some((command) => {
    if (command?.enabled === false || command?.force?.type !== 'Texture') return false;
    const resource = resources.find((item) => item.id === command.force?.parameters?.resourceRef);
    return !getCParticleTexturePreview(resource);
  });
  if (missingTexture) {
    warnings.push({
      key: 'cparticle-force-preview:Texture',
      message: 'Texture 需要上传可采样纹理才能在 Web 预览中模拟；Kotlin 仍按声明的 ResourceLocation 生成。'
    });
  }
  const hasFluidFlow = (Array.isArray(project?.forceCommands) ? project.forceCommands : []).some((command) => (
    command?.enabled !== false && command?.force?.type === 'FluidFlow'
  ));
  if (hasFluidFlow) {
    warnings.push({
      key: 'cparticle-force-preview:FluidFlow',
      message: 'FluidFlow 需要客户端注册三维资源绑定；Web 预览不会用二维纹理伪造流场。'
    });
  }
  return warnings;
}

function normalizeCParticlePreviewCommand(command, signValues, commandMaskValues, resources) {
  const force = command.force && typeof command.force === 'object' ? command.force : command;
  const forceType = String(force.type || '');
  const params = force.parameters && typeof force.parameters === 'object'
    ? force.parameters
    : force.params && typeof force.params === 'object'
      ? force.params
      : {};
  if (!CPARTICLE_PREVIEW_SUPPORTED_FORCE_TYPES.has(forceType)) return null;
  return {
    id: command.id,
    type: forceType,
    params,
    texturePreview: forceType === 'Texture'
      ? getCParticleTexturePreview(resources.find((item) => item.id === params.resourceRef))
      : null,
    selector: normalizeCParticlePreviewSelector(command.selector, signValues, commandMaskValues)
  };
}

function normalizeCParticlePreviewSelector(rawSelector, signValues, commandMaskValues) {
  const selector = rawSelector && typeof rawSelector === 'object' ? rawSelector : {};
  const type = String(selector.type || 'All');
  return {
    type,
    sourceId: Math.trunc(Number(selector.sourceId) || 0),
    sourceMask: Math.trunc(Number(selector.sourceMask) || 0),
    sign: signValues.get(String(selector.signRef || '')) || 0,
    signMask: Math.trunc(Number(selector.signMask) || 0),
    commandMask: combineNamedIntRefs(selector.commandMaskRefs, commandMaskValues)
  };
}

function applyCParticleForceCommands(commands, particle, tick) {
  commands.forEach((command) => {
    if (particle.pathMutedIds?.includes(command.id)) return;
    if (!matchesCParticlePreviewSelector(command.selector, particle)) return;
    applyCParticleForceCommand(command, particle, tick);
  });
}

function applyCParticleForceCommand(command, particle) {
  const params = command.params && typeof command.params === 'object' ? command.params : {};
  const n = (key, fallback = 0) => numberParam(params, key, fallback);
  switch (command.type) {
    case 'Gravity':
      addInPlace(particle.vel, vecParam(params, 'accel', vec(0, -0.04, 0)));
      return;
    case 'EnvDrag': {
      const speed = vectorLength(particle.vel);
      if (speed > 0.01) {
        const multiplier = cparticleEnvDragCoefficient(n('airDensity', 1.225)) * speed;
        particle.vel.x -= multiplier * particle.vel.x;
        particle.vel.y -= multiplier * particle.vel.y;
        particle.vel.z -= multiplier * particle.vel.z;
      }
      return;
    }
    case 'ExpDrag': {
      const speed = vectorLength(particle.vel);
      const minSpeed = n('minSpeed', 0);
      if (minSpeed > 0 && speed <= minSpeed) {
        particle.vel = vec();
        return;
      }
      const damping = n('damping', 0.15);
      const dampingFactor = damping <= 0 ? 1 : Math.exp(-damping);
      const linear = n('linear', 0);
      const linearFactor = linear > 0 ? clamp(1 - linear, 0, 1) : 1;
      multiplyInPlace(particle.vel, dampingFactor * linearFactor);
      return;
    }
    case 'Wind': {
      const center = vecParam(params, 'rangeCenter');
      const relative = sub(particle.pos, center);
      const rangeSize = vecParam(params, 'rangeSize');
      const rangeMode = Math.trunc(n('rangeMode', 0));
      const inRange = rangeMode === 1
        ? dot(relative, relative) <= rangeSize.x * rangeSize.x
        : rangeMode === 2
          ? Math.abs(relative.x) <= rangeSize.x
            && Math.abs(relative.y) <= rangeSize.y
            && Math.abs(relative.z) <= rangeSize.z
          : true;
      if (!inRange) return;
      const relativeWind = sub(vecParam(params, 'wind'), particle.vel);
      const windLength = vectorLength(relativeWind);
      if (windLength > 1e-6) {
        addInPlace(
          particle.vel,
          multiply(relativeWind, cparticleEnvDragCoefficient(n('airDensity', 1.225)) * windLength)
        );
      }
      return;
    }
    case 'Vortex': {
      const axis = cparticleSafeNormalize(vecParam(params, 'axis', vec(0, 1, 0)));
      const relative = sub(particle.pos, vecParam(params, 'center'));
      const radial = sub(relative, multiply(axis, dot(relative, axis)));
      const radialLength = vectorLength(radial);
      const distance = Math.max(radialLength, n('minDistance', 0.2));
      const falloff = cparticleInversePowerFalloff(distance, n('range', 10), n('falloffPower', 2));
      const tangent = cross(axis, radial);
      const tangentLength = vectorLength(tangent);
      const tangentScale = tangentLength > 1e-9 ? n('swirlStrength', 0.8) * falloff / tangentLength : 0;
      const radialScale = radialLength > 1e-9 ? -n('radialPull', 0.35) * falloff / radialLength : 0;
      const axialScale = n('axialLift', 0) * falloff;
      particle.vel.x += tangent.x * tangentScale + radial.x * radialScale + axis.x * axialScale;
      particle.vel.y += tangent.y * tangentScale + radial.y * radialScale + axis.y * axialScale;
      particle.vel.z += tangent.z * tangentScale + radial.z * radialScale + axis.z * axialScale;
      return;
    }
    case 'Attraction': {
      const relative = sub(particle.pos, vecParam(params, 'target'));
      const towardTarget = multiply(relative, -1);
      const distance = vectorLength(towardTarget);
      if (distance > 1e-9) {
        const falloff = cparticleInversePowerFalloff(
          Math.max(distance, n('minDistance', 0.25)),
          n('range', 8),
          n('falloffPower', 2)
        );
        addInPlace(particle.vel, multiply(towardTarget, n('strength', 0.8) * falloff / distance));
      }
      return;
    }
    case 'RotationForce': {
      const relative = sub(particle.pos, vecParam(params, 'center'));
      const tangent = cross(cparticleSafeNormalize(vecParam(params, 'axis', vec(0, 1, 0))), relative);
      const tangentLength = vectorLength(tangent);
      if (tangentLength > 1e-9) {
        const falloff = cparticleInversePowerFalloff(
          vectorLength(relative),
          n('range', 8),
          n('falloffPower', 2)
        );
        addInPlace(particle.vel, multiply(tangent, n('strength', 0.35) * falloff / tangentLength));
      }
      return;
    }
    case 'Noise': {
      const time = particle.age * n('speed', 0.02);
      const seed = (Math.imul(particle.cparticleSlot | 0, 668265263) + Math.trunc(n('seedOffset', 0))) | 0;
      const frequency = n('frequency', 0.35);
      let amplitude = n('strength', 0.1);
      if (params.useLifeCurve === true) {
        amplitude *= 1 - clamp(particle.age / Math.max(1, particle.life), 0, 1);
      }
      const sampleX = particle.pos.x * frequency + time;
      const sampleY = particle.pos.y * frequency + time * 0.7;
      const sampleZ = particle.pos.z * frequency + time * 1.3;
      const noise = vec(
        cparticleValueNoise3(sampleX, sampleY, sampleZ, seed + 11) * 2 - 1,
        cparticleValueNoise3(sampleX, sampleY, sampleZ, seed + 23) * 2 - 1,
        cparticleValueNoise3(sampleX, sampleY, sampleZ, seed + 37) * 2 - 1
      );
      const noiseLength = vectorLength(noise);
      if (noiseLength > 1e-4) {
        const normalizedNoise = multiply(noise, 1 / noiseLength);
        particle.vel.x += normalizedNoise.x * amplitude;
        particle.vel.y += normalizedNoise.y * n('affectY', 1) * amplitude;
        particle.vel.z += normalizedNoise.z * amplitude;
        const clampSpeed = n('clampSpeed', 2);
        const speedSquared = dot(particle.vel, particle.vel);
        if (speedSquared > clampSpeed * clampSpeed && speedSquared > 1e-12) {
          multiplyInPlace(particle.vel, clampSpeed / Math.sqrt(speedSquared));
        }
      }
      return;
    }
    case 'FlowField': {
      const point = add(particle.pos, vecParam(params, 'worldOffset'));
      const time = particle.age * n('timeScale', 0.06) + n('phaseOffset', 0);
      const frequency = n('frequency', 0.25);
      const multiplier = 0.5 * n('amplitude', 0.15);
      particle.vel.x += (Math.sin((point.y + time) * frequency) + Math.cos((point.z - time) * frequency)) * multiplier;
      particle.vel.y += (Math.sin((point.z + time) * frequency) + Math.cos((point.x + time) * frequency)) * multiplier;
      particle.vel.z += (Math.sin((point.x - time) * frequency) + Math.cos((point.y - time) * frequency)) * multiplier;
      return;
    }
    case 'Radial': {
      const relative = sub(particle.pos, vecParam(params, 'center'));
      const distance = vectorLength(relative);
      const falloff = blenderFalloff(params, relative);
      if (distance > 1e-6 && falloff > 0) {
        let magnitude = n('strength', 1) * falloff;
        if (params.inverseSquare === true) magnitude /= Math.max(distance * distance, 1e-6);
        addInPlace(particle.vel, multiply(relative, magnitude / distance));
      }
      return;
    }
    case 'DirectionalWind': {
      const axis = cparticleSafeNormalize(vecParam(params, 'axis', vec(0, 1, 0)));
      const relative = sub(particle.pos, vecParam(params, 'center'));
      addInPlace(particle.vel, multiply(axis, n('strength', 1) * blenderFalloff(params, relative, axis)));
      return;
    }
    case 'BlenderVortex': {
      const axis = cparticleSafeNormalize(vecParam(params, 'axis', vec(0, 1, 0)));
      const relative = sub(particle.pos, vecParam(params, 'center'));
      const radial = sub(relative, multiply(axis, dot(relative, axis)));
      const radialLength = vectorLength(radial);
      if (radialLength > 1e-6) {
        const tangent = cross(axis, radial);
        const tangentLength = Math.max(vectorLength(tangent), 1e-6);
        const falloff = blenderFalloff(params, relative, axis);
        particle.vel.x += tangent.x / tangentLength * n('tangentialStrength', 1) * falloff
          - radial.x / radialLength * n('radialStrength', 0) * falloff
          - particle.vel.x * n('velocityCompensation', 0) * falloff;
        particle.vel.y += tangent.y / tangentLength * n('tangentialStrength', 1) * falloff
          - radial.y / radialLength * n('radialStrength', 0) * falloff
          - particle.vel.y * n('velocityCompensation', 0) * falloff;
        particle.vel.z += tangent.z / tangentLength * n('tangentialStrength', 1) * falloff
          - radial.z / radialLength * n('radialStrength', 0) * falloff
          - particle.vel.z * n('velocityCompensation', 0) * falloff;
      }
      return;
    }
    case 'Magnetic': {
      const axis = cparticleSafeNormalize(vecParam(params, 'axis', vec(0, 1, 0)));
      const relative = sub(particle.pos, vecParam(params, 'center'));
      const fieldMode = String(params.fieldMode || 'LINE');
      const rawField = fieldMode === 'PLANE'
        ? axis
        : fieldMode === 'POINT'
          ? relative
          : cross(axis, relative);
      const fieldLength = vectorLength(rawField);
      if (fieldLength > 1e-6) {
        const field = multiply(
          rawField,
          n('strength', 1) * blenderFalloff(params, relative, axis) / fieldLength
        );
        const oldVelocity = { ...particle.vel };
        addInPlace(particle.vel, cross(oldVelocity, field));
      }
      return;
    }
    case 'Harmonic': {
      const relative = sub(particle.pos, vecParam(params, 'center'));
      const distance = vectorLength(relative);
      const falloff = blenderFalloff(params, relative);
      if (distance > 1e-6 && falloff > 0) {
        const displacement = distance - n('restLength', 0);
        const springScale = -n('stiffness', 1) * falloff * displacement / distance;
        const damping = n('damping', 0);
        const oldVelocity = { ...particle.vel };
        particle.vel.x += relative.x * springScale - oldVelocity.x * damping;
        particle.vel.y += relative.y * springScale - oldVelocity.y * damping;
        particle.vel.z += relative.z * springScale - oldVelocity.z * damping;
      }
      return;
    }
    case 'VelocityDrag': {
      const speed = vectorLength(particle.vel);
      if (speed > 1e-6) {
        const falloff = blenderFalloff(params, particle.pos);
        if (params.exact !== false) {
          const factor = (n('damping', 0) + n('strength', 0) * speed) * falloff;
          particle.vel.x -= particle.vel.x / speed * speed * factor;
          particle.vel.y -= particle.vel.y / speed * speed * factor;
          particle.vel.z -= particle.vel.z / speed * speed * factor;
        } else {
          multiplyInPlace(particle.vel, Math.exp(-n('damping', 0) * falloff));
        }
      }
      return;
    }
    case 'Charge': {
      const relative = sub(particle.pos, vecParam(params, 'center'));
      const distance = vectorLength(relative);
      const falloff = blenderFalloff(params, relative);
      if (distance > 1e-6 && falloff > 0) {
        const charge = Number.isFinite(particle.charge) ? particle.charge : n('defaultCharge', 0);
        addInPlace(particle.vel, multiply(relative, charge * n('strength', 1) * falloff / distance));
      }
      return;
    }
    case 'LennardJones': {
      const relative = sub(particle.pos, vecParam(params, 'center'));
      const distance = vectorLength(relative);
      if (distance > 1e-6) {
        const ratio = n('sourceRadius', 0) / distance;
        const sixth = ratio * ratio * ratio * ratio * ratio * ratio;
        const force = Math.min(-sixth * (1 - sixth) / distance, 2)
          * n('strength', 1)
          * blenderFalloff(params, relative);
        addInPlace(particle.vel, multiply(relative, force / distance));
      }
      return;
    }
    case 'Turbulence': {
      const time = particle.age * n('timeScale', 0);
      const seed = Math.trunc(n('seed', 0));
      const scale = Math.max(n('size', 1), 1e-4);
      const strength = n('strength', 0.1) * blenderFalloff(params, particle.pos);
      const x = particle.pos.x / scale;
      const y = particle.pos.y / scale;
      const z = particle.pos.z / scale;
      particle.vel.x += (cparticleValueNoise3(x + time, y, z, seed) * 2 - 1) * strength;
      particle.vel.y += (cparticleValueNoise3(y + time, z, x, seed + 17) * 2 - 1) * strength;
      particle.vel.z += (cparticleValueNoise3(z + time, x, y, seed + 31) * 2 - 1) * strength;
      return;
    }
    case 'Texture': {
      if (!command.texturePreview) return;
      const falloff = blenderFalloff(params, particle.pos);
      const strength = n('strength', 1) * falloff;
      if (String(params.mode || 'VECTOR') === 'GRADIENT') {
        const nabla = Math.max(n('nabla', 0.01), 1e-6);
        const positiveX = cparticleTextureLuminance(sampleCParticleTexture(command.texturePreview, particle.pos.x + nabla, particle.pos.z));
        const negativeX = cparticleTextureLuminance(sampleCParticleTexture(command.texturePreview, particle.pos.x - nabla, particle.pos.z));
        const positiveZ = cparticleTextureLuminance(sampleCParticleTexture(command.texturePreview, particle.pos.x, particle.pos.z + nabla));
        const negativeZ = cparticleTextureLuminance(sampleCParticleTexture(command.texturePreview, particle.pos.x, particle.pos.z - nabla));
        const scale = strength / (2 * nabla);
        particle.vel.x += (positiveX - negativeX) * scale;
        particle.vel.z += (positiveZ - negativeZ) * scale;
        return;
      }
      const sample = sampleCParticleTexture(command.texturePreview, particle.pos.x, particle.pos.z);
      particle.vel.x += (sample[0] * 2 - 1) * strength;
      particle.vel.y += (sample[1] * 2 - 1) * strength;
      particle.vel.z += (sample[2] * 2 - 1) * strength;
      return;
    }
    default:
      return;
  }
}

function sampleCParticleTexture(preview, x, z) {
  const u = x - Math.floor(x);
  const v = z - Math.floor(z);
  const sampleX = clamp(Math.trunc(u * preview.width), 0, preview.width - 1);
  const sampleY = clamp(Math.trunc(v * preview.height), 0, preview.height - 1);
  const offset = (sampleY * preview.width + sampleX) * 4;
  return [
    preview.pixels[offset] / 255,
    preview.pixels[offset + 1] / 255,
    preview.pixels[offset + 2] / 255,
    preview.pixels[offset + 3] / 255
  ];
}

function cparticleTextureLuminance(sample) {
  return (sample[0] + sample[1] + sample[2]) / 3;
}

function blenderFalloff(params, relative, axisOverride = null) {
  const distance = vectorLength(relative);
  if (!Number.isFinite(distance)) return 0;
  const axis = cparticleSafeNormalize(axisOverride || vecParam(params, 'falloffAxis', vec(0, 0, 1)));
  const axisLength = vectorLength(axis);
  const shape = String(params.shape || 'SPHERE');
  const zDirection = String(params.zDirection || 'BOTH');
  if (axisLength <= 1e-9 && (shape !== 'SPHERE' || zDirection !== 'BOTH')) return 0;
  const axial = axisLength > 1e-9 ? dot(relative, axis) / axisLength : 0;
  if ((zDirection === 'POSITIVE' && axial < 0) || (zDirection === 'NEGATIVE' && axial > 0)) return 0;
  const factor = shape === 'TUBE'
    ? Math.sqrt(Math.max(distance * distance - axial * axial, 0))
    : shape === 'CONE'
      ? Math.acos(clamp(axial / Math.max(distance, 1e-6), -1, 1)) * (180 / Math.PI)
      : distance;
  const minDistance = toFiniteNumber(params.minDistance, 0);
  const maxDistance = params.maxDistance === null || params.maxDistance === ''
    ? -1
    : toFiniteNumber(params.maxDistance, -1);
  if (maxDistance >= 0 && factor > maxDistance) return 0;
  if (factor < minDistance) return 1;
  const power = Math.max(toFiniteNumber(params.power, 2), 0);
  return clamp(Math.pow(Math.max(1 + factor - minDistance, 1e-6), -power), 0, 1);
}

function cparticleEnvDragCoefficient(airDensity) {
  return 0.5 * airDensity * 0.01 * 0.01 * 0.05;
}

function cparticleSafeNormalize(value) {
  const length = vectorLength(value);
  return Number.isFinite(length) && length > 1e-9 ? multiply(value, 1 / length) : vec();
}

function cparticleInversePowerFalloff(distance, scale, power) {
  const normalizedDistance = Math.max(distance, 0) / Math.max(scale, 1e-9);
  const safePower = Math.max(power, 1);
  const powered = safePower === 2
    ? normalizedDistance * normalizedDistance
    : Math.pow(normalizedDistance, safePower);
  return 1 / (1 + powered);
}

function cparticleFade(value) {
  return value * value * value * (value * (value * 6 - 15) + 10);
}

function cparticleHash3(ix, iy, iz, seed) {
  let hash = (
    Math.imul(ix | 0, 374761393)
    + Math.imul(iy | 0, 668265263)
    + Math.imul(iz | 0, 2147483647)
    + Math.imul(seed | 0, 374761)
  ) | 0;
  hash = Math.imul((hash ^ (hash >>> 13)) | 0, 1274126177) | 0;
  hash = (hash ^ (hash >>> 16)) | 0;
  return (hash & 0x7fffffff) / 2147483647;
}

function cparticleValueNoise3(x, y, z, seed) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const z0 = Math.floor(z);
  const u = cparticleFade(x - x0);
  const v = cparticleFade(y - y0);
  const w = cparticleFade(z - z0);
  const n000 = cparticleHash3(x0, y0, z0, seed);
  const n100 = cparticleHash3(x0 + 1, y0, z0, seed);
  const n010 = cparticleHash3(x0, y0 + 1, z0, seed);
  const n110 = cparticleHash3(x0 + 1, y0 + 1, z0, seed);
  const n001 = cparticleHash3(x0, y0, z0 + 1, seed);
  const n101 = cparticleHash3(x0 + 1, y0, z0 + 1, seed);
  const n011 = cparticleHash3(x0, y0 + 1, z0 + 1, seed);
  const n111 = cparticleHash3(x0 + 1, y0 + 1, z0 + 1, seed);
  const nx00 = mix(n000, n100, u);
  const nx10 = mix(n010, n110, u);
  const nx01 = mix(n001, n101, u);
  const nx11 = mix(n011, n111, u);
  return mix(mix(nx00, nx10, v), mix(nx01, nx11, v), w);
}

function matchesCParticlePreviewSelector(selector, particle) {
  if (!selector || selector.type === 'All') return true;
  if (selector.type === 'SourceEquals') return particle.sourceId === selector.sourceId;
  if (selector.type === 'SourceMask') {
    return (particle.sourceId & selector.sourceMask) === (selector.sourceId & selector.sourceMask);
  }
  if (selector.type === 'SignEquals') return particle.sign === selector.sign;
  if (selector.type === 'SignMask') {
    return (particle.sign & selector.signMask) === (selector.sign & selector.signMask);
  }
  if (selector.type === 'CommandMask') return (particle.commandMask & selector.commandMask) !== 0;
  return false;
}

function makeSignSet(values) {
  if (!Array.isArray(values) || !values.length) return null;
  const set = new Set();
  values.forEach((value) => {
    const sign = Math.trunc(Number(value));
    if (Number.isFinite(sign)) set.add(sign);
  });
  return set.size ? set : null;
}

function normalizeCommandType(type) {
  const text = String(type || '').trim();
  return COMMAND_ALIASES[text] || text || 'drag';
}

function applyCommandQueues(queues, particle, tick) {
  queues.forEach((queue) => {
    if (queue.signs && !queue.signs.has(particle.sign)) return;
    queue.commands.forEach((command) => {
      if (particle.pathMutedIds?.includes(command.id)) return;
      if (particle.age < Math.trunc(Number(command.tick || 0))) return;
      applyCommand(command, particle, tick);
    });
  });
}

function applyCommand(command, particle, tick) {
  const params = command.params && typeof command.params === 'object' ? command.params : command;
  const n = (key, fallback = 0) => numberParam(params, key, fallback);
  switch (command.type) {
    case 'drag': {
      const damping = Math.max(0, n('damping', 0.15));
      const minSpeed = Math.max(0, n('minSpeed', 0));
      const speed = vectorLength(particle.vel);
      if (minSpeed > 0 && speed <= minSpeed) {
        particle.vel = vec();
        return;
      }
      const factor = Math.exp(-damping);
      multiplyInPlace(particle.vel, factor * clamp(1 - Math.max(0, n('linear', 0)), 0, 1));
      return;
    }
    case 'gravity':
      particle.vel.y -= Math.max(0, n('gravity', 0.04));
      return;
    case 'velocity_add':
      addInPlace(particle.vel, vecParam(params, 'delta'));
      return;
    case 'velocity_scale': {
      const scale = vecParam(params, 'scale', vec(1, 1, 1));
      particle.vel.x *= scale.x;
      particle.vel.y *= scale.y;
      particle.vel.z *= scale.z;
      return;
    }
    case 'attraction': {
      const target = vecParam(params, 'target');
      const delta = sub(target, particle.pos);
      const dist = Math.max(vectorLength(delta), Math.max(EPSILON, n('minDistance', 0.25)));
      const strength = n('strength', 0.8) * inversePowerFalloff(dist, n('range', 8), n('falloffPower', 2));
      addInPlace(particle.vel, multiply(delta, strength / dist));
      return;
    }
    case 'orbit':
      applyOrbitCommand(particle, params);
      return;
    case 'noise':
      applyNoiseCommand(particle, params);
      return;
    case 'flow_field':
      applyFlowFieldCommand(particle, params, tick);
      return;
    case 'vortex':
      applyVortexCommand(particle, params);
      return;
    case 'rotation_force':
      applyRotationForceCommand(particle, params);
      return;
    case 'toroidal_circulation':
      applyToroidalCommand(particle, params);
      return;
    case 'distortion':
      applyDistortionCommand(particle, params, tick);
      return;
    case 'inherit_velocity':
      applyInheritVelocityCommand(particle, params);
      return;
    case 'lifetime_motion':
      applyLifetimeMotionCommand(particle, params);
      return;
    default:
      return;
  }
}

function applyOrbitCommand(particle, params) {
  const center = vecParam(params, 'center');
  const axis = normalize(vecParam(params, 'axis', vec(0, 1, 0)));
  const rel = sub(particle.pos, center);
  const axial = multiply(axis, dot(rel, axis));
  const radial = sub(rel, axial);
  const radius = vectorLength(radial);
  if (radius < EPSILON) return;
  const radialUnit = multiply(radial, 1 / radius);
  const tangent = normalize(cross(axis, radialUnit));
  addInPlace(particle.vel, multiply(tangent, numberParam(params, 'angularSpeed', 0.35)));
  addInPlace(particle.vel, multiply(radialUnit, (numberParam(params, 'radius', radius) - radius) * numberParam(params, 'radialCorrect', 0.25)));
}

function applyNoiseCommand(particle, params) {
  const strength = numberParam(params, 'strength', 0.03);
  const frequency = numberParam(params, 'frequency', 0.15);
  const speed = numberParam(params, 'speed', 0.12);
  const t = particle.age * speed;
  const nx = valueNoise(particle.pos.x * frequency + t, particle.pos.y * frequency, particle.pos.z * frequency, particle.seed + 11) * 2 - 1;
  const ny = valueNoise(particle.pos.y * frequency + t, particle.pos.z * frequency, particle.pos.x * frequency, particle.seed + 23) * 2 - 1;
  const nz = valueNoise(particle.pos.z * frequency + t, particle.pos.x * frequency, particle.pos.y * frequency, particle.seed + 37) * 2 - 1;
  const lifeScale = params.useLifeCurve === false ? 1 : 1 - clamp(particle.age / Math.max(1, particle.life), 0, 1);
  addInPlace(particle.vel, multiply(normalize(vec(nx, ny * numberParam(params, 'affectY', 1), nz)), strength * lifeScale));
  clampVelocity(particle.vel, Math.max(0, numberParam(params, 'clampSpeed', 0.8)));
}

function applyFlowFieldCommand(particle, params, tick) {
  const amp = numberParam(params, 'amplitude', 0.15) * 0.5;
  const frequency = numberParam(params, 'frequency', 0.25);
  const t = tick * numberParam(params, 'timeScale', 0.06) + numberParam(params, 'phaseOffset', 0);
  const offset = vecParam(params, 'worldOffset');
  const p = add(particle.pos, offset);
  particle.vel.x += (Math.sin((p.y + t) * frequency) + Math.cos((p.z - t) * frequency)) * amp;
  particle.vel.y += (Math.sin((p.z + t) * frequency) + Math.cos((p.x + t) * frequency)) * amp;
  particle.vel.z += (Math.sin((p.x - t) * frequency) + Math.cos((p.y - t) * frequency)) * amp;
}

function applyVortexCommand(particle, params) {
  const center = vecParam(params, 'center');
  const axis = normalize(vecParam(params, 'axis', vec(0, 1, 0)));
  const rel = sub(particle.pos, center);
  const axial = multiply(axis, dot(rel, axis));
  const radial = sub(rel, axial);
  const radius = vectorLength(radial);
  if (radius < EPSILON) return;
  const falloff = inversePowerFalloff(radius, numberParam(params, 'range', 10), numberParam(params, 'falloffPower', 2));
  const radialUnit = multiply(radial, 1 / radius);
  const tangent = normalize(cross(axis, radialUnit));
  addInPlace(particle.vel, multiply(tangent, numberParam(params, 'swirlStrength', 0.8) * falloff));
  addInPlace(particle.vel, multiply(radialUnit, -numberParam(params, 'radialPull', 0.35) * falloff));
  addInPlace(particle.vel, multiply(axis, numberParam(params, 'axialLift', 0) * falloff));
}

function applyRotationForceCommand(particle, params) {
  const center = vecParam(params, 'center');
  const axis = normalize(vecParam(params, 'axis', vec(0, 1, 0)));
  const rel = sub(particle.pos, center);
  const radial = sub(rel, multiply(axis, dot(rel, axis)));
  const radius = vectorLength(radial);
  if (radius < EPSILON) return;
  const tangent = normalize(cross(axis, radial));
  const falloff = inversePowerFalloff(radius, numberParam(params, 'range', 8), numberParam(params, 'falloffPower', 2));
  addInPlace(particle.vel, multiply(tangent, numberParam(params, 'strength', 0.35) * falloff));
}

function applyToroidalCommand(particle, params) {
  const center = vecParam(params, 'center');
  const axis = normalize(vecParam(params, 'axis', vec(0, 1, 0)));
  const rel = sub(particle.pos, center);
  const axial = dot(rel, axis);
  const radial = sub(rel, multiply(axis, axial));
  const radialLength = vectorLength(radial);
  if (radialLength < EPSILON) return;
  const radialUnit = multiply(radial, 1 / radialLength);
  const tangent = normalize(cross(axis, radialUnit));
  const ringRadius = numberParam(params, 'ringRadius', 3);
  const radialDelta = radialLength - ringRadius;
  const falloff = inversePowerFalloff(Math.hypot(radialDelta, axial), Math.max(numberParam(params, 'radialThickness', 1.2), numberParam(params, 'axialThickness', 0.8)), 2);
  addInPlace(particle.vel, multiply(tangent, numberParam(params, 'circulationStrength', 0.35) * falloff));
  addInPlace(particle.vel, multiply(radialUnit, numberParam(params, 'outwardStrength', 0) * falloff));
  addInPlace(particle.vel, multiply(axis, numberParam(params, 'upwardStrength', 0) * falloff));
  addInPlace(particle.vel, multiply(radialUnit, -radialDelta * numberParam(params, 'followStrength', 0.12) * falloff));
}

function applyDistortionCommand(particle, params, tick) {
  const center = vecParam(params, 'center');
  const axis = normalize(vecParam(params, 'axis', vec(0, 1, 0)));
  const rel = sub(particle.pos, center);
  const axial = multiply(axis, dot(rel, axis));
  const radial = sub(rel, axial);
  const radius = vectorLength(radial);
  if (radius < EPSILON) return;
  const radialUnit = multiply(radial, 1 / radius);
  const tangent = normalize(cross(axis, radialUnit));
  const phase = tick * numberParam(params, 'timeScale', 0.1) + numberParam(params, 'phaseOffset', 0) + particle.seed * 0.001;
  const wave = Math.sin((radius + phase) * numberParam(params, 'frequency', 0.25));
  addInPlace(particle.vel, multiply(radialUnit, wave * numberParam(params, 'radialStrength', 0.35)));
  addInPlace(particle.vel, multiply(axis, wave * numberParam(params, 'axialStrength', 0.25)));
  addInPlace(particle.vel, multiply(tangent, wave * numberParam(params, 'tangentialStrength', 0)));
}

function applyInheritVelocityCommand(particle, params) {
  const mode = String(params.mode || 'INITIAL');
  if (mode === 'INITIAL' && particle.age > 1) return;
  const source = vecParam(params, 'source');
  const mask = vecParam(params, 'axisMask', vec(1, 1, 1));
  const lifeWeight = clamp(numberParam(params, 'overLifetime', 1), 0, 1);
  const factor = numberParam(params, 'multiplier', 1) * lifeWeight;
  particle.vel.x += source.x * mask.x * factor;
  particle.vel.y += source.y * mask.y * factor;
  particle.vel.z += source.z * mask.z * factor;
  clampVelocity(particle.vel, numberParam(params, 'maxContributionSpeed', 0));
}

function applyLifetimeMotionCommand(particle, params) {
  const force = vecParam(params, 'force');
  const velocity = vecParam(params, 'velocity');
  addInPlace(particle.vel, force);
  const mode = String(params.velocityMode || 'ADD');
  if (mode === 'OVERRIDE') particle.vel = { ...velocity };
  else if (mode === 'MULTIPLY') {
    particle.vel.x *= velocity.x;
    particle.vel.y *= velocity.y;
    particle.vel.z *= velocity.z;
  } else {
    addInPlace(particle.vel, velocity);
  }
  clampVelocity(particle.vel, numberParam(params, 'maxVelocityDeltaPerTick', 0));
}

function createEmitterSnapshotContext(card) {
  const render = card?.render || {};
  const particle = card?.particle || {};
  const curves = card?.curves || {};
  const scaleMode = render.scaleMode === 'uniform_xy' ? 'uniform_xy' : 'xyz';
  const sizeSyncAxes = curves.size?.syncAxes === true;
  const rotationSyncAxes = curves.rotation?.syncAxes === true;
  const colorGradientEnabled = particle.colorGradientEnabled !== false;
  const context = {
    enabled: card?.enabled !== false,
    effectClass: render.effectClass,
    textureSheet: render.textureSheet,
    billboardMode: render.billboardMode,
    scalePivot: render.scalePivot || 'CENTER',
    scalePivotOffset: particleScalePivotOffset(render.scalePivot),
    followMotion: render.followMotion === true,
    axis: render.axis || { x: 0, y: 1, z: 0 },
    roll: Number(render.roll || 0),
    yaw: Number(render.yaw || 0),
    pitch: Number(render.pitch || 0),
    relativeRotation: render.relativeRotation === true,
    alpha: Number(render.alpha ?? 100) / 100,
    light: Number(render.light ?? 15),
    scaleMode,
    baseScale: render.baseScale || {},
    sizeSyncAxes,
    rotationSyncAxes,
    cparticleEnabled: card?.cparticleEnabled === true || card?.useGPU === true,
    colorStart: hexToRgb(particle.colorStart),
    colorEnd: hexToRgb(colorGradientEnabled ? particle.colorEnd : particle.colorStart),
    curves: {
      sizeX: prepareEnabledCurve(curves.size?.x, 1),
      sizeY: prepareEnabledCurve(sizeSyncAxes ? curves.size?.x : curves.size?.y, 1),
      opacity: prepareEnabledCurve(curves.opacity, 100),
      light: prepareEnabledCurve(curves.light, Number(render.light ?? 15)),
      color: prepareColorCurve(curves.color, colorGradientEnabled),
      roll: prepareEnabledCurve(curves.rotation?.roll, 0),
      yaw: prepareEnabledCurve(rotationSyncAxes ? curves.rotation?.roll : curves.rotation?.yaw, 0),
      pitch: prepareEnabledCurve(rotationSyncAxes ? curves.rotation?.roll : curves.rotation?.pitch, 0)
    },
    visualSamplesByLife: null,
    sparseVisualSamples: null
  };
  const lifeMin = Math.max(1, Math.trunc(Number(particle.lifeMin) || 1));
  const lifeMax = Math.max(lifeMin, Math.trunc(Number(particle.lifeMax) || lifeMin));
  const lifeCount = lifeMax - lifeMin + 1;
  const estimatedSamples = ((lifeMin + lifeMax + 2) * lifeCount) / 2;
  if (estimatedSamples <= MAX_PREWARM_VISUAL_SAMPLES) {
    context.visualSamplesByLife = [];
    for (let life = lifeMin; life <= lifeMax; life += 1) {
      const samples = new Array(life + 1);
      for (let age = 0; age <= life; age += 1) {
        samples[age] = buildParticleVisualSample(age, life, context);
      }
      context.visualSamplesByLife[life] = samples;
    }
  } else {
    context.sparseVisualSamples = new Map();
  }
  return context;
}

function hasBirthRenderContextBinding(card) {
  return Object.entries(card?.bindings || {}).some(([path, source]) => (
    String(source || '').trim()
      && BIRTH_RENDER_CONTEXT_BINDING_PATHS.some((root) => path === root || path.startsWith(`${root}.`))
  ));
}

function makeRenderPlanSignature(project, variables = {}, tick = 0) {
  const dynamicContext = (Array.isArray(project?.emitters) ? project.emitters : []).some((card) => (
    Object.values(card?.bindings || {}).some((source) => /\b(?:tick|progress|random)\b/.test(String(source || '')))
  ));
  return JSON.stringify({
    parameters: project?.parameters || {},
    runtimeVariables: variables,
    runtimeTick: dynamicContext ? tick : 0,
    emitters: Array.isArray(project?.emitters) ? project.emitters : [],
    deathRespawn: project.deathRespawn,
    forceCommands: Array.isArray(project?.forceCommands) ? project.forceCommands : [],
    forceResources: (Array.isArray(project?.forceResources) ? project.forceResources : []).map((resource) => ({
      id: resource.id,
      kind: resource.kind,
      location: resource.location,
      fileName: resource.fileName,
      imageWidth: resource.imageWidth,
      imageHeight: resource.imageHeight,
      dataSize: String(resource.dataUrl || '').length
    }))
  });
}

function resolveParticleRenderContext(particle, plan) {
  if (particle.previewSpawnRenderContext) return particle.previewSpawnRenderContext;
  if (particle.previewRenderPlan !== plan) {
    particle.previewRenderPlan = plan;
    particle.previewRenderContext = plan.contexts.get(particle.cardId) || null;
  }
  return particle.previewRenderContext;
}

function resolveEffectSignature(contexts) {
  const names = new Set();
  contexts.forEach((context) => {
    if (context?.enabled && context.textureSheet !== 'NO_RENDER' && context.effectClass) {
      names.add(String(context.effectClass));
    }
  });
  return Array.from(names).sort().join('|');
}

function resolveTextureSheet(contexts) {
  const names = new Set();
  contexts.forEach((context) => {
    if (context?.enabled && context.textureSheet !== 'NO_RENDER') {
      names.add(String(context.textureSheet || 'PARTICLE_SHEET_TRANSLUCENT'));
    }
  });
  return Array.from(names).sort().join('|');
}

function canUseBillboardBuffers(contexts) {
  let ok = true;
  contexts.forEach((context) => {
    if (!ok || !context?.enabled || context.textureSheet === 'NO_RENDER') return;
    if (context.billboardMode === 'none' || context.billboardMode === 'axis_billboard') ok = false;
  });
  return ok;
}

function createRenderBuffers(capacity) {
  return {
    capacity,
    positions: new Float32Array(capacity * 3),
    prevPositions: new Float32Array(capacity * 3),
    colors: new Float32Array(capacity * 3),
    alphas: new Float32Array(capacity),
    sizes: new Float32Array(capacity),
    scaleXs: new Float32Array(capacity),
    scaleYs: new Float32Array(capacity),
    rolls: new Float32Array(capacity),
    scalePivots: new Int8Array(capacity * 2),
    lifeProgresses: new Float32Array(capacity)
  };
}

function ensureRenderBuffers(runtime, count) {
  if (runtime.renderBuffers.capacity >= count) return;
  let capacity = runtime.renderBuffers.capacity || 256;
  while (capacity < count) capacity = Math.ceil(capacity * 1.5);
  runtime.renderBuffers = createRenderBuffers(capacity);
}

function writeParticlePreviewData(particle, context, buffers, index, groupScale = 1) {
  const visual = getParticleVisualSample(particle, context);
  const sx = particle.baseSize * visual.sizeScaleX * groupScale;
  const sy = particle.baseSize * visual.sizeScaleY * groupScale;
  const offset = index * 3;
  buffers.positions[offset] = particle.pos.x;
  buffers.positions[offset + 1] = particle.pos.y;
  buffers.positions[offset + 2] = particle.pos.z;
  buffers.prevPositions[offset] = particle.prev.x;
  buffers.prevPositions[offset + 1] = particle.prev.y;
  buffers.prevPositions[offset + 2] = particle.prev.z;
  writeParticlePreviewColor(buffers.colors, offset, visual);
  buffers.alphas[index] = visual.alpha;
  buffers.sizes[index] = Math.max(0.001, Math.max(0.01, sx, sy) * 1.6);
  buffers.scaleXs[index] = Math.max(0.001, sx * 1.6);
  buffers.scaleYs[index] = Math.max(0.001, sy * 1.6);
  buffers.rolls[index] = visual.roll;
  buffers.scalePivots[index * 2] = context.scalePivotOffset[0];
  buffers.scalePivots[index * 2 + 1] = context.scalePivotOffset[1];
  buffers.lifeProgresses[index] = visual.lifeProgress;
}

function particleToPreviewPoint(particle, context, groupScale = 1) {
  const point = particle.previewPoint || (particle.previewPoint = {});
  const visual = getParticleVisualSample(particle, context);
  const sx = particle.baseSize * visual.sizeScaleX * groupScale;
  const sy = particle.baseSize * visual.sizeScaleY * groupScale;
  point.r = visual.r;
  point.g = visual.g;
  point.b = visual.b;
  point.x = particle.pos.x;
  point.y = particle.pos.y;
  point.z = particle.pos.z;
  point.prevX = particle.prev.x;
  point.prevY = particle.prev.y;
  point.prevZ = particle.prev.z;
  point.alpha = visual.alpha;
  point.light = visual.light;
  point.effectClass = context.effectClass;
  point.textureSheet = context.textureSheet;
  point.billboardMode = context.billboardMode;
  point.scalePivot = context.scalePivot;
  point.followMotion = context.followMotion;
  point.axis = context.axis;
  const relativeRotation = context.relativeRotation
    ? resolveRelativeParticleRotation(particle.spawnPos)
    : null;
  point.roll = visual.roll + (relativeRotation?.roll || 0);
  point.yaw = visual.yaw;
  point.pitch = visual.pitch + (relativeRotation?.pitch || 0);
  point.pathRotation = particle.pathRotation;
  point.prevPathRotation = particle.prevPathRotation;
  if (particle.lastPathRotation) {
    point.billboardMode = 'none';
    Object.assign(point, particle.lastPathRotation);
  }
  point.scaleX = sx;
  point.scaleY = sy;
  point.size = Math.max(0.01, sx, sy);
  point.age = particle.age;
  point.life = particle.life;
  point.seed = particle.seed;
  return point;
}

function getParticleVisualSample(particle, context) {
  const life = particle.life > 0 ? particle.life : 1;
  const rawAge = particle.age | 0;
  const age = rawAge < 0 ? 0 : (rawAge > life ? life : rawAge);
  if (context.visualSamplesByLife) {
    let samples = context.visualSamplesByLife[life];
    if (!samples) {
      samples = new Array(life + 1);
      context.visualSamplesByLife[life] = samples;
    }
    let sample = samples[age];
    if (sample) return sample;
    sample = buildParticleVisualSample(age, life, context);
    samples[age] = sample;
    return sample;
  }
  const sparse = context.sparseVisualSamples || (context.sparseVisualSamples = new Map());
  const key = life * 100001 + age;
  let sample = sparse.get(key);
  if (sample) return sample;
  sample = buildParticleVisualSample(age, life, context);
  if (sparse.size >= MAX_SPARSE_VISUAL_SAMPLES) {
    const first = sparse.keys().next();
    if (!first.done) sparse.delete(first.value);
  }
  sparse.set(key, sample);
  return sample;
}

function buildParticleVisualSample(age, life, context) {
  const lifeProgress = clamp(age / life, 0, 1);
  const agePercent = lifeProgress * 100;
  const scaleMode = context.scaleMode;
  const baseScale = context.baseScale;
  const sizeCurveX = Math.max(0, samplePreparedCurve(context.curves.sizeX, agePercent, 1));
  const sizeCurveY = Math.max(0, samplePreparedCurve(context.curves.sizeY, agePercent, 1));
  const light = context.cparticleEnabled
    ? clamp(context.light, -1, 15)
    : clamp(samplePreparedCurve(context.curves.light, agePercent, context.light), -1, 15);
  const factor = previewLightFactor(light);
  const rotation = sampleRotation(context, context.cparticleEnabled ? 0 : agePercent);
  const colorProgress = clamp(samplePreparedCurve(context.curves.color, agePercent, 0), 0, 1);
  return {
    r: clamp(mix(context.colorStart.r, context.colorEnd.r, colorProgress) * factor, 0, 255) / 255,
    g: clamp(mix(context.colorStart.g, context.colorEnd.g, colorProgress) * factor, 0, 255) / 255,
    b: clamp(mix(context.colorStart.b, context.colorEnd.b, colorProgress) * factor, 0, 255) / 255,
    alpha: clamp(context.alpha * (samplePreparedCurve(context.curves.opacity, agePercent, 100) / 100), 0, 1),
    light,
    roll: rotation.roll,
    yaw: rotation.yaw,
    pitch: rotation.pitch,
    sizeScaleX: Math.max(0, Number(baseScale.x ?? 1)) * sizeCurveX,
    sizeScaleY: Math.max(0, Number((scaleMode === 'xyz' ? baseScale.y : baseScale.x) ?? 1)) * sizeCurveY,
    lifeProgress
  };
}

function writeParticlePreviewColor(target, offset, visual) {
  target[offset] = visual.r;
  target[offset + 1] = visual.g;
  target[offset + 2] = visual.b;
}

function previewLightFactor(light) {
  return light < 0 ? 0.62 : 0.5 + clamp(light, 0, 15) / 30;
}

function sampleRotation(context, agePercent) {
  const rollCurve = samplePreparedCurve(context.curves.roll, agePercent, 0);
  const yawCurve = samplePreparedCurve(context.curves.yaw, agePercent, 0);
  const pitchCurve = samplePreparedCurve(context.curves.pitch, agePercent, 0);
  return {
    roll: context.roll + rollCurve,
    yaw: context.billboardMode === 'none' ? context.yaw + yawCurve : 0,
    pitch: context.billboardMode === 'none' ? context.pitch + pitchCurve : 0
  };
}

function prepareCurve(curve, fallback = 0) {
  const frames = Array.isArray(curve?.keyframes)
    ? curve.keyframes.slice().sort((a, b) => Number(a.time || 0) - Number(b.time || 0))
    : [];
  return {
    mode: curve?.mode,
    defaultValue: Number(curve?.defaultValue ?? fallback),
    frames
  };
}

function prepareEnabledCurve(curve, fallback = 0) {
  return prepareCurve(curve?.enabled === true ? curve : null, fallback);
}

function prepareColorCurve(curve, gradientEnabled) {
  if (!gradientEnabled) return prepareCurve(null, 0);
  if (curve?.enabled === true) return prepareCurve(curve, 0);
  return prepareCurve({
    mode: 'linear',
    defaultValue: 0,
    keyframes: [
      { time: 0, value: 0 },
      { time: 100, value: 1 }
    ]
  }, 0);
}

export function samplePreparedCurve(curve, percent, fallback = 0) {
  const frames = curve?.frames || [];
  if (!frames.length) return Number(curve?.defaultValue ?? fallback);
  if (frames.length === 1) return Number(frames[0].value ?? fallback);
  const t = clamp(percent, 0, 100);
  if (t <= Number(frames[0].time || 0)) return Number(frames[0].value ?? fallback);
  const last = frames[frames.length - 1];
  if (t >= Number(last.time || 0)) return Number(last.value ?? fallback);
  for (let i = 1; i < frames.length; i += 1) {
    const prev = frames[i - 1];
    const next = frames[i];
    if (t > Number(next.time || 0)) continue;
    if (curve?.mode === 'bezier') return sampleBezierSegment(prev, next, t);
    const start = Number(prev.time || 0);
    const span = Math.max(0.0001, Number(next.time || 0) - start);
    const alpha = (t - start) / span;
    return mix(Number(prev.value || 0), Number(next.value || 0), alpha);
  }
  return Number(last.value ?? fallback);
}


function buildEmitterSolidOrSurface(card, count) {
  const { type, box, sphere, sphereSurface } = card.emitter;
  if (type === 'box') {
    return (box.surface ? getCubeSurfaceLocations : getCubeSolidLocations)(box.x, box.y, box.z, count);
  }
  if (type === 'sphere') return getBallSolidLocations(sphere.r, count);
  if (type === 'sphere_surface') return getBallSurfaceLocations(sphereSurface.r, count);
  return null;
}

function sampleEmitterPoint(card, builderPoints) {
  const type = card.emitter?.type || 'point';
  const offset = vectorFrom(card.emitter?.offset);
  if (type === 'point') return { ...offset };
  if (type === 'points_builder') {
    const source = Array.isArray(builderPoints) ? builderPoints : [];
    const point = source[randomInt(0, source.length - 1)];
    return add(vectorFrom(point), offset);
  }
  const sampled = buildEmitterSolidOrSurface(card, 1);
  if (sampled?.length) return add(sampled[0], offset);
  if (type === 'line') {
    const dir = normalize(vectorFrom(card.emitter?.line?.dir, vec(1, 0, 0)));
    const count = Math.max(1, Math.trunc(Number(card.particle?.countMax || 1)));
    return add(multiply(dir, randomInt(0, count - 1) * Number(card.emitter?.line?.step || 0.2)), offset);
  }
  if (type === 'circle') {
    const angle = previewRandom() * Math.PI * 2;
    const r = Number(card.emitter?.circle?.r || 1);
    return add(rotateFromYAxis(vec(Math.cos(angle) * r, 0, Math.sin(angle) * r), vectorFrom(card.emitter?.circle?.axis, vec(0, 1, 0))), offset);
  }
  if (type === 'arc') {
    const arc = card.emitter?.arc || {};
    const start = Math.min(Number(arc.start || 0), Number(arc.end || 0)) * Math.PI / 180;
    const end = Math.max(Number(arc.start || 0), Number(arc.end || 0)) * Math.PI / 180;
    const angle = random(start, end) + Number(arc.rotate || 0) * Math.PI / 180;
    const r = Number(arc.r || 1);
    return add(rotateFromYAxis(vec(Math.cos(angle) * r, 0, Math.sin(angle) * r), vectorFrom(arc.axis, vec(0, 1, 0))), offset);
  }
  if (type === 'spiral') {
    const spiral = card.emitter?.spiral || {};
    const t = previewRandom();
    const radius = mix(Number(spiral.startR || 0.5), Number(spiral.endR || 2.5), Math.pow(t, Number(spiral.rBias || 1)));
    const height = Math.pow(t, Number(spiral.hBias || 1)) * Number(spiral.height || 2);
    const angle = t * Number(spiral.rotateSpeed || 0.35) * Math.PI * 8;
    return add(rotateFromYAxis(vec(Math.cos(angle) * radius, height, Math.sin(angle) * radius), vectorFrom(spiral.axis, vec(0, 1, 0))), offset);
  }
  const ring = card.emitter?.ring || {};
  const angle = previewRandom() * Math.PI * 2;
  const radius = Number(ring.r || 1) + (previewRandom() - 0.5) * Number(ring.thickness || 0);
  return add(rotateFromYAxis(vec(Math.cos(angle) * radius, 0, Math.sin(angle) * radius), vectorFrom(ring.axis, vec(0, 1, 0))), offset);
}

function getBuilderPointsForTick(card, tickCache, shapeCache, parameters) {
  if (card?.emitter?.type !== 'points_builder') return null;
  const id = String(card?.id || '');
  const cacheKey = id || card;
  if (!tickCache.has(cacheKey)) {
    tickCache.set(cacheKey, getCachedBuilderPoints(card, shapeCache, parameters));
  }
  return tickCache.get(cacheKey);
}

function getCachedBuilderPoints(card, shapeCache, parameters) {
  const id = String(card?.id || '');
  const builderState = card?.emitter?.builderState || {};
  const signature = JSON.stringify({ builderState, parameters: parameters || {} });
  const cacheKey = id || signature;
  const cached = shapeCache?.get(cacheKey);
  if (cached?.signature === signature) return cached.points;
  const { value: points, usedRandom } = trackPreviewRandom(() => {
    try {
      return evaluatePointsProject(builderState, { parameters }).map((point) => vectorFrom(point));
    } catch {
      return [];
    }
  });
  if (!usedRandom) shapeCache?.set(cacheKey, { signature, points });
  return points;
}

function sampleVelocity(card, spawnPos) {
  const particle = card.particle || {};
  const offset = vectorFrom(card.emitter?.offset);
  const mode = particle.velocityMode || particle.velMode;
  let direction;
  if (mode === 'spawn_inward' || mode === 'spawn_in') direction = sub(offset, spawnPos);
  else if (mode === 'spawn_relative' || mode === 'spawn_rel') direction = sub(spawnPos, offset);
  else direction = vectorFrom(particle.velocity || particle.vel);
  const randomSpread = vectorFrom(particle.velocityRandom || particle.velRandom);
  direction = add(direction, vec(
    random(-randomSpread.x, randomSpread.x),
    random(-randomSpread.y, randomSpread.y),
    random(-randomSpread.z, randomSpread.z)
  ));
  const speedMin = Math.max(0, Number(particle.speedMin ?? particle.velSpeedMin ?? 0));
  const speedMax = Math.max(speedMin, Number(particle.speedMax ?? particle.velSpeedMax ?? speedMin));
  const speed = random(speedMin, speedMax);
  return vectorLength(direction) < EPSILON ? vec() : multiply(normalize(direction), speed);
}

export function resolveRelativeParticleRotation(direction) {
  const value = vectorFrom(direction);
  if (vectorLength(value) < EPSILON) return { roll: 0, yaw: 0, pitch: 0 };
  const degrees = 180 / Math.PI;
  return {
    roll: Math.atan2(-value.x, Math.hypot(value.y, value.z)) * degrees,
    yaw: 0,
    pitch: Math.atan2(value.z, value.y) * degrees
  };
}

function rotateFromYAxis(value, axis) {
  const target = normalize(axis);
  const up = vec(0, 1, 0);
  const c = clamp(dot(up, target), -1, 1);
  if (c > 1 - EPSILON) return value;
  if (c < -1 + EPSILON) return vec(value.x, -value.y, -value.z);
  const k = normalize(cross(up, target));
  const s = Math.sqrt(1 - c * c);
  return add(add(multiply(value, c), multiply(cross(k, value), s)), multiply(k, dot(k, value) * (1 - c)));
}

function numberParam(params, key, fallback = 0) {
  const value = params?.[key];
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function vecParam(params, prefix, fallback = vec()) {
  return vec(
    numberParam(params, `${prefix}X`, fallback.x),
    numberParam(params, `${prefix}Y`, fallback.y),
    numberParam(params, `${prefix}Z`, fallback.z)
  );
}

function vectorFrom(raw, fallback = vec()) {
  return vec(
    Number.isFinite(Number(raw?.x)) ? Number(raw.x) : fallback.x,
    Number.isFinite(Number(raw?.y)) ? Number(raw.y) : fallback.y,
    Number.isFinite(Number(raw?.z)) ? Number(raw.z) : fallback.z
  );
}

function vec(x = 0, y = 0, z = 0) {
  return { x, y, z };
}

function add(a, b) {
  return vec(a.x + b.x, a.y + b.y, a.z + b.z);
}

function sub(a, b) {
  return vec(a.x - b.x, a.y - b.y, a.z - b.z);
}

function multiply(value, scalar) {
  return vec(value.x * scalar, value.y * scalar, value.z * scalar);
}

function addInPlace(target, value) {
  target.x += value.x;
  target.y += value.y;
  target.z += value.z;
}

function multiplyInPlace(target, scalar) {
  target.x *= scalar;
  target.y *= scalar;
  target.z *= scalar;
}

function dot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a, b) {
  return vec(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
}

function vectorLength(value) {
  return Math.hypot(value.x, value.y, value.z);
}

function normalize(value) {
  const length = vectorLength(value);
  return length < EPSILON ? vec() : multiply(value, 1 / length);
}

function clampVelocity(value, maxSpeed) {
  if (!(maxSpeed > 0)) return;
  const speed = vectorLength(value);
  if (speed > maxSpeed) multiplyInPlace(value, maxSpeed / speed);
}

function inversePowerFalloff(distance, range, power) {
  const safeRange = Math.max(EPSILON, Number(range) || 1);
  const safePower = Math.max(1, Number(power) || 1);
  return 1 / (1 + Math.pow(distance / safeRange, safePower));
}

function valueNoise(x, y, z, seed) {
  const n = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + seed * 0.001) * 43758.5453;
  return n - Math.floor(n);
}

function interpolateHex(startHex, endHex, alpha, light = 15) {
  const start = hexToRgb(startHex);
  const end = hexToRgb(endHex);
  const factor = light < 0 ? 0.62 : 0.5 + clamp(light, 0, 15) / 30;
  const r = clamp(mix(start.r, end.r, alpha) * factor, 0, 255);
  const g = clamp(mix(start.g, end.g, alpha) * factor, 0, 255);
  const b = clamp(mix(start.b, end.b, alpha) * factor, 0, 255);
  return rgbToHex(r, g, b);
}

function hexToRgb(hex) {
  const text = /^#[0-9a-fA-F]{6}$/.test(String(hex || '')) ? String(hex).slice(1) : 'ffffff';
  const value = Number.parseInt(text, 16);
  return {
    r: (value >> 16) & 255,
    g: (value >> 8) & 255,
    b: value & 255
  };
}

function rgbToHex(r, g, b) {
  const toHex = (value) => Math.round(clamp(value, 0, 255)).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function random(min, max) {
  return min + (max - min) * previewRandom();
}

function randomInt(min, max) {
  return Math.floor(random(min, max + 1));
}

function mix(a, b, alpha) {
  return a + (b - a) * alpha;
}

function clamp(value, min, max) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return min;
  return Math.max(min, Math.min(max, numeric));
}
