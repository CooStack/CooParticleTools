import assert from 'node:assert/strict';
import test from 'node:test';
import { hydratePreviewColors, normalizePreviewColors, onPreviewColorsChange, readPreviewColors, writePreviewColors } from '../src/modules/theme/preview-colors.js';

test('preview colors accept only known themes and literal RGB hex values', () => {
  assert.deepEqual(normalizePreviewColors({
    'glass-light': { background: '#AABBCC', grid: 'rgb(20 0 0)' },
    'glass-dark': { background: '#123', grid: '#102030' },
    'retired-theme': { grid: '#223344' },
  }), {
    'glass-light': { background: '#aabbcc' },
    'glass-dark': { grid: '#102030' },
  });
  assert.deepEqual(normalizePreviewColors(null), {});
});

test('edits and reset are theme-specific and hydrate from desktop on a fresh origin', async () => {
  const storage = new Map();
  let persisted;
  globalThis.window = Object.assign(new EventTarget(), {
    localStorage: { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
    cooParticlesShell: {
      writePreferences: async (key, value) => { assert.equal(key, 'previewColors'); persisted = value; },
      readPreferences: async () => ({ ok: true, value: persisted }),
    },
  });
  try {
    let changes = 0;
    const stop = onPreviewColorsChange(() => changes++);
    writePreviewColors('glass-light', { background: '#442255' });
    writePreviewColors('glass-light', { grid: '#23aa00' });
    writePreviewColors('glass-dark', { background: '#151617' });
    assert.deepEqual(readPreviewColors('glass-light'), { background: '#442255', grid: '#23aa00' });
    assert.deepEqual(readPreviewColors('glass-dark'), { background: '#151617' });
    storage.clear();
    assert.deepEqual(readPreviewColors('glass-dark'), {});
    await hydratePreviewColors();
    assert.deepEqual(readPreviewColors('glass-light'), { background: '#442255', grid: '#23aa00' });
    writePreviewColors('glass-light', null);
    assert.deepEqual(readPreviewColors('glass-light'), {});
    assert.deepEqual(readPreviewColors('glass-dark'), { background: '#151617' });
    assert.equal(changes, 5);
    stop();
    writePreviewColors('glass-dark', null);
    assert.equal(changes, 5);
  } finally {
    delete globalThis.window;
  }
});
