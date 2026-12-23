import assert from 'node:assert/strict';
import test from 'node:test';
import { hydrateMotion, installMotion, motion, writeMotion } from '../src/modules/theme/motion.ts';

const key = 'coo-particles:motion';
function setup(t) {
  const cache = new Map();
  const localStorage = {
    getItem: name => cache.get(name) ?? null,
    setItem: (name, value) => cache.set(name, value)
  };
  globalThis.window = Object.assign(new EventTarget(), { localStorage });
  globalThis.document = { documentElement: { dataset: {} } };
  t.after(() => {
    delete globalThis.window;
    delete globalThis.document;
  });
  return cache;
}

test('motion applies immediately, survives reload, and follows other documents without echo', async t => {
  const cache = setup(t);
  const root = document.documentElement.dataset;
  const stop = installMotion();
  assert.equal(root.motion, 'full');
  await writeMotion('low');
  assert.equal(root.motion, 'low');
  assert.equal(cache.get(key), 'low');
  stop();
  delete root.motion;
  const dispose = installMotion();
  assert.equal(root.motion, 'low');
  const sync = newValue => window.dispatchEvent(Object.assign(new Event('storage'), {
    storageArea: window.localStorage, key, newValue
  }));
  sync('none');
  assert.equal(root.motion, 'none');
  assert.equal(motion.value, 'none');
  assert.equal(cache.get(key), 'low');
  sync(null);
  assert.equal(root.motion, 'full');
  dispose();
  sync('low');
  assert.equal(root.motion, 'full');
});

test('desktop preferences restore motion on a fresh origin', async t => {
  const cache = setup(t);
  const preferences = new Map();
  window.cooParticlesShell = {
    writePreferences: async (name, value) => ({ ok: true, value: preferences.set(name, value).get(name) }),
    readPreferences: async name => ({ ok: true, value: preferences.get(name) ?? null })
  };
  const stop = installMotion();
  await writeMotion('none');
  assert.equal(preferences.get('appMotion'), 'none');
  stop();
  cache.clear();
  const dispose = installMotion();
  assert.equal(motion.value, 'full');
  await hydrateMotion();
  assert.equal(document.documentElement.dataset.motion, 'none');
  assert.equal(cache.get(key), 'none');
  dispose();
});
