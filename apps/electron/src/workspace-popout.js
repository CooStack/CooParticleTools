function isWorkspacePopoutUrl(rawUrl, appUrl) {
  try {
    const target = new URL(rawUrl);
    const base = new URL(appUrl);
    const expected = new URL('workspace-popout.html', base);
    return target.origin === expected.origin
      && target.pathname === expected.pathname
      && !target.search && !target.hash;
  } catch {
    return false;
  }
}

function workspacePopoutOptions(parent, backgroundColor, features = '') {
  const values = new URLSearchParams(features.replaceAll(',', '&'));
  const bounds = {};
  for (const [feature, option] of [['left', 'x'], ['top', 'y'], ['width', 'width'], ['height', 'height']]) {
    const raw = values.get(feature);
    const value = Number(raw);
    if (raw !== null && raw.trim() && Number.isFinite(value)) bounds[option] = Math.round(value);
  }
  if (!Number.isFinite(bounds.x) || !Number.isFinite(bounds.y)) {
    delete bounds.x;
    delete bounds.y;
  }
  for (const size of ['width', 'height']) {
    if (bounds[size] <= 0) delete bounds[size];
  }
  return {
    action: 'allow',
    overrideBrowserWindowOptions: {
      parent,
      ...bounds,
      useContentSize: true,
      frame: true,
      titleBarStyle: 'default',
      titleBarOverlay: false,
      autoHideMenuBar: true,
      backgroundColor,
      minWidth: 280,
      minHeight: 220,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        preload: undefined,
      },
    },
  };
}

function restoreWorkspacePopoutBounds(child, options) {
  const bounds = options || {};
  child.once('ready-to-show', () => {
    setImmediate(() => {
      if (child.isDestroyed()) return;
      if (Number.isFinite(bounds.x) && Number.isFinite(bounds.y)) child.setPosition(bounds.x, bounds.y);
      // Apply content size after Windows has assigned the target monitor's DPI.
      if (bounds.width > 0 && bounds.height > 0) {
        child.setContentSize(bounds.width, bounds.height);
        setImmediate(() => {
          if (child.isDestroyed()) return;
          const { width, height } = child.getContentBounds();
          if (width !== bounds.width || height !== bounds.height) {
            const frame = child.getBounds();
            child.setBounds({
              width: frame.width + bounds.width - width,
              height: frame.height + bounds.height - height,
            });
          }
        });
      }
    });
  });
}

module.exports = { isWorkspacePopoutUrl, workspacePopoutOptions, restoreWorkspacePopoutBounds };
