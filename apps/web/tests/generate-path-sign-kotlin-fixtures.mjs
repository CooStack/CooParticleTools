import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createGeneratorProject, createEmitterCard, createCParticleForceCommand, createQueueCommand } from '../src/modules/generator/defaults.js';
import { createRespawnStage, createRespawnSuccessor } from '../src/modules/generator/death-respawn.js';
import { enableParticlePath } from '../src/modules/generator/path.js';
import { generateEmitterKotlin } from '../src/modules/generator/codegen.js';

const directory = resolve(process.argv[2] || '../../test-results/path-sign/kotlin');
await mkdir(directory, { recursive: true });
for (const gpu of [false, true]) for (const type of (gpu ? ['All', 'SignEquals', 'CommandMask'] : ['All', 'SignEquals'])) {
  const project = createGeneratorProject();
  project.kotlin.packageName = 'cn.coostack.toolsverification';
  project.kotlin.className = `PathSign${gpu ? 'Gpu' : 'Cpu'}${type}Fixture`;
  project.signs = [10, 20, 30].map(value => ({ id: `s${value}`, name: `sign${value}`, value }));
  project.commandMasks = [{ id: 'motion', name: 'motion', value: 1 }];
  const root = project.emitters[0];
  root.useGPU = gpu;
  root.render.sign = 10;
  root.gpu.signRef = 's10';
  root.path.selector = { type, signRef: 's20', commandMaskRefs: ['motion'] };
  root.path.faceMotion = true;
  const child = createEmitterCard({ id: 'child', enabled: false, useGPU: gpu });
  child.render.sign = 20;
  child.gpu.signRef = 's20';
  child.gpu.commandMaskRefs = ['motion'];
  project.emitters.push(child);
  project.deathRespawn.enabled = true;
  project.deathRespawn.stages = [createRespawnStage(child.id)];
  const sibling = createRespawnSuccessor(child.id);
  sibling.overrides = gpu ? { 'gpu.signRef': 's30' } : { 'render.sign': 30 };
  project.deathRespawn.stages[0].successors.push(sibling);
  if (gpu) project.forceCommands = [createCParticleForceCommand('Gravity')];
  else project.commandQueues[0].commands = [createQueueCommand('velocity_add')];
  root.path = enableParticlePath(project, root);
  await writeFile(resolve(directory, `${project.kotlin.className}.kt`), generateEmitterKotlin(project));
}
console.log(`Generated 5 path/Sign/mask/respawn Kotlin fixtures in ${directory}`);
