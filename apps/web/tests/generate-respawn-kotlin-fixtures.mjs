import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createGeneratorProject, createEmitterCard } from '../src/modules/generator/defaults.js';
import { createRespawnStage, createRespawnSuccessor } from '../src/modules/generator/death-respawn.js';
import { generateEmitterKotlin } from '../src/modules/generator/codegen.js';

const directory = resolve(process.argv[2] || '../../test-results/emitter-respawn/kotlin');
await mkdir(directory, { recursive: true });
for (const parentGpu of [false, true]) for (const childGpu of [false, true]) {
  for (const external of [false, true]) {
    const p = createGeneratorProject();
    p.kotlin.className = `Respawn${parentGpu ? 'Gpu' : 'Cpu'}${childGpu ? 'Gpu' : 'Cpu'}${external ? 'External' : 'Local'}Fixture`;
    p.kotlin.packageName = 'cn.coostack.toolsverification';
    p.emitters[0].useGPU = parentGpu;
    const child = createEmitterCard({ id: 'child', enabled: false, useGPU: childGpu,
      externalTemplate: external, externalData: external });
    child.curves.opacity.enabled = true;
    child.curves.size.x.enabled = true;
    child.particle.colorGradientEnabled = true;
    child.curves.color.enabled = true;
    if (!childGpu) {
      child.curves.light.enabled = true;
      child.curves.rotation.roll.enabled = true;
    }
    p.emitters.push(child);
    p.parameters.variables.push({ id: 'life', name: 'childLife', type: 'Int', value: 25, codec: true });
    p.deathRespawn.enabled = true;
    p.deathRespawn.maxRespawns = 2;
    p.deathRespawn.stages = [createRespawnStage('child'), createRespawnStage('child')];
    p.deathRespawn.stages[0].successors.push(createRespawnSuccessor('child'));
    const s = p.deathRespawn.stages[0].successors[0];
    s.positionMode = 'offset'; s.position.y = 0.5; s.inheritVelocity = 0.4;
    s.condition = 'parentRespawnCount == 0 && parentSign >= 0';
    s.overrides = { age: 'parentRespawnCount', 'render.alpha': 50, 'particle.sizeMin': 0.2, 'particle.sizeMax': 0.3 };
    s.bindings = { 'particle.lifeMin': 'childLife', 'particle.lifeMax': 'childLife' };
    const last = p.deathRespawn.stages[1].successors[0];
    last.positionMode = 'absolute'; last.position.x = 20;
    last.overrides.curves = structuredClone(child.curves);
    last.overrides.curves.opacity.enabled = false;
    await writeFile(resolve(directory, `${p.kotlin.className}.kt`), generateEmitterKotlin(p));
  }
}
console.log(`Generated 8 Kotlin fixtures in ${directory}`);
