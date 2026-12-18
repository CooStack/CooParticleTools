import assert from 'node:assert/strict';
import test from 'node:test';
import { createEmitterCard, createGeneratorProject, normalizeGeneratorProject } from '../src/modules/generator/defaults.js';
import { generateEmitterKotlin } from '../src/modules/generator/codegen.js';
import { createGeneratorPreviewRuntime } from '../src/modules/generator/preview-simulation.js';

function oneParticle(id, offset) {
  return createEmitterCard({
    id,
    emitter: { type: 'point', offset },
    emission: { mode: 'once', startTick: 0, endTick: -1 },
    particle: { countMin: 1, countMax: 1, lifeMin: 20, lifeMax: 20, speedMin: 0, speedMax: 0 }
  });
}

function sharedProject() {
  return createGeneratorProject({
    sharedGpuSpace: { enabled: true, translation: { x: 10 } },
    emitters: [oneParticle('x', { x: 1 }), oneParticle('y', { y: 1 })],
    rootLifecycle: { mode: 'interval_n_tick', intervalTick: 1, maxTick: 2 },
    doTick: { actions: [
      { kind: 'translate', vector: { x: 3, y: 4 }, from: 1 },
      { kind: 'rotate', vector: { z: 90 }, from: 1 },
      { kind: 'scaleBy', amount: 2, from: 1 }
    ] }
  });
}

test('shared GPU transforms both existing particles and respects the stop tick', () => {
  const project = sharedProject();
  const preview = createGeneratorPreviewRuntime();
  const position = () => preview.getParticleStates().map(({ position: { x, y, z } }) => [x, y, z].map(Math.round));
  preview.step(project);
  assert.deepEqual(position(), [[11, 0, 0], [10, 1, 0]]);
  const initialSize = preview.snapshot(project)[0].size;
  preview.step(project);
  assert.deepEqual(position(), [[13, 6, 0], [11, 4, 0]]);
  assert.ok(preview.getParticleStates().every(particle => particle.useGPU && particle.age === 2));
  assert.equal(preview.snapshot(project)[0].size, initialSize * 2);
  preview.step(project);
  assert.deepEqual(position(), [[13, 6, 0], [11, 4, 0]]);
  preview.seek(project, 0);
  assert.deepEqual(position(), [[11, 0, 0], [10, 1, 0]]);
});

test('pos and delay are readable and writable Tick variables in both emitter modes', () => {
  for (const shared of [false, true]) {
    const card = oneParticle('point', { x: 0 });
    card.emission.mode = 'continuous';
    const project = createGeneratorProject({
      sharedGpuSpace: { enabled: shared },
      emitters: [card],
      rootLifecycle: { mode: 'interval', intervalTick: 1 },
      doTick: { actions: [
        { kind: 'set', target: 'delay', expressions: { value: 'if (tick == 0) 2 else delay' } },
        { kind: 'set', target: 'pos', expressions: { value: 'if (tick == 0) Vec3(2, 0, 0) else pos + Vec3(1, 0, 0)' } }
      ] }
    });
    const preview = createGeneratorPreviewRuntime();
    preview.step(project, 3);
    assert.deepEqual(preview.getParticleStates().map(particle => particle.position.x), shared ? [4, 4] : [2, 4]);
    const kotlin = generateEmitterKotlin(project);
    assert.match(kotlin, /this\.delay = \(if/);
    assert.match(kotlin, /this\.pos = \(if/);
    assert.doesNotMatch(kotlin, /var pos:/);
  }
});

test('old emitter actions reopen as regular assignments without changing their preview', () => {
  const project = createGeneratorProject({
    emitters: [oneParticle('point', { x: 0 })],
    doTick: { actions: [
      { kind: 'emitterPosition', vector: { x: 3 } },
      { kind: 'emitterMove', vector: { x: 1 } }
    ] }
  });
  const reopened = normalizeGeneratorProject(project);
  assert.deepEqual(reopened.doTick.actions.map(action => [action.kind, action.target]), [['set', 'pos'], ['add', 'pos']]);
  const preview = createGeneratorPreviewRuntime();
  preview.step(reopened);
  assert.equal(preview.getParticleStates()[0].position.x, 4);
});

test('shared GPU uses the dedicated generator contract without modifying card backend flags', () => {
  const project = normalizeGeneratorProject(JSON.parse(JSON.stringify(sharedProject())));
  assert.ok(project.emitters.every(card => !card.useGPU));
  for (const [mapping, vec, world] of [['mojmap', 'Vec3', 'Level'], ['yarn', 'Vec3d', 'World']]) {
    const kotlin = generateEmitterKotlin({ ...project, kotlin: { ...project.kotlin, mapping } });
    assert.match(kotlin, new RegExp(`\\(pos: ${vec}, world: ${world}\\?\\) : AutoTransformableCParticleEmitter`));
    assert.match(kotlin, /space = CParticleEmitterSpace\.LOCAL/);
    assert.match(kotlin, /this\.pos = this\.pos\.add\(10\.0, 0\.0, 0\.0\)/);
    assert.match(kotlin, /genParticles\(lerpProgress: Float\): List<Pair<ControlableCParticleData, RelativeLocation>>/);
    assert.match(kotlin, /if \(this\.tick >= 1\) \{ emitterRotation = Quaternionf\(emitterRotation\)\.mul\(Quaternionf\(\)\.rotationXYZ/);
    assert.match(kotlin, /scale = \(scale \* 2\.0\)\.coerceIn/);
    assert.doesNotMatch(kotlin, /singleParticleAction|override fun moveSingleParticleWithVelocity|ParticleCommandQueue\(/);
  }
});

test('shared GPU explicitly rejects unsupported CPU queues and death successors', () => {
  const project = sharedProject();
  project.deathRespawn.enabled = true;
  project.commandQueues[0].commands.push({ enabled: true });
  assert.throws(() => generateEmitterKotlin(project), /共享空间 GPU 不支持死亡后继[\s\S]*不执行 CPU 处理力/);
});

test('shared GPU rejects base property collisions and reserves its extra members from generated templates', () => {
  const project = sharedProject();
  project.emitters[0].externalTemplate = true;
  project.emitters[0].vars.template = 'emitterRotation';
  assert.match(generateEmitterKotlin(project), /var template1 = ControlableCParticleData/);
  project.parameters.variables = [{ name: 'scale', type: 'Double', value: 1 }];
  assert.throws(() => generateEmitterKotlin(project), /参数 scale 与共享空间 GPU 基类成员重名/);
});

test('shared GPU root interpolation matches the API for coincident points', () => {
  const project = sharedProject();
  project.interpolator.enabled = true;
  const preview = createGeneratorPreviewRuntime();
  preview.step(project);
  assert.equal(preview.getParticleCount(), 4);
});

test('legacy Emitter JS remains intact and visual actions run after it', () => {
  const project = createGeneratorProject({
    parameters: { variables: [{ name: 'phase', type: 'Double', value: 1 }] },
    doTick: { source: 'phase += 2', actions: [{ kind: 'multiply', target: 'phase', amount: 3 }] }
  });
  const reopened = normalizeGeneratorProject(JSON.parse(JSON.stringify(project)));
  const preview = createGeneratorPreviewRuntime();
  preview.step(reopened);
  assert.equal(preview.getVariables().phase, 9);
  assert.equal(reopened.doTick.source, 'phase += 2');
  assert.match(generateEmitterKotlin(reopened), /phase \+= 2[\s\S]*this\.phase \*= 3\.0/);
  assert.match(generateEmitterKotlin(reopened), /: AutoParticleEmitters\(pos, world\)/);
});
