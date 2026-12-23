import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PROJECT_TYPE_FILTERS,
  dedupeProjectItems,
  filterProjectItems,
  normalizeProjectFilePath
} from '../src/modules/projects/project-index.js';

test('offers the requested project type filters', () => {
  assert.deepEqual(PROJECT_TYPE_FILTERS, [
    { value: '', label: '全部类型' },
    { value: 'animation', label: 'Animation' },
    { value: 'display', label: 'DisplayEntity' },
    { value: 'composition', label: 'Composition' },
    { value: 'generator', label: 'Emitter' },
    { value: 'pointsbuilder', label: 'PointsBuilder' }
  ]);
});

test('normalizes Windows project paths for identity comparisons', () => {
  assert.equal(
    normalizeProjectFilePath(' D:\\Particles\\Meteorite.json '),
    'd:/particles/meteorite.json'
  );
  assert.equal(
    normalizeProjectFilePath('D:/Particles//Meteorite.json'),
    'd:/particles/meteorite.json'
  );
});

test('reuses one card for records backed by the same JSON file', () => {
  const older = {
    id: 'old',
    tool: 'composition',
    name: 'Old name',
    filePath: 'D:\\Particles\\Meteorite.json',
    updatedAt: '2026-08-26T10:00:00Z'
  };
  const newer = {
    id: 'new',
    tool: 'composition',
    name: 'Current name',
    filePath: 'd:/particles/meteorite.json',
    updatedAt: '2026-08-27T10:00:00Z'
  };

  const items = dedupeProjectItems([older, newer]);

  assert.equal(items.length, 1);
  assert.equal(items[0].id, 'new');
  assert.deepEqual(items[0].indexRecords, [older, newer]);
});

test('keeps projects without a file path as separate records', () => {
  const items = dedupeProjectItems([
    { id: 'one', tool: 'generator', filePath: '' },
    { id: 'two', tool: 'generator', filePath: '' }
  ]);

  assert.deepEqual(items.map((item) => item.id), ['one', 'two']);
});

test('filters the project index by editor type', () => {
  const items = [
    { id: 'a', tool: 'animation' },
    { id: 'd', tool: 'display' },
    { id: 'c', tool: 'composition' },
    { id: 'e', tool: 'generator' },
    { id: 'p', tool: 'pointsbuilder' },
    { id: 'u', tool: 'unknown' }
  ];

  assert.deepEqual(filterProjectItems(items, '').map((item) => item.id), ['a', 'd', 'c', 'e', 'p', 'u']);
  assert.deepEqual(filterProjectItems(items, 'animation').map((item) => item.id), ['a']);
  assert.deepEqual(filterProjectItems(items, 'display').map((item) => item.id), ['d']);
  assert.deepEqual(filterProjectItems(items, 'composition').map((item) => item.id), ['c']);
  assert.deepEqual(filterProjectItems(items, 'emitter').map((item) => item.id), ['e']);
  assert.deepEqual(filterProjectItems(items, 'pointsbuilder').map((item) => item.id), ['p']);
});

test('assigns a merged card to the latest indexed type behind the file', () => {
  const items = dedupeProjectItems([
    {
      id: 'composition-copy',
      tool: 'composition',
      filePath: 'D:\\Particles\\Shared.json',
      updatedAt: '2026-08-26T10:00:00Z'
    },
    {
      id: 'emitter-copy',
      tool: 'generator',
      filePath: 'd:/particles/shared.json',
      updatedAt: '2026-08-27T10:00:00Z'
    }
  ]);

  assert.equal(items.length, 1);
  assert.deepEqual(filterProjectItems(items, 'composition'), []);
  assert.deepEqual(filterProjectItems(items, 'generator').map((item) => item.id), ['emitter-copy']);
});
