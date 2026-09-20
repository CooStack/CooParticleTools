<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, onUpdated, ref } from 'vue';
import { disposeCustomSelect, installCustomSelects, refreshCustomSelect } from '../modules/controls/custom-select';

defineOptions({ inheritAttrs: false });
const props = defineProps<{
  modelValue?: string | number;
  value?: string | number;
  disabled?: boolean;
}>();
const emit = defineEmits<{
  'update:modelValue': [value: string];
  input: [event: Event];
  change: [event: Event];
}>();
const host = ref<HTMLElement | null>(null);
const select = ref<HTMLSelectElement | null>(null);
const current = computed(() => String(props.modelValue ?? props.value ?? ''));
let lastEmitted = current.value;

function input(event: Event): void {
  if (!(event.target instanceof HTMLSelectElement)) return;
  lastEmitted = event.target.value;
  emit('update:modelValue', lastEmitted);
  emit('input', event);
}
function change(event: Event): void {
  if (!(event.target instanceof HTMLSelectElement)) return;
  // Some integrations dispatch change without first dispatching input.
  if (event.target.value !== lastEmitted) {
    lastEmitted = event.target.value;
    emit('update:modelValue', lastEmitted);
  }
  emit('change', event);
}
function synchronize(): void {
  if (!select.value) return;
  select.value.value = current.value;
  lastEmitted = current.value;
  refreshCustomSelect(select.value);
}
onMounted(() => {
  if (select.value) installCustomSelects(select.value);
  synchronize();
});
onUpdated(synchronize);
onBeforeUnmount(() => {
  if (select.value) disposeCustomSelect(select.value);
});
function focus(): void {
  host.value?.querySelector<HTMLButtonElement>('.cp-select-trigger')?.focus();
}
defineExpose({ select, focus });
</script>

<template>
  <span ref="host" class="custom-select-host">
    <select ref="select" v-bind="$attrs" data-shared-select :value="current" :disabled="disabled"
      @input="input" @change="change"><slot /></select>
  </span>
</template>

<style scoped>
.custom-select-host { display: contents; }
</style>
