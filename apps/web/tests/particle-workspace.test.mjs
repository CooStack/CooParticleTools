import assert from 'node:assert/strict';
import test from 'node:test';
import { createProjectPayload, parseProjectText, PARTICLE_PROJECT_EXTENSIONS } from '../src/modules/projects/project-types.js';
import { pointsWorkspaceKotlin } from '../src/services/shell/workspace-kotlin.js';
import { exportWorkspaceBatch, workspaceProjectFiles } from '../src/services/shell/workspace-batch.js';
import { assetCatalog } from '../src/modules/animation/assets.js';
import { readAsset } from '../src/modules/projects/asset-catalog.ts';
import { workspacePointSets } from '../src/modules/display/array-edit.ts';
import { newClip } from '../src/modules/animation/score.js';

test('batch export and the asset catalog include projects in sibling packages', async () => {
  const file = { name: 'Wave.cpe', filePath: '/work/particle-tools/common/cn/effects/Wave.cpe' };
  const modules = [{ path: 'common', tree: { packageName: 'cn.particle', files: [], folders: [] },
    additionalTrees: [{ packageName: 'cn.effects', files: [file], folders: [] }] }];
  assert.deepEqual(workspaceProjectFiles(modules), [file]);
  const shell = { listParticleWorkspace: async () => ({ ok: true, root: '/work', modules }) };
  const catalog = await assetCatalog(shell, null, '/work');
  assert.equal(catalog.length, 1);
  assert.equal(catalog[0].packageName, 'cn.effects');
  assert.equal(catalog[0].filePath, file.filePath);
});

test('the workspace catalog keeps owner metadata but only marks referenceable assets', async () => {
  const root = 'D:\\Effects\\';
  const files = ['Shot.cpa', 'Arc.CPB', 'Legacy.cp', 'Blade.v2.CPD', 'Ash.cpe', 'Sky.cpc']
    .map(name => ({ name, filePath: `${root}main\\fx\\${name}` }));
  const tree = { packageName: 'fx', files, folders: [] };
  const workspace = { ok: true, root, modules: [{ path: '', tree }, { path: 'unbound' }] };
  const shell = {
    listParticleWorkspace: async () => workspace,
    async readTextFile(path, options) {
      assert.equal(path, files[3].filePath);
      assert.deepEqual(options, { addToRecent: false });
      return { ok: true, text: '{"tool":"display"}' };
    }
  };
  const items = await assetCatalog(shell, null, root);
  assert.deepEqual(items.map(item => item.type), ['', '', '', 'display', 'generator', 'composition']);
  assert.equal(items[0].modulePath, '');
  assert.equal(items[0].packageName, 'fx');
  assert.equal(items[3].key, 'main/fx/Blade.v2.CPD');
  assert.equal(items[3].name, 'Blade.v2');
  assert.equal((await readAsset(items[3], shell, null)).type, 'display');
  assert.deepEqual(workspacePointSets(workspace, root.toLowerCase()), [{ ...files[1], label: 'fx / Arc.CPB' }]);
  await assert.rejects(assetCatalog(shell, null, 'D:\\Other'), /工作区已切换/);
  assert.throws(() => workspacePointSets(workspace, 'D:\\Other'), /工作区已切换/);
});

test('standalone assets read repository records without requiring the desktop bridge', async () => {
  const records = ['animation', 'pointsbuilder', 'composition', 'display', 'generator']
    .map(tool => ({ id: `id-${tool}`, tool, name: tool, payload: { projectName: tool } }));
  const repository = {
    list: async () => records,
    get: async (type, id) => records.find(record => record.tool === type && record.id === id)
  };
  const items = await assetCatalog(null, repository);
  assert.deepEqual(items.map(item => item.key), ['id-composition', 'id-display', 'id-generator']);
  assert.deepEqual(await readAsset(items[0], null, repository), { type: 'composition', payload: records[2].payload });
  await assert.rejects(readAsset({ ...items[0], record: 'gone' }, null, repository), /找不到素材 composition/);
});

test('package export includes descendants but not similarly named siblings or other modules', () => {
  const pkg = (packageName, folders = []) => ({ packageName, files: [packageName], folders });
  const tree = pkg('cn.base', [pkg('cn.base.fire', [pkg('cn.base.fire.inner')]), pkg('cn.base.firefly')]);
  const modules = ['', 'common'].map(path => ({ path, tree, additionalTrees: [pkg('cn.other')] }));
  const files = (packageName) => workspaceProjectFiles(modules, { modulePath: '', packageName });
  assert.deepEqual(files('cn.base.fire'), ['cn.base.fire', 'cn.base.fire.inner']);
  assert.deepEqual(files('cn'), ['cn.base', 'cn.base.fire', 'cn.base.fire.inner', 'cn.base.firefly', 'cn.other']);
  assert.deepEqual(files('cn.missing'), []);
});

test('typed project extensions route their existing formats and generic .cp detects content', () => {
  for (const [type, extension] of Object.entries(PARTICLE_PROJECT_EXTENSIONS)) {
    const text = JSON.stringify(createProjectPayload(type, 'Wave', { packageName: 'cn.coostack.effects' }));
    assert.equal(parseProjectText(text, `Wave${extension}`).type, type);
    assert.equal(parseProjectText(text, 'Wave.cp').type, type);
    assert.equal(parseProjectText(text, 'Wave.json').type, type);
    const mismatched = type === 'pointsbuilder' ? '.cpe' : '.cpb';
    assert.throws(() => parseProjectText(text, `Wave${mismatched}`), /后缀/);
  }
});

test('display export uses the bound class and package in either mapping', async () => {
  const project = createProjectPayload('display', 'Sword', { packageName: 'old.assets' });
  assert.equal(project.mapping, 'mojmap');
  const file = { name: 'Blade', filePath: 'Blade.cpd' };
  let output;
  const shell = {
    readTextFile: async () => ({ ok: true, text: JSON.stringify(project) }),
    getWorkspaceExportTarget: async () => ({ ok: true, target: { name: 'Blade', packageName: 'cn.effects' } }),
    exportWorkspaceKotlin: async (_, text) => { output = text; return { ok: true }; }
  };
  assert.deepEqual(await exportWorkspaceBatch([file], shell, {}), { written: 1, skipped: 0, failures: [], stopped: false });
  assert.match(output, /^package cn\.effects\b/);
  assert.match(output, /class Blade\b/);
  assert.match(output, /class Blade\(pos: Vec3, world: Level\?\)/);
  project.mapping = 'yarn';
  assert.deepEqual(await exportWorkspaceBatch([file], shell, {}), { written: 1, skipped: 0, failures: [], stopped: false });
  assert.match(output, /^package cn\.effects\b/);
  assert.match(output, /class Blade\(pos: Vec3d, world: World\?\)/);
});

test('batch uses saved linked mappings and continues unrelated exports without rewriting snapshots', async () => {
  const root = '/work';
  const packageName = 'cn.effects';
  const ref = name => `data/${name}`;
  const files = ['Blade.cpd', 'Birth.cpe', 'Show.cpa', 'Other.cpe'].map(name => ({ name, filePath: `${root}/${ref(name)}` }));
  const [displayFile, emitterFile, animationFile, otherFile] = files;
  const config = { packageName: 'old.assets', mapping: 'yarn' };
  const blade = createProjectPayload('display', 'Original', config);
  const emitter = createProjectPayload('generator', 'OriginalEmitter', config);
  emitter.emitters[0].displayEmission = { enabled: true, asset: { path: ref(displayFile.name),
    className: 'OldBlade', packageName: 'old.assets', project: { ...blade, mapping: 'mojmap' } } };
  const animation = createProjectPayload('animation', 'OriginalAnimation', config);
  animation.playSide = 'client';
  animation.assets = [{ id: 'blade', name: 'Blade', type: 'display', ref: ref(displayFile.name) },
    { id: 'birth', name: 'Birth', type: 'generator', ref: ref(emitterFile.name) }];
  animation.clips = animation.assets.map(asset => ({ ...newClip(asset), end: 5 }));
  const other = createProjectPayload('generator', 'Other', { ...config, mapping: 'mojmap' });
  const projects = new Map(files.map((file, i) => [file.filePath, [blade, emitter, animation, other][i]]));
  const output = new Map();
  const shell = {
    listParticleWorkspace: async () => ({ ok: true, root, modules: [{ path: 'fabric', tree: { packageName, files, folders: [] } }] }),
    readTextFile: async path => ({ ok: true, workspaceRoot: root, text: JSON.stringify(projects.get(path)) }),
    getWorkspaceExportTarget: async path => ({ ok: true, target: { name: path.split('/').at(-1).split('.')[0], packageName } }),
    exportWorkspaceKotlin: async (path, text) => { output.set(path, text); return { ok: true }; }
  };
  assert.deepEqual(await exportWorkspaceBatch(files, shell, {}), { written: 4, skipped: 0, failures: [], stopped: false });
  assert.match(output.get(emitterFile.filePath), /cn\.effects\.Blade\(pos\.add\(rel\.toVector\(\)\), world\)/);
  assert.match(output.get(animationFile.filePath), /object Show[\s\S]*ClientWorld[\s\S]*DisplayEntityManager\.addClient/);
  assert.match(output.get(otherFile.filePath), /class Other\(pos: Vec3, world: Level\?\)/);
  assert.equal(emitter.emitters[0].displayEmission.asset.project.mapping, 'mojmap');

  output.clear();
  blade.mapping = 'mojmap';
  const result = await exportWorkspaceBatch(files, shell, {});
  assert.equal(result.written, 2);
  assert.equal(result.failures.length, 2);
  assert.ok(result.failures.every(message => /Blade.*使用 Mojmap，当前导出使用 Yarn/.test(message)));
  assert.deepEqual([...output.keys()], [displayFile.filePath, otherFile.filePath]);
});

test('batch export prompts per conflict, supports one or all, and stops before writing remaining files', async () => {
  const files = ['A', 'B', 'C', 'D', 'E'].map((name) => ({ name, filePath: `${name}.cpe` }));
  const calls = [];
  const shell = {
    readTextFile: async () => ({ ok: true, text: JSON.stringify(createProjectPayload('generator')) }),
    getWorkspaceExportTarget: async (filePath) => ({ ok: true, target: { filePath: filePath.replace('.cpe', '.kt') } }),
    exportWorkspaceKotlin: async (filePath, _text, { overwrite }) => {
      calls.push([filePath, overwrite]);
      return overwrite || filePath === 'A.cpe' ? { ok: true } : { ok: false, conflict: true };
    }
  };
  const options = {
    generate: () => 'generated Kotlin',
    confirmOverwrite: async (filePath) => {
      calls.push([filePath, 'confirm']);
      return { 'B.kt': 'once', 'C.kt': 'skip', 'D.kt': 'all' }[filePath];
    }
  };
  const result = await exportWorkspaceBatch(files, shell, options);
  assert.deepEqual(result, { written: 4, skipped: 1, failures: [], stopped: false });
  assert.deepEqual(calls, [
    ['A.cpe', false], ['B.cpe', false], ['B.kt', 'confirm'], ['B.cpe', true],
    ['C.cpe', false], ['C.kt', 'confirm'], ['D.cpe', false], ['D.kt', 'confirm'], ['D.cpe', true], ['E.cpe', true]
  ]);
  calls.length = 0;
  options.confirmOverwrite = () => 'stop';
  assert.deepEqual(await exportWorkspaceBatch(files, shell, options),
    { written: 1, skipped: 0, failures: [], stopped: true });
  assert.deepEqual(calls, [['A.cpe', false], ['B.cpe', false]]);
});

test('points export creates a Kotlin file with generated helpers, local declarations and expression', () => {
  const kotlin = pointsWorkspaceKotlin(
    { name: 'Wave', packageName: 'cn.coostack.effects' },
    {
      constants: ['private const val SCALE = 2.0'],
      declarations: ['private fun preset() = PointsBuilder()'],
      localDeclarations: ['val offset = RelativeLocation(0.0, SCALE, 0.0)'],
      expression: 'PointsBuilder()\n  .addBuilder(offset, preset())\n  .create()'
    }
  );
  assert.match(kotlin, /^package cn\.coostack\.effects\n/);
  assert.match(kotlin, /private const val SCALE = 2\.0\n\nprivate fun preset\(\)/);
  assert.match(kotlin, /fun Wave\(\) = run \{\n    val offset = [^\n]+\n\n    PointsBuilder\(\)\n      \.addBuilder\(offset, preset\(\)\)\n      \.create\(\)\n\}/);
});
