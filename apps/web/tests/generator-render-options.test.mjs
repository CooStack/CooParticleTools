import assert from 'node:assert/strict';
import test from 'node:test';
import { createEmitterCard, createGeneratorProject, normalizeGeneratorProject } from '../src/modules/generator/defaults.js';
import { generateEmitterKotlin } from '../src/modules/generator/codegen.js';
import { createRespawnStage } from '../src/modules/generator/death-respawn.js';

test('render options default to the legacy API and round-trip the nine-point enum', () => {
  const project = createGeneratorProject();
  assert.equal(project.emitters[0].render.scalePivot, 'CENTER');
  assert.equal(project.emitters[0].render.followMotion, false);
  assert.doesNotMatch(generateEmitterKotlin(project), /ParticleScalePivot|followMotion =/);
  project.emitters[0].render.scalePivot = 'invalid';
  assert.equal(normalizeGeneratorProject(project).emitters[0].render.scalePivot, 'CENTER');
  project.emitters[0].render.scalePivot = 'TOP_LEFT';
  project.emitters[0].render.followMotion = true;
  const reopened = normalizeGeneratorProject(JSON.parse(JSON.stringify(project)));
  assert.equal(reopened.emitters[0].render.scalePivot, 'TOP_LEFT');
  assert.equal(reopened.emitters[0].render.followMotion, true);
});

test('CPU, GPU and shared GPU emit the same render properties in both mappings', () => {
  for (const mapping of ['mojmap', 'yarn']) {
    for (const backend of ['cpu', 'gpu', 'shared']) {
      const project = createGeneratorProject();
      project.kotlin.mapping = mapping;
      project.sharedGpuSpace.enabled = backend === 'shared';
      const card = project.emitters[0];
      card.useGPU = backend === 'gpu';
      card.externalTemplate = backend === 'gpu';
      card.render.scalePivot = 'BOTTOM_RIGHT';
      card.render.followMotion = true;
      const kotlin = generateEmitterKotlin(project);
      assert.match(kotlin, /import cn\.coostack\.cooparticlesapi\.particles\.ParticleScalePivot/);
      assert.match(kotlin, /scalePivot = ParticleScalePivot\.BOTTOM_RIGHT/);
      assert.match(kotlin, /followMotion = true/);
    }
  }
});

test('CPU death successors preserve runtime template render options and support explicit default overrides', () => {
  const project = createGeneratorProject();
  const template = createEmitterCard({ id: 'child', enabled: false, externalTemplate: true });
  project.emitters.push(template);
  project.deathRespawn.enabled = true;
  project.deathRespawn.stages = [createRespawnStage(template.id)];
  const code = generateEmitterKotlin(project);
  assert.match(code, /scalePivot = copied\.scalePivot/);
  assert.match(code, /followMotion = copied\.followMotion/);
  const successor = project.deathRespawn.stages[0].successors[0];
  successor.overrides = { 'render.scalePivot': 'CENTER', 'render.followMotion': false };
  assert.match(generateEmitterKotlin(project), /scalePivot = ParticleScalePivot\.CENTER[\s\S]*followMotion = false/);
  successor.overrides['render.scalePivot'] = 'invalid';
  assert.throws(() => generateEmitterKotlin(project), /未知渲染锚点/);
});
