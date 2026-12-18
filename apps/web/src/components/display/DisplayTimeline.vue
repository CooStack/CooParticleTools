<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import NumericInput from '../NumericInput.vue';
import CollapsibleCard from '../CollapsibleCard.vue';
import DisplayFrameFields from './DisplayFrameFields.vue';
import DisplayTimelineMenu, { type DisplayTimelineMenuState } from './DisplayTimelineMenu.vue';
import type { DisplayAction, DisplayKey, DisplayTrack, Properties, Property } from '../../modules/display/scene';
import {
  cloneTimelineKey,
  makeTimelineClipboard,
  planTimelineMove,
  planTimelinePaste,
  timelineRange,
  type TimelineClipboardKey,
  type TimelineKeyRef
} from '../../modules/display/timeline-selection';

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
const selectedKeys = ref<Set<DisplayKey>>(new Set());
const clipboard = ref<TimelineClipboardKey[]>([]);
const inspectorOpen = ref(true);
const menu = ref<DisplayTimelineMenuState>();
const marquee = ref<{ left: number; top: number; width: number; height: number }>();
const feedback = ref('');
const tracks = computed(() => props.action?.tracks.filter(track => track.nodeId === props.target) ?? []);
const rows = computed(() => props.target ? [...new Set([...props.properties, ...tracks.value.map(track => track.property)])]
  .map(property => ({ property, track: tracks.value.find(track => track.property === property) })) : []);
const selectedTrack = computed(() => tracks.value.find(track => track.property === selection.value?.property));
const selectedFrame = computed(() => selectedTrack.value?.keys.find(key => key.tick === selection.value?.tick));
const selectedRefs = computed<TimelineKeyRef[]>(() => [...selectedKeys.value].flatMap(key => {
  const track = tracks.value.find(item => item.keys.includes(key));
  return track ? [{ track, key }] : [];
}));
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
function keyFromId(id: string) {
  return tracks.value.flatMap(track => track.keys).find(key => keyId(key) === Number(id));
}
function parseNumber(value: string | number) { return value === '' ? NaN : Number(value); }
function seekValue(value: string | number) { const tick = parseNumber(value); if (Number.isFinite(tick)) seek(tick); }
function setDuration(value: string | number) {
  const limit = parseNumber(value);
  if (!props.action || !Number.isSafeInteger(limit) || limit < 1) { feedback.value = '单动作时长须为至少 1 tick 的整数。'; return; }
  if (props.action.tracks.some(track => track.keys.some(key => key.tick > limit))) { feedback.value = '有关键帧超出新时长，请先移动或删除这些帧。'; return; }
  props.action.duration = limit; feedback.value = ''; emit('seek', props.tick);
}
function tickAt(x: number, bounds: DOMRect) { return Math.min(previewEnd.value, Math.max(0, Math.round((x - bounds.left) / bounds.width * previewEnd.value))); }
function seek(tick: number) { feedback.value = ''; emit('seek', tick); }
function selectFrame(property: Property, key: DisplayKey, toggle = false, preserve = false) {
  const next = new Set(toggle || preserve ? selectedKeys.value : []);
  if (toggle) { if (next.has(key)) next.delete(key); else next.add(key); }
  else next.add(key);
  selectedKeys.value = next;
  selection.value = { property, tick: key.tick };
  seek(key.tick);
}
function selectAll() {
  selectedKeys.value = new Set(tracks.value.flatMap(track => track.keys));
  const first = selectedRefs.value[0];
  if (first) selection.value = { property: first.track.property, tick: first.key.tick };
}
function addFrame(property: Property, tick = props.tick) {
  if (!props.action || !props.target || props.playing || tick > duration.value) return;
  let track = tracks.value.find(item => item.property === property);
  const existing = track?.keys.find(key => key.tick === tick);
  if (existing) return selectFrame(property, existing);
  const value = props.sample(property, tick, props.target);
  if (value === undefined) return;
  if (!track) { track = { nodeId: props.target, property, keys: [] }; props.action.tracks.push(track); }
  const key: DisplayKey = { tick, value: typeof value === 'object' ? { ...value } : value, interpolation: discrete.has(property) ? 'hold' : 'linear' };
  track.keys.push(key); track.keys.sort((a, b) => a.tick - b.tick); selectFrame(property, key);
}
function seeNeighbor(tick: number | undefined) {
  if (tick === undefined) return;
  const track = selectedTrack.value ?? tracks.value.find(track => track.keys.some(key => key.tick === tick));
  const key = track?.keys.find(key => key.tick === tick);
  if (track && key) selectFrame(track.property, key);
}
function removeSelected() {
  if (!canWrite.value || !selectedRefs.value.length) return;
  const selected = new Set(selectedRefs.value.map(ref => ref.key));
  for (const track of tracks.value) track.keys = track.keys.filter(key => !selected.has(key));
  selectedKeys.value = new Set(); selection.value = undefined; feedback.value = '';
  emit('seek', props.tick); void nextTick(() => timeline.value?.focus({ preventScroll: true }));
}
function remove() { removeSelected(); }
function changeFrameTime(value: string | number) {
  const track = selectedTrack.value, key = selectedFrame.value;
  if (!canWrite.value || !track || !key) return;
  const tick = parseNumber(value);
  if (!Number.isSafeInteger(tick) || tick < 0 || tick > duration.value) feedback.value = `关键帧时间须在 0–${duration.value} tick 内。`;
  else if (track.keys.some(other => other !== key && other.tick === tick)) feedback.value = `${tick} tick 已有${props.labels[track.property]}帧，未覆盖。`;
  else { key.tick = tick; track.keys.sort((a, b) => a.tick - b.tick); selection.value = { property: track.property, tick }; }
}
function duplicateSelection() {
  if (!canWrite.value || !selectedRefs.value.length) return;
  const copied = makeTimelineClipboard(selectedRefs.value);
  const range = timelineRange(selectedRefs.value)!;
  const span = range.end - range.start;
  for (let delta = span + 1; delta <= duration.value - span; delta++) {
    const plan = planTimelinePaste(copied, tracks.value, props.target, range.start + delta, duration.value);
    if (plan.ok) { applyPaste(plan); return; }
  }
  feedback.value = '选中轨道没有可用的复制位置。';
}
function applyPaste(plan: ReturnType<typeof planTimelinePaste>) {
  if (!plan.ok || !props.action) return;
  const created = new Map<Property, DisplayTrack>();
  const next = new Set<DisplayKey>();
  for (const entry of plan.entries) {
    let track = entry.track ?? created.get(entry.item.property) ?? tracks.value.find(item => item.property === entry.item.property);
    if (!track) { track = { nodeId: props.target, property: entry.item.property, keys: [] }; props.action.tracks.push(track); created.set(entry.item.property, track); }
    const key = cloneTimelineKey(entry.item, entry.tick);
    track.keys.push(key); track.keys.sort((a, b) => a.tick - b.tick); next.add(key);
  }
  selectedKeys.value = next;
  const first = [...next][0];
  if (first) { const track = tracks.value.find(item => item.keys.includes(first)); if (track) selection.value = { property: track.property, tick: first.tick }; seek(first.tick); }
}
function copySelection(cut = false) {
  if (!selectedRefs.value.length || !canWrite.value) return;
  clipboard.value = makeTimelineClipboard(selectedRefs.value);
  if (cut) removeSelected();
}
function paste(tick = props.tick) {
  if (!canWrite.value || !clipboard.value.length) return;
  const plan = planTimelinePaste(clipboard.value, tracks.value, props.target, tick, duration.value);
  if (!plan.ok) { feedback.value = plan.reason === 'collision' ? '粘贴位置已有同轨关键帧，未覆盖。' : '粘贴内容超出单动作时长。'; return; }
  applyPaste(plan);
}
function interpolate(mode: string) {
  if (!canWrite.value || !['hold', 'linear', 'bezier'].includes(mode)) return;
  for (const { key } of selectedRefs.value) key.interpolation = mode as DisplayKey['interpolation'];
}

type Gesture =
  | { mode: 'keys'; pointer: number; x: number; refs: TimelineKeyRef[]; initial: Map<DisplayKey, number>; currentDelta: number; changed: boolean; element: HTMLElement }
  | { mode: 'marquee'; pointer: number; x: number; y: number; rect: DOMRect; additive: boolean; base: Set<DisplayKey>; moved: boolean; element: HTMLElement };
const drag = ref<Gesture>();
function startKeyDrag(event: PointerEvent, track: DisplayTrack, key: DisplayKey) {
  if (event.button !== 0 || drag.value || key.tick > duration.value || !canWrite.value) return;
  const modifier = event.shiftKey || event.ctrlKey || event.metaKey;
  if (modifier) { selectFrame(track.property, key, true); return; }
  if (!selectedKeys.value.has(key)) selectFrame(track.property, key);
  else { selection.value = { property: track.property, tick: key.tick }; seek(key.tick); }
  const element = event.currentTarget as HTMLElement;
  const refs = selectedRefs.value;
  drag.value = { mode: 'keys', pointer: event.pointerId, x: event.clientX, refs, initial: new Map(refs.map(ref => [ref.key, ref.key.tick])), currentDelta: 0, changed: false, element };
  element.focus({ preventScroll: true }); element.setPointerCapture(event.pointerId);
}
function moveKeyDrag(event: PointerEvent) {
  const gesture = drag.value;
  if (!gesture || gesture.mode !== 'keys' || gesture.pointer !== event.pointerId) return;
  if (Math.abs(event.clientX - gesture.x) < 3 && !gesture.changed) return;
  const track = gesture.element.parentElement;
  const width = track?.getBoundingClientRect().width ?? 1;
  const delta = Math.round((event.clientX - gesture.x) / width * previewEnd.value);
  applyKeyDelta(gesture, delta);
}
function applyKeyDelta(gesture: Extract<Gesture, { mode: 'keys' }>, delta: number): boolean {
  // Always plan from the original snapshot; otherwise successive pointer moves
  // would accumulate the delta twice (the pointer delta is already absolute).
  for (const ref of gesture.refs) ref.key.tick = gesture.initial.get(ref.key)!;
  const plan = planTimelineMove(gesture.refs, delta, duration.value);
  if (!plan.ok) {
    const previous = planTimelineMove(gesture.refs, gesture.currentDelta, duration.value);
    if (previous.ok) for (const move of previous.moves) move.ref.key.tick = move.to;
    feedback.value = plan.reason === 'collision' ? '同轨关键帧冲突，松开后将回滚整组移动。' : '关键帧不能移出单动作时长，松开后将回滚整组移动。';
    return false;
  }
  for (const move of plan.moves) move.ref.key.tick = move.to;
  for (const ref of gesture.refs) ref.track.keys.sort((a, b) => a.tick - b.tick);
  if (!gesture.changed) { emit('drag', true); gesture.changed = true; }
  gesture.currentDelta = delta;
  feedback.value = '';
  return true;
}
function startMarquee(event: PointerEvent) {
  if (event.button !== 0 || drag.value) return;
  const additive = event.shiftKey || event.ctrlKey || event.metaKey;
  const element = event.currentTarget as HTMLElement;
  drag.value = { mode: 'marquee', pointer: event.pointerId, x: event.clientX, y: event.clientY,
    rect: element.getBoundingClientRect(), additive, base: additive ? new Set(selectedKeys.value) : new Set(), moved: false, element };
  element.setPointerCapture(event.pointerId); timeline.value?.focus({ preventScroll: true });
}
function moveMarquee(event: PointerEvent) {
  const gesture = drag.value;
  if (!gesture || gesture.mode !== 'marquee' || gesture.pointer !== event.pointerId) return;
  const left = Math.min(gesture.x, event.clientX), right = Math.max(gesture.x, event.clientX);
  const top = Math.min(gesture.y, event.clientY), bottom = Math.max(gesture.y, event.clientY);
  if (right - left < 3 && bottom - top < 3) return;
  gesture.moved = true; marquee.value = { left, top, width: right - left, height: bottom - top };
  const hits = [...(timeline.value?.querySelectorAll<HTMLElement>('.diamond') ?? [])].filter(element => {
    const rect = element.getBoundingClientRect(); return rect.right >= left && rect.left <= right && rect.bottom >= top && rect.top <= bottom;
  });
  const next = new Set(gesture.base);
  for (const element of hits) { const key = keyFromId(element.dataset.keyId ?? ''); if (key) next.add(key); }
  selectedKeys.value = next;
  const first = selectedRefs.value.at(-1);
  if (first) selection.value = { property: first.track.property, tick: first.key.tick };
}
function finishGesture(event?: PointerEvent, cancel = false) {
  const gesture = drag.value;
  if (!gesture || (event && event.pointerId !== gesture.pointer)) return;
  drag.value = undefined; marquee.value = undefined;
  if (gesture.mode === 'keys') {
    const width = gesture.element.parentElement?.getBoundingClientRect().width ?? 1;
    const delta = event ? Math.round((event.clientX - gesture.x) / width * previewEnd.value) : gesture.currentDelta;
    const applied = applyKeyDelta(gesture, delta);
    if (cancel || !applied) {
      for (const ref of gesture.refs) ref.key.tick = gesture.initial.get(ref.key)!;
      for (const ref of gesture.refs) ref.track.keys.sort((a, b) => a.tick - b.tick);
    }
    if (gesture.changed) emit('drag', false);
    if (gesture.element.hasPointerCapture(gesture.pointer)) gesture.element.releasePointerCapture(gesture.pointer);
  } else {
    if (!gesture.moved && !gesture.additive) selectedKeys.value = new Set();
    if (!gesture.moved) seek(tickAt(gesture.x, gesture.rect));
    if (gesture.element.hasPointerCapture(gesture.pointer)) gesture.element.releasePointerCapture(gesture.pointer);
  }
}
function openMenu(event: MouseEvent, property: Property, key?: DisplayKey) {
  event.preventDefault(); event.stopPropagation();
  const lane = (event.currentTarget as HTMLElement).closest('.lane') as HTMLElement | null;
  const tick = key?.tick ?? (lane ? tickAt(event.clientX, lane.getBoundingClientRect()) : props.tick);
  if (key && !selectedKeys.value.has(key)) selectFrame(property, key);
  const count = selectedRefs.value.length;
  menu.value = { kind: key ? 'key' : 'track', property, label: props.labels[property], tick, x: event.clientX, y: event.clientY,
    selectedCount: count, hasClipboard: clipboard.value.length > 0, canWrite: canWrite.value,
    canInterpolate: count > 0 && selectedRefs.value.every(ref => !discrete.has(ref.track.property)) };
}
function closeMenu() { menu.value = undefined; void nextTick(() => timeline.value?.focus({ preventScroll: true })); }
function menuAction(command: string, argument?: string) {
  const state = menu.value; closeMenu();
  if (!state) return;
  if (command === 'add') addFrame(state.property, state.tick);
  else if (command === 'copy') copySelection();
  else if (command === 'cut') copySelection(true);
  else if (command === 'delete') removeSelected();
  else if (command === 'duplicate') duplicateSelection();
  else if (command === 'paste') paste(state.tick);
  else if (command === 'interpolate' && argument) interpolate(argument);
}
function seekPlot(event: PointerEvent | MouseEvent) { return tickAt(event.clientX, (event.currentTarget as HTMLElement).getBoundingClientRect()); }
function scrubRuler(event: PointerEvent) {
  if (event.button !== 0) return;
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId); seek(seekPlot(event));
}
function shortcuts(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable], .cp-select'))) return;
  const key = event.key.toLowerCase();
  if (event.ctrlKey || event.metaKey) {
    if (key === 'z' || key === 'y') emit('history', key === 'y' || event.shiftKey ? 1 : -1);
    else if (key === 'a') selectAll();
    else if (key === 'c') copySelection();
    else if (key === 'x') copySelection(true);
    else if (key === 'v') paste();
    else if (key === 'd') duplicateSelection();
    else return;
  } else if (key === 'delete' || key === 'backspace') removeSelected();
  else if (key === 'escape') { if (drag.value) finishGesture(undefined, true); else { selectedKeys.value = new Set(); menu.value = undefined; feedback.value = ''; } }
  else if (key === 'arrowleft' || key === 'arrowright') { if (event.shiftKey) seeNeighbor(key === 'arrowleft' ? previous.value : next.value); else seek(props.tick + (key === 'arrowleft' ? -1 : 1)); }
  else return;
  event.preventDefault(); event.stopPropagation();
}
function blur() { if (drag.value) finishGesture(undefined, true); }
watch([() => props.action?.id, () => props.target], () => { finishGesture(undefined, true); selectedKeys.value = new Set(); selection.value = undefined; feedback.value = ''; menu.value = undefined; });
onBeforeUnmount(() => finishGesture(undefined, true));
</script>

<template>
  <div ref="timeline" class="display-timeline" tabindex="0" aria-label="动作时间线" @keydown="shortcuts" @blur="blur" @pointermove.capture="drag?.mode === 'keys' && moveKeyDrag($event)" @pointerup.capture="drag?.mode === 'keys' && finishGesture($event)">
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
        <button type="button" @click="seek(0)">回到起点</button><button type="button" @click="emit('play')">{{ playing ? '暂停' : '播放' }}</button>
        <button type="button" title="上一帧（Shift + ←）" :disabled="previous === undefined" @click="seeNeighbor(previous)">上一帧</button>
        <button type="button" title="下一帧（Shift + →）" :disabled="next === undefined" @click="seeNeighbor(next)">下一帧</button>
        <label class="time-input"><NumericInput aria-label="播放头" :model-value="tick" :min="0" :max="end" integer :step="1" @commit="seekValue" /> / {{ end }} tick</label>
      </div>
    </div>
    <template v-if="action">
      <div class="row target-row">
        <strong v-if="target" :title="targetLabel">作用对象：{{ targetLabel }}</strong><small v-if="!target">选择一个场景节点或排列成员以编辑关键帧。</small>
        <small v-else-if="selectionCount > 1">已选 {{ selectionCount }} 项，时间线只编辑上方对象。</small>
        <small v-if="end > duration" class="range-note">可编辑 0–{{ duration }} tick · 整阵预览 {{ end }} tick，超出单动作的区间只读。</small><small v-if="end > duration" class="compact-range">{{ duration }} tick 后只读</small>
        <span v-if="feedback" class="timeline-feedback" role="status">{{ feedback }}</span>
      </div>
      <div class="timeline-workspace">
        <div class="track-list">
          <div class="track-row time-scale"><small>时间</small><div class="plot ruler" aria-label="时间标尺" @pointerdown="scrubRuler" @pointermove="$event.buttons === 1 && $event.currentTarget === $event.target && seek(seekPlot($event))">
            <div v-if="end > duration" class="preview-tail" :style="{ left: percent(duration) }" /><span v-for="mark in marks" :key="mark" class="ruler-mark" :style="{ left: percent(mark) }">{{ mark }}</span><span class="cursor" :style="{ left: percent(tick) }" />
          </div></div>
          <div v-for="{ property, track } in rows" :key="property" class="track" :data-track="property">
            <div class="track-row"><div class="track-label"><span :title="labels[property]">{{ labels[property] }}</span><button type="button" :aria-label="`添加${labels[property]}关键帧`" :disabled="!canWrite" :title="inPreviewTail ? '此段仅供预览，请回到单动作范围后打帧' : `在播放头添加${labels[property]}关键帧`" @click="addFrame(property)">＋</button></div>
              <div class="plot lane" :aria-label="`${labels[property]}轨道`" @pointerdown.self="startMarquee" @pointermove="drag?.mode === 'marquee' && moveMarquee($event)" @pointerup="drag?.mode === 'marquee' && finishGesture($event)" @pointercancel="drag?.mode === 'marquee' && finishGesture($event, true)" @lostpointercapture="drag?.mode === 'marquee' && finishGesture(undefined, true)" @dblclick.self="addFrame(property, seekPlot($event))" @contextmenu="openMenu($event, property)">
                <div v-if="end > duration" class="preview-tail" :style="{ left: percent(duration) }" /><small v-if="!track?.keys.length && property === 'position'" class="empty-track">无关键帧 · 双击打帧</small><span class="cursor" :style="{ left: percent(tick) }" />
                <template v-if="track"><button v-for="key in track.keys" :key="keyId(key)" type="button" class="diamond" :data-key-id="keyId(key)" :title="`${labels[property]} · ${key.tick} tick`" :aria-label="`${labels[property]} · ${key.tick} tick`" :aria-pressed="selectedKeys.has(key)" :style="{ left: percent(key.tick) }"
                  @pointerdown.stop="startKeyDrag($event, track, key)" @pointermove.stop="drag?.mode === 'keys' && moveKeyDrag($event)" @pointerup.stop="drag?.mode === 'keys' && finishGesture($event)" @lostpointercapture.stop="drag?.mode === 'keys' && finishGesture(undefined, true)" @pointercancel.stop="drag?.mode === 'keys' && finishGesture(undefined, true)" @keydown.enter.prevent="selectFrame(property, key)" @keydown.delete.stop.prevent="selectedKeys = new Set([key]); removeSelected()" @contextmenu="openMenu($event, property, key)">◆</button></template>
              </div>
            </div>
          </div>
        </div>
        <div class="frame-inspector">
          <CollapsibleCard title="关键帧属性" v-model="inspectorOpen">
            <DisplayFrameFields v-if="canWrite && selectedTrack && selectedFrame" :key="keyId(selectedFrame)" :label="labels[selectedTrack.property]" :track="selectedTrack" :frame="selectedFrame" :duration="duration"
              @time="changeFrameTime" @duplicate="duplicateSelection" @remove="remove" @drag="emit('drag', $event)" />
            <small v-else>{{ playing ? '暂停播放后可打帧。' : inPreviewTail ? '预览区只读，请回到单动作范围。' : '点选菱形编辑关键帧，双击空白轨道添加；可拖拽框选多轨关键帧。' }}</small>
          </CollapsibleCard>
        </div>
      </div>
    </template>
    <div v-if="marquee" class="display-key-marquee" :style="{ left: `${marquee.left}px`, top: `${marquee.top}px`, width: `${marquee.width}px`, height: `${marquee.height}px` }" />
    <Teleport to="body"><DisplayTimelineMenu v-if="menu" :menu="menu" @action="menuAction" @close="closeMenu" /></Teleport>
  </div>
</template>

<style scoped>
.display-timeline { min-width: 0; min-height: 0; flex: 1 1 0; display: flex; flex-direction: column; gap: 5px; container: display-timeline / inline-size; }
.timeline-tools { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 6px 16px; flex-wrap: wrap; }.timeline-workspace { flex: 1; min-height: 96px; display: grid; grid-template-columns: minmax(0, 1fr) 354px; grid-template-rows: minmax(0,1fr); gap: 12px; border-top: 1px solid var(--line); }.track-list,.frame-inspector { overflow: auto; min-width: 0; scrollbar-gutter: stable; }.frame-inspector { padding: 8px 0 4px 12px; border-inline-start: 1px solid var(--line); }.time-scale { position: sticky; top: 0; z-index: 1; background: var(--panel); }.track:has(.diamond[aria-pressed=true]) { background: var(--hover-veil); }.timeline-tools .transport { flex-wrap: nowrap; }.timeline-tools .transport button { white-space: nowrap; }.target-row { flex: none; min-width: 0; min-height: 18px; }.target-row strong { flex: 1; min-width: 0; max-width: 100%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }.compact-range { display: none; }.action-name { width: min(120px, 100%); }.time-input { display: inline-flex; gap: 4px; align-items: center; white-space: nowrap; }.time-input :deep(.numeric-input) { width: 74px; }.track-row { display: grid; grid-template-columns: 98px minmax(0, 1fr); column-gap: 16px; align-items: center; padding-inline-end: 12px; }.track-label { display: flex; align-items: center; justify-content: space-between; gap: 3px; }.track-label span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }.plot { position: relative; height: 27px; border-bottom: 1px solid var(--line); touch-action: none; user-select: none; }.display-timeline .track-label button { min-height: 22px; padding: 0; width: 24px; }.ruler { height: 22px; font-size: 11px; color: var(--muted); cursor: ew-resize; }.lane { cursor: crosshair; }.ruler-mark { position: absolute; top: 2px; transform: translateX(-50%); pointer-events: none; }.ruler-mark:first-of-type { transform: none; }.ruler-mark:nth-last-child(2) { transform: translateX(-100%); }.preview-tail { position: absolute; inset: 0 0 0 auto; background: var(--panel2); border-inline-start: 1px dashed var(--muted); pointer-events: none; }.cursor { position: absolute; top: 0; bottom: 0; width: 1px; background: var(--accent); pointer-events: none; }.empty-track { position: absolute; inset: 6px 8px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; pointer-events: none; }.display-timeline .lane button.diamond { position: absolute; padding: 0; width: 19px; min-height: 21px; top: 3px; transform: translateX(-50%); touch-action: none; cursor: ew-resize; color: var(--accent); }.display-timeline .lane button.diamond[aria-pressed=true] { color: var(--accent-text, var(--accent)); text-shadow: 0 0 0 var(--accent); }.display-timeline .lane button.diamond:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }.timeline-feedback { color: var(--danger-text); }.display-key-marquee { position: fixed; z-index: 1000; pointer-events: none; border: 1px solid var(--accent); background: color-mix(in srgb, var(--accent) 15%, transparent); }
@container display-timeline (max-width: 1090px) { .timeline-tools { flex-wrap: nowrap; overflow-x: auto; }.timeline-tools .row { flex: none; flex-wrap: nowrap; }.timeline-tools .transport { order: -1; } }
@container display-timeline (max-width: 760px) { .range-note { display: none; }.compact-range { display: inline; }.timeline-workspace { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(54px, 1fr) minmax(108px, 45%); min-height: 166px; gap: 4px; }.frame-inspector { border-inline-start: 0; border-top: 1px solid var(--line); padding: 4px 0; } }
@container display-timeline (max-width: 325px) { .track-row { grid-template-columns: 80px minmax(0, 1fr); } }
</style>
