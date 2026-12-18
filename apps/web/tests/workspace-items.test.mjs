import assert from 'node:assert/strict';
import test from 'node:test';
import { buildWorkspaceItems, filterWorkspaceItems } from '../src/modules/projects/workspace-items.js';

test('merges indexed projects and recent paths into one list without duplicate open targets', () => {
  const items = buildWorkspaceItems([
    { id: 'a', tool: 'composition', name: 'Meteor', filePath: 'D:\\Projects\\Meteor.json' }
  ], [
    { filePath: 'd:/projects/meteor.json' },
    { filePath: 'D:\\Projects\\Other.json' },
    { filePath: 'd:/projects/other.json' },
    { name: 'Invalid recent file' }
  ]);
  assert.equal(items.length, 2);
  assert.equal(items[0].source, 'index');
  assert.equal(items[0].indexRecords.length, 1);
  assert.equal(items[1].name, 'Other.json');
  assert.equal(items[1].source, 'recent');
});

test('preserves different files with the same name and independent local records', () => {
  const items = buildWorkspaceItems([
    { id: 'a', tool: 'composition', name: 'Same' },
    { id: 'b', tool: 'composition', name: 'Same' }
  ], [{ filePath: 'D:/a/Same.json' }, { filePath: 'D:/b/Same.json' }]);
  assert.equal(items.length, 4);
  assert.equal(new Set(items.map((item) => item.key)).size, 4);
});

test('searches names and paths and combines search with type filtering', () => {
  const items = buildWorkspaceItems([
    { id: 'a', tool: 'generator', name: 'Meteor', filePath: 'D:/Particles/a.json' },
    { id: 'b', tool: 'composition', name: 'Meteor' }
  ], [{ filePath: 'D:/Particles/Meteor.json' }]);
  assert.equal(filterWorkspaceItems(items, { query: ' METEOR ' }).length, 3);
  assert.equal(filterWorkspaceItems(items, { query: 'particles' }).length, 2);
  assert.equal(filterWorkspaceItems(items, { query: 'meteor', type: 'emitter' }).length, 1);
  assert.equal(filterWorkspaceItems(items, { query: 'missing' }).length, 0);
  assert.equal(filterWorkspaceItems(items).length, 3);
});

test('recent display files are filterable even before indexing', () => {
  const items = buildWorkspaceItems([], [{ filePath: 'D:/Effects/Sword.CPD' }, { filePath: 'D:/Effects/Sword.cp' }]);
  assert.deepEqual(filterWorkspaceItems(items, { type: 'display' }).map(item => item.name), ['Sword.CPD']);
});
