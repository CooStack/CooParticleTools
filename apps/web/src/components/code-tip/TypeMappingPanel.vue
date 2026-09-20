<script setup lang="ts">
import { nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { installCustomSelects, refreshCustomSelect, refreshCustomSelects } from '../../modules/controls/custom-select.ts';
import { t } from '../../modules/code-tip/i18nZhCN.ts';
import { downloadTextFile } from '../../modules/code-tip/utils.ts';
import { createDefaultMapping, normalizeMappings } from '../../modules/code-tip/mapping-state.ts';
import { usePanelCollection } from '../../modules/code-tip/library-mapping-state.ts';
import { mappingToDts, mappingToKotlinStub, mappingToMarkdown } from '../../modules/code-tip/mappingToDts.ts';
import type { MappingChange, TypeMapping, TypeMappingPanelApi } from '../../modules/code-tip/mapping-types.ts';

const props = defineProps<{ storageKey?: string; initialMappings?: unknown }>();
const emit = defineEmits<{ change: [payload: MappingChange] }>();
const panel = usePanelCollection<TypeMapping>({
  storageKey: props.storageKey || t('mapping.storageKey'),
  property: 'mappings',
  initial: props.initialMappings,
  normalize: normalizeMappings,
  create: createDefaultMapping,
  change: mappings => emit('change', { mappings, dts: mappingToDts(mappings) }),
  importError: t('mapping.importInvalid'),
  loadWarning: 'CodeTip: load type mappings failed'
});
const { items, selectedId, selected, visible } = panel;
const importInput = ref<HTMLInputElement | null>(null);
const typeSelect = ref<HTMLSelectElement | null>(null);

function updateText(field: 'ts' | 'kotlin' | 'description', event: Event): void {
  if ((event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) && selected.value) {
    panel.update(selected.value.id, { [field]: event.target.value });
  }
}
function updateEnabled(id: string, event: Event): void {
  if (event.target instanceof HTMLInputElement) panel.update(id, { enabled: event.target.checked });
}
function updateType(event: Event): void {
  if (event.target instanceof HTMLSelectElement && selected.value) {
    panel.update(selected.value.id, { type: event.target.value === 'template' ? 'template' : 'alias' });
  }
}
function exportMappings(): void {
  downloadTextFile('mapping.json', JSON.stringify({ mappings: panel.getItems() }, null, 2), 'application/json');
}
function exportDocument(): void {
  downloadTextFile('kotlin_mapping.md', mappingToMarkdown(panel.getItems()), 'text/markdown');
}
function exportStub(): void {
  downloadTextFile('kotlin_stub_template.kt', mappingToKotlinStub(panel.getItems()), 'text/plain');
}
onMounted(() => {
  if (typeSelect.value) installCustomSelects(typeSelect.value);
});
watch([selected, visible], async () => {
  await nextTick();
  if (typeSelect.value) refreshCustomSelect(typeSelect.value);
  refreshCustomSelects();
}, { flush: 'post' });
onUnmounted(() => refreshCustomSelects());

const api: TypeMappingPanelApi = {
  getMappings: panel.getItems,
  setMappings: panel.setItems,
  refresh: panel.refresh,
  dispose: panel.dispose
};
defineExpose(api);
</script>

<template>
  <section v-if="visible" class="ct-side-shell">
    <div class="ct-side-header">
      <h3 class="ct-side-title">{{ t('mapping.title') }}</h3>
      <div class="ct-side-actions">
        <button type="button" class="ct-btn ct-btn-primary" @click="panel.add">{{ t('mapping.add') }}</button>
        <button type="button" class="ct-btn" :disabled="!selected" @click="panel.remove">{{ t('mapping.remove') }}</button>
        <button type="button" class="ct-btn" @click="panel.refresh">{{ t('mapping.refresh') }}</button>
        <button type="button" class="ct-btn" @click="exportMappings">{{ t('mapping.exportJson') }}</button>
        <button type="button" class="ct-btn" @click="importInput?.click()">{{ t('mapping.importJson') }}</button>
        <button type="button" class="ct-btn" @click="exportDocument">{{ t('mapping.exportDoc') }}</button>
        <button type="button" class="ct-btn" @click="exportStub">{{ t('mapping.exportStub') }}</button>
      </div>
      <!-- File, text and binary controls retain the original shared CodeTip theme classes. -->
      <input ref="importInput" type="file" accept="application/json,.json" class="ct-hidden-input" @change="panel.importFile"/>
    </div>
    <div class="ct-side-body">
      <div class="ct-side-list">
        <div v-if="items.length === 0" class="ct-side-empty">{{ t('common.noData') }}</div>
        <label v-for="(item, index) in items" :key="`${item.id}:${index}`" class="ct-side-item" :class="{ 'is-active': item.id === selectedId }">
          <input type="radio" name="ct-type-mapping-pick" :checked="item.id === selectedId" :aria-label="item.ts || '?'" @change="panel.select(item.id)"/>
          <input type="checkbox" :checked="item.enabled" :aria-label="`${t('typeLibrary.itemEnabled')} ${item.ts || '?'}`" @change="updateEnabled(item.id, $event)"/>
          <span class="ct-side-item-label">[{{ t(item.type === 'template' ? 'mapping.typeTemplate' : 'mapping.typeAlias') }}] {{ item.ts || '?' }} -&gt; {{ item.kotlin || '?' }}</span>
        </label>
      </div>
      <div class="ct-side-editor">
        <label class="ct-field-label">{{ t('mapping.fieldType') }}</label>
        <select ref="typeSelect" class="ct-field-input" data-shared-select :value="selected?.type || 'alias'" :disabled="!selected"
          :aria-label="t('mapping.fieldType')" @change="updateType">
          <option value="alias">{{ t('mapping.typeAlias') }}</option>
          <option value="template">{{ t('mapping.typeTemplate') }}</option>
        </select>
        <label class="ct-checkbox-line">
          <input type="checkbox" :disabled="!selected" :checked="selected?.enabled || false" @change="selected && updateEnabled(selected.id, $event)"/>
          <span>{{ t('typeLibrary.itemEnabled') }}</span>
        </label>
        <label class="ct-field-label">{{ t('mapping.fieldTs') }}</label>
        <input type="text" class="ct-field-input" :disabled="!selected" :value="selected?.ts || ''" :aria-label="t('mapping.fieldTs')"
          :placeholder="t(selected?.type === 'template' ? 'mapping.placeholderTsTemplate' : 'mapping.placeholderTsAlias')" @input="updateText('ts', $event)"/>
        <label class="ct-field-label">{{ t('mapping.fieldKotlin') }}</label>
        <input type="text" class="ct-field-input" :disabled="!selected" :value="selected?.kotlin || ''" :aria-label="t('mapping.fieldKotlin')"
          :placeholder="t(selected?.type === 'template' ? 'mapping.placeholderKotlinTemplate' : 'mapping.placeholderKotlinAlias')" @input="updateText('kotlin', $event)"/>
        <label class="ct-field-label">{{ t('mapping.fieldDescription') }}</label>
        <textarea class="ct-field-textarea" :disabled="!selected" :value="selected?.description || ''" :aria-label="t('mapping.fieldDescription')"
          :placeholder="t('mapping.placeholderDescription')" @input="updateText('description', $event)"></textarea>
      </div>
    </div>
  </section>
</template>

<style src="../../../public/editors/assets/shared/css/custom-select.css"></style>

<style scoped>
.ct-side-editor :deep(.cp-select-trigger) {
  min-height: 36px;
  height: 36px;
  padding: 8px;
  border-color: var(--ct-border-strong);
  border-radius: 8px;
  color: var(--ct-text);
  background: var(--ct-card);
  font-family: "JetBrains Mono", ui-monospace, monospace;
}

/* The shared enhancer portals its popup to body, outside the component scope. */
:global(.ct-demo-page .cp-select-panel) {
  --panel: var(--ct-card);
  --line2: var(--ct-border-strong);
  --text: var(--ct-text);
  --muted: var(--ct-muted);
  --accent: var(--ct-accent);
  --accent-ink: var(--ct-card);
  --radius2: 8px;
  --radius3: 8px;
}
</style>
