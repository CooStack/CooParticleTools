<template>
  <div class="path-binding">
    <CustomSelect :id="instanceId" class="input" :aria-label="`${label}变量`" :model-value="bound" @update:model-value="$emit('bind', { path, name: $event })">
      <option value="">固定值</option>
      <option v-for="item in variables" :key="item.id" :value="item.name">{{ item.name }}</option>
      <option v-if="bound && !variables.some(item => item.name === bound)" :value="bound">{{ bound }}</option>
    </CustomSelect>
    <button class="btn small icon-tool" :aria-label="`声明${label}变量`" :title="`以当前默认值声明 ${type} 变量`"
      @click="$emit('bind', { path, declare: true, type, value })"><SharedIcon name="plus" /></button>
  </div>
</template>

<script setup>
import { computed, useId } from 'vue';
import CustomSelect from './CustomSelect.vue';
import SharedIcon from './SharedIcon.vue';
const props = defineProps({ project: Object, card: Object, path: String, label: String, type: String, value: [Object, Number] });
defineEmits(['bind']);
const instanceId = useId();
const bound = computed(() => props.card.bindings?.[props.path] || '');
const variables = computed(() => (props.project.parameters?.variables || []).filter(item => item.type === props.type));
</script>

<style scoped>
.path-binding { display: grid; grid-template-columns: minmax(0, 1fr) 32px; gap: 6px; align-items: center; min-width: 0; }
.path-binding button { width: 32px; height: 32px; padding: 0; display: grid; place-items: center; }
</style>
