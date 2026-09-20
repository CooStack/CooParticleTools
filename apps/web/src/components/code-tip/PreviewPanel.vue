<script setup lang="ts">
import { ref, watch } from 'vue';
import { t } from '../../modules/code-tip/i18nZhCN';
import type { ConsoleRow, PanelStatus } from '../../modules/code-tip/presentation';

const props = defineProps<{ status: PanelStatus; rows: ConsoleRow[] }>();
defineEmits<{ clearConsole: [] }>();
const host = ref<HTMLDivElement | null>(null);
const list = ref<HTMLUListElement | null>(null);
watch(() => props.rows.length, () => {
  if (list.value) list.value.scrollTop = list.value.scrollHeight;
}, { flush: 'post' });
defineExpose({ host });
</script>

<template>
  <section class="ct-preview-shell">
    <div class="ct-preview-header">
      <span class="ct-preview-title">{{ t('preview.title') }}</span>
      <span class="ct-runtime-status" :class="`ct-runtime-${status.tone}`">{{ status.message }}</span>
      <button type="button" class="ct-btn" @click="$emit('clearConsole')">{{ t('preview.clearConsole') }}</button>
    </div>
    <div ref="host" class="ct-preview-host"></div>
    <section class="ct-console-panel">
      <div class="ct-console-header">{{ t('preview.consoleTitle') }}</div>
      <ul ref="list" class="ct-console-list">
        <li v-for="row in rows" :key="row.id" class="ct-console-item" :class="`ct-console-${row.level}`">{{ row.text }}</li>
      </ul>
    </section>
  </section>
</template>
