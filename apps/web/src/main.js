import { createApp } from 'vue';
import App from './App.vue';
import router from './router/index.js';
import { installElectronShellBridge } from './services/shell/electron-shell.js';
import { applyAppTheme, hydrateAppTheme, watchAppTheme } from './modules/theme/app-theme.js';
import { hydratePreviewColors } from './modules/theme/preview-colors.js';
import { hydrateMotion, installMotion } from './modules/theme/motion.ts';
import { installCaretMotion } from './modules/controls/caret-motion.ts';
import {
  applyGlassSurface,
  hydrateGlassSurface,
  watchGlassSurface
} from './modules/theme/glass-surface.js';
import { installShellCustomSelects } from './modules/theme/custom-select.js';
import { hydrateAutoSaveIntervals, hydrateCurrentBackupEnabled } from './modules/preferences/auto-save.js';
import { hydrateDockingWorkspaces } from './modules/workspace/docking-persistence.ts';
import './assets/styles/base.css';
import './assets/styles/theme.css';
import './assets/styles/layout.css';

// Apply the cached theme synchronously so the shell never flashes the default,
// then reconcile with the durable copy from the desktop shell. The reconcile has
// to happen because the renderer's origin changes every launch (random backend
// port), which empties localStorage.
installMotion();
installCaretMotion(document);
applyAppTheme();
watchAppTheme(applyAppTheme);
const appThemeReady = hydrateAppTheme();
void hydrateCurrentBackupEnabled();
void hydrateAutoSaveIntervals();

// Same two steps for the acrylic material's blur and opacity. The watcher also
// carries changes made inside a builder iframe
// through to the durable store — the iframes have no Electron bridge of their
// own, so the shell is what makes those survive a restart.
applyGlassSurface();
void hydrateGlassSurface();
watchGlassSurface();

installElectronShellBridge(router);

async function mountApp() {
  await Promise.all([appThemeReady, hydrateMotion(), hydratePreviewColors(), hydrateDockingWorkspaces()]);
  createApp(App).use(router).mount('#app');
  // The observer keeps newly-rendered tab/editor fields in the same theme.
  installShellCustomSelects();
}

void mountApp();
