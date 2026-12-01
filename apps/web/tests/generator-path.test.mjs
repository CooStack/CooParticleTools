import test from 'node:test';
import assert from 'node:assert/strict';
import { createGeneratorProject, createEmitterCard, createQueueCommand, createCParticleForceCommand, normalizeGeneratorProject } from '../src/modules/generator/defaults.js';
import { createParticlePath, buildPathSampler, evaluateParticlePath, pathPositionAt, movePathPoint, createPathPresets, importPathPresets, exportPathPresets, enableParticlePath, pathConflicts, collectPathErrors, transformPathPosition, linearizeParticlePath, pathCommandScopes, insertPathAnchor, remapPathPointBindings } from '../src/modules/generator/path.js';
import { generateEmitterKotlin } from '../src/modules/generator/codegen.js';
import { createGeneratorPreviewRuntime } from '../src/modules/generator/preview-simulation.js';

function fixture(gpu = false) {
  const project = createGeneratorProject();
  const card = project.emitters[0];
  card.useGPU = gpu;
  card.emission.mode = 'once';
  card.particle.countMin = card.particle.countMax = 1;
  card.particle.lifeMin = card.particle.lifeMax = 100;
  card.emitter.offset = { x: 10, y: 20, z: 30 };
  card.particle.velocity = { x: 1, y: 0, z: 0 };
  card.particle.speedMin = card.particle.speedMax = 5;
  card.path = enableParticlePath(project, card);
  project.deathBehavior.enabled = false;
  return { project, card };
}

test('inserted cubic anchor has two handles and exactly preserves the original segment', () => {
  const original = createPathPresets()[1].path;
  const inserted = insertPathAnchor(original, 0);
  assert.equal(inserted.points.length, 3);
  for (const part of ['inHandle', 'outHandle']) {
    assert.ok(Object.values(inserted.points[1][part]).some(value => value !== 0));
  }
  for (let i = 0; i <= 100; i++) {
    const a = pathPositionAt(original, i / 100), b = pathPositionAt(inserted, i / 100);
    for (const axis of ['x', 'y', 'z']) assert.ok(Math.abs(a[axis] - b[axis]) < 1e-10);
  }
  const extended = insertPathAnchor(original, 1);
  assert.ok(extended.points[2].inHandle.x !== 0);
  assert.ok(extended.points[2].outHandle.x !== 0);
  assert.deepEqual(remapPathPointBindings({ 'path.points.1.position': 'target', 'particle.lifeMin': 'age' }, [0, -1, 1]),
    { 'path.points.2.position': 'target', 'particle.lifeMin': 'age' });
  assert.deepEqual(remapPathPointBindings({ 'path.points.1.position': 'target' }, [0, 2]), {});
});

test('snap preferences have defaults, normalize limits and survive project roundtrip', () => {
  const project = createGeneratorProject();
  assert.equal(project.settings.pathCtrlSnapStep, 0.1);
  assert.equal(project.settings.pathShiftSnapStep, 0.01);
  project.settings.pathCtrlSnapStep = 0.2;
  project.settings.pathShiftSnapStep = 0.025;
  const restored = normalizeGeneratorProject(JSON.parse(JSON.stringify(project)));
  assert.equal(restored.settings.pathCtrlSnapStep, 0.2);
  assert.equal(restored.settings.pathShiftSnapStep, 0.025);
  restored.settings.pathShiftSnapStep = 'invalid';
  assert.equal(normalizeGeneratorProject(restored).settings.pathShiftSnapStep, 0.01);
});

for (const gpu of [false, true]) test(`${gpu ? 'GPU' : 'CPU'} path point variables update living particles and export setPoints on the same slot`, () => {
  const { project, card } = fixture(gpu);
  card.path.progressMode = 'PARAMETER';
  card.path.playPeriodTicks = 1;
  project.parameters.variables = [
    { id: 'target', name: 'target', type: 'Vec3', value: 'Vec3(3.0, 0.0, 0.0)', codec: true },
    { id: 'spin', name: 'spin', type: 'Double', value: 0.1, codec: true }
  ];
  card.bindings = { 'path.points.1.position': 'target', 'path.angularVelocityRadiansPerTick': 'spin' };
  project.doTick.source = 'target = target + Vec3(0.0, 1.0, 0.0)';
  const runtime = createGeneratorPreviewRuntime();
  runtime.step(project);
  assert.equal(runtime.snapshot(project)[0].y, 1);
  runtime.step(project);
  assert.equal(runtime.snapshot(project)[0].y, 2);
  assert.equal(runtime.getParticleCount(), 1);
  assert.equal(card.path.points[1].position.y, 0, 'runtime never overwrites the default');
  assert.equal(runtime.resolvePath(project, card).points[1].position.y, 2);
  const code = generateEmitterKotlin(project);
  assert.match(code, /CParticlePathPoint\(target,/);
  assert.match(code, /if \(current\.definition\.points != points\) current\.definition\.setPoints\(points\)/);
  assert.match(code, /angularVelocityRadiansPerTick = spin/);
  assert.match(code, /override fun doTick\(\)[\s\S]*?particlePath1\(\)/);
  const restored = normalizeGeneratorProject(JSON.parse(JSON.stringify(project)));
  assert.deepEqual(restored.emitters[0].bindings, card.bindings);
  card.bindings['path.points.1.position'] = 'missing';
  assert.throws(() => generateEmitterKotlin(project), /变量无效/);
});

test('old projects gain an inactive path and roundtrip all real geometry and scoped exclusions', () => {
  const { project, card } = fixture();
  card.path.points[0].position.z = 8;
  card.path.mutedCommandIds = ['one'];
  assert.deepEqual(normalizeGeneratorProject(JSON.parse(JSON.stringify(project))).emitters[0].path, card.path);
  delete card.path;
  assert.equal(normalizeGeneratorProject(project).emitters[0].path.enabled, false);
});

test('path motion facing takes rendering priority without overwriting the configured camera mode', () => {
  for (const gpu of [false, true]) {
    for (const camera of ['face_camera', 'axis_billboard']) {
      const { project, card } = fixture(gpu);
      project.emitters.push(createEmitterCard(1));
      card.render.billboardMode = camera;
      card.render.followMotion = true;
      card.path.faceMotion = true;
      const normalized = normalizeGeneratorProject(JSON.parse(JSON.stringify(project)));
      assert.equal(normalized.emitters[0].render.billboardMode, camera);
      assert.equal(normalized.emitters[0].render.followMotion, true);
      assert.equal(normalized.emitters[1].render.billboardMode, 'face_camera');
      const singleEmitter = { ...project, emitters: [card] };
      const code = generateEmitterKotlin(singleEmitter);
      assert.match(code, new RegExp(`cameraOption = ParticleCameraOption\\.${camera === 'face_camera' ? 'BILLBOARD' : 'AXIS_BILLBOARD'}`));
      assert.match(code, /followMotion = true/);
      const runtime = createGeneratorPreviewRuntime();
      runtime.step(singleEmitter, 1);
      assert.equal(runtime.snapshot(singleEmitter)[0].billboardMode, 'none');
      card.path.faceMotion = false;
      assert.equal(normalizeGeneratorProject(project).emitters[0].render.billboardMode, camera);
      card.path.enabled = false;
      card.path.faceMotion = true;
      card.render.billboardMode = camera;
      assert.equal(normalizeGeneratorProject(project).emitters[0].render.billboardMode, camera, 'inactive paths do not own orientation');
    }
  }
});

test('shared cubic evaluator respects relative handles, endpoints and closed seam', () => {
  const path = createPathPresets()[1].path;
  assert.deepEqual(pathPositionAt(path, 0), { x: -2, y: 0, z: 0 });
  assert.deepEqual(pathPositionAt(path, 1), { x: 2, y: 0, z: 0 });
  assert.deepEqual(pathPositionAt(path, 0.5), { x: 0, y: 2.25, z: 0 });
  const ring = createPathPresets()[3].path;
  assert.deepEqual(pathPositionAt(ring, 0), pathPositionAt(ring, 1));
});

test('arc-length table handles unequal linear segments and zero-length geometry', () => {
  const path = createParticlePath();
  path.segmentType = 'LINEAR';
  path.points.push({ ...path.points[1], position: { x: 12, y: 0, z: 0 } });
  assert.ok(Math.abs(buildPathSampler(path)(0.5).x - 6) < 1e-10);
  path.progressMode = 'PARAMETER';
  assert.equal(buildPathSampler(path)(0.5).x, 3);
  path.points.forEach((p) => { p.position = { x: 0, y: 0, z: 0 }; });
  path.progressMode = 'ARC_LENGTH';
  assert.deepEqual(buildPathSampler(path)(0.7), { x: 0, y: 0, z: 0 });
});

test('playback uses particle age and a full round trip period, independent from project tick', () => {
  const path = createParticlePath();
  assert.equal(evaluateParticlePath(path, 20, 100).progress, 0.5);
  path.playMode = 'PING_PONG';
  assert.equal(evaluateParticlePath(path, 20, 100).progress, 1);
  assert.equal(evaluateParticlePath(path, 40, 100).progress, 0);
  path.playMode = 'LOOP';
  assert.equal(evaluateParticlePath(path, 40, 100).wrapped, true);
  path.playMode = 'ONCE';
  path.playPeriodTicks = 0;
  assert.equal(evaluateParticlePath(path, 50, 100).progress, 0.5);
});

test('short path frames follow Minecraft normalization, without inventing orbit on a degenerate basis', () => {
  const path = createParticlePath();
  path.points[1].position.x = 0.00001;
  path.offsetRadius = 0.7;
  path.phaseRadians = 0.3;
  const sampler = buildPathSampler(path);
  assert.deepEqual(sampler.frame(0.5).normal, { x: 0, y: 0, z: 0 });
  assert.equal(evaluateParticlePath(path, 20, 100, sampler).position.y, 0);
  path.points[1].position.x = 0.001;
  assert.deepEqual(buildPathSampler(path).frame(0.5).normal, { x: 0, y: 1, z: 0 });
});

test('handle constraints preserve independent lengths or mirror without moving anchor', () => {
  const path = createParticlePath();
  path.points[0].inHandle = { x: -2, y: 0, z: 0 };
  path.points[0].handleMode = 'aligned';
  let moved = movePathPoint(path, 0, 'outHandle', { x: 0, y: 1, z: 0 });
  assert.deepEqual(moved.points[0].inHandle, { x: 0, y: -2, z: 0 });
  path.points[0].handleMode = 'mirrored';
  moved = movePathPoint(path, 0, 'outHandle', { x: 0, y: 1, z: 0 });
  assert.equal(moved.points[0].inHandle.y, -1);
  assert.deepEqual(moved.points[0].position, path.points[0].position);
  assert.equal(path.points[0].inHandle.x, -2);
});

test('all geometry and motion presets roundtrip and reject corrupt inputs atomically', () => {
  const presets = createPathPresets();
  const imported = importPathPresets(exportPathPresets(presets));
  assert.equal(imported.length, 8);
  for (let i = 0; i < presets.length; i++) assert.deepEqual(imported[i].path, JSON.parse(JSON.stringify(presets[i].path)));
  assert.throws(() => importPathPresets('{"version":1}'));
  const bad = JSON.parse(exportPathPresets(presets));
  bad.presets[2].path.points[0].position.x = 'NaN';
  assert.throws(() => importPathPresets(JSON.stringify(bad)));
});

test('CPU exclusions follow the selected Sign without changing global command enablement', () => {
  const { project, card } = fixture();
  card.path.selector = { type: 'SignEquals', sign: 7 };
  const command = createQueueCommand();
  project.commandQueues[0].commands = [command];
  const other = createEmitterCard({ name: 'unrelated' });
  other.render.sign = card.render.sign;
  project.emitters.push(other);
  assert.equal(pathConflicts(project, card).length, 1);
  assert.ok(collectPathErrors(project).some((s) => s.includes('冲突')));
  assert.throws(() => generateEmitterKotlin(project), /冲突/);
  card.path = enableParticlePath(project, card);
  assert.equal(command.enabled, true);
  const code = generateEmitterKotlin(project);
  assert.match(code, /data.sign != 7/);
  assert.match(code, /if [(]data.sign == 7[)] ParticlePathCommand/);
  assert.doesNotMatch(code, /particleOwners/);
});

test('dynamic CPU sign uses conservative all-queue conflicts', () => {
  const { project, card } = fixture();
  project.commandQueues[0].commands = [createQueueCommand()];
  project.commandQueues[0].signs = [9999];
  card.bindings['render.sign'] = 'dynamicSign';
  assert.equal(pathConflicts(project, card).length, 1);
});

test('new commands and imported unresolved conflicts cannot execute or export', () => {
  const { project } = fixture();
  project.commandQueues[0].commands.push(createQueueCommand());
  const imported = normalizeGeneratorProject(JSON.parse(JSON.stringify(project)));
  const runtime = createGeneratorPreviewRuntime();
  runtime.step(imported, 10);
  assert.equal(runtime.getTick(), 0);
  assert.throws(() => generateEmitterKotlin(imported), /冲突/);
  assert.ok(runtime.snapshot(imported).errors.length);
});

test('GPU path and shared force export distinct sign selectors and preserve unrelated force', () => {
  const { project, card } = fixture(true);
  project.signs = [{ id: 'a', name: 'first', value: 1 }, { id: 'b', name: 'second', value: 2 }];
  card.gpu.signRef = 'a';
  card.path.selector = { type: 'SignEquals', sign: 1 };
  const other = createEmitterCard({ useGPU: true });
  other.gpu.signRef = 'b';
  project.emitters.push(other);
  project.forceCommands = [createCParticleForceCommand('Gravity')];
  card.path = enableParticlePath(project, card);
  const code = generateEmitterKotlin(project);
  assert.match(code, /CParticleForce\.Gravity\([^\n]+SignEquals\(2\)/);
  assert.match(code, /CParticleForce[.]Path[(].+SignEquals[(]SIGN_FIRST[)]/);
  assert.doesNotMatch(code, /SourceEquals/);
  assert.equal(project.forceCommands[0].enabled, true);
});

test('GPU paths allow shared logical signs but reject unrepresentable Source exclusions', () => {
  const { project } = fixture(true);
  project.emitters.push(createEmitterCard({ useGPU: true }));
  assert.doesNotThrow(() => generateEmitterKotlin(project));
  project.emitters.pop();
  project.forceCommands = [createCParticleForceCommand('Gravity')];
  project.forceCommands[0].selector.type = 'SourceEquals';
  assert.throws(() => generateEmitterKotlin(project), /Source ID/);
});

for (const gpu of [false, true]) test(`${gpu ? 'GPU' : 'CPU'} preview follows path once, does not double offset or integrate velocity`, () => {
  const { project, card } = fixture(gpu);
  const runtime = createGeneratorPreviewRuntime();
  runtime.step(project, 20);
  const sample = runtime.snapshot(project)[0];
  assert.ok(Math.abs(sample.x - 1.5) < 1e-9);
  assert.equal(sample.y, 0);
  assert.equal(sample.z, 0);
  const code = generateEmitterKotlin(project);
  assert.match(code, gpu ? /CParticleForce\.Path/ : /ParticlePathCommand/);
  assert.match(code, /playPeriodTicks = 40\.0/);
  const tick = runtime.getTick();
  card.path.points[0].position.z = 2;
  runtime.refreshPaths(project);
  assert.equal(runtime.getTick(), tick);
  assert.ok(runtime.snapshot(project)[0].z > 0);
});

test('DISAPPEAR reclaims particle before lifetime; HOLD does not extend lifetime', () => {
  const { project, card } = fixture();
  card.path.playPeriodTicks = 5;
  card.path.endMode = 'DISAPPEAR';
  const runtime = createGeneratorPreviewRuntime();
  runtime.step(project, 5);
  assert.equal(runtime.getParticleCount(), 0);
  runtime.reset();
  card.path.endMode = 'HOLD';
  runtime.step(project, 5);
  assert.equal(runtime.getParticleCount(), 1);
  assert.equal(runtime.snapshot(project)[0].x, 3);
  runtime.step(project, 95);
  assert.equal(runtime.getParticleCount(), 0);
});

test('slot allocation is lazy, geometry is codec data and stop releases owned resources', () => {
  const { project } = fixture();
  const code = generateEmitterKotlin(project);
  assert.match(code, /@CodecField\n\s+var particlePathGeometry1/);
  assert.match(code, /private var particlePathSlot1: CParticlePathSlot\? = null/);
  assert.match(code, /CParticlePathLibrary\.create\(particlePathGeometry1\)/);
  assert.match(code, /override fun stop\(\)/);
  assert.match(code, /CParticlePathLibrary\.release\(it\)/);
});

test('same seed repeats random births, doTick values and path playback without snapshot RNG drift', () => {
  const { project, card } = fixture();
  card.emission.mode = 'continuous';
  card.emitter.type = 'sphere';
  card.particle.countMin = 1;
  card.particle.countMax = 3;
  card.particle.lifeMin = 30;
  card.particle.lifeMax = 80;
  project.parameters.variables.push({ name: 'phase', type: 'Double', value: 0, codec: true });
  project.doTick.source = 'phase += random()';
  const runtime = createGeneratorPreviewRuntime({ seed: 1234 });
  const stable = () => JSON.parse(JSON.stringify(runtime.snapshot(project)));
  runtime.step(project, 25);
  const expected = stable();
  const variables = runtime.getVariables();
  for (let i = 0; i < 20; i++) runtime.snapshot(project);
  runtime.reset();
  for (let i = 0; i < 25; i++) { runtime.step(project); runtime.snapshot(project); }
  assert.deepEqual(stable(), expected);
  assert.deepEqual(runtime.getVariables(), variables);
  const baseline = structuredClone(project);
  card.path.enabled = false;
  runtime.reset(); runtime.step(project, 25);
  assert.notDeepEqual(stable(), expected);
  runtime.reset(); runtime.step(baseline, 25);
  assert.deepEqual(stable(), expected);
});

test('geometry edits and preset replacement leave unrelated emitter appearance intact', () => {
  const { project, card } = fixture();
  const original = JSON.stringify({ particle: card.particle, render: card.render, physics: card.physics });
  card.path = { ...createPathPresets()[4].path, enabled: true, mutedCommandIds: card.path.mutedCommandIds };
  const roundtrip = normalizeGeneratorProject(JSON.parse(JSON.stringify(project))).emitters[0];
  assert.equal(JSON.stringify({ particle: roundtrip.particle, render: roundtrip.render, physics: roundtrip.physics }), original);
});

test('orbit uses stable normal/binormal with phase and signed angular velocity in rad/tick', () => {
  const path = { ...createParticlePath(), offsetRadius: 2, phaseRadians: Math.PI / 2, angularVelocityRadiansPerTick: -Math.PI / 4 };
  const a = evaluateParticlePath(path, 0, 100).position;
  assert.ok(Math.abs(a.y) < 1e-9 && Math.abs(a.z - 2) < 1e-9);
  const b = evaluateParticlePath(path, 2, 100).position;
  assert.ok(Math.abs(b.y - 2) < 1e-9 && Math.abs(b.z) < 1e-9);
});

test('both birth variants start at immutable birth, then fixed and frame offsets diverge', () => {
  const path = { ...createPathPresets()[1].path, offsetRadius: 0.8, phaseRadians: 0.4, angularVelocityRadiansPerTick: 0.2 };
  const birth = { position: { x: 4, y: 3, z: 2 }, age: 0 };
  const positions = [];
  for (const offsetMode of ['BIRTH_POSITION', 'BIRTH_FRAME']) {
    path.offsetMode = offsetMode;
    const start = evaluateParticlePath(path, 0, 100, undefined, birth).position;
    for (const axis of ['x', 'y', 'z']) assert.ok(Math.abs(start[axis] - birth.position[axis]) < 1e-5);
    positions.push(evaluateParticlePath(path, 10, 100, undefined, birth).position);
  }
  assert.notDeepEqual(positions[0], positions[1]);
});

test('binding display/inverse drag roundtrip and birth conversion do not double emitter offset', () => {
  const path = { ...createParticlePath(), binding: { rotation: { x: 21, y: 40, z: -12 }, scale: { x: 2, y: 1, z: 0.5 } }, offsetMode: 'BIRTH_POSITION' };
  const position = { x: -3, y: 2, z: 7 };
  const roundtrip = transformPathPosition(path, transformPathPosition(path, position), true);
  const start = evaluateParticlePath(path, 0, 80, undefined, { position, age: 0 }).position;
  for (const axis of ['x', 'y', 'z']) {
    assert.ok(Math.abs(roundtrip[axis] - position[axis]) < 1e-10);
    assert.ok(Math.abs(start[axis] - position[axis]) < 1e-10);
  }
});

test('face motion follows time-ordered direction, preserves zero direction and GPU custom restriction', () => {
  const path = { ...createParticlePath(), faceMotion: true, forwardAxis: 'MODEL_POSITIVE_Y', playMode: 'PING_PONG' };
  assert.ok(evaluateParticlePath(path, 10, 100).direction.x > 0);
  assert.ok(evaluateParticlePath(path, 30, 100).direction.x < 0);
  assert.equal(evaluateParticlePath(path, 20, 100).rotation, null);
  const { project, card } = fixture(true);
  card.path = { ...path, enabled: true, forwardAxis: 'CUSTOM' };
  assert.throws(() => generateEmitterKotlin(project), /自定义前向轴/);
  card.path.faceMotion = false;
  assert.doesNotThrow(() => generateEmitterKotlin(project));
  card.useGPU = false;
  card.path.faceMotion = true;
  assert.match(generateEmitterKotlin(project), /customForwardAxis = Vec3\(1\.0, 0\.0, 0\.0\)/);
});

for (const gpu of [false, true]) test(`${gpu ? 'GPU' : 'CPU'} preview and Kotlin carry every path variant without losing appearance`, () => {
  const { project, card } = fixture(gpu);
  card.path = { ...card.path, offsetRadius: 0.7, phaseRadians: 0.3, angularVelocityRadiansPerTick: 0.1,
    offsetMode: 'BIRTH_FRAME', faceMotion: true, forwardAxis: 'MODEL_NEGATIVE_Z',
    binding: { rotation: { x: 0, y: 0, z: 90 }, scale: { x: 1, y: 2, z: 1 } } };
  const runtime = createGeneratorPreviewRuntime();
  runtime.step(project, 10);
  const sample = runtime.snapshot(project)[0];
  const expected = evaluateParticlePath(card.path, 10, 100, undefined, { position: card.emitter.offset, age: 0 });
  for (const axis of ['x', 'y', 'z']) assert.ok(Math.abs(sample[axis] - expected.position[axis]) < 1e-8);
  assert.equal(sample.billboardMode, 'none');
  assert.equal(sample.pitch, expected.rotation.pitch);
  const code = generateEmitterKotlin(project);
  for (const text of ['offsetRadius = 0.7', 'phaseRadians = 0.3', 'angularVelocityRadiansPerTick = 0.1',
    'CParticlePathOffsetMode.BIRTH_FRAME', 'faceMotion = true', 'MODEL_NEGATIVE_Z', 'Matrix4f().rotationXYZ']) assert.ok(code.includes(text), text);
  assert.deepEqual(normalizeGeneratorProject(JSON.parse(JSON.stringify(project))).emitters[0].path, card.path);
});

test('closed arc playback matches local API last-sample clamp while parameter mode closes', () => {
  const path = createPathPresets()[3].path;
  const end = buildPathSampler(path)(1);
  const last = pathPositionAt(path, 31 / 32);
  for (const axis of ['x', 'y', 'z']) assert.ok(Math.abs(end[axis] - last[axis]) < 1e-6);
  path.progressMode = 'PARAMETER';
  assert.deepEqual(buildPathSampler(path)(1), buildPathSampler(path)(0));
});

test('generated members cannot collide with parameters', () => {
  const { project } = fixture();
  project.parameters.variables.push({ name: 'particlePath1', type: 'Double', value: 0 });
  assert.throws(() => generateEmitterKotlin(project), /重名/);
});

test('GPU Bezier exports real handles; optional polyline conversion keeps motion and appearance', () => {
  const { project, card } = fixture(true);
  card.path = { ...createPathPresets()[1].path, enabled: true, offsetMode: 'BIRTH_FRAME', offsetRadius: 0.7 };
  assert.match(generateEmitterKotlin(normalizeGeneratorProject(JSON.parse(JSON.stringify(project)))), /CParticlePathSegmentType.BEZIER/);
  const runtime = createGeneratorPreviewRuntime();
  runtime.step(project);
  assert.equal(runtime.getTick(), 1);
  const before = JSON.stringify(card.particle);
  card.path = linearizeParticlePath(card.path);
  assert.equal(card.path.points.length, 16);
  assert.equal(card.path.offsetRadius, 0.7);
  assert.equal(card.path.offsetMode, 'BIRTH_FRAME');
  assert.match(card.path.approximation, /近似/);
  assert.equal(JSON.stringify(card.particle), before);
  assert.doesNotThrow(() => generateEmitterKotlin(project));
  runtime.step(project);
  assert.equal(runtime.getTick(), 2);
});

test('disabled commands are checked before activation; globally restoring a scoped command preserves exclusions', () => {
  const { project, card } = fixture();
  const command = createQueueCommand();
  command.enabled = false;
  project.commandQueues[0].commands = [command];
  assert.deepEqual(pathCommandScopes(project, command.id).map((c) => c.id), [card.id]);
  command.enabled = true;
  card.path = enableParticlePath(project, card);
  command.enabled = false;
  assert.equal(collectPathErrors(project).length, 0);
  command.enabled = true;
  assert.equal(collectPathErrors(project).length, 0);
  assert.match(generateEmitterKotlin(project), /particle.currentAge >= 0 && false/);
});
