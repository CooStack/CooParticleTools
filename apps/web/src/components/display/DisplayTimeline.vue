<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import NumericInput from '../NumericInput.vue';
import DisplayFrameFields from './DisplayFrameFields.vue';
import type { DisplayAction, DisplayKey, DisplayTrack, Properties, Property } from '../../modules/display/scene';

const props = defineProps<{
  action?: DisplayAction; tick: number; end: number; target: string; targetLabel: string; selectionCount: number;
  properties: readonly Property[]; labels: Record<Property, string>; playing: boolean;
  sample: (property: Property, tick: number, target: string) => Properties[Property] | undefined;
}>();
const emit = defineEmits<{
  seek: [tick: number]; play: []; drag: [active: boolean]; add: []; remove: []; shift: [index: number]; history: [delta: number];
}>();
const timeline = ref<HTMLElement>();
const selection = ref<{ property: Property; tick: number }>();
const feedback = ref('');
const tracks = computed(() => props.action?.tracks.filter(track => track.nodeId === props.target) ?? []);
const rows = computed(() => props.target ? [...new Set([...props.properties, ...tracks.value.map(track => track.property)])]
  .map(property => ({ property, track: tracks.value.find(track => track.property === property) })) : []);
const selectedTrack = computed(() => tracks.value.find(track => track.property === selection.value?.property));
const selectedFrame = computed(() => selectedTrack.value?.keys.find(key => key.tick === selection.value?.tick));
const duration = computed(() => props.action?.duration ?? 0);
const previewEnd = computed(() => Math.max(1, props.end, duration.value));
const inPreviewTail = computed(() => props.tick > duration.value);
const canWrite = computed(() => !!props.action && !!props.target && !props.playing && !inPreviewTail.value);
const frameTicks = computed(() => [...new Set((selectedTrack.value ? [selectedTrack.value] : tracks.value)
  .flatMap(track => track.keys.map(key => key.tick)))].sort((a, b) => a - b));
const previous = computed(() => frameTicks.value.filter(tick => tick < props.tick).at(-1));
const next = computed(() => frameTicks.value.find(tick => tick > props.tick));
const marks = computed(() => [...new Set(Array.from({ length: 5 }, (_, index) => Math.round(previewEnd.value * index / 4)))]);
const percent = (tick: number) => `${100 * Math.min(tick, previewEnd.value) / previewEnd.value}%`;
const discrete = new Set<Property>(['visible', 'resource', 'state']);
const ids = new WeakMap<DisplayKey, number>();
let keyCounter = 0;
function keyId(key: DisplayKey) {
  if (!ids.has(key)) ids.set(key, ++keyCounter);
  return ids.get(key)!;
}

function parseNumber(value: string | number) {
  return value === '' ? NaN : Number(value);
}
function seekValue(value: string | number) {
  const tick = parseNumber(value);
  if (Number.isFinite(tick)) seek(tick);
}
function setDuration(value: string | number) {
  const limit = parseNumber(value);
  if (!props.action || !Number.isSafeInteger(limit) || limit < 1) {
    feedback.value = '单动作时长须为至少 1 tick 的整数。';
    return;
  }
  if (props.action.tracks.some(track => track.keys.some(key => key.tick > limit))) {
    feedback.value = '有关键帧超出新时长，请先移动或删除这些帧。';
    return;
  }
  props.action.duration = limit;
  feedback.value = '';
  emit('seek', props.tick);
}
function tickAt(x: number, bounds: DOMRect) {
  return Math.min(previewEnd.value, Math.max(0, Math.round((x - bounds.left) / bounds.width * previewEnd.value)));
}
function seek(tick: number) {
  feedback.value = '';
  emit('seek', tick);
}
function selectFrame(property: Property, key: DisplayKey) {
  selection.value = { property, tick: key.tick };
  seek(key.tick);
}
function addFrame(property: Property, tick = props.tick) {
  if (!props.action || !props.target || props.playing || tick > duration.value) return;
  let track = tracks.value.find(item => item.property === property);
  const existing = track?.keys.find(key => key.tick === tick);
  if (existing) return selectFrame(property, existing);
  const value = props.sample(property, tick, props.target);
  if (value === undefined) return;
  if (!track) {
    track = { nodeId: props.target, property, keys: [] };
    props.action.tracks.push(track);
  }
  const key: DisplayKey = { tick, value: typeof value === 'object' ? { ...value } : value, interpolation: discrete.has(property) ? 'hold' : 'linear' };
  track.keys.push(key);
  track.keys.sort((a, b) => a.tick - b.tick);
  selectFrame(property, key);
}
function seeNeighbor(tick: number | undefined) {
  if (tick === undefined) return;
  const track = selectedTrack.value ?? tracks.value.find(track => track.keys.some(key => key.tick === tick));
  const key = track?.keys.find(key => key.tick === tick);
  if (track && key) selectFrame(track.property, key);
}
function moveFrame(track: DisplayTrack, key: DisplayKey, tick: number) {
  key.tick = tick;
  track.keys.sort((a, b) => a.tick - b.tick);
  selectFrame(track.property, key);
}
function changeFrameTime(value: string | number) {
  const track = selectedTrack.value, key = selectedFrame.value;
  if (!canWrite.value || !track || !key) return;
  const tick = parseNumber(value);
  if (!Number.isSafeInteger(tick) || tick < 0 || tick > duration.value) {
    feedback.value = `关键帧时间须在 0–${duration.value} tick 内。`;
  } else if (track.keys.some(other => other !== key && other.tick === tick)) {
    feedback.value = `${tick} tick 已有${props.labels[track.property]}帧，未覆盖。`;
  } else moveFrame(track, key, tick);
}
function duplicate() {
  const track = selectedTrack.value, key = selectedFrame.value;
  if (!canWrite.value || !track || !key) return;
  let tick = props.tick;
  const occupied = new Set(track.keys.map(frame => frame.tick));
  while (occupied.has(tick)) tick++;
  if (tick > duration.value) {
    tick = 0;
    while (occupied.has(tick)) tick++;
    if (tick > duration.value) {
      feedback.value = '此轨道的可编辑时间已填满，无法复制。';
      return;
    }
  }
  const copy: DisplayKey = { ...key, tick, value: typeof key.value === 'object' ? { ...key.value } : key.value };
  if (key.handles) copy.handles = [...key.handles];
  track.keys.push(copy);
  track.keys.sort((a, b) => a.tick - b.tick);
  selectFrame(track.property, copy);
}
function remove() {
  const track = selectedTrack.value, key = selectedFrame.value;
  if (!canWrite.value || !track || !key) return;
  track.keys.splice(track.keys.indexOf(key), 1);
  feedback.value = '';
  selection.value = undefined;
  emit('seek', props.tick);
  void nextTick(() => timeline.value?.focus({ preventScroll: true }));
}

// Capture keeps the same frame/focus even as it crosses neighboring frames.
let drag: { element: HTMLElement; pointer: number; track: DisplayTrack; key: DisplayKey; tick: number; x: number; scale: number; changed: boolean } | undefined;
function startDrag(event: PointerEvent, track: DisplayTrack, key: DisplayKey) {
  if (event.button !== 0 || drag || key.tick > duration.value) return;
  const element = event.currentTarget as HTMLElement;
  element.focus({ preventScroll: true });
  selectFrame(track.property, key);
  const width = element.parentElement!.getBoundingClientRect().width;
  drag = { element, pointer: event.pointerId, track, key, tick: key.tick, x: event.clientX, scale: previewEnd.value / width, changed: false };
  element.setPointerCapture(event.pointerId);
}
function dragTick(event: PointerEvent, current: NonNullable<typeof drag>) {
  return Math.max(0, Math.round(current.tick + (event.clientX - current.x) * current.scale));
}
function moveDrag(event: PointerEvent) {
  const current = drag;
  if (!current || current.pointer !== event.pointerId) return;
  if (!current.changed && Math.abs(event.clientX - current.x) < 3) return;
  const tick = dragTick(event, current);
  if (tick > duration.value || current.track.keys.some(key => key !== current.key && key.tick === tick)) return;
  if (tick !== current.key.tick) {
    if (!current.changed) emit('drag', true);
    current.changed = true;
    moveFrame(current.track, current.key, tick);
  }
}
function finishDrag(restore: boolean) {
  const current = drag;
  if (!current) return;
  drag = undefined;
  if (current.changed) {
    if (restore) moveFrame(current.track, current.key, current.tick);
    emit('drag', false);
  }
  if (current.element.hasPointerCapture(current.pointer)) current.element.releasePointerCapture(current.pointer);
}
function endDrag(event: PointerEvent) {
  const current = drag;
  if (!current || event.pointerId !== current.pointer) return;
  moveDrag(event);
  const tick = dragTick(event, current);
  const conflict = current.track.keys.some(key => key !== current.key && key.tick === tick);
  finishDrag(tick > duration.value || conflict);
}
function cancelDrag(event: PointerEvent) {
  if (event.pointerId === drag?.pointer) finishDrag(true);
}
function focusFrameCommand(event: KeyboardEvent, property: Property, frame: DisplayKey) {
  if (!canWrite.value || event.isComposing || event.defaultPrevented) return;
  if (event.key === 'Delete' || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'd')) {
    selection.value = { property, tick: frame.tick };
  }
}
function seekPlot(event: PointerEvent | MouseEvent) {
  return tickAt(event.clientX, (event.currentTarget as HTMLElement).getBoundingClientRect());
}
function scrubRuler(event: PointerEvent) {
  if (event.button !== 0) return;
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  seek(seekPlot(event));
}
function shortcuts(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable], .cp-select'))) return;
  const key = event.key.toLowerCase();
  if (event.ctrlKey || event.metaKey) {
    if (key === 'z' || key === 'y') {
      emit('history', key === 'y' || event.shiftKey ? 1 : -1);
      void nextTick(() => timeline.value?.focus({ preventScroll: true }));
    }
    else if (key === 'd') duplicate();
    else return;
  } else if (key === 'delete') remove();
  else if (key === 'escape') {
    if (drag) finishDrag(true);
    else { selection.value = undefined; feedback.value = ''; }
  } else if (key === 'arrowleft' || key === 'arrowright') {
    if (event.shiftKey) seeNeighbor(key === 'arrowleft' ? previous.value : next.value);
    else seek(props.tick + (key === 'arrowleft' ? -1 : 1));
  } else return;
  event.preventDefault();
  event.stopPropagation();
}

watch([() => props.action?.id, () => props.target], () => {
  finishDrag(true);
  selection.value = undefined;
  feedback.value = '';
});
onBeforeUnmount(() => finishDrag(true));
</script>

<template>
  <div ref="timeline" class="display-timeline" tabindex="0" aria-label="动作时间线" @keydown="shortcuts">
    <div class="timeline-tools">
    <div class="row action-tools">
      <button type="button" @click="emit('add')">＋ 新建动作</button>
      <template v-if="action">
        <input class="input action-name" aria-label="动作名称" v-model="action.name" />
        <label class="time-input">单动作 <NumericInput aria-label="动作时长" :model-value="action.duration" :min="1" integer :step="1" @commit="setDuration" /> tick</label>
        <label><input type="checkbox" v-model="action.loop" />循环</label>
        <button type="button" @click="emit('shift', -1)">提前</button><button type="button" @click="emit('shift', 1)">推后</button>
        <button type="button" @click="emit('remove')">删除动作</button>
      </template>
      <small v-else>布局保存初始姿态。新建动作后，可直接在时间线为选中对象打帧。</small>
    </div>
      <div v-if="action" class="row transport">
        <button type="button" @click="seek(0)">回到起点</button>
        <button type="button" @click="emit('play')">{{ playing ? '暂停' : '播放' }}</button>
        <button type="button" title="上一帧（Shift + ←）" :disabled="previous === undefined" @click="seeNeighbor(previous)">上一帧</button>
        <button type="button" title="下一帧（Shift + →）" :disabled="next === undefined" @click="seeNeighbor(next)">下一帧</button>
        <label class="time-input"><NumericInput aria-label="播放头" :model-value="tick" :min="0" :max="end" integer :step="1" @commit="seekValue" /> / {{ end }} tick</label>
      </div>
    </div>
    <template v-if="action">
      <div class="row target-row">
        <strong v-if="target" :title="targetLabel">作用对象：{{ targetLabel }}</strong>
        <small v-if="!target">选择一个场景节点或排列成员以编辑关键帧。</small>
        <small v-else-if="selectionCount > 1">已选 {{ selectionCount }} 项，时间线只编辑上方对象。</small>
        <small v-if="end > duration" class="range-note">可编辑 0–{{ duration }} tick · 整阵预览 {{ end }} tick，超出单动作的区间只读。</small>
        <small v-if="end > duration" class="compact-range">{{ duration }} tick 后只读</small>
        <span v-if="feedback" class="timeline-feedback" role="status">{{ feedback }}</span>
      </div>
      <div class="timeline-workspace">
      <div class="track-list">
      <div class="track-row time-scale">
        <small>时间</small>
        <div class="plot ruler" aria-label="时间标尺" @pointerdown="scrubRuler" @pointermove="$event.buttons === 1 && $event.currentTarget === $event.target && seek(seekPlot($event))">
          <div v-if="end > duration" class="preview-tail" :style="{ left: percent(duration) }" />
          <span v-for="mark in marks" :key="mark" class="ruler-mark" :style="{ left: percent(mark) }">{{ mark }}</span>
          <span class="cursor" :style="{ left: percent(tick) }" />
        </div>
      </div>
      <div v-for="{ property, track } in rows" :key="property" class="track" :data-track="property">
        <div class="track-row">
          <div class="track-label">
            <span :title="labels[property]">{{ labels[property] }}</span>
            <button type="button" :aria-label="`添加${labels[property]}关键帧`" :disabled="!canWrite"
              :title="inPreviewTail ? '此段仅供预览，请回到单动作范围后打帧' : `在播放头添加${labels[property]}关键帧`" @click="addFrame(property)">＋</button>
          </div>
          <div class="plot lane" :aria-label="`${labels[property]}轨道`" @pointerdown.self="$event.button === 0 && seek(seekPlot($event))" @dblclick.self="addFrame(property, seekPlot($event))">
            <div v-if="end > duration" class="preview-tail" :style="{ left: percent(duration) }" />
            <small v-if="!track?.keys.length && property === 'position'" class="empty-track">无关键帧 · 双击打帧</small>
            <span class="cursor" :style="{ left: percent(tick) }" />
            <template v-if="track">
              <button v-for="key in track.keys" :key="keyId(key)" type="button" class="diamond"
                :title="`${labels[property]} · ${key.tick} tick`" :aria-label="`${labels[property]} · ${key.tick} tick`"
                :aria-pressed="selectedFrame === key" :style="{ left: percent(key.tick) }"
                @pointerdown.stop="startDrag($event, track, key)" @pointermove.stop="moveDrag" @pointerup.stop="endDrag"
                @lostpointercapture.stop="cancelDrag" @pointercancel.stop="cancelDrag" @click="selectFrame(property, key)"
                @keydown="focusFrameCommand($event, property, key)">◆</button>
            </template>
          </div>
        </div>
      </div>
      </div>
      <div class="frame-inspector">
        <DisplayFrameFields v-if="canWrite && selectedTrack && selectedFrame" :key="keyId(selectedFrame)"
          :label="labels[selectedTrack.property]" :track="selectedTrack" :frame="selectedFrame" :duration="duration"
          @time="changeFrameTime" @duplicate="duplicate" @remove="remove" @drag="emit('drag', $event)" />
        <template v-else>
          <strong>关键帧属性</strong>
          <small>{{ playing ? '暂停播放后可打帧。' : inPreviewTail ? '预览区只读，请回到单动作范围。' : '点选菱形编辑关键帧，双击空白轨道添加。' }}</small>
        </template>
      </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.display-timeline { min-width: 0; min-height: 0; flex: 1 1 0; display: flex; flex-direction: column; gap: 5px; container: display-timeline / inline-size; }
.timeline-tools { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 6px 16px; flex-wrap: wrap; }
.timeline-workspace { flex: 1; min-height: 96px; display: grid; grid-template-columns: minmax(0, 1fr) 354px; grid-template-rows: minmax(0,1fr); gap: 12px; border-top: 1px solid var(--line); }
.track-list, .frame-inspector { overflow: auto; min-width: 0; scrollbar-gutter: stable; }
.frame-inspector { padding: 8px 0 4px 12px; border-inline-start: 1px solid var(--line); }
.frame-inspector > small { display: block; margin-top: 6px; }
.time-scale { position: sticky; top: 0; z-index: 1; background: var(--panel); }
.track:has(.diamond[aria-pressed=true]) { background: var(--hover-veil); }
.timeline-tools .transport { flex-wrap: nowrap; }
.timeline-tools .transport button { white-space: nowrap; }
.target-row { flex: none; min-width: 0; min-height: 18px; }
.target-row strong { flex: 1; min-width: 0; }
.compact-range { display: none; }
.action-name { width: min(120px, 100%); }
.time-input { display: inline-flex; gap: 4px; align-items: center; white-space: nowrap; }
.time-input :deep(.numeric-input) { width: 74px; }
.target-row strong { max-width: 100%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.track-row { display: grid; grid-template-columns: 98px minmax(0, 1fr); column-gap: 16px; align-items: center; padding-inline-end: 12px; }
.track-label { display: flex; align-items: center; justify-content: space-between; gap: 3px; }
.track-label span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.plot { position: relative; height: 27px; border-bottom: 1px solid var(--line); touch-action: none; user-select: none; }
.display-timeline .track-label button { min-height: 22px; padding: 0; width: 24px; }
.ruler { height: 22px; font-size: 11px; color: var(--muted); cursor: ew-resize; }
.lane { cursor: crosshair; }
.ruler-mark { position: absolute; top: 2px; transform: translateX(-50%); pointer-events: none; }
.ruler-mark:first-of-type { transform: none; }
.ruler-mark:nth-last-child(2) { transform: translateX(-100%); }
.preview-tail { position: absolute; inset: 0 0 0 auto; background: var(--panel2); border-inline-start: 1px dashed var(--muted); pointer-events: none; }
.cursor { position: absolute; top: 0; bottom: 0; width: 1px; background: var(--accent); pointer-events: none; }
.empty-track { position: absolute; inset: 6px 8px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; pointer-events: none; }
.display-timeline .lane button.diamond { position: absolute; padding: 0; width: 19px; min-height: 21px; top: 3px; transform: translateX(-50%); touch-action: none; cursor: ew-resize; color: var(--accent); }
.display-timeline .lane button.diamond:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.timeline-feedback { color: var(--danger-text); }
@container display-timeline (max-width: 1090px) {
  .timeline-tools { flex-wrap: nowrap; overflow-x: auto; }
  .timeline-tools .row { flex: none; flex-wrap: nowrap; }
  .timeline-tools .transport { order: -1; }
}
@container display-timeline (max-width: 760px) {
  .range-note { display: none; }
  .compact-range { display: inline; }
  .timeline-workspace { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(54px, 1fr) minmax(108px, 45%); min-height: 166px; gap: 4px; }
  .frame-inspector { border-inline-start: 0; border-top: 1px solid var(--line); padding: 4px 0; }
}
@container display-timeline (max-width: 325px) {
  .track-row { grid-template-columns: 80px minmax(0, 1fr); }
}
</style>
