import { DockingWorkspace as WorkspaceLayout } from './docking-workspace.ts';

const root = document.querySelector('#app');
const composition = !!document.querySelector('#compositionInspector');
const shader = document.body.dataset.editorKind === 'shader';
const nestedPoints = document.body.classList.contains('composition-no-kotlin');
const editor = composition ? 'composition' : shader ? 'shader' : nestedPoints ? 'composition-pointsbuilder' : 'pointsbuilder';
const selectors = composition
  ? ['#pageEditor > .panel.left', '#viewerWrap', '#compositionInspector']
  : ['.layout > .panel.left', '.layout > .viewer', '.layout > .panel.right'];
const titles = composition ? ['对象', '3D 视口', '属性'] : shader ? ['模型与管线', '3D 视口', '编辑器与导出'] : ['对象', '3D 视口', '编辑区'];
const toolbar = root?.querySelector('.topbar-right');
if (root && toolbar) {
  const legacyCompositionPanels = composition ? root.querySelectorAll('#cardsRoot, #projectSection') : [];
  const workspace = new WorkspaceLayout({
    root, editor, toolbar,
    panels: composition ? [
      { id: 'objects', title: '对象', selector: selectors[0] },
      { id: 'preview', title: '3D 视口', selector: selectors[1] },
      { id: 'inspector', title: '卡片设置', selector: '#cardsRoot' },
      { id: 'project', title: '项目设置', selector: '#projectSection', group: 'inspector' },
    ] : ['objects', 'preview', 'inspector'].map((id, index) => ({
      id, title: titles[index], selector: selectors[index],
      header: composition ? ['.composition-tree-heading', '.preview-title-row', '.wl-window-header'][index] : undefined
    })),
  });
  if (composition && workspace.api) {
    for (const panel of legacyCompositionPanels) panel.removeAttribute('aria-hidden');
  }
  window.addEventListener('pagehide', event => { if (!event.persisted) workspace.destroy(); }, { once: true });
}
