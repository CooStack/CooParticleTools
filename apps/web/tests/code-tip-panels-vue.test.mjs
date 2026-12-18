import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createRenderer, nextTick } from 'vue';
import { normalizeLibraries, createDefaultLibrary } from '../src/modules/code-tip/library-state.ts';
import { normalizeMappings, createDefaultMapping } from '../src/modules/code-tip/mapping-state.ts';
import { parsePanelImport, readPanelCollection, usePanelCollection } from '../src/modules/code-tip/library-mapping-state.ts';
import { mappingToDts, mappingToMarkdown, mappingToKotlinStub } from '../src/modules/code-tip/mappingToDts.ts';

test('library normalization and defaults preserve valid fields, enabled semantics and fallback filenames', () => {
  assert.deepEqual(normalizeLibraries(null), []);
  assert.deepEqual(normalizeLibraries([null, {}, { name: 3 }, {
    id: 'a', name: '  api.d.ts  ', content: 'declare const a: number;', enabled: false
  }, { id: 'b', name: ' ', content: 7, enabled: 0 }]), [
    { id: 'a', name: 'api.d.ts', content: 'declare const a: number;', enabled: false },
    { id: 'b', name: 'custom-2.d.ts', content: '', enabled: true }
  ]);
  const first = createDefaultLibrary(), second = createDefaultLibrary();
  assert.notEqual(first.id, second.id);
  assert.match(first.name, /^custom-\d+\.d\.ts$/);
  assert.equal(first.content, 'declare const demoValue: string;');
  assert.equal(first.enabled, true);
});

test('mapping normalization and default data retain alias/template behavior', () => {
  assert.deepEqual(normalizeMappings([null, { ts: 'missing' }]), []);
  assert.deepEqual(normalizeMappings([
    { id: 'a', type: 'template', ts: ' List<${T}> ', kotlin: ' List<${T}> ', description: ' d ', enabled: false },
    { ts: ' Vec3 ', kotlin: ' Vec3d ', type: 'invalid', description: 42 }
  ], index => `test-${index}`), [
    { id: 'a', type: 'template', ts: 'List<${T}>', kotlin: 'List<${T}>', description: 'd', enabled: false },
    { id: 'test-1', type: 'alias', ts: 'Vec3', kotlin: 'Vec3d', description: '42', enabled: true }
  ]);
  const item = createDefaultMapping();
  assert.equal(item.ts, 'Vec3');
  assert.equal(item.kotlin, 'net.minecraft.util.math.Vec3d');
  assert.equal(item.description, 'MC 风格三维向量');
  assert.equal(item.type, 'alias');
  assert.equal(item.enabled, true);
});

test('imports validate payload shape; storage reads use exact collection properties', () => {
  assert.throws(() => parsePanelImport('{"libs":{}}', 'libs', normalizeLibraries, 'invalid'), /invalid/);
  assert.throws(() => parsePanelImport('{"other":[]}', 'mappings', normalizeMappings, 'invalid'), /invalid/);
  assert.throws(() => parsePanelImport('not JSON', 'libs', normalizeLibraries, 'invalid'), SyntaxError);
  assert.deepEqual(parsePanelImport('{"libs":[]}', 'libs', normalizeLibraries, 'invalid'), []);
  const storage = { getItem(key) { assert.equal(key, 'code_tip.type_mapping.v1'); return '{"mappings":[{"id":"x","ts":"A","kotlin":"B"}]}'; } };
  const entries = readPanelCollection(storage, 'code_tip.type_mapping.v1', 'mappings', normalizeMappings, 'warning');
  assert.equal(entries[0].id, 'x');
  assert.deepEqual(readPanelCollection({ getItem: () => null }, 'x', 'libs', normalizeLibraries, 'warning'), []);
});

test('DTS output preserves aliases, reserved namespace, templates, disabled filtering and trailing newline', () => {
  const mappings = [
    { ts: 'Vec3', kotlin: 'Vec3d', description: 'vector' },
    { ts: 'Array', kotlin: 'KArray' },
    { type: 'template', ts: 'List<${T}>', kotlin: 'List<${T}>' },
    { type: 'template', ts: 'Map<${K}, ${V}>', kotlin: 'Map<${K}, ${V}>' },
    { ts: 'Hidden', kotlin: 'HiddenK', enabled: false },
    { ts: 'invalid-name', kotlin: 'Invalid' },
    { type: 'template', ts: 'Bad<T>', kotlin: 'Bad<T>' }
  ];
  const dts = mappingToDts(mappings);
  assert.match(dts, /^\/\/ 由映射表自动生成，用于编辑器补全提示。\n\ndeclare namespace TypeMappingDocs \{/);
  assert.match(dts, /type Vec3 = unknown;/);
  assert.match(dts, /type Array_Alias = unknown;/);
  assert.match(dts, /type List<\$T> = \$T\[\];/);
  assert.match(dts, /type Map_Template<\$K, \$V> = Record<\$K, \$V>;/);
  assert.doesNotMatch(dts, /Hidden/);
  assert.match(dts, /无法生成别名/);
  assert.match(dts, /无法生成模板/);
  assert.equal(dts.endsWith('\n'), true);
  assert.match(mappingToDts([{ type: 'template', ts: 'Other<${T}>', kotlin: 'Other' }]), /type Other<\$T> = unknown;/);
  assert.match(mappingToMarkdown(mappings), /\| 否 \| 简单映射 \| `Hidden`/);
  assert.match(mappingToKotlinStub(mappings), /"Hidden" to "HiddenK"/);
  assert.equal(mappingToMarkdown([]), '# Kotlin / TypeScript 映射说明\n\n| 启用 | 类型 | TS | Kotlin | 说明 |\n| --- | --- | --- | --- | --- |\n| - | - | - | - | 暂无映射 | \n');
  assert.equal(mappingToKotlinStub([]), '// 自动生成的 Kotlin 映射骨架（示例）\npackage code.tip.mapping\n\nobject TypeMappingRegistry {\n    // 暂无映射\n}\n');
});

test('Vue collection state emits cloned payloads, prefers stored data, selects next/previous on removal and stops after disposal', async () => {
  const storage = new Map([['test', JSON.stringify({ libs: [{ id: 'stored', name: 'stored.d.ts', enabled: false }] })]]);
  const previous = globalThis.localStorage;
  globalThis.localStorage = { getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, value) };
  const renderer = createRenderer({
    createComment: () => ({}), createElement: () => ({}), createText: () => ({}),
    insert() {}, remove() {}, patchProp() {}, setElementText() {}, setText() {},
    parentNode: () => null, nextSibling: () => null
  });
  let panel;
  const events = [];
  const app = renderer.createApp({
    setup() {
      panel = usePanelCollection({
        storageKey: 'test', property: 'libs', initial: [{ id: 'initial', name: 'initial.d.ts' }],
        normalize: normalizeLibraries, create: createDefaultLibrary, change: items => events.push(items),
        importError: 'invalid', loadWarning: 'warning'
      });
      return () => null;
    }
  });
  try {
    app.mount({});
    assert.equal(events.length, 1);
    assert.equal(panel.selected.value.id, 'stored');
    events[0][0].name = 'external mutation';
    assert.equal(panel.selected.value.name, 'stored.d.ts');
    panel.setItems([{ id: 'a', name: 'a' }, { id: 'b', name: 'b' }, { id: 'c', name: 'c' }]);
    const count = events.length;
    panel.select('b');
    assert.equal(events.length, count, 'selection alone does not emit or save');
    panel.remove();
    assert.equal(panel.selected.value.id, 'c');
    panel.remove();
    assert.equal(panel.selected.value.id, 'a');
    panel.update('a', { enabled: false, content: 'declare let a: number;' });
    assert.equal(JSON.parse(storage.get('test')).libs[0].enabled, false);
    const copy = panel.getItems();
    copy[0].content = 'bad';
    assert.equal(panel.selected.value.content, 'declare let a: number;');
    panel.remove();
    assert.equal(panel.selected.value, null);
    panel.add();
    assert.equal(panel.items.value.length, 1);
    panel.refresh();
    const finalCount = events.length;
    panel.dispose();
    panel.setItems([]);
    panel.refresh();
    await nextTick();
    assert.equal(panel.visible.value, false);
    assert.equal(events.length, finalCount);
    app.unmount();
  } finally {
    globalThis.localStorage = previous;
  }
});

test('panel templates own their state/events and preserve original shell classes without DOM controllers', async () => {
  for (const name of ['TypeLibraryPanel', 'TypeMappingPanel']) {
    const source = await readFile(new URL(`../src/components/code-tip/${name}.vue`, import.meta.url), 'utf8');
    assert.match(source, /<script setup lang="ts">/);
    assert.match(source, /defineExpose\(api\)/);
    assert.match(source, /defineEmits/);
    for (const cls of ['ct-side-shell', 'ct-side-header', 'ct-side-actions', 'ct-side-body', 'ct-side-list', 'ct-side-editor']) assert.ok(source.includes(cls));
    assert.doesNotMatch(source, /innerHTML|createElement|querySelector|@ts-nocheck|\bany\b/);
  }
});
