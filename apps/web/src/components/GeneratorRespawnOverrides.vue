<script setup>
import { ref, watch } from 'vue';
import GeneratorTemplateFields from './GeneratorTemplateFields.vue';
import NumericInput from './NumericInput.vue';
import { respawnTemplate, RESPAWN_OVERRIDE_PATHS, readTemplatePath } from '../modules/generator/death-respawn.js';
const props = defineProps({ project: { type: Object, required: true }, successor: { type: Object, required: true },
  fieldComponent: { type: [Object, Function], required: true }, colorComponent: { type: [Object, Function], required: true } });
const draft = ref(null);
let previous = '';
const json = value => JSON.stringify(value);
watch(() => json([props.project.emitters.find(c => c.id === props.successor.templateId), props.successor.overrides, props.successor.bindings]), () => {
  const next = respawnTemplate(props.project, props.successor);
  previous = json(next);
  draft.value = next;
}, { immediate: true });
watch(draft, value => {
  const old = JSON.parse(previous || 'null');
  if (!old || !value || previous === json(value)) return;
  previous = json(value);
  for (const path of RESPAWN_OVERRIDE_PATHS) {
    const next = readTemplatePath(value, path);
    if (next !== undefined && json(next) !== json(readTemplatePath(old, path))) props.successor.overrides[path] = JSON.parse(json(next));
  }
  if (json(old.bindings) !== json(value.bindings)) {
    props.successor.bindings ||= {};
    for (const path of new Set([...Object.keys(old.bindings || {}), ...Object.keys(value.bindings || {})])) {
      if (old.bindings?.[path] !== value.bindings?.[path]) props.successor.bindings[path] = value.bindings?.[path] || '';
    }
  }
}, { deep: true });
function reset(path) {
  delete props.successor.overrides[path];
  for (const key of Object.keys(props.successor.bindings || {})) if (key === path || key.startsWith(`${path}.`)) delete props.successor.bindings[key];
}
</script>

<template>
  <div v-if='draft' class='respawn-overrides'>
    <label class='field'><span>初始年龄（模板克隆后重置为 0）</span><NumericInput :model-value='successor.overrides.age ?? 0' :min='0' :step='1' integer @update:model-value='successor.overrides.age = $event' /></label>
    <GeneratorTemplateFields :card='draft' :project='project' :field-component='fieldComponent' :color-component='colorComponent' />
    <div v-if='Object.keys(successor.overrides).length' class='override-reset'>
      <span>独立覆盖</span>
      <button v-for='path in Object.keys(successor.overrides)' :key='path' class='btn small' :title='`恢复模板属性 ${path}`' @click='reset(path)'>{{ path }} ×</button>
      <button class='btn small' @click='successor.overrides = {}; successor.bindings = {}'>恢复全部模板属性</button>
    </div>
  </div>
</template>

<style scoped>
.respawn-overrides { display: grid; gap: var(--control-gap, 8px); min-width: 0; }
.field { display: grid; gap: 4px; }
.override-reset { display: flex; flex-wrap: wrap; gap: 6px; min-width: 0; }
.override-reset button { overflow-wrap: anywhere; }
</style>
