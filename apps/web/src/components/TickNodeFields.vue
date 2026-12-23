<script lang="ts">
import type { TickAction, TickVariable } from '../modules/tick-actions.ts';
export interface TickFieldEditor {
  byId: Map<string | undefined, TickAction>;
  dataTypes: Record<string, string>;
  scopeFor: (action: TickAction) => TickVariable[];
  writableFor: (kind: string, action: TickAction) => TickVariable[];
  update: (id: string | undefined, patch: Partial<TickAction>) => void;
  unlink: (action: TickAction, key: string) => void;
  label: (kind: string) => string;
  rangeId: string;
  hasTickRange: (kind: string) => boolean;
  toggleRange: (id: string) => void;
}
</script>

<script setup lang="ts">
import { ref } from 'vue';
import CustomSelect from './CustomSelect.vue';
import NumericInput from './NumericInput.vue';
import SharedIcon from './SharedIcon.vue';
import TickExpressionField from './TickExpressionField.vue';
import VectorInput from './VectorInput.vue';
import { formatGeneratorVectorValue, parseGeneratorVectorValue } from '../modules/generator/parameter-values.ts';
import {
  isTickDataNode as isValue, isTickLoop as isLoop, isTickAssignment as isVariable, tickActionInputPorts, tickDataTemplate,
  tickParameterSlotKey, tickVectorTypes, seedTickDataNode
} from '../modules/tick-actions.ts';
import { acceptsTickValue } from '../modules/tick-blocks.ts';
import { compileTickExpression, scanTickPlaceholders } from '../modules/tick-expression.ts';
const props = defineProps<{ action: TickAction; editor: TickFieldEditor; ports: Map<string, HTMLElement> }>();
defineEmits<{ select: [] }>();
const scopeFor = (action: TickAction) => props.editor.scopeFor(action);
const update = (id: string | undefined, patch: Partial<TickAction>) => props.editor.update(id, patch);
const editingExpression = ref(new Map<string, boolean>());
const scalarAndVectorTypes = ['Int', 'Float', 'Double', 'Boolean', 'String', ...tickVectorTypes];
const typeOptions = [...scalarAndVectorTypes, ...scalarAndVectorTypes.map(type => `List<${type}>`)];
const numeric = (type?: string) => ['Int', 'Float', 'Double'].includes(type || '');
const vectorLiteralPattern = /^(?:Vec3d?|RelativeLocation|Vector3f)\(\s*[-+0-9.eEfF]+\s*,\s*[-+0-9.eEfF]+\s*,\s*[-+0-9.eEfF]+\s*\)$/;
const targetFor = (action: TickAction) => scopeFor(action).find(item => item.name === action.target);
const paramsFor = (action: TickAction) => tickActionInputPorts(action, targetFor(action)?.type);
const slotTypesFor = (action: TickAction, parent?: string) => Object.fromEntries(paramsFor(action)
  .filter(port => parent ? port.slotFor === parent : port.key.startsWith('slot-')).map(port => {
  const slot = Number(port.key.split('-').at(-1));
  const source = action.inputs?.[port.key];
  let type = source && (props.editor.dataTypes[source] || props.editor.byId.get(source)?.valueType);
  if (!type && !source) {
    const expression = action.expressions?.[port.key] || seedTickDataNode(action.kind)?.[port.key];
    if (expression) {
      try { type = compileTickExpression(expression, new Map(scopeFor(action).map(item => [item.name, item.type]))).type; }
      catch { /* Invalid inputs are reported by the graph compiler. */ }
    }
  }
  return [slot, type];
}));
function isUsingExpression(action: TickAction, key: string, type?: string) {
  const explicit = editingExpression.value.get(`${action.id}/${key}`);
  if (explicit !== undefined) return explicit;
  if (key === 'condition' || key === 'collection') return true;
  if (action.expressions?.[key] !== undefined && action.expressions[key] !== '') {
    const text = action.expressions[key];
    if (numeric(type)) return !Number.isFinite(Number(text.replace(/[fF]$/, '')));
    if (type === 'Boolean') return text !== 'true' && text !== 'false';
    if (type === 'String') return !/^"(?:[^"\\]|\\.)*"$/.test(text);
    if (tickVectorTypes.includes(type || '')) {
      return !vectorLiteralPattern.test(text);
    }
    return true;
  }
  return !!(key === 'angle' ? action.angleOperand : key === 'value' ? action.operand : undefined);
}
function expressionText(action: TickAction, key: string, type?: string) {
  if (action.expressions?.[key]) return action.expressions[key];
  if (key === 'condition' && action.kind === 'branch') {
    const target = action.target || 'tick';
    return `${target} ${action.comparison || '>='} ${action.operand || action.amount}`;
  }
  if (key === 'angle') return action.angleOperand || String(action.amount);
  if (key === 'value') {
    if (action.operand) return action.operand;
    if (action.kind === 'convert') return '';
    if (tickVectorTypes.includes(type || '')) return formatGeneratorVectorValue(type!, action.vector);
    if (type === 'String') return JSON.stringify(action.text || '');
    if (type === 'Boolean') return String(action.text === 'true');
    return String(action.amount);
  }
  return key === 'step' ? '1' : '';
}
function changeExpression(action: TickAction, key: string, text: string, patch: Partial<TickAction> = {}) {
  const slots = new Set(scanTickPlaceholders(text).slots.map(slot => tickParameterSlotKey(key, slot)));
  const inputs = Object.fromEntries(Object.entries(action.inputs || {}).filter(([port]) => !port.startsWith(`${key}-slot-`) || slots.has(port)));
  update(action.id, { ...patch, expressions: { ...action.expressions, [key]: text }, inputs });
}
function changeTemplate(action: TickAction, text: string) {
  const keys = new Set(scanTickPlaceholders(text).slots.map(slot => `slot-${slot}`));
  const inputs = Object.fromEntries(Object.entries(action.inputs || {}).filter(([key]) => keys.has(key)));
  update(action.id, { expressions: { ...action.expressions, value: text }, inputs });
}
function toggleExpression(action: TickAction, key: string, type?: string) {
  const enabled = isUsingExpression(action, key, type);
  editingExpression.value.set(`${action.id}/${key}`, !enabled);
  if (!enabled || !type) return;
  if (numeric(type)) {
    const current = numericValue(action, key, type);
    changeNumeric(action, key, current === '' ? (type === 'Int' ? 0 : action.amount) : current);
  }
  else if (tickVectorTypes.includes(type)) changeVector(action, key, type, vectorLiteral(action, key, type));
  else changeText(action, key, type, literalText(action, type));
}
function numericValue(action: TickAction, key: string, type?: string): string | number {
  const text = expressionText(action, key, type).replace(/[fF]$/, '');
  return text && Number.isFinite(Number(text)) ? Number(text) : '';
}
function changeNumeric(action: TickAction, key: string, value: string | number) {
  if (action.kind === 'local' || action.kind === 'value' || isLoop(action.kind)) {
    const text = String(value);
    const float = action.valueType === 'Float' && text;
    changeExpression(action, key, float ? `${/[.e]/i.test(text) ? text : `${text}.0`}F` : text);
  }
  else changeExpression(action, key, '', {
    amount: value === '' ? action.amount : Number(value),
    ...(key === 'angle' ? { angleOperand: undefined } : { operand: undefined })
  });
}
function vectorLiteral(action: TickAction, key: string, type: string) {
  const text = action.expressions?.[key];
  return text && vectorLiteralPattern.test(text) ? text : formatGeneratorVectorValue(type, action.vector);
}
function changeVector(action: TickAction, key: string, type: string, value: string) {
  if (action.kind === 'local' || isValue(action.kind)) changeExpression(action, key, value);
  else changeExpression(action, key, '', { vector: parseGeneratorVectorValue(type, value), operand: undefined });
}
function changeText(action: TickAction, key: string, type: string, value: string) {
  if (action.kind === 'local' || isValue(action.kind)) changeExpression(action, key, type === 'String' ? JSON.stringify(value) : value);
  else changeExpression(action, key, '', { text: value, operand: undefined });
}
function literalText(action: TickAction, type: string) {
  if (type === 'Boolean') return (action.expressions?.value || action.text) === 'true' ? 'true' : 'false';
  if (!action.expressions?.value) return action.text || '';
  try {
    const decoded = JSON.parse(action.expressions.value);
    return typeof decoded === 'string' ? decoded : '';
  } catch { return ''; }
}
function selectType(action: TickAction, type: string) {
  editingExpression.value.delete(`${action.id}/value`);
  const element = /^List<(\w+)>$/.exec(type)?.[1];
  const itemType = element || type;
  const seed = tickVectorTypes.includes(itemType) ? formatGeneratorVectorValue(itemType, { x: 0, y: 0, z: 0 })
    : itemType === 'String' ? '""' : itemType === 'Boolean' ? 'false' : itemType === 'Float' ? '0.0F' : itemType === 'Int' ? '0' : '0.0';
  const initial = element ? `listOf(${seed})` : seed;
  changeExpression(action, 'value', initial, { valueType: type });
}
function setTarget(action: TickAction, target: string) {
  const original = targetFor(action)?.type;
  const next = scopeFor(action).find(symbol => symbol.name === target)?.type;
  update(action.id, { target, operand: action.kind === 'convert' || original === next ? action.operand : undefined });
}
</script>

<template>
  <div v-if="isVariable(action.kind)" class="flow-node-field">
    <span>变量</span>
    <CustomSelect class="input" :model-value="action.target" aria-label="赋值目标" @update:model-value="setTarget(action, $event)">
      <option v-if="!targetFor(action)" :value="action.target">{{ action.target || '选择变量' }}</option>
      <option v-for="target in editor.writableFor(action.kind, action)" :key="target.name" :value="target.name">{{ target.name }} · {{ target.type }}</option>
    </CustomSelect>
  </div>
  <div v-if="action.kind === 'local' || action.kind === 'for' || action.kind === 'foreach'" class="flow-node-field">
    <span>名称</span>
    <input class="input" type="text" :value="action.localName" aria-label="变量名称"
      @change="update(action.id, { localName: ($event.target as HTMLInputElement).value.trim() })" />
  </div>
  <div v-if="action.kind === 'local' || action.kind === 'value'" class="flow-node-field">
    <span>类型</span>
    <CustomSelect class="input" :model-value="action.valueType" aria-label="数据类型" @update:model-value="selectType(action, $event)">
      <option v-for="type in typeOptions" :key="type" :value="type">{{ type }}</option>
    </CustomSelect>
  </div>
  <div v-if="action.kind === 'expression'" class="flow-parameter">
    <TickExpressionField :model-value="tickDataTemplate(action)" :symbols="[]" :slot-types="slotTypesFor(action)" label="表达式模板"
      placeholder="%1 + %2"
      @commit="changeTemplate(action, $event)" />
  </div>
  <Teleport v-for="parameter in paramsFor(action)" :key="parameter.key" :to="ports.get(parameter.key) || 'body'" :disabled="!ports.has(parameter.key)">
  <div class="flow-parameter" @pointerdown.stop @mousedown.stop @focusin.stop="$emit('select')" @click.stop="$emit('select')"
    :data-socket="!action.inputs?.[parameter.key] && acceptsTickValue(action, parameter) ? parameter.key : undefined"
    :data-owner="action.id" :class="{ 'flow-parameter--linked': action.inputs?.[parameter.key] }">
    <div class="flow-parameter-head">
      <span>{{ parameter.label }}</span>
      <slot v-if="!action.inputs?.[parameter.key] && acceptsTickValue(action, parameter)" name="socket" :port="parameter" />
      <button v-if="action.inputs?.[parameter.key]" type="button"
        class="btn small tick-icon" :aria-label="`取出${parameter.label}积木`" title="取出值积木"
        @pointerdown.stop @click.stop="editor.unlink(action, parameter.key)"><SharedIcon name="x" /></button>
      <button v-else-if="parameter.key !== 'condition' && parameter.key !== 'collection' && parameter.type && !parameter.type.startsWith('List<')"
        type="button" class="btn small tick-icon"
        :aria-pressed="isUsingExpression(action, parameter.key, parameter.type)"
        :aria-label="`${parameter.label}表达式`" :title="`${parameter.label}表达式`"
        @click="toggleExpression(action, parameter.key, parameter.type)"><SharedIcon name="file-code" /></button>
    </div>
    <div class="flow-parameter-value">
      <slot v-if="action.inputs?.[parameter.key]" name="linked" :id="action.inputs[parameter.key]" :port="parameter" />
      <TickExpressionField v-else-if="isUsingExpression(action, parameter.key, parameter.type) || !parameter.type || parameter.type.startsWith('List<')"
        :model-value="expressionText(action, parameter.key, parameter.type)" :symbols="scopeFor(action)" :label="parameter.label"
        :slot-types="!parameter.slotFor && !parameter.key.startsWith('slot-') ? slotTypesFor(action, parameter.key) : undefined"
        @commit="changeExpression(action, parameter.key, $event)" />
      <VectorInput v-else-if="tickVectorTypes.includes(parameter.type)" :type="parameter.type"
        :model-value="vectorLiteral(action, parameter.key, parameter.type)" @commit="changeVector(action, parameter.key, parameter.type, $event)" />
      <NumericInput v-else-if="numeric(parameter.type)" :model-value="numericValue(action, parameter.key, parameter.type)"
        :aria-label="parameter.label" :integer="parameter.type === 'Int'" :step="parameter.type === 'Int' ? 1 : 0.01"
        @commit="changeNumeric(action, parameter.key, $event)" />
      <CustomSelect v-else-if="parameter.type === 'Boolean'" class="input" :model-value="literalText(action, parameter.type)"
        :aria-label="parameter.label" @update:model-value="changeText(action, parameter.key, 'Boolean', $event)">
        <option value="false">false</option><option value="true">true</option>
      </CustomSelect>
      <input v-else class="input" type="text" :value="literalText(action, parameter.type)" :aria-label="parameter.label"
        @change="changeText(action, parameter.key, 'String', ($event.target as HTMLInputElement).value)" />
    </div>
  </div>
  </Teleport>
  <div v-if="editor.rangeId === action.id" class="flow-tick-range">
    <label><span>开始 Tick</span><NumericInput :model-value="action.from || ''" :min="0" :step="1" integer placeholder="不限" aria-label="开始 Tick" @commit="update(action.id, { from: Number($event) })" /></label>
    <label><span>结束 Tick</span><NumericInput :model-value="action.until === -1 ? '' : action.until" :min="0" :step="1" integer placeholder="不限" aria-label="结束 Tick" @commit="update(action.id, { until: $event === '' ? -1 : Number($event) })" /></label>
  </div>
</template>

<style scoped>
.flow-node-field { display: grid; grid-template-columns: minmax(40px, auto) minmax(0, 1fr); align-items: center; gap: 6px; padding: 0 8px 6px; font-size: 12px; }
.flow-node-field > input, .flow-node-field :deep(.cp-select) { min-width: 0; }
.flow-parameter { display: grid; gap: 4px; margin: 0; padding: 0 8px 6px; color: var(--text); font: 13px/1.35 var(--font-ui, system-ui); text-align: start; white-space: normal; }
.flow-parameter:has(.flow-parameter-head):not(:has(.vector-input)) { grid-template-columns: minmax(90px, auto) minmax(0, 1fr); align-items: center; gap: 10px; }
.flow-parameter-head > span { margin-inline-end: auto; }
.flow-parameter .flow-parameter-head .tick-icon { border-color: transparent; background: transparent; }
.flow-parameter .flow-parameter-head .tick-icon:hover { background: var(--hover-veil); }
.flow-parameter-head { display: flex; align-items: center; justify-content: space-between; gap: 4px; min-block-size: 23px; font-size: 12px; color: var(--text-soft); }
.flow-parameter-head .tick-icon { display: inline-grid; place-items: center; inline-size: 24px; block-size: 24px; min-block-size: 24px; padding: 0; }
.flow-parameter-head .tick-icon[aria-pressed="true"] { color: var(--accent); }
.flow-parameter-value, .flow-parameter-value > input { min-inline-size: 0; inline-size: 100%; }
.flow-tick-range { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; padding: 0 8px 8px; }
.flow-tick-range label { min-width: 0; display: grid; gap: 4px; font-size: 12px; color: var(--text-soft); }
</style>
