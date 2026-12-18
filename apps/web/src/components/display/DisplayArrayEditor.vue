<script setup lang="ts">
import { computed, ref } from 'vue';
import NumericInput from '../NumericInput.vue';
import VectorInput from '../VectorInput.vue';
import CustomSelect from '../CustomSelect.vue';
import CollapsibleCard from '../CollapsibleCard.vue';
import { formatGeneratorVectorValue, parseGeneratorVectorValue } from '../../modules/generator/parameter-values';
import { normalizePointsBuilderProject } from '../../modules/pointsbuilder/defaults.js';
import { arrayPoints, createArray, staggerOffsets, type DisplayArray, type StaggerOrder } from '../../modules/display/scene';

const props = defineProps<{ array: DisplayArray; duration: number; indices: number[]; active: number | null }>();
const emit = defineEmits<{ pick: [index: number | null, append: boolean]; detach: [index: number]; error: [message: string] }>();
const orders: Record<StaggerOrder, string> = {
  together: '同时', forward: '正序', reverse: '倒序', centerOut: '序号从中间展开', outsideIn: '序号从两端汇合',
  near: '距离由近到远', far: '距离由远到近', random: '随机'
};
const s = computed(() => props.array.stagger);
const circle = computed(() => {
  const children: { kind: string; params: { count: number; r: number } }[] = props.array.builder.state.root.children;
  return children.length === 1 && children[0].kind === 'add_circle' ? children[0].params : null;
});
const points = computed(() => arrayPoints(props.array));
const invalid = computed(() => Object.keys(props.array.overrides).map(Number).filter(i => i >= points.value.length));
const target = ref(1);
const invalidTotal = computed(() => s.value.order !== 'together' && s.value.mode === 'total' && s.value.total < props.duration);
const lastStart = computed(() => {
  if (invalidTotal.value) return 0;
  const indices = (s.value.indices ?? points.value.map((_, i) => i)).filter(i => !props.array.excluded.includes(i));
  return staggerOffsets(points.value, { ...s.value, indices }, props.duration).reduce((a, b) => Math.max(a, b), 0);
});
function confirmChange() {
  const count = Object.keys(props.array.overrides).length;
  return window.confirm(`修改点分布会影响按序号关联的 ${count} 个单独配置、成员动作和外部挂点绑定。越界配置将保留。继续？`);
}
function setCount(value: number) {
  if (circle.value && value !== circle.value.count && confirmChange()) circle.value.count = value;
}
async function importBuilder(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  input.value = '';
  try {
    const data = JSON.parse(await file.text());
    if (!Array.isArray((data.state || data).root?.children)) throw new Error('请选择 PointsBuilder 工程');
    const builder = normalizePointsBuilderProject(data);
    arrayPoints(createArray(builder));
    if (confirmChange()) props.array.builder = builder;
  } catch (reason) { emit('error', String(reason)); }
}
function moveOverride(index: number) {
  const i = target.value - 1;
  if (!points.value[i] || props.array.excluded.includes(i) || props.array.overrides[i]) return emit('error', '请选择尚未单独修改的有效成员');
  props.array.overrides[i] = props.array.overrides[index];
  delete props.array.overrides[index];
}
</script>

<template>
  <CollapsibleCard title="排列 · PointsBuilder">
    <label v-if="circle">点数<NumericInput aria-label="排列点数" :model-value="circle.count" :min="3" integer :step="1" @commit="setCount(Number($event))" /></label>
    <label v-if="circle">半径<NumericInput aria-label="排列半径" v-model="circle.r" :min="0.1" :step="0.1" /></label>
    <label>导入点集<input type="file" accept=".cpb,.json,.cp" @change="importBuilder" /></label>
    <label>成员<NumericInput aria-label="成员序号" :model-value="active === null ? '' : active + 1" :placeholder="`1 – ${points.length}`" integer :min="1" :max="points.length" :step="1" @commit="emit('pick', Number($event) - 1, false)" /></label>
    <div class="row">
      <button @click="emit('pick', null, false)">共享配置</button>
      <button v-if="active !== null" @click="emit('detach', active)">独立出来</button>
    </div>
    <div v-if="invalid.length">
      <label>改派到<NumericInput v-model="target" integer :step="1" :min="1" :max="points.length" /></label>
      <button v-for="i in invalid" :key="i" @click="moveOverride(i)">第 {{ i + 1 }} 个已失效 · 重新指定</button>
    </div>
    <div class="members">
      <button v-for="(_, i) in points" :key="i" :aria-pressed="indices.includes(i)" :disabled="array.excluded.includes(i)" @click="emit('pick', i, $event.shiftKey)">{{ i + 1 }}{{ array.overrides[i] ? ' •' : '' }}</button>
    </div>
  </CollapsibleCard>
  <CollapsibleCard title="错开动作">
    <label>顺序<CustomSelect v-model="s.order" aria-label="播放顺序"><option v-for="(label, order) in orders" :key="order" :value="order">{{ label }}</option></CustomSelect></label>
    <template v-if="s.order !== 'together'">
      <div class="row">
        <button :aria-pressed="!s.indices" @click="delete s.indices">全组</button>
        <button :aria-pressed="!!s.indices" :disabled="!indices.length" @click="s.indices = [...indices]">仅选中 {{ indices.length }} 个</button>
      </div>
      <small v-if="s.indices">错开成员 {{ s.indices.map(i => i + 1).join('、') }}</small>
      <label v-if="s.order === 'random'">种子<NumericInput v-model="s.seed" integer :step="1" /></label>
      <template v-if="s.order === 'near' || s.order === 'far'">距离中心<VectorInput :model-value="formatGeneratorVectorValue('Vec3', s.center)" @update:model-value="s.center = parseGeneratorVectorValue('Vec3', $event)" /></template>
      <label>计时<CustomSelect v-model="s.mode"><option value="interval">开始间隔</option><option value="total">完成总时长</option></CustomSelect></label>
      <label>tick<NumericInput v-model="s[s.mode]" :min="0" :step="1" integer /></label>
      <label>循环相位<input type="checkbox" v-model="s.phase" /></label>
    </template>
    <small v-if="!duration">进入动作模式查看首尾时间</small>
    <strong v-else-if="invalidTotal" role="alert">总时长不能短于动作 {{ duration }} tick</strong>
    <small v-else-if="points.length">首个 0 · 末个 {{ lastStart }} → {{ lastStart + duration }} tick</small>
  </CollapsibleCard>
</template>

<style scoped>
.members { display: flex; flex-wrap: wrap; gap: 4px; max-height: 120px; overflow: auto; }
.members button { min-width: 34px; flex: 1; }
</style>
