import test from 'node:test';
import assert from 'node:assert/strict';
import { createGeneratorProject, normalizeGeneratorProject } from '../src/modules/generator/defaults.js';
import { generateEmitterKotlin } from '../src/modules/generator/codegen.js';
import { createPreviewCollisionScene, normalizePreviewCollisionBlock } from '../src/modules/generator/preview-collision.js';
import { createGeneratorPreviewRuntime } from '../src/modules/generator/preview-simulation.js';

const vector = (x = 0, y = 0, z = 0) => ({ x, y, z });
const wall = (x) => normalizePreviewCollisionBlock({ id: `wall_${x}`, center: vector(x), size: vector(0.1, 10, 10) });

test('swept collision chooses the nearest thin block and leaves tangent motion intact', () => {
  const cpu = { physics: { collision: true, collisionTargets: [7] } };
  const scene = createPreviewCollisionScene([wall(5), wall(2)], [cpu]);
  const particle = { pos: vector(), vel: vector(10, 2), sign: 7, card: cpu };
  assert.equal(scene.move(particle), true);
  assert.ok(Math.abs(particle.pos.x - 1.95) < 0.00001);
  assert.ok(Math.abs(particle.pos.y - 2) < 0.00001);
  assert.deepEqual(particle.vel, vector(0, 2));
  assert.equal(scene.move({ ...particle, sign: 1 }), false);
  assert.equal(scene.move({ ...particle, cparticleEnabled: true, card: { physics: { collision: false } } }), false);
});

test('a particle spawned inside a box is pushed to its nearest surface and can move out', () => {
  const scene = createPreviewCollisionScene([wall(2)], [{ physics: { collision: true } }]);
  const particle = { pos: vector(2.01), vel: vector(1), sign: 0 };
  scene.move(particle);
  assert.ok(particle.pos.x > 3.05);
  assert.deepEqual(particle.vel, vector(1));
});

test('a corner stops both blocked axes within the same tick', () => {
  const floor = normalizePreviewCollisionBlock({ center: vector(0, -1), size: vector(10, 0.1, 10) });
  const scene = createPreviewCollisionScene([wall(2), floor], [{ physics: { collision: true } }]);
  const particle = { pos: vector(), vel: vector(4, -2, 1), sign: 0 };
  scene.move(particle);
  assert.ok(Math.abs(particle.pos.x - 1.95) < 0.00001);
  assert.ok(Math.abs(particle.pos.y + 0.95) < 0.00001);
  assert.deepEqual(particle.vel, vector(0, 0, 1));
});

test('rotated boxes stop the normal velocity and retain motion along the rotated face', () => {
  const block = normalizePreviewCollisionBlock({ ...wall(0), rotation: vector(0, 0, 45) });
  const scene = createPreviewCollisionScene([block], [{ physics: { collision: true } }]);
  const particle = { pos: vector(-2), vel: vector(4), sign: 0 };
  scene.move(particle);
  assert.ok(Math.abs(particle.vel.x - 2) < 1e-9);
  assert.ok(Math.abs(particle.vel.y + 2) < 1e-9);
  assert.ok(Math.abs((particle.pos.x + particle.pos.y) / Math.SQRT2 + 0.050001) < 1e-9);
});

for (const useGPU of [false, true]) {
  test(`${useGPU ? 'GPU' : 'CPU'} preview honors block collision during particle ticks`, () => {
    const project = createGeneratorProject({ previewCollisionBlocks: [wall(2)] });
    const card = project.emitters[0];
    card.useGPU = useGPU;
    card.physics.collision = true;
    Object.assign(card.particle, {
      countMin: 1, countMax: 1, lifeMin: 10, lifeMax: 10,
      velocityMode: 'CUSTOM', velocity: vector(1), velocityRandom: vector(), speedMin: 4, speedMax: 4
    });

    const preview = createGeneratorPreviewRuntime();
    preview.step(project);
    const [hit] = preview.getParticleStates();
    assert.ok(hit.position.x > 1.94 && hit.position.x < 1.95);
    assert.equal(hit.velocity.x, 0);

    card.physics.collision = false;
    preview.reset();
    preview.step(project);
    assert.ok(preview.getParticleStates()[0].position.x > 2);
  });
}

test('restores saved collision boxes, defaults old projects, and keeps Kotlin unchanged', () => {
  const project = createGeneratorProject();
  const kotlin = generateEmitterKotlin(project);
  const rotated = { ...wall(2), rotation: vector(0, 15, 30) };
  project.previewCollisionBlocks = [rotated, { center: vector(0, -1), size: vector(-1, 0, 8) }, null];
  const restored = normalizeGeneratorProject(JSON.parse(JSON.stringify(project)));
  assert.deepEqual(restored.previewCollisionBlocks, [rotated,
    { id: 'block_2', center: vector(0, -1), size: vector(0.01, 0.01, 8), rotation: vector() }]);
  assert.deepEqual([restored.settings.collisionMoveSnap, restored.settings.collisionAngleSnap, restored.settings.collisionScaleSnap],
    [0.5, 15, 0.125]);
  assert.equal(generateEmitterKotlin(restored), kotlin);
  delete project.previewCollisionBlocks;
  assert.deepEqual(normalizeGeneratorProject(project).previewCollisionBlocks, []);
});
