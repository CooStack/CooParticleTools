const { app, BrowserWindow, Menu, dialog, ipcMain, nativeTheme, shell } = require('electron');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { createProjectCloseGuard } = require('./project-close-guard');
const { readWindowState, runWindowCommand, installWindowStateEvents } = require('./window-controls');
const { createProjectPresetFileStore } = require('./project-preset-files');
const { createPreferencesStore } = require('./preferences-store');
const { getProjectRecoveryPath, writeProjectAutoSave } = require('./project-auto-save');
const { writeTextFileAtomic } = require('./atomic-text-file');
const { mapLegacyUrlToAppUrl } = require('./legacy-navigation');
const { resolveBackendLaunch } = require('./backend-launch');
const { isWorkspacePopoutUrl, workspacePopoutOptions, restoreWorkspacePopoutBounds } = require('./workspace-popout');
const particleWorkspace = require('./particle-workspace');
const { loadMinecraftClient, loadBuiltinMinecraftResources } = require('./minecraft-client');
const {
  buildMenuModel,
  isRecentProjectId,
  recentProjectPath,
} = require('./app-menu');

const repoRoot = path.resolve(__dirname, '..', '..', '..');
const appName = 'CooParticlesAPI Tools';
const maxRecentProjects = 12;
const startupProjectPath = particleWorkspace.associatedProjectPath(process.argv);
const associatedProjects = startupProjectPath ? [startupProjectPath] : [];
const hasSingleInstanceLock = app.requestSingleInstanceLock({
  projectFilePath: startupProjectPath,
  reloadFromSource: !app.isPackaged && !startupProjectPath,
  rebuild: isTruthy(process.env.COO_PARTICLES_REBUILD),
});

const projectFilters = [
  { name: 'CooParticles 项目', extensions: ['json', 'cp', 'cpe', 'cpc', 'cpb', 'cpa', 'cpd'] },
  { name: '所有文件', extensions: ['*'] },
];

const kotlinFilters = [
  { name: 'Kotlin 源文件', extensions: ['kt'] },
  { name: '所有文件', extensions: ['*'] },
];

let mainWindow = null;
const compositionPointBuilderWindows = new Set();
const compositionReferenceSamplerWindows = new Set();
let backendProcess = null;
let backendInfo = null;
let backendOutput = '';
let projectCloseRequestId = 0;
const pendingProjectCloseRequests = new Map();
const projectPresetFileStore = createProjectPresetFileStore({
  normalizeFilePath,
  getDataDir: () => backendInfo?.dataDir || app.getPath('userData'),
});
const preferencesStore = createPreferencesStore({
  filePath: () => userDataFile('preferences.json'),
});
const minecraftClientPreferences = createPreferencesStore({
  filePath: () => userDataFile('minecraft-client-sources.json'),
});
const workspacePreference = 'activeParticleWorkspace';
let workspaceMutation = Promise.resolve();

function mutateWorkspace(task) {
  const next = workspaceMutation.then(task);
  workspaceMutation = next.catch(() => {});
  return next;
}

function minecraftClientPreference(root) {
  return createHash('sha256').update(root).digest('hex');
}

async function requireActiveWorkspaceRoot(expectedRoot) {
  const root = await preferencesStore.read(workspacePreference);
  if (!root || root !== expectedRoot) throw new Error('工作区已切换，请在当前工作区重试。');
  return root;
}

function workspaceMinecraftClient(target, sourcePath) {
  return sourcePath === null ? loadBuiltinMinecraftResources({
    isPackaged: app.isPackaged, resourcesPath: process.resourcesPath, repoRoot,
  }, target) : loadMinecraftClient(sourcePath, target);
}

function minecraftSourceDetails(sourcePath, { version, revision }) {
  return sourcePath === null ? { status: 'ready', source: 'builtin', version, revision }
    : { status: 'ready', source: 'local', sourcePath, version, revision };
}

async function workspaceResult(root, options) {
  const workspace = await particleWorkspace.listWorkspace(root, options);
  if (!workspace.root || workspace.minecraftTarget.status === 'unsupported') return { ok: true, ...workspace };
  let sourcePath = null;
  let minecraftClient;
  try {
    // 旧偏好已按工作区保存 JAR 路径，保持原选择；未保存（或恢复为 null）则读内置包。
    sourcePath = await minecraftClientPreferences.read(minecraftClientPreference(workspace.root));
    const client = await workspaceMinecraftClient(workspace.minecraftTarget, sourcePath);
    minecraftClient = minecraftSourceDetails(sourcePath, client);
  } catch (error) {
    minecraftClient = { status: 'invalid', source: sourcePath === null ? 'builtin' : 'local',
      sourcePath: typeof sourcePath === 'string' ? sourcePath : undefined, message: error.message };
  }
  return { ok: true, ...workspace, minecraftClient };
}

function queueAssociatedProject(filePath) {
  if (!filePath) return;
  associatedProjects.push(filePath);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('shell:associatedProjects');
  }
}

function isTruthy(value) {
  return ['1', 'true', 'yes', 'on'].includes(String(value || '').trim().toLowerCase());
}

function appendBackendOutput(chunk) {
  backendOutput = `${backendOutput}${chunk}`;
  if (backendOutput.length > 12000) {
    backendOutput = backendOutput.slice(-12000);
  }
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

function requestJson(url) {
  return new Promise((resolve, reject) => {
    const request = http.get(url, { timeout: 1000 }, (response) => {
      let raw = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => {
        raw += chunk;
      });
      response.on('end', () => {
        if (response.statusCode < 200 || response.statusCode >= 300) {
          reject(new Error(`HTTP ${response.statusCode}`));
          return;
        }
        try {
          resolve(JSON.parse(raw));
        } catch (error) {
          reject(error);
        }
      });
    });
    request.on('timeout', () => {
      request.destroy(new Error('Timed out waiting for backend.'));
    });
    request.on('error', reject);
  });
}

async function waitForBackend(url, child, timeoutMs = 45000) {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Local backend exited early with code ${child.exitCode}.\n${backendOutput}`);
    }

    try {
      await requestJson(`${url}api/health`);
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }

  throw new Error(`Timed out waiting for the local backend.\n${backendOutput}`);
}

async function startBackend() {
  if (backendProcess && backendProcess.exitCode === null && backendInfo) {
    return backendInfo;
  }

  const port = Number(process.env.COO_PARTICLES_PORT || 0) || await getFreePort();
  const url = `http://127.0.0.1:${port}/`;
  const launch = resolveBackendLaunch({
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    repoRoot,
    port,
  });

  if (app.isPackaged && !fs.existsSync(launch.command)) {
    throw new Error(`Packaged backend executable was not found: ${launch.command}`);
  }

  backendProcess = spawn(launch.command, launch.args, {
    cwd: launch.cwd,
    env: launch.env,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  backendProcess.stdout.on('data', (chunk) => {
    appendBackendOutput(chunk.toString());
    process.stdout.write(chunk);
  });
  backendProcess.stderr.on('data', (chunk) => {
    appendBackendOutput(chunk.toString());
    process.stderr.write(chunk);
  });
  backendProcess.once('exit', (code, signal) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('shell:backend-exit', { code, signal });
    }
  });

  await waitForBackend(url, backendProcess);
  let localStatus = null;
  let localStatusError = null;
  for (let attempt = 0; attempt < 3 && !localStatus; attempt += 1) {
    try {
      localStatus = await requestJson(`${url}api/local/status`);
    } catch (error) {
      localStatusError = error;
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  if (!localStatus?.dataDir) {
    throw new Error(`无法读取本地项目数据目录：${localStatusError?.message || '响应缺少 dataDir'}`);
  }
  backendInfo = {
    url,
    port,
    command: launch.command,
    args: launch.args,
    repoRoot: launch.cwd,
    dataDir: String(localStatus?.dataDir || ''),
    webRoot: launch.webRoot,
  };
  return backendInfo;
}

function killBackend() {
  if (!backendProcess || backendProcess.exitCode !== null) {
    return;
  }

  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(backendProcess.pid), '/T', '/F'], { windowsHide: true });
    return;
  }

  backendProcess.kill('SIGTERM');
}

let reloadPromise = null;

async function reloadApplicationFromSource({ rebuild = false } = {}) {
  if (reloadPromise) return reloadPromise;
  reloadPromise = (async () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (rebuild) process.env.COO_PARTICLES_REBUILD = '1';
    killBackend();
    backendProcess = null;
    backendInfo = null;
    backendOutput = '';
    const info = await startBackend();
    await mainWindow.webContents.session.clearCache();
    await mainWindow.loadURL(launchUrl(info.url));
  })().catch((error) => {
    dialog.showErrorBox(appName, error?.stack || error?.message || String(error));
  }).finally(() => {
    reloadPromise = null;
  });
  return reloadPromise;
}

function userDataFile(name) {
  return path.join(app.getPath('userData'), name);
}

function normalizeFilePath(rawPath) {
  const text = String(rawPath || '').trim();
  return text ? path.resolve(text) : '';
}

function readRecentProjects() {
  try {
    const raw = fs.readFileSync(userDataFile('recent-projects.json'), 'utf8');
    const parsed = JSON.parse(raw);
    const items = Array.isArray(parsed) ? parsed : parsed.items;
    if (!Array.isArray(items)) {
      return [];
    }
    return items
      .map((item) => {
        const filePath = normalizeFilePath(typeof item === 'string' ? item : item?.filePath);
        if (!filePath) {
          return null;
        }
        return {
          filePath,
          name: String(item?.name || path.basename(filePath)),
          lastOpenedAt: String(item?.lastOpenedAt || ''),
        };
      })
      .filter(Boolean)
      .slice(0, maxRecentProjects);
  } catch {
    return [];
  }
}

function writeRecentProjects(items) {
  const filePath = userDataFile('recent-projects.json');
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify({ items }, null, 2), 'utf8');
}

function rememberRecentProject(rawPath) {
  const filePath = normalizeFilePath(rawPath);
  if (!filePath) {
    return;
  }
  const next = [
    {
      filePath,
      name: path.basename(filePath),
      lastOpenedAt: new Date().toISOString(),
    },
    ...readRecentProjects().filter((item) => item.filePath.toLowerCase() !== filePath.toLowerCase()),
  ].slice(0, maxRecentProjects);
  writeRecentProjects(next);
  app.addRecentDocument(filePath);
  if (app.isReady()) {
    installMenu();
  }
}

function clearRecentProjects() {
  writeRecentProjects([]);
  app.clearRecentDocuments();
  installMenu();
}

function getSenderWindow(event) {
  return BrowserWindow.fromWebContents(event.sender) || mainWindow;
}

function sendShellCommand(command, target = BrowserWindow.getFocusedWindow() || mainWindow) {
  if (!target || target.isDestroyed()) {
    return;
  }
  target.webContents.send('shell:command', command);
}

function requestProjectCloseAction(targetWindow, action) {
  if (!targetWindow || targetWindow.isDestroyed()) {
    return Promise.resolve({ handled: false, dirty: false });
  }
  const requestId = String(++projectCloseRequestId);
  const timeoutMs = action === 'save' ? 300000 : 5000;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingProjectCloseRequests.delete(requestId);
      reject(new Error('等待项目页面响应超时。'));
    }, timeoutMs);
    pendingProjectCloseRequests.set(requestId, {
      webContents: targetWindow.webContents,
      resolve: (result) => {
        clearTimeout(timer);
        resolve(result);
      },
    });
    try {
      targetWindow.webContents.send('shell:project-close-request', { requestId, action });
    } catch (error) {
      clearTimeout(timer);
      pendingProjectCloseRequests.delete(requestId);
      reject(error);
    }
  });
}

function resolveProjectCloseRequest(event, payload = {}) {
  const requestId = String(payload.requestId || '');
  const pending = pendingProjectCloseRequests.get(requestId);
  if (!pending || pending.webContents !== event.sender) return;
  pendingProjectCloseRequests.delete(requestId);
  pending.resolve(payload.result && typeof payload.result === 'object' ? payload.result : {});
}

function clearProjectCloseRequests(webContents) {
  for (const [requestId, pending] of pendingProjectCloseRequests) {
    if (pending.webContents !== webContents) continue;
    pendingProjectCloseRequests.delete(requestId);
    pending.resolve({ ok: false, canceled: true });
  }
}

function projectCloseChoice(targetWindow, state = {}) {
  const projectName = String(state.projectName || '').trim() || '当前项目';
  const detail = state.filePath
    ? `项目文件：${state.filePath}`
    : '项目还没有保存到文件。';
  return dialog.showMessageBox(targetWindow, {
    type: 'warning',
    title: appName,
    message: `是否保存对“${projectName}”的更改？`,
    detail,
    buttons: ['保存', '不保存', '取消'],
    defaultId: 0,
    cancelId: 2,
    noLink: true,
  }).then(({ response }) => ['save', 'discard', 'cancel'][response] || 'cancel');
}

function installProjectCloseGuard(targetWindow) {
  let allowClose = false;
  const guard = createProjectCloseGuard({
    inspect: () => requestProjectCloseAction(targetWindow, 'inspect'),
    prompt: (state) => projectCloseChoice(targetWindow, state),
    save: () => requestProjectCloseAction(targetWindow, 'save'),
    close: () => {
      if (targetWindow.isDestroyed()) return;
      allowClose = true;
      targetWindow.close();
    },
    reportError: (message) => {
      if (targetWindow.isDestroyed()) return;
      void dialog.showMessageBox(targetWindow, {
        type: 'error',
        title: '无法退出',
        message: '项目尚未保存，窗口会保持打开。',
        detail: String(message || '未知错误'),
        buttons: ['确定'],
      });
    },
  });

  targetWindow.on('close', (event) => {
    if (allowClose) return;
    event.preventDefault();
    void guard.requestClose();
  });
}

function errorPayload(error) {
  return {
    ok: false,
    message: error?.message || String(error),
  };
}

async function withIpcErrors(task) {
  try {
    return await task();
  } catch (error) {
    return errorPayload(error);
  }
}

async function openProjectFile(event, options = {}) {
  const result = await dialog.showOpenDialog(getSenderWindow(event), {
    title: String(options.title || '打开项目'),
    properties: ['openFile'],
    filters: Array.isArray(options.filters) ? options.filters : projectFilters,
  });
  if (result.canceled || !result.filePaths.length) {
    return { ok: false, canceled: true };
  }
  return readTextFile(result.filePaths[0]);
}

async function readTextFile(rawPath, options = {}) {
  const filePath = normalizeFilePath(rawPath);
  if (!filePath) {
    return { ok: false, message: '未提供文件路径。' };
  }
  const text = await fsp.readFile(filePath, 'utf8');
  const managedProject = await particleWorkspace.locateWorkspaceProject(filePath);
  if (options.addToRecent !== false) {
    rememberRecentProject(filePath);
    if (managedProject) await preferencesStore.write(workspacePreference, managedProject.workspace.root);
  }
  return {
    ok: true,
    filePath,
    writableFilePath: getProjectRecoveryPath(filePath),
    name: path.basename(filePath),
    text,
    workspaceRoot: managedProject?.workspace.root || '',
  };
}

async function saveTextFile(event, payload = {}, defaultFilters = projectFilters) {
  let filePath = normalizeFilePath(payload.filePath);
  const forceDialog = Boolean(payload.forceDialog);
  if (!filePath || forceDialog) {
    const result = await dialog.showSaveDialog(getSenderWindow(event), {
      title: String(payload.title || '保存文件'),
      defaultPath: payload.defaultPath ? String(payload.defaultPath) : undefined,
      filters: Array.isArray(payload.filters) ? payload.filters : defaultFilters,
    });
    if (result.canceled || !result.filePath) {
      return { ok: false, canceled: true };
    }
    filePath = result.filePath;
  }

  await writeTextFileAtomic(filePath, payload.text);
  if (payload.addToRecent !== false) {
    rememberRecentProject(filePath);
  }
  return {
    ok: true,
    filePath,
    name: path.basename(filePath),
  };
}

async function chooseProjectFile(event, options = {}) {
  const result = await dialog.showSaveDialog(getSenderWindow(event), {
    title: String(options.title || '选择项目位置'),
    defaultPath: options.defaultPath ? String(options.defaultPath) : undefined,
    filters: Array.isArray(options.filters) ? options.filters : projectFilters,
  });
  if (result.canceled || !result.filePath) {
    return { ok: false, canceled: true };
  }
  return {
    ok: true,
    filePath: result.filePath,
    name: path.basename(result.filePath),
  };
}

const listProjectPresetFolders = (payload) => projectPresetFileStore.listDirectories(payload);
const createProjectPresetFolder = (payload) => projectPresetFileStore.createDirectory(payload);
const deleteProjectPresetFolder = (payload) => projectPresetFileStore.removeDirectory(payload);
const listProjectPresets = (payload) => projectPresetFileStore.list(payload);
const readProjectPreset = (payload) => projectPresetFileStore.read(payload);
const writeProjectPreset = (payload) => projectPresetFileStore.write(payload);
const moveProjectPreset = (payload) => projectPresetFileStore.move(payload);
const deleteProjectPreset = (payload) => projectPresetFileStore.remove(payload);
const readPreferences = async (key) => ({ ok: true, value: await preferencesStore.read(key) });
const writePreferences = async (key, value) => ({ ok: true, value: await preferencesStore.write(key, value) });

function isSafeExternalUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function shouldOpenExternally(rawUrl) {
  if (!backendInfo) {
    return false;
  }
  try {
    const target = new URL(rawUrl);
    const backend = new URL(backendInfo.url);
    return target.origin !== backend.origin;
  } catch {
    return false;
  }
}

function isCompositionPointBuilderUrl(rawUrl) {
  try {
    const pathname = new URL(rawUrl).pathname;
    return /\/(?:legacy|editors)\/composition_pointsbuilder\.html$/.test(pathname);
  } catch {
    return false;
  }
}

function isCompositionReferenceSamplerUrl(rawUrl) {
  try {
    const target = new URL(rawUrl);
    return /\/(?:legacy|editors)\/composition_builder\.html$/.test(target.pathname)
      && target.searchParams.get('referenceSampler') === '1';
  } catch {
    return false;
  }
}

function openCompositionReferenceSamplerWindow(url) {
  const sampler = new BrowserWindow({
    parent: mainWindow || undefined,
    title: 'Composition reference sampler',
    width: 1,
    height: 1,
    show: false,
    skipTaskbar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });
  compositionReferenceSamplerWindows.add(sampler);
  sampler.on('closed', () => compositionReferenceSamplerWindows.delete(sampler));
  void sampler.loadURL(url);
  return sampler;
}

function openCompositionPointBuilderWindow(url) {
  const existing = [...compositionPointBuilderWindows].find((candidate) => !candidate.isDestroyed());
  if (existing) {
    void existing.loadURL(url);
    existing.focus();
    return existing;
  }

  const child = new BrowserWindow({
    parent: mainWindow || undefined,
    title: 'CompositionBuilder - PointsBuilder 编辑器',
    width: 1480,
    height: 940,
    minWidth: 1120,
    minHeight: 720,
    backgroundColor: defaultTitleBarTheme.color,
    show: true,
    frame: false,
    titleBarOverlay: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });
  compositionPointBuilderWindows.add(child);
  installWindowStateEvents(child);
  child.on('closed', () => compositionPointBuilderWindows.delete(child));
  child.webContents.setWindowOpenHandler(({ url: nestedUrl }) => {
    if (!isSafeExternalUrl(nestedUrl)) return { action: 'deny' };
    if (shouldOpenExternally(nestedUrl)) {
      shell.openExternal(nestedUrl);
    } else {
      void child.loadURL(mapLegacyUrlToAppUrl(nestedUrl, backendInfo?.url));
    }
    return { action: 'deny' };
  });
  void child.loadURL(url);
  return child;
}

/*
 * Maps a menu-model id to behaviour. Shared by the native menu (accelerators)
 * and by the in-page title bar, so both always do exactly the same thing.
 * `role` items are handled here rather than by Electron because the in-page menu
 * cannot invoke a native role.
 */
function runMenuCommand(rawId) {
  const id = String(rawId || '');
  if (!id) return { ok: false };

  if (isRecentProjectId(id)) {
    sendShellCommand({ type: 'open-recent-project', filePath: recentProjectPath(id) });
    return { ok: true };
  }

  switch (id) {
    case 'new-project':
    case 'open-project':
    case 'save-project':
    case 'save-as-project':
    case 'export-kotlin':
    case 'open-preferences':
      sendShellCommand({ type: id });
      return { ok: true };
    case 'open-particle-workspace':
      sendShellCommand({ type: id }, mainWindow);
      return { ok: true };
    case 'goto-workbench':
      sendShellCommand({ type: 'navigate', routeName: 'project-workspace' });
      return { ok: true };
    case 'goto-independent-projects':
      sendShellCommand({ type: 'navigate', routeName: 'workbench' }, mainWindow);
      return { ok: true };
    case 'goto-plugins':
      sendShellCommand({ type: 'navigate', routeName: 'plugins' });
      return { ok: true };
    case 'clear-recent-projects':
      clearRecentProjects();
      return { ok: true };
    case 'quit':
      app.quit();
      return { ok: true };
    default:
      break;
  }

  const contents = mainWindow?.webContents;
  if (!contents) return { ok: false };

  switch (id) {
    case 'reload':
      contents.reload();
      return { ok: true };
    case 'toggle-devtools':
      if (contents.isDevToolsOpened()) contents.closeDevTools();
      else contents.openDevTools();
      return { ok: true };
    case 'zoom-reset':
      contents.setZoomLevel(0);
      return { ok: true };
    case 'zoom-in':
      contents.setZoomLevel(Math.min(contents.getZoomLevel() + 0.5, 5));
      return { ok: true };
    case 'zoom-out':
      contents.setZoomLevel(Math.max(contents.getZoomLevel() - 0.5, -5));
      return { ok: true };
    case 'toggle-fullscreen':
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
      return { ok: true };
    default:
      return { ok: false };
  }
}

function toNativeMenuTemplate(items) {
  return items.map((item) => {
    if (!item || item.type === 'separator') return { type: 'separator' };
    const entry = { label: item.label };
    if (item.sublabel) entry.sublabel = item.sublabel;
    if (item.enabled === false) entry.enabled = false;
    if (Array.isArray(item.items)) {
      entry.submenu = toNativeMenuTemplate(item.items);
      return entry;
    }
    if (item.accelerator) entry.accelerator = item.accelerator;
    // Roles are executed through runMenuCommand so the in-page menu matches.
    if (item.enabled !== false) {
      const id = item.id;
      entry.click = () => runMenuCommand(id);
    }
    return entry;
  });
}

function currentMenuModel() {
  return buildMenuModel({ recentProjects: readRecentProjects() });
}

function installMenu() {
  const model = currentMenuModel();
  Menu.setApplicationMenu(Menu.buildFromTemplate(toNativeMenuTemplate(model)));
  // The bar itself stays hidden: the renderer draws a themed one. Keeping the
  // Menu installed is what preserves the keyboard accelerators.
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setMenuBarVisibility(false);
    // The recent-projects submenu is dynamic, so the in-page menu has to be told
    // when it changes rather than only reading the model once at startup.
    mainWindow.webContents.send('shell:menu-model', model);
  }
}

function launchUrl(baseUrl) {
  return new URL('/project-workspace', baseUrl).toString();
}

const TITLE_BAR_HEIGHT = 34;
// Matches the neutral dark theme's --panel / --text so the very first paint is
// already on-theme; the renderer pushes the live theme colours after mount.
const defaultTitleBarTheme = Object.freeze({ color: '#171d23', symbolColor: '#ecf0f5' });
let titleBarTheme = { ...defaultTitleBarTheme };

function normalizeHexColor(raw, fallback) {
  const text = String(raw || '').trim();
  return /^#[0-9a-f]{6}$/i.test(text) ? text : fallback;
}

function applyTitleBarTheme(theme = {}) {
  titleBarTheme = {
    color: normalizeHexColor(theme.color, defaultTitleBarTheme.color),
    symbolColor: normalizeHexColor(theme.symbolColor, defaultTitleBarTheme.symbolColor),
  };
  if (!mainWindow || mainWindow.isDestroyed()) return titleBarTheme;
  // Keep the OS's own surfaces (native menus, dialogs, scrollbars) on the same
  // side of light/dark as the page.
  nativeTheme.themeSource = isLightColor(titleBarTheme.color) ? 'light' : 'dark';
  return titleBarTheme;
}

function isLightColor(hex) {
  const value = String(hex || '').replace('#', '');
  if (value.length !== 6) return false;
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  // Rec. 601 luma — good enough to pick a light/dark OS theme.
  return (0.299 * r + 0.587 * g + 0.114 * b) > 140;
}

async function createWindow() {
  const info = await startBackend();

  mainWindow = new BrowserWindow({
    title: appName,
    width: 1480,
    height: 940,
    minWidth: 1120,
    minHeight: 720,
    backgroundColor: defaultTitleBarTheme.color,
    show: false,
    // Both the title bar and window buttons are themed renderer controls.
    frame: false,
    titleBarOverlay: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  installMenu();
  mainWindow.setMenuBarVisibility(false);
  applyTitleBarTheme(titleBarTheme);

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  installProjectCloseGuard(mainWindow);
  installWindowStateEvents(mainWindow);
  const windowWebContents = mainWindow.webContents;

  mainWindow.on('closed', () => {
    clearProjectCloseRequests(windowWebContents);
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url, features }) => {
    if (isWorkspacePopoutUrl(url, backendInfo?.url)) {
      return workspacePopoutOptions(mainWindow, titleBarTheme.color, features);
    }
    if (!isSafeExternalUrl(url)) {
      return { action: 'deny' };
    }
    if (shouldOpenExternally(url)) {
      shell.openExternal(url);
    } else if (isCompositionReferenceSamplerUrl(url)) {
      openCompositionReferenceSamplerWindow(mapLegacyUrlToAppUrl(url, backendInfo?.url));
    } else if (isCompositionPointBuilderUrl(url)) {
      // PointsBuilder is a route in the main workbench. Never create a second
      // visible BrowserWindow for it; the legacy SPA bridge owns navigation.
      void mainWindow.loadURL(mapLegacyUrlToAppUrl(url, backendInfo?.url));
    } else {
      void mainWindow.loadURL(mapLegacyUrlToAppUrl(url, backendInfo?.url));
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('did-create-window', (child, { url, options }) => {
    if (!isWorkspacePopoutUrl(url, backendInfo?.url)) return;
    restoreWorkspacePopoutBounds(child, options);
    child.setMenu(null);
    child.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    child.webContents.on('will-navigate', (event, target) => {
      if (!isWorkspacePopoutUrl(target, backendInfo?.url)) event.preventDefault();
    });
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (shouldOpenExternally(url)) {
      event.preventDefault();
      if (isSafeExternalUrl(url)) {
        shell.openExternal(url);
      }
      return;
    }

    const appUrl = mapLegacyUrlToAppUrl(url, backendInfo?.url);
    if (appUrl !== url) {
      event.preventDefault();
      void mainWindow.loadURL(appUrl);
    }
  });

  await mainWindow.webContents.session.clearCache();
  await mainWindow.loadURL(launchUrl(info.url));
}

ipcMain.handle('shell:getBackendInfo', () => backendInfo);
ipcMain.handle('shell:close-window', (event) => {
  const window = BrowserWindow.fromWebContents(event.sender);
  if (window && window !== mainWindow && !window.isDestroyed()) {
    window.close();
  }
  return { ok: true };
});
ipcMain.handle('shell:legacy-return', (event, type) => {
  const messageType = String(type || '').trim();
  if (mainWindow && !mainWindow.isDestroyed() && messageType) {
    mainWindow.webContents.send('shell:legacy-return', { type: messageType });
  }
  return { ok: true };
});
ipcMain.handle('shell:getMenuModel', () => currentMenuModel());
ipcMain.handle('shell:runMenuCommand', (_event, id) => runMenuCommand(id));
ipcMain.handle('shell:getWindowChrome', () => ({
  platform: process.platform,
  titleBarHeight: TITLE_BAR_HEIGHT,
  appName,
  customTitleBar: true,
}));
ipcMain.handle('shell:setTitleBarTheme', (_event, theme) => applyTitleBarTheme(theme || {}));
ipcMain.handle('shell:getWindowState', (event) => readWindowState(BrowserWindow.fromWebContents(event.sender)));
ipcMain.handle('shell:window-command', (event, command) => runWindowCommand(BrowserWindow.fromWebContents(event.sender), command));
ipcMain.on('shell:project-close-response', resolveProjectCloseRequest);
ipcMain.handle('shell:openExternal', async (_event, rawUrl) => {
  if (!isSafeExternalUrl(rawUrl)) {
    return { ok: false };
  }
  await shell.openExternal(rawUrl);
  return { ok: true };
});
ipcMain.handle('shell:openProjectFile', (event, options) => withIpcErrors(() => openProjectFile(event, options)));
ipcMain.handle('shell:chooseProjectFile', (event, options) => withIpcErrors(() => chooseProjectFile(event, options)));
ipcMain.handle('shell:readTextFile', (_event, filePath, options) => withIpcErrors(() => readTextFile(filePath, options)));
ipcMain.handle('shell:saveProjectFile', (event, payload = {}) => withIpcErrors(() => saveTextFile(event, {
  ...payload,
  addToRecent: payload.addToRecent !== false,
}, projectFilters)));
ipcMain.handle('shell:autoSaveProjectFile', (_event, payload = {}) => withIpcErrors(async () => {
  const currentBackupPreference = await preferencesStore.read('autoSaveCurrentEnabled');
  return writeProjectAutoSave(payload.filePath, payload.text, {
    ...payload,
    currentBackupEnabled: typeof payload.currentBackupEnabled === 'boolean'
      ? payload.currentBackupEnabled
      : currentBackupPreference !== false
  });
}));
ipcMain.handle('shell:saveTextFile', (event, payload) => withIpcErrors(() => saveTextFile(event, payload, kotlinFilters)));
ipcMain.handle('shell:listProjectPresetFolders', (_event, payload) => withIpcErrors(() => listProjectPresetFolders(payload)));
ipcMain.handle('shell:createProjectPresetFolder', (_event, payload) => withIpcErrors(() => createProjectPresetFolder(payload)));
ipcMain.handle('shell:deleteProjectPresetFolder', (_event, payload) => withIpcErrors(() => deleteProjectPresetFolder(payload)));
ipcMain.handle('shell:listProjectPresets', (_event, payload) => withIpcErrors(() => listProjectPresets(payload)));
ipcMain.handle('shell:readProjectPreset', (_event, payload) => withIpcErrors(() => readProjectPreset(payload)));
ipcMain.handle('shell:writeProjectPreset', (_event, payload) => withIpcErrors(() => writeProjectPreset(payload)));
ipcMain.handle('shell:moveProjectPreset', (_event, payload) => withIpcErrors(() => moveProjectPreset(payload)));
ipcMain.handle('shell:deleteProjectPreset', (_event, payload) => withIpcErrors(() => deleteProjectPreset(payload)));
ipcMain.handle('shell:readPreferences', (_event, key) => withIpcErrors(() => readPreferences(key)));
ipcMain.handle('shell:writePreferences', (_event, key, value) => withIpcErrors(() => writePreferences(key, value)));
ipcMain.handle('shell:getRecentProjects', () => ({ ok: true, items: readRecentProjects() }));
ipcMain.handle('shell:takeAssociatedProjects', (event) =>
  event.sender === mainWindow?.webContents ? associatedProjects.splice(0) : []);
ipcMain.handle('shell:listParticleWorkspace', () => withIpcErrors(async () =>
  workspaceResult(await preferencesStore.read(workspacePreference))));
ipcMain.handle('shell:chooseParticleWorkspace', (event) => withIpcErrors(async () => {
  const selection = await dialog.showOpenDialog(getSenderWindow(event), {
    title: '选择 Java / Kotlin 工作区',
    properties: ['openDirectory'],
  });
  if (selection.canceled || !selection.filePaths.length) return { ok: false, canceled: true };
  return mutateWorkspace(async () => {
    const workspace = await workspaceResult(selection.filePaths[0], { create: true });
    await preferencesStore.write(workspacePreference, workspace.root);
    return workspace;
  });
}));
ipcMain.handle('shell:saveWorkspaceMinecraftTarget', (_event, expectedRoot) => withIpcErrors(() => mutateWorkspace(async () => {
  const root = await requireActiveWorkspaceRoot(expectedRoot);
  const minecraftTarget = await particleWorkspace.saveWorkspaceMinecraftTarget(root);
  return { ok: true, minecraftTarget };
})));
ipcMain.handle('shell:chooseWorkspaceMinecraftClient', (event, expectedRoot) => withIpcErrors(async () => {
  await requireActiveWorkspaceRoot(expectedRoot);
  const selection = await dialog.showOpenDialog(getSenderWindow(event), {
    title: '选择 Minecraft Java 客户端包',
    properties: ['openFile'],
    filters: [{ name: 'Minecraft Java 客户端包', extensions: ['jar'] }],
  });
  if (selection.canceled || !selection.filePaths.length) return { ok: false, canceled: true };
  return mutateWorkspace(async () => {
    const root = await requireActiveWorkspaceRoot(expectedRoot);
    const target = particleWorkspace.requireSupportedMinecraftTarget(await particleWorkspace.requireWorkspace(root));
    const sourcePath = selection.filePaths[0];
    const client = await workspaceMinecraftClient(target, sourcePath);
    await minecraftClientPreferences.write(minecraftClientPreference(root), sourcePath);
    return { ok: true, minecraftClient: minecraftSourceDetails(sourcePath, client) };
  });
}));
ipcMain.handle('shell:restoreWorkspaceBuiltinMinecraftResources', (_event, expectedRoot) => withIpcErrors(() => mutateWorkspace(async () => {
  const root = await requireActiveWorkspaceRoot(expectedRoot);
  const target = particleWorkspace.requireSupportedMinecraftTarget(await particleWorkspace.requireWorkspace(root));
  const client = await workspaceMinecraftClient(target, null);
  await minecraftClientPreferences.write(minecraftClientPreference(root), null);
  return { ok: true, minecraftClient: minecraftSourceDetails(null, client) };
})));

async function activeMinecraftClient(expectedRoot) {
  // 独立素材没有工作区偏好，只允许读取随应用提供的资源。
  if (expectedRoot === '') return workspaceMinecraftClient(null, null);
  const root = await requireActiveWorkspaceRoot(expectedRoot);
  const target = particleWorkspace.requireSupportedMinecraftTarget(await particleWorkspace.requireWorkspace(root));
  const sourcePath = await minecraftClientPreferences.read(minecraftClientPreference(root));
  return workspaceMinecraftClient(target, sourcePath);
}

ipcMain.handle('shell:listWorkspaceMinecraftResources', (_event, root) => withIpcErrors(async () => {
  const client = await activeMinecraftClient(root);
  return { ok: true, revision: client.revision, ...await client.catalog() };
}));
ipcMain.handle('shell:readWorkspaceMinecraftResource', (_event, { root, path: resourcePath, revision } = {}) => withIpcErrors(async () => {
  const client = await activeMinecraftClient(root);
  if (revision && revision !== client.revision) throw new Error('Minecraft 资源来源已更换，请刷新资源。');
  return { ok: true, revision: client.revision, bytes: Uint8Array.from(await client.read(resourcePath)) };
}));
ipcMain.handle('shell:chooseParticleModule', (event) => withIpcErrors(async () => {
  const root = await preferencesStore.read(workspacePreference);
  if (!root) throw new Error('请先绑定工作区。');
  const selection = await dialog.showOpenDialog(getSenderWindow(event), {
    title: '选择模块文件夹',
    defaultPath: root,
    properties: ['openDirectory'],
  });
  if (selection.canceled || !selection.filePaths.length) return { ok: false, canceled: true };
  return { ok: true, folder: selection.filePaths[0] };
}));
ipcMain.handle('shell:bindParticleModule', (_event, payload) => withIpcErrors(() => mutateWorkspace(async () => {
  const root = await requireActiveWorkspaceRoot(payload.root);
  await particleWorkspace.bindModule(root, payload.folder, payload.packageName);
  return workspaceResult(root);
})));
ipcMain.handle('shell:createParticleWorkspacePackage', (_event, payload) => withIpcErrors(() => mutateWorkspace(async () => {
  const root = await requireActiveWorkspaceRoot(payload.root);
  const packageName = await particleWorkspace.createWorkspacePackage(root, payload);
  return { ...await workspaceResult(root), packageName };
})));
ipcMain.handle('shell:createParticleWorkspaceProject', (_event, payload) => withIpcErrors(() => mutateWorkspace(async () => {
  const root = await requireActiveWorkspaceRoot(payload.root);
  const filePath = await particleWorkspace.createWorkspaceProject(root, payload);
  return readTextFile(filePath);
})));
const workspaceProjectActions = {
  paste: async (root, payload) => ({ filePath: await particleWorkspace.pasteWorkspaceProject(root, payload) }),
  move: async (root, payload) => {
    const filePath = await particleWorkspace.moveWorkspaceProject(root, payload);
    forgetWorkspaceRecentProjects([payload.filePath]);
    return readTextFile(filePath, { addToRecent: false });
  },
  rename: async (root, payload) => {
    const filePath = await particleWorkspace.renameWorkspaceProject(root, payload);
    forgetWorkspaceRecentProjects([payload.filePath]);
    return readTextFile(filePath, { addToRecent: false });
  },
  delete: async (root, payload) => {
    await particleWorkspace.deleteWorkspaceProject(root, payload.filePath);
    forgetWorkspaceRecentProjects([payload.filePath]);
  },
  'copy-package': async (root, payload) => ({ snapshot: await particleWorkspace.snapshotWorkspacePackage(root, payload) }),
  'paste-package': async (root, payload) => ({ packageName: await particleWorkspace.pasteWorkspacePackage(root, payload) }),
  'delete-package': async (root, payload) => {
    const result = await particleWorkspace.deleteWorkspacePackage(root, payload);
    forgetWorkspaceRecentProjects(result.files);
    return { packageName: result.packageName };
  },
};

function forgetWorkspaceRecentProjects(filePaths) {
  if (!filePaths.length) return;
  const paths = filePaths.map(normalizeFilePath);
  const items = readRecentProjects();
  const remaining = items.filter((item) => !paths.some((filePath) => path.relative(filePath, item.filePath) === ''));
  if (items.length === remaining.length) return;
  writeRecentProjects(remaining);
  installMenu();
}

ipcMain.handle('shell:changeParticleWorkspaceProject', (_event, payload) => withIpcErrors(() => mutateWorkspace(async () => {
  const root = await requireActiveWorkspaceRoot(payload.root);
  if (!Object.hasOwn(workspaceProjectActions, payload.action)) throw new Error('不支持的项目操作。');
  return { ...await workspaceProjectActions[payload.action](root, payload), ok: true };
})));
ipcMain.handle('shell:getWorkspaceExportTarget', (_event, filePath) => withIpcErrors(async () => {
  const target = await particleWorkspace.workspaceExportTarget(filePath);
  return {
    ok: true,
    target: target ? { name: target.name, packageName: target.packageName, filePath: target.target, minecraftTarget: target.minecraftTarget } : null,
  };
}));
ipcMain.handle('shell:exportWorkspaceKotlin', (_event, filePath, text, options) => withIpcErrors(async () => {
  try {
    return { ok: true, filePath: await particleWorkspace.exportWorkspaceKotlin(filePath, text, {
      overwrite: options?.overwrite !== false
    }) };
  } catch (error) {
    if (error.code === 'EEXIST' && options?.overwrite === false) return { ok: false, conflict: true };
    throw error;
  }
}));
ipcMain.handle('shell:confirmWorkspaceOverwrite', (event, filePath) => withIpcErrors(async () => {
  const target = await particleWorkspace.workspaceExportTarget(filePath);
  if (!target) throw new Error('该项目不属于绑定的工作区。');
  const { response } = await dialog.showMessageBox(getSenderWindow(event), {
    type: 'warning',
    title: '导出 Kotlin',
    message: `覆盖 ${path.basename(target.target)}？`,
    detail: target.target,
    buttons: ['覆盖当前文件', '覆盖全部冲突', '跳过', '停止导出'],
    defaultId: 2,
    cancelId: 3,
    noLink: true,
  });
  return { ok: true, choice: ['once', 'all', 'skip', 'stop'][response] || 'stop' };
}));
ipcMain.handle('shell:revealInFolder', (_event, rawPath) => {
  const filePath = normalizeFilePath(rawPath);
  if (!filePath) {
    return { ok: false };
  }
  shell.showItemInFolder(filePath);
  return { ok: true };
});

if (!hasSingleInstanceLock) {
  if (!startupProjectPath && !app.isPackaged) {
    console.log('[electron-shell] Another instance is running; forwarding the frontend reload request. Fully close the existing desktop window to also reload Electron shell changes.');
  }
  app.quit();
} else {
  app.on('open-file', (event, filePath) => {
    event.preventDefault();
    queueAssociatedProject(particleWorkspace.associatedProjectPath(['', filePath]));
  });
  app.on('second-instance', (_event, commandLine, workingDirectory, additionalData) => {
    const filePath = particleWorkspace.associatedProjectPath(
      additionalData?.projectFilePath ? ['', additionalData.projectFilePath] : commandLine,
      workingDirectory
    );
    if (filePath) queueAssociatedProject(filePath);
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    if (!filePath && additionalData?.reloadFromSource) {
      void reloadApplicationFromSource({ rebuild: additionalData.rebuild === true });
    }
  });

  app.whenReady().then(createWindow).catch((error) => {
    dialog.showErrorBox(appName, error?.stack || error?.message || String(error));
    app.quit();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow().catch((error) => {
        dialog.showErrorBox(appName, error?.stack || error?.message || String(error));
      });
    }
  });

  app.on('will-quit', killBackend);
  app.on('before-quit', (event) => {
    if (process.platform !== 'win32' || !mainWindow || mainWindow.isDestroyed()) return;
    // Close the owner first so its guard and renderer snapshot run before children dock back.
    event.preventDefault();
    mainWindow.close();
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
