import assert from 'node:assert/strict';
import { test } from 'node:test';
import { zipSync, strToU8 } from 'three/addons/libs/fflate.module.js';
import { indexItemFiles, prepareExternalItem } from '../src/modules/minecraft/import-item.ts';
import { externalItemSource } from '../src/modules/minecraft/external-item.ts';
import { loadMinecraftModel, resolveTexture } from '../src/modules/minecraft/models.ts';
import { createAction, createArray, createDisplayProject, createNode, evaluateScene, normalizeDisplayProject } from '../src/modules/display/scene.ts';
import { encodeDisplayFrame, generateDisplayKotlin } from '../src/modules/display/kotlin.ts';
import { evaluateEmittedDisplay } from '../src/modules/generator/display-preview.ts';
import { parseProjectText } from '../src/modules/projects/project-types.js';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const json = object => strToU8(JSON.stringify(object));
const model = { textures: { paint: 'fx:item/gem', side: '#paint' }, elements: [
  { from: [1, 2, 3], to: [8, 10, 12], faces: { east: { texture: '#side', uv: [0, 0, 8, 12] } } }
] };
const read = async files => {
  const { entries, choices } = await indexItemFiles(files);
  return prepareExternalItem('', entries, choices[0]);
};

test('资源包按命名空间解析父模型和别名，只内嵌选中的依赖，重开仍能读取', async () => {
  const entry = 'assets/fx/models/item/gem.json';
  const image = 'assets/fx/textures/item/gem.png';
  const pack = zipSync({
    [entry]: json({ parent: 'lib:item/base', textures: { paint: 'fx:item/gem' } }),
    'assets/lib/models/item/base.json': json({ ...model, textures: { side: '#paint' } }),
    [image]: png, [`${image}.mcmeta`]: json({ animation: { frametime: 2 } }),
    'assets/other/textures/item/gem.png': strToU8('unrelated'), 'foo.class': strToU8('ignore')
  });
  const { entries } = await indexItemFiles([new File([pack], 'mod.jar')]);
  const { id, item } = await prepareExternalItem('', entries, entry);
  const project = createDisplayProject();
  project.externalItems = { [id]: item };
  project.nodes.push({ ...createNode('item'), resource: id });
  const saved = normalizeDisplayProject(parseProjectText(JSON.stringify(project), 'model.cpd').payload);
  const node = evaluateScene(saved, 0)[0];
  assert.equal(Object.keys(node.externalItem.files).length, 4);
  const source = externalItemSource('', node.resource, node.externalItem);
  const { parts: [{ data }] } = await loadMinecraftModel(source, { id, kind: 'item' });
  assert.equal(resolveTexture(data, data.elements[0].faces.east.texture), 'fx:item/gem');
  assert.deepEqual(Buffer.from(await source.read(image)), png);
  assert.deepEqual(source.catalog.animatedTextures, [`${image}.mcmeta`]);
});

test('散选模型和 PNG、同名独立纹理、成员覆盖和动作切换共享物品引用，导出只携带标识', async () => {
  const a = await read([new File([png], 'Gem.PNG'), new File([json(model)], 'shape.json')]);
  const b = await read([new File([png], 'gem.png')]);
  const project = createDisplayProject();
  const node = createNode('item');
  project.nodes.push(node);
  assert.doesNotMatch(generateDisplayKotlin(project), /Items.PAPER|TODO/);
  project.externalItems = { [a.id]: a.item, [b.id]: b.item };
  node.array = createArray();
  node.array.builder.state.root.children[0].params.count = 3;
  node.array.overrides[1] = { resource: a.id };
  const action = createAction('change', 4);
  action.tracks.push({ property: 'resource', nodeId: `${node.id}#2`, keys: [{ tick: 2, value: b.id, interpolation: 'hold' }] });
  project.actions.push(action);
  const nodes = evaluateScene(project, 2, action.id);
  assert.deepEqual(nodes.map(n => n.externalItem), [undefined, a.item, b.item]);
  assert.equal(evaluateScene(project, 0, action.id)[2].externalItem, undefined);
  const emitted = evaluateEmittedDisplay({ ...node.position, displayTick: 2, displayKey: 'one',
    displayEmission: { asset: { project }, rotation: node.rotation, scale: node.scale, action: action.id } });
  assert.equal(emitted[1].externalItem, a.item);
  const frame = Buffer.from(encodeDisplayFrame(nodes, node.position), 'base64').toString();
  assert.deepEqual(JSON.parse(frame).map(row => row[6]), [node.resource, a.id, b.id]);
  assert.doesNotMatch(frame, /iVBOR|shape.json/);
  for (const mapping of ['mojmap', 'yarn']) {
    const code = generateDisplayKotlin({ ...project, mapping });
    assert.ok(code.includes(`"${a.id}" -> ItemStack(Items.PAPER)`));
    assert.equal(code.match(/Items\.PAPER/g).length, 2);
    assert.match(code, /TODO：shape.json/);
    assert.match(code, /else -> ItemStack\(.*\.ITEM\./);
    assert.doesNotMatch(code, /iVBOR/);
  }
  delete project.externalItems[a.id];
  assert.throws(() => generateDisplayKotlin(project), /外部物品引用无效/);
});

test('拒绝不完整的依赖、路径穿越、循环、错误模型和损坏的工程项', async () => {
  const file = data => new File([json(data)], 'custom.json');
  await assert.rejects(read([file(model)]), /缺少纹理.*gem.png/);
  await assert.rejects(read([file({ parent: 'fx:item/custom' })]), /模型父级循环/);
  await assert.rejects(read([file({ parent: 'item/generated', textures: { layer0: '#layer0' } })]), /纹理引用循环/);
  await assert.rejects(read([file({ elements: [{ from: [2,3] }] })]), /坐标/);
  await assert.rejects(read([file({ parent: '../other' })]), /资源 ID 无效/);
  await assert.rejects(read([file({ parent: 'item/generated', textures: { layer0: 'a:item/gem', layer1: 'b:item/gem' } }), new File([png], 'gem.png')]), /同名/);
  await assert.rejects(read([new File([png], 'x.png'), new File([png], 'X.png')]), /重名/);
  await assert.rejects(read([new File([zipSync({ '../assets/fx/textures/x.png': png })], 'pack.zip')]), /路径无效/);
  assert.throws(() => normalizeDisplayProject({ ...createDisplayProject(), externalItems: { bad: {} } }), /外部物品/);
});

test('资源包目录和散选纹理互不覆盖，不依赖工作区客户端也能读取自包含资源', async () => {
  function entry(path, bytes) {
    const file = new File([bytes], path.split('/').at(-1));
    return Object.defineProperty(file, 'webkitRelativePath', { value: `pack/${path}` });
  }
  const path = 'assets/fx/textures/item/gem.png';
  const { entries } = await indexItemFiles([entry('assets/fx/models/item/gem.json', json(model)), entry(path, png),
    new File(['bad'], 'gem.png'), entry('assets/fx/lang/zh_cn.json', json({}))]);
  const { id, item } = await prepareExternalItem('offline', entries, 'assets/fx/models/item/gem.json');
  assert.deepEqual(Buffer.from(await externalItemSource('offline', id, item).read(path)), png);
  assert.equal(entries.size, 3);
});
