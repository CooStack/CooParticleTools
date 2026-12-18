import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { createContext, runInContext } from 'node:vm';
import test from 'node:test';
import { compileScript, parse } from 'vue/compiler-sfc';

const source = readFileSync(new URL('../src/components/CollapsibleCard.vue', import.meta.url), 'utf8');
const { descriptor, errors } = parse(source);
function fixture(modelValue) {
  const props = { title: '', modelValue };
  const events = [], watchers = [];
  const context = createContext({
    defineProps: () => props,
    defineEmits: () => (...args) => events.push(args),
    computed: callback => ({ get value() { return callback(); } }),
    ref: value => ({ value }),
    watch: (_source, callback) => watchers.push(callback),
    useId: () => 'test-id',
  });
  const script = stripTypeScriptTypes(descriptor.scriptSetup.content).replace(/^import .*?;\s*$/gm, '');
  const api = runInContext(`${script}\n({ toggle, isOpen })`, context);
  return {
    api, props, events,
    update(value) { props.modelValue = value; watchers.forEach(callback => callback(value)); },
  };
}

test('CollapsibleCard is a typed SFC and keeps the keyboard and slot contracts', () => {
  assert.deepEqual(errors, []);
  assert.equal(descriptor.scriptSetup.lang, 'ts');
  assert.doesNotThrow(() => compileScript(descriptor, { id: 'collapsible-test' }));
  assert.doesNotMatch(descriptor.scriptSetup.content, /\bany\b|@ts-(?:ignore|nocheck|expect-error)/);
  assert.match(descriptor.template.content, /:aria-expanded="isOpen"/);
  assert.match(descriptor.template.content, /:aria-controls="bodyId"/);
  assert.match(descriptor.template.content, /:inert="!isOpen"/);
  assert.match(descriptor.template.content, /<slot name="title"/);
  assert.match(descriptor.template.content, /<slot name="actions"/);
});

test('uncontrolled card starts open and emits boolean update/change in order', () => {
  const { api, events } = fixture(undefined);
  assert.equal(api.isOpen.value, true);
  api.toggle();
  assert.equal(api.isOpen.value, false);
  assert.deepEqual(events, [['update:modelValue', false], ['change', false]]);
  api.toggle();
  assert.equal(api.isOpen.value, true);
  assert.deepEqual(events.slice(2), [['update:modelValue', true], ['change', true]]);
});

test('controlled state follows the parent and preserves its last value when released', () => {
  const { api, events, update } = fixture(false);
  api.toggle();
  assert.equal(api.isOpen.value, false);
  assert.deepEqual(events, [['update:modelValue', true], ['change', true]]);
  update(true);
  assert.equal(api.isOpen.value, true);
  update(undefined);
  api.toggle();
  assert.equal(api.isOpen.value, false);
});

