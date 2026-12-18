import test from 'node:test';
import assert from 'node:assert/strict';
import { createGeneratorProject, createEmitterCard, normalizeGeneratorProject } from '../src/modules/generator/defaults.js';
import { generateEmitterKotlin } from '../src/modules/generator/codegen.js';
import { createGeneratorPreviewRuntime } from '../src/modules/generator/preview-simulation.js';
import { createRespawnStage, createRespawnSuccessor, copyRespawnStage, collectDeathRespawnErrors,
  respawnTemplate, createRespawnRequests, prepareGpuRespawns, activateRespawnRequest } from '../src/modules/generator/death-respawn.js';

export function respawnFixture(parentGpu = false, childGpu = false) {
  const p = createGeneratorProject();
  const root = p.emitters[0];
  root.useGPU = parentGpu;
  root.particle.countMin = root.particle.countMax = 1;
  root.particle.lifeMin = root.particle.lifeMax = 2;
  root.particle.speedMin = root.particle.speedMax = 0;
  p.rootLifecycle.mode = 'once';
  const child = createEmitterCard({ id: 'child', name: 'Child template', enabled: false, useGPU: childGpu });
  child.particle.lifeMin = child.particle.lifeMax = 3;
  child.particle.velocity = { x: 1, y: 2, z: 3 };
  p.emitters.push(child);
  p.deathRespawn.enabled = true;
  p.deathRespawn.stages = [createRespawnStage(child.id)];
  return p;
}
const parent = (p, gpu = false) => ({ cparticleEnabled: gpu, respawnConfig: p.deathRespawn, respawnCount: 0,
  pos: { x: 10, y: 20, z: 30 }, vel: { x: 2, y: 4, z: 6 }, age: 8, life: 8, sign: 7 });
const makeChild = card => ({ cparticleEnabled: card.useGPU, card, vel: { ...card.particle.velocity },
  pos: { x: 0, y: 0, z: 0 }, age: 0, life: card.particle.lifeMax, sign: card.render.sign });

test('old project migration is additive and disabled output remains identical', () => {
  const old = createGeneratorProject();
  delete old.deathRespawn;
  old.deathBehavior = { enabled: true, mode: 'respawn', legacyExtra: 17 };
  const p = normalizeGeneratorProject(old);
  assert.deepEqual(p.deathRespawn, { enabled: false, maxRespawns: 1, includeManualRemoval: true, maxPreparedParticles: 4096, stages: [] });
  assert.equal(p.deathBehavior.legacyExtra, 17);
  assert.equal(generateEmitterKotlin(old), generateEmitterKotlin(p));
  assert.doesNotMatch(generateEmitterKotlin(p), /deathCommand =/);
});
test('serialization preserves stages, sparse overrides, conditions and bindings', () => {
  const p = respawnFixture(true, false);
  const c = p.deathRespawn.stages[0].successors[0];
  c.condition = 'parentSign == 7';
  c.overrides = { age: 2, 'render.alpha': 35 };
  c.bindings = { 'render.alpha': '42.0' };
  const round = normalizeGeneratorProject(JSON.parse(JSON.stringify(p)));
  assert.deepEqual(round.deathRespawn, p.deathRespawn);
});
test('stage copying isolates nested overrides and refreshes IDs', () => {
  const stage = createRespawnStage('child');
  stage.successors[0].overrides['particle.velocity'] = { x: 1, y: 0, z: 0 };
  const copy = copyRespawnStage(stage);
  assert.notEqual(stage.id, copy.id);
  assert.notEqual(stage.successors[0].id, copy.successors[0].id);
  copy.successors[0].overrides['particle.velocity'].x = 4;
  assert.equal(stage.successors[0].overrides['particle.velocity'].x, 1);
});
test('overrides do not mutate templates and replace conflicting bindings', () => {
  const p = respawnFixture();
  p.emitters[1].bindings = { 'render.alpha': '80.0', 'particle.velocity.x': '4.0' };
  const c = p.deathRespawn.stages[0].successors[0];
  c.overrides = { 'render.alpha': 50, 'particle.velocity': { x: 1, y: 2, z: 3 } };
  c.bindings = { 'render.alpha': '20.0' };
  const before = JSON.stringify(p);
  const effective = respawnTemplate(p, c);
  assert.equal(effective.bindings['render.alpha'], '20.0');
  assert.equal(effective.bindings['particle.velocity.x'], undefined);
  effective.particle.velocity.x = 99;
  assert.equal(JSON.stringify(p), before);
});
test('stages advance, siblings share generation, exhausted stages end', () => {
  const p = respawnFixture();
  p.deathRespawn.maxRespawns = 3;
  p.deathRespawn.stages.push(createRespawnStage(p.emitters[0].id));
  p.deathRespawn.stages[0].successors.push(createRespawnSuccessor('child'));
  const first = createRespawnRequests(p, parent(p), {}, makeChild);
  assert.equal(first.length, 2);
  assert.deepEqual(first.map(r => r.particle.respawnCount), [1, 1]);
  const second = createRespawnRequests(p, first[0].particle, {}, makeChild);
  assert.equal(second[0].particle.card.id, p.emitters[0].id);
  assert.equal(second[0].particle.respawnCount, 2);
  assert.deepEqual(createRespawnRequests(p, second[0].particle, {}, makeChild), []);
  p.deathRespawn.stages.reverse();
  assert.equal(createRespawnRequests(p, parent(p), {}, makeChild)[0].particle.card.id, p.emitters[0].id);
});
test('zero and generation limits, CALL and QUEUE match API', () => {
  const p = respawnFixture();
  assert.equal(createRespawnRequests(p, parent(p), {}, makeChild, 'CALL').length, 1);
  p.deathRespawn.includeManualRemoval = false;
  assert.deepEqual(createRespawnRequests(p, parent(p), {}, makeChild, 'CALL'), []);
  assert.deepEqual(createRespawnRequests(p, parent(p), {}, makeChild, 'QUEUE'), []);
  p.deathRespawn.maxRespawns = 0;
  assert.deepEqual(createRespawnRequests(p, parent(p), {}, makeChild), []);
  assert.deepEqual(collectDeathRespawnErrors(p), []);
});
test('death position, fixed world position, offset and real velocity inheritance', () => {
  const p = respawnFixture();
  const source = parent(p);
  const c = p.deathRespawn.stages[0].successors[0];
  let r = createRespawnRequests(p, source, {}, makeChild)[0];
  assert.deepEqual(activateRespawnRequest(r, source).pos, source.pos);
  c.positionMode = 'absolute'; c.position = { x: 1, y: 2, z: 3 };
  r = createRespawnRequests(p, source, {}, makeChild)[0];
  assert.deepEqual(activateRespawnRequest(r, source).pos, c.position);
  c.positionMode = 'offset'; c.inheritVelocity = 0.5;
  r = createRespawnRequests(p, source, {}, makeChild)[0];
  source.pos.x = 50; source.vel.x = 10;
  const active = activateRespawnRequest(r, source);
  assert.deepEqual(active.pos, { x: 51, y: 22, z: 33 });
  assert.deepEqual(active.vel, { x: 6, y: 4, z: 6 });
});
test('GPU BFS fixes tree once and stops at CPU leaf', () => {
  const p = respawnFixture(true, true);
  p.deathRespawn.maxRespawns = 3;
  p.deathRespawn.stages.push(createRespawnStage(p.emitters[0].id), createRespawnStage('child'));
  p.emitters[0].useGPU = false;
  const source = parent(p, true);
  let calls = 0;
  prepareGpuRespawns(p, source, {}, card => { calls++; return makeChild(card); });
  assert.equal(calls, 2);
  assert.equal(source.preparedCount, 2);
  const gpu = source.preparedRespawns[0].particle;
  assert.equal(gpu.preparedRespawns[0].particle.cparticleEnabled, false);
  assert.equal(gpu.preparedRespawns[0].particle.preparedRespawns, undefined);
  p.emitters[1].particle.velocity.x = 77;
  assert.equal(gpu.vel.x, 1);
  assert.equal(createRespawnRequests(p, gpu.preparedRespawns[0].particle, {}, makeChild)[0].particle.vel.x, 77);
});
test('GPU preparation budget counts all branches, including CPU leaves', () => {
  const p = respawnFixture(true, false);
  p.deathRespawn.stages[0].successors.push(createRespawnSuccessor('child'));
  p.deathRespawn.maxPreparedParticles = 1;
  assert.throws(() => prepareGpuRespawns(p, parent(p, true), {}, makeChild), /maxPreparedParticles/);
});
test('birth vs death context conditions and project variables use typed expression engine', () => {
  const p = respawnFixture(true, false);
  p.parameters.variables.push({ id: 'threshold', name: 'threshold', type: 'Int', value: 5 });
  const c = p.deathRespawn.stages[0].successors[0];
  c.condition = 'parentSign > threshold && parentAge == 8 && preparingGpu';
  assert.deepEqual(collectDeathRespawnErrors(p), []);
  assert.equal(createRespawnRequests(p, parent(p, true), { threshold: 5 }, makeChild).length, 1);
  assert.equal(createRespawnRequests(p, parent(p, false), { threshold: 5 }, makeChild).length, 0);
});
test('reachable GPU death-time conditions error; CPU boundary allows dynamic evaluation', () => {
  const p = respawnFixture(true, false);
  const c = p.deathRespawn.stages[0].successors[0];
  c.conditionTiming = 'death';
  assert.match(collectDeathRespawnErrors(p).join(), /GPU 父粒子不支持死亡时条件/);
  c.conditionTiming = 'configuration';
  p.deathRespawn.maxRespawns = 2;
  p.deathRespawn.stages.push(createRespawnStage('child'));
  p.deathRespawn.stages[1].successors[0].conditionTiming = 'death';
  assert.deepEqual(collectDeathRespawnErrors(p), []);
  p.emitters[1].useGPU = true;
  assert.match(collectDeathRespawnErrors(p).join(), /GPU 父粒子不支持死亡时条件/);
});
test('invalid refs, unsupported fields, integer limits, excess stages block export', () => {
  const p = respawnFixture();
  p.deathRespawn.maxRespawns = -1;
  p.deathRespawn.maxPreparedParticles = 1.5;
  p.deathRespawn.stages[0].successors[0].templateId = 'missing';
  assert.throws(() => generateEmitterKotlin(p), /模板引用已失效/);
  p.deathRespawn.stages[0].successors[0].templateId = 'child';
  p.deathRespawn.maxRespawns = 1; p.deathRespawn.maxPreparedParticles = 4096;
  p.deathRespawn.stages[0].successors[0].overrides['gpu.charge'] = 2;
  assert.match(collectDeathRespawnErrors(p).join(), /普通粒子不支持 GPU 属性/);
  p.deathRespawn.stages.push(createRespawnStage('child'));
  assert.match(collectDeathRespawnErrors(p).join(), /阶段数超过/);
});
for (const rootGpu of [false, true]) for (const childGpu of [false, true]) {
  test(`preview ${rootGpu ? 'GPU' : 'CPU'} -> ${childGpu ? 'GPU' : 'CPU'} preserves backend and generation`, () => {
    const p = respawnFixture(rootGpu, childGpu);
    const rt = createGeneratorPreviewRuntime();
    rt.step(p, 2);
    if (rootGpu && !childGpu) {
      assert.equal(rt.getParticleStates().length, 0);
      rt.step(p, 2);
    }
    const particles = rt.getParticleStates();
    assert.equal(particles.length, 1);
    assert.equal(particles[0].useGPU, childGpu);
    assert.equal(particles[0].respawnCount, 1);
    assert.equal(particles[0].life, 3);
    rt.step(p, 5);
    assert.equal(rt.getParticleStates().length, 0);
  });
  for (const mapping of ['mojmap', 'yarn']) test(`Kotlin ${mapping}: ${rootGpu} -> ${childGpu}`, () => {
    const p = respawnFixture(rootGpu, childGpu);
    p.kotlin.mapping = mapping;
    const c = p.deathRespawn.stages[0].successors[0];
    c.positionMode = 'offset'; c.position.y = 0.5; c.inheritVelocity = 0.3;
    c.overrides = { age: 'parentRespawnCount + 1', 'particle.lifeMin': 9, 'particle.lifeMax': 9 };
    const code = generateEmitterKotlin(p);
    assert.match(code, /deathCommand = ParticleDeathCommand\(maxRespawns = 1/);
    assert.match(code, /val parentRespawnCount = respawnCount/);
    assert.match(code, /when \(parentRespawnCount\)/);
    assert.match(code, /respawnAtDeath\(respawn1Template, offset = Vec3/);
    assert.match(code, /inheritVelocity = \(0.3\).toDouble\(\)/);
    assert.doesNotMatch(code, /position \+.*offset/);
    assert.ok(code.includes(childGpu ? 'val respawn1Template = ControlableCParticleData()' : 'val respawn1Template = ControlableParticleData()'));
    assert.match(code, /else -> Unit/);
    if (!childGpu) assert.doesNotMatch(code.slice(code.indexOf('val respawn1Template'), code.indexOf('override fun doTick')), /blockCollision =/);
  });
}
test('preview CPU observes template edits at death while GPU uses prepared data', () => {
  for (const gpu of [false, true]) {
    const p = respawnFixture(gpu, true);
    const rt = createGeneratorPreviewRuntime();
    rt.step(p);
    p.emitters[1].particle.lifeMin = p.emitters[1].particle.lifeMax = 12;
    rt.step(p);
    assert.equal(rt.getParticleStates()[0].life, gpu ? 3 : 12);
  }
});
test('signs and selectors are not rewritten; CPU sibling profile survives cloning', () => {
  const p = respawnFixture();
  p.emitters[1].render.sign = 37;
  p.deathRespawn.stages[0].successors.push(createRespawnSuccessor('child'));
  p.deathRespawn.stages[0].successors[1].overrides['render.alpha'] = 20;
  const before = JSON.stringify(p);
  const code = generateEmitterKotlin(p);
  assert.equal(JSON.stringify(p), before);
  assert.match(code, /sign = 37/);
  assert.match(code, /RespawnParticleData.*profile/);
  assert.match(code, /override fun clone\(\): RespawnParticleData/);
  assert.doesNotMatch(code, /data ===|data == template/);
});
