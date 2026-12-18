'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { writeTextFileAtomic } = require('./atomic-text-file');

const toolsDirectory = 'particle-tools';
const manifestName = 'workspace.json';
const defaultMinecraftTarget = Object.freeze({ version: '1.21.1', cplibVersion: '2.5.10' });
const sourceSegments = ['src', 'main', 'kotlin'];
const extensions = Object.freeze({ generator: '.cpe', composition: '.cpc', pointsbuilder: '.cpb', animation: '.cpa', display: '.cpd' });
const projectExtensions = new Set(['.cp', ...Object.values(extensions)]);
const isProjectFile = file => projectExtensions.has(path.extname(file).toLowerCase());
const reserved = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const keywords = new Set('as break class continue do else false for fun if in interface is null object package return super this throw true try typealias typeof val var when while'.split(' '));

function validIdentifier(name) {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !/^_+$/.test(name)
    && !reserved.test(name) && !keywords.has(name);
}

function validPackageSegment(name) {
  return validIdentifier(name) && name.toLowerCase() !== 'auto_save';
}

function packageSegments(value) {
  const segments = String(value || '').trim().split('.');
  if (!segments.every(validPackageSegment)) {
    throw new Error('请输入有效的 Kotlin 包名。');
  }
  return segments;
}

function samePath(a, b) {
  return path.relative(a, b) === '';
}

function relativeInside(root, target) {
  const relative = path.relative(root, target);
  if (path.isAbsolute(relative) || relative === '..' || relative.startsWith(`..${path.sep}`)) {
    throw new Error('该路径不在绑定的工作区内。');
  }
  return relative;
}

async function statOrNull(filePath) {
  try { return await fs.lstat(filePath); } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

// Check every existing segment before using it, including Windows junctions.
async function directory(root, segments, { create = false, optional = false } = {}) {
  let current = root;
  for (const segment of segments) {
    current = path.join(current, segment);
    let entry = await statOrNull(current);
    if (!entry && create) {
      await fs.mkdir(current).catch((error) => { if (error.code !== 'EEXIST') throw error; });
      entry = await fs.lstat(current);
    }
    if (!entry && optional) return null;
    if (!entry?.isDirectory() || entry.isSymbolicLink()) {
      throw new Error(`目录不存在或不是普通目录：${current}`);
    }
  }
  return current;
}

function moduleSegments(relative) {
  if (typeof relative !== 'string') throw new Error('模块路径无效。');
  if (!relative) return [];
  const segments = relative.split('/');
  if (segments.some((part) => !part || /^[. ]+$|[. ]$|[<>:"\\|?*\x00-\x1f]/.test(part))
      || segments[0].toLowerCase() === toolsDirectory) {
    throw new Error('模块路径无效。');
  }
  return segments;
}

function mirrorSegments(modulePath) {
  return [toolsDirectory, modulePath ? encodeURIComponent(modulePath) : '@root'];
}

async function detectMainModule(root) {
  let source = root;
  for (const segment of sourceSegments.slice(0, -1)) {
    source = path.join(source, segment);
    if (!(await statOrNull(source))?.isDirectory()) return false;
  }
  const languages = await Promise.all(['kotlin', 'java'].map((name) => statOrNull(path.join(source, name))));
  return languages.some((entry) => entry?.isDirectory());
}

async function isMainSourceFolder(root, modulePath, hasMainModule) {
  if (!hasMainModule || !samePath(path.join(root, modulePath), path.join(root, 'src'))) return false;
  const buildFiles = await Promise.all(['build.gradle.kts', 'build.gradle', 'pom.xml']
    .map((name) => statOrNull(path.join(root, 'src', name))));
  return buildFiles.every((entry) => !entry?.isFile());
}

function manifestMinecraftTarget(data) {
  if (!Object.hasOwn(data, 'minecraftVersion')) return { ...defaultMinecraftTarget, status: 'default' };
  const version = data.minecraftVersion;
  if (typeof version !== 'string' || !version.length || version.trim() !== version) {
    throw new Error('工作区配置中的 Minecraft 版本无效。');
  }
  return version === defaultMinecraftTarget.version
    ? { ...defaultMinecraftTarget, status: 'saved' }
    : { version, cplibVersion: null, status: 'unsupported' };
}

function manifestPackages(binding, key) {
  if (!Object.hasOwn(binding, key)) return [];
  if (!Array.isArray(binding[key]) || binding[key].some((name) => typeof name !== 'string')) {
    throw new Error(`${key} 必须为包名列表。`);
  }
  return binding[key].map((name) => packageSegments(name).join('.'));
}

async function openWorkspace(rawRoot, { create = false } = {}) {
  const root = await fs.realpath(rawRoot);
  if (!(await fs.stat(root)).isDirectory()) throw new Error('请选择工作区文件夹。');
  const tools = await directory(root, [toolsDirectory], { create, optional: !create });
  const manifest = path.join(root, toolsDirectory, manifestName);
  const entry = tools && await statOrNull(manifest);
  let data;
  let manifestText;
  if (!entry) {
    if (!create) return null;
    data = { version: 1, minecraftVersion: defaultMinecraftTarget.version, modules: [] };
    manifestText = JSON.stringify(data, null, 2);
    await writeTextFileAtomic(manifest, manifestText, { overwrite: false });
  } else {
    if (!entry.isFile() || entry.isSymbolicLink()) throw new Error('工作区配置不是普通文件。');
    manifestText = await fs.readFile(manifest, 'utf8');
    try {
      data = JSON.parse(manifestText);
    } catch (cause) {
      throw new Error(`工作区配置不是有效的 JSON：${manifest}`, { cause });
    }
  }
  if (data?.version !== 1 || !Array.isArray(data.modules)) throw new Error('工作区配置格式无效。');
  const minecraftTarget = manifestMinecraftTarget(data);
  const hasMainModule = await detectMainModule(root);
  const modules = await Promise.all(data.modules.map(async (binding, index) => {
    try {
      const modulePath = moduleSegments(binding?.path).join('/');
      if (typeof binding.packageName !== 'string') throw new Error('缺少 Kotlin 包名。');
      return {
        binding,
        path: modulePath,
        packageName: packageSegments(binding.packageName).join('.'),
        additionalPackages: manifestPackages(binding, 'additionalPackages'),
        hiddenPackages: manifestPackages(binding, 'hiddenPackages'),
        // Keep the old mirror key so existing tool files, recent items and backups still open.
        sourcePath: await isMainSourceFolder(root, modulePath, hasMainModule) ? '' : modulePath
      };
    } catch (cause) {
      throw new Error(`工作区配置的第 ${index + 1} 个模块无效：${cause.message}`, { cause });
    }
  }));
  return { root, manifest, manifestText, data, modules, hasMainModule, minecraftTarget };
}

async function saveWorkspaceManifest({ root, manifest, manifestText, data }) {
  await directory(root, [toolsDirectory]);
  if (!(await statOrNull(manifest))?.isFile() || await fs.readFile(manifest, 'utf8') !== manifestText) {
    throw new Error('工作区配置已更改，请刷新后重试。');
  }
  await writeTextFileAtomic(manifest, JSON.stringify(data, null, 2));
}

function requireSupportedMinecraftTarget({ minecraftTarget }) {
  if (minecraftTarget.status === 'unsupported') {
    throw new Error(`Minecraft ${minecraftTarget.version} 尚未适配，无法使用该工作区的 Kotlin 导出或本地客户端资源。`);
  }
  return minecraftTarget;
}

async function saveWorkspaceMinecraftTarget(root) {
  const workspace = await requireWorkspace(root);
  const target = requireSupportedMinecraftTarget(workspace);
  if (target.status === 'default') {
    workspace.data.minecraftVersion = target.version;
    await saveWorkspaceManifest(workspace);
  }
  return { ...target, status: 'saved' };
}

async function requireWorkspace(root) {
  const workspace = await openWorkspace(root);
  if (!workspace) throw new Error('找不到工作区配置，请重新打开工作区。');
  return workspace;
}

function findWorkspaceModule(workspace, modulePath) {
  const requested = path.join(...moduleSegments(modulePath));
  return workspace.modules.find((module) => samePath(module.path, requested));
}

function requireWorkspaceModule(workspace, modulePath) {
  const module = findWorkspaceModule(workspace, modulePath);
  if (!module) throw new Error('模块未绑定。');
  return module;
}

function moduleSourceDirectory(workspace, module) {
  return directory(workspace.root, moduleSegments(module.sourcePath));
}

function packageRoots(module) {
  return [module.packageName, ...module.additionalPackages];
}

function managedRoot(module, packageName) {
  return packageRoots(module).find((root) => packageContains(root, packageName));
}

function packageInside(module, packageName) {
  const segments = packageSegments(packageName);
  if (!managedRoot(module, segments.join('.'))) throw new Error('该包不在模块绑定的包内。');
  return segments;
}

async function directoryEntries(dir) {
  return dir ? fs.readdir(dir, { withFileTypes: true }) : [];
}

async function matchingEntryName(dir, name) {
  if (!dir) return undefined;
  const target = path.join(dir, name);
  return (await directoryEntries(dir)).find((entry) => samePath(path.join(dir, entry.name), target))?.name;
}

function packageContains(parent, child) {
  if (process.platform === 'win32') {
    parent = parent.toLowerCase();
    child = child.toLowerCase();
  }
  return child === parent || child.startsWith(`${parent}.`);
}

async function scanPackage(segments, source, mirror, hiddenPackages) {
  const name = segments.at(-1);
  const packageName = segments.join('.');
  const hidden = hiddenPackages.some((parent) => packageContains(parent, packageName));
  const [sourceEntries, mirrorEntries] = await Promise.all([directoryEntries(hidden ? null : source), directoryEntries(mirror)]);
  const isPackage = (item) => item.isDirectory() && validPackageSegment(item.name);
  const sourceFolders = new Set(sourceEntries.filter(isPackage).map((item) => item.name));
  const mirrorFolders = new Set(mirrorEntries.filter(isPackage).map((item) => item.name));
  const files = mirrorEntries.filter((item) => item.isFile() && isProjectFile(item.name))
    .map((item) => ({ name: item.name, filePath: path.join(mirror, item.name) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const folders = await Promise.all([...new Set([...sourceFolders, ...mirrorFolders])].sort().map((part) =>
    scanPackage([...segments, part],
      sourceFolders.has(part) ? path.join(source, part) : null,
      mirrorFolders.has(part) ? path.join(mirror, part) : null, hiddenPackages)));
  const visible = folders.filter(Boolean);
  return hidden && !files.length && !visible.length ? null : { name, packageName, files, folders: visible };
}

async function scanModule(workspace, module, rootPackage = module.packageName) {
  const segments = packageSegments(rootPackage);
  const moduleDirectory = await moduleSourceDirectory(workspace, module);
  const [source, mirror] = await Promise.all([
    directory(moduleDirectory, [...sourceSegments, ...segments], { optional: true }),
    directory(workspace.root, [...mirrorSegments(module.path), ...segments], { optional: true })
  ]);
  return await scanPackage(segments, source, mirror, module.hiddenPackages)
    || (rootPackage === module.packageName ? { name: segments.at(-1), packageName: rootPackage, files: [], folders: [] } : null);
}

async function listWorkspace(root, options) {
  if (!root) return { root: '', modules: [] };
  const workspace = options?.create ? await openWorkspace(root, options) : await requireWorkspace(root);
  const modules = await Promise.all(workspace.modules.map(async ({ binding, ...module }) => {
    try {
      return {
        ...module,
        tree: await scanModule(workspace, module),
        additionalTrees: (await Promise.all(module.additionalPackages.map((name) => scanModule(workspace, module, name)))).filter(Boolean)
      };
    } catch (error) {
      return { ...module, error: error.message };
    }
  }));
  return {
    root: workspace.root,
    name: path.basename(workspace.root) || workspace.root,
    canBindMainModule: workspace.hasMainModule && !workspace.modules.some((module) => module.sourcePath === ''),
    minecraftTarget: workspace.minecraftTarget,
    modules
  };
}

async function bindModule(root, moduleFolder, packageName) {
  const workspace = await requireWorkspace(root);
  const selected = path.resolve(moduleFolder);
  const relative = moduleSegments(relativeInside(workspace.root, selected).split(path.sep).join('/')).join('/');
  const modulePath = await isMainSourceFolder(workspace.root, relative, workspace.hasMainModule) ? '' : relative;
  const segments = moduleSegments(modulePath);
  const canonicalPackage = packageSegments(packageName).join('.');
  const moduleDirectory = await directory(workspace.root, segments);
  await directory(moduleDirectory, sourceSegments, { optional: true });
  if (findWorkspaceModule(workspace, modulePath)
      || (modulePath === '' && workspace.modules.some((module) => module.sourcePath === ''))) {
    throw new Error('该模块已经绑定。');
  }
  workspace.data.modules.push({ path: modulePath, packageName: canonicalPackage });
  await saveWorkspaceManifest(workspace);
}

async function restoreWorkspacePackage(workspace, module, packageName, includingChildren = false) {
  const hidden = module.hiddenPackages.filter((parent) =>
    !packageContains(parent, packageName) && !(includingChildren && packageContains(packageName, parent)));
  if (hidden.length === module.hiddenPackages.length) return;
  module.binding.hiddenPackages = hidden;
  await saveWorkspaceManifest(workspace);
}

async function createWorkspacePackage(root, { modulePath, packageName, name }) {
  const workspace = await requireWorkspace(root);
  const module = requireWorkspaceModule(workspace, modulePath);

  const parentSegments = packageSegments(packageName);
  packageName = parentSegments.join('.');
  const roots = packageRoots(module);
  const base = managedRoot(module, packageName);
  const descendant = roots.find((root) => packageContains(packageName, root));
  if (!base && !descendant) throw new Error('该包不在模块绑定的包内。');
  const segments = base ? packageSegments(base) : packageSegments(descendant).slice(0, parentSegments.length);
  const parent = parentSegments.slice(segments.length);
  const trail = [...parent, ...packageSegments(name)];
  const leaf = trail.pop();
  let newRoot;
  const moduleDirectory = await moduleSourceDirectory(workspace, module);
  let [source, mirror] = await Promise.all([
    directory(moduleDirectory, [...sourceSegments, ...segments], { optional: true }),
    directory(workspace.root, [...mirrorSegments(module.path), ...segments], { optional: true }),
  ]);
  for (const [index, segment] of trail.entries()) {
    const [sourceName, mirrorName] = await Promise.all([matchingEntryName(source, segment), matchingEntryName(mirror, segment)]);
    if (index < parent.length && !sourceName && !mirrorName) throw new Error('父包不存在，请刷新项目树。');
    if (sourceName && mirrorName && sourceName !== mirrorName) {
      throw new Error(`源码和工具目录的包名大小写不同：${sourceName} / ${mirrorName}`);
    }
    const prefix = [...segments, segment].join('.');
    const boundPath = roots.find((root) => packageContains(prefix, root));
    segments.push(sourceName || mirrorName || boundPath?.split('.')[segments.length] || segment);
    if (!newRoot && !base && !boundPath && !managedRoot(module, prefix) && !sourceName && !mirrorName) {
      newRoot = segments.join('.');
    }
    [source, mirror] = await Promise.all([
      sourceName ? directory(source, [sourceName]) : null,
      mirrorName ? directory(mirror, [mirrorName]) : null,
    ]);
  }

  const fullName = [...segments, leaf].join('.');
  const duplicateError = () => new Error(`子包已存在：${fullName}`);
  const [sourceLeaf, mirrorLeaf] = await Promise.all([matchingEntryName(source, leaf), matchingEntryName(mirror, leaf)]);
  const mirrorParent = [...mirrorSegments(module.path), ...segments];
  if (module.hiddenPackages.some((parent) => packageContains(parent, fullName))) {
    const existing = await findModulePackage(workspace, module, fullName);
    if (existing) throw duplicateError();
    await directory(workspace.root, [...mirrorParent, mirrorLeaf || sourceLeaf || leaf], { create: true });
    await restoreWorkspacePackage(workspace, module, fullName);
    return [...segments, mirrorLeaf || sourceLeaf || leaf].join('.');
  }
  if (sourceLeaf || mirrorLeaf || roots.some((root) => packageContains(fullName, root))) throw duplicateError();

  const targetParent = await directory(workspace.root, mirrorParent, { create: true });
  const target = path.join(targetParent, leaf);
  await fs.mkdir(target).catch((error) => {
    if (error.code === 'EEXIST') throw duplicateError();
    throw error;
  });
  if (!managedRoot(module, fullName)) {
    module.binding.additionalPackages = [...(module.binding.additionalPackages ?? []), newRoot || fullName];
    try { await saveWorkspaceManifest(workspace); } catch (error) {
      await fs.rmdir(target);
      throw error;
    }
  }
  return fullName;
}

async function checkProjectName(dir, name, except = '') {
  const collision = (await directoryEntries(dir)).some((entry) =>
    isProjectFile(entry.name) && entry.name !== except
    && path.parse(entry.name).name.toLowerCase() === name.toLowerCase());
  if (collision) throw new Error(`该包已有同名项目：${name}`);
}

async function createWorkspaceProject(root, { modulePath, packageName, name, type, text }) {
  const workspace = await requireWorkspace(root);
  const module = requireWorkspaceModule(workspace, modulePath);
  if (!validIdentifier(String(name || ''))) throw new Error('项目名称必须是有效的 Kotlin 标识符。');
  if (!Object.hasOwn(extensions, type)) throw new Error('该项目类型不支持工作区模式。');
  const content = JSON.parse(text);
  if (!content || typeof content !== 'object' || Array.isArray(content)) throw new Error('项目内容无效。');
  const segments = packageInside(module, packageName);
  await moduleSourceDirectory(workspace, module);
  const mirror = await directory(workspace.root, [...mirrorSegments(module.path), ...segments], { create: true });
  await checkProjectName(mirror, name);
  const filePath = path.join(mirror, `${name}${extensions[type]}`);
  await fs.writeFile(filePath, text, { encoding: 'utf8', flag: 'wx' });
  return filePath;
}

async function locateWorkspaceProject(filePath) {
  if (!filePath || !isProjectFile(filePath) || path.basename(path.dirname(filePath)).toLowerCase() === 'auto_save') return null;
  const absolute = path.resolve(filePath);
  for (let current = path.dirname(absolute); current !== path.dirname(current); current = path.dirname(current)) {
    if (path.basename(current).toLowerCase() !== toolsDirectory) continue;
    if (!await statOrNull(path.join(current, manifestName))) continue;
    const workspace = await requireWorkspace(path.dirname(current));
    const [mirrorKey, ...packageAndFile] = relativeInside(current, absolute).split(path.sep);
    const module = workspace.modules.find((item) => samePath(path.join(current, mirrorSegments(item.path)[1]), path.join(current, mirrorKey)));
    const filename = packageAndFile.pop();
    if (!module || !filename || !packageAndFile.length) continue;
    if (!packageAndFile.every(validIdentifier)) continue;
    const packageName = packageAndFile.join('.');
    const segments = packageInside(module, packageName);
    const mirror = await directory(workspace.root, [...mirrorSegments(module.path), ...segments]);
    const entry = await statOrNull(path.join(mirror, filename));
    if (!entry?.isFile() || entry.isSymbolicLink()) throw new Error('工作区项目不是普通文件。');
    return { workspace, module, packageName, segments, mirror, filename, name: path.parse(filename).name };
  }
  return null;
}

async function requireWorkspaceProject(root, filePath) {
  const project = await locateWorkspaceProject(filePath);
  if (!project || !samePath(project.workspace.root, root)) {
    throw new Error('该项目不属于当前工作区。');
  }
  return project;
}

function reboundProjectText(text, extension, name, packageName) {
  const content = JSON.parse(text);
  if (!content || typeof content !== 'object' || Array.isArray(content)) throw new Error('项目内容无效。');
  const state = content.payload || content.state;
  const project = state && typeof state === 'object' && !Array.isArray(state)
    && (content.payload || state.root || state.cards || state.emitters) ? state : content;
  const type = Object.keys(extensions).find((key) => extensions[key] === extension.toLowerCase())
    || project.tool || project.projectType || content.tool || content.projectType;
  if (['generator', 'emitter', 'emitter-generator'].includes(type) || (!type && Array.isArray(project.emitters))) {
    project.name = name;
    project.kotlin = { ...project.kotlin, className: name, packageName };
  } else {
    project.projectName = name;
    if (['animation', 'composition', 'display'].includes(type) || Array.isArray(project.cards)) project.packageName = packageName;
  }
  return JSON.stringify(content, null, 2);
}

async function findModulePackage(workspace, module, packageName) {
  const segments = packageInside(module, packageName);
  const root = managedRoot(module, packageName);
  let tree = await scanModule(workspace, module, root);
  for (const segment of segments.slice(root.split('.').length)) tree = tree?.folders.find((folder) =>
    samePath(folder.name, segment));
  return tree;
}

async function requireWorkspacePackage(root, { modulePath, packageName }) {
  const workspace = await requireWorkspace(root);
  const module = requireWorkspaceModule(workspace, modulePath);
  const tree = await findModulePackage(workspace, module, packageName);
  if (!tree) throw new Error('该包不存在，请刷新项目树。');
  return { workspace, module, tree };
}

async function snapshotWorkspacePackage(root, target) {
  const { workspace, module, tree } = await requireWorkspacePackage(root, target);
  async function snapshot({ name, packageName, files, folders }) {
    const paths = await regularPackageFiles(workspace, module, packageName, files);
    return {
      name,
      files: await Promise.all(paths.map(async (filePath) =>
        ({ name: path.basename(filePath), text: await fs.readFile(filePath, 'utf8') }))),
      folders: await Promise.all(folders.map(snapshot))
    };
  }
  return snapshot(tree);
}

async function pasteWorkspacePackage(root, { modulePath, packageName, name, snapshot }) {
  const { workspace, module, tree } = await requireWorkspacePackage(root, { modulePath, packageName });
  const [leaf, ...rest] = packageSegments(name);
  if (rest.length) throw new Error('请输入单个子包名。');
  const targetName = `${tree.packageName}.${leaf}`;
  if (tree.folders.some((folder) => samePath(folder.name, leaf))) throw new Error(`子包已存在：${targetName}`);

  // Validate and rebind the entire snapshot before creating any destination files.
  const prepare = ({ files, folders }, current) => ({
    files: files.map(({ name, text }) => {
      if (!/^[^<>:"/\\|?*\x00-\x1f]+$/.test(name) || !isProjectFile(name) || reserved.test(name.split('.')[0])) {
        throw new Error('工具项目文件名无效。');
      }
      const { name: stem, ext } = path.parse(name);
      return { name, text: reboundProjectText(text, ext, stem, current) };
    }),
    folders: folders.map((folder) => {
      if (!validPackageSegment(folder.name)) throw new Error('子包名无效。');
      return { name: folder.name, ...prepare(folder, `${current}.${folder.name}`) };
    })
  });
  const copy = prepare(snapshot, targetName);
  const base = [...mirrorSegments(module.path), ...packageSegments(targetName)];
  const written = [];
  const created = [];
  async function write({ files, folders }, parent, segment) {
    let dir = await directory(parent, [segment], { optional: true });
    if (!dir) {
      dir = path.join(parent, segment);
      await fs.mkdir(dir);
      created.push(dir);
    }
    for (const file of files) {
      const dest = path.join(dir, file.name);
      await writeTextFileAtomic(dest, file.text, { overwrite: false });
      written.push(dest);
    }
    for (const folder of folders) await write(folder, dir, folder.name);
  }
  const parent = await directory(workspace.root, base.slice(0, -1), { create: true });
  try {
    await write(copy, parent, leaf);
    await restoreWorkspacePackage(workspace, module, targetName, true);
  } catch (error) {
    for (const dest of written) await fs.unlink(dest);
    for (const dir of created.reverse()) await fs.rmdir(dir);
    throw error;
  }
  return targetName;
}

async function regularPackageFiles(workspace, module, packageName, files) {
  if (!files.length) return [];
  const dir = await directory(workspace.root, [...mirrorSegments(module.path), ...packageInside(module, packageName)]);
  return Promise.all(files.map(async ({ name }) => {
    const filePath = path.join(dir, name);
    const entry = await statOrNull(filePath);
    if (!entry?.isFile() || entry.isSymbolicLink()) throw new Error('工作区项目不是普通文件。');
    return filePath;
  }));
}

async function deleteWorkspacePackage(root, target) {
  const { workspace, module, tree } = await requireWorkspacePackage(root, target);
  const packageName = tree.packageName;
  async function collect({ packageName, files, folders }) {
    const local = await regularPackageFiles(workspace, module, packageName, files);
    return [...local, ...(await Promise.all(folders.map(collect))).flat()];
  }
  const files = await collect(tree);
  for (const filePath of files) await fs.unlink(filePath);
  module.binding.hiddenPackages = [...module.hiddenPackages.filter((hidden) => !packageContains(packageName, hidden)), packageName];
  await saveWorkspaceManifest(workspace);
  return { files, packageName };
}

async function pasteWorkspaceProject(root, { modulePath, packageName, name, extension, text }) {
  const workspace = await requireWorkspace(root);
  const module = requireWorkspaceModule(workspace, modulePath);
  if (!validIdentifier(String(name || ''))) throw new Error('项目名称必须是有效的 Kotlin 标识符。');
  if (!projectExtensions.has(extension?.toLowerCase())) {
    throw new Error('该项目类型不支持工作区模式。');
  }
  const segments = packageInside(module, packageName);
  const content = reboundProjectText(text, extension, name, segments.join('.'));
  await moduleSourceDirectory(workspace, module);
  const mirror = await directory(workspace.root, [...mirrorSegments(module.path), ...segments], { create: true });
  await checkProjectName(mirror, name);
  const filePath = path.join(mirror, `${name}${extension}`);
  await writeTextFileAtomic(filePath, content, { overwrite: false });
  return filePath;
}

async function renameWorkspaceProject(root, { filePath, name }) {
  if (!validIdentifier(String(name || ''))) throw new Error('项目名称必须是有效的 Kotlin 标识符。');
  const project = await requireWorkspaceProject(root, filePath);
  const source = path.join(project.mirror, project.filename);
  if (project.name === name) return source;
  const extension = path.extname(source);
  const target = path.join(project.mirror, `${name}${extension}`);
  await checkProjectName(project.mirror, name, project.filename);
  return relocateProject(root, source, target, project.packageName);
}

async function deleteWorkspaceProject(root, filePath) {
  const project = await requireWorkspaceProject(root, filePath);
  await fs.unlink(path.join(project.mirror, project.filename));
}

async function assetReferenceChanges(root, source, destination, packageName) {
  if (!/\.(?:cpe|cpc|cpd|cp)$/i.test(source)) return [];
  const mayBeDisplay = /\.(?:cpd|cp)$/i.test(source);
  const className = path.parse(destination).name;
  const keyOf = file => relativeInside(root, file).split(path.sep).join('/');
  const oldKey = keyOf(source);
  const newKey = keyOf(destination);
  const changes = [];
  async function visit(tree) {
    for (const { filePath } of tree.files) {
      if (samePath(filePath, source)) continue;
      if (!/\.(?:cpa|cp)$/i.test(filePath) && !(mayBeDisplay && /\.cpe$/i.test(filePath))) continue;
      const before = await fs.readFile(filePath, 'utf8');
      const data = JSON.parse(before);
      const project = data?.payload || data?.state || data;
      let changed = false;
      if (Array.isArray(project?.assets)) {
        for (const asset of project.assets) {
          if (asset?.ref !== oldKey || !['generator', 'composition', 'display'].includes(asset.type)) continue;
          asset.ref = newKey;
          if (asset.name === path.parse(source).name) asset.name = className;
          changed = true;
        }
      }
      if (mayBeDisplay && Array.isArray(project?.emitters)) {
        for (const emitter of project.emitters) {
          const asset = emitter?.displayEmission?.asset;
          if (asset?.path !== oldKey) continue;
          Object.assign(asset, { path: newKey, className, packageName });
          if (asset.project?.tool === 'display') Object.assign(asset.project, { projectName: className, packageName });
          changed = true;
        }
      }
      if (changed) changes.push({ filePath, before, after: JSON.stringify(data, null, 2) });
    }
    for (const folder of tree.folders) await visit(folder);
  }
  for (const module of (await listWorkspace(root)).modules) {
    if (module.error) throw new Error(`无法检查模块的素材引用：${module.error}`);
    for (const tree of [module.tree, ...module.additionalTrees]) await visit(tree);
  }
  return changes;
}

async function moveWorkspaceProject(root, { filePath, modulePath, packageName }) {
  const project = await requireWorkspaceProject(root, filePath);
  const { workspace, module, tree } = await requireWorkspacePackage(root, { modulePath, packageName });
  const source = path.join(project.mirror, project.filename);
  const mirror = await directory(workspace.root, [...mirrorSegments(module.path), ...packageInside(module, tree.packageName)], { create: true });
  const destination = path.join(mirror, project.filename);
  if (samePath(source, destination)) return source;
  await checkProjectName(mirror, project.name);
  return relocateProject(root, source, destination, tree.packageName);
}

async function relocateProject(root, source, destination, packageName) {
  const before = await fs.readFile(source, 'utf8');
  const content = reboundProjectText(before, path.extname(source), path.parse(destination).name, packageName);
  const changes = await assetReferenceChanges(root, source, destination, packageName);
  const updated = [];
  const caseOnly = samePath(source, destination);
  if (caseOnly) await fs.rename(source, destination);
  else await writeTextFileAtomic(destination, content, { overwrite: false });
  try {
    for (const change of changes) {
      if (await fs.readFile(change.filePath, 'utf8') !== change.before) throw new Error('引用素材的项目已更改，请重试。');
      await writeTextFileAtomic(change.filePath, change.after);
      updated.push(change);
    }
    if (await fs.readFile(caseOnly ? destination : source, 'utf8') !== before) throw new Error('项目已更改，请重试。');
    if (caseOnly) await writeTextFileAtomic(destination, content);
    else await fs.unlink(source);
  } catch (error) {
    for (const change of updated.reverse()) await writeTextFileAtomic(change.filePath, change.before);
    if (caseOnly) await fs.rename(destination, source);
    else await fs.unlink(destination);
    throw error;
  }
  return destination;
}

async function workspaceExportTarget(filePath) {
  const project = await locateWorkspaceProject(filePath);
  if (!project) return null;
  const minecraftTarget = requireSupportedMinecraftTarget(project.workspace);
  if (!validIdentifier(project.name)) throw new Error('项目文件名不是有效的 Kotlin 标识符。');
  const moduleDirectory = await moduleSourceDirectory(project.workspace, project.module);
  await checkProjectName(project.mirror, project.name, project.filename);
  for (const module of project.workspace.modules) {
    if (module === project.module || module.sourcePath !== project.module.sourcePath) continue;
    if (!managedRoot(module, project.packageName)) continue;
    const mirror = await directory(project.workspace.root, [...mirrorSegments(module.path), ...project.segments], { optional: true });
    await checkProjectName(mirror, project.name);
  }
  const target = path.join(moduleDirectory, ...sourceSegments, ...project.segments, `${project.name}.kt`);
  return { ...project, moduleDirectory, target, minecraftTarget };
}

async function exportWorkspaceKotlin(filePath, text, options) {
  const project = await workspaceExportTarget(filePath);
  if (!project) throw new Error('该项目不属于绑定的工作区。');
  if (typeof text !== 'string' || text.trimStart().split(/\r?\n/, 1)[0] !== `package ${project.packageName}`) {
    throw new Error('生成的 Kotlin 包名与项目所在包不一致。');
  }
  const parent = await directory(project.moduleDirectory, [...sourceSegments, ...project.segments], { create: true });
  const target = path.join(parent, path.basename(project.target));
  const entry = await statOrNull(target);
  if (entry && (!entry.isFile() || entry.isSymbolicLink())) throw new Error('Kotlin 导出目标不是普通文件。');
  await writeTextFileAtomic(target, text, options);
  return target;
}

function associatedProjectPath(argv, workingDirectory = process.cwd()) {
  const argument = argv.slice(1).find((value) => typeof value === 'string' && !value.startsWith('-') && isProjectFile(value));
  return argument ? path.resolve(workingDirectory, argument) : '';
}

module.exports = {
  associatedProjectPath, openWorkspace, requireWorkspace, listWorkspace, bindModule, createWorkspacePackage, createWorkspaceProject,
  saveWorkspaceMinecraftTarget, requireSupportedMinecraftTarget,
  snapshotWorkspacePackage, pasteWorkspacePackage, deleteWorkspacePackage,
  locateWorkspaceProject, pasteWorkspaceProject, renameWorkspaceProject, moveWorkspaceProject, deleteWorkspaceProject,
  workspaceExportTarget, exportWorkspaceKotlin
};
