'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const {
  associatedProjectPath, openWorkspace, listWorkspace, bindModule, createWorkspacePackage, createWorkspaceProject,
  saveWorkspaceMinecraftTarget,
  snapshotWorkspacePackage, pasteWorkspacePackage, deleteWorkspacePackage,
  locateWorkspaceProject, pasteWorkspaceProject, renameWorkspaceProject, moveWorkspaceProject, deleteWorkspaceProject,
  workspaceExportTarget, exportWorkspaceKotlin
} = require('../src/particle-workspace');

async function fixture(t) {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'particle-workspace-test-'));
  t.after(() => fs.rm(temporary, { recursive: true, force: true }));
  const { root } = await openWorkspace(temporary, { create: true });
  return root;
}

const project = { modulePath: 'main', packageName: 'cn.coostack.effects', name: 'Wave', type: 'generator', text: '{"tool":"generator"}' };
const kotlin = (value) => `package cn.coostack.effects\n\nval wave = ${value}\n`;

test('package actions copy nested tool projects, preserve source and backups, and hide deleted packages', async (t) => {
  const root = await fixture(t);
  for (const name of ['main', 'shared']) {
    const dir = path.join(root, name);
    await fs.mkdir(dir);
    await bindModule(root, dir, 'cn.coostack');
  }
  const parent = { modulePath: 'main', packageName: 'cn.coostack' };
  const target = { ...parent, packageName: 'cn.coostack.effects' };
  await createWorkspacePackage(root, { ...parent, name: 'effects.nested.empty' });
  const original = await createWorkspaceProject(root, project);
  const childPackage = `${target.packageName}.nested`;
  const child = await createWorkspaceProject(root, {
    ...project, packageName: childPackage, name: 'Circle', type: 'composition',
    text: JSON.stringify({ tool: 'composition', projectName: 'Circle', packageName: childPackage, cards: [] })
  });
  const originalKotlin = await exportWorkspaceKotlin(original, kotlin(1));
  const childKotlin = await exportWorkspaceKotlin(child, `package ${childPackage}\n\nval original = 1\n`);
  const backupDir = path.join(path.dirname(child), 'auto_save');
  await fs.mkdir(backupDir);
  const backup = path.join(backupDir, path.basename(child));
  await fs.copyFile(child, backup);
  const otherToolFile = path.join(path.dirname(child), 'keep.txt');
  await fs.writeFile(otherToolFile, 'keep');
  const sibling = await createWorkspaceProject(root, { ...project, packageName: `${target.packageName}Sibling` });

  const snapshot = await snapshotWorkspacePackage(root, target);
  assert.equal(snapshot.folders[0].folders[0].name, 'empty');
  assert.deepEqual(snapshot.folders[0].files.map(({ name }) => name), ['Circle.cpc']);
  await assert.rejects(pasteWorkspacePackage(root, { ...parent, name: 'effects', snapshot }), /子包已存在/);
  const packageName = await pasteWorkspacePackage(root, { ...parent, modulePath: 'shared', name: 'copy', snapshot });
  const { modules: [, { tree }] } = await listWorkspace(root);
  const copy = tree.folders.find((folder) => folder.packageName === packageName);
  assert.equal(copy.folders[0].folders[0].name, 'empty');
  const copiedEmitter = copy.files[0].filePath;
  const copiedComposition = copy.folders[0].files[0].filePath;
  assert.equal(JSON.parse(await fs.readFile(copiedEmitter, 'utf8')).kotlin.packageName, packageName);
  assert.equal(JSON.parse(await fs.readFile(copiedComposition, 'utf8')).packageName, `${packageName}.nested`);
  const copiedExport = await workspaceExportTarget(copiedComposition);
  assert.equal(copiedExport.target, path.join(root, 'shared/src/main/kotlin/cn/coostack/copy/nested/Circle.kt'));
  await assert.rejects(fs.stat(copiedExport.target), { code: 'ENOENT' });

  const removed = await deleteWorkspacePackage(root, target);
  assert.deepEqual(removed.files, [original, child]);
  await assert.rejects(fs.stat(original), { code: 'ENOENT' });
  await assert.rejects(fs.stat(child), { code: 'ENOENT' });
  assert.equal(await fs.readFile(otherToolFile, 'utf8'), 'keep');
  for (const file of [backup, sibling, originalKotlin, childKotlin, copiedEmitter, copiedComposition]) {
    assert.ok((await fs.stat(file)).isFile());
  }
  assert.ok(!(await listWorkspace(root)).modules[0].tree.folders.some((folder) => folder.packageName === target.packageName));
  await assert.rejects(snapshotWorkspacePackage(root, target), /包不存在/);
  await pasteWorkspacePackage(root, { ...parent, name: 'effects', snapshot });
  assert.match(await fs.readFile(original, 'utf8'), /"className": "Wave"/);
  assert.ok((await fs.stat(backup)).isFile());
});

test('module and package tree merges Kotlin packages with managed project files', async (t) => {
  const root = await fixture(t);
  const module = path.join(root, 'main');
  await fs.mkdir(path.join(module, 'src/main/kotlin/cn/coostack/effects'), { recursive: true });
  await bindModule(root, module, 'cn.coostack');
  const filePath = await createWorkspaceProject(root, project);
  assert.equal(filePath, path.join(root, 'particle-tools/main/cn/coostack/effects/Wave.cpe'));
  const backup = path.join(path.dirname(filePath), 'auto_save', 'Wave.cpe');
  await fs.mkdir(path.dirname(backup));
  await fs.copyFile(filePath, backup);
  await createWorkspaceProject(root, { ...project, packageName: 'cn.coostack.virtual', type: 'pointsbuilder' });
  const { modules: [binding] } = await listWorkspace(root);
  assert.equal(binding.tree.packageName, 'cn.coostack');
  assert.deepEqual(binding.tree.folders.map((folder) => folder.packageName), ['cn.coostack.effects', 'cn.coostack.virtual']);
  assert.equal(binding.tree.folders[0].files[0].filePath, filePath);
  assert.deepEqual(binding.tree.folders[0].folders, []);
  assert.equal(await locateWorkspaceProject(backup), null);
  assert.equal((await locateWorkspaceProject(filePath)).workspace.root, root);
});

test('creates nested project directories without touching source before export', async (t) => {
  const root = await fixture(t);
  const moduleDirectory = path.join(root, 'main');
  await fs.mkdir(moduleDirectory);
  await bindModule(root, moduleDirectory, 'cn.coostack');
  const parent = { modulePath: 'main', packageName: 'cn.coostack' };
  await assert.rejects(createWorkspacePackage(root, { ...parent, packageName: 'cn.other', name: 'test' }), /绑定的包/);
  await assert.rejects(createWorkspacePackage(root, { ...parent, packageName: 'cn.coostack.missing', name: 'test' }), /父包不存在/);
  await assert.rejects(createWorkspacePackage(root, { ...parent, modulePath: 'missing', name: 'test' }), /模块未绑定/);
  await assert.rejects(createWorkspacePackage(root, { ...parent, name: '../escape' }), /有效的 Kotlin 包名/);

  assert.equal(await createWorkspacePackage(root, { ...parent, name: 'effects.fire' }), 'cn.coostack.effects.fire');
  const { modules: [{ tree }] } = await listWorkspace(root);
  assert.deepEqual(tree.folders[0].folders[0], { name: 'fire', packageName: 'cn.coostack.effects.fire', files: [], folders: [] });
  const sourcePackage = path.join(moduleDirectory, 'src/main/kotlin/cn/coostack/effects/fire');
  await assert.rejects(fs.stat(sourcePackage), { code: 'ENOENT' });
  assert.deepEqual(await fs.readdir(path.join(root, 'particle-tools/main/cn/coostack/effects/fire')), []);
  await assert.rejects(createWorkspacePackage(root, { ...parent, name: 'effects.fire' }), /子包已存在/);
  if (process.platform === 'win32') {
    await assert.rejects(createWorkspacePackage(root, { ...parent, name: 'Effects.Fire' }), /子包已存在/);
    assert.equal(await createWorkspacePackage(root, { ...parent, name: 'EFFECTS.water' }), 'cn.coostack.effects.water');
  }
});

test('an ancestor creates a persistent sibling package without binding unrelated source packages', async (t) => {
  const root = await fixture(t);
  const source = path.join(root, 'src/main/kotlin/cn/coostack/mcdeepseek');
  await fs.mkdir(path.join(source, 'unrelated'), { recursive: true });
  const parent = { modulePath: '', packageName: 'cn.coostack.mcdeepseek' };
  const primary = `${parent.packageName}.particle`;
  await bindModule(root, root, primary);
  await assert.rejects(createWorkspacePackage(root, { ...parent, name: 'particle' }), /子包已存在/);
  await assert.rejects(createWorkspacePackage(root, { ...parent, name: 'unrelated' }), /子包已存在/);
  const child = await createWorkspacePackage(root, { ...parent, name: 'effects.fire' });
  assert.equal(child, `${parent.packageName}.effects.fire`);
  const mirror = path.join(root, 'particle-tools/@root/cn/coostack/mcdeepseek/effects/fire');
  assert.deepEqual(await fs.readdir(mirror), []);
  const { modules: [binding] } = await listWorkspace(root);
  assert.equal(binding.tree.packageName, primary);
  assert.deepEqual(binding.additionalTrees.map((tree) => tree.packageName), [`${parent.packageName}.effects`]);
  assert.equal(binding.additionalTrees[0].folders[0].packageName, child);
  const file = await createWorkspaceProject(root, { ...project, ...parent, packageName: child });
  assert.equal(file, path.join(mirror, 'Wave.cpe'));
  assert.deepEqual(await fs.readdir(source), ['unrelated']);
  const text = `package ${child}\n\nclass Wave\n`;
  const exported = await exportWorkspaceKotlin(file, text);
  assert.equal(exported, path.join(source, 'effects/fire/Wave.kt'));
  assert.equal(await fs.readFile(exported, 'utf8'), text);
  await assert.rejects(createWorkspaceProject(root, { ...project, ...parent, packageName: `${parent.packageName}.unrelated` }), /绑定的包/);
});

test('creates a child of a tools-only package and rejects linked package parents', async (t) => {
  const root = await fixture(t);
  const moduleDirectory = path.join(root, 'main');
  await fs.mkdir(moduleDirectory);
  await bindModule(root, moduleDirectory, 'cn.coostack');
  await createWorkspaceProject(root, project);
  const parent = { modulePath: 'main', packageName: 'cn.coostack' };
  await assert.rejects(createWorkspacePackage(root, { ...parent, name: 'effects' }), /子包已存在/);
  assert.equal(await createWorkspacePackage(root, {
    ...parent, packageName: 'cn.coostack.effects', name: 'fire'
  }), 'cn.coostack.effects.fire');
  const sourceBase = path.join(moduleDirectory, 'src/main/kotlin/cn/coostack');
  await fs.mkdir(sourceBase, { recursive: true });
  const unrelated = path.join(root, 'unrelated');
  await fs.mkdir(unrelated);
  await fs.symlink(unrelated, path.join(sourceBase, 'linked'), 'junction');
  await assert.rejects(createWorkspacePackage(root, { ...parent, name: 'linked.fire' }), /普通目录/);
  await assert.rejects(createWorkspacePackage(root, { ...parent, name: 'linked' }), /子包已存在/);
  assert.deepEqual(await fs.readdir(unrelated), []);
});

test('manual export creates the Kotlin directory and replaces only the fixed module file', async (t) => {
  const root = await fixture(t);
  for (const module of ['main', 'shared']) {
    await fs.mkdir(path.join(root, module));
    await bindModule(root, path.join(root, module), 'cn.coostack');
  }
  const emitter = await createWorkspaceProject(root, project);
  const composition = await createWorkspaceProject(root, { ...project, modulePath: 'shared', type: 'composition' });
  const mainTarget = path.join(root, 'main/src/main/kotlin/cn/coostack/effects/Wave.kt');
  const sharedTarget = path.join(root, 'shared/src/main/kotlin/cn/coostack/effects/Wave.kt');
  assert.equal((await workspaceExportTarget(emitter)).target, mainTarget);
  await assert.rejects(fs.stat(mainTarget), { code: 'ENOENT' });
  await assert.rejects(exportWorkspaceKotlin(emitter, 'package wrong\n'), /包名/);
  await exportWorkspaceKotlin(composition, kotlin(3));
  assert.equal(await exportWorkspaceKotlin(emitter, kotlin(1)), mainTarget);
  await assert.rejects(exportWorkspaceKotlin(emitter, kotlin(99), { overwrite: false }), { code: 'EEXIST' });
  assert.equal(await fs.readFile(mainTarget, 'utf8'), kotlin(1));
  await exportWorkspaceKotlin(emitter, kotlin(2));
  assert.equal(await fs.readFile(mainTarget, 'utf8'), kotlin(2));
  assert.equal(await fs.readFile(sharedTarget, 'utf8'), kotlin(3));
  assert.equal(await fs.readFile(emitter, 'utf8'), project.text);
});

test('paste preserves project data while rebinding package, module and exported name', async (t) => {
  const root = await fixture(t);
  for (const module of ['main', 'shared']) {
    await fs.mkdir(path.join(root, module));
    await bindModule(root, path.join(root, module), 'cn.coostack');
  }
  const payload = { tool: 'generator', name: 'Wave', kotlin: { className: 'Wave', packageName: project.packageName, mapping: 'mojmap' }, emitters: [{ id: 'one' }] };
  const text = JSON.stringify(payload);
  const source = await createWorkspaceProject(root, { ...project, text });
  const copied = { ...project, text, extension: '.cpe' };
  await assert.rejects(pasteWorkspaceProject(root, copied), /同名/);
  const samePackage = await pasteWorkspaceProject(root, { ...copied, name: 'WaveCopy' });
  const crossPackage = await pasteWorkspaceProject(root, { ...copied, packageName: 'cn.coostack.other' });
  const crossModule = await pasteWorkspaceProject(root, { ...copied, modulePath: 'shared' });
  for (const [filePath, name, module, packageName] of [
    [samePackage, 'WaveCopy', 'main', project.packageName],
    [crossPackage, 'Wave', 'main', 'cn.coostack.other'],
    [crossModule, 'Wave', 'shared', project.packageName]
  ]) {
    const saved = JSON.parse(await fs.readFile(filePath, 'utf8'));
    assert.deepEqual(saved, { ...payload, name, kotlin: { ...payload.kotlin, className: name, packageName } });
    assert.equal((await workspaceExportTarget(filePath)).target,
      path.join(root, module, 'src/main/kotlin', ...packageName.split('.'), `${name}.kt`));
  }
  assert.equal(await fs.readFile(source, 'utf8'), text);

  const composition = await pasteWorkspaceProject(root, {
    ...copied, name: 'Circle', modulePath: 'shared', packageName: 'cn.coostack.other', extension: '.cpc',
    text: JSON.stringify({ tool: 'composition', payload: { projectName: 'Old', packageName: 'cn.old', cards: [{ id: 12 }] } })
  });
  assert.deepEqual(JSON.parse(await fs.readFile(composition, 'utf8')).payload,
    { projectName: 'Circle', packageName: 'cn.coostack.other', cards: [{ id: 12 }] });
  const points = await pasteWorkspaceProject(root, {
    ...copied, name: 'Dots', extension: '.cpb', text: '{"tool":"pointsbuilder","projectName":"Old","root":{"children":[]}}'
  });
  assert.deepEqual(JSON.parse(await fs.readFile(points, 'utf8')),
    { tool: 'pointsbuilder', projectName: 'Dots', root: { children: [] } });
});

test('rename and delete affect only regular projects in the active workspace, leaving Kotlin and backups alone', async (t) => {
  const root = await fixture(t);
  const otherRoot = await fixture(t);
  for (const directory of [root, otherRoot]) {
    await fs.mkdir(path.join(directory, 'main'));
    await bindModule(directory, path.join(directory, 'main'), 'cn.coostack');
  }
  const original = await createWorkspaceProject(root, project);
  const foreign = await createWorkspaceProject(otherRoot, project);
  const taken = await createWorkspaceProject(root, { ...project, name: 'Taken', type: 'pointsbuilder' });
  const exported = await exportWorkspaceKotlin(original, kotlin(9));
  const backup = path.join(path.dirname(original), 'auto_save', 'Wave.cpe');
  await fs.mkdir(path.dirname(backup));
  await fs.copyFile(original, backup);
  await assert.rejects(renameWorkspaceProject(root, { filePath: original, name: 'TAKEN' }), /同名/);
  await assert.rejects(renameWorkspaceProject(root, { filePath: original, name: '../escape' }), /标识符/);
  await assert.rejects(renameWorkspaceProject(root, { filePath: foreign, name: 'Foreign' }), /当前工作区/);
  await assert.rejects(deleteWorkspaceProject(root, foreign), /当前工作区/);
  await assert.rejects(deleteWorkspaceProject(root, backup), /当前工作区/);
  if (process.platform === 'win32') {
    const changedCase = await renameWorkspaceProject(root, { filePath: original, name: 'wave' });
    assert.ok((await fs.readdir(path.dirname(changedCase))).includes('wave.cpe'));
    await renameWorkspaceProject(root, { filePath: changedCase, name: 'Wave' });
  }
  const renamed = await renameWorkspaceProject(root, { filePath: original, name: 'NextWave' });
  assert.equal((await locateWorkspaceProject(renamed)).name, 'NextWave');
  assert.equal(JSON.parse(await fs.readFile(renamed, 'utf8')).kotlin.className, 'NextWave');
  await assert.rejects(fs.stat(original), { code: 'ENOENT' });
  await deleteWorkspaceProject(root, renamed);
  await assert.rejects(fs.stat(renamed), { code: 'ENOENT' });
  assert.equal(await fs.readFile(taken, 'utf8'), project.text);
  assert.equal(await fs.readFile(foreign, 'utf8'), project.text);
  assert.equal(await fs.readFile(backup, 'utf8'), project.text);
  assert.equal(await fs.readFile(exported, 'utf8'), kotlin(9));
});

test('move rebinds the tool file and animation references without touching Kotlin at either location', async (t) => {
  const root = await fixture(t);
  for (const name of ['main', 'shared']) {
    await fs.mkdir(path.join(root, name));
    await bindModule(root, path.join(root, name), 'cn.coostack');
  }
  const destination = { modulePath: 'shared', packageName: 'cn.coostack.animation' };
  await createWorkspacePackage(root, { ...destination, packageName: 'cn.coostack', name: 'animation' });
  const source = await createWorkspaceProject(root, project);
  const key = file => path.relative(root, file).split(path.sep).join('/');
  const scene = await createWorkspaceProject(root, { ...project, type: 'animation', name: 'Scene',
    text: JSON.stringify({ payload: { assets: [{ id: 'track', type: 'generator', ref: key(source) }] } }) });
  const oldKt = await exportWorkspaceKotlin(source, kotlin(1));
  const collision = await createWorkspaceProject(root, { ...project, ...destination, type: 'pointsbuilder' });
  const newKt = await exportWorkspaceKotlin(collision, 'package cn.coostack.animation\n\n// keep\n');
  const move = () => moveWorkspaceProject(root, { ...destination, filePath: source });
  await assert.rejects(move(), /同名/);
  assert.equal(await fs.readFile(source, 'utf8'), project.text);
  assert.equal(JSON.parse(await fs.readFile(scene, 'utf8')).payload.assets[0].ref, key(source));
  await deleteWorkspaceProject(root, collision);
  const moved = await move();
  assert.equal(moved, path.join(root, 'particle-tools/shared/cn/coostack/animation/Wave.cpe'));
  assert.equal(JSON.parse(await fs.readFile(moved, 'utf8')).kotlin.packageName, destination.packageName);
  await assert.rejects(fs.stat(source), { code: 'ENOENT' });
  assert.deepEqual(JSON.parse(await fs.readFile(scene, 'utf8')).payload.assets, [{ id: 'track', type: 'generator', ref: key(moved) }]);
  assert.equal((await workspaceExportTarget(moved)).target, newKt);
  assert.equal(await fs.readFile(oldKt, 'utf8'), kotlin(1));
  assert.equal(await fs.readFile(newKt, 'utf8'), 'package cn.coostack.animation\n\n// keep\n');
});

test('display rename and move keep animation and emitter references usable', async (t) => {
  const root = await fixture(t);
  const dir = path.join(root, 'main');
  await fs.mkdir(dir);
  await bindModule(root, dir, 'cn.coostack');
  const key = file => path.relative(root, file).split(path.sep).join('/');
  const read = async file => JSON.parse(await fs.readFile(file, 'utf8'));
  const display = { tool: 'display', projectName: 'Blade', packageName: project.packageName, nodes: [], actions: [] };
  const file = await createWorkspaceProject(root, { ...project, name: 'Blade', type: 'display', text: JSON.stringify(display) });
  assert.equal(path.extname(file), '.cpd');
  const animation = await createWorkspaceProject(root, { ...project, name: 'Scene', type: 'animation',
    text: JSON.stringify({ assets: [{ name: 'Blade', type: 'display', ref: key(file) }] }) });
  const emitter = await createWorkspaceProject(root, { ...project, text: JSON.stringify({ emitters: [
    { displayEmission: { asset: { path: key(file), project: display } } }
  ] }) });
  const renamed = await renameWorkspaceProject(root, { filePath: file, name: 'Sword' });
  assert.equal((await read(animation)).assets[0].ref, key(renamed));
  const moved = await moveWorkspaceProject(root, { filePath: renamed, modulePath: 'main', packageName: 'cn.coostack' });
  assert.deepEqual((await read(animation)).assets, [{ name: 'Sword', type: 'display', ref: key(moved) }]);
  const updated = { ...display, projectName: 'Sword', packageName: 'cn.coostack' };
  assert.deepEqual(await read(moved), updated);
  assert.deepEqual((await read(emitter)).emitters[0].displayEmission.asset,
    { path: key(moved), className: 'Sword', packageName: 'cn.coostack', project: updated });
  assert.equal((await workspaceExportTarget(moved)).name, 'Sword');
});

test('rejects workspace escapes, conflicting project names and linked export paths', async (t) => {
  const root = await fixture(t);
  await fs.mkdir(path.join(root, 'main'));
  await bindModule(root, path.join(root, 'main'), 'cn.coostack');
  const file = await createWorkspaceProject(root, project);
  await assert.rejects(bindModule(root, path.dirname(root), 'cn.other'), /工作区内/);
  await assert.rejects(createWorkspaceProject(root, { ...project, packageName: 'cn.coostackx' }), /绑定的包/);
  await assert.rejects(createWorkspaceProject(root, { ...project, name: 'wave', type: 'pointsbuilder' }), /同名/);
  await assert.rejects(createWorkspaceProject(root, { ...project, name: '../escape' }), /标识符/);
  await fs.mkdir(path.join(root, 'main/src/main'), { recursive: true });
  await fs.mkdir(path.join(root, 'unrelated'));
  await fs.symlink(path.join(root, 'unrelated'), path.join(root, 'main/src/main/kotlin'), 'junction');
  await assert.rejects(exportWorkspaceKotlin(file, kotlin(1)), /普通目录/);
  assert.deepEqual(await fs.readdir(path.join(root, 'unrelated')), []);
});

test('root and nested modules are distinct, and associated files preserve paths with spaces', async (t) => {
  const root = await fixture(t);
  await fs.mkdir(path.join(root, 'modules', 'nested'), { recursive: true });
  await bindModule(root, root, 'cn.coostack');
  await bindModule(root, path.join(root, 'modules', 'nested'), 'cn.coostack');
  const own = await createWorkspaceProject(root, { ...project, modulePath: '' });
  const nested = await createWorkspaceProject(root, { ...project, modulePath: 'modules/nested' });
  assert.notEqual(own, nested);
  assert.equal((await locateWorkspaceProject(own)).module.path, '');
  assert.equal((await locateWorkspaceProject(nested)).module.path, 'modules/nested');
  for (const extension of ['cp', 'cpe', 'cpc', 'cpb', 'cpa', 'cpd']) {
    assert.equal(associatedProjectPath(['electron', 'app', '--skip', `My project.${extension}`], root), path.join(root, `My project.${extension}`));
  }
  assert.equal(associatedProjectPath(['electron', 'app', 'project.json'], root), '');
});

test('detects a single-module Java or Kotlin source layout and binds src as the workspace root', async (t) => {
  const root = await fixture(t);
  const source = path.join(root, 'src');
  assert.equal((await listWorkspace(root)).canBindMainModule, false);
  await fs.mkdir(path.join(source, 'main/java'), { recursive: true });
  assert.equal((await listWorkspace(root)).canBindMainModule, true);

  await bindModule(root, source, 'cn.coostack');
  const workspace = await listWorkspace(root);
  assert.equal(workspace.canBindMainModule, false);
  assert.equal(workspace.modules[0].path, '');
  assert.equal(workspace.modules[0].sourcePath, '');
  await assert.rejects(bindModule(root, root, 'cn.other'), /已经绑定/);

  const filePath = await createWorkspaceProject(root, { ...project, modulePath: '' });
  assert.equal(filePath, path.join(root, 'particle-tools/@root/cn/coostack/effects/Wave.cpe'));
  assert.equal(await exportWorkspaceKotlin(filePath, kotlin(1)), path.join(source, 'main/kotlin/cn/coostack/effects/Wave.kt'));
  await assert.rejects(fs.stat(path.join(source, 'src')), { code: 'ENOENT' });
});

test('legacy src bindings keep tool files in place but scan packages and export from the real main module', async (t) => {
  const root = await fixture(t);
  await fs.mkdir(path.join(root, 'src/main/kotlin/cn/coostack/effects/existing'), { recursive: true });
  const wrongTarget = path.join(root, 'src/src/main/kotlin/cn/coostack/effects/Wave.kt');
  await fs.mkdir(path.dirname(wrongTarget), { recursive: true });
  await fs.writeFile(wrongTarget, kotlin(9));
  const manifest = path.join(root, 'particle-tools/workspace.json');
  const contents = JSON.stringify({ version: 1, modules: [{ path: 'src', packageName: 'cn.coostack' }] });
  await fs.writeFile(manifest, contents);

  const { modules: [binding], canBindMainModule } = await listWorkspace(root);
  assert.equal(canBindMainModule, false);
  assert.equal(binding.path, 'src');
  assert.equal(binding.sourcePath, '');
  assert.equal(binding.tree.folders[0].folders[0].name, 'existing');
  assert.equal(await createWorkspacePackage(root, { modulePath: 'src', packageName: 'cn.coostack.effects', name: 'water' }), 'cn.coostack.effects.water');
  assert.ok((await fs.stat(path.join(root, 'particle-tools/src/cn/coostack/effects/water'))).isDirectory());

  const filePath = await createWorkspaceProject(root, { ...project, modulePath: 'src' });
  assert.equal(filePath, path.join(root, 'particle-tools/src/cn/coostack/effects/Wave.cpe'));
  assert.equal((await locateWorkspaceProject(filePath)).module.sourcePath, '');
  assert.equal(await exportWorkspaceKotlin(filePath, kotlin(2)), path.join(root, 'src/main/kotlin/cn/coostack/effects/Wave.kt'));
  assert.equal(await fs.readFile(wrongTarget, 'utf8'), kotlin(9));
  assert.equal(await fs.readFile(manifest, 'utf8'), contents);
  await assert.rejects(bindModule(root, root, 'cn.other'), /已经绑定/);
});

test('legacy workspaces use the default without writing it until explicitly saved', async (t) => {
  const root = await fixture(t);
  const manifest = path.join(root, 'particle-tools/workspace.json');
  const original = { version: 1, modules: [], otherTool: { keep: true } };
  const legacy = JSON.stringify(original);
  await fs.writeFile(manifest, legacy);

  const { minecraftTarget } = await listWorkspace(root);
  assert.deepEqual(minecraftTarget, { version: '1.21.1', cplibVersion: '2.5.10', status: 'default' });
  assert.equal(await fs.readFile(manifest, 'utf8'), legacy);
  assert.deepEqual(await saveWorkspaceMinecraftTarget(root), { ...minecraftTarget, status: 'saved' });
  assert.deepEqual(JSON.parse(await fs.readFile(manifest, 'utf8')), { ...original, minecraftVersion: '1.21.1' });
  assert.equal((await openWorkspace(root)).minecraftTarget.status, 'saved');
});

test('binding preserves existing fields and does not save a legacy default', async (t) => {
  const root = await fixture(t);
  const manifest = path.join(root, 'particle-tools/workspace.json');
  const binding = { path: '', packageName: 'cn.coostack', note: { keep: true }, additionalPackages: [] };
  const original = { version: 1, modules: [binding], userData: [1, false] };
  await fs.writeFile(manifest, JSON.stringify(original));
  const nested = path.join(root, 'other-module');
  await fs.mkdir(nested);

  await bindModule(root, nested, 'cn.other');
  assert.deepEqual(JSON.parse(await fs.readFile(manifest, 'utf8')), {
    ...original, modules: [binding, { path: 'other-module', packageName: 'cn.other' }]
  });
});

test('unknown target is preserved but every managed Kotlin export entry rejects it', async (t) => {
  const root = await fixture(t);
  const manifest = path.join(root, 'particle-tools/workspace.json');
  const version = '26.3-custom';
  const original = { version: 1, minecraftVersion: version, modules: [{ path: 'main', packageName: 'cn.coostack' }] };
  const contents = JSON.stringify(original);
  await fs.writeFile(manifest, contents);
  await fs.mkdir(path.join(root, 'main'));
  const file = await createWorkspaceProject(root, project);

  assert.deepEqual((await listWorkspace(root)).minecraftTarget, { version, cplibVersion: null, status: 'unsupported' });
  await assert.rejects(saveWorkspaceMinecraftTarget(root), /26\.3-custom.*尚未适配/);
  await assert.rejects(workspaceExportTarget(file), /26\.3-custom.*尚未适配/);
  await assert.rejects(exportWorkspaceKotlin(file, kotlin(1)), /26\.3-custom.*尚未适配/);
  await assert.rejects(fs.stat(path.join(root, 'main/src')), { code: 'ENOENT' });
  assert.equal(await fs.readFile(manifest, 'utf8'), contents);
});

test('damaged workspace version and module configuration are reported without replacing the manifest', async (t) => {
  const root = await fixture(t);
  const manifest = path.join(root, 'particle-tools/workspace.json');
  for (const [contents, expected] of [
    ['{broken', /工作区配置不是有效的 JSON/],
    [JSON.stringify({ version: 1, minecraftVersion: null, modules: [] }), /Minecraft 版本无效/],
    [JSON.stringify({ version: 1, modules: [{ path: '', packageName: 'cn.coostack', hiddenPackages: false }] }), /第 1 个模块无效.*hiddenPackages/]
  ]) {
    await fs.writeFile(manifest, contents);
    await assert.rejects(listWorkspace(root, { create: true }), expected);
    await assert.rejects(saveWorkspaceMinecraftTarget(root), expected);
    assert.equal(await fs.readFile(manifest, 'utf8'), contents);
  }
});

test('preserves an actual module named src and rejects collisions from old duplicate main bindings', async (t) => {
  const root = await fixture(t);
  const source = path.join(root, 'src');
  await fs.mkdir(path.join(source, 'main/kotlin'), { recursive: true });
  await fs.writeFile(path.join(source, 'build.gradle.kts'), '');
  await bindModule(root, source, 'cn.coostack');
  await bindModule(root, root, 'cn.coostack');
  const nested = await createWorkspaceProject(root, { ...project, modulePath: 'src' });
  const main = await createWorkspaceProject(root, { ...project, modulePath: '' });
  assert.equal((await workspaceExportTarget(nested)).target, path.join(source, 'src/main/kotlin/cn/coostack/effects/Wave.kt'));
  assert.equal((await workspaceExportTarget(main)).target, path.join(source, 'main/kotlin/cn/coostack/effects/Wave.kt'));

  await fs.unlink(path.join(source, 'build.gradle.kts'));
  await assert.rejects(workspaceExportTarget(nested), /同名/);
  await assert.rejects(workspaceExportTarget(main), /同名/);
});
