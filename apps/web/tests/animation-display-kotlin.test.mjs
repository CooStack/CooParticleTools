import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { animationKotlin } from '../src/modules/animation/kotlin.js';
import { compileScore, newClip, vector } from '../src/modules/animation/score.js';
import { createPlayback } from '../src/modules/animation/playback.js';
import { createProjectPayload } from '../src/modules/projects/project-types.js';
import { createAction, createDisplayProject, createNode } from '../src/modules/display/scene.ts';
import { generateDisplayKotlin } from '../src/modules/display/kotlin.ts';
import { prepareExternalItem } from '../src/modules/minecraft/import-item.ts';
import { generateEmitterKotlin } from '../src/modules/generator/codegen.js';

function example(mapping = 'mojmap') {
  const project = createProjectPayload('animation', 'Show', { packageName: 'test.fx', mapping });
  const asset = { id: 'asset', name: 'Prop', type: 'display' };
  const source = createDisplayProject('Prop', 'test.fx', mapping);
  const item = createNode('item');
  const tip = createNode('anchor', 'Tip', item.id);
  tip.position = vector(0, 1, 0);
  const action = createAction('move', 2);
  action.loop = true;
  action.tracks.push({ nodeId: item.id, property: 'position', keys: [
    { tick: 0, value: vector(), interpolation: 'hold' },
    { tick: 2, value: vector(2, 0, 0), interpolation: 'linear' }
  ] });
  source.nodes.push(item, tip);
  source.actions.push(action);
  const parent = { ...newClip(asset), id: 'root', name: '主体', start: 1, end: 5,
    publicState: true, position: vector(3, 0, 0), actionId: action.id };
  const follower = { ...newClip(asset), id: 'child', name: '跟随', start: 0, end: 6,
    bindings: [{ tick: 0, target: parent.id, nodeId: tip.id }] };
  project.assets.push(asset);
  project.clips.push(follower, parent);
  const sources = new Map([[asset.id, source]]);
  return { project, source, item, follower, parent, code: () => animationKotlin(project, sources) };
}

test('先写跟随者也能同 tick 追踪循环动作挂点，目标结束后位置保持', () => {
  const { code, project } = example();
  const server = code();
  assert.match(server, /DisplayEntityManager.spawn\(effect\)/);
  assert.match(server, /clip1\?\.isValid\(\) == true/);
  assert.doesNotMatch(server, /ParticleCompositionManager|ClientLevel/);
  const positions = server.match(/positions0Page0\(\) = arrayOf<Vec3\?>\(([\s\S]*?)\n    \)/)[1];
  assert.deepEqual(positions.trim().split(/,\s*\n\s*/).map(row => row.replace(/,$/, '')), [
    'null', 'Vec3(3.0, 1.0, 0.0)', 'Vec3(4.0, 1.0, 0.0)', 'Vec3(3.0, 1.0, 0.0)',
    'Vec3(4.0, 1.0, 0.0)', 'Vec3(4.0, 1.0, 0.0)'
  ]);
  project.playSide = 'client';
  assert.match(code(), /origin.add\(location\)[\s\S]*DisplayEntityManager.addClient\(effect\)/);
});

test('局部覆盖和中途脱离只写入当前实例的展示帧', () => {
  const { code, item, follower, source } = example();
  follower.members = { [item.id]: { bindings: [{ tick: 1, target: '', keepWorld: true }],
    overrides: [{tick: 2, until: 2, values: {resource:'minecraft:stick'}}] } };
  const original = structuredClone(source);
  const data = code().match(/frames0Page0\(\) = arrayOf<String>\(([\s\S]*?)\n    \)/)[1];
  const frames = [...data.matchAll(/"([\w+/=]+)"/g)].map(([,value]) => JSON.parse(Buffer.from(value,'base64'))[0]);
  assert.deepEqual(frames.map(frame => frame[2][12]), [0, -1, 0, -1, -1]);
  assert.deepEqual(frames.map(frame => frame[6]), [item.resource, 'minecraft:stick', item.resource, item.resource, item.resource]);
  assert.deepEqual(source, original);
});

test('Emitter 的局部环绕叠加移动挂点，预览、Kotlin 和只取一次的坐标一致', () => {
  const { project, source, parent, follower } = example();
  const emitter = createProjectPayload('generator', 'Sparks', { packageName: 'test.fx', mapping: project.mapping });
  project.assets.push({ id: 'sparks', type: 'generator', name: 'Sparks' });
  const sources = new Map([['asset', source], ['sparks', emitter]]);
  parent.start = 0;
  follower.asset = 'sparks';
  follower.end = 5;
  follower.pathEnd = 4;
  follower.orbit = { axis: vector(0, 1), radius: 2, startAngle: 0, endAngle: 360, facing: 'fixed' };
  for (const sample of [false, true]) {
    follower.bindings[0].sample = sample;
    const player = createPlayback(project, compileScore(project, sources));
    const code = animationKotlin(project, sources);
    assert.match(code, /effect\.teleportTo\(pos\)/);
    const table = code.match(/positions0Page0\(\) = arrayOf<Vec3\?>\(([\s\S]*?)\n    \)/)[1];
    const baked = [...table.matchAll(/Vec3\(([^)]+)\)/g)].map(m => m[1].split(',').map(Number));
    const center = sample ? 3 : 4;
    const expected = [[5, 1, 0], [center, 1, 2], [1, 1, 0], [center, 1, -2], [5, 1, 0]];
    assert.equal(baked.length, expected.length);
    expected.forEach((point, tick) => {
      const { x, y, z } = player.seek(tick).instances.find(instance => instance.id === follower.id).position;
      assert.deepEqual(baked[tick], [x, y, z]);
      point.forEach((coord, i) => assert.ok(Math.abs(baked[tick][i] - coord) < 1e-8));
    });
  }
});

test('错误指出不可导出的实例与组合', () => {
  const { code, project, parent, follower } = example();
  project.mapping = 'yarn';
  assert.throws(code, /跟随.*素材「Prop」使用 Mojmap，当前导出使用 Yarn/);
  project.mapping = 'mojmap';
  follower.autoStop = false;
  assert.throws(code, /跟随.*结束时间/);
  follower.autoStop = true;
  follower.branch = 'main';
  parent.branch = 'conditional';
  project.variables.push({id:'gate',name:'available',type:'Boolean',value:true,external:true,keys:[]});
  project.branches = [{id:'main',delay:0}, {id:'conditional',parent:'main',delay:0,condition:{source:'gate',equals:true}}];
  assert.throws(code, /跟随.*主体.*条件/);
});

function addEmitter(project, source) {
  const asset = { id: 'emitter', type: 'generator', name: 'Sparks' };
  const emitter = createProjectPayload('generator', 'Sparks', { packageName: 'test.fx', mapping: project.mapping });
  emitter.emitters[0].displayEmission = { enabled: true, asset: {project:source, className:'Prop', packageName:'test.fx'} };
  project.assets.push(asset);
  project.clips.push({...newClip(asset), end: 5, bindings: [{ tick: 0, target: 'root' }]});
  const sources = new Map([['asset',source],[asset.id,emitter]]);
  return {emitter, mixed: () => animationKotlin(project,sources)};
}

test('展示发射器仅客户端能在中断时回收已发射对象', () => {
  const {project,source} = example();
  const {mixed} = addEmitter(project,source);
  assert.throws(mixed, /Sparks.*客户端/);
  project.playSide='client';
  assert.match(mixed(), /if \(tickCount <= 5\) clip2\?\.cancelEmittedDisplays\(\)/);
});

for (const [mapping, cpEnv] of Object.entries({ mojmap: 'COO_DISPLAY_CP_FILE', yarn: 'COO_DISPLAY_YARN_CP_FILE' })) {
  test(`1.21.1 ${mapping} 编译真实展示素材、展示发射器和双端动画`, async t => {
    if (!process.env[cpEnv]) return t.skip(`需要 ${cpEnv} 指向 Kotlin 编译器及匹配的 1.21.1 和 cplib 2.5.10 类路径`);
    const cp = (await readFile(process.env[cpEnv], 'utf8')).trim();
    const dir = await mkdtemp(path.join(tmpdir(), 'display-animate-'));
    const { code, project, source, item } = example(mapping);
    item.itemContext = 'firstperson_lefthand';
    item.glint = true;
    const block = createNode('block');
    block.resource = 'minecraft:oak_log';
    block.state = { axis: 'x' };
    block.facing = 'billboard';
    source.nodes.push(block);
    const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
    const imported = await prepareExternalItem('', new Map([['图案.png', image]]), '图案.png');
    source.externalItems = { [imported.id]: imported.item };
    source.nodes.push({ ...createNode('item'), resource: imported.id, glint: true });
    await writeFile(path.join(dir,'Prop.kt'), generateDisplayKotlin(source));
    await writeFile(path.join(dir,'Show.kt'), code());
    project.playSide = 'client';
    project.projectName = 'ShowClient';
    const {emitter,mixed} = addEmitter(project,source);
    emitter.emitters[0].particle.velocityMode = 'spawn_inward';
    await writeFile(path.join(dir,'Sparks.kt'), generateEmitterKotlin(emitter));
    await writeFile(path.join(dir,'ShowClient.kt'), mixed());
    execFileSync('java', ['-cp', cp, 'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler', '-jvm-target', '21', '-no-stdlib',
      '-no-reflect', '-cp', cp, '-d', 'out', 'Prop.kt', 'Show.kt', 'Sparks.kt', 'ShowClient.kt'], {cwd: dir, stdio:'inherit'});
  });
}

test('Yarn 动画生成客户端联动并拒绝使用 Mojmap 的发射器', () => {
  const {project,source} = example('yarn');
  project.playSide = 'client';
  const {emitter,mixed} = addEmitter(project,source);
  const code = mixed();
  assert.match(code, /fun play\(world: ClientWorld, origin: Vec3d\)/);
  assert.match(code, /ParticleEmittersManager.addEmitters\(effect\)/);
  assert.match(code, /DisplayEntityManager.addClient\(effect\)/);
  emitter.kotlin.mapping = 'mojmap';
  assert.throws(mixed, /Sparks.*使用 Mojmap，当前导出使用 Yarn/);
});

test('真实 AnimateManager 驱动客户端，提前取消与正常结束都只回收自己的实例', async t => {
  const api=process.env.COO_ANIMATE_JAR;
  if (!api) return t.skip('需要 COO_ANIMATE_JAR 指向 1.21.1 cplib');
  const lib = path.join(process.env.GRADLE_HOME, 'lib');
  const stdlib = path.join(lib, (await readdir(lib)).find(s => /^kotlin-stdlib-\d.*\.jar$/.test(s)));
  const dir = await mkdtemp(path.join(tmpdir(), 'display-animate-runtime-'));
  const { code, project } = example();
  project.playSide = 'client';
  const files = {
    'Show.kt': code(),
    'Vec3.kt': 'package net.minecraft.world.phys\nclass Vec3(val x:Double,val y:Double,val z:Double){fun add(v:Vec3)=Vec3(x+v.x,y+v.y,z+v.z)}',
    'World.kt': 'package net.minecraft.client.multiplayer\nclass ClientLevel',
    'Manager.kt': `package cn.coostack.cooparticlesapi.display
import test.fx.Prop
object DisplayEntityManager {
    val active = mutableSetOf<Prop>()
    fun addClient(entity: Prop) { check(entity.ready); active.add(entity) }
}`,
    'Run.kt': `package test.fx
import net.minecraft.world.phys.Vec3
import net.minecraft.client.multiplayer.ClientLevel
import cn.coostack.cooparticlesapi.animation.AnimateManager
import cn.coostack.cooparticlesapi.display.DisplayEntityManager
class Prop(var pos: Vec3, world: ClientLevel) {
    var ready = false
    fun setFrame(data: String) { ready = data.isNotEmpty() }
    fun remove() { check(DisplayEntityManager.active.remove(this)) }
    fun isValid() = this in DisplayEntityManager.active
}
fun main() {
    val active = DisplayEntityManager.active
    val world = ClientLevel()
    val origin = Vec3(10.0, 0.0, 0.0)
    val first = Show.play(world, origin)
    Show.play(world, origin)
    AnimateManager.tickClient()
    check(active.isEmpty())
    AnimateManager.tickClient()
    check(active.size == 4)
    first.cancel()
    check(active.size == 2)
    AnimateManager.tickClient()
    check(active.single { it.pos.y == 1.0 }.pos.x == 14.0)
    repeat(3) { AnimateManager.tickClient() }
    check(active.size == 1)
    AnimateManager.tickClient()
    check(active.isEmpty())
}`
  };
  for (const [name,text] of Object.entries(files)) await writeFile(path.join(dir,name), text);
  const cp = [stdlib, api].join(path.delimiter);
  execFileSync('java', ['-cp', path.join(lib, '*'), 'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler', '-no-stdlib',
    '-no-reflect','-cp',cp,'-d','out',...Object.keys(files)], {cwd:dir, stdio:'inherit'});
  execFileSync('java', ['-cp', ['out',cp].join(path.delimiter),'test.fx.RunKt'], {cwd:dir, stdio:'inherit'});
});
