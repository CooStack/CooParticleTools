import { DockingWorkspace as WorkspaceLayout } from './docking-workspace.ts';
import type { DockviewApi } from 'dockview-core';

const root = document.querySelector<HTMLElement>('#app');
const composition = !!document.querySelector('#compositionInspector');
const compactComposition = composition && (root?.clientWidth || window.innerWidth) < 760;
const shader = document.body.dataset.editorKind === 'shader';
const nestedPoints = document.body.classList.contains('composition-no-kotlin');
const editor = composition ? (compactComposition ? 'composition-compact' : 'composition') : shader ? 'shader' : nestedPoints ? 'composition-pointsbuilder' : 'pointsbuilder';
const selectors = composition
  ? ['#pageEditor > .panel.left', '#viewerWrap', '#compositionInspector']
  : ['.layout > .panel.left', '.layout > .viewer', '.layout > .panel.right'];
const titles = shader ? ['模型与管线', '3D 视口', '编辑器与导出'] : ['对象', '3D 视口', '编辑区'];
const compositionPanels = [
  { id: 'objects', title: '构建列表', selector: selectors[0] },
  { id: 'preview', title: '3D 视口', selector: selectors[1] },
  { id: 'inspector', title: '属性', selector: '#cardsRoot' },
  { id: 'project', title: '项目设置', selector: '#projectSection', group: 'inspector' },
  { id: 'behavior', title: '根组合行为', selector: '#compositionBehaviorSection', group: 'inspector', addToSavedLayout: true },
] as const;

function layoutComposition(api: DockviewApi, host: HTMLElement) {
  const add = (id: typeof compositionPanels[number]['id'], options?: Pick<Parameters<DockviewApi['addPanel']>[0], 'position' | 'inactive' | 'initialWidth' | 'initialHeight'>) =>
    api.addPanel({ id, component: id, title: compositionPanels.find(panel => panel.id === id)!.title, ...options });
  add('preview');
  if (compactComposition) {
    add('objects', { position: { referencePanel: 'preview', direction: 'below' } });
    api.getPanel('preview')?.api.setSize({ height: Math.round(host.clientHeight * 0.45) });
    add('inspector', { position: { referencePanel: 'objects', direction: 'within' }, inactive: true });
  } else {
    const treeWidth = Math.min(260, Math.round(host.clientWidth * 0.21));
    const inspectorWidth = Math.min(410, Math.round(host.clientWidth * 0.34));
    add('objects', { position: { referencePanel: 'preview', direction: 'left' }, initialWidth: treeWidth });
    add('inspector', { position: { referencePanel: 'preview', direction: 'right' }, initialWidth: inspectorWidth });
    api.getPanel('objects')?.api.setSize({ width: treeWidth });
    api.getPanel('inspector')?.api.setSize({ width: inspectorWidth });
  }
  add('project', { position: { referencePanel: 'inspector', direction: 'within' }, inactive: true });
  add('behavior', { position: { referencePanel: 'inspector', direction: 'within' }, inactive: true });
}

const toolbar = root?.querySelector('.topbar-right');
if (root && toolbar) {
  const workspace = new WorkspaceLayout({
    root, editor, resetHost: document.querySelector('#settingsModal .modal-body'),
    defaultLayout: composition ? layoutComposition : null,
    panels: composition ? [...compositionPanels] : ['objects', 'preview', 'inspector'].map((id, index) => ({
      id, title: titles[index], selector: selectors[index]
    }))
  });
  if (composition && workspace.api) {
    const { api } = workspace;
    const inspectorTabs = {
      inspector: '#btnCardEditorTab', project: '#btnProjectEditorTab', behavior: '#btnCompositionBehaviorTab'
    } as const;
    for (const { id, title, selector } of compositionPanels) {
      api.getPanel(id)?.api.setTitle(title);
      if (!(id in inspectorTabs)) continue;
      const panel = root.querySelector(selector);
      panel?.removeAttribute('aria-hidden');
      panel?.removeAttribute('aria-labelledby');
      panel?.setAttribute('aria-label', title);
    }
    const syncInspector = (panel: typeof api.activePanel) => {
      const tabId = panel && inspectorTabs[panel.id as keyof typeof inspectorTabs];
      const tab = tabId && root.querySelector<HTMLButtonElement>(tabId);
      if (tab && tab.getAttribute('aria-selected') !== 'true') tab.click();
    };
    syncInspector(api.activePanel);
    const subscription = api.onDidActivePanelChange(syncInspector);
    const revealInspector = (event: Event) => {
      const view = (event as CustomEvent).detail;
      const panel = api.getPanel(view === 'cards' ? 'inspector' : view);
      if (panel && !panel.api.isVisible) panel.api.setActive();
    };
    window.addEventListener('coo-composition-inspector', revealInspector);
    window.addEventListener('pagehide', event => {
      if (event.persisted) return;
      window.removeEventListener('coo-composition-inspector', revealInspector);
      subscription.dispose();
    });
  }
  window.addEventListener('pagehide', event => { if (!event.persisted) workspace.destroy(); }, { once: true });
}
