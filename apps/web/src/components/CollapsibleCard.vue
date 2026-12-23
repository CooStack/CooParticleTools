<template>
  <section class="collapsible-card" :class="{ 'collapsible-card--closed': !isOpen }">
    <header class="collapsible-card__header">
      <button
        class="collapsible-card__toggle"
        type="button"
        :aria-expanded="isOpen"
        :aria-controls="bodyId"
        @click="toggle"
      >
        <svg class="collapsible-card__chevron" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg>
        <span class="collapsible-card__title"><slot name="title">{{ title }}</slot></span>
      </button>
      <div v-if="$slots.actions" class="collapsible-card__actions" @click.stop>
        <slot name="actions" />
      </div>
    </header>
    <div :id="bodyId" class="editor-fold" :class="{ 'editor-fold--closed': !isOpen }" :inert="!isOpen">
      <div class="editor-fold__clip"><div class="collapsible-card__body-inner"><slot /></div></div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue';
import '../assets/styles/editor-fold.css';

const props = defineProps({
  title: { type: String, default: '' },
  modelValue: { type: Boolean, default: undefined }
});
const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  change: [value: boolean];
}>();
const openState = ref(props.modelValue === undefined ? true : props.modelValue);
const isOpen = computed(() => props.modelValue === undefined ? openState.value : props.modelValue);
const bodyId = `collapsible-card-${useId()}`;

watch(() => props.modelValue, (value) => {
  if (value !== undefined) openState.value = value;
});

function toggle(): void {
  const next = !isOpen.value;
  if (props.modelValue === undefined) openState.value = next;
  emit('update:modelValue', next);
  emit('change', next);
}

</script>

<style scoped>
.collapsible-card {
  display: grid;
  min-width: 0;
  border: 1px solid var(--editor-island-border, var(--line));
  border-radius: var(--radius2);
  background: var(--editor-island-fill, var(--card));
  box-shadow: var(--editor-island-shadow, var(--elev-1, none));
  overflow: hidden;
}

.collapsible-card__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-width: 0;
  padding: 9px 12px;
  border-bottom: 1px solid var(--line, rgba(255, 255, 255, 0.08));
}

.collapsible-card--closed .collapsible-card__header {
  border-bottom-color: transparent;
}

.collapsible-card__toggle {
  flex: 1;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding: 2px 0;
  border: 0;
  background: transparent;
  color: var(--text, #ecf0f5);
  font: inherit;
  font-size: 13px;
  font-weight: 650;
  text-align: left;
  cursor: pointer;
}

.collapsible-card__toggle:focus-visible {
  outline: 2px solid var(--focus-color, var(--accent));
  outline-offset: 2px;
  border-radius: var(--radius3, 10px);
}

.collapsible-card__chevron {
  flex: 0 0 auto;
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.collapsible-card--closed .collapsible-card__chevron {
  transform: rotate(-90deg);
}

.collapsible-card__title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.collapsible-card__actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.collapsible-card__body-inner {
  display: grid;
  gap: var(--editor-island-gap, 10px);
  min-width: 0;
  padding: var(--editor-island-pad, 10px);
}

</style>
