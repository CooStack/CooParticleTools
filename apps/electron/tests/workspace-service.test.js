'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { createWorkspaceService } = require('../src/workspace-service');
const { openWorkspace, bindModule, createWorkspaceProject } = require('../src/particle-workspace');

const workspaceKey = 'activeParticleWorkspace';
const project = {
  modulePath: 'main', packageName: 'cn.coostack.effects', name: 'Wave', type: 'generator',
  text: JSON.stringify({ tool: 'generator', name: 'Wave', kotlin: { packageName: 'cn.coostack.effects' } }),
};

async function fixture(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'workspace-service-test-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const root = path.join(directory, 'workspace');
  await fs.mkdir(path.join(root, 'main'), { recursive: true });
  await openWorkspace(root, { create: true });
  await bindModule(root, path.join(root, 'main'), 'cn.coostack');

  const values = new Map([[workspaceKey, root]]);
  const preferences = {
    async read(key) { return values.get(key) ?? null; },
    async write(key, value) { values.set(key, value); return value; },
  };
  const clientValues = new Map();
  const minecraftClientPreferences = {
    async read(key) { return clientValues.get(key) ?? null; },
    async write(key, value) { clientValues.set(key, value); return value; },
  };
  const calls = [];
  const service = createWorkspaceService({
    preferences,
    minecraftClientPreferences,
    loadBuiltinResources: async (target) => {
      calls.push(['builtin', target]);
      return { version: '1.21.1', revision: 'builtin-r1', async catalog() { return { resources: [] }; }, async read() { return Buffer.from('builtin'); } };
    },
  });
  return { root, service, preferences, clientValues, calls };
}

test('workspace operations reject a stale root and the serial queue recovers for the active root', async (t) => {
  const { root, service, calls } = await fixture(t);
  await assert.rejects(service.saveMinecraftTarget(path.join(path.dirname(root), 'old-root')), /工作区已切换/);

  const result = await service.saveMinecraftTarget(root);
  assert.equal(result.ok, true);
  assert.equal(result.minecraftTarget.version, '1.21.1');
  assert.deepEqual(calls, []);
});

test('a failed queued project operation does not block the following write', async (t) => {
  const { root, service } = await fixture(t);
  await assert.rejects(service.createProject({ root, ...project, name: '../invalid' }), /标识符/);
  const created = await service.createProject({ root, ...project });
  assert.equal(created.ok, true);
  assert.equal(path.basename(created.filePath), 'Wave.cpe');
});

test('background reads preserve the active workspace; opening a project restores its root', async (t) => {
  const { root, service, preferences } = await fixture(t);
  const { filePath } = await service.createProject({ root, ...project });
  await preferences.write(workspaceKey, null);
  const background = await service.readProject(filePath, { addToRecent: false });
  assert.equal(background.workspaceRoot, root);
  assert.equal(background.writableFilePath, filePath);
  assert.equal(await preferences.read(workspaceKey), null);
  assert.deepEqual(await service.readProject(filePath), background);
  assert.equal(await preferences.read(workspaceKey), root);

  const backup = path.join(root, 'auto_save', 'Wave.autosave-5m.cpe');
  await fs.mkdir(path.dirname(backup));
  await fs.writeFile(backup, project.text);
  const recovered = await service.readProject(backup);
  assert.equal(recovered.filePath, backup);
  assert.equal(path.dirname(recovered.writableFilePath), root);
  assert.match(path.basename(recovered.writableFilePath), /^Wave\.recovered-\d+\.cpe$/);
  assert.deepEqual(await service.getExportTarget(backup), { ok: true, target: null });
});

test('workspace service performs project creation, lookup, export and conflict handling', async (t) => {
  const { root, service } = await fixture(t);
  const created = await service.createProject({ root, ...project });
  assert.equal(created.ok, true);
  assert.equal(created.workspaceRoot, root);
  assert.equal(path.basename(created.filePath), 'Wave.cpe');

  const lookup = await service.getExportTarget(created.filePath);
  assert.equal(lookup.ok, true);
  assert.equal(lookup.target.filePath, path.join(root, 'main/src/main/kotlin/cn/coostack/effects/Wave.kt'));
  const kotlin = 'package cn.coostack.effects\n\nclass Wave\n';
  assert.deepEqual(await service.exportKotlin(created.filePath, kotlin, { overwrite: false }), {
    ok: true, filePath: lookup.target.filePath,
  });
  assert.deepEqual(await service.exportKotlin(created.filePath, kotlin, { overwrite: false }), { ok: false, conflict: true });
  assert.equal(await fs.readFile(lookup.target.filePath, 'utf8'), kotlin);
});

test('resource reads honor each workspace source preference and reject stale revisions', async (t) => {
  const { root, service, calls } = await fixture(t);
  const catalog = await service.listMinecraftResources(root);
  assert.equal(catalog.revision, 'builtin-r1');
  const read = await service.readMinecraftResource({ root, path: 'assets/minecraft/lang/en_us.json', revision: 'builtin-r1' });
  assert.equal(Buffer.from(read.bytes).toString(), 'builtin');
  await assert.rejects(service.readMinecraftResource({ root, path: 'assets/minecraft/lang/en_us.json', revision: 'stale' }), /来源已更换/);
  assert.equal(calls.length, 3);
  assert.ok(calls.every(([kind, target]) => kind === 'builtin' && target.version === '1.21.1'));
});

test('resource source preference switches from builtin to the selected local client', async (t) => {
  const { root, preferences, clientValues } = await fixture(t);
  const localCalls = [];
  const localService = createWorkspaceService({
    preferences,
    minecraftClientPreferences: {
      async read(key) { return clientValues.get(key) ?? null; },
      async write(key, value) { clientValues.set(key, value); return value; },
    },
    loadBuiltinResources: async () => ({ version: '1.21.1', revision: 'builtin-r1', async catalog() { return {}; }, async read() { return Buffer.from('builtin'); } }),
    loadLocalResources: async (filePath, target) => {
      localCalls.push({ filePath, target });
      return { version: target.version, revision: 'local-r1', async catalog() { return {}; }, async read() { return Buffer.from('local'); } };
    },
  });
  await localService.setMinecraftSource(root, 'C:\\Minecraft\\client.jar');
  const result = await localService.listMinecraftResources(root);
  assert.equal(result.revision, 'local-r1');
  assert.equal(localCalls.length, 2);
  assert.ok(localCalls.every(({ filePath, target }) => filePath === 'C:\\Minecraft\\client.jar'
    && target.version === '1.21.1' && target.status === 'saved'));
});
