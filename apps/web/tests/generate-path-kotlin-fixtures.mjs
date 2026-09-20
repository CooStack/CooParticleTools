import { mkdir, writeFile, copyFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createGeneratorProject, createEmitterCard, createQueueCommand, createCParticleForceCommand } from '../src/modules/generator/defaults.js';
import { enableParticlePath, createPathPresets, evaluateParticlePath, buildPathSampler, linearizeParticlePath } from '../src/modules/generator/path.js';
import { generateEmitterKotlin } from '../src/modules/generator/codegen.js';

const directory = resolve(process.argv[2] || '../../test-results/emitter-path/kotlin');
await mkdir(directory, { recursive: true });
for (const kind of ['Cpu', 'Gpu', 'Mixed']) {
  const project = createGeneratorProject();
  project.kotlin.className = `${kind}PathFixture`;
  project.kotlin.packageName = 'cn.coostack.toolsverification';
  const card = project.emitters[0];
  card.useGPU = kind === 'Gpu';
  card.path = { ...card.path, ...createPathPresets()[3].path, offsetRadius: 0.75, phaseRadians: 0.4,
    angularVelocityRadiansPerTick: -0.125, offsetMode: 'BIRTH_FRAME', faceMotion: true,
    forwardAxis: kind === 'Gpu' ? 'MODEL_NEGATIVE_Y' : 'CUSTOM', customForwardAxis: { x: 1, y: 1, z: 0 },
    binding: { rotation: { x: 21, y: -30, z: 12 }, scale: { x: 2, y: 1, z: 0.5 } } };
  project.commandQueues[0].commands = [createQueueCommand()];
  if (kind !== 'Cpu') {
    project.signs = [{ id: 'one', name: 'first', value: 1 }, { id: 'two', name: 'second', value: 2 }];
    card.gpu.signRef = 'one';
    const other = createEmitterCard({ useGPU: true });
    other.gpu.signRef = 'two';
    project.emitters.push(other);
    project.forceCommands = [createCParticleForceCommand('Gravity')];
    if (kind === 'Mixed') other.path = enableParticlePath(project, other);
  }
  card.path = enableParticlePath(project, card);
  await writeFile(resolve(directory, `${kind}PathFixture.kt`), generateEmitterKotlin(project));
  project.kotlin.className = `${kind}DynamicPathFixture`;
  project.parameters.variables.push(
    { id: 'target', name: 'pathTarget', type: 'Vec3', value: 'Vec3(2.0, 0.0, 0.0)', codec: true },
    { id: 'spin', name: 'pathSpin', type: 'Double', value: 0.1, codec: true }
  );
  card.bindings['path.points.0.position'] = 'pathTarget';
  card.bindings['path.angularVelocityRadiansPerTick'] = 'pathSpin';
  project.doTick.source = 'pathTarget = pathTarget + Vec3(0.0, 0.1, 0.0)';
  await writeFile(resolve(directory, `${kind}DynamicPathFixture.kt`), generateEmitterKotlin(project));
}
const cases = [];
const presets = createPathPresets();
// 覆盖 Minecraft Vec3 归一化阈值附近的参考帧与完全退化的路径。
const edgePaths = [0, 0.00001, 0.0005, 0.001].map((length) => ({
  id: `short-${length}`,
  path: { ...presets[0].path, points: presets[0].path.points.map((point, index) => ({
    ...point, position: { x: index * length, y: 0, z: 0 }
  })) }
}));
for (const preset of [...presets, ...edgePaths]) {
  for (const playMode of ['ONCE', 'LOOP', 'PING_PONG']) for (const progressMode of ['ARC_LENGTH', 'PARAMETER']) {
    for (const offsetMode of ['NONE', 'BIRTH_POSITION', 'BIRTH_FRAME']) for (const bound of [false, true]) {
      const path = { ...preset.path, playMode, progressMode, offsetMode, offsetRadius: 0.7, phaseRadians: 0.3,
        angularVelocityRadiansPerTick: -0.2, faceMotion: true,
        forwardAxis: bound ? 'CUSTOM' : 'MODEL_NEGATIVE_Y', customForwardAxis: { x: 1, y: 2, z: -1 },
        binding: bound ? { rotation: { x: 21, y: 40, z: -12 }, scale: { x: 2, y: 1, z: 0.5 } } : null };
      const sampler = buildPathSampler(path);
      const birth = { position: { x: 4, y: 3, z: -2 }, age: 0 };
      const samples = [0, 1, 9, 19, 20, 21, 30, 39, 40, 41, 80].map((age) => ({
        age, expected: evaluateParticlePath(path, age, 100, sampler, birth)
      }));
      cases.push({ name: `${preset.id}/${playMode}/${progressMode}/${offsetMode}/${bound}`, path, birth, samples });
    }
  }
}
await writeFile(resolve(directory, 'path-parity.json'), JSON.stringify(cases));
await copyFile(new URL('./kotlin/PathParityFixture.kt', import.meta.url), resolve(directory, 'PathParityFixture.kt'));
console.log(directory);
