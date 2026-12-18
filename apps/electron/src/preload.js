const { contextBridge, ipcRenderer } = require('electron');

let projectCloseHandler = null;

ipcRenderer.on('shell:project-close-request', async (_event, payload = {}) => {
  let result;
  try {
    result = projectCloseHandler
      ? await projectCloseHandler(payload)
      : { handled: false, dirty: false };
  } catch (error) {
    result = {
      handled: true,
      dirty: true,
      ok: false,
      message: error?.message || String(error),
    };
  }
  ipcRenderer.send('shell:project-close-response', {
    requestId: String(payload.requestId || ''),
    result: result && typeof result === 'object' ? result : {},
  });
});

contextBridge.exposeInMainWorld('cooParticlesShell', {
  isElectron: true,
  closeWindow: () => ipcRenderer.invoke('shell:close-window'),
  notifyLegacyReturn: (type) => ipcRenderer.invoke('shell:legacy-return', String(type || '')),
  getBackendInfo: () => ipcRenderer.invoke('shell:getBackendInfo'),
  getWindowChrome: () => ipcRenderer.invoke('shell:getWindowChrome'),
  getWindowState: () => ipcRenderer.invoke('shell:getWindowState'),
  runWindowCommand: (command) => ipcRenderer.invoke('shell:window-command', command),
  onWindowState: (handler) => {
    if (typeof handler !== 'function') return () => {};
    const listener = (_event, state) => handler(state);
    ipcRenderer.on('shell:window-state', listener);
    return () => ipcRenderer.removeListener('shell:window-state', listener);
  },
  getMenuModel: () => ipcRenderer.invoke('shell:getMenuModel'),
  runMenuCommand: (id) => ipcRenderer.invoke('shell:runMenuCommand', id),
  setTitleBarTheme: (theme) => ipcRenderer.invoke('shell:setTitleBarTheme', theme || {}),
  onMenuModel: (handler) => {
    if (typeof handler !== 'function') {
      return () => {};
    }
    const listener = (_event, model) => handler(model);
    ipcRenderer.on('shell:menu-model', listener);
    return () => ipcRenderer.removeListener('shell:menu-model', listener);
  },
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  openProjectFile: (options) => ipcRenderer.invoke('shell:openProjectFile', options || {}),
  takeAssociatedProjects: () => ipcRenderer.invoke('shell:takeAssociatedProjects'),
  onAssociatedProjects: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('shell:associatedProjects', listener);
    return () => ipcRenderer.removeListener('shell:associatedProjects', listener);
  },
  listParticleWorkspace: () => ipcRenderer.invoke('shell:listParticleWorkspace'),
  chooseParticleWorkspace: () => ipcRenderer.invoke('shell:chooseParticleWorkspace'),
  saveWorkspaceMinecraftTarget: (root) => ipcRenderer.invoke('shell:saveWorkspaceMinecraftTarget', root),
  chooseWorkspaceMinecraftClient: (root) => ipcRenderer.invoke('shell:chooseWorkspaceMinecraftClient', root),
  restoreWorkspaceBuiltinMinecraftResources: (root) => ipcRenderer.invoke('shell:restoreWorkspaceBuiltinMinecraftResources', root),
  listWorkspaceMinecraftResources: (root) => ipcRenderer.invoke('shell:listWorkspaceMinecraftResources', root),
  readWorkspaceMinecraftResource: (payload) => ipcRenderer.invoke('shell:readWorkspaceMinecraftResource', payload),
  chooseParticleModule: () => ipcRenderer.invoke('shell:chooseParticleModule'),
  bindParticleModule: (payload) => ipcRenderer.invoke('shell:bindParticleModule', payload),
  createParticleWorkspacePackage: (payload) => ipcRenderer.invoke('shell:createParticleWorkspacePackage', payload),
  createParticleWorkspaceProject: (payload) => ipcRenderer.invoke('shell:createParticleWorkspaceProject', payload),
  changeParticleWorkspaceProject: (payload) => ipcRenderer.invoke('shell:changeParticleWorkspaceProject', payload),
  getWorkspaceExportTarget: (filePath) => ipcRenderer.invoke('shell:getWorkspaceExportTarget', filePath),
  exportWorkspaceKotlin: (filePath, text, options) => ipcRenderer.invoke('shell:exportWorkspaceKotlin', filePath, text, options),
  confirmWorkspaceOverwrite: (filePath) => ipcRenderer.invoke('shell:confirmWorkspaceOverwrite', filePath),
  chooseProjectFile: (options) => ipcRenderer.invoke('shell:chooseProjectFile', options || {}),
  readTextFile: (filePath, options) => ipcRenderer.invoke('shell:readTextFile', filePath, options || {}),
  saveProjectFile: (payload) => ipcRenderer.invoke('shell:saveProjectFile', payload || {}),
  autoSaveProjectFile: (payload) => ipcRenderer.invoke('shell:autoSaveProjectFile', payload || {}),
  saveTextFile: (payload) => ipcRenderer.invoke('shell:saveTextFile', payload || {}),
  listProjectPresetFolders: (payload) => ipcRenderer.invoke('shell:listProjectPresetFolders', payload || {}),
  createProjectPresetFolder: (payload) => ipcRenderer.invoke('shell:createProjectPresetFolder', payload || {}),
  deleteProjectPresetFolder: (payload) => ipcRenderer.invoke('shell:deleteProjectPresetFolder', payload || {}),
  listProjectPresets: (payload) => ipcRenderer.invoke('shell:listProjectPresets', payload || {}),
  readProjectPreset: (payload) => ipcRenderer.invoke('shell:readProjectPreset', payload || {}),
  writeProjectPreset: (payload) => ipcRenderer.invoke('shell:writeProjectPreset', payload || {}),
  moveProjectPreset: (payload) => ipcRenderer.invoke('shell:moveProjectPreset', payload || {}),
  deleteProjectPreset: (payload) => ipcRenderer.invoke('shell:deleteProjectPreset', payload || {}),
  readPreferences: (key) => ipcRenderer.invoke('shell:readPreferences', key),
  writePreferences: (key, value) => ipcRenderer.invoke('shell:writePreferences', key, value),
  getRecentProjects: () => ipcRenderer.invoke('shell:getRecentProjects'),
  revealInFolder: (filePath) => ipcRenderer.invoke('shell:revealInFolder', filePath),
  onCommand: (handler) => {
    if (typeof handler !== 'function') {
      return () => {};
    }
    const listener = (_event, payload) => handler(payload);
    ipcRenderer.on('shell:command', listener);
    return () => ipcRenderer.removeListener('shell:command', listener);
  },
  onProjectCloseRequest: (handler) => {
    if (typeof handler !== 'function') {
      return () => {};
    }
    projectCloseHandler = handler;
    return () => {
      if (projectCloseHandler === handler) projectCloseHandler = null;
    };
  },
  onBackendExit: (handler) => {
    if (typeof handler !== 'function') {
      return () => {};
    }
    const listener = (_event, payload) => handler(payload);
    ipcRenderer.on('shell:backend-exit', listener);
    return () => ipcRenderer.removeListener('shell:backend-exit', listener);
  },
  onLegacyReturn: (handler) => {
    if (typeof handler !== 'function') {
      return () => {};
    }
    const listener = (_event, payload) => handler(payload);
    ipcRenderer.on('shell:legacy-return', listener);
    return () => ipcRenderer.removeListener('shell:legacy-return', listener);
  },
});
