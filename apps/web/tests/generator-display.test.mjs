import assert from 'node:assert/strict';
import test from 'node:test';
import { createAction, createDisplayProject, createNode } from '../src/modules/display/scene.ts';
import { normalizeGeneratorProject } from '../src/modules/generator/defaults.js';
import { generateEmitterKotlin } from '../src/modules/generator/codegen.js';
import { createGeneratorPreviewRuntime } from '../src/modules/generator/preview-simulation.js';
import { evaluateEmittedDisplay } from '../src/modules/generator/display-preview.ts';

function fixture() {
  const generator = normalizeGeneratorProject({});
  const card = generator.emitters[0];
  card.emission.endTick = 1;
  const project = createDisplayProject('Shard');
  const shard = createNode('block');
  shard.position.x = 1;
  project.nodes.push(shard);
  project.actions.push(createAction('Turn'));
  Object.assign(card.particle, {
    countMin: 1, countMax: 1, lifeMin: 3, lifeMax: 3, speedMin: 1, speedMax: 1,
    velocity: { x: 1, y: 0, z: 0 }, velocityRandom: { x: 0, y: 0, z: 0 }
  });
  Object.assign(card.displayEmission, {
    enabled: true, action: project.actions[0].id, startTick: 4,
    rotation: { x: 0, y: 0, z: 90 }, scale: { x: 2, y: 1, z: 1 },
    asset: { path: 'effects/Shard.cpd', className: 'Shard', packageName: 'effects', project }
  });
  return normalizeGeneratorProject(JSON.parse(JSON.stringify(generator)));
}

test('display births use independent ages and transforms; stopping emission leaves live instances', () => {
  const project = fixture();
  const runtime = createGeneratorPreviewRuntime();
  const at = tick => {
    runtime.seek(project, tick);
    return runtime.snapshotRenderData(project);
  };
  const points = at(1);
  assert.deepEqual(points.map(point => [point.x, point.displayTick]), [[1, 5], [0, 4]]);
  const nodes = points.flatMap(point => evaluateEmittedDisplay(point));
  assert.notEqual(nodes[0].id, nodes[1].id);
  assert.equal(nodes[0].worldPosition.y, 2);
  assert.equal(at(2).length, 2);
  assert.equal(at(3)[0].displayKey, points[1].displayKey);
  assert.equal(at(4).length, 0);
  assert.deepEqual(at(1), points);
  runtime.clearParticles();
  assert.equal(runtime.hasPendingParticles(), false);
});

test('display and particle cards coexist, and emitted instances are scoped to the generated emitter', () => {
  const project = fixture();
  project.emitters.push(normalizeGeneratorProject({}).emitters[0]);
  const runtime = createGeneratorPreviewRuntime();
  runtime.step(project);
  const points = runtime.snapshotRenderData(project);
  assert.equal(points.filter(point => point.displayEmission).length, 1);
  assert.ok(points.some(point => !point.displayEmission));
  const kotlin = generateEmitterKotlin(project);
  assert.match(kotlin, /effects\.Shard\(pos.add\(rel.toVector\(\)\), world\)/);
  assert.match(kotlin, /super.spawnParticle\(pos, lerpProgress\)/);
  assert.match(kotlin, /entity.actionTick = 4/);
  assert.match(kotlin, /emittedDisplays.forEach \{ it.remove\(\) \}/);
  project.emitters[0].displayEmission.action = 'missing';
  assert.throws(() => generateEmitterKotlin(project), /找不到展示动作/);
  project.emitters[0].displayEmission.asset = null;
  assert.throws(() => generateEmitterKotlin(project), /请选择/);
  project.emitters[0].displayEmission.enabled = false;
  assert.doesNotMatch(generateEmitterKotlin(project), /DisplayEntityManager/);
});

test('Yarn 展示发射有正确覆写和速度、姿态类型，混用映射时明确失败', () => {
  const project = fixture();
  const display = project.emitters[0].displayEmission.asset.project;
  project.kotlin.mapping = 'yarn';
  assert.throws(() => generateEmitterKotlin(project), /Shard.*使用 Mojmap，当前导出使用 Yarn/);
  display.mapping = 'yarn';
  const kotlin = generateEmitterKotlin(project);
  assert.match(kotlin, /override fun spawnParticle\(pos: Vec3d, lerpProgress: Float\) \{\n        if \(world\?\.isClient != true\) return/);
  assert.match(kotlin, /baseDir\.lengthSquared\(\).*baseDir\.normalize\(\)\.multiply\(speed\)/);
  assert.match(kotlin, /entity\.rotationDegrees = Vec3d\(0\.0, 0\.0, 90\.0\)/);
  assert.match(kotlin, /entity\.displayScale = Vec3d\(2\.0, 1\.0, 1\.0\)/);
  assert.match(kotlin, /entity\.lifetime = .*getRandomParticleMaxAge\(\)/);
  project.kotlin.mapping = 'mojmap';
  assert.throws(() => generateEmitterKotlin(project), /Shard.*使用 Yarn，当前导出使用 Mojmap/);
});
