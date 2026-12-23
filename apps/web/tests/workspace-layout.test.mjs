import test from 'node:test';
import assert from 'node:assert/strict';
import { EDITOR_PANELS, WorkspaceStore, WorkspaceWindow, parseWorkspace, validateLayouts, WORKSPACE_KEY } from '../src/modules/workspace/workspace-model.ts';
import { constrainDockBounds, resizeDockBounds } from '../src/modules/workspace/workspace-geometry.ts';

const memory = () => {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
};
const layout = () => ({ mode: 'canvas', windows: ['objects', 'preview', 'inspector'].map((id, index) =>
  new WorkspaceWindow(id, { x: index * 320 + 8, y: 80, width: 310, height: 500 }, index).toJSON()) });

test('workspace saves all editors independently of projects; drafts do not mutate saved presets', () => {
  const store = new WorkspaceStore(memory());
  store.update('generator', layout());
  store.update('composition', { mode: 'default' });
  const preset = store.save('制作');
  const changed = layout();
  changed.windows[0].bounds.x = 300;
  store.update('generator', changed);
  assert.equal(store.data.presets[0].layouts.generator.windows[0].bounds.x, 8);
  store.activate(preset.id);
  assert.equal(store.data.current.generator.windows[0].bounds.x, 8);
  assert.deepEqual(store.data.current.composition, { mode: 'default' });
  assert.equal(store.data.current.generator.windows[0].order, 0);
});
test('exports round trip; importing never overwrites a matching name; resetting preserves presets', () => {
  const store = new WorkspaceStore(memory());
  store.update('composition', layout());
  store.save('制作');
  const text = store.export();
  assert.deepEqual(parseWorkspace(text).layouts.composition, layout());
  store.import(text);
  assert.equal(store.data.presets[1].name, '制作 (2)');
  store.activate(null);
  assert.deepEqual(store.data.current, {});
  assert.equal(store.data.presets.length, 2);
  store.remove(store.data.presets[0].id);
  assert.equal(store.data.presets.length, 1);
});
test('old workspaces keep active layouts and presets without restoring the archived editor', () => {
  const storage = memory();
  const layouts = { shader: layout(), generator: layout() };
  storage.setItem(WORKSPACE_KEY, JSON.stringify({
    active: 'p', current: { shader: layout(), composition: layout() },
    presets: [{ id: 'p', name: '旧预设', layouts }]
  }));
  const store = new WorkspaceStore(storage);
  assert.equal(Object.hasOwn(EDITOR_PANELS, 'shader'), false);
  assert.equal(store.data.active, 'p');
  assert.deepEqual(store.data.current, { composition: layout() });
  assert.deepEqual(store.data.presets[0].layouts, { generator: layout() });
  store.import(JSON.stringify({ format: 'coo-workspace', version: 1, name: '导入', layouts }));
  assert.deepEqual(store.data.current, { generator: layout() });
});
test('overwriting uses active ID and cannot duplicate names', () => {
  const store = new WorkspaceStore(memory());
  const preset = store.save('一个');
  assert.throws(() => store.save('一个'));
  store.update('pointsbuilder', layout());
  store.save('一个', true);
  assert.equal(store.data.presets.length, 1);
  assert.equal(store.data.active, preset.id);
  assert.deepEqual(store.data.presets[0].layouts.pointsbuilder, layout());
});
test('separate editor instances merge latest layouts instead of losing other editors', () => {
  const storage = memory(), first = new WorkspaceStore(storage), second = new WorkspaceStore(storage);
  first.update('generator', layout());
  second.update('composition', layout());
  first.save('全部');
  assert.deepEqual(Object.keys(first.data.current), ['generator', 'composition']);
});
test('rejects malformed, oversized, unknown and duplicate layouts atomically', () => {
  const store = new WorkspaceStore(memory());
  store.save('已有');
  const before = JSON.stringify(store.data);
  for (const data of [
    { format: 'project', version: 1, name: 'a', layouts: {} },
    { format: 'coo-workspace', version: 2, name: 'a', layouts: {} },
    { format: 'coo-workspace', version: 1, name: '', layouts: {} },
    { format: 'coo-workspace', version: 1, name: 'a', layouts: { bezier: layout() } },
  ]) assert.throws(() => store.import(JSON.stringify(data)));
  assert.throws(() => parseWorkspace(' '.repeat(1024 * 1024 + 1)));
  const invalid = layout();
  invalid.windows[0].bounds.width = NaN;
  assert.throws(() => validateLayouts({ generator: invalid }));
  invalid.windows[0] = invalid.windows[1];
  assert.throws(() => validateLayouts({ generator: invalid }));
  assert.equal(JSON.stringify(store.data), before);
});
test('corrupt storage falls back; failed writes do not report success or replace state', () => {
  const storage = memory();
  storage.setItem(WORKSPACE_KEY, '{');
  const store = new WorkspaceStore(storage);
  assert.deepEqual(store.data.current, {});
  store.storage.setItem = () => { throw new Error('quota'); };
  assert.throws(() => store.save('失败'), /quota/);
  assert.equal(store.data.presets.length, 0);
});
test('all eight resize directions preserve the opposite edge and respect limits', () => {
  const viewport = { width: 1400, height: 1000, top: 64 };
  const bounds = { x: 400, y: 300, width: 500, height: 400 };
  for (const edge of ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']) {
    const next = resizeDockBounds(bounds, edge, 25, 30, viewport);
    if (edge.includes('w')) assert.equal(next.x + next.width, bounds.x + bounds.width);
    if (edge.includes('n')) assert.equal(next.y + next.height, bounds.y + bounds.height);
    if (edge.includes('e')) assert.equal(next.x, bounds.x);
    if (edge.includes('s')) assert.equal(next.y, bounds.y);
  }
  assert.equal(resizeDockBounds(bounds, 'w', 900, 0, viewport).width, 240);
  assert.equal(resizeDockBounds(bounds, 'n', 0, -900, viewport).y, 72);
});
test('narrow and shorter screens retain reachable windows below app toolbar', () => {
  const viewport = { width: 260, height: 360, top: 100 };
  const bounds = constrainDockBounds({ x: 1000, y: -100, width: 900, height: 800 }, viewport);
  assert.deepEqual(bounds, { x: 8, y: 108, width: 244, height: 244 });
});
