import assert from 'node:assert/strict';
import test from 'node:test';
import { createEmitterCard, createGeneratorProject } from '../src/modules/generator/defaults.js';
import { generateEmitterKotlin } from '../src/modules/generator/codegen.js';
import { createPathPresets } from '../src/modules/generator/path.js';
import { createGeneratorPreviewRuntime, firstPreviewEmissionTick } from '../src/modules/generator/preview-simulation.js';

function emitter(id, count, emission) {
  return createEmitterCard({
    id,
    emission,
    particle: { countMin: count, countMax: count, lifeMin: 80, lifeMax: 80 }
  });
}

test('preview seeking includes the displayed tick, replays deterministically, and honors parent emission', () => {
  const card = emitter('pulse', 1, { mode: 'burst', startTick: 30, burstInterval: 12 });
  const project = createGeneratorProject({ emitters: [card] });
  const runtime = createGeneratorPreviewRuntime();
  assert.equal(firstPreviewEmissionTick(card, project.rootLifecycle), 30);
  assert.equal(firstPreviewEmissionTick(card, { mode: 'once', intervalTick: 7 }), null);
  assert.equal(firstPreviewEmissionTick(card, { mode: 'interval_n_tick', intervalTick: 7, maxTick: 35 }), null);
  assert.equal(firstPreviewEmissionTick(card, { mode: 'interval', intervalTick: 7 }), 35);
  runtime.seek(project, 2);
  assert.equal(runtime.getPreviewTick(), 2);
  assert.equal(runtime.getParticleCount(), 0);
  runtime.seek(project, 30);
  assert.equal(runtime.getPreviewTick(), 30);
  const first = runtime.getParticleStates();
  assert.equal(first.length, 1);
  runtime.seek(project, 41);
  assert.equal(runtime.getParticleCount(), 1);
  runtime.seek(project, 42);
  assert.equal(runtime.getParticleCount(), 2);
  runtime.seek(project, 2);
  assert.equal(runtime.getParticleCount(), 0);
  runtime.seek(project, 30);
  assert.deepEqual(runtime.getParticleStates(), first);
});

test('solo filtering leaves both the simulation and generated Kotlin intact', () => {
  const project = createGeneratorProject({
    emitters: [emitter('one', 1, { mode: 'once' }), emitter('two', 2, { mode: 'once' })]
  });
  const runtime = createGeneratorPreviewRuntime();
  const before = generateEmitterKotlin(project);
  runtime.seek(project, 2);
  assert.equal(runtime.snapshotRenderData(project).length, 3);
  assert.equal(runtime.snapshotRenderData(project, { emitterId: 'one' }).length, 1);
  assert.equal(runtime.snapshot(project, { emitterId: 'two' }).length, 2);
  assert.equal(runtime.snapshotRenderData(project).length, 3);
  assert.equal(runtime.getParticleCount(), 3);
  assert.ok(project.emitters.every(card => card.enabled));
  assert.equal(generateEmitterKotlin(project), before);
});

test('project interpolator adds moving births at fractional density and exports once for the class', () => {
  const moving = emitter('moving', 1, { mode: 'burst', startTick: 1, burstInterval: 12 });
  moving.previewMotion = createPathPresets().find(preset => preset.id === 'line').path;
  moving.previewMotion = { ...moving.previewMotion, enabled: true, playPeriodTicks: 2 };
  const staticCard = emitter('static', 1, { mode: 'once', startTick: 1 });
  const project = createGeneratorProject({ emitters: [moving, staticCard] });
  const runtime = createGeneratorPreviewRuntime();
  runtime.seek(project, 1);
  assert.equal(runtime.getParticleCount(), 2);
  assert.doesNotMatch(generateEmitterKotlin(project), /enableInterpolator|setRefiner/);
  project.interpolator = { enabled: true, refiner: 2.75 };
  runtime.reset();
  runtime.seek(project, 1);
  const movingParticles = runtime.getParticleStates().filter(particle => particle.cardId === 'moving');
  assert.ok(movingParticles.length > 2);
  assert.ok(new Set(movingParticles.map(particle => JSON.stringify(particle.position))).size > 2);
  assert.equal(runtime.getParticleCount(), movingParticles.length + 1);
  const kotlin = generateEmitterKotlin(project);
  assert.equal(kotlin.match(/enableInterpolator = true/g)?.length, 1);
  assert.equal(kotlin.match(/emittersInterpolator\.setRefiner\(2\.75\)/g)?.length, 1);
  project.emitters[0].previewMotion.enabled = false;
  assert.equal(generateEmitterKotlin(project), kotlin);
});
