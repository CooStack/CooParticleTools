<script setup lang="ts">
import { computed, provide, ref } from 'vue';
import NumericInput from '../NumericInput.vue';
import CustomSelect from '../CustomSelect.vue';
import { defaultHandles } from '../../modules/animation/keyframes.js';
import { beginNumericScrub } from '../../modules/controls/numeric-scrub';
import type { DisplayKey, DisplayTrack } from '../../modules/display/scene';

const props = defineProps<{ track: DisplayTrack; frame: DisplayKey; label: string; duration: number }>();
const emit = defineEmits<{ time: [value: number | string]; duplicate: []; remove: []; drag: [active: boolean] }>();
const scrubbing = ref(false);
provide(beginNumericScrub, () => {
  scrubbing.value = true;
  emit('drag', true);
  return () => { scrubbing.value = false; emit('drag', false); };
});
const axes = ['x', 'y', 'z'] as const;
const vector = computed(() => {
  const value = props.frame.value;
  return typeof value === 'object' && typeof value.x === 'number' && typeof value.y === 'number' && typeof value.z === 'number'
    ? { x: value.x, y: value.y, z: value.z } : undefined;
});
const drivenAxes = computed(() => axes.filter(axis => props.track.expressions?.[axis]).join('、').toUpperCase());

function setAxis(axis: typeof axes[number], value: string | number) {
  if (vector.value && value !== '' && Number.isFinite(Number(value))) props.frame.value = { ...vector.value, [axis]: Number(value) };
}
function setInterpolation(value: string) {
  if (value === 'hold' || value === 'linear' || value === 'bezier') props.frame.interpolation = value;
}
function setHandle(index: number, value: string | number) {
  if (value === '' || !Number.isFinite(Number(value))) return;
  const number = Number(value);
  const next = index % 2 ? number : Math.min(1, Math.max(0, number));
  if ((props.frame.handles || defaultHandles)[index] === next) return;
  props.frame.handles ??= [...defaultHandles];
  props.frame.handles[index] = next;
}
</script>

<template>
  <div class="frame-fields" role="group" :aria-label="`${label}关键帧属性`">
    <div class="row">
      <strong>{{ label }}帧</strong>
      <label class="frame-time">时间
        <NumericInput aria-label="关键帧时间" :model-value="frame.tick" :min="0" :max="duration" integer :step="1" @commit="emit('time', $event)" />
        tick
      </label>
      <button type="button" @click="emit('duplicate')">复制帧</button>
      <button type="button" @click="emit('remove')">删除帧</button>
    </div>
    <template v-if="vector">
      <div class="coordinates">
        <label v-for="axis in axes" :key="axis">{{ axis.toUpperCase() }}
          <NumericInput :aria-label="`关键帧 ${axis.toUpperCase()}`" :model-value="vector[axis]"
            :step="track.property === 'rotation' || track.property === 'modelRotation' ? 1 : 0.01"
            @update:model-value="scrubbing && setAxis(axis, $event)" @commit="setAxis(axis, $event)" />
        </label>
      </div>
      <small v-if="drivenAxes">{{ drivenAxes }} 轴由表达式驱动；此处编辑关键帧原值。</small>
      <div class="row">
        <span>到达插值</span>
        <CustomSelect aria-label="到达插值" :model-value="frame.interpolation" @update:model-value="setInterpolation">
          <option value="hold">保持</option><option value="linear">线性</option><option value="bezier">贝塞尔</option>
        </CustomSelect>
        <label v-if="track.property === 'rotation'"><input type="checkbox" v-model="track.shortest" />最短转动（整轨）</label>
      </div>
      <div v-if="frame.interpolation === 'bezier'" class="coordinates handles" aria-label="到达曲线控制点">
        <label v-for="(part, i) in ['X1', 'Y1', 'X2', 'Y2']" :key="part">{{ part }}
          <NumericInput :aria-label="part" :model-value="(frame.handles || defaultHandles)[i]"
            :min="i % 2 ? undefined : 0" :max="i % 2 ? undefined : 1" @commit="setHandle(i, $event)" />
        </label>
      </div>
    </template>
    <small v-else>此属性在关键帧时切换。可在属性面板修改该时刻的值。</small>
  </div>
</template>

<style scoped>
.frame-fields { display: grid; gap: 8px; min-width: 0; max-width: 420px; grid-template-columns: minmax(0,1fr); }
.frame-fields > .row:first-child strong { margin-inline-end: auto; }
.frame-time { display: inline-flex; align-items: center; gap: 4px; }
.frame-time :deep(.numeric-input) { width: 78px; }
.coordinates { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
.coordinates.handles { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.coordinates label { display: grid; gap: 2px; min-width: 0; }
@container display-timeline (min-width: 335px) and (max-width: 760px) {
  .coordinates label { grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 5px; }
}
@container display-timeline (max-width: 245px) {
  .coordinates, .coordinates.handles { grid-template-columns: minmax(0, 1fr); }
}
</style>
