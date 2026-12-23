export const WORKSPACE_KEY = 'coo-window-workspaces-v1';
export const EDITOR_PANELS = Object.freeze({
  generator: ['objects', 'preview', 'inspector'],
  composition: ['objects', 'preview', 'inspector'],
  pointsbuilder: ['objects', 'preview', 'inspector'],
  'composition-pointsbuilder': ['objects', 'preview', 'inspector'],
});
const clone = value => JSON.parse(JSON.stringify(value));

export class WorkspaceWindow {
  constructor(id, bounds, order = 0) {
    this.id = id;
    this.bounds = { ...bounds };
    this.order = order;
  }
  toJSON() { return { id: this.id, bounds: { ...this.bounds }, order: this.order }; }
}

export function validateLayouts(layouts) {
  if (!layouts || typeof layouts !== 'object' || Array.isArray(layouts)) throw new Error('工作区布局无效。');
  const result = {};
  for (const [editor, layout] of Object.entries(layouts)) {
    // Ignore retired panes in v1 presets without losing the other editors' layouts.
    if (editor === 'shader') continue;
    if (!Object.hasOwn(EDITOR_PANELS, editor)) throw new Error('工作区包含不支持的编辑器。');
    if (!layout || !['default', 'canvas'].includes(layout.mode)) throw new Error('工作区布局模式无效。');
    if (layout.mode === 'default') { result[editor] = { mode: 'default' }; continue; }
    if (!Array.isArray(layout.windows) || layout.windows.length !== EDITOR_PANELS[editor].length) throw new Error('工作区窗口列表不完整。');
    const ids = new Set();
    const windows = layout.windows.map(item => {
      if (!item || !EDITOR_PANELS[editor].includes(item.id) || ids.has(item.id)) throw new Error('工作区窗口 ID 无效。');
      ids.add(item.id);
      if (!['x', 'y', 'width', 'height'].every(key => Number.isFinite(item.bounds?.[key]) && Math.abs(item.bounds[key]) <= 100000)
        || item.bounds.width <= 0 || item.bounds.height <= 0 || !Number.isInteger(item.order) || item.order < 0 || item.order > 100) {
        throw new Error('工作区窗口尺寸或层级无效。');
      }
      const window = new WorkspaceWindow(item.id, item.bounds, item.order).toJSON();
      if (item.docked === true) window.docked = true;
      return window;
    });
    result[editor] = { mode: 'canvas', windows };
  }
  return result;
}

export function parseWorkspace(text) {
  if (text.length > 1024 * 1024) throw new Error('工作区文件过大。');
  const data = JSON.parse(text);
  if (data?.format !== 'coo-workspace' || data.version !== 1) throw new Error('不是受支持的工作区文件。');
  if (typeof data.name !== 'string' || !data.name.trim() || data.name.length > 80) throw new Error('工作区名称无效。');
  return { name: data.name.trim(), layouts: validateLayouts(data.layouts) };
}

export class WorkspaceStore {
  constructor(storage) { this.storage = storage; this.reload(); }
  reload() {
    this.data = { active: null, current: {}, presets: [] };
    try {
      const data = JSON.parse(this.storage.getItem(WORKSPACE_KEY));
      if (!data) return;
      const presets = data.presets.slice(0, 100).map(preset => {
        const valid = parseWorkspace(JSON.stringify({ ...preset, format: 'coo-workspace', version: 1 }));
        if (typeof preset.id !== 'string') throw new Error('Invalid ID');
        return { id: preset.id, ...valid };
      });
      this.data = { active: presets.some(p => p.id === data.active) ? data.active : null,
        current: validateLayouts(data.current), presets };
    } catch { /* 损坏的布局不影响项目数据。 */ }
  }
  commit(next) {
    this.storage.setItem(WORKSPACE_KEY, JSON.stringify(next));
    this.data = next;
  }
  update(editor, layout) {
    this.reload();
    this.commit({ ...this.data, current: { ...this.data.current, ...validateLayouts({ [editor]: layout }) } });
  }
  save(name, overwrite = false) {
    this.reload();
    name = String(name).trim();
    if (!name || name.length > 80) throw new Error('请输入 1 至 80 字的工作区名称。');
    const existing = overwrite && this.data.presets.find(p => p.id === this.data.active);
    if (!existing && this.data.presets.length >= 100) throw new Error('最多保存 100 个工作区。');
    if (this.data.presets.some(p => p.name === name && p.id !== existing?.id)) throw new Error('已存在同名工作区。');
    const preset = { id: existing?.id || globalThis.crypto.randomUUID(), name, layouts: clone(this.data.current) };
    this.commit({ ...this.data, active: preset.id, presets: [...this.data.presets.filter(p => p.id !== preset.id), preset] });
    return preset;
  }
  activate(id) {
    this.reload();
    const preset = this.data.presets.find(p => p.id === id);
    if (id && !preset) throw new Error('工作区不存在。');
    this.commit({ ...this.data, active: id || null, current: clone(preset?.layouts || {}) });
  }
  remove(id) {
    this.reload();
    this.commit({ ...this.data, active: this.data.active === id ? null : this.data.active,
      presets: this.data.presets.filter(p => p.id !== id) });
  }
  import(text) {
    const imported = parseWorkspace(text);
    this.reload();
    if (this.data.presets.length >= 100) throw new Error('最多保存 100 个工作区。');
    let name = imported.name, suffix = 2;
    while (this.data.presets.some(p => p.name === name)) name = `${imported.name.slice(0, 70)} (${suffix++})`;
    const preset = { ...imported, name, id: globalThis.crypto.randomUUID() };
    this.commit({ ...this.data, active: preset.id, current: clone(preset.layouts), presets: [...this.data.presets, preset] });
  }
  export() {
    const preset = this.data.presets.find(p => p.id === this.data.active);
    return JSON.stringify({ format: 'coo-workspace', version: 1, name: preset?.name || '自定义工作区',
      layouts: this.data.current }, null, 2);
  }
}
