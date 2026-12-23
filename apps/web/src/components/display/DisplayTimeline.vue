<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useId, watch } from 'vue';
import CollapsibleCard from '../CollapsibleCard.vue';
import CustomSelect from '../CustomSelect.vue';
import NumericInput from '../NumericInput.vue';
import SharedIcon from '../SharedIcon.vue';
import DisplayFrameFields from './DisplayFrameFields.vue';
import DisplayTimelineMenu, { type DisplayTimelineMenuState, type TimelineCommand } from './DisplayTimelineMenu.vue';
import DisplayTimelineTracks from './DisplayTimelineTracks.vue';
import type { DisplayAction, DisplayKey, DisplayTrack, Properties, Property } from '../../modules/display/scene';
import {
  cloneTimelineKey, discreteProperties, duplicateStart, makeTimelineClipboard, planTimelineMove,
  planTimelinePaste, timelineRange, type TimelineClipboardKey, type TimelineKeyRef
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
const settingsId = useId();
const compact = ref(false);
const observer = new ResizeObserver(([entry]) => { compact.value = entry.contentRect.width < 950; });
onMounted(() => observer.observe(timeline.value!));
onBeforeUnmount(() => observer.disconnect());
const sheet = ref<InstanceType<typeof DisplayTimelineTracks>>();
const inspectorOpen = ref(true);
const selectedKeys = ref(new Set<DisplayKey>());
const clipboard = shallowRef<TimelineClipboardKey[]>([]);
const menu = shallowRef<DisplayTimelineMenuState>();
const feedback = ref('');
const duration = computed(() => props.action?.duration ?? 0);
const previewEnd = computed(() => Math.max(1, props.end, duration.value));
const inPreviewTail = computed(() => props.tick > duration.value);
const canWrite = computed(() => !!props.action && !!props.target && !props.playing && !inPreviewTail.value);
const tracks = computed(() => props.action?.tracks.filter(track => track.nodeId === props.target) ?? []);
const rows = computed(() => props.target ? [...new Set([...props.properties, ...tracks.value.map(track => track.property)])]
  .map(property => ({ property, track: tracks.value.find(track => track.property === property) })) : []);
const selected = computed<TimelineKeyRef[]>(() => tracks.value.flatMap(track => track.keys
  .filter(key => selectedKeys.value.has(key)).map(key => ({ track, key }))));
const single = computed(() => selected.value.length === 1 ? selected.value[0] : undefined);
const range = computed(() => timelineRange(selected.value));
const numeric = computed(() => selected.value.filter(({ track }) => !discreteProperties.has(track.property)));
const commonMode = computed(() => {
  const first = numeric.value[0]?.key.interpolation;
  return numeric.value.every(({ key }) => key.interpolation === first) ? first : '';
});
const frameTicks = computed(() => [...new Set((single.value ? [single.value.track] : tracks.value)
  .flatMap(track => track.keys.map(key => key.tick)))].sort((a, b) => a - b));
const previous = computed(() => frameTicks.value.filter(tick => tick < props.tick).at(-1));
const next = computed(() => frameTicks.value.find(tick => tick > props.tick));
const sortKeys = (track: DisplayTrack) => track.keys.sort((a, b) => a.tick - b.tick);
const resetTime = ref(0);
const resetDuration = ref(0);

function seek(tick: number) {
  feedback.value = '';
  emit('seek', tick);
}
function seekValue(value: string | number) {
  if (value !== '' && Number.isFinite(Number(value))) seek(Number(value));
}
function setDuration(value: string | number) {
  const limit = Number(value);
  if (!props.action) return;
  if (!Number.isSafeInteger(limit) || limit < 1) feedback.value = '单动作时长须为至少 1 tick 的整数。';
  else if (props.action.tracks.some(track => track.keys.some(key => key.tick > limit))) {
    feedback.value = '有关键帧超出新时长，请先移动或删除这些帧。';
  } else {
    props.action.duration = limit;
    seek(Math.min(props.tick, limit));
    return;
  }
  resetDuration.value++;
}
function selectOne(key: DisplayKey) {
  selectedKeys.value = new Set([key]);
  seek(key.tick);
}
function selectAll(property?: Property) {
  selectedKeys.value = new Set(tracks.value.filter(t => !property || t.property === property).flatMap(t => t.keys));
  feedback.value = '';
}
function seeNeighbor(tick: number | undefined) {
  if (tick === undefined) return;
  const track = single.value?.track ?? tracks.value.find(t => t.keys.some(key => key.tick === tick));
  const key = track?.keys.find(key => key.tick === tick);
  if (key) {
    selectOne(key);
    sheet.value?.focus();
  }
}
function ensureTrack(property: Property) {
  let track = tracks.value.find(t => t.property === property);
  if (!track) {
    const list = props.action!.tracks;
    list.push({ nodeId: props.target, property, keys: [] });
    track = list[list.length - 1];
  }
  return track;
}
function addFrame(property: Property, tick = props.tick) {
  if (!canWrite.value || tick > duration.value) return;
  const existing = tracks.value.find(track => track.property === property)?.keys.find(key => key.tick === tick);
  if (existing) return selectOne(existing);
  const value = props.sample(property, tick, props.target);
  if (value === undefined) return;
  const track = ensureTrack(property);
  const key: DisplayKey = { tick, value: typeof value === 'object' ? { ...value } : value,
    interpolation: discreteProperties.has(property) ? 'hold' : 'linear' };
  track.keys.push(key);
  sortKeys(track);
  selectOne(key);
}
function removeSelected() {
  if (!canWrite.value || !selected.value.length) return;
  for (const track of new Set(selected.value.map(item => item.track))) {
    track.keys = track.keys.filter(key => !selectedKeys.value.has(key));
  }
  selectedKeys.value = new Set();
  feedback.value = '';
  sheet.value?.focus();
}
function moveSelected(delta: number, anchor?: DisplayKey) {
  if (!canWrite.value || !selected.value.length) return;
  const plan = planTimelineMove(selected.value, delta, duration.value);
  if (!plan.ok) {
    feedback.value = plan.reason === 'collision' ? '同轨已有关键帧，未覆盖。' : `关键帧时间须在 0–${duration.value} tick 内。`;
    resetTime.value++;
    return;
  }
  for (const { ref, to } of plan.moves) ref.key.tick = to;
  for (const track of new Set(plan.moves.map(({ ref }) => ref.track))) sortKeys(track);
  seek(anchor?.tick ?? range.value!.start);
}
function changeFrameTime(value: string | number) {
  if (range.value) moveSelected(value === '' ? NaN : Number(value) - range.value.start);
}
function interpolate(mode: string) {
  if (!canWrite.value || (mode !== 'hold' && mode !== 'linear' && mode !== 'bezier')) return;
  for (const { key } of numeric.value) key.interpolation = mode;
  feedback.value = '';
}
function copySelection(cut = false) {
  if (!selected.value.length || (cut && !canWrite.value)) return;
  clipboard.value = makeTimelineClipboard(selected.value);
  if (cut) removeSelected();
  feedback.value = `${cut ? '已剪切' : '已复制'} ${clipboard.value.length} 帧`;
}
function paste(tick = props.tick, items = clipboard.value) {
  if (!canWrite.value || !items.length) return;
  const plan = planTimelinePaste(items, tracks.value, props.target, tick, duration.value);
  if (!plan.ok) {
    feedback.value = plan.reason === 'collision' ? '粘贴位置已有同轨关键帧，未覆盖。' : '粘贴内容超出动作时长。';
    return;
  }
  const added = new Set<DisplayKey>();
  const changed = new Set<DisplayTrack>();
  for (const entry of plan.entries) {
    const track = entry.track ?? ensureTrack(entry.item.property);
    const key = cloneTimelineKey(entry.item, entry.tick);
    track.keys.push(key);
    changed.add(track);
    added.add(key);
  }
  for (const track of changed) sortKeys(track);
  selectedKeys.value = added;
  seek(tick);
  sheet.value?.focus();
}
function duplicateSelection() {
  if (!canWrite.value || !range.value) return;
  const items = makeTimelineClipboard(selected.value);
  const start = duplicateStart(items, tracks.value, single.value ? props.tick : range.value.end + 1, duration.value);
  if (start === undefined) feedback.value = '没有可容纳整个选区的空位。';
  else paste(start, items);
}

const menuTick = computed(() => menu.value?.key ? props.tick : menu.value?.tick ?? props.tick);
const canPaste = computed(() => canWrite.value && menuTick.value <= duration.value && clipboard.value.length > 0);
function openMenu(event: MouseEvent | KeyboardEvent, property: Property, tick: number, key?: DisplayKey) {
  sheet.value?.cancel();
  if (key && !selectedKeys.value.has(key)) selectedKeys.value = new Set([key]);
  feedback.value = '';
  const trigger = ('clientX' in event ? event.currentTarget : timeline.value!.ownerDocument.activeElement) as HTMLElement;
  const rect = trigger.getBoundingClientRect();
  const keys = tracks.value.find(t => t.property === property)?.keys ?? [];
  menu.value = { property, key, tick, label: props.labels[property], trigger,
    occupied: keys.some(k => k.tick === tick), hasKeys: keys.length > 0,
    x: 'clientX' in event ? event.clientX : rect.right, y: 'clientY' in event ? event.clientY : rect.bottom };
}
function closeMenu(restore: boolean) {
  const trigger = menu.value?.trigger;
  menu.value = undefined;
  if (!restore) return;
  void nextTick(() => {
    if (trigger?.isConnected && trigger.matches('button:enabled')) trigger.focus({ preventScroll: true });
    else sheet.value?.focus();
  });
}
function menuAction(command: TimelineCommand) {
  const state = menu.value;
  if (!state) return;
  const tick = menuTick.value;
  closeMenu(command !== 'paste' && command !== 'duplicate');
  switch (command) {
    case 'add': addFrame(state.property, state.tick); break;
    case 'seek': seek(state.tick); break;
    case 'track': selectAll(state.property); break;
    case 'all': selectAll(); break;
    case 'copy': copySelection(); break;
    case 'cut': copySelection(true); break;
    case 'delete': removeSelected(); break;
    case 'duplicate': duplicateSelection(); break;
    case 'paste': paste(tick); break;
    default: interpolate(command);
  }
  if (command === 'paste' || command === 'duplicate') sheet.value?.focus();
}
function shortcuts(event: KeyboardEvent) {
  const target = event.target as HTMLElement;
  if (event.defaultPrevented || event.isComposing || target.closest('input, textarea, select, [contenteditable], [role=menu], .cp-select')) return;
  const key = event.key.toLowerCase();
  if (event.ctrlKey || event.metaKey) {
    if (key === 'z' || key === 'y') {
      emit('history', key === 'y' || event.shiftKey ? 1 : -1);
      void nextTick(() => sheet.value?.focus());
    } else if (key === 'a') selectAll();
    else if (key === 'c') copySelection();
    else if (key === 'x') copySelection(true);
    else if (key === 'v') paste();
    else if (key === 'd') duplicateSelection();
    else return;
  } else if (key === 'delete' || key === 'backspace') removeSelected();
  else if (key === 'escape') {
    selectedKeys.value = new Set();
    feedback.value = '';
    sheet.value?.focus();
  } else if (key === 'arrowleft' || key === 'arrowright') {
    const direction = key === 'arrowleft' ? -1 : 1;
    if (event.altKey) moveSelected(direction);
    else if (event.shiftKey) seeNeighbor(direction < 0 ? previous.value : next.value);
    else seek(props.tick + direction);
  } else return;
  event.preventDefault();
  event.stopPropagation();
}
// Undo replaces the action object, even when the ID is unchanged. Never reuse stale key references.
watch([() => props.action, () => props.target], () => {
  sheet.value?.cancel();
  selectedKeys.value = new Set();
  menu.value = undefined;
  feedback.value = '';
});
watch([() => props.action?.id, () => props.target], () => { clipboard.value = []; });
</script>

<template>
  <div ref="timeline" class="display-timeline" tabindex="0" aria-label="动作时间线" @keydown="shortcuts">
    <div class="timeline-tools">
      <button v-if="action && compact" type="button" class="settings-trigger" :popovertarget="settingsId">动作设置</button>
      <div :id="settingsId" class="row action-tools" :popover="action && compact ? 'auto' : undefined" @keydown.esc="compact && $event.stopPropagation()">
        <button type="button" aria-label="＋ 新建动作" @click="emit('add')"><SharedIcon name="plus" />新建动作</button>
        <template v-if="action">
          <input class="input action-name" aria-label="动作名称" v-model="action.name" />
          <label class="time-input">单动作
            <NumericInput :key="resetDuration" aria-label="动作时长" :model-value="action.duration" :min="1" integer :step="1" @commit="setDuration" /> tick
          </label>
          <label><input type="checkbox" v-model="action.loop" />循环</label>
          <button type="button" @click="emit('shift', -1)">提前</button>
          <button type="button" @click="emit('shift', 1)">推后</button>
          <button type="button" @click="emit('remove')">删除动作</button>
        </template>
        <small v-else>布局保存初始姿态。新建动作后，可直接在时间线为选中对象打帧。</small>
      </div>
      <div v-if="action" class="row transport">
        <button type="button" aria-label="回到起点" title="回到起点" @click="seek(0)"><SharedIcon class="back" name="skip-forward" /></button>
        <button type="button" aria-label="上一帧" title="上一帧（Shift + ←）" :disabled="previous === undefined" @click="seeNeighbor(previous)"><SharedIcon class="back" name="step-forward" /></button>
        <button type="button" :aria-label="playing ? '暂停' : '播放'" :title="playing ? '暂停' : '播放'" @click="emit('play')"><SharedIcon :name="playing ? 'pause' : 'play'" /></button>
        <button type="button" aria-label="下一帧" title="下一帧（Shift + →）" :disabled="next === undefined" @click="seeNeighbor(next)"><SharedIcon name="step-forward" /></button>
        <label class="time-input"><NumericInput aria-label="播放头" :model-value="tick" :min="0" :max="end" integer :step="1" @commit="seekValue" /> / {{ end }} tick</label>
      </div>
    </div>
    <div v-if="action" class="timeline-workspace" :class="{ folded: !inspectorOpen }">
      <div class="target-row">
        <strong v-if="target" :title="targetLabel">作用对象：{{ targetLabel }}</strong>
        <small v-else>选择场景节点或排列成员以编辑关键帧。</small>
        <small v-if="selectionCount > 1">已选 {{ selectionCount }} 项，仅编辑当前对象</small>
        <template v-if="end > duration">
          <small class="range-note">可编辑 0–{{ duration }} tick · 整阵预览 {{ end }} tick，超出单动作的区间只读。</small>
          <small class="compact-range">{{ duration }} tick 后只读</small>
        </template>
        <span v-if="feedback" class="timeline-feedback" role="status" :title="feedback">{{ feedback }}</span>
        <span v-else-if="selected.length > 1" class="selection-info">已选 {{ selected.length }} 帧</span>
      </div>
      <DisplayTimelineTracks ref="sheet" v-model:selection="selectedKeys" :selected="selected" :rows="rows" :labels="labels"
        :tick="tick" :end="previewEnd" :duration="duration" :can-write="canWrite" @seek="seek" @add="addFrame"
        @move="moveSelected" @menu="openMenu" @feedback="feedback = $event" />
      <CollapsibleCard v-model="inspectorOpen" title="关键帧属性">
        <div class="frame-inspector">
          <small v-if="playing || inPreviewTail">{{ playing ? '暂停播放后可编辑关键帧。' : '预览区只读，请回到单动作范围。' }}</small>
          <DisplayFrameFields v-else-if="single" :key="`${single.track.property}:${single.key.tick}:${resetTime}`"
            :label="labels[single.track.property]" :track="single.track" :frame="single.key" :duration="duration"
            @time="changeFrameTime" @duplicate="duplicateSelection" @remove="removeSelected" @drag="emit('drag', $event)" />
          <div v-else-if="range" class="batch-fields">
            <div class="row">
              <strong>{{ selected.length }} 帧 · {{ range.start }}–{{ range.end }} tick</strong>
              <button type="button" @click="duplicateSelection">创建副本</button>
              <button type="button" @click="removeSelected">删除选中</button>
            </div>
            <div class="row">
              <label class="time-input">起点
                <NumericInput :key="resetTime" aria-label="选区起点" :model-value="range.start" :min="0" :max="duration - (range.end - range.start)" integer :step="1" @commit="changeFrameTime" />
              </label>
              <template v-if="numeric.length">
                <span>到达插值</span>
                <CustomSelect aria-label="选区插值" :model-value="commonMode" @update:model-value="interpolate">
                  <option v-if="!commonMode" value="" disabled>混合</option>
                  <option value="hold">保持</option><option value="linear">线性</option><option value="bezier">贝塞尔</option>
                </CustomSelect>
              </template>
            </div>
            <small>{{ numeric.length !== selected.length ? '离散帧保留原有切换方式。' : '拖动任一选中帧整体移动，Alt + ← / → 微调。' }}</small>
          </div>
          <div v-else class="frame-hints">
            <small>点选菱形编辑，双击空白处打帧。</small>
            <small>拖动空白处框选，Shift 或 Ctrl 追加，右键打开菜单。</small>
            <small>Alt + 滚轮缩放，按 \ 适配全长。</small>
          </div>
        </div>
      </CollapsibleCard>
    </div>
    <DisplayTimelineMenu v-if="menu" :menu="menu" :count="selected.length" :numeric-count="numeric.length" :can-write="canWrite"
      :can-paste="canPaste" :has-keys="!!frameTicks.length" :playhead="tick" :duration="duration" @action="menuAction" @close="closeMenu" />
  </div>
</template>

<style scoped>
.display-timeline { min-width: 0; min-height: 0; flex: 1 1 0; display: flex; flex-direction: column; gap: 4px; container: display-timeline / inline-size; }
.timeline-tools { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 16px; overflow-x: auto; }
.timeline-tools .row { flex-wrap: nowrap; }
.timeline-tools .action-tools:not([popover]) { flex-shrink: 0; }
.timeline-tools .action-tools:has(small) { flex-wrap: wrap; flex-shrink: 1; }
.timeline-tools .action-tools[popover]:not(:popover-open) { display: none; }
.timeline-tools .action-tools:popover-open {
  position: fixed; inset: auto 12px 12px auto; position-area: top span-left; position-try-fallbacks: flip-block;
  margin: 0; padding: 10px; box-sizing: border-box; width: min(350px, calc(100vw - 24px)); flex-wrap: wrap;
  background: var(--glass-base, var(--panel)); color: var(--text); border: 1px solid var(--line2); border-radius: var(--radius2); box-shadow: var(--shadow);
}
.settings-trigger, .timeline-tools .transport { flex: none; }
.timeline-tools .transport { order: 0; }
.timeline-tools .transport button { display: grid; place-items: center; width: 30px; padding: 0; }
.transport .back { transform: rotate(180deg); }
.action-name { width: 120px; }
.time-input { display: inline-flex; gap: 4px; align-items: center; white-space: nowrap; }
.time-input :deep(.numeric-input) { width: 74px; }
.timeline-workspace {
  flex: 1; min-height: 82px; display: grid; column-gap: 10px;
  grid-template-columns: minmax(0, 1fr) auto; grid-template-rows: 28px minmax(0, 1fr);
}
.track-list { grid-area: 2 / 1 / 3 / -1; border-top: 1px solid var(--line); margin-inline-end: 364px; }
.folded .track-list { margin-inline-end: 0; }
.target-row { display: flex; align-items: center; gap: 10px; min-width: 0; }
.target-row > * { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.target-row strong { flex: 1; }
.target-row .compact-range { display: none; }
.timeline-feedback, .selection-info { color: var(--accent); font-size: 12px; }
.timeline-workspace :deep(.collapsible-card) { display: contents; }
.timeline-workspace :deep(.collapsible-card__header) { grid-area: 1 / 2; padding: 0 6px; border: 0; justify-content: flex-end; }
.timeline-workspace :deep(.collapsible-card__toggle) { padding: 3px; font-size: 12px; }
.timeline-workspace :deep(.collapsible-card__toggle:hover) { color: var(--accent); }
.timeline-workspace :deep(.editor-fold) { grid-area: 2 / 1 / 3 / -1; width: 354px; justify-self: end; min-height: 0; border-top: 1px solid var(--line); border-inline-start: 1px solid var(--line); }
.timeline-workspace :deep(.editor-fold--closed) { visibility: hidden; clip-path: inset(0 0 0 100%); }
.timeline-workspace :deep(.editor-fold__clip) { overflow: auto; scrollbar-gutter: stable; }
.timeline-workspace :deep(.collapsible-card__body-inner) { padding: 7px 0 4px 10px; }
@media (prefers-reduced-motion: no-preference) {
  html[data-motion="full"] .timeline-workspace {
    --drawer-time: var(--ui-motion-fold);
    transition: grid-template-rows var(--drawer-time) var(--ui-motion-fold-ease), min-height var(--drawer-time);
  }
  html[data-motion="full"] .timeline-workspace.folded { --drawer-time: var(--ui-motion-fold-close); }
  html[data-motion="full"] .track-list { transition: margin-inline-end var(--drawer-time) var(--ui-motion-fold-ease); }
  html[data-motion="full"] .timeline-workspace :deep(.editor-fold) {
    grid-template-rows: 1fr; overflow: clip;
    transition: clip-path var(--drawer-time) var(--ui-motion-fold-ease), opacity var(--drawer-time), visibility var(--drawer-time);
  }
  html[data-motion="full"] .timeline-workspace:not(.folded) :deep(.editor-fold) { clip-path: inset(0); }
}
.frame-inspector { min-width: 0; }
.batch-fields, .frame-hints { display: grid; gap: 8px; }
.batch-fields strong { margin-inline-end: auto; }
@container display-timeline (max-width: 949px) {
  .timeline-tools .transport { order: -1; }
  .target-row .range-note { display: none; }
  .target-row .compact-range { display: inline; }
}
@container display-timeline (max-width: 680px) {
  .timeline-workspace { grid-template-rows: 28px minmax(54px,1fr) minmax(84px,46%); min-height: 166px; }
  .timeline-workspace.folded { grid-template-rows: 28px minmax(54px,1fr) minmax(0px,0%); min-height: 82px; }
  .timeline-workspace .track-list { margin-inline-end: 0; }
  .timeline-workspace :deep(.editor-fold) { grid-area: 3 / 1 / 4 / -1; width: 100%; border-inline-start: 0; clip-path: inset(0); }
  .timeline-workspace :deep(.collapsible-card__body-inner) { padding: 4px 0; }
  .target-row { gap: 5px; }
  .target-row strong { font-size: 12px; }
}
@container display-timeline (max-width: 385px) {
  .timeline-tools { gap: 4px; }
  .timeline-tools .transport { gap: 2px; }
  .timeline-tools .transport button { width: 24px; }
  .timeline-tools .time-input :deep(.numeric-input) { width: 62px; }
}
</style>
