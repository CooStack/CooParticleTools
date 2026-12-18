import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { blockModelChoices, loadMinecraftModel, resolveTexture } from '../src/modules/minecraft/models.ts';
import { resourcePath } from '../src/modules/minecraft/resources.ts';
import { specialGeometry } from '../src/modules/minecraft/special.ts';

const require = createRequire(import.meta.url);
const { loadMinecraftClient, loadBuiltinMinecraftResources } = require('../../electron/src/minecraft-client');
const { archive } = require('../../electron/src/minecraft-builtin-lock.json');
const clientPath = process.env.COO_MINECRAFT_CLIENT_TEST_JAR;
const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const resourcesPath = process.env.COO_PACKAGED_RESOURCES_PATH;
const hasBuiltin = resourcesPath || existsSync(new URL(`../../electron/build/minecraft/${archive}`, import.meta.url));
const target = { version: '1.21.1' };

test('weighted variants replay deterministically and multipart combines matching conditions', () => {
  const one = { model: 'primary', weight: 2 };
  const two = { model: 'secondary', weight: 3 };
  const def = { multipart: [
    { apply: [one, two] },
    { when: { OR: [{ north: 'true' }, { east: 'up|side' }] }, apply: { model: 'arm', uvlock: true } },
    { when: { AND: [{ east: '!none' }, { south: 'true' }] }, apply: { model: 'corner' } },
  ] };
  const state = { north: 'false', east: 'side', south: 'false' };
  const first = blockModelChoices(def, state, 18);
  assert.deepEqual(blockModelChoices(def, state, 18), first);
  assert.deepEqual(first.slice(1), [{ model: 'arm', uvlock: true }]);
  assert.equal(blockModelChoices(def, { ...state, south: 'true' }, 18).at(-1).model, 'corner');
  assert.equal(new Set(Array.from({ length: 50 }, (_, seed) => blockModelChoices(def, state, seed)[0].model)).size, 2);
});

test('vanilla 1.21.1 provides real registry IDs and model dependencies', { skip: !clientPath }, async () => {
  const client = await loadMinecraftClient(clientPath, { version: '1.21.1' });
  const source = { catalog: await client.catalog(), read: client.read };
  const { resources } = source.catalog;
  assert.equal(resources.filter(x => x.kind === 'block').length, 1060);
  assert.equal(resources.filter(x => x.kind === 'item').length, 1333);
  assert.equal(resources.some(x => x.id === 'minecraft:bow_pulling_1'), false);

  const log = await loadMinecraftModel(source, { kind: 'block', id: 'minecraft:oak_log', state: { axis: 'x' } });
  assert.equal(log.parts[0].x, 90);
  assert.ok(log.parts[0].data.elements.length);
  const stairsOptions = { kind: 'block', id: 'minecraft:oak_stairs', state: { facing: 'east', shape: 'outer_left' } };
  const stairs = await loadMinecraftModel(source, stairsOptions);
  assert.equal(stairs.state.half, 'bottom');
  assert.equal(stairs.parts[0].data.elements.length, 2);
  await assert.rejects(loadMinecraftModel(source, { ...stairsOptions, state: { facing: 'somewhere' } }), /不支持方块状态/);
  const torch = await loadMinecraftModel(source, { kind: 'block', id: 'minecraft:wall_torch' });
  assert.ok(torch.parts[0].data.elements.some(element => element.rotation));
  const fence = await loadMinecraftModel(source, { kind: 'block', id: 'minecraft:oak_fence', state: { north: 'true', south: 'true' } });
  assert.equal(fence.parts.length, 3);
  const glass = await loadMinecraftModel(source, { kind: 'block', id: 'minecraft:glass_pane', state: { east: 'true' } });
  assert.equal(glass.parts.length, 5);
  const redstone = await loadMinecraftModel(source, { kind: 'block', id: 'minecraft:redstone_wire', state: { power: '15', east: 'up' } });
  assert.ok(redstone.parts.length > 1);
  const bow = await loadMinecraftModel(source, { kind: 'item', id: 'minecraft:bow', itemPredicates: { pulling: 1, pull: .7 } });
  assert.equal(bow.parts[0].model, 'item/bow_pulling_1');
  assert.equal(bow.parts[0].data.builtin, 'generated');
  assert.ok(bow.parts[0].data.display.thirdperson_righthand);
  const leather = await loadMinecraftModel(source, { kind: 'item', id: 'minecraft:leather_chestplate' });
  assert.equal(resolveTexture(leather.parts[0].data, '#layer1'), 'minecraft:item/leather_chestplate_overlay');
  const heavyCore = await loadMinecraftModel(source, { kind: 'block', id: 'minecraft:heavy_core' });
  const coreModel = heavyCore.parts[0].data;
  assert.equal(resolveTexture(coreModel, coreModel.elements[0].faces.up.texture), 'block/heavy_core');
});

async function verifyDefaultModels(source) {
  const stats = { static: 0, generated: 0, special: 0, invisible: 0 };
  const textures = new Set();
  for (const entry of source.catalog.resources) {
    const { identifier, parts, state } = await loadMinecraftModel(source, entry);
    if (!parts.length) {
      stats.invisible++;
      continue;
    }
    const special = specialGeometry(identifier, entry, state);
    const builtin = parts[0].data.builtin;
    stats[special ? 'special' : builtin === 'generated' ? 'generated' : 'static']++;
    for (const { data } of parts) {
      if (!special && data.builtin === 'generated') {
        const layers = Object.keys(data.textures ?? {}).filter(key => /^layer\d+$/.test(key));
        assert.ok(layers.length, `${entry.kind} ${identifier} has no sprite layers`);
        for (const layer of layers) textures.add(resolveTexture(data, `#${layer}`));
      } else {
        const elements = special?.elements ?? data.elements;
        assert.ok(elements?.length, `${entry.kind} ${identifier} has no drawable geometry`);
        for (const element of elements) {
          for (const { texture } of Object.values(element.faces)) textures.add(resolveTexture(data, texture));
        }
      }
    }
  }
  for (const id of textures) {
    const path = resourcePath(id, 'textures', 'png');
    const png = await source.read(path);
    assert.equal(png.subarray(1, 4).toString(), 'PNG', path);
  }
  assert.deepEqual(stats, { static: 1585, generated: 605, special: 194, invisible: 9 });
}

test('the official 1.21.1 client provides 2393 default model paths with readable textures', { skip: !clientPath }, async () => {
  const client = await loadMinecraftClient(clientPath, target);
  await verifyDefaultModels({ catalog: await client.catalog(), read: client.read });
});

test('the built-in 1.21.1 archive provides all 2393 default models and offline Chinese names', { skip: !hasBuiltin }, async () => {
  const client = await loadBuiltinMinecraftResources({ isPackaged: Boolean(resourcesPath), resourcesPath, repoRoot }, target);
  const catalog = await client.catalog();
  assert.equal(catalog.locale, 'zh_cn');
  assert.equal(catalog.resources.find(row => row.id === 'minecraft:oak_stairs' && row.kind === 'block').name, '橡木楼梯');
  assert.equal(catalog.resources.find(row => row.id === 'minecraft:diamond_sword').name, '钻石剑');
  await verifyDefaultModels({ catalog, read: client.read });
});
