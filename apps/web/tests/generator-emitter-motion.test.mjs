import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmitterCard, createGeneratorProject, normalizeGeneratorProject } from '../src/modules/generator/defaults.js';
import { createEmitterMotionPresets } from '../src/modules/generator/emitter-preview-motion.js';
import { buildPathSampler, evaluateParticlePath } from '../src/modules/generator/path.js';
import { createGeneratorPreviewRuntime } from '../src/modules/generator/preview-simulation.js';
import { generateEmitterKotlin } from '../src/modules/generator/codegen.js';

const preset = id => createEmitterMotionPresets().find(entry => entry.id === id).path;

for (const useGPU of [false, true]) {
  test(`${useGPU ? 'GPU' : 'CPU'} motion moves only that emitter's new births`, () => {
    const card = createEmitterCard({ id: 'moving', useGPU });
    const fixed = createEmitterCard({ id: 'fixed', useGPU });
    for (const emitter of [card, fixed]) {
      emitter.particle.countMin = emitter.particle.countMax = 1;
      emitter.particle.lifeMin = emitter.particle.lifeMax = 20;
      emitter.particle.speedMin = emitter.particle.speedMax = 0;
      emitter.physics.gravity = 0;
    }
    card.emitter.offset = { x: 10, y: 0, z: 0 };
    card.previewMotion = { ...preset('ping-pong'), enabled: true, playPeriodTicks: 4 };
    const project = createGeneratorProject({ emitters: [card, fixed] });
    const preview = createGeneratorPreviewRuntime();
    preview.step(project, 5);
    const particles = preview.getParticleStates();
    assert.deepEqual(particles.filter(p => p.cardId === card.id).map(p => p.position.x), [10, 11.5, 13, 11.5, 10]);
    assert.deepEqual(particles.filter(p => p.cardId === fixed.id).map(p => p.position.x), [0, 0, 0, 0, 0]);
    assert.deepEqual(preview.getEmitterPosition(card.id), { base: card.emitter.offset, position: card.emitter.offset });
    preview.reset();
    assert.equal(preview.getEmitterPosition(card.id), undefined);
  });
}

test('motion survives a project round trip without entering Kotlin generation', () => {
  const project = createGeneratorProject();
  const kotlin = generateEmitterKotlin(project);
  const card = project.emitters[0];
  card.previewMotion = { ...preset('ring'), enabled: true };
  const restored = normalizeGeneratorProject(JSON.parse(JSON.stringify(project)));
  assert.deepEqual(restored.emitters[0].previewMotion, card.previewMotion);
  assert.equal(restored.emitters[0].path.enabled, false);
  assert.equal(generateEmitterKotlin(restored), kotlin);
  delete card.previewMotion;
  assert.equal(normalizeGeneratorProject(project).emitters[0].previewMotion.enabled, false);
  card.previewMotion = { enabled: true, points: [null, null] };
  assert.equal(normalizeGeneratorProject(project).emitters[0].previewMotion.enabled, false);
});

test('line holds at its endpoint and ring closes at the loop boundary', () => {
  const line = preset('line');
  assert.equal(evaluateParticlePath(line, 100, 40).position.x, 3);
  const ring = preset('ring');
  const sampler = buildPathSampler(ring);
  const start = evaluateParticlePath(ring, 0, 40, sampler).position;
  const beforeWrap = evaluateParticlePath(ring, 39.99, 40, sampler).position;
  assert.ok(Math.hypot(start.x - beforeWrap.x, start.z - beforeWrap.z) < 0.01);
  assert.deepEqual(evaluateParticlePath(ring, 40, 40, sampler).position, start);
});
