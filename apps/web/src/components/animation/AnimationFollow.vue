<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import CollapsibleCard from '../CollapsibleCard.vue';
import CustomSelect from '../CustomSelect.vue';
import NumericInput from '../NumericInput.vue';
import SharedIcon from '../SharedIcon.vue';
import VectorInput from '../VectorInput.vue';
import AnimationFollowHandle from './AnimationFollowHandle.vue';
import { formatGeneratorVectorValue, parseGeneratorVectorLiteral } from '../../modules/generator/bindings.js';
import { createArray, evaluateScene, staggerOffsets, type DisplayProject, type EvaluatedNode } from '../../modules/display/scene';
import { emitterSpace, latest, validateSpaces, type SpaceBinding, type SpaceEntry } from '../../modules/animation/space';

const props = defineProps<{
  entry: SpaceEntry;
  entries: SpaceEntry[];
  tick: number;
  scope: string;
  selected: string[];
  nodes: EvaluatedNode[];
  picking: boolean;
}>();
const emit = defineEmits<{ stop: []; seek: [tick: number]; pick: []; committed: [] }>();
const clip = computed(() => props.entry.clip);
const particleSpace = computed(() => emitterSpace(props.entry));
const age = computed(() => props.tick - props.entry.start);
const active = computed(() => age.value >= 0 && age.value < props.entry.life);
const targets = computed(() => props.entries.filter(e => e.clip.id !== clip.value.id));
const byId = computed(() => new Map(targets.value.map(e => [e.clip.id, e])));
const targetNames = computed(() => {
  const counts = new Map<string, number>();
  const times = new Map<string, number>();
  const range = (e: SpaceEntry) => `${e.clip.name} · ${e.start}–${Number.isFinite(e.life) ? e.start + e.life : '∞'} t`;
  for (const e of targets.value) {
    counts.set(e.clip.name, (counts.get(e.clip.name) ?? 0) + 1);
    times.set(range(e), (times.get(range(e)) ?? 0) + 1);
  }
  return new Map(targets.value.map(e => {
    const label = counts.get(e.clip.name) === 1 ? e.clip.name : range(e);
    return [e.clip.id, times.get(range(e)) === 1 ? label : `${label} · ${e.clip.id.slice(0,6)}`];
  }));
});
const stagger = ref(createArray().stagger);
const staggerLabels = {together:'同时',forward:'正序',reverse:'倒序',centerOut:'中间到两端',outsideIn:'两端到中间',near:'由近到远',far:'由远到近',random:'随机'};
const timing = computed(() => stagger.value.mode === 'total' ? 'total' : 'interval');
const offsets = computed(() => staggerOffsets(props.nodes.map(n => n.worldPosition), stagger.value, 0).map(Math.round));
const lastSwitch = computed(() => age.value + offsets.value.reduce((a,b) => Math.max(a,b), 0));
const canSwitch = computed(() => active.value && lastSwitch.value < props.entry.life && props.nodes.length === props.selected.length);
const tracks = computed(() => props.selected.length
  ? props.selected.map(id => clip.value.members?.[id]?.bindings) : [clip.value.bindings]);
const bindings = computed(() => tracks.value.length === 1 ? tracks.value[0] : undefined);
const current = computed(() => tracks.value.map(rows => latest(rows, age.value)));
function sameSettings(a?: SpaceBinding, b?: SpaceBinding) {
  return a?.target === b?.target && (a?.nodeId || '') === (b?.nodeId || '') && !!a?.sample === !!b?.sample
    && !!a?.keepWorld === !!b?.keepWorld && !!a?.stopWithTarget === !!b?.stopWithTarget
    && (a?.inheritScale !== false) === (b?.inheritScale !== false) && (a?.inheritRotation !== false) === (b?.inheritRotation !== false)
    && !!a?.worldOffset === !!b?.worldOffset;
}
const mixed = computed(() => current.value.some(b => !sameSettings(b, current.value[0])));
const binding = computed(() => mixed.value ? undefined : current.value[0]);
const draft = ref<SpaceBinding>();
const more = ref(false);
const problem = ref('');
const picker = ref<HTMLButtonElement>();
function resetDraft() {
  draft.value = undefined;
  more.value = false;
  problem.value = '';
}
// Moving within the same segment must not throw away an edit in progress.
watch([binding, mixed, () => props.selected, clip], resetDraft);
watch(() => props.picking, () => { problem.value = ''; });
const target = computed(() => byId.value.get(draft.value?.target ?? ''));
const selectedTarget = computed(() => (draft.value ?? binding.value)?.target);
function anchorsOf(e?: SpaceEntry) {
  return e?.asset?.type === 'display' && e.source ? evaluateScene(e.source as DisplayProject, 0) : [];
}
const anchors = computed(() => anchorsOf(target.value));
const currentAnchor = computed(() => {
  const b = binding.value;
  if (b?.nodeId) return anchorsOf(byId.value.get(b.target)).find(a => a.id === b.nodeId);
});
const anchorName = (a: EvaluatedNode) => a.index === null ? a.name : `${a.name} ${a.index + 1}`;
const relation = computed(() => {
  if (!active.value) return age.value < 0 ? '尚未出场' : '片段已结束';
  if (mixed.value) return '所选成员的跟随关系不同';
  const b = binding.value;
  if (!b) return props.selected.length ? '沿用原动作' : '未跟随';
  if (!b.target) return '已脱离 · 世界坐标';
  const e = byId.value.get(b.target);
  if (!e) return '目标缺失，请重新选择';
  const anchor = currentAnchor.value;
  if (!e.source) return `素材失效 · ${e.clip.name}`;
  if (b.nodeId && !anchor) return `挂点缺失 · ${e.clip.name}`;
  const state = props.tick < e.start ? '等待出场' : props.tick >= e.start + e.life && b.stopWithTarget ? '已随目标停止'
    : b.sample ? '已取样' : props.tick >= e.start + e.life ? '保留最后姿态' : '跟随';
  return `${state} · ${targetNames.value.get(b.target)}${anchor ? ` / ${anchorName(anchor)}` : ''}`;
});
const timingHint = computed(() => {
  const b = draft.value ?? binding.value;
  if (!b?.target) return '';
  const e = byId.value.get(b.target);
  if (!e) return '';
  if (!e.source || !e.life || !Number.isFinite(e.start)) return '目标无法出场，请检查素材与分支时间。';
  if (b.nodeId && (draft.value ? !anchors.value.some(a => a.id === b.nodeId) : !currentAnchor.value)) return '请重新选择节点或挂点。';
  if (props.tick < e.start) return `目标在 ${e.start} t 出场，之前跟随者会隐藏。`;
  if (props.tick >= e.start + e.life && draft.value) return b.stopWithTarget ? '目标已结束，跟随者会隐藏。' : '目标已结束，将取最后的姿态。';
  return '';
});
const replacing = computed(() => !props.selected.length ? binding.value?.tick === age.value :
  props.nodes.some((n,i) => clip.value.members?.[n.id]?.bindings?.some(b => b.tick === age.value + offsets.value[i])));
const unchanged = computed(() => !!bindings.value && replacing.value && sameSettings(draft.value, binding.value));
const canApply = computed(() => canSwitch.value && !unchanged.value && draft.value && (!draft.value.target ||
  (target.value?.source && (!draft.value.nodeId || anchors.value.some(a => a.id === draft.value?.nodeId)))));
const mode = computed(() => !draft.value?.target ? 'free' : draft.value.sample ? 'sample' : 'follow');
function prepare(id: string) {
  emit('stop');
  problem.value = '';
  draft.value = binding.value?.target === id ? { ...binding.value } : {tick: 0, target: id, keepWorld: true};
}
function commit(change: SpaceBinding) {
  if (!canSwitch.value) return;
  emit('stop');
  problem.value = '';
  const updated = (rows: SpaceBinding[] = [], offset = 0) => {
    const tick = age.value + offset;
    return [...rows.filter(row => row.tick !== tick), { ...change, tick }].sort((a,b) => a.tick - b.tick);
  };
  const next = { ...clip.value };
  if (props.selected.length) {
    const members = { ...next.members };
    props.nodes.forEach((node, i) => {
      const motion = members[node.id];
      members[node.id] = { ...motion, bindings: updated(motion?.bindings, offsets.value[i]) };
    });
    next.members = members;
  } else next.bindings = updated(next.bindings);
  // Use the evaluator's time-aware cycle check. Opposite links in disjoint ranges are valid.
  if (change.target && props.entries.every(e => e.asset && e.source)) {
    const preview = props.entries.map(e => e.clip === clip.value ? { ...e, clip: next } : e);
    const loop = validateSpaces(preview).find(message => message.includes('空间绑定循环'));
    if (loop) {
      const chain = loop.split('空间绑定循环：').at(-1)?.split(' → ').map(step => {
        const id = step.slice(step.indexOf(':') + 1);
        return id === clip.value.id ? clip.value.name : targetNames.value.get(id) ?? id;
      });
      problem.value = `这会形成循环跟随，请换个目标或先让对方脱离。${chain?.join(' → ')}`;
      return;
    }
  }
  if (props.selected.length) clip.value.members = next.members;
  else clip.value.bindings = next.bindings;
  if (draft.value) nextTick(focusPicker);
  resetDraft();
  emit('committed');
}
function pick(id: string) {
  if (byId.value.get(id)?.source) commit({ tick: 0, target: id, keepWorld: true });
}
function detach() { commit({ tick: 0, target: '', keepWorld: true }); }
function focusPicker() { picker.value?.focus({ preventScroll: true }); }
defineExpose({ canSwitch, pick, detach, focusPicker, problem });
</script>

<template>
  <CollapsibleCard :title="`跟随与脱离 · ${scope}`" class="follow-panel">
    <div class="follow-state">
      <span class="follow-time">{{ tick }} t</span>
      <strong :key="relation" class="edit-feedback" role="status">{{ relation }}</strong>
      <button v-if="!draft && binding && active && !picking" class="change-follow" @click="prepare(binding.target)">调整</button>
    </div>
    <template v-if="!active">
      <button v-if="entry.life > 0 && Number.isFinite(entry.start)" @click="emit('seek',entry.start)">跳到出场时刻 · {{ entry.start }} t</button>
      <small v-else class="edit-hint">没有可编辑的时段，请检查分支的启动条件和裁剪时长。</small>
    </template>
    <small v-else-if="nodes.length !== selected.length" class="edit-hint">所选成员已失效，请重新选择。</small>
    <div class="actions quick-follow" v-if="!draft || picking">
      <button ref="picker" class="edit-primary" :disabled="!canSwitch || !targets.some(e=>e.source)" :aria-pressed="picking" @click="problem='';emit('pick')">
        <SharedIcon name="coo-point-selection"/>{{ picking ? '取消点选' : '点选跟随' }}
      </button>
      <button v-if="!picking" :disabled="!canSwitch" title="保持此刻的位置、朝向和大小，不再跟着目标移动" @click="detach"><SharedIcon name="coo-detach"/>从此时脱离</button>
    </div>
    <small v-if="picking" class="edit-hint">点击时间线上高亮的目标，按 Esc 取消。</small>
    <small v-else-if="!targets.length" class="edit-hint">再放一个片段到时间线，就能让它们互相配合。</small>
    <small v-else-if="!targets.some(e=>e.source)" class="edit-hint">其他片段缺少素材，请先在「素材」里重新定位。</small>
    <small v-else-if="!binding && !draft && active" class="edit-hint">按住螺旋拖到目标片段，松开即跟随。要指定挂点，可用下方列表。</small>
    <small v-if="timingHint" class="edit-hint">{{ timingHint }}</small>
    <label v-if="!picking">跟随目标<span class="target-field"><CustomSelect :disabled="!active" :model-value="selectedTarget ?? '@choose'" @update:model-value="prepare">
      <option disabled value="@choose">选择目标…</option>
      <option v-if="selectedTarget && !byId.has(selectedTarget)" :value="selectedTarget" disabled>目标缺失</option>
      <option v-for="e in targets" :key="e.clip.id" :value="e.clip.id" :disabled="!e.source">{{ targetNames.get(e.clip.id) }}{{ e.source ? '' : '（素材失效）' }}</option>
      <option value="">世界坐标（不跟随）</option>
    </CustomSelect>
      <AnimationFollowHandle :entry="entry" :entries="entries" :tick="tick" :bound-id="binding?.target" :blocked="!canSwitch"
        @stop="emit('stop')" @pick="id => id ? pick(id) : emit('pick')"/>
    </span></label>
    <template v-if="draft && !picking">
      <label v-if="anchors.length || draft.nodeId">节点或挂点<CustomSelect v-model="draft.nodeId">
        <option value="">整体</option><option v-if="draft.nodeId && !anchors.some(a=>a.id===draft?.nodeId)" disabled :value="draft.nodeId">挂点缺失</option>
        <option v-for="a in anchors" :key="a.id" :value="a.id">{{ anchorName(a) }}</option>
      </CustomSelect></label>
      <div v-if="draft.target" class="actions follow-mode" role="group" aria-label="跟随方式">
        <button :aria-pressed="!draft.sample" @click="draft.sample=false"><SharedIcon v-if="!draft.sample" name="coo-check"/>持续跟随</button>
        <button :aria-pressed="!!draft.sample" @click="draft.sample=true"><SharedIcon v-if="draft.sample" name="coo-check"/>只取一次</button>
      </div>
      <label>切换时<CustomSelect :model-value="draft.keepWorld?'stay':'offset'" @update:model-value="draft.keepWorld=$event==='stay'">
        <option value="stay">保持原位</option><option value="offset">{{ draft.target ? '按相对位置放置' : '使用原始坐标' }}</option>
      </CustomSelect></label>
      <div class="follow-example">
        <svg :key="mode" :class="mode" viewBox="0 0 62 32" width="62" height="32" aria-hidden="true">
          <path d="M8 8H54M8 24H54" stroke="currentColor" stroke-dasharray="2 3" opacity=".55"/>
          <path v-if="mode!=='free'" class="link" :d="mode==='sample'?'M9 23L52 9':'M52 23V9'" stroke="currentColor" stroke-dasharray="3 2"/>
          <rect class="leader" x="48" y="4" width="8" height="8" fill="currentColor"/>
          <circle class="follower" :cx="mode==='follow'?52:9" cy="24" r="5" fill="var(--accent)"/>
        </svg>
        <small v-if="draft.sample && draft.keepWorld">保持原位，不随目标移动。要取目标位置，改选「按相对位置放置」。</small>
        <small v-else>{{ !draft.target ? '脱离后不再随目标移动。' : draft.sample ? '只取开始时的姿态，之后不跟着动。' : '目标移动时，当前对象一起移动。' }}{{ draft.keepWorld ? '切换时不跳位。' : '切换时可能跳位。' }}</small>
      </div>
      <CollapsibleCard v-if="draft.target" v-model="more" title="结束与姿态">
        <label>目标结束后<CustomSelect :model-value="draft.stopWithTarget?'stop':'hold'" @update:model-value="draft.stopWithTarget=$event==='stop'">
          <option value="hold">保留最后姿态</option><option value="stop">一起停止</option>
        </CustomSelect></label>
        <template v-if="anchors.length || target?.clip.orbit?.facing && target.clip.orbit.facing!=='fixed'">
          <label>继承旋转<input type="checkbox" :checked="draft.inheritRotation!==false" @change="draft.inheritRotation=draft.inheritRotation===false"></label>
          <label v-if="draft.nodeId">继承缩放<input type="checkbox" :checked="draft.inheritScale!==false" @change="draft.inheritScale=draft.inheritScale===false"></label>
          <label v-if="!draft.keepWorld">按世界轴偏移<input type="checkbox" v-model="draft.worldOffset"></label>
        </template>
      </CollapsibleCard>
    </template>
    <template v-if="selected.length>1">
      <label>错开顺序<CustomSelect v-model="stagger.order"><option v-for="(label,k) in staggerLabels" :key="k" :value="k">{{ label }}</option></CustomSelect></label>
      <template v-if="stagger.order!=='together'">
        <label>时间方式<CustomSelect v-model="stagger.mode"><option value="interval">相邻间隔</option><option value="total">指定总时长</option></CustomSelect></label>
        <label>时长 tick<NumericInput integer :min="0" :model-value="stagger[timing]" @update:model-value="stagger[timing]=Number($event)"/></label>
        <label v-if="['far','near'].includes(stagger.order)">距离中心<VectorInput inline :model-value="formatGeneratorVectorValue('Vec3',stagger.center)" @update:model-value="stagger.center=parseGeneratorVectorLiteral($event)"/></label>
        <small class="edit-hint">最后切换 {{ entry.start + lastSwitch }} t {{ lastSwitch>=entry.life?'· 超出片段，请缩短间隔或提前开始':'' }}</small>
      </template>
    </template>
    <small v-if="problem && !picking" role="alert">{{ problem }}</small>
    <template v-if="draft && !picking">
      <div class="actions follow-apply">
        <button class="edit-primary" :disabled="!canApply" @click="commit(draft)">
          <SharedIcon name="coo-check"/>{{ !draft.target ? '切回世界坐标' : draft.sample ? '取一次姿态' : '从此时跟随' }} · {{ tick }} t
        </button>
        <button @click="resetDraft();nextTick(focusPicker)">取消</button>
      </div>
      <small v-if="replacing && !unchanged" class="edit-hint">应用后仅替换当前时刻的切换记录。</small>
    </template>
    <template v-else-if="binding && !picking && active && !timingHint && (!binding.target || byId.has(binding.target))">
      <small class="edit-hint edit-feedback"><SharedIcon name="coo-check"/>已生效 · {{ binding.keepWorld ? '切换时保持原位' : binding.target ? '按相对位置放置' : '使用原始坐标' }}</small>
    </template>
    <div v-if="bindings?.length && !picking" class="follow-history">
      <div v-for="(b,i) in bindings" :key="b.tick" class="actions" :aria-current="b===binding ? 'step' : undefined">
        <button title="跳到切换时刻" @click="emit('seek',entry.start+b.tick)">{{ entry.start+b.tick }} t · {{ b.target ? `${b.sample?'取样':'跟随'} ${targetNames.get(b.target) || '目标缺失'}` : '脱离' }}</button>
        <button :aria-label="`移除 ${entry.start+b.tick} t 的切换`" title="移除这次切换" @click="bindings!.splice(i,1)"><SharedIcon name="trash"/></button>
      </div>
    </div>
    <template v-if="entry.asset.type==='generator' && entry.source && !picking">
      <label v-if="particleSpace">已发射粒子<CustomSelect :model-value="particleSpace" @update:model-value="clip.followParticles=$event==='LOCAL'">
        <option value="WORLD">独立运动</option><option value="LOCAL">跟随发射器</option>
      </CustomSelect></label>
      <template v-else>
        <small class="edit-hint">普通发射器只移动发射点，已发射的粒子独立运动。</small>
        <div v-if="clip.followParticles" class="actions">
          <small class="edit-hint">已忽略旧的粒子跟随设置。</small>
          <button @click="delete clip.followParticles">清除旧设置</button>
        </div>
      </template>
    </template>
  </CollapsibleCard>
</template>

<style scoped>
.follow-state,.follow-example{display:flex;align-items:center;gap:var(--space-2);min-width:0}
.follow-time{color:var(--accent-text,var(--text));font-variant-numeric:tabular-nums;flex:none}
.change-follow{flex:none;margin-inline-start:auto}
.target-field{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:var(--space-1);min-width:0}
.follow-apply button:first-child{flex:1 0 auto}
.follow-state strong{min-width:0;font-weight:600;overflow-wrap:anywhere}
.quick-follow button,.follow-mode button{flex:1 0 auto}
.actions.follow-mode{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
.follow-mode button{min-width:0}
.follow-example{padding:var(--space-2);border-radius:var(--radius3);background:color-mix(in srgb,var(--accent) 7%,transparent)}
.follow-example svg{flex:none;color:var(--text-soft,var(--text))}
.follow-example small{font-size:12px}
.follow-history{display:grid;gap:var(--space-1);border-top:1px solid var(--line);padding-top:var(--space-2)}
.follow-history .actions{display:grid;grid-template-columns:minmax(0,1fr) auto}
.follow-history .actions button:first-child{justify-content:flex-start;text-align:left;overflow-wrap:anywhere}
.follow-history [aria-current] button:first-child{border-color:var(--accent)}
[role=alert]{color:var(--danger-text,var(--danger))}
@container animation-fields (max-width: 220px){.follow-example svg{width:42px}.follow-example{gap:var(--space-1)}}
@container animation-fields (max-width: 195px){.actions.follow-mode{grid-template-columns:1fr}}
@media(prefers-reduced-motion:no-preference){
  .leader,.follow .follower,.follow .link{animation:travel calc(3 * var(--ui-motion-fold,220ms)) ease-in-out}
  .sample .link{animation:stretch calc(3 * var(--ui-motion-fold,220ms)) ease-in-out;transform-origin:9px 0}
  @keyframes travel{from{transform:translateX(-43px)}}
  @keyframes stretch{from{transform:scaleX(0)}}
}
</style>
