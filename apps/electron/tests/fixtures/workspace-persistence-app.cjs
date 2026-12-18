const { app, BrowserWindow, ipcMain } = require('electron');
const http = require('node:http');
const path = require('node:path');
const { createPreferencesStore } = require('../../src/preferences-store');
const { isWorkspacePopoutUrl, workspacePopoutOptions, restoreWorkspacePopoutBounds } = require('../../src/workspace-popout');

app.setPath('userData', process.env.COO_WINDOW_TEST_DIR);
const preferences = createPreferencesStore({
  filePath: path.join(app.getPath('userData'), 'preferences.json'),
});

app.whenReady().then(async () => {
  // A fresh port models the desktop backend's changing origin on every launch.
  const upstream = process.env.COO_TEST_URL || 'http://127.0.0.1:7604';
  const server = http.createServer((request, response) => {
    const proxy = http.request(new URL(request.url, upstream), {
      method: request.method, headers: { ...request.headers, host: new URL(upstream).host },
    }, incoming => {
      response.writeHead(incoming.statusCode, incoming.headers);
      incoming.pipe(response);
    });
    proxy.on('error', error => { response.writeHead(502); response.end(error.message); });
    request.pipe(proxy);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  server.unref();
  ipcMain.handle('shell:readPreferences', async (_event, key) => ({
    ok: true, value: await preferences.read(key),
  }));
  ipcMain.handle('shell:writePreferences', async (_event, key, value) => ({
    ok: true, value: await preferences.write(key, value),
  }));
  for (const channel of ['shell:getMenuModel', 'shell:getRecentProjects']) ipcMain.handle(channel, () => []);
  ipcMain.handle('shell:getWindowChrome', () => ({ customTitleBar: true, titleBarHeight: 34, appName: 'Workspace Persistence Test' }));
  for (const channel of ['shell:getWindowState', 'shell:getBackendInfo', 'shell:setTitleBarTheme']) {
    ipcMain.handle(channel, () => ({}));
  }
  const window = new BrowserWindow({
    width: 1500, height: 950, show: false, frame: false,
    webPreferences: {
      preload: path.resolve(__dirname, '../../src/preload.js'),
      nodeIntegration: false, contextIsolation: true, sandbox: true,
    },
  });
  const base = `http://127.0.0.1:${server.address().port}/`;
  window.webContents.setWindowOpenHandler(({ url, features }) => {
    if (!isWorkspacePopoutUrl(url, base)) return { action: 'deny' };
    const options = workspacePopoutOptions(window, '#151719', features);
    return options;
  });
  window.webContents.on('did-create-window', (child, { options }) => {
    restoreWorkspacePopoutBounds(child, options);
    child.setMenu(null);
    child.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  });
  await window.loadURL(`${base}workbench`);
});
app.on('window-all-closed', () => app.quit());
