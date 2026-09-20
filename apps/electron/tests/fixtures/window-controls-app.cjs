const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const { readWindowState, runWindowCommand, installWindowStateEvents } = require('../../src/window-controls');

app.setPath('userData', process.env.COO_WINDOW_TEST_DIR);
app.whenReady().then(async () => {
  const window = new BrowserWindow({
    width: 1280, height: 900, show: false, frame: false, titleBarOverlay: false,
    webPreferences: { preload: path.resolve(__dirname, '../../src/preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  global.testWindow = window;
  global.closeRequests = 0;
  global.allowClose = false;
  window.on('close', event => {
    global.closeRequests++;
    if (!global.allowClose) event.preventDefault();
  });
  installWindowStateEvents(window);
  ipcMain.handle('shell:getWindowChrome', () => ({ customTitleBar: true, titleBarHeight: 34, platform: 'win32', appName: 'Window Control Test' }));
  ipcMain.handle('shell:getWindowState', event => readWindowState(BrowserWindow.fromWebContents(event.sender)));
  ipcMain.handle('shell:window-command', (event, command) => runWindowCommand(BrowserWindow.fromWebContents(event.sender), command));
  ipcMain.handle('shell:getMenuModel', () => []);
  ipcMain.handle('shell:setTitleBarTheme', () => ({ ok: true }));
  ipcMain.handle('shell:readPreferences', () => null);
  ipcMain.handle('shell:writePreferences', () => ({ ok: true }));
  ipcMain.handle('shell:getRecentProjects', () => []);
  ipcMain.handle('shell:getBackendInfo', () => ({}));
  await window.loadURL(process.env.PATH_TEST_URL || 'http://127.0.0.1:5175/generator');
});
