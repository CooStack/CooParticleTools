<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, ref, useId } from 'vue';
import CollapsibleCard from './CollapsibleCard.vue';
import SharedIcon from './SharedIcon.vue';
import type { TickFieldEditor } from './TickNodeFields.vue';
import { useModalFocus } from '../composables/useModalFocus.js';
import { allowsUiMotion } from '../modules/workspace/ui-motion.ts';
import {
  asTickFlow, compileTickActions, normalizeTickAction, TICK_ENTRY, isTickDataNode, seedTickDataNode, tickDataModules,
  isTickLoop, isTickTerminal, isTickAssignment, tickSymbols, tickVariableTargets, tickVectorTypes,
  type TickAction, type TickVariable
} from '../modules/tick-actions.ts';

const TickBlockWorkspace = defineAsyncComponent(() => import('./TickBlockWorkspace.vue'));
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
const dialog = ref<HTMLElement>();
const dialogBody = ref<HTMLElement>();
const dialogId = useId();
const dialogOpen = ref(false);
const inline = ref<HTMLElement>();
const inlineHeight = ref<string>();
let transition: ViewTransition | undefined;
const endMotion = () => transition?.skipTransition();
const symbolsOpen = ref(false);
const rangeId = ref('');
function setDialog(open: boolean) {
  const host = inline.value!;
  const panel = dialog.value!;
  const doc = host.ownerDocument;
  const origin = open ? host : panel;
  const target = open ? panel : host;
  const update = () => {
    inlineHeight.value = open ? `${host.offsetHeight}px` : undefined;
    dialogOpen.value = open;
  };
  transition?.skipTransition();
  if (doc.documentElement.dataset.motion !== 'full' || !allowsUiMotion(host) || !doc.startViewTransition
      || !host.offsetHeight || panel.ownerDocument !== doc) {
    update();
    return;
  }
  // Browsers exclude named elements from hit testing during a transition. Only capture the old
  // window; a transparent endpoint gives the snapshot its final geometry without hiding Blockly.
  const endpoint = doc.createElement('div');
  origin.style.viewTransitionName = 'tick-window';
  const active = doc.startViewTransition({
    types: ['tick-window'],
    async update() {
      origin.style.removeProperty('view-transition-name');
      update();
      await nextTick();
      const { left, top, width, height } = target.getBoundingClientRect();
      Object.assign(endpoint.style, {
        position: 'fixed', pointerEvents: 'none', left: `${left}px`, top: `${top}px`,
        width: `${width}px`, height: `${height}px`, viewTransitionName: 'tick-window'
      });
      doc.body.append(endpoint);
      target.classList.add('tick-arrival');
      doc.addEventListener('pointerdown', endMotion, true);
    }
  });
  transition = active;
  active.finished.then(() => {
    endpoint.remove();
    target.classList.remove('tick-arrival');
    if (transition !== active) return;
    doc.removeEventListener('pointerdown', endMotion, true);
    transition = undefined;
  });
}
const closeDialog = () => setDialog(false);
useModalFocus(dialogOpen, dialog, closeDialog);
onBeforeUnmount(endMotion);

// 积木只改变编辑方式，保存、预览和导出仍共用已有的 TickAction 执行关系。
const flow = computed(() => asTickFlow(props.modelValue));
const symbols = computed(() => tickSymbols([...props.variables, ...(props.constants || []).map(item => ({ ...item, mutable: false }))]));
const groups = computed<{ name: string; items: readonly (readonly string[])[] }[]>(() => [
  { name: '流程控制', items: [
    ['branch', '条件判断'], ['for', 'For 循环'], ['while', 'While 循环'], ['foreach', 'For Each 遍历'],
    ['break', '跳出循环 (break)'], ['continue', '继续循环 (continue)'], ['end', '结束 Tick']
  ] },
  { name: '变量与值', items: [['set', '设置变量'], ['local', '临时变量'], ['value', '参数值'], ['expression', '表达式'], ['convert', '类型转换']] },
  ...tickDataModules.map(group => ({ name: group.name, items: group.items.map(([kind, name]) => [kind, name]) })),
  ...((props.allowTransform || props.allowComposition) ? [{ name: '项目动作', items: [
    ...(props.allowTransform ? [['translate', '整体平移'], ['rotate', '整体旋转'], ['scale', '设置整体缩放'], ['scaleBy', '整体乘以倍率']] : []),
    ...(props.allowComposition ? [['composeRotate', '绕组合轴旋转'], ['composeFace', '设置组合朝向'], ['composeFaceSpin', '转向并旋转']] : []),
    ...(props.sequenced ? [['composeReveal', '显示下一批粒子']] : [])
  ] }] : [])
]);
const kinds = computed(() => groups.value.flatMap(group => group.items));
const legacyLabels: Record<string, string> = { add: '变量加法 (+)', subtract: '变量减法 (-)', multiply: '变量乘法 (*)', divide: '变量除法 (/)', modulo: '变量取余 (%)' };
const label = (kind: string) => kind === TICK_ENTRY ? '每 Tick' : kind === 'kotlin' ? '旧代码（已停用）'
  : kinds.value.find(item => item[0] === kind)?.[1] || legacyLabels[kind] || kind;
const hasTickRange = (kind: string) => ![TICK_ENTRY, 'branch', 'local', 'kotlin'].includes(kind)
  && !isTickDataNode(kind) && !isTickLoop(kind) && !isTickTerminal(kind);
const numeric = (type?: string) => ['Int', 'Float', 'Double'].includes(type || '');
const program = computed(() => compileTickActions(flow.value, symbols.value, props.allowTransform, props.allowComposition,
  { emitter: props.emitter, sequenced: props.sequenced }));
const scopeFor = (action: TickAction) => program.value.scopes[action.id!] || symbols.value;
const writableFor = (kind: string, action: TickAction) => tickVariableTargets(scopeFor(action))
  .filter(item => kind === 'set' || kind === 'convert' || numeric(item.type) || tickVectorTypes.includes(item.type));
const selected = computed(() => flow.value.find(action => action.id === selectedId.value) || flow.value[0]);
const fields = computed<TickFieldEditor>(() => ({
  byId: new Map(flow.value.map(action => [action.id, action])), dataTypes: program.value.dataTypes,
  scopeFor, writableFor, update, unlink, label, hasTickRange, rangeId: rangeId.value,
  toggleRange: id => { rangeId.value = rangeId.value === id ? '' : id; }
}));
function update(id: string | undefined, patch: Partial<TickAction>) {
  emit('update:modelValue', flow.value.map(action => action.id === id ? normalizeTickAction({ ...action, ...patch }) : action));
}
function unlink(action: TickAction, key: string) {
  const inputs = { ...action.inputs };
  delete inputs[key];
  update(action.id, { inputs });
}
function uniqueLocal(base: string) {
  const used = new Set([...scopeFor(selected.value).map(symbol => symbol.name), ...flow.value.map(action => action.localName)]);
  let name = base;
  for (let index = 2; used.has(name); index++) name = `${base}${index}`;
  return name;
}
function createAction(kind: string, parent: TickAction) {
  const id = `step-${Date.now().toString(36)}-${flow.value.length}`;
  const isWritableNewLocal = parent.kind === 'local' && parent.localName && (kind === 'set' || kind === 'convert'
    || numeric(parent.valueType) || tickVectorTypes.includes(parent.valueType || ''));
  const target = isTickAssignment(kind)
    ? (isWritableNewLocal ? parent.localName : writableFor(kind, parent)[0]?.name)
    : '';
  const localName = kind === 'local' ? uniqueLocal('temp') : kind === 'for' ? uniqueLocal('i') : kind === 'foreach' ? uniqueLocal('item') : undefined;
  const seed = kind === 'local' || kind === 'value' ? { value: '0.0' }
    : kind === 'while' ? { condition: 'false' }
    : kind === 'for' ? { start: '0', end: '4', step: '1' }
    : kind === 'foreach' ? { collection: 'listOf(1, 2, 3)' } : seedTickDataNode(kind);
  return normalizeTickAction({
    id, kind, localName, valueType: kind === 'local' || kind === 'value' ? 'Double' : undefined, expressions: seed,
    angleUnit: kind === 'composeRotate' ? 'rad' : undefined, target,
    amount: kind === 'composeReveal' || (kind === 'set' && ['delay', 'maxTick'].includes(target || '')) ? 1 : undefined,
    vector: kind === 'composeFace' || kind === 'composeFaceSpin' ? { x: 0, y: 1, z: 0 } : undefined
  });
}
</script>

<template>
  <CollapsibleCard :title="title" class="tick-actions">
    <template #actions>
      <button type="button" class="btn small tick-icon" aria-label="展开积木" title="展开积木" aria-haspopup="dialog" @click="setDialog(true)">
        <SharedIcon name="maximize" />
      </button>
    </template>
    <div ref="inline" class="tick-inline" :style="{ height: inlineHeight }">
    <Teleport :to="dialogBody || 'body'" :disabled="!dialogOpen">
      <div class="tick-workspace">
        <TickBlockWorkspace :flow="flow" :editor="fields" :groups="groups" :selected="selected" :error="program.errors[0]"
          :create-action="createAction" :expanded="dialogOpen" @select="selectedId = $event" @change="emit('update:modelValue', $event)">
          <template v-if="$slots.symbols" #actions>
            <button class="btn small" type="button" :aria-pressed="symbolsOpen" @click="symbolsOpen = !symbolsOpen">变量与常量</button>
          </template>
          <template v-if="symbolsOpen" #symbols><slot name="symbols" /></template>
        </TickBlockWorkspace>
        <div class="tick-inspector">
          <slot v-if="selected.kind === TICK_ENTRY" name="entry" />
          <pre v-else-if="selected.kind === 'kotlin'" class="tick-source">{{ selected.source }}</pre>
          <p v-if="(props.emitter && isTickAssignment(selected.kind) && selected.target === 'pos')
            || (hasEmitterPath && program.actions.some(action => isTickAssignment(action.kind) && action.target === 'pos'))" class="tick-warning" role="status">积木修改 pos 后，发射源路径预览将暂停。</p>
          <div v-if="program.errors.length" class="tick-problems" role="status">
            <div v-for="problem in program.errors" :key="problem">{{ problem }}</div>
          </div>
        </div>
      </div>
    </Teleport>
    </div>
  </CollapsibleCard>
  <Teleport to="body">
    <div v-show="dialogOpen" :inert="!dialogOpen" class="tick-dialog-backdrop" @click.self="closeDialog">
      <section ref="dialog" class="tick-dialog" role="dialog" aria-modal="true" :aria-labelledby="dialogId" tabindex="-1">
        <header class="tick-dialog-head">
          <h2 :id="dialogId">{{ title }}</h2>
          <button type="button" class="btn small tick-icon" aria-label="关闭积木" title="关闭积木" @click="closeDialog"><SharedIcon name="x" /></button>
        </header>
        <div ref="dialogBody" class="tick-dialog-body"></div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.tick-actions, .tick-inline, .tick-workspace { min-inline-size: 0; }
@media (prefers-reduced-motion: no-preference) {
  html[data-motion="full"] .tick-dialog-backdrop {
    transition: background-color 250ms, display 250ms allow-discrete;
    @starting-style { background-color: transparent; }
  }
  html[data-motion="full"] .tick-dialog-backdrop[inert] { background-color: transparent; }
  html[data-motion="low"] .tick-dialog-backdrop {
    transition: opacity var(--ui-motion-popover), display var(--ui-motion-popover) allow-discrete;
    @starting-style { opacity: 0; }
  }
  html[data-motion="low"] .tick-dialog-backdrop[inert] { opacity: 0; }
}
.tick-icon { display: inline-grid; place-items: center; inline-size: 32px; block-size: 32px; padding: 0; }
.tick-inspector { display: grid; gap: var(--control-gap, 8px); min-width: 0; max-height: 24dvh; overflow: auto; }
.tick-inspector:empty { display: none; }
.tick-source { white-space: pre-wrap; overflow-wrap: anywhere; }
.tick-dialog-backdrop { position: fixed; inset: 0; z-index: 900; display: grid; place-items: center; padding: 12px; background: var(--scrim, rgb(8 10 13 / 62%)); }
.tick-dialog { display: flex; flex-direction: column; inline-size: min(100%, 90vw); block-size: min(92dvh, calc(100dvh - 24px)); min-inline-size: 0; border: 1px solid var(--line2, var(--line)); border-radius: var(--radius3, 8px); color: var(--text); background: var(--glass-base, var(--panel, var(--bg))); box-shadow: var(--glass-shadow-modal, var(--elev-2)); }
.tick-dialog-head { display: flex; justify-content: space-between; align-items: center; padding: 10px 14px; border-bottom: 1px solid var(--line); }
.tick-dialog-head h2 { margin: 0; font-size: 16px; }
.tick-dialog-body { flex: 1; min-height: 0; display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); padding: 8px 14px 12px; }
.tick-dialog-body .tick-workspace { display: grid; grid-template-rows: minmax(0, 1fr) auto; min-height: 0; }
.tick-warning { color: var(--warning, var(--accent)); margin: 0; }
.tick-problems { color: var(--danger-text, var(--danger)); }
</style>

<style>
:root:active-view-transition-type(tick-window) { view-transition-name: none; }
:root:active-view-transition-type(tick-window)::view-transition { pointer-events: none; }
:root:active-view-transition-type(tick-window) .tick-arrival { animation: tick-arrive 350ms ease-out; }
@keyframes tick-arrive { 0%, 45% { opacity: 0; } 100% { opacity: 1; } }
@keyframes tick-depart { 0%, 45% { opacity: 1; } 100% { opacity: 0; } }
::view-transition-group(tick-window) {
  z-index: 1;
  animation-duration: 350ms;
  animation-timing-function: cubic-bezier(.24,.75,.22,1);
  pointer-events: none;
}
::view-transition-old(tick-window), ::view-transition-new(tick-window) {
  height: 100%;
  object-fit: fill;
  pointer-events: none;
}
::view-transition-old(tick-window) { animation: tick-depart 350ms ease-out both; }
</style>
