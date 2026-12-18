import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { documentDefinition } from './editor-migration-helpers.mjs';
import {
  installStoragePrefixPatch,
  migratePointsBuilderSharedStorage,
  POINTS_BUILDER_SHARED_STORAGE_KEYS
} from '../src/modules/pointsbuilder/editor/storage-context.ts';
import {
  getAutoStateStorageKey,
  loadAutoState,
  saveAutoState
} from '../src/modules/pointsbuilder/editor/io.ts';
import { GENERATOR_POINTS_BUILDER_KOTLIN_END_KEY } from '../src/modules/generator/pointsbuilder-bridge.js';

const EXPECTED_SHARED_KEYS = [
  'pb_settings_v1',
  'pb_presets_v1',
  'pb_preset_groups_v1',
  'pb_hotkeys_v2',
  'pb_layout_v1',
  'pb_root_filter_v2',
  'pb_theme_v2'
];
const EXPECTED_CONTEXT_KEYS = [
  'pb_state_v1',
  'pb_project_name_v1',
  'pb_kotlin_end_v1',
  'pb_comp_context_v1'
];

class MemoryStorage {
  constructor() {
    this.values = new Map();
  }

  getItem(key) {
    return this.values.has(String(key)) ? this.values.get(String(key)) : null;
  }

  setItem(key, value) {
    this.values.set(String(key), String(value));
  }

  removeItem(key) {
    this.values.delete(String(key));
  }
}

function createContextStorage(prefix) {
  const originalStorage = globalThis.Storage;
  class ContextStorage extends MemoryStorage {}
  globalThis.Storage = ContextStorage;
  try {
    installStoragePrefixPatch({
      prefix,
      guardProperty: `__testPatched_${prefix}`,
      sharedKeys: POINTS_BUILDER_SHARED_STORAGE_KEYS
    });
    return new ContextStorage();
  } finally {
    globalThis.Storage = originalStorage;
  }
}

test('PointsBuilder presets and settings stay global while project state stays contextual', () => {
  assert.deepEqual([...POINTS_BUILDER_SHARED_STORAGE_KEYS], EXPECTED_SHARED_KEYS);

  for (const prefix of ['egpb_', 'cpb_']) {
    const storage = createContextStorage(prefix);
    for (const key of EXPECTED_SHARED_KEYS) {
      storage.setItem(key, key);
      assert.equal(storage.getItem(key), key);
      assert.equal(storage.values.get(key), key);
      assert.equal(storage.values.has(`${prefix}${key}`), false);
      storage.removeItem(key);
      assert.equal(storage.values.has(key), false);
    }

    for (const key of EXPECTED_CONTEXT_KEYS) {
      storage.setItem(key, key);
      assert.equal(storage.getItem(key), key);
      assert.equal(storage.values.get(`${prefix}${key}`), key);
      assert.equal(storage.values.has(key), false);
      storage.removeItem(key);
      assert.equal(storage.values.has(`${prefix}${key}`), false);
    }
  }
});

test('embedded contexts migrate legacy scoped preferences only when no global value exists', () => {
  const storage = new MemoryStorage();
  storage.setItem('egpb_pb_settings_v1', 'emitter-settings');
  storage.setItem('egpb_pb_presets_v1', 'emitter-presets');
  storage.setItem('pb_presets_v1', 'global-presets');
  storage.setItem('egpb_pb_kotlin_end_v1', 'clone');

  migratePointsBuilderSharedStorage({
    prefix: 'egpb_',
    storage,
    sharedKeys: EXPECTED_SHARED_KEYS
  });

  assert.equal(storage.getItem('pb_settings_v1'), 'emitter-settings');
  assert.equal(storage.getItem('egpb_pb_settings_v1'), null);
  assert.equal(storage.getItem('pb_presets_v1'), 'global-presets');
  assert.equal(storage.getItem('egpb_pb_presets_v1'), null);
  assert.equal(storage.getItem('egpb_pb_kotlin_end_v1'), 'clone');
  assert.equal(storage.getItem('pb_kotlin_end_v1'), null);
});

test('Composition PointsBuilder drafts are isolated by card and target', () => {
  const previousStorage = globalThis.localStorage;
  const previousContext = globalThis.__PB_EDITOR_CONTEXT;
  const storage = new MemoryStorage();
  globalThis.localStorage = storage;
  try {
    const state = (value) => ({
      root: { id: 'root', kind: 'ROOT', children: [{ id: value, kind: 'add_point', x: value, y: 0, z: 0 }] }
    });
    globalThis.__PB_EDITOR_CONTEXT = { cardId: 'card-2', target: 'root', compositionRevision: 'r2' };
    assert.equal(saveAutoState(state('card-2')), true);
    globalThis.__PB_EDITOR_CONTEXT = { cardId: 'card-3', target: 'root', compositionRevision: 'r3' };
    assert.equal(saveAutoState(state('card-3')), true);

    const card2Key = getAutoStateStorageKey({ cardId: 'card-2', target: 'root' });
    const card3Key = getAutoStateStorageKey({ cardId: 'card-3', target: 'root' });
    assert.notEqual(card2Key, card3Key);
    assert.ok(storage.getItem(card2Key));
    assert.ok(storage.getItem(card3Key));

    globalThis.__PB_EDITOR_CONTEXT = { cardId: 'card-2', target: 'root', compositionRevision: 'r2' };
    assert.equal(loadAutoState().root.children[0].id, 'card-2');
    globalThis.__PB_EDITOR_CONTEXT = { cardId: 'card-3', target: 'root', compositionRevision: 'r3' };
    assert.equal(loadAutoState().root.children[0].id, 'card-3');
  } finally {
    globalThis.localStorage = previousStorage;
    globalThis.__PB_EDITOR_CONTEXT = previousContext;
  }
});

test('embedded PointsBuilder contexts use the program-wide storage key set', async () => {
  const [
    emitterBootstrap,
    compositionBootstrap,
    generatorPage,
    pointsBuilderMain,
    pointsBuilderEntry,
    compositionEntry
  ] = await Promise.all([
    readFile(new URL('../src/modules/pointsbuilder/editor/emitter-context.ts', import.meta.url), 'utf8'),
    readFile(new URL('../src/modules/pointsbuilder/editor/composition-context.ts', import.meta.url), 'utf8'),
    readFile(new URL('../src/pages/GeneratorPointsBuilderPage.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/modules/pointsbuilder/editor/main.ts', import.meta.url), 'utf8'),
    readFile(new URL('../src/modules/pointsbuilder/editor/pointsbuilder.entry.ts', import.meta.url), 'utf8'),
    readFile(new URL('../src/modules/pointsbuilder/editor/composition.entry.ts', import.meta.url), 'utf8')
  ]);

  for (const source of [emitterBootstrap, compositionBootstrap]) {
    assert.match(source, /migratePointsBuilderSharedStorage\(/);
    assert.match(source, /sharedKeys:\s*POINTS_BUILDER_SHARED_STORAGE_KEYS/);
    assert.match(source, /from "\.\/storage-context\.ts"/);
  }
  assert.equal(GENERATOR_POINTS_BUILDER_KOTLIN_END_KEY, 'egpb_pb_kotlin_end_v1');
  assert.match(
    generatorPage,
    /localStorage\.setItem\(GENERATOR_POINTS_BUILDER_KOTLIN_END_KEY,\s*snapshot\.kotlinEndMode\)/
  );
  assert.match(pointsBuilderMain, /if \(normalized\) delete normalized\.presets/);
  assert.match(pointsBuilderMain, /const sharedPresets = hasSharedPresetList \? loadPresetList\(\) : \[\];/);
  assert.match(pointsBuilderMain, /presetList = dedupePresetList\(\[\.\.\.sharedPresets, \.\.\.legacyStatePresets\]\)/);
  assert.match(pointsBuilderMain, /if \(!displaySession && hadLegacyStatePresets && legacyPresetMigrationComplete\) saveAutoState\(state\)/);
  assert.doesNotMatch(pointsBuilderMain, /state\.presets\s*=/);
  // Both entries resolve the same TypeScript module; Vite fingerprints it once.
  const mainImport = (source) => source.match(/import\s*(?:\(\s*)?["'](\.\/main\.ts)["']/)?.[1];
  const entryMain = mainImport(pointsBuilderEntry);
  assert.ok(entryMain, 'the PointsBuilder entry must load main.ts');
  assert.equal(
    mainImport(compositionEntry),
    entryMain,
    'both PointsBuilder entries must load the same main.ts module'
  );
  assert.equal(documentDefinition('pointsbuilder.html').entry, 'pointsbuilder/editor/pointsbuilder.entry');
  assert.equal(documentDefinition('composition_pointsbuilder.html').entry, 'pointsbuilder/editor/composition.entry');
});

test('PointsBuilder preset actions live on the preset page', async () => {
  const [pointsBuilderHtml, compositionHtml] = await Promise.all([
    readFile(new URL('../src/pages/pointsbuilder/PointsBuilderEditor.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/pages/pointsbuilder/PointsBuilderEditor.vue', import.meta.url), 'utf8')
  ]);

  for (const source of [pointsBuilderHtml, compositionHtml]) {
    assert.doesNotMatch(source, /id="btnExportPresets"/);
    assert.doesNotMatch(source, /id="btnImportPresets"/);
    assert.match(source, /class="preset-library-head"[\s\S]*id="btnPresetExportZip"/);
    assert.match(source, /class="preset-library-head"[\s\S]*id="btnPresetImportFolder"/);
    assert.match(source, /class="preset-library-head"[\s\S]*id="btnPresetImportZip"/);
  }
});

test('PointsBuilder child group creation preserves an explicit default-group parent', async () => {
  const source = await readFile(
    new URL('../src/modules/pointsbuilder/editor/main.ts', import.meta.url),
    'utf8'
  );
  const createGroupStart = source.indexOf('function createPresetGroup(rawName = "", parentGroup = "", options = {})');
  const dragSourceStart = source.indexOf('function getPresetGroupDragSource', createGroupStart);
  const createGroupSource = source.slice(createGroupStart, dragSourceStart);

  assert.match(
    createGroupSource,
    /const normalizedParent = normalizePresetGroup\(parentGroup\);\s+const parent = normalizedParent \? getPresetGroupLabel\(normalizedParent\) : "";/
  );
  assert.doesNotMatch(createGroupSource, /isDefaultPresetGroup\(parentLabel\) \? "" : parentLabel/);
});
