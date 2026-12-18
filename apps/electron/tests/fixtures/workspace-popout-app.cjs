const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const { isWorkspacePopoutUrl, workspacePopoutOptions, restoreWorkspacePopoutBounds } = require('../../src/workspace-popout');

app.setPath('userData', process.env.COO_WINDOW_TEST_DIR);
app.whenReady().then(async () => {
  const base = process.env.COO_TEST_URL || 'http://127.0.0.1:7604';
  const parent = new BrowserWindow({
    width: 1500, height: 950, show: false, frame: false,
    webPreferences: { preload: path.resolve(__dirname, '../../src/preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true },
  });
  global.testWindow = parent;
  parent.webContents.setWindowOpenHandler(({ url, features }) => {
    if (!isWorkspacePopoutUrl(url, `${base}/`)) return { action: 'deny' };
    const result = workspacePopoutOptions(parent, '#151719', features);
    result.overrideBrowserWindowOptions.show = false;
    return result;
  });
  parent.webContents.on('did-create-window', (child, { options }) => {
    restoreWorkspacePopoutBounds(child, options);
    child.setMenu(null);
    child.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  });
  for (const channel of ['shell:getMenuModel', 'shell:getRecentProjects']) ipcMain.handle(channel, () => []);
  ipcMain.handle('shell:getWindowChrome', () => ({ customTitleBar: true, titleBarHeight: 34, appName: 'Workspace Test' }));
  for (const channel of ['shell:getWindowState', 'shell:getBackendInfo', 'shell:setTitleBarTheme']) ipcMain.handle(channel, () => ({}));
  ipcMain.handle('shell:readPreferences', () => null);
  ipcMain.handle('shell:writePreferences', () => ({ ok: true }));
  await parent.loadURL(`${base}/generator`);
});
app.on('window-all-closed', () => app.quit());
