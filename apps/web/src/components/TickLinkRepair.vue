<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { TICK_ENTRY, isTickDataNode, isTickLoop, isTickTerminal, tickActionInputPorts, type TickAction } from '../modules/tick-actions.ts';
import { repairTickLink, type TickArm } from '../modules/tick-blocks.ts';
import CustomSelect from './CustomSelect.vue';

const props = defineProps<{ flow: TickAction[]; label: (kind: string) => string; reason: string }>();
const emit = defineEmits<{ change: [actions: TickAction[]] }>();
const owner = ref('');
const error = ref('');
const item = computed(() => props.flow.find(action => action.id === owner.value) || props.flow[0]);
const names = computed(() => new Map(props.flow.map((action, index) => [action.id, `#${index + 1} ${props.label(action.kind)}`])));
const choices = computed(() => props.flow.filter(action => action !== item.value && !isTickDataNode(action.kind) && action.kind !== TICK_ENTRY));
const validIds = computed(() => names.value.size === props.flow.length && !names.value.has(undefined));
const outputs = computed(() => {
  const { kind } = item.value;
  const ports: { key: TickArm; label: string }[] = [];
  if (isTickLoop(kind)) ports.push({ key: 'body', label: '循环体' });
  if (!isTickTerminal(kind) && !isTickDataNode(kind)) ports.push({ key: 'next', label: kind === 'branch' ? '如果成立' : '下一步' });
  if (kind === 'branch') ports.push({ key: 'otherwise', label: '否则' });
  return ports;
});
const inputs = computed(() => Object.entries(item.value.inputs || {}).map(([key, id]) => ({
  key, id, label: tickActionInputPorts(item.value).find(port => port.key === key)?.label || key
})));
watch(item, () => { error.value = ''; });
function repair(port: string, destination: string) {
  const result = repairTickLink(props.flow, item.value.id!, port, destination);
  if ('error' in result) { error.value = result.error; return; }
  if (result.actions !== props.flow) emit('change', result.actions);
}
</script>

<template>
  <section class="block-repair" aria-label="修复旧积木关系">
    <strong>修复旧积木关系</strong>
    <p role="status">{{ reason }}。原始数据已保留，无法直接拼成一组积木。</p>
    <template v-if="validIds">
      <p>选择积木，调整执行位置或断开错误引用。断开后保留积木。修改可撤销。</p>
      <label>积木<CustomSelect :model-value="item.id" class="input" aria-label="待修复积木" @update:model-value="owner = $event">
        <option v-for="action in flow" :key="action.id" :value="action.id">{{ names.get(action.id) }}</option>
      </CustomSelect></label>
      <label v-for="port in outputs" :key="port.key">{{ port.label }}
        <CustomSelect :key="error" class="input" :model-value="item[port.key] || ''" :aria-label="port.label" @update:model-value="repair(port.key, $event)">
          <option value="">未连接</option>
          <option v-if="item[port.key] && !choices.some(choice => choice.id === item[port.key])" :value="item[port.key]" disabled>无效目标 · {{ item[port.key] }}</option>
          <option v-for="choice in choices" :key="choice.id" :value="choice.id">{{ names.get(choice.id) }}</option>
        </CustomSelect>
      </label>
      <div v-for="input in inputs" :key="input.key" class="repair-input">{{ input.label }} · {{ names.get(input.id) || input.id }}
        <button type="button" class="btn small" @click="repair(input.key, '')">断开引用</button>
      </div>
      <p v-if="error" role="alert">{{ error }}</p>
    </template>
    <p v-else>积木编号缺失或重复，无法安全区分。请在原工程中恢复编号或打开备份。</p>
  </section>
</template>

<style scoped>
.block-repair { min-height: 0; overflow: auto; padding: 12px; display: grid; align-content: start; gap: var(--control-gap, 8px); max-width: 640px; }
.block-repair p { margin: 0; color: var(--text-soft); }
.block-repair p[role] { color: var(--warning, var(--danger)); }
.block-repair label { display: grid; gap: 4px; min-width: 0; }
.repair-input { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
</style>
