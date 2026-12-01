<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useId } from 'vue';
import { Handle, MarkerType, Position, VueFlow, type Connection, type NodeDragEvent, type VueFlowStore } from '@vue-flow/core';
import '@vue-flow/core/dist/style.css';
import CollapsibleCard from './CollapsibleCard.vue';
import CustomSelect from './CustomSelect.vue';
import NumericInput from './NumericInput.vue';
import SharedIcon from './SharedIcon.vue';
import TickExpressionField from './TickExpressionField.vue';
import VectorInput from './VectorInput.vue';
import { useModalFocus } from '../composables/useModalFocus.js';
import { formatGeneratorVectorValue, parseGeneratorVectorValue } from '../modules/generator/parameter-values.ts';
import {
  asTickFlow, compileTickActions, normalizeTickAction, tickActionInputPorts, tickNodeOutputs,
  TICK_ENTRY, tickCanConvert, tickSymbols, tickVariableTargets, tickVectorTypes, type TickAction, type TickVariable
} from '../modules/tick-actions.ts';

const props = withDefaults(defineProps<{
  modelValue?: TickAction[];
  variables?: TickVariable[];
  constants?: TickVariable[];
  allowTransform?: boolean;
  allowComposition?: boolean;
  emitter?: boolean;
  sequenced?: boolean;
  hasEmitterPath?: boolean;
  title?: string;
}>(), { modelValue: () => [], variables: () => [], title: 'Tick 流程' });
const emit = defineEmits<{ 'update:modelValue': [actions: TickAction[]] }>();
const selectedId = ref(TICK_ENTRY);
const newKind = ref('branch');
const viewport = shallowRef<VueFlowStore>();
const dialog = ref<HTMLElement>();
const dialogBody = ref<HTMLElement>();
const dialogId = useId();
const dialogOpen = ref(false);
const symbolsOpen = ref(false);
const editingExpression = ref(new Map<string, boolean>());
const menu = ref<{ x: number; y: number; point: { x: number; y: number } }>();
const search = ref('');
const paletteSearch = ref<HTMLInputElement>();
const flow = computed(() => asTickFlow(props.modelValue));
const symbols = computed(() => tickSymbols([...props.variables, ...(props.constants || []).map(item => ({ ...item, mutable: false }))]));
const kinds = computed(() => [
  ['branch', '条件判断'], ['set', '设置变量'], ['add', '变量加法 (+)'], ['subtract', '变量减法 (-)'],
  ['multiply', '变量乘法 (*)'], ['divide', '变量除法 (/)'], ['modulo', '变量取余 (%)'], ['convert', '类型转换'],
  ['value', '参数值'], ['local', '临时变量'], ['for', 'For 循环'], ['while', 'While 循环'],
  ['foreach', 'For Each 遍历'], ['break', '跳出循环 (break)'], ['continue', '继续循环 (continue)'], ['end', '结束 Tick'],
  ...(props.allowTransform ? [['translate', '整体平移'], ['rotate', '整体旋转'], ['scale', '设置整体缩放'], ['scaleBy', '整体乘以倍率']] : []),
  ...(props.allowComposition ? [['composeRotate', '绕组合轴旋转'], ['composeFace', '设置组合朝向'], ['composeFaceSpin', '转向并旋转']] : []),
  ...(props.sequenced ? [['composeReveal', '显示下一批粒子']] : [])
]);
const label = (kind: string) => kind === TICK_ENTRY ? '每 Tick' : kind === 'kotlin' ? '旧代码（已停用）'
  : kinds.value.find(item => item[0] === kind)?.[1] || kind;
const menuKinds = computed(() => kinds.value.filter(([kind, name]) => `${kind} ${name} ${props.emitter && kind === 'set' ? 'pos delay maxTick' : ''}`
  .toLowerCase().includes(search.value.trim().toLowerCase())));
const nodes = computed(() => flow.value.map((action, index) => ({
  id: action.id!, type: 'action', position: { x: action.x || 0, y: action.y || 0 },
  data: { action, index }, deletable: false
})));

type ExecPort = 'next' | 'otherwise' | 'body';
const isLoop = (kind: string) => ['for', 'while', 'foreach'].includes(kind);
const isVariable = (kind: string) => ['set', 'add', 'subtract', 'multiply', 'divide', 'modulo', 'convert'].includes(kind);
const isValue = (kind: string) => kind === 'value';
const isTerminal = (kind: string) => ['break', 'continue', 'end'].includes(kind);
const outputPorts = (kind: string): ExecPort[] => isValue(kind) || isTerminal(kind) ? []
  : kind === 'branch' ? ['next', 'otherwise'] : isLoop(kind) ? ['body', 'next'] : ['next'];
const portLabel = (kind: string, port: ExecPort) => port === 'body' ? '循环体'
  : kind === 'branch' ? (port === 'next' ? '是' : '否则') : isLoop(kind) ? '完成' : '下一步';
const typeOptions = ['Int', 'Float', 'Double', 'Boolean', 'String', ...tickVectorTypes];
const numeric = (type?: string) => ['Int', 'Float', 'Double'].includes(type || '');
const angleUsesAmount = (kind: string) => kind === 'composeRotate' || kind === 'composeFaceSpin';
const program = computed(() => compileTickActions(flow.value, symbols.value, props.allowTransform, props.allowComposition,
  { emitter: props.emitter, sequenced: props.sequenced }));
const scopeFor = (action: TickAction) => program.value.scopes[action.id!] || symbols.value;
const targetFor = (action: TickAction) => scopeFor(action).find(item => item.name === action.target);
const writableFor = (kind: string, action: TickAction) => tickVariableTargets(scopeFor(action))
  .filter(item => kind === 'set' || kind === 'convert' || numeric(item.type) || tickVectorTypes.includes(item.type));
const paramsFor = (action: TickAction) => tickActionInputPorts(action, targetFor(action)?.type);
const selected = computed(() => flow.value.find(action => action.id === selectedId.value) || flow.value[0]);
const nodeById = computed(() => new Map(flow.value.map(action => [action.id, action])));
const destinationChoices = computed(() => flow.value.flatMap((action, index) => action.id === TICK_ENTRY || isValue(action.kind)
  ? [] : [{ id: action.id!, label: `${index}. ${label(action.kind)}` }]));
const valueChoices = computed(() => flow.value.filter(action => isValue(action.kind)));

const reachable = computed(() => {
  const connected = new Set<string>();
  const walk = (id: string) => {
    if (!id || connected.has(id)) return;
    const node = nodeById.value.get(id);
    if (!node) return;
    connected.add(id);
    tickNodeOutputs(node).forEach(walk);
    Object.values(node.inputs || {}).forEach(walk);
  };
  walk(TICK_ENTRY);
  return connected;
});
const edges = computed(() => flow.value.flatMap(action => [
  ...outputPorts(action.kind).flatMap(port => {
    const target = action[port];
    const to = target && nodeById.value.get(target);
    return to && !isValue(to.kind) ? [{
      id: `${action.id}:${port}`, source: action.id!, target,
      sourceHandle: port, targetHandle: 'exec', markerEnd: MarkerType.ArrowClosed,
      animated: reachable.value.has(action.id!),
      class: `tick-edge-exec${port === 'otherwise' ? ' tick-edge-else' : ''}`
    }] : [];
  }),
  ...Object.entries(action.inputs || {}).flatMap(([key, value]) =>
    isValue(nodeById.value.get(value)?.kind || '') ? [{
      id: `${action.id}:input:${key}`, source: value, target: action.id!, sourceHandle: 'value',
      targetHandle: `input-${key}`, markerEnd: MarkerType.ArrowClosed, class: 'tick-edge-value'
    }] : [])
]));

function replace(actions: TickAction[]) {
  emit('update:modelValue', actions.length === 1 ? [] : actions);
}
function update(id: string | undefined, patch: Partial<TickAction>) {
  replace(flow.value.map(action => action.id === id ? normalizeTickAction({ ...action, ...patch }) : action));
}
function canConnect(source: string, target: string) {
  if (!target) return true;
  if (target === TICK_ENTRY) return false;
  const seen = new Set<string>();
  const follows = (id: string): boolean => {
    if (id === source) return true;
    if (!id || seen.has(id)) return false;
    seen.add(id);
    const node = nodeById.value.get(id);
    return node ? tickNodeOutputs(node).some(follows) : false;
  };
  return !follows(target);
}
function validConnection(connection: Connection) {
  const source = nodeById.value.get(connection.source);
  const target = nodeById.value.get(connection.target);
  if (!source || !target || source === target) return false;
  if (connection.sourceHandle === 'value') {
    const key = connection.targetHandle?.startsWith('input-') ? connection.targetHandle.slice(6) : '';
    return !!paramsFor(target).some(port => port.key === key) && !isValue(target.kind);
  }
  return !isValue(source.kind) && !isValue(target.kind) && connection.targetHandle === 'exec'
    && canConnect(source.id!, target.id!);
}
function linkExec(source: TickAction, port: ExecPort, target: string) {
  if (canConnect(source.id!, target)) update(source.id, { [port]: target });
}
function linkValue(action: TickAction, key: string, source: string) {
  const inputs = { ...action.inputs };
  if (source) inputs[key] = source;
  else delete inputs[key];
  update(action.id, { inputs });
}
function onConnect(connection: Connection) {
  if (!validConnection(connection)) return;
  const { source, sourceHandle, target, targetHandle } = connection;
  if (sourceHandle === 'value') linkValue(nodeById.value.get(target)!, targetHandle!.slice(6), source);
  else linkExec(nodeById.value.get(source)!, sourceHandle as ExecPort, target);
}
function moveNode({ node }: NodeDragEvent) {
  update(node.id, { x: Math.round(node.position.x), y: Math.round(node.position.y) });
}
function uniqueLocal(base: string) {
  const used = new Set([...scopeFor(selected.value).map(symbol => symbol.name), ...flow.value.map(action => action.localName)]);
  let name = base;
  for (let index = 2; used.has(name); index++) name = `${base}${index}`;
  return name;
}
function add(kind = newKind.value, point?: { x: number; y: number }) {
  const parent = selected.value;
  const id = `step-${Date.now().toString(36)}-${flow.value.length}`;
  const port = parent.kind === 'branch' && parent.next ? 'otherwise' : isLoop(parent.kind) && !parent.body ? 'body' : 'next';
  const height = viewport.value?.findNode(parent.id!)?.dimensions.height || 48;
  let x = (parent.x || 0) + (port === 'otherwise' ? 296 : 0);
  const y = (parent.y || 0) + height + 50;
  while (flow.value.some(action => {
    const otherY = action.y || 0;
    const otherHeight = viewport.value?.findNode(action.id!)?.dimensions.height || 112;
    return Math.abs((action.x || 0) - x) < 270 && otherY < y + 130 && otherY + otherHeight > y;
  })) x += 296;
  const variable = isVariable(kind) ? writableFor(kind, parent)[0] || writableFor(kind, flow.value[0])[0] : undefined;
  const shouldAttach = !point && !isValue(kind) && outputPorts(parent.kind).includes(port)
    && !(isTerminal(kind) && parent[port]);
  const localName = kind === 'local' ? uniqueLocal('temp') : kind === 'for' ? uniqueLocal('i') : kind === 'foreach' ? uniqueLocal('item') : undefined;
  const seed = kind === 'local' || kind === 'value' ? { value: '0.0' }
    : kind === 'while' ? { condition: 'false' }
    : kind === 'for' ? { start: '0', end: '4', step: '1' }
    : kind === 'foreach' ? { collection: 'listOf(1, 2, 3)' } : undefined;
  const node = normalizeTickAction({
    id, kind, localName, valueType: kind === 'local' || kind === 'value' ? 'Double' : undefined, expressions: seed,
    target: variable?.name,
    amount: kind === 'composeReveal' || (kind === 'set' && ['delay', 'maxTick'].includes(variable?.name || '')) ? 1 : undefined,
    vector: kind === 'composeFace' || kind === 'composeFaceSpin' ? { x: 0, y: 1, z: 0 } : undefined,
    x: point?.x ?? x, y: point?.y ?? y, next: shouldAttach ? parent[port] : ''
  });
  replace([...flow.value.map(action => shouldAttach && action === parent ? { ...action, [port]: id } : action), node]);
  selectedId.value = id;
  if (!point) void nextTick(() => viewport.value?.fitView({ padding: 0.18, maxZoom: 1 }));
}
function remove() {
  const node = selected.value;
  if (node.id === TICK_ENTRY) return;
  const successor = outputPorts(node.kind).length === 1 ? node.next || '' : '';
  replace(flow.value.filter(action => action !== node).map(action => ({
    ...action, next: action.next === node.id ? successor : action.next,
    otherwise: action.otherwise === node.id ? successor : action.otherwise,
    body: action.body === node.id ? successor : action.body,
    inputs: Object.fromEntries(Object.entries(action.inputs || {}).filter(([, value]) => value !== node.id))
  })));
  for (const key of editingExpression.value.keys()) {
    if (key.startsWith(`${node.id}/`)) editingExpression.value.delete(key);
  }
  selectedId.value = TICK_ENTRY;
}

function isUsingExpression(action: TickAction, key: string, type?: string) {
  const explicit = editingExpression.value.get(`${action.id}/${key}`);
  if (explicit !== undefined) return explicit;
  if (key === 'condition' || key === 'collection') return true;
  if (action.expressions?.[key] !== undefined && action.expressions[key] !== '') {
    return !(numeric(type) && Number.isFinite(Number(action.expressions[key].replace(/[fF]$/, ''))));
  }
  return !!(key === 'angle' ? action.angleOperand : key === 'value' ? action.operand : undefined);
}
function expressionText(action: TickAction, key: string, type?: string) {
  if (action.expressions?.[key] !== undefined) return action.expressions[key];
  if (key === 'condition' && action.kind === 'branch') {
    const target = action.target || 'tick';
    return `${target} ${action.comparison || '>='} ${action.operand || action.amount}`;
  }
  if (key === 'angle') return action.angleOperand || String(action.amount);
  if (key === 'value') {
    if (action.operand) return action.operand;
    if (tickVectorTypes.includes(type || '')) return formatGeneratorVectorValue(type!, action.vector);
    if (type === 'String') return JSON.stringify(action.text || '');
    if (type === 'Boolean') return String(action.text === 'true');
    return String(action.amount);
  }
  return key === 'step' ? '1' : '';
}
function changeExpression(action: TickAction, key: string, text: string) {
  update(action.id, { expressions: { ...action.expressions, [key]: text } });
}
function toggleExpression(action: TickAction, key: string, type?: string) {
  const enabled = isUsingExpression(action, key, type);
  editingExpression.value.set(`${action.id}/${key}`, !enabled);
}
function numericValue(action: TickAction, key: string, type?: string): string | number {
  const text = expressionText(action, key, type).replace(/[fF]$/, '');
  return text && Number.isFinite(Number(text)) ? Number(text) : '';
}
function changeNumeric(action: TickAction, key: string, value: string | number) {
  if (action.kind === 'local' || action.kind === 'value' || isLoop(action.kind)) changeExpression(action, key, String(value));
  else update(action.id, {
    amount: value === '' ? action.amount : Number(value),
    ...(key === 'angle' ? { angleOperand: undefined } : { operand: undefined }),
    expressions: { ...action.expressions, [key]: '' }
  });
}
function changeVector(action: TickAction, key: string, type: string, value: string) {
  if (action.kind === 'local' || isValue(action.kind)) changeExpression(action, key, value);
  else update(action.id, { vector: parseGeneratorVectorValue(type, value), operand: undefined, expressions: { ...action.expressions, [key]: '' } });
}
function changeText(action: TickAction, key: string, type: string, value: string) {
  if (action.kind === 'local' || isValue(action.kind)) changeExpression(action, key, type === 'String' ? JSON.stringify(value) : value);
  else update(action.id, { text: value, operand: undefined, expressions: { ...action.expressions, [key]: '' } });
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
  const initial = type.startsWith('List<') ? `listOf(${type === 'List<Int>' ? '0' : type === 'List<Double>' ? '0.0' : 'false'})`
    : tickVectorTypes.includes(type) ? formatGeneratorVectorValue(type, { x: 0, y: 0, z: 0 })
    : type === 'String' ? '""' : type === 'Boolean' ? 'false' : type === 'Float' ? '0.0F' : type === 'Int' ? '0' : '0.0';
  update(action.id, { valueType: type, expressions: { ...action.expressions, value: initial } });
}
function setTarget(action: TickAction, target: string) {
  update(action.id, { target, operand: undefined });
}

const closeDialog = () => { menu.value = undefined; dialogOpen.value = false; };
useModalFocus(dialogOpen, dialog, closeDialog);
function openDialog() {
  menu.value = undefined;
  dialogOpen.value = true;
  void nextTick(() => viewport.value?.fitView({ padding: 0.18, maxZoom: 1 }));
}
async function openMenu(event: MouseEvent) {
  if (!viewport.value) return;
  event.preventDefault();
  const { clientX, clientY } = event;
  menu.value = {
    x: Math.max(8, Math.min(clientX, innerWidth - 246)),
    y: Math.max(8, Math.min(clientY, innerHeight - 280)),
    point: viewport.value.screenToFlowCoordinate({ x: clientX, y: clientY })
  };
  search.value = '';
  await nextTick();
  paletteSearch.value?.focus();
}
function addFromMenu(kind: string) {
  if (!menu.value) return;
  add(kind, menu.value.point);
  menu.value = undefined;
}
function closeMenu(event: PointerEvent) {
  if (!(event.target instanceof Element) || !event.target.closest('.tick-add-menu')) menu.value = undefined;
}
function onCanvasKey(event: KeyboardEvent) {
  if (event.key !== 'Delete' || event.defaultPrevented || document.querySelector('.cp-select-open')
    || (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]'))) return;
  event.preventDefault();
  remove();
}
function onMenuKey(event: KeyboardEvent) {
  if (event.key !== 'Escape') return;
  event.preventDefault();
  event.stopPropagation();
  menu.value = undefined;
}
onMounted(() => window.addEventListener('pointerdown', closeMenu));
onBeforeUnmount(() => window.removeEventListener('pointerdown', closeMenu));
</script>

<template>
  <CollapsibleCard :title="title" class="tick-actions">
    <template #actions>
      <button type="button" class="btn small tick-icon" aria-label="展开流程图" title="展开流程图" aria-haspopup="dialog" @click="openDialog">
        <SharedIcon name="maximize" />
      </button>
    </template>
    <Teleport :to="dialogBody || 'body'" :disabled="!dialogOpen">
      <div class="tick-workspace" @keydown="onCanvasKey">
        <div class="tick-toolbar">
          <CustomSelect class="input" v-model="newKind" aria-label="节点类型">
            <option v-for="[kind, name] in kinds" :key="kind" :value="kind" :disabled="isVariable(kind) && !writableFor(kind, selected).length">{{ name }}</option>
          </CustomSelect>
          <button type="button" class="btn small tick-icon" aria-label="添加节点" title="添加节点"
            :disabled="isVariable(newKind) && !writableFor(newKind, selected).length" @click="add()"><SharedIcon name="plus" /></button>
          <button type="button" class="btn small tick-icon" aria-label="删除选中节点" title="删除选中节点" :disabled="selected.id === TICK_ENTRY" @click="remove"><SharedIcon name="trash" /></button>
          <button type="button" class="btn small tick-icon" aria-label="适应流程图" title="适应流程图" @click="viewport?.fitView({ padding: 0.2, maxZoom: 1 })"><SharedIcon name="circle-dot" /></button>
          <button v-if="$slots.symbols" class="btn small tick-symbol-toggle" type="button" :aria-pressed="symbolsOpen" @click="symbolsOpen = !symbolsOpen">变量与常量</button>
        </div>
        <div v-if="symbolsOpen" class="tick-symbols"><slot name="symbols" /></div>
        <div class="tick-flow" @contextmenu.self="openMenu">
          <VueFlow :nodes="nodes" :edges="edges" :max-zoom="1.5" :min-zoom="0.25" :delete-key-code="null"
            :is-valid-connection="validConnection"
            @init="viewport = $event" @connect="onConnect" @node-drag-stop="moveNode" @node-click="selectedId = $event.node.id"
            @pane-context-menu="openMenu">
            <template #node-action="{ data }">
              <div class="flow-node" :class="{ 'flow-node--active': data.action.id === selected.id, 'flow-node--compact': !paramsFor(data.action).length && !isVariable(data.action.kind) && !data.action.localName }"
                :data-tick-kind="data.action.kind">
                <Handle v-if="data.action.id !== TICK_ENTRY && !isValue(data.action.kind)" id="exec" type="target" :position="Position.Top" />
                <button class="flow-node-label" type="button" @click="selectedId = data.action.id">
                  {{ data.index ? `${data.index}. ` : '' }}{{ label(data.action.kind) }}
                </button>
                <div v-if="isVariable(data.action.kind)" class="flow-node-field nodrag">
                  <span>变量</span>
                  <CustomSelect class="input" :model-value="data.action.target" aria-label="赋值目标" @update:model-value="setTarget(data.action, $event)">
                    <option v-if="!targetFor(data.action)" :value="data.action.target">{{ data.action.target || '选择变量' }}</option>
                    <option v-for="target in writableFor(data.action.kind, data.action)" :key="target.name" :value="target.name">{{ target.name }} · {{ target.type }}</option>
                  </CustomSelect>
                </div>
                <div v-if="data.action.kind === 'convert'" class="flow-node-field nodrag">
                  <span>来源</span>
                  <CustomSelect class="input" :model-value="data.action.operand || ''" aria-label="转换来源" @update:model-value="update(data.action.id, { operand: $event })">
                    <option value="">选择变量或常量</option>
                    <option v-for="symbol in scopeFor(data.action).filter(item => tickCanConvert(item.type, targetFor(data.action)?.type || ''))" :key="symbol.name" :value="symbol.name">{{ symbol.name }} · {{ symbol.type }}</option>
                  </CustomSelect>
                </div>
                <div v-if="data.action.kind === 'local' || data.action.kind === 'for' || data.action.kind === 'foreach'" class="flow-node-field nodrag">
                  <span>名称</span>
                  <input class="input" type="text" :value="data.action.localName" aria-label="变量名称"
                    @change="update(data.action.id, { localName: ($event.target as HTMLInputElement).value.trim() })" />
                </div>
                <div v-if="data.action.kind === 'local' || isValue(data.action.kind)" class="flow-node-field nodrag">
                  <span>类型</span>
                  <CustomSelect class="input" :model-value="data.action.valueType" aria-label="数据类型" @update:model-value="selectType(data.action, $event)">
                    <option v-for="type in [...typeOptions, 'List<Int>', 'List<Double>', 'List<Boolean>']" :key="type" :value="type">{{ type }}</option>
                  </CustomSelect>
                </div>
                <div v-for="parameter in paramsFor(data.action)" :key="parameter.key" class="flow-parameter">
                  <Handle v-if="!isValue(data.action.kind)" :id="`input-${parameter.key}`" type="target" :position="Position.Left" class="flow-data-port" :title="parameter.label" />
                  <div class="flow-parameter-head nodrag">
                    <span>{{ parameter.label }}</span>
                    <button v-if="valueChoices.length && !isValue(data.action.kind) && data.action.inputs?.[parameter.key]" type="button"
                      class="btn small tick-icon" :aria-label="`断开${parameter.label}连线`" :title="`断开${parameter.label}连线`"
                      @click="linkValue(data.action, parameter.key, '')"><SharedIcon name="x" /></button>
                    <button v-else-if="parameter.key !== 'condition' && parameter.key !== 'collection' && parameter.type && !parameter.type.startsWith('List<')"
                      type="button" class="btn small tick-icon"
                      :aria-pressed="isUsingExpression(data.action, parameter.key, parameter.type)"
                      :aria-label="`${parameter.label}表达式`" :title="`${parameter.label}表达式`"
                      @click="toggleExpression(data.action, parameter.key, parameter.type)"><SharedIcon name="file-code" /></button>
                  </div>
                  <div class="flow-parameter-value nodrag">
                    <span v-if="data.action.inputs?.[parameter.key]" class="flow-value-reference">
                      {{ flow.findIndex(item => item.id === data.action.inputs[parameter.key]) }}. {{ label('value') }}
                    </span>
                    <TickExpressionField v-else-if="isUsingExpression(data.action, parameter.key, parameter.type) || !parameter.type || parameter.type.startsWith('List<')"
                      :model-value="expressionText(data.action, parameter.key, parameter.type)" :symbols="scopeFor(data.action)" :label="parameter.label"
                      @commit="changeExpression(data.action, parameter.key, $event)" />
                    <VectorInput v-else-if="tickVectorTypes.includes(parameter.type)" :type="parameter.type"
                      :model-value="data.action.expressions?.[parameter.key] || data.action.vector" @commit="changeVector(data.action, parameter.key, parameter.type, $event)" />
                    <NumericInput v-else-if="numeric(parameter.type)" :model-value="numericValue(data.action, parameter.key, parameter.type)"
                      :aria-label="parameter.label" :integer="parameter.type === 'Int'" :step="parameter.type === 'Int' ? 1 : 0.01"
                      @commit="changeNumeric(data.action, parameter.key, $event)" />
                    <CustomSelect v-else-if="parameter.type === 'Boolean'" class="input" :model-value="literalText(data.action, parameter.type)"
                      :aria-label="parameter.label" @update:model-value="changeText(data.action, parameter.key, 'Boolean', $event)">
                      <option value="false">false</option><option value="true">true</option>
                    </CustomSelect>
                    <input v-else class="input" type="text" :value="literalText(data.action, parameter.type)" :aria-label="parameter.label"
                      @change="changeText(data.action, parameter.key, 'String', ($event.target as HTMLInputElement).value)" />
                  </div>
                </div>
                <div v-if="outputPorts(data.action.kind).length > 1" class="flow-branches">
                  <span v-for="port in outputPorts(data.action.kind)" :key="port">{{ portLabel(data.action.kind, port) }}</span>
                </div>
                <Handle v-for="(port, index) in outputPorts(data.action.kind)" :id="port" :key="port" type="source" :position="Position.Bottom"
                  :class="{ 'flow-port-first': outputPorts(data.action.kind).length > 1 && index === 0, 'flow-port-second': index === 1 }" />
                <Handle v-if="isValue(data.action.kind)" id="value" type="source" :position="Position.Right" class="flow-data-port" />
              </div>
            </template>
          </VueFlow>
        </div>
        <Teleport to="body">
          <div v-if="menu" class="tick-add-menu" :style="{ left: `${menu.x}px`, top: `${menu.y}px` }" role="dialog" aria-label="添加流程块" @keydown="onMenuKey">
            <input ref="paletteSearch" v-model="search" class="input" type="search" placeholder="搜索流程块" aria-label="搜索流程块"
              @keydown.enter.prevent="menuKinds[0] && addFromMenu(menuKinds[0][0])" />
            <button v-for="[kind, name] in menuKinds" :key="kind" type="button" class="btn small"
              :disabled="isVariable(kind) && !writableFor(kind, selected).length" @click="addFromMenu(kind)">{{ name }}</button>
          </div>
        </Teleport>
        <div class="tick-inspector">
          <slot v-if="selected.kind === TICK_ENTRY" name="entry" />
          <pre v-else-if="selected.kind === 'kotlin'" class="tick-source">{{ selected.source }}</pre>
          <p v-if="(props.emitter && isVariable(selected.kind) && selected.target === 'pos')
            || (hasEmitterPath && program.actions.some(action => isVariable(action.kind) && action.target === 'pos'))" class="tick-warning" role="status">流程修改 pos 后，发射源路径预览将暂停。</p>
          <div v-if="selected.kind !== TICK_ENTRY && selected.kind !== 'branch' && !isLoop(selected.kind) && !isValue(selected.kind) && !isTerminal(selected.kind) && selected.kind !== 'local'" class="tick-fields">
            <label class="field"><span>开始 Tick</span><NumericInput :key="selected.id" :model-value="selected.from" :min="0" :step="1" integer @commit="update(selected.id, { from: Number($event) })" /></label>
            <label class="field"><span>结束 Tick</span><NumericInput :key="selected.id" :model-value="selected.until" :min="-1" :step="1" integer @commit="update(selected.id, { until: Number($event) })" /></label>
          </div>
          <div v-if="outputPorts(selected.kind).length" class="tick-fields">
            <label v-for="port in outputPorts(selected.kind)" :key="port" class="field"><span>{{ portLabel(selected.kind, port) }}</span>
              <CustomSelect class="input" :model-value="selected[port] || ''" @update:model-value="linkExec(selected, port, $event)">
                <option value="">未连接</option>
                <option v-for="node in destinationChoices.filter(node => canConnect(selected.id!, node.id))" :key="node.id" :value="node.id">{{ node.label }}</option>
              </CustomSelect>
            </label>
          </div>
        </div>
        <div v-if="program.errors.length || flow.length > reachable.size" class="tick-problems" role="status">
          <div v-for="problem in program.errors" :key="problem">{{ problem }}</div>
          <div v-if="flow.length > reachable.size">{{ flow.length - reachable.size }} 个节点未连接到入口</div>
        </div>
      </div>
    </Teleport>
  </CollapsibleCard>
  <Teleport to="body">
    <div v-show="dialogOpen" class="tick-dialog-backdrop" @click.self="closeDialog">
      <section ref="dialog" class="tick-dialog" role="dialog" aria-modal="true" :aria-labelledby="dialogId" tabindex="-1">
        <header class="tick-dialog-head">
          <h2 :id="dialogId">{{ title }}</h2>
          <button type="button" class="btn small tick-icon" aria-label="关闭流程图" title="关闭流程图" @click="closeDialog"><SharedIcon name="x" /></button>
        </header>
        <div ref="dialogBody" class="tick-dialog-body"></div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.tick-actions, .tick-workspace { min-inline-size: 0; }
.tick-workspace, .tick-toolbar, .tick-fields { display: grid; gap: var(--control-gap, 8px); }
.tick-toolbar { grid-template-columns: minmax(0, 1fr) repeat(3, 32px); align-items: center; }
.tick-symbol-toggle { grid-column: 1 / -1; justify-content: start; }
.tick-icon { display: inline-grid; place-items: center; inline-size: 32px; block-size: 32px; padding: 0; }
.tick-fields { grid-template-columns: repeat(auto-fit, minmax(min(130px, 100%), 1fr)); }
.tick-flow { block-size: 340px; overflow: hidden; border: 1px solid var(--line, var(--border)); border-radius: var(--radius-sm, 6px); background: var(--bg-panel, var(--surface)); }
.flow-node { inline-size: 242px; border: 1px solid var(--line, var(--border)); border-radius: var(--radius-sm, 6px); background: var(--bg-panel, var(--surface)); }
.flow-node--compact { inline-size: 142px; }
.flow-node--active { border-color: var(--accent); }
.flow-node-label { display: block; width: 100%; border: 0; padding: 8px 10px; color: var(--text); background: none; font: inherit; font-weight: 650; overflow-wrap: anywhere; }
.flow-node-field { display: grid; grid-template-columns: minmax(40px, auto) minmax(0, 1fr); align-items: center; gap: 6px; padding: 0 8px 6px; font-size: 12px; }
.flow-node-field > input, .flow-node-field :deep(.cp-select) { min-width: 0; }
.flow-parameter { position: relative; display: grid; gap: 4px; margin: 0 8px 8px; }
.flow-parameter-head { display: flex; align-items: center; justify-content: space-between; gap: 4px; min-block-size: 23px; font-size: 12px; color: var(--text-soft); }
.flow-parameter-head .tick-icon { inline-size: 24px; block-size: 24px; min-block-size: 24px; }
.flow-parameter-head .tick-icon[aria-pressed="true"] { color: var(--accent); }
.flow-parameter-value, .flow-parameter-value > input { min-inline-size: 0; inline-size: 100%; }
.flow-value-reference { display: block; padding: 5px 6px; border: 1px solid var(--line, var(--border)); border-radius: var(--radius-sm, 6px); font-size: 12px; }
.flow-branches { display: grid; grid-template-columns: 1fr 1fr; text-align: center; padding-block-end: 7px; color: var(--text-soft); font-size: 12px; }
.flow-node :deep(.vue-flow__handle) { background: var(--accent); border-color: var(--bg-panel, var(--surface)); width: 9px; height: 9px; }
.flow-node :deep(.flow-port-first) { left: 25%; }
.flow-node :deep(.flow-port-second) { left: 75%; background: var(--warning, #b98d52); }
.flow-node :deep(.flow-data-port) { border-radius: 50%; background: var(--info, #66a6dd); }
.flow-parameter :deep(.flow-data-port) { left: -9px; }
.tick-flow :deep(.tick-edge-exec .vue-flow__edge-path) { stroke: var(--accent); stroke-width: 1.6; }
.tick-flow :deep(.tick-edge-else .vue-flow__edge-path) { stroke: var(--warning, #b98d52); }
.tick-flow :deep(.tick-edge-value .vue-flow__edge-path) { stroke: var(--info, #66a6dd); stroke-dasharray: 4 3; }
.tick-flow :deep(.tick-edge-exec.animated .vue-flow__edge-path) { stroke-dasharray: 7 4; animation: tick-direction 0.75s linear infinite; }
@keyframes tick-direction { to { stroke-dashoffset: -11; } }
@media (prefers-reduced-motion: reduce) {
  .tick-flow :deep(.tick-edge-exec.animated .vue-flow__edge-path) { animation: none; stroke-dasharray: none; }
}
.tick-inspector, .tick-symbols { display: grid; gap: var(--control-gap, 8px); min-width: 0; }
.tick-inspector:empty { display: none; }
.tick-source { white-space: pre-wrap; overflow-wrap: anywhere; }
.tick-dialog-backdrop { position: fixed; inset: 0; z-index: 900; display: grid; place-items: center; padding: 12px; background: var(--scrim, rgb(8 10 13 / 62%)); }
.tick-dialog { display: flex; flex-direction: column; inline-size: min(100%, 980px); max-block-size: min(780px, calc(100dvh - 24px)); min-inline-size: 0; border: 1px solid var(--line2, var(--line)); border-radius: var(--radius3, 8px); color: var(--text); background: var(--glass-base, var(--panel, var(--bg))); box-shadow: var(--glass-shadow-modal, var(--elev-2)); }
.tick-dialog-head { display: flex; justify-content: space-between; align-items: center; padding: 10px 14px; border-bottom: 1px solid var(--line); }
.tick-dialog-head h2 { margin: 0; font-size: 16px; }
.tick-dialog-body { min-block-size: 0; overflow: auto; padding: 12px 14px; overscroll-behavior: contain; }
.tick-dialog .tick-flow { block-size: clamp(300px, 53dvh, 540px); }
.tick-add-menu { position: fixed; z-index: 1500; display: grid; gap: 4px; width: min(238px, calc(100vw - 16px)); max-height: 272px; overflow: auto; padding: 8px; background: var(--bg-panel, var(--panel, #151a20)); border: 1px solid var(--line, var(--border)); border-radius: var(--radius-sm, 6px); box-shadow: var(--elev-2); }
.tick-add-menu button { text-align: start; }
.tick-warning { color: var(--warning, #b98d52); margin: 0; }
.tick-problems { color: var(--danger, currentColor); }
</style>
