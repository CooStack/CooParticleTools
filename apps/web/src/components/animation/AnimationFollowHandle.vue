<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import type { SpaceEntry } from '../../modules/animation/space';
import SharedIcon from '../SharedIcon.vue';

const props = defineProps<{
  entry: SpaceEntry;
  entries: SpaceEntry[];
  tick: number;
  boundId?: string;
  blocked?: boolean;
}>();
const emit = defineEmits<{ stop: []; pick: [targetId?: string] }>();
const handle = ref<HTMLButtonElement>();
const disabledReason = computed(() => {
  const { entry, tick } = props;
  if (!entry.source) return '素材失效，请先重新定位';
  if (!entry.life) return '请检查分支时间和裁剪时长';
  if (tick < entry.start || tick >= entry.start + entry.life) return `请先把播放头移到片段内（${entry.start} t 出场）`;
  if (props.blocked) return '请检查所选成员和错开时间';
  if (props.entries.length < 2) return '再放一个片段就能拖线跟随';
  return '';
});
const title = computed(() => disabledReason.value || '按住拖到目标片段，松开后从此刻原地跟随 · 回车点选');
const wire = shallowRef<{ pointer: number; x: number; y: number; startX: number; startY: number }>();
const hit = shallowRef<HTMLElement>();
const candidate = computed(() => {
  const id = hit.value?.dataset.clip ?? hit.value?.dataset.instance;
  return id ? props.entries.find(e => e.clip.id === id) : undefined;
});
const target = computed(() => {
  const e = candidate.value;
  return e?.source && e.clip.id !== props.entry.clip.id ? e : undefined;
});
const message = computed(() => {
  const e = target.value;
  if (!e) {
    if (candidate.value && !candidate.value.source) return '素材失效，请先重新定位';
    return `拖到另一个实例 · ${props.tick} t 开始跟随 · Esc 取消`;
  }
  const name = `${e.clip.name} · ${e.start}–${Number.isFinite(e.life) ? e.start + e.life : '∞'} t`;
  if (props.tick < e.start) return `松开跟随 ${name} · 出场前隐藏`;
  if (props.tick >= e.start + e.life) return `松开跟随 ${name} · 保留最后姿态`;
  return `松开跟随 ${name} · 保持原位`;
});
const curve = computed(() => {
  const { startX, startY, x, y } = wire.value!;
  const bend = Math.max(24, Math.abs(x - startX) * .45) * (x < startX ? -1 : 1);
  return `M${startX} ${startY} C${startX + bend} ${startY},${x - bend} ${y},${x} ${y}`;
});
// Pointer capture keeps the gesture on the handle, even when the hit is in a different dock panel.
watch([hit, target], ([element, entry], _, clean) => {
  if (!element || !entry) return;
  element.setAttribute('data-follow-hover', '');
  clean(() => element.removeAttribute('data-follow-hover'));
});
function move(event: PointerEvent) {
  if (wire.value?.pointer !== event.pointerId) return;
  const { clientX: x, clientY: y } = event;
  const doc = handle.value!.ownerDocument;
  hit.value = doc.elementFromPoint(x, y)?.closest<HTMLElement>('.bar[data-clip], .instance-row [data-instance]') ?? undefined;
  wire.value = { ...wire.value, x, y };
}
function start(event: PointerEvent) {
  if (event.button !== 0 || !event.isPrimary || disabledReason.value || wire.value) return;
  emit('stop');
  const button = handle.value!;
  button.focus({ preventScroll: true });
  button.setPointerCapture(event.pointerId);
  button.ownerDocument.defaultView?.addEventListener('blur', cancel);
  const rect = button.getBoundingClientRect();
  wire.value = { pointer: event.pointerId, startX: rect.left + rect.width / 2, startY: rect.top + rect.height / 2,
    x: event.clientX, y: event.clientY };
}
function cancel() {
  if (!wire.value) return;
  const { pointer } = wire.value;
  wire.value = undefined;
  hit.value = undefined;
  const button = handle.value!;
  button.ownerDocument.defaultView?.removeEventListener('blur', cancel);
  if (button.hasPointerCapture(pointer)) button.releasePointerCapture(pointer);
}
function finish(event: PointerEvent) {
  if (wire.value?.pointer !== event.pointerId) return;
  move(event);
  const id = target.value?.clip.id;
  cancel();
  if (id) emit('pick', id);
}
function key(event: KeyboardEvent) {
  if (!wire.value) return;
  event.stopPropagation();
  event.preventDefault();
  if (event.key === 'Escape') cancel();
}
watch([() => props.tick, () => props.entry, disabledReason], cancel);
onBeforeUnmount(cancel);
</script>

<template>
  <button ref="handle" type="button" class="follow-handle" :class="{ linked: boundId, dragging: wire }"
    :aria-label="`拖线跟随：${entry.clip.name} · ${entry.start} t`" :title="wire ? '' : title" :aria-disabled="!!disabledReason"
    @pointerdown.stop.prevent="start" @pointermove.stop="move" @pointerup.stop="finish" @pointercancel.stop="cancel"
    @lostpointercapture.stop="cancel" @blur="cancel" @keydown="key" @dblclick.stop @click.stop="!$event.detail && !disabledReason && emit('pick')">
    <SharedIcon name="coo-follow"/>
  </button>
  <Teleport v-if="wire" :to="handle!.ownerDocument.body">
    <div class="follow-wire" :class="{ ready: target }">
      <svg width="100%" height="100%" aria-hidden="true" fill="none" stroke-linecap="round">
        <path :d="curve" stroke="var(--panel)" stroke-width="5"/>
        <path :d="curve" stroke="currentColor" stroke-width="2"/>
        <circle :cx="wire.x" :cy="wire.y" r="5" fill="var(--panel)" stroke="currentColor" stroke-width="2"/>
      </svg>
      <output :class="{ below: wire.y < 52 }" :style="{ '--x': `${wire.x}px`, top: `${wire.y}px` }">{{ message }}</output>
    </div>
  </Teleport>
</template>

<style scoped>
.animation-editor [data-animation-panel] button.follow-handle {
  flex: none; cursor: crosshair; touch-action: none; user-select: none;
}
.animation-editor [data-animation-panel] button.follow-handle[aria-disabled=true] { cursor: not-allowed; opacity: .5; }
.animation-editor [data-animation-panel] button.follow-handle:is(.linked,.dragging) { color: var(--success,var(--accent)); }
.animation-editor [data-animation-panel] button.follow-handle:not([aria-disabled=true]):hover { color: var(--text); }
.follow-wire { position: fixed; inset: 0; z-index: 1100; pointer-events: none; color: var(--accent); }
.follow-wire.ready { color: var(--success,var(--accent)); }
.follow-wire output {
  --half: min(40vw,16em);
  left: clamp(var(--half),var(--x),100% - var(--half)); width: max-content; box-sizing: border-box;
  position: absolute; transform: translate(-50%,calc(-100% - 16px)); max-width: calc(2 * var(--half));
  background: var(--solid,var(--panel)); border: 1px solid currentColor; border-radius: var(--radius3);
  padding: var(--space-1) var(--space-2); box-shadow: var(--elev-2); color: var(--text); font-size: 12px;
  white-space: nowrap; text-overflow: ellipsis; overflow: hidden;
}
.follow-wire output.below { transform: translate(-50%,16px); }
</style>
