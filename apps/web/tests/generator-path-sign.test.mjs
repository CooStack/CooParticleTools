import test from 'node:test';
import assert from 'node:assert/strict';
import { createGeneratorProject, createEmitterCard, createCParticleForceCommand, createQueueCommand, normalizeGeneratorProject } from '../src/modules/generator/defaults.js';
import { createRespawnStage, createRespawnSuccessor } from '../src/modules/generator/death-respawn.js';
import { createParticlePath, enableParticlePath, pathConflicts, collectPathErrors, scopedGpuForceSigns, pathSignValue } from '../src/modules/generator/path.js';
import { generateEmitterKotlin } from '../src/modules/generator/codegen.js';
import { createGeneratorPreviewRuntime } from '../src/modules/generator/preview-simulation.js';

function fixture(gpu = false, target = 20) {
  const project = createGeneratorProject();
  project.rootLifecycle.mode = 'once';
  project.deathBehavior.enabled = false;
  project.signs = [10, 20, 30].map(value => ({ id: `s${value}`, name: `sign${value}`, value }));
  const root = project.emitters[0];
  root.useGPU = gpu;
  root.render.sign = 10;
  root.gpu.signRef = 's10';
  root.particle.countMin = root.particle.countMax = 1;
  root.particle.lifeMin = root.particle.lifeMax = 2;
  root.particle.speedMin = root.particle.speedMax = 1;
  root.particle.velocity = { x: 1, y: 0, z: 0 };
  root.particle.velocityRandom = { x: 0, y: 0, z: 0 };
  root.path.selector = target === null ? { type: 'All', signRef: '', commandMaskRefs: [] } : { type: 'SignEquals', signRef: `s${target}`, commandMaskRefs: [] };
  root.path.progressMode = 'PARAMETER';
  root.path.playPeriodTicks = 10;
  root.path = enableParticlePath(project, root);
  const child = createEmitterCard({ id: 'child', enabled: false, useGPU: gpu });
  child.render.sign = 20;
  child.gpu.signRef = 's20';
  child.particle.lifeMin = child.particle.lifeMax = 10;
  child.particle.velocity = { x: 0, y: 2, z: 0 };
  child.physics.gravity = 0;
  project.emitters.push(child);
  project.deathRespawn.enabled = true;
  project.deathRespawn.stages = [createRespawnStage(child.id)];
  return { project, root, child };
}

test('default and legacy paths select All; zero and negative signs survive JSON roundtrip', () => {
  assert.deepEqual(createParticlePath().selector, { type: 'All', signRef: '', commandMaskRefs: [] });
  const { project, root } = fixture();
  delete root.path.selector;
  assert.deepEqual(normalizeGeneratorProject(project).emitters[0].path.selector, { type: 'All', signRef: '', commandMaskRefs: [] });
  for (const sign of [0, -7, -2147483648, 2147483647]) {
    root.path.selector = { type: 'SignEquals', sign };
    const restored = normalizeGeneratorProject(JSON.parse(JSON.stringify(project)));
    assert.equal(pathSignValue(restored, restored.emitters[0].path), sign);
    assert.equal(restored.emitters[0].path.selector.sign, undefined);
    assert.ok(restored.emitters[0].path.selector.signRef);
    assert.deepEqual(normalizeGeneratorProject(restored).emitters[0].path.selector, restored.emitters[0].path.selector);
    assert.ok(generateEmitterKotlin(restored).includes(`if (data.sign == ${sign}) ParticlePathCommand`));
  }
});

test('invalid selector modes, empty signs and non-Int signs block preview and export', () => {
  const { project, root } = fixture();
  for (const selector of [{ type: 'Unknown', sign: 7 }, ...['', '7', null, NaN, 1.5, 2147483648].map(sign => ({ type: 'SignEquals', sign }))]) {
    root.path.selector = selector;
    assert.ok(collectPathErrors(project).length);
    assert.throws(() => generateEmitterKotlin(project), /Sign|作用范围/);
    const runtime = createGeneratorPreviewRuntime();
    runtime.step(project);
    assert.equal(runtime.getTick(), 0);
  }
});

for (const gpu of [false, true]) {
  const backend = gpu ? 'GPU' : 'CPU';
  test(`${backend}: death successor enters selected Sign path while parent stays ballistic`, () => {
    const { project } = fixture(gpu);
    const runtime = createGeneratorPreviewRuntime();
    runtime.step(project);
    assert.equal(runtime.getParticleStates()[0].position.x, 1);
    runtime.step(project, 2);
    const child = runtime.getParticleStates()[0];
    assert.equal(child.sign, 20);
    assert.equal(child.respawnCount, 1);
    assert.ok(Math.abs(child.position.x - 0.3) < 1e-9);
    assert.equal(child.position.y, 0);
    const code = generateEmitterKotlin(project);
    assert.match(code, gpu ? /CParticleForce[.]Path[(].+CParticleSelector.SignEquals[(]SIGN_SIGN20[)]/ : /if [(]data.sign == 20[)] ParticlePathCommand/);
    assert.doesNotMatch(code, /particleOwner/);
  });

  test(`${backend}: selecting parent Sign lets a different-sign successor leave the path`, () => {
    const { project } = fixture(gpu, 10);
    const runtime = createGeneratorPreviewRuntime();
    runtime.step(project, 3);
    const child = runtime.getParticleStates()[0];
    assert.equal(child.sign, 20);
    assert.ok(Math.abs(child.position.x - 0.6) < 1e-9);
    assert.equal(child.position.y, 2);
    assert.equal(child.velocity.y, 2);
  });

  test(`${backend}: All follows both initial particles and death successors`, () => {
    const { project } = fixture(gpu, null);
    const runtime = createGeneratorPreviewRuntime();
    runtime.step(project);
    assert.ok(Math.abs(runtime.getParticleStates()[0].position.x - 0.3) < 1e-9);
    runtime.step(project, 2);
    assert.ok(Math.abs(runtime.getParticleStates()[0].position.x - 0.3) < 1e-9);
    assert.equal(runtime.getParticleStates()[0].position.y, 0);
    if (gpu) assert.match(generateEmitterKotlin(project), /CParticleForce[.]Path[(].+CParticleSelector.All/);
  });

  test(`${backend}: sibling overrides match actual Sign and preserve unmatched velocity`, () => {
    const { project } = fixture(gpu);
    const sibling = createRespawnSuccessor('child');
    sibling.overrides = gpu ? { 'gpu.signRef': 's30' } : { 'render.sign': 30 };
    project.deathRespawn.stages[0].successors.push(sibling);
    const runtime = createGeneratorPreviewRuntime();
    runtime.step(project, 3);
    const states = runtime.getParticleStates();
    assert.equal(states.length, 2);
    assert.equal(states.find(p => p.sign === 20).position.y, 0);
    assert.equal(states.find(p => p.sign === 30).position.y, 2);
    runtime.refreshPaths(project);
    assert.equal(runtime.getParticleStates().find(p => p.sign === 30).position.y, 2);
  });

  test(`${backend}: paused edits update matching successors without advancing time`, () => {
    const { project, root } = fixture(gpu);
    const runtime = createGeneratorPreviewRuntime();
    runtime.step(project, 3);
    root.path.points[1].position.x = 10;
    runtime.refreshPaths(project);
    assert.equal(runtime.getTick(), 3);
    assert.equal(runtime.getParticleStates()[0].position.x, 1);
    root.path.selector = { type: 'SignEquals', signRef: 's30', commandMaskRefs: [] };
    root.path.points[1].position.x = 50;
    runtime.refreshPaths(project);
    assert.equal(runtime.getParticleStates()[0].position.x, 1);
  });

  test(`${backend}: unmatched particles keep billboard settings when path facing is enabled`, () => {
    const { project, root } = fixture(gpu);
    root.path.faceMotion = true;
    const restored = normalizeGeneratorProject(project);
    assert.equal(restored.emitters[0].render.billboardMode, 'face_camera');
    const runtime = createGeneratorPreviewRuntime();
    runtime.step(restored);
    assert.equal(runtime.snapshot(restored)[0].billboardMode, 'face_camera');
    runtime.step(restored, 2);
    assert.equal(runtime.snapshot(restored)[0].billboardMode, 'none');
  });
}

test('CPU conflicts and muting use target Sign rather than the path card birth Sign', () => {
  const { project, root } = fixture();
  const queue = project.commandQueues[0];
  queue.signs = [10];
  queue.commands = [createQueueCommand('velocity_add')];
  assert.deepEqual(pathConflicts(project, root), []);
  queue.signs = [20];
  assert.equal(pathConflicts(project, root).length, 1);
  root.path = enableParticlePath(project, root);
  assert.match(generateEmitterKotlin(project), /data.sign != 20/);
  assert.equal(queue.commands[0].enabled, true);
});

test('GPU muted forces still reach unmatched disabled successor templates and overrides', () => {
  const { project, root } = fixture(true, 10);
  const command = createCParticleForceCommand('Gravity');
  project.forceCommands = [command];
  const sibling = createRespawnSuccessor('child');
  sibling.overrides = { 'gpu.signRef': 's30' };
  project.deathRespawn.stages[0].successors.push(sibling);
  root.path = enableParticlePath(project, root);
  assert.deepEqual(scopedGpuForceSigns(project, command), [20, 30]);
  const code = generateEmitterKotlin(project);
  assert.match(code, /CParticleForce.Gravity[(].+SignEquals[(]20[)]/);
  assert.match(code, /CParticleForce.Gravity[(].+SignEquals[(]30[)]/);
  assert.doesNotMatch(code, /CParticleForce.Gravity[(].+SignEquals[(]10[)]/);
  const runtime = createGeneratorPreviewRuntime();
  runtime.step(project, 3);
  assert.ok(runtime.getParticleStates().every(p => p.velocity.y < 2));
});

test('GPU same-sign particles do not duplicate scoped forces', () => {
  const { project, root } = fixture(true, 10);
  project.deathRespawn.stages[0].successors.push(createRespawnSuccessor('child'));
  const command = createCParticleForceCommand('Gravity');
  project.forceCommands = [command];
  root.path = enableParticlePath(project, root);
  assert.deepEqual(scopedGpuForceSigns(project, command), [20]);
});

test('named Sign references track declaration edits and reject removed references', () => {
  const { project, root } = fixture(true);
  const sign = project.signs.find(item => item.id === 's20');
  sign.name = 'smoke';
  sign.value = 47;
  assert.equal(pathSignValue(project, root.path), 47);
  let code = generateEmitterKotlin(project);
  assert.match(code, /SIGN_SMOKE = 47/);
  assert.match(code, /CParticleForce[.]Path[(].+SignEquals[(]SIGN_SMOKE[)]/);
  const runtime = createGeneratorPreviewRuntime();
  runtime.step(project, 3);
  assert.equal(runtime.getParticleStates()[0].sign, 47);
  assert.equal(runtime.getParticleStates()[0].position.y, 0);
  project.signs = project.signs.filter(item => item.id !== sign.id);
  assert.ok(collectPathErrors(project).some(message => /Sign/.test(message)));
  assert.throws(() => generateEmitterKotlin(project), /Sign|sign/);
});

test('legacy numeric selector reuses an existing declaration instead of duplicating it', () => {
  const { project, root } = fixture(true);
  root.path.selector = { type: 'SignEquals', sign: 20 };
  const restored = normalizeGeneratorProject(project);
  assert.equal(restored.emitters[0].path.selector.signRef, 's20');
  assert.equal(restored.signs.length, 3);
});

test('GPU commandMask targets referenced categories independently of particle Sign', () => {
  const { project, root, child } = fixture(true);
  project.commandMasks = [{ id: 'smoke', name: 'smoke_motion', value: 1 }, { id: 'spark', name: 'spark_motion', value: 4 }];
  root.path.selector = { type: 'CommandMask', signRef: '', commandMaskRefs: ['smoke', 'spark'] };
  child.gpu.commandMaskRefs = ['smoke'];
  const sibling = createRespawnSuccessor('child');
  sibling.overrides = { 'gpu.commandMaskRefs': [] };
  project.deathRespawn.stages[0].successors.push(sibling);
  root.path.faceMotion = true;
  const restored = normalizeGeneratorProject(project);
  assert.equal(restored.emitters[0].render.billboardMode, 'face_camera');
  const runtime = createGeneratorPreviewRuntime();
  runtime.step(restored, 3);
  const states = runtime.getParticleStates();
  assert.equal(states.length, 2);
  assert.ok(states.every(particle => particle.sign === 20));
  assert.deepEqual(states.map(particle => particle.position.y).sort(), [0, 2]);
  const code = generateEmitterKotlin(restored);
  assert.match(code, /CParticleForce[.]Path[(].+CParticleSelector.CommandMask[(]COMMAND_MASK_SMOKE_MOTION or COMMAND_MASK_SPARK_MOTION[)]/);
  assert.match(code, /COMMAND_MASK_SMOKE_MOTION/);
  assert.deepEqual(normalizeGeneratorProject(JSON.parse(JSON.stringify(restored))).emitters[0].path.selector, restored.emitters[0].path.selector);
  runtime.refreshPaths(restored);
  assert.deepEqual(runtime.getParticleStates().map(particle => particle.position.y).sort(), [0, 2]);
});

test('path commandMask selection rejects empty, removed, and CPU-only targets', () => {
  const { project, root } = fixture(true);
  root.path.selector = { type: 'CommandMask', commandMaskRefs: [] };
  assert.throws(() => generateEmitterKotlin(project), /commandMask/);
  root.path.selector.commandMaskRefs = ['deleted'];
  assert.throws(() => generateEmitterKotlin(project), /commandMask/);
  project.commandMasks = [{ id: 'deleted', name: 'smoke', value: 1 }];
  assert.doesNotThrow(() => generateEmitterKotlin(project));
  root.useGPU = false;
  assert.throws(() => generateEmitterKotlin(project), /仅支持 GPU/);
});

test('deleted Sign is invalid while disabled paths still retain command exclusions', () => {
  const { project, root } = fixture();
  root.path.enabled = false;
  root.path.mutedCommandIds = ['retained'];
  project.signs = [];
  assert.throws(() => generateEmitterKotlin(project), /有效的 Sign/);
});

test('GPU mask-scoped force exclusions preserve unmatched Sign groups and reject ambiguous masks', () => {
  const { project, root, child } = fixture(true);
  project.commandMasks = [{ id: 'smoke', name: 'smoke', value: 1 }];
  root.path.selector = { type: 'CommandMask', commandMaskRefs: ['smoke'] };
  child.gpu.commandMaskRefs = ['smoke'];
  const force = createCParticleForceCommand('Gravity');
  project.forceCommands = [force];
  root.path = enableParticlePath(project, root);
  assert.deepEqual(scopedGpuForceSigns(project, force), [10]);
  assert.doesNotThrow(() => generateEmitterKotlin(project));
  const sibling = createRespawnSuccessor('child');
  sibling.overrides = { 'gpu.commandMaskRefs': [] };
  project.deathRespawn.stages[0].successors.push(sibling);
  assert.throws(() => generateEmitterKotlin(project), /不同 CommandMask/);
});
