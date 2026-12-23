import { createDockview, type DockviewApi, type DockviewGroupPanel, type DockviewIDisposable,
  type IDockviewGroupPanel, type IDockviewPanel, type SerializedDockview } from 'dockview-core';
import { installCustomSelects, refreshCustomSelects } from '../controls/custom-select.ts';
import { installCaretMotion } from '../controls/caret-motion.ts';
import { iconUrl } from '../controls/icon.ts';
import { installDockingMotion } from './docking-motion.ts';
import { dockingStorageKey, getWorkspaceShell, migrateEmitterDockingLayout, persistDockingLayout } from './docking-persistence.ts';
import 'dockview-core/dist/styles/dockview.css';
import './docking-workspace.css';
import './editor-islands.css';

interface PanelDescriptor {
  id: string;
  title: string;
  selector: string;
  group?: string;
  addToSavedLayout?: boolean;
}

export interface DockingWorkspaceOptions {
  root: HTMLElement;
  editor: string;
  panels: readonly PanelDescriptor[];
  resetHost?: HTMLElement | null;
  source?: HTMLElement | null;
  defaultLayout?: ((api: DockviewApi, host: HTMLElement) => void) | null;
}

type PopoutPosition = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>;
type SavedPopout = { id: string; position: PopoutPosition };
type DockItem = IDockviewPanel | DockviewGroupPanel;

/** Dock geometry is independent of project data and keeps live editor nodes intact. */
export class DockingWorkspace {
  declare readonly root: HTMLElement;
  declare readonly editor: string;
  declare readonly entries: (PanelDescriptor & { node: HTMLElement; marker: Comment })[];
  declare readonly popouts: Map<Window, () => void>;
  declare readonly key: string;
  declare readonly host: HTMLDivElement;
  declare readonly source: HTMLElement | null;
  declare readonly api: DockviewApi;
  declare readonly floatingPointerDown: (event: PointerEvent) => void;
  declare readonly dockSubscriptions: DockviewIDisposable[];
  declare readonly reset: () => void;
  declare readonly beforeUnload: () => void;
  declare readonly subscription: DockviewIDisposable;
  declare readonly flushSave: () => void;
  declare readonly resize: ResizeObserver;
  declare readonly visibility: MutationObserver;
  declare readonly button?: HTMLButtonElement;
  declare readonly restoreReady: Promise<void>;
  declare leaving: boolean;
  declare restoring: boolean;
  declare disposed?: boolean;
  declare openingPopout?: boolean;
  declare saveTimer: ReturnType<typeof setTimeout> | null;
  declare layoutFrame: number;
  declare finishFloatingDrag?: (() => void) | null;
  declare finishDrag?: (() => void) | null;

  constructor({ root, editor, panels, resetHost = null, source = null, defaultLayout = null }: DockingWorkspaceOptions) {
    this.root = root;
    this.editor = editor;
    this.entries = [];
    this.popouts = new Map();
    this.key = dockingStorageKey(editor);
    this.host = document.createElement('div');
    this.host.className = 'coo-docking-workspace';
    this.source = source || root.querySelector('.generator-workspace, #pageEditor, .layout');
    for (const descriptor of panels) {
      const node = root.querySelector<HTMLElement>(descriptor.selector);
      if (!node) continue;
      const marker = document.createComment(`dock:${descriptor.id}`);
      node.before(marker);
      this.entries.push({ ...descriptor, node, marker });
      node.classList.add('coo-docked-content');
    }
    if (!this.source || this.entries.length !== panels.length) return;
    this.source.after(this.host);
    this.source.classList.add('coo-dock-source');
    this.root.classList.add('coo-dock-enabled', 'coo-editor-islands');
    this.api = createDockview(this.host, {
      theme: { name: 'coo', className: 'coo-dock-theme', gap: 8 },
      defaultRenderer: 'always',
      popoutUrl: `${import.meta.env.BASE_URL}workspace-popout.html`,
      createRightHeaderActionComponent: () => {
        const element = document.createElement('div');
        element.className = 'coo-dock-actions';
        const button = (label: string, icon: string, action: () => void) => {
          const node = document.createElement('button');
          node.type = 'button';
          node.className = 'coo-dock-action';
          node.style.setProperty('--dock-icon', `url("${iconUrl(icon)}")`);
          node.title = label;
          node.setAttribute('aria-label', label);
          node.addEventListener('click', action);
          element.append(node);
          return node;
        };
        let group: IDockviewGroupPanel;
        const floating = button('浮动面板', 'coo-popout', () => {
          if (group.activePanel) void this.openPopout(group.activePanel);
        });
        floating.title = '浮动面板（独立窗口）';
        const dock = button('停靠回主窗口', 'coo-dock', () => {
          const location = group.api.location;
          if (location.type === 'popout') location.getWindow()?.close();
        });
        let subscription: DockviewIDisposable;
        return { element, init(params) {
          group = params.group;
          const update = () => {
            const external = group.api.location.type === 'popout';
            floating.hidden = external;
            dock.hidden = !external;
          };
          subscription = group.api.onDidLocationChange(update);
          update();
        }, dispose() { subscription?.dispose(); } };
      },
      createComponent: ({ id }) => {
        const entry = this.entries.find(item => item.id === id);
        if (!entry) throw new Error(`Unknown workspace panel: ${id}`);
        const element = document.createElement('div');
        element.className = 'coo-dock-content';
        if (editor === 'generator') {
          element.classList.add(id === 'preview' ? 'generator-preview' : id === 'objects' || id.startsWith('left-') ? 'generator-left' : 'generator-right');
          for (const attribute of root.attributes) {
            if (attribute.name.startsWith('data-v-')) element.setAttribute(attribute.name, attribute.value);
          }
        }
        element.append(entry.node);
        return { element, init() {}, dispose() { entry.marker.after(entry.node); } };
      },
    });
    this.api.layout(this.host.clientWidth, this.host.clientHeight);
    this.floatingPointerDown = event => {
      const sash = (event.target as Element).closest('.dv-sash');
      if (sash && event.button === 0) {
        // Dockview handles the resize on pointerdown; suppress Chromium's
        // simultaneous text selection/native drag without stopping that event.
        event.preventDefault();
        sash.setPointerCapture(event.pointerId);
        return;
      }
      this.startFloatingDrag(event);
    };
    this.host.addEventListener('pointerdown', this.floatingPointerDown, true);
    this.dockSubscriptions = [
      this.api.onWillDragPanel(event => this.startDrag(event.nativeEvent, event.panel)),
      this.api.onWillDragGroup(event => this.startDrag(event.nativeEvent, event.group)),
      this.api.onWillShowOverlay(event => {
        const doc = (event.nativeEvent.target as Element).ownerDocument;
        const labels = { left: '停靠到左侧', right: '停靠到右侧', top: '停靠到上方', bottom: '停靠到下方', center: '合并为标签' };
        queueMicrotask(() => {
          for (const anchor of doc.querySelectorAll<HTMLElement>('.dv-drop-target-anchor, .dv-drop-target-selection')) {
            anchor.dataset.dockKind = event.kind;
            anchor.dataset.dockPosition = event.position;
            anchor.dataset.dockLabel = labels[event.position] || '';
          }
        });
      }),
    ];
    const appendPanel = (descriptor: PanelDescriptor) => {
      this.api.addPanel({ id: descriptor.id, component: descriptor.id, title: descriptor.title,
        position: { referencePanel: descriptor.group || 'inspector', direction: 'within' }, inactive: true });
    };
    this.reset = () => {
      const managedWidth = this.root.hasAttribute('data-managed-workspace') ? this.host.clientWidth : 0;
      const objectsWidth = managedWidth ? Math.min(300, Math.round(managedWidth * 0.24)) : 300;
      const inspectorWidth = managedWidth ? Math.min(440, Math.round(managedWidth * 0.4)) : 440;
      this.api.clear();
      if (defaultLayout) {
        defaultLayout(this.api, this.host);
        this.scheduleLayout();
        return;
      }
      this.api.addPanel({ id: 'preview', component: 'preview', title: panels[1].title });
      this.api.addPanel({ id: 'objects', component: 'objects', title: panels[0].title,
        position: { referencePanel: 'preview', direction: 'left' }, initialWidth: objectsWidth });
      this.api.addPanel({ id: 'inspector', component: 'inspector', title: panels[2].title,
        position: { referencePanel: 'preview', direction: 'right' }, initialWidth: inspectorWidth });
      this.api.getPanel('objects')!.api.setSize({ width: objectsWidth });
      this.api.getPanel('inspector')!.api.setSize({ width: inspectorWidth });
      for (const descriptor of panels.slice(3)) appendPanel(descriptor);
      this.api.getPanel('left-emitters')?.api.setActive();
      this.api.getPanel('emitter-emission')?.api.setActive();
      this.scheduleLayout();
    };
    const restorePopouts: SavedPopout[] = [];
    this.leaving = false;
    this.beforeUnload = () => {
      if (this.leaving || this.disposed) return;
      this.persist();
      this.leaving = true;
      clearTimeout(this.saveTimer!);
    };
    // Snapshot before Dockview closes children and returns their panels to the grid.
    window.addEventListener('beforeunload', this.beforeUnload, { capture: true });
    try {
      let saved: SerializedDockview | null = JSON.parse(localStorage.getItem(this.key) || 'null');
      if (saved && editor === 'generator') saved = migrateEmitterDockingLayout(saved);
      const missing = panels.filter(item => !saved?.panels?.[item.id]);
      if (!saved || missing.some(item => !item.addToSavedLayout) || Object.keys(saved.panels).length + missing.length !== panels.length) this.reset();
      else {
        // Browsers retain the in-page fallback; desktop restores native windows.
        for (const popout of saved.popoutGroups || []) {
          const position = popout.position || { left: window.screenX + 60, top: window.screenY + 60, width: 440, height: 560 };
          (saved.floatingGroups ||= []).push({ data: popout.data, position: {
            ...position, left: position.left - window.screenX, top: position.top - window.screenY,
          } });
          if (getWorkspaceShell()) restorePopouts.push({ id: popout.data.id, position });
        }
        saved.popoutGroups = [];
        this.api.fromJSON(saved);
        for (const descriptor of missing) appendPanel(descriptor);
      }
    } catch { this.reset(); }
    this.restoring = restorePopouts.length > 0;
    this.dockSubscriptions.push(installDockingMotion(this.api));
    this.subscription = this.api.onDidLayoutChange(() => {
      if (this.restoring || this.leaving || this.disposed) return;
      clearTimeout(this.saveTimer!);
      this.saveTimer = setTimeout(() => {
        this.saveTimer = null;
        this.persist();
        window.dispatchEvent(new Event('coo-workspace-resize'));
      }, 100);
    });
    this.flushSave = () => {
      if (!this.saveTimer) return;
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
      this.persist();
    };
    window.addEventListener('pagehide', this.flushSave);
    this.resize = new ResizeObserver(() => this.scheduleLayout());
    this.resize.observe(this.host);
    const panelSource = this.source;
    this.visibility = new MutationObserver(() => {
      this.host.hidden = panelSource.classList.contains('hidden') || panelSource.style.display === 'none' || !panelSource.isConnected;
      if (!this.host.hidden) this.scheduleLayout();
    });
    this.visibility.observe(this.source, { attributes: true, attributeFilter: ['class', 'style'] });
    if (resetHost) {
      this.button = document.createElement('button');
      this.button.type = 'button';
      this.button.className = 'btn small';
      this.button.textContent = '重置工作区布局';
      this.button.addEventListener('click', () => this.requestReset());
      resetHost.append(this.button);
    }
    this.restoreReady = this.restorePopouts(restorePopouts);
  }
  requestReset() {
    if (!this.api || !window.confirm('恢复默认面板布局？当前自定义布局将被替换，项目内容和参数会保留。')) return false;
    this.reset();
    return true;
  }
  persist() {
    if (this.restoring || this.leaving || this.disposed) return;
    void persistDockingLayout(this.key, this.api.toJSON()).catch(error => {
      console.warn('Workspace layout persistence failed:', error);
    });
  }
  async restorePopouts(groups: SavedPopout[]) {
    try {
      for (const { id, position } of groups) {
        if (this.disposed || this.leaving) break;
        const group = this.api.groups.find(group => group.id === id);
        if (!group) continue;
        await this.openPopout(group, {
          ...position, left: position.left - window.screenX, top: position.top - window.screenY,
        });
      }
    } finally {
      this.restoring = false;
      if (groups.length && !this.disposed && !this.leaving) this.persist();
    }
  }
  startFloatingDrag(event: PointerEvent) {
    const target = event.target as Element;
    if (event.button !== 0 || event.shiftKey || target.closest('button, input, select, .view-switch')) return;
    const header = target.closest('.dv-tabs-and-actions-container');
    if (!header) return;
    const element = header.closest('.dv-groupview');
    const group = this.api.groups.find(group => group.element === element);
    if (group?.api.location.type !== 'floating') return;
    this.finishFloatingDrag?.();
    const view = header.ownerDocument.defaultView!;
    const box = group.element.getBoundingClientRect();
    const start = { x: event.clientX, y: event.clientY };
    const cleanup = () => {
      view.removeEventListener('pointerup', end);
      view.removeEventListener('pointercancel', cleanup);
      view.removeEventListener('blur', cleanup);
      view.removeEventListener('keydown', keydown, true);
      header.removeEventListener('lostpointercapture', cleanup);
      if (header.hasPointerCapture?.(event.pointerId)) header.releasePointerCapture(event.pointerId);
      this.finishFloatingDrag = null;
    };
    const keydown = (event: KeyboardEvent) => { if (event.key === 'Escape') cleanup(); };
    const end = (event: PointerEvent) => {
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      cleanup();
      if (Math.hypot(dx, dy) < 4 || group.api.location.type !== 'floating') return;
      const left = box.left + dx;
      const top = box.top + dy;
      if (left < 0 || top < 0 || left + box.width > view.innerWidth || top + box.height > view.innerHeight) {
        void this.openPopout(group, { left, top, width: box.width, height: box.height });
      }
    };
    view.addEventListener('pointerup', end);
    view.addEventListener('pointercancel', cleanup);
    view.addEventListener('blur', cleanup);
    view.addEventListener('keydown', keydown, true);
    header.addEventListener('lostpointercapture', cleanup);
    header.setPointerCapture?.(event.pointerId);
    this.finishFloatingDrag = cleanup;
  }
  async openPopout(panel: DockItem, position?: PopoutPosition) {
    if (this.disposed || this.openingPopout || panel.api.location.type === 'popout') return;
    this.openingPopout = true;
    const box = ('group' in panel && panel.group?.element.getBoundingClientRect()) || this.host.getBoundingClientRect();
    let external: Window | undefined;
    try {
      const opened = await this.api.addPopoutGroup(panel, {
        position: { left: box.left, top: box.top, width: Math.max(360, box.width), height: Math.max(300, box.height), ...position },
        onDidOpen: event => { external = event.window; },
        onWillClose: event => {
          this.popouts.get(event.window)?.();
          this.popouts.delete(event.window);
          if (!this.disposed) this.scheduleLayout();
        },
      });
      if (opened && external && !this.disposed) this.preparePopout(external, panel);
      else if (!opened) {
        this.root.dispatchEvent(new CustomEvent('coo-workspace-popout-blocked', { bubbles: true }));
        window.alert('无法打开独立窗口，请允许此站点弹出窗口后重试。');
      }
    } finally { this.openingPopout = false; }
  }
  preparePopout(external: Window, panel: DockItem) {
    const doc = external.document;
    const shell = this.root.cloneNode(false) as HTMLElement;
    shell.removeAttribute('id');
    shell.classList.add('coo-dock-popout-root');
    const container = doc.querySelector('.dv-popout-window')!;
    container.classList.add('coo-dock-theme', 'coo-docking-workspace');
    doc.body.append(shell);
    shell.append(container);
    const syncTheme = () => {
      for (const source of [document.documentElement, document.body]) {
        const target = source === document.body ? doc.body : doc.documentElement;
        target.className = source.className;
        for (const attr of [...target.attributes]) {
          if (attr.name.startsWith('data-') && !source.hasAttribute(attr.name)) target.removeAttribute(attr.name);
        }
        for (const attr of source.attributes) {
          if (attr.name.startsWith('data-')) target.setAttribute(attr.name, attr.value);
        }
      }
      for (const attr of this.root.attributes) {
        if (attr.name.startsWith('data-')) shell.setAttribute(attr.name, attr.value);
      }
      const style = getComputedStyle(this.root);
      for (const key of style) {
        if (key.startsWith('--')) shell.style.setProperty(key, style.getPropertyValue(key));
      }
      doc.title = `${('title' in panel && panel.title) || panel.id} - CooParticlesAPI Tools`;
    };
    syncTheme();
    const stopCaret = installCaretMotion(doc);
    const theme = new MutationObserver(syncTheme);
    for (const target of [document.documentElement, document.body, this.root]) theme.observe(target, { attributes: true });
    const controls = new MutationObserver(() => {
      installCustomSelects(shell);
      refreshCustomSelects(shell);
    });
    controls.observe(shell, { childList: true, subtree: true });
    installCustomSelects(shell);
    const resize = () => window.dispatchEvent(new Event('coo-workspace-resize'));
    external.addEventListener('resize', resize);
    this.popouts.set(external, () => {
      stopCaret();
      theme.disconnect();
      controls.disconnect();
      external.removeEventListener('resize', resize);
    });
    resize();
  }
  startDrag(event: DragEvent, item: DockItem) {
    this.finishFloatingDrag?.();
    this.finishDrag?.();
    const target = event.target as HTMLElement;
    const doc = target.ownerDocument;
    const view = doc.defaultView!;
    const ghost = doc.createElement('div');
    ghost.className = 'coo-dock-drag-preview';
    const activePanel = 'activePanel' in item ? item.activePanel : undefined;
    ghost.textContent = ('title' in item && item.title) || activePanel?.title || '面板组';
    const style = getComputedStyle(this.root);
    for (const key of ['--panel', '--text', '--line', '--accent', '--radius3', '--shadow']) {
      ghost.style.setProperty(key, style.getPropertyValue(key));
    }
    doc.body.append(ghost);
    event.dataTransfer?.setDragImage(ghost, 18, -14);
    const source = 'group' in item ? item.group.element : item.element;
    source.classList.add('coo-dock-drag-source');
    const content = this.entries.find(entry => entry.id === (activePanel?.id || item.id))?.node;
    content?.classList.add('coo-dock-drag-source');
    const cleanup = () => {
      ghost.remove();
      source.classList.remove('coo-dock-drag-source');
      content?.classList.remove('coo-dock-drag-source');
      target.removeEventListener('dragend', end);
      view.removeEventListener('dragend', end);
      view.removeEventListener('keydown', cancel, true);
      this.finishDrag = null;
    };
    let cancelled = false;
    const cancel = (event: KeyboardEvent) => { if (event.key === 'Escape') cancelled = true; };
    const end = (event: DragEvent) => {
      cleanup();
      const outside = event.clientX < 0 || event.clientY < 0 || event.clientX >= view.innerWidth || event.clientY >= view.innerHeight;
      if (!cancelled && outside && (event.screenX || event.screenY) && event.dataTransfer?.dropEffect === 'none') {
        void this.openPopout(item, { left: event.screenX - window.screenX - 24, top: event.screenY - window.screenY - 20, width: 440, height: 560 });
      }
    };
    view.addEventListener('dragend', end);
    target.addEventListener('dragend', end, { once: true });
    view.addEventListener('keydown', cancel, true);
    this.finishDrag = cleanup;
  }
  scheduleLayout() {
    cancelAnimationFrame(this.layoutFrame);
    this.layoutFrame = requestAnimationFrame(() => {
      this.api.layout(this.host.clientWidth, this.host.clientHeight, true);
      window.dispatchEvent(new Event('coo-workspace-resize'));
    });
  }
  destroy() {
    if (this.disposed) return;
    this.flushSave?.();
    if (this.popouts.size) this.persist();
    this.disposed = true;
    window.removeEventListener('beforeunload', this.beforeUnload, { capture: true });
    window.removeEventListener('pagehide', this.flushSave);
    this.finishFloatingDrag?.();
    this.host.removeEventListener('pointerdown', this.floatingPointerDown, true);
    this.finishDrag?.();
    this.dockSubscriptions?.forEach(subscription => subscription.dispose());
    for (const cleanup of this.popouts.values()) cleanup();
    this.popouts.clear();
    cancelAnimationFrame(this.layoutFrame);
    clearTimeout(this.saveTimer!);
    this.subscription?.dispose();
    this.resize?.disconnect();
    this.visibility?.disconnect();
    this.api?.dispose();
    for (const entry of this.entries) {
      entry.marker.after(entry.node);
      entry.marker.remove();
      entry.node.classList.remove('coo-docked-content');
    }
    this.source?.classList.remove('coo-dock-source');
    this.root.classList.remove('coo-dock-enabled');
    this.root.classList.remove('coo-editor-islands');
    this.host.remove();
    this.button?.remove();
  }
}
