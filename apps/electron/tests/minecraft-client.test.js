const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { loadMinecraftClient, loadBuiltinMinecraftResources } = require('../src/minecraft-client');
const { archive } = require('../src/minecraft-builtin-lock.json');
const { languagePath, texturePath, writeClientArchive } = require('./fixtures/minecraft-client.cjs');

const target = { version: '1.21.1' };

async function temporaryClient(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'coo-minecraft-client-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return path.join(root, 'client.jar');
}

test('client archive exposes only resource bytes, independent of its filename and contents outside assets', async (t) => {
  const file = await temporaryClient(t);
  await writeClientArchive(file);
  const client = await loadMinecraftClient(file, target);
  assert.equal(client.version, '1.21.1');
  assert.deepEqual(JSON.parse(await client.read(languagePath)), { 'block.minecraft.stone': 'Original stone' });
  assert.equal((await client.read(texturePath)).subarray(1, 4).toString(), 'PNG');
  await assert.rejects(client.read('main.class'), /只能读取.*assets/);
  await assert.rejects(client.read('assets/minecraft/models/../version.json'), /只能读取.*assets/);
  await assert.rejects(client.read('assets/minecraft/models/absent.json'), /包内缺少/);
});

test('client archive version comes from its contents and unreadable or corrupted packages are rejected', async (t) => {
  const file = await temporaryClient(t);
  const looksCorrect = path.join(path.dirname(file), '1.21.1.jar');
  await writeClientArchive(looksCorrect, { version: '1.20.4' });
  await assert.rejects(loadMinecraftClient(looksCorrect, target), /1\.20\.4.*1\.21\.1.*不匹配/);
  await assert.rejects(loadMinecraftClient(file, target), /文件不存在.*重新选择/);
  await fs.writeFile(file, 'not a zip archive');
  await assert.rejects(loadMinecraftClient(file, target), /无法读取 Minecraft 客户端包/);
  await writeClientArchive(file, { corrupt: true });
  await assert.rejects(loadMinecraftClient(file, target), /校验失败.*en_us\.json/);
});

test('switching packages or replacing a package at the same path cannot reuse stale resource bytes', async (t) => {
  const first = await temporaryClient(t);
  const second = path.join(path.dirname(first), 'other.jar');
  await writeClientArchive(first);
  await writeClientArchive(second, { block: 'Second stone' });
  const read = async (file) => JSON.parse(await (await loadMinecraftClient(file, target)).read(languagePath))['block.minecraft.stone'];
  assert.equal(await read(first), 'Original stone');
  assert.equal(await read(second), 'Second stone');
  await writeClientArchive(second, { block: 'Latest stone' });
  assert.equal(await read(second), 'Latest stone');
});

test('packaged resources must come from the fixed bundle and match its pinned digest', async (t) => {
  const resourcesPath = path.dirname(await temporaryClient(t));
  const builtin = { isPackaged: true, resourcesPath };
  await assert.rejects(loadBuiltinMinecraftResources(builtin, target), /内置资源包.*文件不存在/);
  const folder = path.join(resourcesPath, 'minecraft');
  await fs.mkdir(folder);
  const file = path.join(folder, archive);
  await writeClientArchive(file);
  await assert.rejects(loadBuiltinMinecraftResources(builtin, target), /内置资源包.*SHA-256 校验失败/);
  await assert.rejects(loadMinecraftClient(file, target), /\.jar 文件/);
});
