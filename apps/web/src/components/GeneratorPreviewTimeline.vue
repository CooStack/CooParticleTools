<template>
  <div class="preview-timeline viewport-tool-surface" role="group" aria-label="预览时间条">
    <button type="button" class="btn small timeline-tool" :title="playing ? '暂停' : '播放'" :aria-label="playing ? '暂停' : '播放'" @click="$emit('toggle')">
      <SharedIcon :name="playing ? 'pause' : 'play'" />
    </button>
    <button type="button" class="btn small timeline-tool" title="单步前进" aria-label="单步前进" :disabled="playing" @click="$emit('step')">
      <SharedIcon name="step-forward" />
    </button>
    <button type="button" class="btn small timeline-tool" title="跳到首次发射" aria-label="跳到首次发射" :disabled="firstEmission === null" @click="$emit('seek', firstEmission)">
      <SharedIcon name="skip-forward" />
    </button>
    <div
      class="timeline-slider"
      role="slider"
      aria-label="预览定位"
      :aria-disabled="playing"
      :aria-valuenow="tick"
      :aria-valuemax="maxTick"
      :aria-valuetext="`Tick ${tick}`"
      aria-valuemin="0"
      :tabindex="playing ? -1 : 0"
      @pointerdown="startDrag"
      @pointermove="moveDrag"
      @keydown="seekWithKey"
    >
      <span ref="track" class="timeline-track" :style="{ '--timeline-progress': `${tick / maxTick * 100}%` }"></span>
    </div>
    <span class="timeline-tick" data-stat="tick">Tick {{ tick }}</span>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import SharedIcon from './SharedIcon.vue';

const props = defineProps({
  tick: { type: Number, required: true },
  maxTick: { type: Number, required: true },
  firstEmission: { type: Number, default: null },
  playing: Boolean
});
const emit = defineEmits(['seek', 'step', 'toggle']);
const track = ref(null);

function seekFromPointer(event) {
  const { left, width } = track.value.getBoundingClientRect();
  const progress = Math.max(0, Math.min(1, (event.clientX - left) / width));
  const tick = Math.round(progress * props.maxTick);
  if (tick !== props.tick) emit('seek', tick);
}

function startDrag(event) {
  if (props.playing || !event.isPrimary || event.button !== 0) return;
  event.preventDefault();
  event.currentTarget.focus();
  event.currentTarget.setPointerCapture(event.pointerId);
  seekFromPointer(event);
}

function moveDrag(event) {
  if (!props.playing && event.currentTarget.hasPointerCapture(event.pointerId)) seekFromPointer(event);
}

function seekWithKey(event) {
  if (props.playing) return;
  const values = {
    ArrowLeft: props.tick - 1, ArrowDown: props.tick - 1,
    ArrowRight: props.tick + 1, ArrowUp: props.tick + 1,
    Home: 0, End: props.maxTick
  };
  if (!Object.hasOwn(values, event.key)) return;
  event.preventDefault();
  event.stopPropagation();
  emit('seek', Math.max(0, Math.min(props.maxTick, values[event.key])));
}
</script>

<style scoped>
.preview-timeline {
  display: grid;
  grid-template-columns: repeat(3, 32px) minmax(0, 1fr) auto;
  align-items: center;
  gap: 4px;
  width: 100%;
  padding: 4px 6px;
  border: 1px solid var(--line);
  border-radius: var(--radius2);
  pointer-events: auto;
}
.timeline-tool { display: grid; place-items: center; width: 32px; height: 32px; padding: 0; }
.timeline-slider { display: grid; align-items: center; min-height: 32px; padding-inline: 6px; touch-action: none; cursor: pointer; }
.timeline-slider[aria-disabled="true"] { cursor: default; }
.timeline-slider:focus-visible { outline: 2px solid var(--accent); border-radius: var(--radius2); }
.timeline-track { position: relative; height: 4px; border-radius: var(--radius2); background: var(--line); pointer-events: none; }
.timeline-track::before, .timeline-track::after { position: absolute; content: ''; background: var(--accent); border-radius: var(--radius2); }
.timeline-track::before { inset: 0 auto 0 0; width: var(--timeline-progress); }
.timeline-track::after { top: 50%; left: var(--timeline-progress); width: 10px; height: 10px; transform: translate(-50%, -50%); }
.timeline-tick { color: var(--text-soft); font-size: 12px; text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
</style>
