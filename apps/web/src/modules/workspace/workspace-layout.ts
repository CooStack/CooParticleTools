import { WorkspaceStore, WorkspaceWindow, WORKSPACE_KEY } from './workspace-model.ts';
import { constrainDockBounds, resizeDockBounds } from './workspace-geometry.ts';
import { installCustomSelects, refreshCustomSelect } from '../controls/custom-select.ts';

const edges = { n: '上边', s: '下边', e: '右边', w: '左边', nw: '左上角', ne: '右上角', sw: '左下角', se: '右下角' };
const copy = value => JSON.parse(JSON.stringify(value));
const element = (tag, className, text) => {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  return node;
};
function icon(name) {
  const node = element('span', 'wl-icon');
  node.style.setProperty('--wl-icon', `url("${import.meta.env.BASE_URL}editors/assets/shared/icons/lucide/${name}.svg")`);
  node.setAttribute('aria-hidden', 'true');
  return node;
}
function button(label, iconName, action) {
  const node = element('button', 'btn small wl-icon-button');
  node.type = 'button';
  node.title = label;
  node.setAttribute('aria-label', label);
  node.append(icon(iconName));
  node.addEventListener('click', action);
  return node;
}

/** Owns window geometry only; editor DOM, project state and renderers stay in place. */
export class WorkspaceLayout {
  constructor({ root, editor, panels, toolbar }) {
    this.root = root;
    this.editor = editor;
    this.descriptors = panels;
    this.toolbar = toolbar;
    this.windows = new Map();
    this.store = new WorkspaceStore({
      getItem: key => window.localStorage.getItem(key),
      setItem: (key, value) => window.localStorage.setItem(key, value),
    });
    this.layout = copy(this.store.data.current[editor] || { mode: 'default' });
    this.abort = new AbortController();
    this.previewObserver = new ResizeObserver(() => {
      window.dispatchEvent(new Event('coo-workspace-resize'));
    });
    this.buildControls();
    this.syncPanels();
    this.dockTarget = element('div', 'wl-dock-target');
    this.dockTarget.hidden = true;
    this.dockTarget.setAttribute('aria-hidden', 'true');
    this.root.append(this.dockTarget);
    this.observer = new MutationObserver(() => {
      if (!this.frame) this.frame = requestAnimationFrame(() => { this.frame = 0; this.syncPanels(); });
    });
    this.observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    window.addEventListener('resize', () => this.resize(), { signal: this.abort.signal });
    window.addEventListener('storage', event => {
      if (event.key !== WORKSPACE_KEY) return;
      this.store.reload();
      this.loadCurrent();
    }, { signal: this.abort.signal });
  }

  viewport() {
    const topbar = this.root.querySelector('.generator-topbar, .topbar');
    const tools = this.root.querySelector('#pointsTools');
    const top = Math.max(topbar?.getBoundingClientRect().bottom || 0, tools?.getBoundingClientRect().bottom || 0);
    return { width: innerWidth, height: innerHeight, top: Math.min(top, Math.max(0, innerHeight - 196)) };
  }

  syncPanels() {
    let changed = false;
    for (const descriptor of this.descriptors) {
      const node = this.root.querySelector(descriptor.selector);
      const previous = this.windows.get(descriptor.id);
      if (previous?.node === node) continue;
      if (previous) { this.release(previous); this.windows.delete(descriptor.id); changed = true; }
      if (!node) continue;
      const entry = { ...descriptor, node, abort: new AbortController(), generated: [] };
      entry.header = node.querySelector(descriptor.header || '.dock-header');
      if (!entry.header) {
        entry.header = element('header', 'wl-window-header');
        entry.header.append(icon('move'), element('strong', '', descriptor.title));
        entry.header.tabIndex = 0;
        entry.header.setAttribute('aria-label', `拖动${descriptor.title}`);
        node.prepend(entry.header);
        entry.generated.push(entry.header);
      }
      entry.header.classList.add('wl-drag-handle');
      const options = { signal: entry.abort.signal };
      entry.header.addEventListener('pointerdown', event => {
        const control = event.target.closest('button, input, select, textarea, a, [role="button"]');
        if (control && !control.classList.contains('dock-grip')) return;
        this.begin(event, entry, 'move');
      }, options);
      entry.header.addEventListener('keydown', event => this.keyboard(event, entry, 'move'), options);
      node.addEventListener('pointerdown', () => this.raise(entry), { ...options, capture: true });
      node.addEventListener('focusin', () => this.raise(entry), options);
      // Resize chrome is outside the scrollable editor, so borders remain reachable after scrolling.
      entry.frame = element('div', 'wl-window-frame');
      entry.frame.dataset.workspaceFrame = entry.id;
      entry.frame.addEventListener('focusin', () => this.raise(entry), options);
      for (const [edge, label] of Object.entries(edges)) {
        const handle = button(`调整${descriptor.title}窗口大小：${label}`, 'ruler', () => {});
        handle.className = `wl-resize wl-resize--${edge}`;
        handle.dataset.edge = edge;
        if (edge !== 'se') handle.replaceChildren();
        handle.addEventListener('pointerdown', event => this.begin(event, entry, edge), options);
        handle.addEventListener('keydown', event => this.keyboard(event, entry, edge), options);
        entry.frame.append(handle);
      }
      this.root.append(entry.frame);
      entry.generated.push(entry.frame);
      node.dataset.workspaceWindow = descriptor.id;
      this.windows.set(descriptor.id, entry);
      if (descriptor.id === 'preview') this.previewObserver.observe(node);
      changed = true;
    }
    if (changed) this.apply();
    this.syncFrames();
  }
  syncFrames() {
    for (const entry of this.windows.values()) {
      const visible = this.layout.mode === 'canvas' && !this.state(entry)?.docked && entry.node.getClientRects().length > 0
        && getComputedStyle(entry.node).opacity !== '0';
      entry.frame.hidden = !visible;
    }
  }

  measure(entry, order) {
    const rect = entry.node.getBoundingClientRect();
    return new WorkspaceWindow(entry.id, constrainDockBounds({
      x: rect.x, y: rect.y, width: rect.width || 360, height: rect.height || 400,
    }, this.viewport()), order).toJSON();
  }
  enableCanvas(onlyEntry = null) {
    if (this.layout.mode === 'canvas') return;
    if (this.windows.size !== this.descriptors.length) throw new Error('请先打开编辑视图。');
    this.layout = { mode: 'canvas', windows: [...this.windows.values()].map((entry, index) => this.measure(entry, index)) };
    if (onlyEntry) for (const state of this.layout.windows) state.docked = state.id !== onlyEntry.id;
    this.apply();
  }
  apply() {
    const canvas = this.layout.mode === 'canvas';
    this.root.classList.toggle('wl-canvas-mode', canvas);
    for (const entry of this.windows.values()) {
      const state = this.layout.windows?.find(item => item.id === entry.id);
      const active = canvas && !!state && !state.docked;
      this.root.classList.toggle(`wl-detached-${entry.id}`, active);
      entry.node.classList.toggle('wl-floating', active);
      for (const key of ['x', 'y', 'width', 'height', 'z']) {
        entry.node.style.removeProperty(`--wl-${key}`);
        entry.frame.style.removeProperty(`--wl-${key}`);
      }
      if (active) {
        const bounds = constrainDockBounds(state.bounds, this.viewport());
        for (const node of [entry.node, entry.frame]) {
          for (const key of ['x', 'y', 'width', 'height']) node.style.setProperty(`--wl-${key}`, `${bounds[key]}px`);
          node.style.setProperty('--wl-z', String(40 + state.order));
        }
      }
    }
    this.syncFrames();
    this.canvasButton.setAttribute('aria-pressed', String(canvas));
  }
  state(entry) { return this.layout.windows?.find(item => item.id === entry.id); }
  raise(entry, save = true) {
    const state = this.state(entry);
    if (this.layout.mode !== 'canvas' || !state) return;
    if (state.order === this.layout.windows.length - 1) return;
    const ordered = this.layout.windows.slice().sort((a, b) => a.order - b.order).filter(item => item !== state);
    ordered.push(state);
    ordered.forEach((item, index) => { item.order = index; });
    this.apply();
    if (save) this.persist();
  }
  begin(event, entry, kind) {
    if (event.button !== 0 || this.gesture) return;
    event.preventDefault();
    const abort = new AbortController();
    this.gesture = { entry, kind, before: copy(this.layout), x: event.clientX, y: event.clientY,
      pointerId: event.pointerId, target: event.currentTarget, abort };
    if (this.layout.mode === 'default' || this.state(entry)?.docked) entry.home = entry.node.getBoundingClientRect();
    else {
      const floatingLayout = this.layout;
      this.layout = { mode: 'default' };
      this.apply();
      entry.home = entry.node.getBoundingClientRect();
      this.layout = floatingLayout;
      this.apply();
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    const options = { signal: abort.signal };
    window.addEventListener('pointermove', e => this.move(e), options);
    window.addEventListener('pointerup', e => {
      if (e.pointerId === this.gesture?.pointerId) this.finish();
    }, options);
    window.addEventListener('pointercancel', () => this.cancel(), options);
    event.currentTarget.addEventListener('lostpointercapture', () => this.cancel(), options);
    window.addEventListener('blur', () => this.cancel(), options);
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); this.cancel(); }
    }, { ...options, capture: true });
  }
  move(event) {
    const gesture = this.gesture;
    if (!gesture || event.pointerId !== gesture.pointerId) return;
    const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
    if (!gesture.started && Math.hypot(dx, dy) < 4) return;
    if (!gesture.started) {
      const measured = this.measure(gesture.entry, 0).bounds;
      try { this.enableCanvas(gesture.entry); } catch (error) { this.cancel(); this.report(error); return; }
      this.state(gesture.entry).docked = false;
      this.raise(gesture.entry, false);
      gesture.rect = measured;
      if (gesture.kind === 'move' && gesture.before.mode === 'default') {
        const available = this.viewport().height - this.viewport().top - 16;
        gesture.rect.height = Math.min(gesture.rect.height, Math.max(180, available * 0.78));
      }
      gesture.started = true;
      this.root.classList.add('wl-interacting');
    }
    const bounds = gesture.kind === 'move'
      ? constrainDockBounds({ ...gesture.rect, x: gesture.rect.x + dx, y: gesture.rect.y + dy }, this.viewport())
      : resizeDockBounds(gesture.rect, gesture.kind, dx, dy, this.viewport());
    this.state(gesture.entry).bounds = bounds;
    this.apply();
    const home = gesture.entry.home;
    gesture.snap = gesture.kind === 'move' && home && Math.hypot(dx, dy) > 12
      && event.clientX >= home.left && event.clientX <= home.right
      && event.clientY >= home.top && event.clientY <= home.top + 38;
    this.dockTarget.hidden = !gesture.snap;
    if (gesture.snap) Object.assign(this.dockTarget.style, {
      left: `${home.x}px`, top: `${home.y}px`, width: `${home.width}px`, height: `${home.height}px`
    });
  }
  finish(save = true) {
    const previous = this.gesture;
    if (save && previous?.snap) {
      this.state(previous.entry).docked = true;
      if (this.layout.windows.every(state => state.docked)) this.layout = { mode: 'default' };
    }
    this.gesture = null;
    if (this.dockTarget) this.dockTarget.hidden = true;
    previous?.abort.abort();
    if (previous?.target.hasPointerCapture(previous.pointerId)) previous.target.releasePointerCapture(previous.pointerId);
    this.root.classList.remove('wl-interacting');
    this.apply();
    if (save && previous?.started) this.persist();
  }
  cancel() {
    if (this.gesture) this.layout = this.gesture.before;
    this.finish(false);
    this.apply();
  }
  keyboard(event, entry, kind) {
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    const control = event.target.closest('button');
    if (kind === 'move' && control && !control.classList.contains('dock-grip')) return;
    event.preventDefault();
    event.stopPropagation();
    this.enableCanvas(entry);
    this.state(entry).docked = false;
    this.raise(entry, false);
    const step = event.shiftKey ? 1 : 10;
    const dx = event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0;
    const dy = event.key === 'ArrowDown' ? step : event.key === 'ArrowUp' ? -step : 0;
    const state = this.state(entry);
    state.bounds = this.measure(entry, state.order).bounds;
    state.bounds = kind === 'move'
      ? constrainDockBounds({ ...state.bounds, x: state.bounds.x + dx, y: state.bounds.y + dy }, this.viewport())
      : resizeDockBounds(state.bounds, kind, dx, dy, this.viewport());
    this.apply();
    this.persist();
  }
  resize() { this.cancel(); this.apply(); }
  persist() {
    try { this.store.update(this.editor, this.layout); this.refreshControls(); }
    catch (error) { this.report(error); }
  }
  loadCurrent() {
    this.cancel();
    this.layout = copy(this.store.data.current[this.editor] || { mode: 'default' });
    this.apply();
    this.refreshControls();
  }
  report(error) {
    this.status.textContent = error.message || String(error);
    this.status.hidden = false;
  }
  run(action) {
    try { this.status.hidden = true; action(); this.refreshControls(); }
    catch (error) { this.report(error); }
  }
  buildControls() {
    this.controls = element('div', 'wl-controls');
    const trigger = element('button', 'btn small wl-trigger', '工作区');
    trigger.type = 'button';
    trigger.prepend(icon('panels-top-left'));
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-haspopup', 'dialog');
    const popover = element('div', 'wl-popover surface');
    popover.hidden = true;
    popover.setAttribute('role', 'dialog');
    popover.setAttribute('aria-label', '工作区布局');
    const close = () => { popover.hidden = true; trigger.setAttribute('aria-expanded', 'false'); };
    trigger.addEventListener('click', () => {
      if (!popover.hidden) { close(); return; }
      this.store.reload();
      this.refreshControls();
      popover.hidden = false;
      trigger.setAttribute('aria-expanded', 'true');
      this.positionPopover();
      this.select.parentElement.querySelector('button')?.focus();
    });
    this.popover = popover;
    this.trigger = trigger;
    const heading = element('div', 'wl-row');
    heading.append(element('strong', '', '工作区'), button('关闭工作区菜单', 'x', () => { close(); trigger.focus(); }));
    this.select = element('select', 'input');
    this.select.setAttribute('aria-label', '选择工作区');
    this.select.dataset.customSelect = 'true';
    this.select.addEventListener('change', () => this.run(() => {
      if (this.select.value === '__current') return;
      this.store.activate(this.select.value);
      this.loadCurrent();
    }));
    this.canvasButton = element('button', 'btn small', '自由布局');
    this.canvasButton.type = 'button';
    this.canvasButton.prepend(icon('move'));
    this.canvasButton.addEventListener('click', () => this.run(() => { this.enableCanvas(); this.persist(); }));
    const reset = button('恢复当前编辑器默认布局', 'rotate-ccw', () => this.run(() => {
      this.cancel(); this.layout = { mode: 'default' }; this.apply(); this.persist();
    }));
    const modes = element('div', 'wl-row');
    modes.append(this.canvasButton, reset);
    const windowList = element('div', 'wl-window-list');
    windowList.setAttribute('role', 'group');
    windowList.setAttribute('aria-label', '窗口');
    this.windowButtons = this.descriptors.map(descriptor => {
      const show = element('button', 'btn small', descriptor.title);
      show.type = 'button';
      show.prepend(icon('square'));
      show.setAttribute('aria-label', `显示${descriptor.title}窗口`);
      show.addEventListener('click', () => {
        const entry = this.windows.get(descriptor.id);
        if (!entry) return;
        this.raise(entry);
        close();
        (entry.header.querySelector('.dock-grip') || entry.header).focus({ preventScroll: true });
      });
      windowList.append(show);
      return { id: descriptor.id, button: show };
    });
    // 文本命名和文件选择尚无共享封装，使用共享主题的原生文本/文件控件。
    this.name = element('input', 'input wl-name');
    this.name.type = 'text';
    this.name.maxLength = 80;
    this.name.placeholder = '工作区名称';
    this.name.setAttribute('aria-label', '工作区名称');
    const save = element('button', 'btn small', '另存为');
    save.type = 'button';
    save.prepend(icon('save'));
    save.addEventListener('click', () => this.run(() => this.store.save(this.name.value)));
    this.overwrite = button('保存当前工作区', 'save', () => this.run(() => {
      const active = this.store.data.presets.find(p => p.id === this.store.data.active);
      this.store.save(active.name, true);
    }));
    this.remove = button('删除当前工作区', 'trash', () => this.run(() => {
      if (window.confirm('删除此工作区？当前窗口布局和项目内容不会删除。')) this.store.remove(this.store.data.active);
    }));
    const saves = element('div', 'wl-row');
    saves.append(save, this.overwrite, this.remove);
    const file = element('input', '');
    file.type = 'file';
    file.accept = '.json,application/json';
    file.hidden = true;
    file.addEventListener('change', async () => {
      try {
        const selected = file.files[0];
        if (!selected) return;
        if (selected.size > 1024 * 1024) throw new Error('工作区文件过大。');
        this.store.import(await selected.text());
        this.loadCurrent();
      } catch (error) { this.report(error); }
      finally { file.value = ''; }
    });
    const transfers = element('div', 'wl-row');
    const upload = element('button', 'btn small', '导入工作区');
    upload.type = 'button';
    upload.prepend(icon('upload'));
    upload.addEventListener('click', () => file.click());
    const download = element('button', 'btn small', '导出工作区');
    download.type = 'button';
    download.prepend(icon('download'));
    download.addEventListener('click', () => this.run(() => {
      this.store.reload();
      const url = URL.createObjectURL(new Blob([this.store.export()], { type: 'application/json' }));
      const link = element('a', '');
      link.href = url; link.download = 'workspace.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }));
    transfers.append(upload, download);
    this.status = element('div', 'wl-status');
    this.status.setAttribute('role', 'alert');
    this.status.hidden = true;
    popover.append(heading, this.select, modes, windowList, this.name, saves, transfers, file, this.status);
    this.controls.append(trigger);
    this.toolbar.append(this.controls);
    this.root.append(popover);
    this.refreshControls();
    installCustomSelects(popover);
    const options = { signal: this.abort.signal };
    document.addEventListener('pointerdown', event => {
      if (!this.controls.contains(event.target) && !popover.contains(event.target) && !event.target.closest('.cp-select-panel')) close();
    }, options);
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !popover.hidden) { close(); trigger.focus(); event.stopPropagation(); }
    }, options);
    window.addEventListener('resize', () => this.positionPopover(), options);
  }
  positionPopover() {
    if (this.popover.hidden) return;
    const rect = this.trigger.getBoundingClientRect();
    this.popover.style.left = `${Math.max(8, Math.min(rect.right - 300, innerWidth - 308))}px`;
    this.popover.style.top = `${Math.min(rect.bottom + 8, Math.max(8, innerHeight - this.popover.offsetHeight - 8))}px`;
  }
  refreshControls() {
    const data = this.store.data;
    const options = [['', '默认工作区'], ...data.presets.map(p => [p.id, p.name])];
    const preset = data.presets.find(p => p.id === data.active);
    const dirty = JSON.stringify(data.current) !== JSON.stringify(preset?.layouts || {});
    if (dirty) options.push(['__current', `${preset?.name || '自定义工作区'} · 未保存`]);
    this.select.replaceChildren(...options.map(([id, name]) => {
      const option = document.createElement('option');
      option.value = id; option.textContent = name; return option;
    }));
    this.select.value = dirty ? '__current' : data.active || '';
    refreshCustomSelect(this.select);
    this.overwrite.disabled = !preset;
    this.remove.disabled = !preset;
    this.canvasButton.setAttribute('aria-pressed', String(this.layout.mode === 'canvas'));
    for (const item of this.windowButtons) item.button.disabled = this.layout.mode !== 'canvas' || !this.windows.has(item.id);
  }
  release(entry) {
    if (this.gesture?.entry === entry) this.cancel();
    this.previewObserver.unobserve(entry.node);
    entry.abort.abort();
    entry.header.classList.remove('wl-drag-handle');
    entry.generated.forEach(node => node.remove());
    entry.node.classList.remove('wl-floating');
    delete entry.node.dataset.workspaceWindow;
    for (const key of ['x', 'y', 'width', 'height', 'z']) entry.node.style.removeProperty(`--wl-${key}`);
  }
  destroy() {
    this.finish(false);
    this.abort.abort();
    this.observer.disconnect();
    this.previewObserver.disconnect();
    cancelAnimationFrame(this.frame);
    for (const entry of this.windows.values()) this.release(entry);
    this.root.classList.remove('wl-canvas-mode');
    for (const entry of this.windows.values()) this.root.classList.remove(`wl-detached-${entry.id}`);
    this.dockTarget.remove();
    this.controls.remove();
    this.popover.remove();
  }
}
