<script setup lang="ts">
import { allowsUiMotion } from '../modules/workspace/ui-motion.ts';
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { TICK_ENTRY, isTickDataNode, isTickLoop, isTickTerminal, type TickAction } from '../modules/tick-actions.ts';
import {
  describeTickBlocks, placeTickBlock, placeTickValue, removeTickBlock,
  type TickArm, type TickGap, type TickSocket
} from '../modules/tick-blocks.ts';
import TickBlockPiece, { blockFamily, type BlockSource, type BlockTools } from './TickBlockPiece.vue';
import type { TickFieldEditor } from './TickNodeFields.vue';
import TickLinkRepair from './TickLinkRepair.vue';
import TickBlockMenu, { searchPalette, type BlockMenu } from './TickBlockMenu.vue';
import { useTickViewport } from '../composables/useTickViewport.ts';
import SharedIcon from './SharedIcon.vue';

const props = defineProps<{
  flow: TickAction[];
  selected: TickAction;
  editor: TickFieldEditor;
  groups: { name: string; items: readonly (readonly string[])[] }[];
  createAction: (kind: string, parent: TickAction) => TickAction;
  expanded: boolean;
  error?: string;
}>();
const emit = defineEmits<{ select: [id: string]; change: [actions: TickAction[]] }>();
type Destination = TickGap | TickSocket;
const layout = computed(() => describeTickBlocks(props.flow));
const query = ref('');
const picked = shallowRef<BlockSource>();
const target = ref<TickGap>();
const message = ref('');
const { scene, surface, forms, snaps, transform, zoom, panning, beginPan, movePan, endPan, cancelPan, wheel,
  center, zoomBy, scrollBy, focusAfterEdit } = useTickViewport(props, layout, blockFamily,
  actions => emit('change', actions), text => { message.value = text; });
const removal = ref<{ id: string; count: number }>();
const numbers = computed(() => new Map(props.flow.map((action, i) => [action.id, i + 1])));
const number = (id: string) => numbers.value.get(id)!;
const select = (id: string) => emit('select', id);
const loose = computed(() => 'error' in layout.value ? [] : [...layout.value.looseStatements, ...layout.value.looseValues]);
const menu = shallowRef<BlockMenu>();
const catalog = computed(() => {
  const groups = props.groups.map(group => ({ name: group.name, items: group.items.map(([kind, name]) => ({
    name, source: { kind } as BlockSource
  })) }));
  // 比较和逻辑沿用表达式模板，旧版工程也能打开，不新增动作类型。
  const comparisons = ['<', '>', '==', '!=', '<=', '>='].map(op => [`比较 ${op}`, `%1 ${op} %2`]);
  groups.splice(2, 0, {
    name: '读取变量', items: props.editor.scopeFor(props.selected).map(symbol => ({
      name: symbol.name, source: { kind: 'value', symbol }
    }))
  }, {
    name: '判断与逻辑', items: [...comparisons, ['并且', '%1 && %2'], ['或者', '%1 || %2'], ['不成立', '!%1']]
      .map(([name, template]) => ({ name, source: { kind: 'expression', template } }))
  });
  return groups;
});
const palette = computed(() => searchPalette(catalog.value, query.value));
const tools = computed<BlockTools | undefined>(() => {
  if ('error' in layout.value) return;
  return {
    layout: layout.value, editor: props.editor, number,
    picking: dragging.value || !picked.value ? undefined : isTickDataNode(picked.value.kind) ? 'value' : 'statement',
    moving: picked.value?.id, select, begin, pick, drop, remove
  };
});
function caption(source: BlockSource) {
  return source.symbol?.name || source.template || props.editor.label(source.kind);
}
function cancel() {
  menu.value = undefined;
  if (drag && ghost.value && allowsUiMotion(drag.origin)) {
    drag.origin.animate([{ opacity: .45, scale: '.96' }, { opacity: 1, scale: '1' }], { duration: 165, easing: 'ease-out' });
  }
  clearDrag();
  picked.value = undefined;
  target.value = undefined;
  removal.value = undefined;
  message.value = '';
}
function pick(source: BlockSource, event: MouseEvent) {
  if (suppressClick && event.detail) return;
  if (source.id) select(source.id);
  if (picked.value?.id && picked.value.id === source.id) return cancel();
  removal.value = undefined;
  message.value = '';
  picked.value = source;
  if (isTickDataNode(source.kind)) target.value = undefined;
  else if (target.value) drop(target.value);
}

function newAction(source: BlockSource, at: Destination) {
  const owner = props.editor.byId.get(at.owner)!;
  const stack = 'index' in at && tools.value?.layout.blocks.get(at.owner)?.stacks.find(arm => arm.port === at.port);
  const previous = stack && 'index' in at ? stack.items[at.index - 1]?.action : undefined;
  const parent = previous || owner;
  const action = props.createAction(source.kind, parent);
  if (source.symbol) {
    action.valueType = source.symbol.type;
    action.expressions = { value: source.symbol.name };
  } else if (source.template) {
    const initial = /[&|]|^!/.test(source.template) ? 'false' : '0';
    action.expressions = { value: source.template, 'slot-1': initial, 'slot-2': initial };
  }
  return action;
}
function drop(at: Destination) {
  const source = picked.value;
  if (!source) {
    cancel();
    if ('port' in at) target.value = at;
    return;
  }
  target.value = undefined;
  const action = source.id ? props.editor.byId.get(source.id) : newAction(source, at);
  if (!action) return cancel();
  const result = 'key' in at ? placeTickValue(props.flow, action, at) : placeTickBlock(props.flow, action, at);
  if ('error' in result) {
    message.value = result.error;
    return;
  }
  cancel();
  if (result.actions === props.flow) return;
  focusAfterEdit(action.id!);
  emit('change', result.actions);
  select(action.id!);
}
function remove(id: string) {
  const result = removeTickBlock(props.flow, id);
  if ('error' in result) { message.value = result.error; return; }
  const count = props.flow.length - result.actions.length;
  if (count > 1 && removal.value?.id !== id) {
    cancel();
    removal.value = { id, count };
    return;
  }
  cancel();
  emit('change', result.actions);
  select(TICK_ENTRY);
  scene.value?.focus({ preventScroll: true });
  void nextTick(() => {
    const view = scene.value?.getBoundingClientRect();
    const content = scene.value?.querySelector('[data-tick-kind="entry"]')?.getBoundingClientRect();
    if (view && content && content.bottom < view.top + 30) center();
  });
}

function openMenu(event: MouseEvent | KeyboardEvent) {
  const el = event.target as Element;
  if (el.closest('input,textarea,[contenteditable],.cp-select,.numeric-input__rail') || drag || panning.value) return;
  event.preventDefault();
  event.stopPropagation();
  const socket = el.closest<HTMLElement>('[data-socket]')?.dataset;
  const gap = el.closest<HTMLElement>('.tick-snap')?.dataset;
  const block = el.closest<SVGElement>('[data-tick-id]')?.dataset;
  const id = block?.tickId;
  const action = id ? props.editor.byId.get(id) : undefined;
  let at: Destination | undefined;
  let title = '选择积木';
  if (socket) {
    at = { owner: socket.owner!, key: socket.socket! };
    title = `#${number(at.owner)} · 放入值积木`;
  } else if (gap) {
    at = { owner: gap.owner!, port: gap.port as TickArm, index: Number(gap.index) };
    title = el.closest('.tick-snap')!.getAttribute('aria-label')!;
  } else if (action && id) {
    title = `#${number(id)} · ${props.editor.label(action.kind)}`;
    if (action.kind === TICK_ENTRY) {
      at = { owner: TICK_ENTRY, port: 'next', index: 0 };
      title = '插入到每 Tick 开头';
    } else if (block.owner && !isTickDataNode(action.kind)) {
      // A terminal has no next connector. Insert before it, never after it.
      const stack = tools.value!.layout.blocks.get(block.owner)?.stacks.find(s => s.port === block.arm);
      if (stack) {
        const before = isTickTerminal(action.kind);
        at = { owner: stack.owner, port: stack.port, index: stack.items.findIndex(b => b.action.id === id) + (before ? 0 : 1) };
        title = `在 #${number(id)} ${props.editor.label(action.kind)}${before ? '前' : '后'}插入`;
      }
    }
  } else if (target.value) {
    at = target.value;
    title = '插入到已选位置';
  }
  if (action) select(action.id!);
  const trigger = el.closest<HTMLElement>('button') ?? scene.value!;
  const rect = trigger.getBoundingClientRect();
  const x = 'clientX' in event ? event.clientX : rect.left + rect.width / 2;
  const y = 'clientY' in event ? event.clientY : rect.top + rect.height / 2;
  menu.value = { x, y, trigger, at, title, block: action && id && !socket && id !== TICK_ENTRY && !tools.value!.layout.shared.has(id)
    ? { id, kind: action.kind } : undefined };
}
function chooseBlock(source: BlockSource) {
  const at = menu.value?.at;
  cancel();
  picked.value = source;
  if (at && !source.id) drop(at);
  else scene.value?.focus({ preventScroll: true });
}

// 拖动期间只标记落点；松手一次性提交，失焦、取消或切换编辑器都不写工程。
const ghost = shallowRef<{ x: number; y: number }>();
const dragging = computed(() => !!ghost.value);
const highlighted = shallowRef<HTMLElement>();
let drag: { source: BlockSource; pointer: number; x: number; y: number; origin: HTMLElement } | undefined;
let scrollFrame = 0;
let suppressClick = false;
function highlight(element?: HTMLElement) {
  if (element === highlighted.value) return;
  highlighted.value?.classList.remove('snap-active');
  highlighted.value = element;
  element?.classList.add('snap-active');
}
// 吸附后预览占据插槽本身，不在鼠标附近再放一份标签。只读视口坐标，不改变积木布局。
const dock = shallowRef<{ transform: string; width: string }>();
watch([highlighted, transform], ([slot]) => {
  if (!slot) { dock.value = undefined; return; }
  const field = slot.querySelector('.flow-parameter-value');
  const rect = (field || slot).getBoundingClientRect();
  const scale = zoom.value / 100;
  dock.value = { transform: `translate3d(${rect.left}px, ${rect.top + (rect.height - 22 * scale) / 2}px, 0) scale(${scale})`,
    width: `${rect.width / scale}px` };
}, { flush: 'post' });
const preview = computed(() => {
  if (dock.value) return dock.value;
  const { x, y } = ghost.value!;
  const left = x + 208 > window.innerWidth ? x - 196 : x + 16;
  return { transform: `translate3d(${Math.max(4, left)}px, ${Math.max(4, Math.min(y - 18, window.innerHeight - 76))}px, 0)` };
});
function hit(x: number, y: number): HTMLElement | undefined {
  const el = document.elementFromPoint(x, y);
  if (!el || !scene.value?.contains(el)) return;
  if (isTickDataNode(drag!.source.kind)) return el.closest<HTMLElement>('[data-socket]') || undefined;
  const gap = el.closest<HTMLElement>('.tick-snap');
  if (gap) return gap;
  let nearest: HTMLElement | undefined;
  let distance = Math.min(38, 32 * zoom.value / 100);
  for (const candidate of scene.value.querySelectorAll<HTMLElement>('.tick-snap')) {
    const box = candidate.getBoundingClientRect();
    const d = Math.hypot(Math.max(0, box.left - x, x - box.right), y - box.top - box.height / 2);
    if (d < distance) { distance = d; nearest = candidate; }
  }
  return nearest;
}
function scrollScene() {
  if (!ghost.value || !scene.value) return;
  const { x, y } = ghost.value;
  const box = scene.value.getBoundingClientRect();
  if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) {
    const bounds = scene.value.querySelector('.blocklyBlockCanvas')!.getBoundingClientRect();
    const dx = x - box.left < 30 && bounds.left < box.left ? -8 : box.right - x < 30 && bounds.right > box.right ? 8 : 0;
    const dy = y - box.top < 30 && bounds.top < box.top ? -9 : box.bottom - y < 30 && bounds.bottom > box.bottom ? 9 : 0;
    if (dx || dy) scrollBy(dx, dy);
  }
  scrollFrame = requestAnimationFrame(scrollScene);
}
function begin(event: PointerEvent, source: BlockSource) {
  if (event.button !== 0 || !event.isPrimary || panning.value) return;
  suppressClick = false;
  drag = { source, pointer: event.pointerId, x: event.clientX, y: event.clientY, origin: event.currentTarget as HTMLElement };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', finish, true);
  window.addEventListener('pointercancel', cancel);
  window.addEventListener('blur', cancel);
  window.addEventListener('keydown', onKey, true);
}
function move(event: PointerEvent) {
  if (drag?.pointer !== event.pointerId) return;
  const { clientX: x, clientY: y } = event;
  if (!ghost.value) {
    if (Math.hypot(x - drag.x, y - drag.y) < 5) return;
    target.value = undefined;
    message.value = '';
    removal.value = undefined;
    picked.value = drag.source;
    // 先让指针模式的命中区生效，避免第一次移动就松开时落点偏移。
    void nextTick(() => { if (ghost.value) highlight(hit(ghost.value.x, ghost.value.y)); });
    scrollFrame = requestAnimationFrame(scrollScene);
  }
  ghost.value = { x, y };
  highlight(hit(x, y));
}
function finish(event: PointerEvent) {
  if (drag?.pointer !== event.pointerId) return;
  if (!ghost.value) return clearDrag();
  const element = hit(event.clientX, event.clientY);
  if (!element) return cancel();
  clearDrag();
  const { owner, port, index, socket } = element.dataset;
  drop(socket ? { owner: owner!, key: socket } : { owner: owner!, port: port as TickArm, index: Number(index) });
}
function clearDrag() {
  if (ghost.value) suppressClick = true;
  window.removeEventListener('pointermove', move);
  window.removeEventListener('pointerup', finish, true);
  window.removeEventListener('pointercancel', cancel);
  window.removeEventListener('blur', cancel);
  window.removeEventListener('keydown', onKey, true);
  cancelAnimationFrame(scrollFrame);
  drag = undefined;
  ghost.value = undefined;
  highlight();
}
watch(transform, () => {
  const point = ghost.value;
  if (point) highlight(hit(point.x, point.y));
}, { flush: 'post' });
function onKey(event: KeyboardEvent) {
  if (event.isComposing || event.defaultPrevented || document.querySelector('.cp-select-open')) return;
  if (event.key === 'Delete' && event.target instanceof Element && event.target.matches('.piece-label, .piece-grip')) {
    const id = event.target.closest<HTMLElement>('[data-tick-id]')?.dataset.tickId;
    event.stopPropagation();
    if (!event.repeat && !drag && !panning.value && id && id !== TICK_ENTRY) remove(id);
    return;
  }
  if (event.key !== 'Escape') return;
  if (panning.value) {
    event.preventDefault();
    event.stopPropagation();
    return cancelPan();
  }
  if (!picked.value && !target.value && !drag && !removal.value && !message.value) return;
  event.preventDefault();
  event.stopPropagation();
  cancel();
}
watch(() => props.flow, cancel);
watch(() => props.expanded, cancel);
onBeforeUnmount(clearDrag);
</script>

<template>
  <TickLinkRepair v-if="'error' in layout || layout.needsRepair" :flow="flow" :label="editor.label"
    :reason="'error' in layout ? layout.error : '未连接的积木存在无效引用或交叉路径'" @change="emit('change', $event)" />
  <div v-else-if="tools" class="block-editor" :class="{ 'block-expanded': expanded }" :data-picking="tools.picking"
    :data-dragging="ghost && picked ? (isTickDataNode(picked.kind) ? 'value' : 'statement') : undefined" @keydown="onKey">
    <div class="block-bar">
      <div class="block-strip" role="status">
        <template v-if="removal">
          <span>删除 #{{ number(removal.id) }} 及关联动作，共 {{ removal.count }} 块？</span>
          <button type="button" class="btn small danger" @click="remove(removal.id)">确认删除</button>
        </template>
        <span v-else-if="message" class="block-error">{{ message }}</span>
        <span v-else-if="dragging" class="block-help">{{ highlighted ? '松开放入' : '拖到积木连接处' }} · Esc 取消</span>
        <span v-else-if="picked">{{ caption(picked) }} · {{ tools.picking === 'value' ? '选择要放入的参数槽' : '选择插入位置' }}</span>
        <span v-else-if="target">已选位置 · 右键或从工具箱选择动作</span>
        <span v-else-if="error" class="block-error">{{ error }}</span>
        <span v-else class="block-help">右键添加积木 · 拖边缘移动整组 · 拖十字移动单块 · 拖空白平移 · Ctrl + 滚轮缩放</span>
        <button v-if="!dragging && (picked || target || removal || message)" type="button" class="btn small" @click="cancel">取消</button>
      </div>
      <div class="block-controls">
        <button v-if="loose.length" type="button" class="btn small" @click="center(true)">未连接 {{ loose.length }}</button>
        <slot name="actions" />
        <div class="block-zoom" role="group" aria-label="积木视口">
          <button type="button" title="缩小" aria-label="缩小积木" :disabled="zoom <= 25" @click="zoomBy(-10)"><SharedIcon name="minus" /></button>
          <button type="button" title="恢复 100% 并回到入口" aria-label="回到入口" @click="center(false, true)">{{ zoom }}%</button>
          <button type="button" title="放大" aria-label="放大积木" :disabled="zoom >= 200" @click="zoomBy(10)"><SharedIcon name="plus" /></button>
          <button type="button" title="适应画布" aria-label="适应画布" @click="center(true, true)"><SharedIcon name="circle-dot" /></button>
        </div>
      </div>
    </div>
    <div v-if="$slots.symbols" class="tick-symbols"><slot name="symbols" /></div>
    <div class="block-workbench">
      <aside class="block-palette" aria-label="积木工具箱">
        <input v-model="query" class="input" type="search" placeholder="搜索积木" aria-label="搜索积木" />
        <div class="block-catalog">
          <div v-if="loose.length" class="block-loose">
            <strong>未连接 · 接入后生效</strong>
            <div v-for="item in loose" :key="item.id" class="loose-row">
              <button type="button" class="block-sample" :data-family="blockFamily(item.kind)"
                @pointerdown="begin($event, item)" @click="pick(item, $event)">#{{ number(item.id!) }} · {{ editor.label(item.kind) }}
                <span v-if="(layout.looseStacks.get(item.id!)?.length ?? 0) > 1">及后续</span>
              </button>
              <button class="btn small" type="button" aria-label="删除未连接积木" @click="remove(item.id!)"><SharedIcon name="trash" /></button>
            </div>
          </div>
          <section v-for="group in palette" :key="group.name" class="block-group" :aria-label="group.name">
            <strong>{{ group.name }}</strong>
            <button v-for="{ name, source } in group.items" :key="name" type="button" class="block-sample" :title="name"
              :data-palette-kind="source.kind" :data-family="blockFamily(source.kind)" :class="{ 'sample-value': isTickDataNode(source.kind) }"
              :aria-pressed="!!picked && !picked.id && picked.kind === source.kind && caption(picked) === caption(source)"
              @pointerdown="begin($event, source)" @click="pick(source, $event)"><span>{{ name }}</span></button>
          </section>
          <p v-if="!palette.length" class="block-empty">未找到积木</p>
        </div>
      </aside>
      <div ref="scene" class="block-scene" :class="{ 'is-panning': panning }" tabindex="0" role="region" aria-label="每 Tick 积木区"
        @contextmenu.capture="openMenu" @keydown.shift.f10.capture="openMenu"
        @pointerdown.capture="beginPan" @pointermove="movePan" @pointerup="endPan" @pointercancel="cancelPan"
        @lostpointercapture="endPan" @wheel.capture="wheel" @auxclick.middle.prevent>
        <div ref="surface" class="block-surface"></div>
        <Teleport v-for="form in forms" :key="form.id" :to="form.host">
          <TickBlockPiece v-if="editor.byId.has(form.id)" :action="editor.byId.get(form.id)!" :tools="tools" :ports="form.ports" />
        </Teleport>
        <div class="block-snaps" :style="{ transform }">
          <button v-for="gap in snaps" :key="`${gap.owner}/${gap.port}/${gap.index}`" type="button" class="tick-snap"
            :class="{ 'snap-empty': gap.empty }" :style="{ left: `${gap.x}px`, top: `${gap.y}px` }"
            :data-owner="gap.owner" :data-port="gap.port" :data-index="gap.index"
            :aria-pressed="target?.owner === gap.owner && target.port === gap.port && target.index === gap.index"
            :aria-label="`插入到 #${number(gap.owner)} ${gap.port === 'otherwise' ? '否则' : gap.port === 'body' ? '循环体' : '执行'}第 ${gap.index + 1} 位`"
            @click="drop(gap)">{{ gap.empty ? '＋ 放入动作' : '＋' }}</button>
        </div>
      </div>
    </div>
    <Transition name="ui-menu" @before-leave="el => el.setAttribute('inert', '')">
      <TickBlockMenu v-if="menu" :menu="menu" :catalog="catalog" :layout="tools.layout" @choose="chooseBlock"
        @remove="menu = undefined; remove($event)" @close="menu = undefined" />
    </Transition>
    <Teleport to="body">
      <div v-if="ghost && picked" class="block-ghost" aria-hidden="true" :data-family="blockFamily(picked.kind)"
        :class="{ 'is-docked': highlighted, 'is-value': isTickDataNode(picked.kind) }" :style="preview">
        <div class="ghost-shape">
          <span class="ghost-title">{{ caption(picked) }}</span>
          <template v-if="!highlighted && (picked.kind === 'branch' || isTickLoop(picked.kind))">
            <i class="ghost-arm"></i><i v-if="picked.kind === 'branch'" class="ghost-arm"></i>
          </template>
          <i v-if="!isTickDataNode(picked.kind) && !isTickTerminal(picked.kind)" class="ghost-tab"></i>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.block-editor { container: tick-blocks / inline-size; display: flex; flex-direction: column; min-inline-size: 0; min-block-size: 0; color: var(--text); }
.block-bar, .block-controls, .block-strip, .loose-row { display: flex; align-items: center; gap: var(--control-gap, 8px); flex-wrap: wrap; }
.block-bar { justify-content: space-between; padding-bottom: 8px; flex: none; }
.block-controls { margin-inline-start: auto; }
.block-strip { min-height: 32px; font-size: 12px; color: var(--text-soft, var(--muted)); }
.block-zoom { display: inline-flex; align-items: center; border-radius: var(--radius2); border: 1px solid var(--line2); background: var(--panel2); padding: 2px; }
.block-zoom button { display: inline-grid; place-items: center; color: var(--text); background: transparent; border: none; border-radius: var(--radius3); font: inherit; font-size: 12px; font-variant-numeric: tabular-nums; height: 28px; min-width: 28px; cursor: pointer; }
.block-zoom button:nth-child(2) { min-width: 52px; }
.block-zoom button:hover:not(:disabled) { background: var(--hover-veil, var(--panel)); color: var(--accent); }
.block-zoom button:disabled { opacity: .45; cursor: default; }
.tick-symbols { flex: none; min-width: 0; max-height: 30dvh; overflow: auto; margin-bottom: 8px; }
.block-strip span { overflow-wrap: anywhere; }
.block-strip button { flex: none; }
.block-error { color: var(--warning, var(--danger)); }
.block-workbench { display: grid; grid-template-columns: clamp(164px, 21%, 218px) minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); height: 430px; border-radius: var(--radius2); overflow: hidden; border: 1px solid var(--line2); }
.block-expanded .block-workbench { flex: 1; min-height: 0; height: auto; }
.block-palette { display: flex; flex-direction: column; min-width: 0; gap: 8px; padding: 10px; border-inline-end: 1px solid var(--line); background: var(--glass-base, var(--panel)); }
.block-palette > input { min-width: 0; width: 100%; flex: none; }
.block-catalog { overflow: auto; overscroll-behavior: contain; scrollbar-width: thin; padding: 0 3px 10px; }
.block-group { display: grid; gap: 6px; padding-block: 8px; }
.block-group strong, .block-loose strong, .block-empty { color: var(--text-soft, var(--muted)); font-size: 12px; font-weight: 600; margin-bottom: 2px; }
.block-editor :deep([data-family="event"]) { --family-color: var(--accent); }
.block-editor :deep([data-family="control"]), .block-ghost[data-family="control"] { --family-color: var(--warning, var(--accent)); }
.block-editor :deep([data-family="variable"]), .block-ghost[data-family="variable"] { --family-color: color-mix(in srgb, var(--danger) 75%, var(--warning, var(--accent))); }
.block-editor :deep([data-family="action"]), .block-ghost[data-family="action"] { --family-color: var(--accent); }
.block-editor :deep([data-family="operation"]), .block-ghost[data-family="operation"] { --family-color: var(--ok, var(--accent)); }
.block-sample { position: relative; display: flex; align-items: center; min-width: 0; gap: 6px; padding: 7px 10px; border-radius: var(--radius3); font: inherit; font-size: 13px; font-weight: 600; text-align: left; color: var(--text); background: color-mix(in srgb, var(--family-color) 20%, var(--card)); border: 1px solid color-mix(in srgb, var(--family-color) 45%, var(--line)); }
.block-sample { cursor: grab; user-select: none; touch-action: pan-y; }
.block-sample span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.block-sample:not(.sample-value)::after { content: ''; position: absolute; left: 16px; top: 100%; width: 22px; height: 4px; clip-path: polygon(0 0, 100% 0, 80% 100%, 20% 100%); background: color-mix(in srgb, var(--family-color) 55%, var(--line)); }
.sample-value { border-radius: var(--radius); }
.block-sample:hover, .block-sample[aria-pressed="true"] { border-color: var(--family-color); background: color-mix(in srgb, var(--family-color) 35%, var(--card)); }
.block-sample:active { cursor: grabbing; }
.block-ghost { position: fixed; inset: 0 auto auto 0; width: 180px; z-index: 1600; pointer-events: none; transform-origin: top left; color: var(--text); font: 600 13px/1.2 var(--font-ui, system-ui); }
.ghost-shape { --face: color-mix(in srgb, var(--family-color) 27%, var(--card)); --edge: color-mix(in srgb, var(--family-color) 78%, var(--text)); position: relative; filter: drop-shadow(0 5px 7px rgb(0 0 0 / 25%)); }
.ghost-title { display: block; padding: 0 12px 0 30px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; height: 36px; line-height: 34px; background: var(--face); border: 1px solid var(--edge); border-radius: var(--radius3); }
.ghost-title::before { content: ''; position: absolute; top: 12px; left: 10px; width: 9px; height: 12px; background: radial-gradient(circle, currentColor 1px, transparent 1.3px) 0 0 / 4px 4px; opacity: .65; }
.ghost-arm { display: block; position: relative; height: 18px; margin-top: -1px; border: 1px solid var(--edge); border-top: none; border-right: none; border-bottom-left-radius: var(--radius3); background: linear-gradient(var(--face), var(--face)) left / 30px 100% no-repeat, linear-gradient(var(--face), var(--face)) bottom / 100% 6px no-repeat; }
.ghost-arm::before { content: ''; position: absolute; inset: 0 0 6px 29px; border: 1px solid var(--edge); border-block-start: none; border-inline-end: none; border-bottom-left-radius: var(--radius3); }
.ghost-tab { position: absolute; top: calc(100% - 1px); left: 15px; width: 16px; height: 5px; background: var(--edge); clip-path: polygon(0 0, 100% 0, 70% 100%, 30% 100%); }
.is-value .ghost-title { border-radius: var(--radius); }
.is-docked .ghost-shape { --face: color-mix(in srgb, var(--family-color) 34%, var(--card)); filter: drop-shadow(0 0 3px color-mix(in srgb, var(--family-color) 55%, transparent)); }
.is-docked .ghost-title { height: 22px; font-size: 12px; line-height: 20px; }
.is-docked .ghost-title::before { top: 5px; }
.is-docked .ghost-tab { height: 4px; }
@media (prefers-reduced-motion: no-preference) {
  .block-ghost:not(.is-docked) .ghost-shape { animation: pick-up 145ms ease-out both; }
  .block-ghost.is-docked { transition: transform 105ms cubic-bezier(.18,.8,.28,1), width 105ms ease-out; }
  .is-docked .ghost-shape { animation: lock-in 160ms ease-out both; }
  @keyframes pick-up { from { opacity: .55; transform: scale(.93); } to { transform: rotate(-2deg); } }
  @keyframes lock-in { from { opacity: .6; transform: scale(.94); } 70% { transform: scale(1.02); } to { transform: scale(1); } }
}
.block-scene { position: relative; overflow: clip; min-width: 0; min-height: 0; touch-action: none; background: radial-gradient(var(--line2) 1px, transparent 1px) 0 0 / 20px 20px var(--panel2, var(--bg)); }
.block-surface { position: absolute; inset: 0; }
.block-surface :deep(.blocklySvg), .block-surface :deep(.blocklyMainBackground) { background: transparent; fill: transparent; stroke: none; cursor: grab; }
.block-surface :deep(.blocklyMainBackground) { pointer-events: all; }
.block-surface :deep(.blocklyText) { fill: var(--text-soft); font: 600 12px system-ui; }
.block-surface :deep(.blocklyScrollbarHandle) { fill: var(--line2); }
/* Blockly 拼接后的 SVG 波纹位于整张画布上方，不能截获下一次按下。 */
.block-surface :deep(circle:has(> animate)) { pointer-events: none; stroke: var(--accent); }
@media (prefers-reduced-motion: reduce) {
  .block-surface :deep(circle:has(> animate)) { visibility: hidden; }
}
.block-surface :deep([data-family] > .blocklyPath) { fill: color-mix(in srgb, var(--family-color) 20%, var(--card)); stroke: color-mix(in srgb, var(--family-color) 65%, var(--line)); stroke-width: 1.2; }
.block-surface :deep(.piece-selected > .blocklyPath) { stroke: var(--family-color); stroke-width: 2; }
.block-surface :deep(foreignObject) { overflow: visible; pointer-events: auto; }
.block-surface :deep(foreignObject input) { user-select: text; }
.block-snaps { position: absolute; inset: 0; pointer-events: none; transform-origin: top left; }
.tick-snap { pointer-events: auto; position: absolute; transform: translate(25px, -50%); height: 18px; min-width: 24px; padding: 0 5px; font: 600 12px system-ui; color: var(--text-soft); background: var(--panel); border: 1px solid var(--line2); border-radius: var(--radius3); cursor: pointer; white-space: nowrap; }
.tick-snap.snap-empty:not([data-owner="entry"]) { transform: translate(25px, 3px); }
.block-editor:not([data-picking="statement"]) .tick-snap:not(.snap-empty, :hover, :focus-visible, [aria-pressed="true"]) { opacity: 0; }
.block-editor[data-picking="statement"] .tick-snap, .tick-snap:hover, .tick-snap[aria-pressed="true"] { color: var(--accent); border-color: var(--accent); }
.block-editor[data-picking="statement"] .tick-snap:hover { background: var(--accent); color: var(--bg); }
.block-editor[data-dragging] .tick-snap, .block-scene:has(.blocklyDragging) .tick-snap { opacity: 0; pointer-events: none; }
.block-editor[data-dragging="statement"] .tick-snap { transform: translate(-14px, -50%); width: 230px; height: 22px; }
.block-editor[data-dragging="statement"] .snap-empty:not([data-owner="entry"]) { transform: translate(-14px, 1px); }
.block-editor[data-dragging] .block-scene, .block-editor[data-dragging] .block-scene :deep(*) { cursor: grabbing; user-select: none; }
.block-editor[data-dragging] :deep(.piece-moving) { opacity: .45; outline: none; }
.block-surface :deep(.blocklyDragging > .blocklyPath) { stroke: var(--family-color); stroke-width: 2; filter: drop-shadow(0 4px 6px rgb(0 0 0 / 25%)); }
.block-scene.is-panning, .block-scene.is-panning :deep(*) { cursor: grabbing; user-select: none; }
.block-editor[data-picking="value"] :deep([data-socket]) { outline: 1px dashed var(--accent); outline-offset: 2px; border-radius: var(--radius3); }
.block-editor[data-dragging="value"] :deep(.snap-active .flow-parameter-value) { opacity: 0; }
.block-editor :deep(button:focus-visible) { outline: 2px solid var(--focus-color, var(--accent)); outline-offset: 1px; }
.block-loose { display: grid; gap: 6px; padding-block: 12px; }
@container tick-blocks (max-width: 720px) {
  .block-strip:has(.block-help) { display: none; }
  .block-controls { width: 100%; }
  .block-zoom { margin-inline-start: auto; }
}
@container tick-blocks (max-width: 560px) {
  .block-workbench { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); }
  .block-palette { border-inline-end: 0; border-block-end: 1px solid var(--line); padding: 7px; gap: 4px; }
  .block-catalog { display: flex; gap: 12px; padding: 0 2px 5px; }
  .block-group { display: flex; flex: none; padding: 4px 0; align-items: center; }
  .block-group strong { margin: 0; }
  .block-sample { padding: 6px 8px; touch-action: pan-x; }
}
</style>
