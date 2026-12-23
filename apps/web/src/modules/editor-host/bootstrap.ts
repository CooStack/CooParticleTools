import { createApp, type Component } from 'vue';
import { editorDocuments } from './documents';
import { hydrateDockingWorkspaces } from '../workspace/docking-persistence.ts';
import { applyAppTheme, watchAppTheme } from '../theme/editor/app-theme.ts';
import { installMotion } from '../theme/motion.ts';
import { installCaretMotion } from '../controls/caret-motion.ts';

const components = import.meta.glob<{ default: Component }>('../../pages/**/*.vue');
const entries = import.meta.glob([
  '../**/*.entry.ts',
  '../workspace/editor-workspace.ts',
  './navigation.ts'
]);

async function mountEditorDocument(): Promise<void> {
  const key = document.body.dataset.editorDocument || '';
  const definition = editorDocuments[key];
  if (!definition) throw new Error(`Unknown editor document: ${key}`);
  const stopMotion = installMotion();
  await hydrateDockingWorkspaces();
  const loadComponent = components[`../../pages/${definition.component}.vue`];
  const loadRuntime = definition.entry ? entries[`../${definition.entry}.ts`] : undefined;
  if (!loadComponent || (definition.entry && !loadRuntime)) throw new Error(`Missing editor entry: ${key}`);

  const previousStyles = new Set(document.head.querySelectorAll('style, link[rel="stylesheet"]'));
  const firstStyle = document.head.querySelector('style, link[rel="stylesheet"]');
  const { default: component } = await loadComponent();
  if (definition.componentStylesFirst && firstStyle) {
    for (const style of document.head.querySelectorAll('style, link[rel="stylesheet"]')) {
      if (!previousStyles.has(style)) document.head.insertBefore(style, firstStyle);
    }
  }
  const app = createApp(component, definition.props || {});
  const stopCaret = installCaretMotion(document);
  const instance = app.mount(document.body) as { ready?: Promise<void> };
  // Editors with a compatibility runtime already subscribe to theme updates.
  const stopThemeWatch = definition.body['data-theme'] && !loadRuntime
    ? watchAppTheme(applyAppTheme)
    : undefined;
  try {
    // Async Vue integrations expose readiness instead of retaining entry shims.
    await instance?.ready;
    if (definition.router) await entries['./navigation.ts']();
    if (loadRuntime) {
      const runtime = await loadRuntime() as { ready?: Promise<void> } | undefined;
      await runtime?.ready;
    }
    if (definition.workspace) await entries['../workspace/editor-workspace.ts']();
  } catch (error) {
    stopCaret();
    stopMotion();
    app.unmount();
    stopThemeWatch?.();
    throw error;
  }
  window.addEventListener('pagehide', event => {
    if (!event.persisted) {
      stopCaret();
      stopMotion();
      stopThemeWatch?.();
      app.unmount();
    }
  });
  document.documentElement.dataset.editorReady = 'true';
  if (window.parent !== window) {
    window.parent.postMessage({ type: 'coo-editor-ready' }, window.location.origin);
  }
}

void mountEditorDocument().catch(error => {
  console.error('Editor initialization failed:', error);
  document.documentElement.dataset.editorReady = 'error';
});
