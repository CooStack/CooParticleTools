<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import CollapsibleCard from '../CollapsibleCard.vue';
import CustomSelect from '../CustomSelect.vue';
import NumericInput from '../NumericInput.vue';
import SharedIcon from '../SharedIcon.vue';
import VectorInput from '../VectorInput.vue';
import { nodeIcons } from '../display/icons';
import { formatGeneratorVectorValue, parseGeneratorVectorLiteral } from '../../modules/generator/bindings.js';
import { evaluateScene, type DisplayProject, type EvaluatedNode, type Properties, type Vec3 } from '../../modules/display/scene';
import { actionAt, type SpaceEntry, type MemberMotion } from '../../modules/animation/space';
import AnimationFollow from './AnimationFollow.vue';
import AnimationTimelineMenu from './AnimationTimelineMenu.vue';

const props = defineProps<{
  entry: SpaceEntry;
  entries: SpaceEntry[];
  tick: number;
  nodes?: EvaluatedNode[];
  inside: boolean;
  selected: string[];
  picking: boolean;
}>();
const emit = defineEmits<{
  enter: [ids: string[]]; leave: []; source: []; seek: [tick: number]; stop: []; pick: []; committed: [];
}>();
const clip = computed(() => props.entry.clip);
const age = computed(() => props.tick - props.entry.start);
const active = computed(() => age.value >= 0 && age.value < props.entry.life);
const display = computed(() => props.entry.asset.type === 'display' ? props.entry.source as DisplayProject : null);
const action = computed(() => actionAt(clip.value, age.value));
const rows = computed(() => props.nodes ?? (display.value ? evaluateScene(display.value, 0) : []));
const selectedNodes = computed(() => rows.value.filter(n => props.selected.includes(n.id)));
const selection = computed(() => selectedNodes.value[0]);
const names = computed(() => new Map(rows.value.map(n => [n.id, n.index === null ? n.name : `${n.name} · 第 ${n.index + 1} 个`])));
const parents = computed(() => {
  const path: {id:string;name:string}[] = [];
  if (props.selected.length !== 1) return path;
  let parent = selection.value?.parentId;
  while (parent) {
    path.unshift({id:parent,name:names.value.get(parent) ?? parent});
    parent = rows.value.find(row => row.id === parent)?.parentId ?? null;
  }
  return path;
});
const follow = ref<InstanceType<typeof AnimationFollow>>();
const menu = ref<{ x: number; y: number; member: boolean; disabled: boolean; owner: Document }>();
const until = ref(0);
const scope = computed(() => props.selected.length ? `${props.selected.length} 个成员` : '整个实例');
const vectorLabels = {position: '局部位置', rotation: '旋转', scale: '缩放', pivot: '旋转中心'};
const orbitLabels = {radius: '起始半径', radiusZ: '椭圆副半径', endRadius: '结束半径', height: '上升高度', startAngle: '起始角度', endAngle: '结束角度'};

watch(age, () => {
  until.value = age.value;
  menu.value = undefined;
}, { immediate: true });
watch(() => props.selected, () => { until.value = age.value; });
function select(id: string, additive: boolean) {
  const ids = additive ? new Set(props.selected) : new Set<string>();
  if (ids.has(id)) ids.delete(id); else ids.add(id);
  emit('enter', [...ids]);
}
function context(event: MouseEvent) {
  emit('stop');
  menu.value = {x:event.clientX, y:event.clientY, member:true, disabled:!follow.value?.canSwitch, owner:(event.target as Element).ownerDocument};
}
function insert<T extends { tick:number }>(list: T[], row: T) {
  const index = list.findIndex(item => item.tick === row.tick);
  if (index < 0) list.push(row); else list[index] = row;
  list.sort((a,b) => a.tick - b.tick);
}
function member(id: string): MemberMotion {
  return (clip.value.members ??= {})[id] ??= {};
}
function keyPosition(id: string, position: Vec3) {
  if (active.value) insert(member(id).keys ??= [], {tick:age.value, position});
}
function setProperty(values: Partial<Properties>) {
  if (!active.value || until.value < age.value) return;
  for (const id of props.selected) {
    const list = member(id).overrides ??= [];
    const existing = list.find(row => row.tick === age.value && row.until === until.value);
    if (existing) Object.assign(existing.values, values);
    else list.push({ tick:age.value, until:until.value, values:{...values} });
  }
}
function restore() {
  for (const id of props.selected) {
    if (clip.value.members) delete clip.value.members[id];
    if (clip.value.overrides) delete clip.value.overrides[id];
  }
}
function putAction(id:string) {
  if (active.value) insert(clip.value.actions ??= [], {tick:age.value, actionId:id});
}
function toggleOrbit() {
  if (clip.value.orbit) delete clip.value.orbit;
  else clip.value.orbit = { axis:{x:0,y:1,z:0}, radius:2, startAngle:0, endAngle:360, facing:'fixed' };
}
defineExpose({ context, keyPosition, names, parents, follow });
</script>

<template>
  <CollapsibleCard v-if="display" title="展示动作 · 仅当前实例">
    <div class="actions">
      <button v-if="!inside" @click="emit('enter',[])">进入内部</button>
      <button v-else @click="emit('leave')">返回上一级</button>
      <button @click="emit('source')">编辑源素材</button>
    </div>
    <label>初始动作<CustomSelect v-model="clip.actionId"><option value="">初始布局</option><option v-for="a in display.actions" :key="a.id" :value="a.id">{{ a.name }}</option></CustomSelect></label>
    <label v-if="active">此刻切换<CustomSelect :model-value="action.actionId || ''" @update:model-value="putAction"><option value="">初始布局</option><option v-for="a in display.actions" :key="a.id" :value="a.id">{{ a.name }}</option></CustomSelect></label>
    <button v-if="active && action.actionId" @click="putAction(action.actionId)">从此时重播动作</button>
    <div class="actions" v-for="(a,i) in clip.actions" :key="a.tick">
      <button @click="emit('seek', entry.start + a.tick)">{{ entry.start + a.tick }} t · {{ a.actionId ? display.actions.find(d=>d.id===a.actionId)?.name || '动作失效' : '初始布局' }}</button>
      <button @click="clip.actions!.splice(i,1)">移除切换</button>
    </div>
    <template v-if="inside">
      <small class="edit-hint">{{ scope }} · 按住 Shift 多选，右键可原地脱离。按 Esc 返回上一级。</small>
      <div class="members">
        <button v-for="n in rows" :key="n.id" :data-member="n.id" :aria-pressed="selected.includes(n.id)"
          @click="select(n.id,$event.shiftKey)" @contextmenu.prevent="!selected.includes(n.id) && select(n.id,false); context($event)">
          <SharedIcon :name="nodeIcons[n.kind]"/>{{ names.get(n.id) }} {{ clip.members?.[n.id] ? '· 已修改' : '' }}
        </button>
      </div>
      <button v-if="selected.length" @click="restore">恢复所选成员的全部源动作</button>
      <template v-if="selection">
        <template v-if="active">
          <label>修改至 tick<NumericInput integer :min="age" :model-value="until" @update:model-value="until=Number($event)"/></label>
          <small class="edit-hint">从实例出场算起。{{ until === age ? '只改当前时刻' : `修改时间线 ${tick} – ${entry.start + until} t` }}，不改源素材。</small>
          <div class="actions">
            <button @click="setProperty({visible:true})"><SharedIcon name="coo-eye"/>显示所选</button>
            <button @click="setProperty({visible:false})"><SharedIcon name="coo-eye-off"/>隐藏所选</button>
          </div>
          <template v-if="selected.length===1">
            <label v-for="(title,k) in vectorLabels" :key="k">{{ title }}<VectorInput inline :model-value="formatGeneratorVectorValue('Vec3',selection[k])" @update:model-value="setProperty({[k]:parseGeneratorVectorLiteral($event)})"/></label>
            <label v-if="selection.resource">资源 ID<input class="input" :value="selection.resource" @change="setProperty({resource:($event.target as HTMLInputElement).value.trim()})"></label>
            <label>世界位置打帧<VectorInput inline :model-value="formatGeneratorVectorValue('Vec3',selection.worldPosition)" @update:model-value="keyPosition(selection.id,parseGeneratorVectorLiteral($event))"/></label>
            <div v-for="(key,i) in clip.members?.[selection.id]?.keys" :key="key.tick" class="actions">
              <button @click="emit('seek',entry.start+key.tick)">{{ entry.start+key.tick }} t · 世界位置</button>
              <button @click="member(selection.id).keys!.splice(i,1)">移除位置</button>
            </div>
            <div v-for="(row,i) in clip.members?.[selection.id]?.overrides" :key="i" class="actions">
              <button @click="emit('seek',entry.start+row.tick)">{{ entry.start+row.tick }} – {{ entry.start+row.until }} t · {{ Object.keys(row.values).join('、') }}</button>
              <button @click="member(selection.id).overrides!.splice(i,1)">恢复该段</button>
            </div>
          </template>
        </template>
      </template>
    </template>
  </CollapsibleCard>

  <AnimationFollow ref="follow" :entry="entry" :entries="entries" :tick="tick" :scope="scope" :selected="selected"
    :nodes="selectedNodes" :picking="picking" @stop="emit('stop')" @seek="emit('seek',$event)" @pick="emit('pick')" @committed="emit('committed')"/>
  <CollapsibleCard v-if="!selected.length" title="环绕运动">
    <button :aria-pressed="!!clip.orbit" @click="toggleOrbit">{{ clip.orbit?'移除环绕':'添加环绕' }}</button>
    <template v-if="clip.orbit">
      <small class="edit-hint">绕实例位置或路径转动。角度相差 360° 就转一圈；用「实例属性」里的路径起止时间调快慢。</small>
      <label>法线轴<VectorInput inline :model-value="formatGeneratorVectorValue('Vec3',clip.orbit.axis)" @update:model-value="clip.orbit.axis=parseGeneratorVectorLiteral($event)"/></label>
      <label v-for="(title,k) in orbitLabels" :key="k">{{ title }}<NumericInput :model-value="clip.orbit[k]??''" placeholder="默认" @update:model-value="$event==='' ? delete clip.orbit[k] : clip.orbit[k]=Number($event)"/></label>
      <label>朝向<CustomSelect v-model="clip.orbit.facing"><option value="fixed">固定</option><option value="movement">沿运动方向</option><option value="center">面向中心</option></CustomSelect></label>
      <label>速度曲线<CustomSelect :model-value="clip.orbit.handles?'bezier':'linear'" @update:model-value="clip.orbit.handles=$event==='linear'?undefined:[.42,0,.58,1]"><option value="linear">匀速</option><option value="bezier">缓入缓出</option></CustomSelect></label>
    </template>
  </CollapsibleCard>
  <Teleport v-if="menu" :to="menu.owner.body"><AnimationTimelineMenu :menu="menu" @action="menu=undefined;follow?.detach()" @close="menu=undefined"/></Teleport>
</template>

<style scoped>
.members { display:grid; gap:var(--space-1); max-height:12rem; overflow:auto; }
.members button { overflow-wrap:anywhere; }
</style>
