<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import SharedIcon from '../SharedIcon.vue';
import type { DisplayKey, DisplayTrack, Property } from '../../modules/display/scene';
import { planTimelineMove, type TimelineKeyRef } from '../../modules/display/timeline-selection';

const props = defineProps<{
  rows: { property: Property; track?: DisplayTrack }[]; labels: Record<Property, string>;
  tick: number; end: number; duration: number; canWrite: boolean; selected: TimelineKeyRef[];
}>();
const emit = defineEmits<{
  seek: [tick: number]; add: [property: Property, tick?: number]; move: [delta: number, anchor: DisplayKey];
  menu: [event: MouseEvent | KeyboardEvent, property: Property, tick: number, key?: DisplayKey];
  feedback: [text: string];
}>();
const selection = defineModel<Set<DisplayKey>>('selection', { required: true });
const list = ref<HTMLElement>();
const ruler = ref<HTMLElement>();
const showEmpty = ref(true);
const visible = computed(() => showEmpty.value ? props.rows : props.rows.filter(row => row.track?.keys.length));
const zoom = ref(1);
const width = ref(0);
const marks = computed(() => {
  const count = Math.min(160, Math.max(2, Math.floor(width.value / 68)));
  const step = Math.max(1, Math.ceil(props.end / count));
  const values: number[] = [0];
  for (let tick = step; tick <= props.end - step * .7; tick += step) values.push(tick);
  values.push(props.end);
  return values;
});
const observer = new ResizeObserver(([entry]) => { width.value = entry.contentRect.width; });
onMounted(() => observer.observe(ruler.value!));
const percent = (tick: number) => `${100 * Math.min(tick, props.end) / props.end}%`;
function tickAt(x: number) {
  const rect = ruler.value!.getBoundingClientRect();
  return Math.max(0, Math.min(props.end, Math.round((x - rect.left) / rect.width * props.end)));
}
function adjustZoom(value: number, x?: number) {
  if (gesture || !list.value || !ruler.value) return;
  const rect = ruler.value.getBoundingClientRect();
  const fraction = x === undefined ? props.tick / props.end : Math.max(0, (x - rect.left) / rect.width);
  zoom.value = Math.min(16, Math.max(1, value));
  void nextTick(() => {
    if (!list.value || !ruler.value) return;
    list.value.scrollLeft += fraction * (ruler.value.getBoundingClientRect().width - rect.width);
  });
}
function wheel(event: WheelEvent) {
  if (!event.altKey || !event.deltaY) return;
  event.preventDefault();
  adjustZoom(zoom.value * (event.deltaY < 0 ? 1.25 : .8), event.clientX);
}
watch(() => props.tick, tick => {
  if (gesture || zoom.value === 1 || !list.value || !ruler.value) return;
  const el = list.value;
  const x = tick / props.end * ruler.value.clientWidth;
  const viewWidth = el.clientWidth - ruler.value.offsetLeft;
  if (x < el.scrollLeft || x + 13 > el.scrollLeft + viewWidth) el.scrollLeft = x - viewWidth / 2;
});

const ids = new WeakMap<DisplayKey, number>();
let counter = 0;
function idOf(key: DisplayKey) {
  if (!ids.has(key)) ids.set(key, ++counter);
  return ids.get(key)!;
}
const modifier = (e: MouseEvent | KeyboardEvent) => e.ctrlKey || e.metaKey || e.shiftKey;
function pick(key: DisplayKey, toggle: boolean) {
  const next = new Set(toggle ? selection.value : []);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  selection.value = next;
  emit('seek', key.tick);
  if (!next.has(key)) list.value?.focus({ preventScroll: true });
}

// Keep data and DOM order untouched during a drag. Only pointerup commits a valid plan.
interface Point { x: number; y: number }
type Gesture = { element: HTMLElement; pointer: number; start: Point; prior: Set<DisplayKey>; view: Window } & (
  | { type: 'ruler' }
  | { type: 'move'; anchor: DisplayKey; scale: number }
  | { type: 'box'; add: boolean; hits: { key: DisplayKey; x: number; y: number }[] }
);
let gesture: Gesture | undefined;
let scrollFrame = 0;
const marquee = ref<{ left: number; top: number; width: number; height: number }>();
const preview = ref(0);
function point(event: PointerEvent) {
  const el = list.value!;
  const rect = el.getBoundingClientRect();
  return { x: event.clientX - rect.left + el.scrollLeft, y: event.clientY - rect.top + el.scrollTop };
}
// Scroll the sheet, not the enclosing Dockview pane. Hit points stay in sheet coordinates.
function followPointer(event: PointerEvent) {
  const g = gesture;
  if (!g || g.pointer !== event.pointerId) return;
  g.view.cancelAnimationFrame(scrollFrame);
  update(event);
  if (g.type === 'ruler') return;
  const el = list.value!;
  const rect = el.getBoundingClientRect();
  const dx = event.clientX < rect.left + ruler.value!.offsetLeft - 5 ? -10 : event.clientX > rect.right - 6 ? 10 : 0;
  const dy = g.type !== 'box' ? 0 : event.clientY < rect.top + 24 ? -6 : event.clientY > rect.bottom - 4 ? 6 : 0;
  if (dx || dy) scrollFrame = g.view.requestAnimationFrame(() => {
    const { scrollTop, scrollLeft } = el;
    el.scrollBy(dx, dy);
    if (scrollTop !== el.scrollTop || scrollLeft !== el.scrollLeft) followPointer(event);
  });
}
function hitPoints() {
  const el = list.value!;
  const origin = el.getBoundingClientRect();
  const keys = new Map(visible.value.flatMap(row => row.track?.keys.map(key => [idOf(key), key] as const) ?? []));
  return Array.from(el.querySelectorAll<HTMLElement>('.diamond'), button => {
    const rect = button.getBoundingClientRect();
    return { key: keys.get(Number(button.dataset.keyId))!, x: rect.left + rect.width / 2 - origin.left + el.scrollLeft,
      y: rect.top + rect.height / 2 - origin.top + el.scrollTop };
  });
}
function begin(event: PointerEvent, type: 'ruler' | 'box' | 'move', key?: DisplayKey) {
  if (event.button !== 0 || gesture) return;
  const element = event.currentTarget as HTMLElement;
  const view = element.ownerDocument.defaultView!;
  const base = { element, view, pointer: event.pointerId, start: point(event), prior: selection.value };
  event.preventDefault();
  (key ? element : list.value!).focus({ preventScroll: true });
  emit('feedback', '');
  if (key) {
    if (modifier(event) || !props.canWrite) return pick(key, modifier(event));
    if (!selection.value.has(key)) selection.value = new Set([key]);
    gesture = { ...base, type: 'move', anchor: key, scale: props.end / ruler.value!.getBoundingClientRect().width };
  } else if (type === 'box') {
    gesture = { ...base, type: 'box', add: modifier(event), hits: hitPoints() };
  } else {
    gesture = { ...base, type: 'ruler' };
    emit('seek', tickAt(event.clientX));
  }
  view.addEventListener('blur', cancel);
  element.setPointerCapture(event.pointerId);
}
function update(event: PointerEvent) {
  const g = gesture;
  if (!g || event.pointerId !== g.pointer) return;
  if (g.type === 'ruler') return emit('seek', tickAt(event.clientX));
  const at = point(event);
  const dx = at.x - g.start.x;
  if (g.type === 'move') {
    const delta = Math.abs(dx) < 3 ? 0 : Math.round(dx * g.scale);
    const plan = planTimelineMove(props.selected, delta, props.duration);
    preview.value = plan.ok ? delta : 0;
    emit('feedback', plan.ok ? '' : plan.reason === 'collision' ? '同轨已有关键帧，未覆盖。' : '超出动作时长，未移动。');
    return;
  }
  if (!marquee.value && Math.hypot(dx, at.y - g.start.y) < 3) return;
  const rulerEl = ruler.value!;
  const left = Math.max(rulerEl.offsetLeft - 8, Math.min(g.start.x, at.x));
  const top = Math.max(rulerEl.offsetHeight, Math.min(g.start.y, at.y));
  const right = Math.min(rulerEl.offsetLeft + rulerEl.offsetWidth + 8, Math.max(g.start.x, at.x));
  const bottom = Math.min(list.value!.scrollHeight, Math.max(g.start.y, at.y));
  marquee.value = { left, top, width: right - left, height: bottom - top };
  const next = new Set(g.add ? g.prior : []);
  for (const { key, x, y } of g.hits) {
    if (x + 5 >= left && x - 5 <= right && y + 5 >= top && y - 5 <= bottom) next.add(key);
  }
  selection.value = next;
}
function release(g: Gesture) {
  gesture = undefined;
  marquee.value = undefined;
  preview.value = 0;
  g.view.cancelAnimationFrame(scrollFrame);
  g.view.removeEventListener('blur', cancel);
  if (g.element.hasPointerCapture(g.pointer)) g.element.releasePointerCapture(g.pointer);
}
function endGesture(event: PointerEvent) {
  const g = gesture;
  if (!g || event.pointerId !== g.pointer) return;
  update(event);
  if (g.type === 'move') {
    if (preview.value) emit('move', preview.value, g.anchor);
    else if (Math.abs(point(event).x - g.start.x) < 3) pick(g.anchor, false);
  } else if (g.type === 'box' && !marquee.value) {
    if (!g.add) selection.value = new Set();
    emit('seek', tickAt(event.clientX));
  }
  release(g);
}
function cancel() {
  if (!gesture) return;
  selection.value = gesture.prior;
  if (gesture.type === 'move' && !gesture.prior.has(gesture.anchor)) list.value?.focus({ preventScroll: true });
  release(gesture);
  emit('feedback', '');
}
function lost(event: PointerEvent) {
  if (event.pointerId === gesture?.pointer) cancel();
}
function shortcuts(event: KeyboardEvent) {
  if (event.isComposing) return;
  if (gesture) {
    if (event.key === 'Escape') cancel();
  } else if (event.key === '\\') adjustZoom(1);
  else if ((event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) && event.target === list.value) {
    const first = props.selected[0];
    if (!first) return;
    const key = list.value!.querySelector<HTMLElement>(`[data-key-id="${idOf(first.key)}"]`)!;
    key.focus({ preventScroll: true });
    emit('menu', event, first.track.property, first.key.tick, first.key);
  }
  else return;
  event.preventDefault();
  event.stopPropagation();
}
function keyCommand(event: KeyboardEvent, property: Property, key: DisplayKey) {
  if (event.isComposing) return;
  if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
    event.preventDefault();
    emit('menu', event, property, key.tick, key);
  } else if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    pick(key, modifier(event));
  } else if (['Delete', 'Backspace'].includes(event.key) || ((event.ctrlKey || event.metaKey) && ['c', 'd', 'x'].includes(event.key.toLowerCase()))) {
    if (!selection.value.has(key)) selection.value = new Set([key]);
  }
}
watch(() => props.end, cancel);
onBeforeUnmount(() => { cancel(); observer.disconnect(); });
defineExpose({ cancel, focus: () => list.value?.focus({ preventScroll: true }) });
</script>

<template>
  <div ref="list" class="track-list" role="region" aria-label="关键帧轨道" tabindex="0" @wheel="wheel" @keydown.capture="shortcuts"
    @pointermove="followPointer" @pointerup="endGesture" @pointercancel="lost" @lostpointercapture="lost">
    <div class="sheet" :style="{ width: `calc(var(--label) + (100% - var(--label)) * ${zoom})` }">
      <div class="track-row time-scale">
        <button type="button" class="fold-tracks" :aria-expanded="showEmpty" :title="showEmpty ? '收起空轨' : '展开空轨'" @click="showEmpty = !showEmpty">
          <SharedIcon name="chevron-right" />{{ showEmpty ? '收起空轨' : '展开空轨' }}
        </button>
        <div ref="ruler" class="plot ruler" aria-label="时间标尺" title="拖动定位 · Alt + 滚轮缩放 · \ 适配全长" @pointerdown="begin($event, 'ruler')">
          <div v-if="end > duration" class="preview-tail" :style="{ left: percent(duration) }" />
          <span v-for="mark in marks" :key="mark" class="ruler-mark" :style="{ left: percent(mark) }">{{ mark }}</span>
          <span class="cursor" :style="{ left: percent(tick) }" />
        </div>
      </div>
      <TransitionGroup name="ui-track" @before-leave="el => el.setAttribute('inert', '')">
      <div v-for="{ property, track } in visible" :key="property" class="track" :data-track="property">
        <div class="track-row">
          <div class="track-label" @contextmenu.prevent.stop="emit('menu', $event, property, tick)">
            <span :title="labels[property]">{{ labels[property] }}</span>
            <button type="button" :aria-label="`添加${labels[property]}关键帧`" :disabled="!canWrite"
              :title="`在播放头添加${labels[property]}关键帧`" @click="emit('add', property)"><SharedIcon name="coo-keyframe-add" /></button>
          </div>
          <div class="plot lane" :aria-label="`${labels[property]}轨道`" @pointerdown.self="begin($event, 'box')"
            @dblclick.self="emit('add', property, tickAt($event.clientX))" @contextmenu.prevent.stop="emit('menu', $event, property, tickAt($event.clientX))">
            <div v-if="end > duration" class="preview-tail" :style="{ left: percent(duration) }" />
            <small v-if="!track?.keys.length && property === 'position'" class="empty-track">无关键帧 · 双击打帧</small>
            <span class="cursor" :style="{ left: percent(tick) }" />
            <button v-for="key in track?.keys" :key="idOf(key)" type="button" class="diamond" :data-key-id="idOf(key)"
              :title="`${labels[property]} · ${key.tick} tick`" :aria-label="`${labels[property]} · ${key.tick} tick`"
              :aria-pressed="selection.has(key)" :style="{ left: percent(key.tick + (selection.has(key) ? preview : 0)) }"
              @pointerdown.stop="begin($event, 'move', key)" @keydown="keyCommand($event, property, key)"
              @click="!$event.detail && pick(key, modifier($event))" @contextmenu.prevent.stop="emit('menu', $event, property, key.tick, key)" />
          </div>
        </div>
      </div>
      </TransitionGroup>
      <small v-if="!visible.length && rows.length" class="empty-list">暂无已打帧的轨道，展开空轨即可添加。</small>
      <div v-if="marquee" class="display-key-marquee" :style="{ left: `${marquee.left}px`, top: `${marquee.top}px`, width: `${marquee.width}px`, height: `${marquee.height}px` }" />
    </div>
  </div>
</template>

<style scoped>
.track-list { --label: 98px; overflow: auto; min-width: 0; min-height: 0; overscroll-behavior: contain; scrollbar-gutter: stable; user-select: none; }
.sheet { position: relative; min-height: 100%; }
.track-row { display: grid; grid-template-columns: var(--label) minmax(0,1fr); align-items: center; column-gap: 15px; padding-inline-end: 13px; }
.time-scale { position: sticky; top: 0; z-index: 3; background: var(--panel); }
.track-label, .track-list .time-scale button.fold-tracks { position: sticky; left: 0; z-index: 2; background: var(--panel); display: flex; align-items: center; gap: 4px; height: 100%; }
.track-list .time-scale button.fold-tracks { padding: 0; border: 0; font-size: 12px; color: var(--muted); min-height: 24px; white-space: nowrap; }
.track-list .time-scale button.fold-tracks:hover { color: var(--text); }
.fold-tracks[aria-expanded=true] .shared-icon { transform: rotate(90deg); }
.track-label { justify-content: space-between; }
.track-label span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.track-list .track-label button { display: grid; place-items: center; padding: 0; min-height: 22px; width: 24px; background: transparent; }
.track-list .track-label button:not(:hover) { border-color: transparent; color: var(--muted); }
.plot { position: relative; height: 27px; box-sizing: border-box; border-bottom: 1px solid var(--line); touch-action: none; }
.ruler { height: 24px; font: 11px/24px ui-monospace, monospace; color: var(--muted); cursor: ew-resize; }
.ruler-mark { position: absolute; transform: translateX(-50%); pointer-events: none; }
.ruler-mark:first-of-type { transform: none; }
.ruler-mark:nth-last-child(2) { transform: translateX(-100%); }
.lane { cursor: crosshair; }
.lane:hover { background: var(--hover-veil); }
.lane:has(.diamond[aria-pressed=true]) { background: color-mix(in srgb, var(--accent) 6%, transparent); }
.track:has(.diamond[aria-pressed=true]) .track-label { color: var(--accent); }
.preview-tail { position: absolute; inset: 0 0 0 auto; background: var(--panel2); border-inline-start: 1px dashed var(--muted); pointer-events: none; }
.cursor { position: absolute; top: 0; bottom: -1px; width: 1px; background: var(--accent); pointer-events: none; }
.ruler .cursor::before { content: ''; position: absolute; bottom: 0; left: -4px; border: 4.5px solid transparent; border-top: 6px solid var(--accent); border-bottom: 0; }
.empty-track { position: absolute; inset: 5px 8px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; pointer-events: none; }
.empty-list { display: block; padding: 8px; }
.track-list .track .plot button.diamond {
  position: absolute; top: 50%; transform: translate(-50%, -50%); display: grid; place-items: center;
  padding: 0; width: 18px; height: 22px; min-height: 0; background: none; border: 0; touch-action: none; cursor: ew-resize;
}
.diamond::before { content: ''; width: 9px; height: 9px; transform: rotate(45deg); background: var(--panel); border: 1.5px solid var(--muted); }
.diamond:hover::before, .diamond[aria-pressed=true]::before { background: var(--accent); border-color: var(--accent); }
.diamond[aria-pressed=true]::before { box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 20%, transparent); }
.diamond:focus-visible { outline: 2px solid var(--accent); }
.display-key-marquee { position: absolute; box-sizing: border-box; z-index: 1; pointer-events: none; border: 1px solid var(--accent); background: color-mix(in srgb, var(--accent) 16%, transparent); }
@container display-timeline (max-width: 480px) {
  .track-list { --label: 80px; }
}
</style>
