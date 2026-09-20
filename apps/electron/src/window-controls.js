'use strict';

function readWindowState(window) {
  if (!window || window.isDestroyed()) return { maximized: false, fullScreen: false };
  return { maximized: window.isMaximized(), fullScreen: window.isFullScreen() };
}

function runWindowCommand(window, command) {
  if (!window || window.isDestroyed()) return { ok: false };
  switch (command) {
    case 'minimize':
      window.minimize();
      break;
    case 'toggle-maximize':
      if (window.isFullScreen()) window.setFullScreen(false);
      else if (window.isMaximized()) window.unmaximize();
      else window.maximize();
      break;
    case 'close':
      // Use close(), never destroy(): the existing unsaved-project guard owns exit.
      window.close();
      break;
    default:
      return { ok: false };
  }
  return { ok: true, ...readWindowState(window) };
}

function installWindowStateEvents(window) {
  const events = ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen', 'restore'];
  const publish = () => {
    if (!window.isDestroyed() && !window.webContents.isDestroyed()) {
      window.webContents.send('shell:window-state', readWindowState(window));
    }
  };
  for (const event of events) window.on(event, publish);
  window.once('closed', () => {
    for (const event of events) window.removeListener(event, publish);
  });
}

module.exports = { readWindowState, runWindowCommand, installWindowStateEvents };
