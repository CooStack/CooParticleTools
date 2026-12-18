<script setup lang="ts">
import { computed, ref } from 'vue';
import NumericInput from '../NumericInput.vue';
import CustomSelect from '../CustomSelect.vue';
import { defaultHandles } from '../../modules/animation/keyframes.js';
import type { DisplayAction, DisplayKey, DisplayTrack, Property } from '../../modules/display/scene';
const props = defineProps<{ action?: DisplayAction; tick: number; end: number; target: string; labels: Record<Property, string>; playing: boolean }>();
const emit = defineEmits<{ seek: [tick: number]; play: []; drag: [active: boolean]; add: []; remove: []; shift: [index: number] }>();
const tracks = computed(() => props.action?.tracks.filter(track => track.nodeId === props.target) ?? []);
const selected = ref<DisplayKey>();
const active = computed(() => tracks.value.find(track => track.keys.includes(selected.value!)));
function time(e: PointerEvent, lane: HTMLElement) {
  const box = lane.getBoundingClientRect();
  return Math.round(Math.max(0, Math.min(1, (e.clientX - box.left) / box.width)) * props.end);
}
function drag(e: PointerEvent, track: DisplayTrack, key: DisplayKey) {
  const el = e.currentTarget as HTMLElement;
  const lane = el.parentElement!;
  selected.value = key;
  const before = key.tick;
  emit('seek', before);
  emit('drag', true);
  el.setPointerCapture(e.pointerId);
  el.onpointermove = event => {
    const t = Math.min(props.action!.duration, time(event, lane));
    if (track.keys.some(k => k !== key && k.tick === t)) return;
    key.tick = t;
    emit('seek', t);
  };
  el.onlostpointercapture = () => {
    el.onpointermove = el.onlostpointercapture = el.onpointercancel = null;
    track.keys.sort((a, b) => a.tick - b.tick);
    emit('drag', false);
  };
  el.onpointercancel = () => { key.tick = before; };
}
function duplicate() {
  const track = active.value!;
  let tick = Math.min(props.tick, props.action!.duration);
  while (track.keys.some(k => k.tick === tick)) tick++;
  if (tick > props.action!.duration) {
    tick = 0;
    while (track.keys.some(k => k.tick === tick)) tick++;
    if (tick > props.action!.duration) return;
  }
  const copy = JSON.parse(JSON.stringify(selected.value));
  copy.tick = tick;
  track.keys.push(copy);
  track.keys.sort((a, b) => a.tick - b.tick);
  selected.value = track.keys.find(k => k.tick === tick);
  emit('seek', tick);
}
function setHandle(index: number, value: number) {
  const key = selected.value!;
  key.handles ??= [...defaultHandles];
  key.handles[index] = value;
}
function remove() {
  const track = active.value!;
  track.keys.splice(track.keys.indexOf(selected.value!), 1);
  selected.value = undefined;
}
</script>

<template>
  <div class="row">
    <button @click="emit('add')">＋ 新建动作</button>
    <template v-if="action">
      <input class="input" aria-label="动作名称" v-model="action.name" />
      <span>时长</span><NumericInput aria-label="动作时长" :model-value="action.duration" :min="1" integer :step="1" @commit="action.duration = Number($event)" />
      <label><input type="checkbox" v-model="action.loop" />循环</label>
      <button @click="emit('shift', -1)">提前</button><button @click="emit('shift', 1)">推后</button>
      <button @click="emit('remove')">删除动作</button>
    </template>
    <small v-else>布局用于调整初始姿态。创建动作后，在属性旁点菱形记录关键帧。</small>
  </div>
  <template v-if="action">
    <div class="row">
      <button @click="emit('seek', 0)">回到起点</button>
      <button @click="emit('play')">{{ playing ? '暂停' : '播放' }}</button>
      <NumericInput aria-label="播放头" :model-value="tick" :min="0" :max="end" integer :step="1" @commit="emit('seek', Number($event))" />
      <span>/ {{ end }} tick</span>
      <template v-if="selected && active">
        <CustomSelect v-if="!['resource','visible','state'].includes(active.property)" v-model="selected.interpolation" aria-label="插值">
          <option value="hold">保持</option><option value="linear">线性</option><option value="bezier">贝塞尔</option>
        </CustomSelect>
        <button @click="duplicate">复制帧</button><button @click="remove">删除帧</button>
        <label v-if="active.property === 'rotation'"><input type="checkbox" v-model="active.shortest" />最短转动</label>
      </template>
    </div>
    <div v-if="active && selected?.interpolation === 'bezier'" class="row">
      <small>入帧曲线</small>
      <label v-for="(part,i) in ['X1','Y1','X2','Y2']" :key="part">{{ part }}
        <NumericInput :aria-label="part" :model-value="(selected.handles || defaultHandles)[i]" :min="i % 2 ? undefined : 0" :max="i % 2 ? undefined : 1" @commit="setHandle(i,Number($event))" />
      </label>
    </div>
    <div class="lanes">
      <small>时间</small>
      <div class="lane ruler" @pointerdown="($event.currentTarget as HTMLElement).setPointerCapture($event.pointerId); emit('seek',time($event, $event.currentTarget as HTMLElement))" @pointermove="$event.buttons === 1 && emit('seek',time($event, $event.currentTarget as HTMLElement))">
        <span v-for="i in 6" :key="i">{{ Math.round((i - 1) * end / 5) }}</span>
      </div>
      <template v-for="track in tracks" :key="track.property">
        <small>{{ labels[track.property] }}</small>
        <div class="lane" @pointerdown.self="emit('seek',time($event, $event.currentTarget as HTMLElement))">
          <button v-for="key in track.keys" class="diamond" :title="`${labels[track.property]} · ${key.tick} tick`" :aria-pressed="selected === key" :style="{left:`${100 * key.tick / end}%`}" @pointerdown="drag($event, track, key)" @click="selected = key; emit('seek',key.tick)">◆</button>
        </div>
      </template>
      <div class="cursor" :style="{left:`calc(100px + (100% - 100px) * ${tick/end})`}" />
    </div>
  </template>
</template>
<style scoped>
.row :deep(.numeric-input) { width: 74px; }
.row > input { width: 112px; }
.lanes { position: relative; display: grid; grid-template-columns: 100px minmax(0, 1fr); align-items: center; margin: 8px 14px; }
.lane { position:relative; height: 30px; border-bottom:1px solid var(--line); touch-action:none; user-select:none; }
.ruler { display:flex; justify-content:space-between; align-items:center; cursor:ew-resize; font-size:11px; color:var(--muted); }
.cursor { position:absolute; top:0; bottom:0; width:1px; background:var(--accent); pointer-events:none; }
.lanes .lane button.diamond { position:absolute; padding:0; width:18px; min-height:20px; top:5px; transform:translateX(-50%); touch-action:none; cursor:ew-resize; color:var(--accent); }
</style>
