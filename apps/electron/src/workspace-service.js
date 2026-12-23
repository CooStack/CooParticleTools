'use strict';

const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const particleWorkspace = require('./particle-workspace');
const { loadMinecraftClient } = require('./minecraft-client');
const { getProjectRecoveryPath } = require('./project-auto-save');

const workspacePreference = 'activeParticleWorkspace';

function minecraftClientPreference(root) {
  return createHash('sha256').update(root).digest('hex');
}

function minecraftSourceDetails(sourcePath, { version, revision }) {
  return sourcePath === null ? { status: 'ready', source: 'builtin', version, revision }
    : { status: 'ready', source: 'local', sourcePath, version, revision };
}

async function readProjectFile(filePath) {
  const text = await fs.readFile(filePath, 'utf8');
  const project = await particleWorkspace.locateWorkspaceProject(filePath);
  return {
    ok: true,
    filePath,
    writableFilePath: getProjectRecoveryPath(filePath),
    name: path.basename(filePath),
    text,
    workspaceRoot: project?.workspace.root || '',
  };
}

function createWorkspaceService({
  preferences, minecraftClientPreferences, loadBuiltinResources, loadLocalResources = loadMinecraftClient,
}) {
  let pending = Promise.resolve();

  function enqueue(task) {
    const result = pending.then(task);
    // 结果和错误交给调用方；队尾只等操作结束，不保留项目快照或让失败阻断后续写入。
    pending = result.then(() => undefined, () => undefined);
    return result;
  }

  async function requireActiveRoot(expectedRoot) {
    const root = await preferences.read(workspacePreference);
    if (!root || root !== expectedRoot) throw new Error('工作区已切换，请在当前工作区重试。');
    return root;
  }

  async function requireBoundRoot() {
    const root = await preferences.read(workspacePreference);
    if (!root) throw new Error('请先绑定工作区。');
    return root;
  }

  function mutateActive(expectedRoot, task) {
    // 等待对话框或前一笔写入时工作区可能已切换，必须在轮到本次操作时校验。
    return enqueue(async () => task(await requireActiveRoot(expectedRoot)));
  }

  function loadClient(target, sourcePath) {
    return sourcePath === null ? loadBuiltinResources(target) : loadLocalResources(sourcePath, target);
  }

  async function workspaceResult(root, options) {
    const workspace = await particleWorkspace.listWorkspace(root, options);
    if (!workspace.root || workspace.minecraftTarget.status === 'unsupported') return { ok: true, ...workspace };
    let sourcePath = null;
    let minecraftClient;
    try {
      // 旧偏好按工作区保存 JAR 路径；未保存或恢复为 null 时读内置包。
      sourcePath = await minecraftClientPreferences.read(minecraftClientPreference(workspace.root));
      const client = await loadClient(workspace.minecraftTarget, sourcePath);
      minecraftClient = minecraftSourceDetails(sourcePath, client);
    } catch (error) {
      minecraftClient = {
        status: 'invalid', source: sourcePath === null ? 'builtin' : 'local',
        sourcePath: typeof sourcePath === 'string' ? sourcePath : undefined, message: error.message,
      };
    }
    return { ok: true, ...workspace, minecraftClient };
  }

  async function listWorkspace() {
    return workspaceResult(await preferences.read(workspacePreference));
  }

  function openWorkspace(folder) {
    return enqueue(async () => {
      const workspace = await workspaceResult(folder, { create: true });
      await preferences.write(workspacePreference, workspace.root);
      return workspace;
    });
  }

  function saveMinecraftTarget(expectedRoot) {
    return mutateActive(expectedRoot, async (root) => ({
      ok: true, minecraftTarget: await particleWorkspace.saveWorkspaceMinecraftTarget(root),
    }));
  }

  async function supportedTarget(root) {
    return particleWorkspace.requireSupportedMinecraftTarget(await particleWorkspace.requireWorkspace(root));
  }

  function setMinecraftSource(expectedRoot, sourcePath) {
    return mutateActive(expectedRoot, async (root) => {
      const client = await loadClient(await supportedTarget(root), sourcePath);
      await minecraftClientPreferences.write(minecraftClientPreference(root), sourcePath);
      return { ok: true, minecraftClient: minecraftSourceDetails(sourcePath, client) };
    });
  }

  async function activeMinecraftClient(expectedRoot) {
    // 独立素材没有工作区偏好，只允许读取随应用提供的资源。
    if (expectedRoot === '') return loadBuiltinResources(null);
    const root = await requireActiveRoot(expectedRoot);
    const target = await supportedTarget(root);
    const sourcePath = await minecraftClientPreferences.read(minecraftClientPreference(root));
    return loadClient(target, sourcePath);
  }

  async function listMinecraftResources(root) {
    const client = await activeMinecraftClient(root);
    return { ok: true, revision: client.revision, ...await client.catalog() };
  }

  async function readMinecraftResource({ root, path: resourcePath, revision } = {}) {
    const client = await activeMinecraftClient(root);
    if (revision && revision !== client.revision) throw new Error('Minecraft 资源来源已更换，请刷新资源。');
    return { ok: true, revision: client.revision, bytes: Uint8Array.from(await client.read(resourcePath)) };
  }

  function bindModule(payload) {
    return mutateActive(payload.root, async (root) => {
      await particleWorkspace.bindModule(root, payload.folder, payload.packageName);
      return workspaceResult(root);
    });
  }

  function createPackage(payload) {
    return mutateActive(payload.root, async (root) => {
      const packageName = await particleWorkspace.createWorkspacePackage(root, payload);
      return { ...await workspaceResult(root), packageName };
    });
  }

  async function openProject(filePath, addToRecent = true) {
    const project = await readProjectFile(filePath);
    if (addToRecent && project.workspaceRoot) await preferences.write(workspacePreference, project.workspaceRoot);
    return project;
  }

  function readProject(filePath, options = {}) {
    return openProject(filePath, options.addToRecent !== false);
  }

  function createProject(payload) {
    return mutateActive(payload.root, async (root) => {
      const filePath = await particleWorkspace.createWorkspaceProject(root, payload);
      return openProject(filePath);
    });
  }

  function changeProject(payload) {
    return mutateActive(payload.root, async (root) => {
      switch (payload.action) {
        case 'paste':
          return { ok: true, filePath: await particleWorkspace.pasteWorkspaceProject(root, payload) };
        case 'move':
        case 'rename': {
          const filePath = payload.action === 'move'
            ? await particleWorkspace.moveWorkspaceProject(root, payload)
            : await particleWorkspace.renameWorkspaceProject(root, payload);
          return { ...await readProjectFile(filePath), recentFiles: [payload.filePath] };
        }
        case 'delete':
          await particleWorkspace.deleteWorkspaceProject(root, payload.filePath);
          return { ok: true, recentFiles: [payload.filePath] };
        case 'copy-package':
          return { ok: true, snapshot: await particleWorkspace.snapshotWorkspacePackage(root, payload) };
        case 'paste-package':
          return { ok: true, packageName: await particleWorkspace.pasteWorkspacePackage(root, payload) };
        case 'delete-package': {
          const { files, packageName } = await particleWorkspace.deleteWorkspacePackage(root, payload);
          return { ok: true, packageName, recentFiles: files };
        }
        default:
          throw new Error('不支持的项目操作。');
      }
    });
  }

  async function getExportTarget(filePath) {
    const project = await particleWorkspace.workspaceExportTarget(filePath);
    const target = project ? {
      name: project.name, packageName: project.packageName, filePath: project.target, minecraftTarget: project.minecraftTarget,
    } : null;
    return { ok: true, target };
  }

  function exportKotlin(filePath, text, options) {
    return enqueue(async () => {
      const overwrite = options?.overwrite !== false;
      try {
        return { ok: true, filePath: await particleWorkspace.exportWorkspaceKotlin(filePath, text, { overwrite }) };
      } catch (error) {
        if (error.code === 'EEXIST' && !overwrite) return { ok: false, conflict: true };
        throw error;
      }
    });
  }

  return {
    listWorkspace, openWorkspace, requireActiveRoot, requireBoundRoot,
    saveMinecraftTarget, setMinecraftSource, listMinecraftResources, readMinecraftResource,
    bindModule, createPackage, readProject, createProject, changeProject, getExportTarget, exportKotlin,
  };
}

module.exports = { createWorkspaceService };
