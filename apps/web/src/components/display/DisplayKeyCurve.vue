<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue';
import SharedIcon from '../SharedIcon.vue';
import { defaultHandles } from '../../modules/bezier/keyframe.ts';
import type { DisplayKey } from '../../modules/display/project';
import { interpolationModes } from './icons';

const props = defineProps<{ panelId: string; label: string; frame: DisplayKey; previousTick: number }>();
const emit = defineEmits<{ drag: [active: boolean] }>();
const open = ref(false);
const plot = ref<HTMLElement>();
const presets = [
  { name: '缓入', handles: [.42, 0, 1, 1] },
  { name: '缓出', handles: [0, 0, .58, 1] },
  { name: '缓入缓出', handles: [.42, 0, .58, 1] }
];
const handles = computed(() => props.frame.handles ?? defaultHandles);
const bezier = computed(() => props.frame.interpolation === 'bezier');
const matches = (values: number[]) => values.every((v, i) => handles.value[i] === v);
function apply(values: number[]) {
  if (!matches(values)) props.frame.handles = [...values];
  props.frame.interpolation = 'bezier';
}

// Y 可越过端点。拖动时固定坐标范围，松手后让图表容纳新的极值。
const drag = shallowRef<{
  pointer: number; button: HTMLButtonElement; index: number; x: number; y: number;
  rect: DOMRect; range: { high: number; span: number }; original: DisplayKey['handles']; mode: DisplayKey['interpolation'];
}>();
const range = computed(() => {
  if (drag.value) return drag.value.range;
  const [, a, , b] = handles.value;
  const high = Math.max(1, a, b);
  const span = high - Math.min(0, a, b);
  return { high: high + span * .15, span: span * 1.3 };
});
const y = (progress: number) => 100 * (range.value.high - progress) / range.value.span;
const controls = computed(() => [0, 2].map(i => ({ x: handles.value[i] * 100, y: y(handles.value[i + 1]) })));
const curve = computed(() => {
  const [a, b] = controls.value;
  const start = `M0 ${y(0)}`;
  if (props.frame.interpolation === 'hold') return `${start} H100 V${y(1)}`;
  return `${start} ${bezier.value ? `C${a.x} ${a.y} ${b.x} ${b.y}` : 'L'} 100 ${y(1)}`;
});

function begin(e: PointerEvent, index: number) {
  if (e.button !== 0 || drag.value) return;
  const button = e.currentTarget as HTMLButtonElement;
  button.focus({ preventScroll: true });
  button.setPointerCapture(e.pointerId);
  button.ownerDocument.defaultView?.addEventListener('blur', cancel);
  drag.value = { pointer: e.pointerId, button, index, x: e.clientX, y: e.clientY, rect: plot.value!.getBoundingClientRect(),
    range: range.value, original: props.frame.handles, mode: props.frame.interpolation };
  emit('drag', true);
}
function restore() {
  const state = drag.value!;
  props.frame.interpolation = state.mode;
  if (state.original) props.frame.handles = state.original;
  else delete props.frame.handles;
}
function adjust(index: number, start: number[], dx: number, dy: number) {
  const next = [...start];
  if (dx) next[index] = Math.min(1, Math.max(0, +(next[index] + dx).toFixed(3)));
  if (dy) next[index + 1] = +(next[index + 1] + dy).toFixed(3);
  if (next[index] === start[index] && next[index + 1] === start[index + 1]) {
    if (drag.value) restore();
    return;
  }
  apply(next);
}
function move(e: PointerEvent) {
  const d = drag.value;
  if (!d || d.pointer !== e.pointerId) return;
  adjust(d.index, d.original ?? defaultHandles, (e.clientX - d.x) / d.rect.width, (d.y - e.clientY) * d.range.span / d.rect.height);
}
function finish(e?: PointerEvent) {
  const d = drag.value;
  if (!d || (e && e.pointerId !== d.pointer)) return;
  if (e?.type === 'pointerup') move(e);
  else restore();
  drag.value = undefined;
  d.button.ownerDocument.defaultView?.removeEventListener('blur', cancel);
  if (d.button.hasPointerCapture(d.pointer)) d.button.releasePointerCapture(d.pointer);
  emit('drag', false);
}
function cancel() { finish(); }
onBeforeUnmount(cancel);
function toggle(e: Event) {
  open.value = (e as ToggleEvent).newState === 'open';
  if (!open.value) cancel();
}
function key(e: KeyboardEvent) {
  if (drag.value) {
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') cancel();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && ['z', 'y', 's'].includes(e.key.toLowerCase())) return;
  e.stopPropagation();
  const i = (e.target as HTMLElement).dataset.control;
  if (i === undefined || !e.key.startsWith('Arrow')) return;
  e.preventDefault();
  const dx = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
  const dy = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0;
  adjust(Number(i), handles.value, dx * .01, dy * .01);
}
</script>

<template>
  <div :id="panelId" popover="auto" class="key-curve" role="dialog" tabindex="-1" autofocus :aria-label="`${label}到达曲线`"
    @beforetoggle="toggle" @keydown="key">
    <div class="row heading">
      <strong>{{ label }}曲线</strong>
      <span v-if="previousTick >= 0">{{ previousTick }} → {{ frame.tick }} tick</span>
      <span v-else>首帧 · {{ frame.tick }} tick</span>
      <button type="button" aria-label="关闭曲线" title="关闭曲线 (Esc)" :popovertarget="panelId" popovertargetaction="hide"><SharedIcon name="x" /></button>
    </div>
    <small v-if="previousTick < 0">曲线作用于前一帧到本帧。请选择同轨的后一帧查看效果。</small>
    <div class="row modes">
      <button v-for="(item, mode) in interpolationModes" :key="mode" type="button" :aria-pressed="frame.interpolation === mode"
        @click="frame.interpolation = mode"><SharedIcon :name="item.icon" />{{ item.label }}</button>
    </div>
    <div class="graph">
      <div ref="plot" class="plot">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path v-for="p in [0, .25, .5, .75, 1]" :key="p" class="grid" :d="`M0 ${y(p)} H100 M${p * 100} ${y(0)} V${y(1)}`" />
          <path class="guide" :d="`M0 ${y(0)} L100 ${y(1)}`" />
          <path v-for="(p, i) in controls" :key="i" class="tangent" :d="`M${i * 100} ${y(i)} L${p.x} ${p.y}`" />
          <path class="curve" :d="curve" />
        </svg>
        <button v-for="(p, i) in controls" :key="i" type="button" class="point" :data-control="i * 2"
          :aria-label="`曲线控制点 ${i + 1}`" :title="`控制点 ${i + 1} · 拖动或按方向键调整`"
          :style="{ left: `${p.x}%`, top: `${p.y}%` }" @pointerdown.prevent="begin($event, i * 2)"
          @pointermove="move" @pointerup="finish" @pointercancel="finish" @lostpointercapture="finish">{{ i + 1 }}</button>
      </div>
    </div>
    <small>横轴 X 时间 · 纵轴 Y 进度 · 拖动控制点{{ bezier ? '调整曲线' : '切换为贝塞尔' }}</small>
    <div class="row presets">
      <button v-for="preset in presets" :key="preset.name" type="button" :aria-pressed="bezier && matches(preset.handles)"
        @click="apply(preset.handles)">{{ preset.name }}</button>
      <button type="button" title="恢复默认贝塞尔控制点" @click="apply(defaultHandles)">重置</button>
    </div>
    <slot v-if="open" :in-panel="true" />
  </div>
  <slot v-if="!open" :in-panel="false" />
</template>

<style scoped>
.key-curve {
  position: fixed; inset: auto; margin: 0; box-sizing: border-box;
  width: min(350px, 100vw - 20px); max-height: min(490px, 100dvh - 20px); overflow: auto;
  position-anchor: --frame-curve;
  left: clamp(10px, anchor(center, 50vw) - 175px, 100vw - 360px);
  bottom: clamp(10px, 100dvh - anchor(top, 100dvh) + 6px, 100dvh - 500px);
  padding: 12px; border: 1px solid var(--line2); border-radius: var(--radius2); font: inherit;
  background: var(--glass-base, var(--panel)); color: var(--text); box-shadow: var(--glass-shadow-modal, var(--shadow));
}
.key-curve:popover-open { display: grid; gap: 8px; grid-template-columns: minmax(0,1fr); }
.key-curve .heading button { margin-inline-start: auto; }
.key-curve .modes button, .key-curve .heading button { display: inline-flex; align-items: center; justify-content: center; gap: 4px; }
.modes button, .presets button { flex: 1 0 auto; }
.graph { background: var(--panel2); border: 1px solid var(--line); border-radius: var(--radius3); padding: 4px 16px; overflow: clip; }
.plot { position: relative; height: clamp(112px, 20dvh, 160px); }
.plot svg { width: 100%; height: 100%; fill: none; }
.plot path { vector-effect: non-scaling-stroke; }
.grid { stroke: var(--line); }
.guide { stroke: var(--line2); stroke-dasharray: 4 4; }
.tangent { stroke: var(--muted); }
.curve { stroke: var(--accent); stroke-width: 2.5; }
.key-curve .plot button.point {
  position: absolute; translate: -50% -50%; width: 22px; min-height: 22px; padding: 0;
  border: 2px solid var(--accent); border-radius: 50%; font-size: 11px; line-height: 18px;
  background: var(--panel); cursor: grab; touch-action: none; user-select: none;
}
.key-curve .plot button.point:is(:hover,:focus-visible,:active) { z-index: 1; outline: 2px solid var(--text); outline-offset: 1px; }
.key-curve .plot button.point:active { cursor: grabbing; }
</style>
