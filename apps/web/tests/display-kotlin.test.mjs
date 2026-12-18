import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Matrix4 } from 'three';
import { createAction, createArray, createDisplayProject, createNode, evaluateScene } from '../src/modules/display/scene.ts';
import { encodeDisplayFrame, generateDisplayKotlin } from '../src/modules/display/kotlin.ts';

const decode = encoded => JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'));

function readClips(source) {
  const chunks = Array.from(source.matchAll(/^ +"([A-Za-z0-9+/=:]+)",?$/gm), m => m[1]);
  assert.ok(chunks.every(chunk => chunk.length <= 65535));
  const [header, ...frames] = chunks.join('').split(':');
  return { clips: decode(header), frames: frames.map(decode) };
}

function fixture() {
  const project = createDisplayProject('Formation', 'example.when', 'mojmap');
  const group = createNode('group');
  const item = createNode('item', '剑', group.id);
  const tip = createNode('anchor', '挂点', item.id);
  const block = createNode('block');
  item.itemContext = 'firstperson_lefthand';
  item.glint = true;
  item.modelRotation.y = 90;
  tip.position.x = 2;
  block.resource = 'minecraft:oak_log';
  block.state = { axis: 'z' };
  project.nodes.push(group, item, tip, block);
  return { project, group, item, tip, block };
}

test('D5 导出错开的排列、挂点、资源覆盖和末帧，不改写源素材', () => {
  const { project, item, tip, block } = fixture();
  item.array = createArray();
  item.array.builder.state.root.children[0].params.count = 24;
  item.array.stagger.order = 'forward';
  item.array.overrides[4] = { resource: 'minecraft:apple' };
  const action = createAction('上升', 10);
  action.tracks.push({ nodeId: item.id, property: 'position', expressions: { y: 'age' }, keys: [] });
  action.tracks.push({ nodeId: block.id, property: 'visible', keys: [{ tick: 2, value: false, interpolation: 'hold' }] });
  project.actions.push(action);
  const before = structuredClone(project);
  const source = generateDisplayKotlin(project);
  assert.deepEqual(project, before);
  assert.match(source, /package example\.`when`/);
  const { clips, frames } = readClips(source);
  assert.equal(clips[0][0], action.id);
  assert.equal(clips[0][3].length, 57);
  const at = (tick, id) => frames[clips[0][3][tick]].find(row => row[0] === id);
  assert.equal(at(0, `${item.id}#4`)[6], 'minecraft:apple');
  assert.equal(at(56, `${tip.id}#23`)[2][13], 10);
  assert.equal(at(46, `${tip.id}#23`)[2][13], 0);
  assert.equal(at(1, block.id)[5], 'block');
  assert.equal(at(2, block.id)[5], '');
  assert.deepEqual(at(0, block.id)[7], { axis: 'z' });
});

test('A5 整帧扣除实例原点，挂点不继承模型方向修正，保留物品上下文和光效', () => {
  const { project, item, tip, group } = fixture();
  const origin = { x: 12, y: 3, z: -20 };
  group.facing = 'billboard';
  const rootMatrix = new Matrix4().makeTranslation(12, 3, -20).toArray();
  const nodes = evaluateScene(project, 0, null, { rootMatrix });
  const frame = decode(encodeDisplayFrame(nodes, origin));
  const row = frame.find(n => n[0] === item.id);
  assert.deepEqual(row[2], new Matrix4().toArray());
  assert.notDeepEqual(row[2], row[3]);
  assert.deepEqual(row.slice(8), ['FIRST_PERSON_LEFT_HAND', true]);
  assert.deepEqual(frame.find(n => n[0] === tip.id)[2].slice(12, 15), [2, 0, 0]);
  assert.deepEqual(frame.find(n => n[0] === group.id)[4], [0, 0, 0]);
});

test('D5 相同姿态共享帧，保留循环长度和最后的切换', () => {
  const { project, block } = fixture();
  const action = createAction('循环', 4);
  action.loop = true;
  action.tracks.push({ nodeId: block.id, property: 'state', keys: [{ tick: 3, value: { axis: 'y' }, interpolation: 'hold' }] });
  project.actions.push(action);
  const { clips, frames } = readClips(generateDisplayKotlin(project));
  assert.deepEqual(clips[0].slice(2), [4, [0, 0, 0, 1, 0]]);
  assert.equal(frames.length, 2);
});

test('Yarn 的渲染和资源调用使用真实名称，烘焙帧与 Mojmap 一致', () => {
  const { project } = fixture();
  const mojmap = generateDisplayKotlin(project);
  const yarn = generateDisplayKotlin({ ...project, mapping: 'yarn' });
  assert.deepEqual(readClips(yarn), readClips(mojmap));
  assert.match(yarn, /net\.minecraft\.client\.render\.Camera\b/);
  assert.match(yarn, /camera\.pos, position\(delta\)/);
  assert.match(yarn, /modelMatrixStack\.multiplyPositionMatrix\(node\.model\)/);
  assert.match(yarn, /blockRenderManager\.renderBlockAsEntity[\s\S]*itemRenderer\.renderItem/);
  assert.match(yarn, /LightmapTextureManager\.MAX_LIGHT_COORDINATE, OverlayTexture\.DEFAULT_UV/);
  assert.match(yarn, /Registries\.BLOCK\.getOrEmpty\(Identifier\.of\(resource\)\)/);
  assert.match(yarn, /state\.with\(property, property\.parse\(value\)\.orElseThrow\(\)\)/);
  assert.match(yarn, /DataComponentTypes\.ENCHANTMENT_GLINT_OVERRIDE/);
});

test('D5 非法资源、上下文、映射、类名和网络超长帧明确失败', () => {
  const { project, item } = fixture();
  assert.throws(() => generateDisplayKotlin({ ...project, mapping: 'intermediary' }), /不支持.*intermediary/);
  assert.throws(() => generateDisplayKotlin({ ...project, projectName: 'bad.name' }), /标识符/);
  item.itemContext = 'unknown';
  assert.throws(() => generateDisplayKotlin(project), /上下文/);
  item.itemContext = 'fixed';
  const nodes = evaluateScene(project, 0);
  assert.throws(() => encodeDisplayFrame(Array(200).fill(nodes).flat(), item.position), /上限/);
  item.resource = '../invalid model';
  assert.throws(() => generateDisplayKotlin(project), /资源标识/);
});
