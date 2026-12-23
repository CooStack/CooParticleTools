import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import {
  dockingStorageKey, getWorkspaceShell, hydrateDockingWorkspaces, persistDockingLayout,
} from '../src/modules/workspace/docking-persistence.ts';

const memory = () => {
  const entries = new Map();
  return {
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, String(value)),
  };
};
const layout = size => ({
  grid: { root: { type: 'branch', data: [], size }, width: 1600, height: 900, orientation: 'HORIZONTAL' },
  panels: { preview: { id: 'preview', contentComponent: 'preview', title: 'Preview' } },
});
const desktop = () => {
  const entries = new Map();
  return {
    entries,
    async readPreferences(key) { return { ok: true, value: entries.get(key) ?? null }; },
    async writePreferences(key, value) {
      entries.set(key, structuredClone(value));
      return { ok: true };
    },
  };
};

test('iframe editors use the parent desktop bridge and tolerate unrelated origins', () => {
  const previous = globalThis.window;
  const shell = desktop();
  try {
    globalThis.window = { parent: { cooParticlesShell: shell } };
    assert.equal(getWorkspaceShell(), shell);
    globalThis.window.cooParticlesShell = shell;
    Object.defineProperty(globalThis.window, 'parent', { get() { throw new Error('cross-origin'); } });
    assert.equal(getWorkspaceShell(), shell);
    delete globalThis.window.cooParticlesShell;
    assert.equal(getWorkspaceShell(), null);
  } finally {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  }
});

test('all editor layouts survive a fresh origin through desktop preferences', async () => {
  const shell = desktop();
  const first = memory();
  const editors = ['generator', 'composition', 'composition-compact', 'pointsbuilder', 'composition-pointsbuilder', 'animation', 'animation-compact'];
  const archived = dockingStorageKey('shader');
  shell.entries.set(archived, layout(420));
  for (const [index, editor] of editors.entries()) {
    await persistDockingLayout(dockingStorageKey(editor), layout(300 + index), first, shell);
  }
  const restarted = memory();
  await hydrateDockingWorkspaces(restarted, shell);
  assert.equal(restarted.getItem(archived), null);
  assert.deepEqual(shell.entries.get(archived), layout(420));
  for (const [index, editor] of editors.entries()) {
    assert.deepEqual(JSON.parse(restarted.getItem(dockingStorageKey(editor))), layout(300 + index));
  }
});

test('existing cache migrates and wins over stale durable layouts', async () => {
  const shell = desktop();
  const storage = memory();
  const key = dockingStorageKey('generator');
  shell.entries.set(key, layout(300));
  storage.setItem(key, JSON.stringify(layout(480)));
  await hydrateDockingWorkspaces(storage, shell);
  assert.deepEqual(shell.entries.get(key), layout(480));
  assert.deepEqual(JSON.parse(storage.getItem(key)), layout(480));
});

test('a live edit during hydration is not overwritten by the pending read', async () => {
  const storage = memory();
  const shell = desktop();
  const key = dockingStorageKey('generator');
  let finishRead;
  const read = shell.readPreferences;
  shell.readPreferences = requested => requested === key
    ? new Promise(resolve => { finishRead = resolve; }) : read(requested);
  const pending = hydrateDockingWorkspaces(storage, shell);
  await persistDockingLayout(key, layout(600), storage, shell);
  finishRead({ ok: true, value: layout(300) });
  await pending;
  assert.deepEqual(JSON.parse(storage.getItem(key)), layout(600));
  assert.deepEqual(shell.entries.get(key), layout(600));
});

test('damaged cache recovers from disk without promoting defaults', async () => {
  const storage = memory();
  const shell = desktop();
  const key = dockingStorageKey('composition');
  storage.setItem(key, '{');
  shell.entries.set(key, layout(380));
  await hydrateDockingWorkspaces(storage, shell);
  assert.deepEqual(JSON.parse(storage.getItem(key)), layout(380));
  assert.equal(shell.entries.size, 1);
});

test('browser-only and unavailable storage do not break editing or disk saves', async () => {
  const key = dockingStorageKey('generator');
  const storage = memory();
  await persistDockingLayout(key, layout(440), storage, null);
  await hydrateDockingWorkspaces(storage, null);
  assert.deepEqual(JSON.parse(storage.getItem(key)), layout(440));
  const unavailable = {
    getItem() { throw new Error('unavailable'); },
    setItem() { throw new Error('unavailable'); },
  };
  const shell = desktop();
  await persistDockingLayout(key, layout(500), unavailable, shell);
  await hydrateDockingWorkspaces(unavailable, shell);
  assert.deepEqual(shell.entries.get(key), layout(500));
});

test('failed disk saves preserve cache; failed reads leave existing layouts alone', async () => {
  const storage = memory();
  const key = dockingStorageKey('generator');
  await assert.rejects(persistDockingLayout(key, layout(450), storage, {
    async writePreferences() { return { ok: false, message: 'disk full' }; },
  }), /disk full/);
  await hydrateDockingWorkspaces(storage, {
    async readPreferences() { throw new Error('offline'); },
  });
  assert.deepEqual(JSON.parse(storage.getItem(key)), layout(450));
});

test('both entry points hydrate before mounting and teardown flushes before disposal', async () => {
  const main = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
  const editor = await readFile(new URL('../src/modules/editor-host/bootstrap.ts', import.meta.url), 'utf8');
  const workspace = await readFile(new URL('../src/modules/workspace/docking-workspace.ts', import.meta.url), 'utf8');
  assert.ok(main.indexOf('await hydrateDockingWorkspaces()') < main.indexOf('createApp(App)'));
  assert.ok(editor.indexOf('await hydrateDockingWorkspaces()') < editor.indexOf('app.mount('));
  const teardown = workspace.slice(workspace.indexOf('  destroy() {'));
  assert.ok(teardown.indexOf('this.flushSave?.()') < teardown.indexOf('this.api?.dispose()'));
  assert.match(workspace, /addEventListener\('beforeunload', this\.beforeUnload, \{ capture: true \}\)/);
  assert.match(workspace, /addEventListener\('pagehide', this\.flushSave\)/);
});
