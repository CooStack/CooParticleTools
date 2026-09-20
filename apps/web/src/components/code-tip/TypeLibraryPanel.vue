<script setup lang="ts">
import { ref, watch } from 'vue';
import { t } from '../../modules/code-tip/i18nZhCN.ts';
import { downloadTextFile } from '../../modules/code-tip/utils.ts';
import { createDefaultLibrary, normalizeLibraries } from '../../modules/code-tip/library-state.ts';
import { usePanelCollection } from '../../modules/code-tip/library-mapping-state.ts';
import type { TypeLibrary, TypeLibraryPanelApi } from '../../modules/code-tip/library-types.ts';

const props = defineProps<{ storageKey?: string; initialLibs?: unknown }>();
const emit = defineEmits<{ change: [libraries: TypeLibrary[]] }>();
const panel = usePanelCollection<TypeLibrary>({
  storageKey: props.storageKey || t('typeLibrary.storageKey'),
  property: 'libs',
  initial: props.initialLibs,
  normalize: normalizeLibraries,
  create: createDefaultLibrary,
  change: libraries => emit('change', libraries),
  importError: t('typeLibrary.importInvalid'),
  loadWarning: 'CodeTip: load type libraries failed'
});
const { items, selectedId, selected, visible } = panel;
const importInput = ref<HTMLInputElement | null>(null);
const nameDraft = ref(selected.value?.name || '');
watch(selectedId, () => { nameDraft.value = selected.value?.name || ''; }, { flush: 'sync' });

function updateName(event: Event): void {
  if (!(event.target instanceof HTMLInputElement) || !selected.value) return;
  nameDraft.value = event.target.value;
  panel.update(selected.value.id, { name: nameDraft.value.trim() || selected.value.name });
}
function updateContent(event: Event): void {
  if (event.target instanceof HTMLTextAreaElement && selected.value) {
    panel.update(selected.value.id, { content: event.target.value });
  }
}
function updateEnabled(id: string, event: Event): void {
  if (event.target instanceof HTMLInputElement) panel.update(id, { enabled: event.target.checked });
}
function exportLibraries(): void {
  downloadTextFile('type_libraries.json', JSON.stringify({ libs: panel.getItems() }, null, 2), 'application/json');
}
async function importLibraries(event: Event): Promise<void> {
  await panel.importFile(event);
  nameDraft.value = selected.value?.name || '';
}
const api: TypeLibraryPanelApi = {
  getLibraries: panel.getItems,
  setLibraries(libraries: unknown) {
    panel.setItems(libraries);
    nameDraft.value = selected.value?.name || '';
  },
  refresh: panel.refresh,
  dispose: panel.dispose
};
defineExpose(api);
</script>

<template>
  <section v-if="visible" class="ct-side-shell">
    <div class="ct-side-header">
      <h3 class="ct-side-title">{{ t('typeLibrary.title') }}</h3>
      <div class="ct-side-actions">
        <button type="button" class="ct-btn ct-btn-primary" @click="panel.add">{{ t('typeLibrary.add') }}</button>
        <button type="button" class="ct-btn" :disabled="!selected" @click="panel.remove">{{ t('typeLibrary.remove') }}</button>
        <button type="button" class="ct-btn" @click="panel.refresh">{{ t('typeLibrary.refresh') }}</button>
        <button type="button" class="ct-btn" @click="exportLibraries">{{ t('typeLibrary.exportJson') }}</button>
        <button type="button" class="ct-btn" @click="importInput?.click()">{{ t('typeLibrary.importJson') }}</button>
      </div>
      <!-- File, text and binary controls have no shared wrapper; retain their existing theme classes. -->
      <input ref="importInput" type="file" accept="application/json,.json" class="ct-hidden-input" @change="importLibraries"/>
    </div>
    <div class="ct-side-body">
      <div class="ct-side-list">
        <div v-if="items.length === 0" class="ct-side-empty">{{ t('typeLibrary.empty') }}</div>
        <label v-for="(item, index) in items" :key="`${item.id}:${index}`" class="ct-side-item" :class="{ 'is-active': item.id === selectedId }">
          <input type="radio" name="ct-type-lib-pick" :checked="item.id === selectedId" :aria-label="item.name" @change="panel.select(item.id)"/>
          <input type="checkbox" :checked="item.enabled" :aria-label="`${t('typeLibrary.itemEnabled')} ${item.name}`" @change="updateEnabled(item.id, $event)"/>
          <span class="ct-side-item-label">{{ item.name }}</span>
        </label>
      </div>
      <div class="ct-side-editor">
        <label class="ct-field-label">{{ t('typeLibrary.itemName') }}</label>
        <input type="text" class="ct-field-input" :placeholder="t('typeLibrary.placeholderName')" :aria-label="t('typeLibrary.itemName')"
          :disabled="!selected" :value="nameDraft" @input="updateName"/>
        <label class="ct-checkbox-line">
          <input type="checkbox" :disabled="!selected" :checked="selected?.enabled || false" @change="selected && updateEnabled(selected.id, $event)"/>
          <span>{{ t('typeLibrary.itemEnabled') }}</span>
        </label>
        <label class="ct-field-label">{{ t('typeLibrary.itemContent') }}</label>
        <textarea class="ct-field-textarea" :placeholder="t('typeLibrary.placeholderContent')" :aria-label="t('typeLibrary.itemContent')"
          :disabled="!selected" :value="selected?.content || ''" @input="updateContent"></textarea>
      </div>
    </div>
  </section>
</template>
