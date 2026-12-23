<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import NumericInput from '../NumericInput.vue';
import VectorInput from '../VectorInput.vue';
import CustomSelect from '../CustomSelect.vue';
import CollapsibleCard from '../CollapsibleCard.vue';
import SharedIcon from '../SharedIcon.vue';
import { formatGeneratorVectorValue, parseGeneratorVectorValue } from '../../modules/generator/parameter-values';
import { arrayPoints, staggerOffsets, type DisplayArray, type StaggerOrder } from '../../modules/display/scene';
import { readArrayBuilder, validatedArrayPoints, workspacePointSets, type ArrayBuilder } from '../../modules/display/array-edit';
import { getProjectRepository } from '../../services/repositories/project-repository.js';
import { getElectronShell } from '../../services/shell/bridge.js';

const props = defineProps<{
  array: DisplayArray;
  duration: number;
  indices: number[];
  active: number | null;
  workspaceRoot: string;
  references: { tracks: number[]; targets: number[] };
}>();
const emit = defineEmits<{ pick: [index: number | null, append: boolean]; detach: [index: number]; edit: []; import: [builder: ArrayBuilder]; error: [message: string] }>();
const orders: Record<StaggerOrder, string> = {
  together: '同时', forward: '正序', reverse: '倒序', centerOut: '序号从中间展开', outsideIn: '序号从两端汇合',
  near: '距离由近到远', far: '距离由远到近', random: '随机'
};
const s = computed(() => props.array.stagger);
const points = computed(() => arrayPoints(props.array));
const excluded = computed(() => new Set(props.array.excluded));
const overrides = computed(() => Object.keys(props.array.overrides).map(Number));
const invalidOverrides = computed(() => overrides.value.filter(i => i >= points.value.length));
const invalidIndices = computed(() => [...new Set([...invalidOverrides.value, ...props.array.excluded, ...s.value.indices ?? [], ...props.references.tracks, ...props.references.targets])]
  .filter(i => i >= points.value.length).sort((a, b) => a - b));
const selectedForStagger = computed(() => s.value.indices ?? points.value.map((_, i) => i));
const liveStagger = computed(() => selectedForStagger.value.filter(i => i < points.value.length && !excluded.value.has(i)));
const invalidTotal = computed(() => liveStagger.value.length && s.value.order !== 'together' && s.value.mode === 'total' && s.value.total < props.duration);
const lastStart = computed(() => invalidTotal.value ? 0 : staggerOffsets(points.value, { ...s.value, indices: liveStagger.value }, props.duration).reduce((a, b) => Math.max(a, b), 0));
const activeCount = computed(() => points.value.length - props.array.excluded.filter(i => i < points.value.length).length);
const target = ref(1);
const input = ref<HTMLInputElement>();
const importing = ref(false);
const browse = ref(false);
const importError = ref('');
const key = ref('');
const entries = ref<{ key: string; label: string; name: string; filePath?: string }[]>([]);
const page = ref(0);
const pageSize = 96;
const lastPage = computed(() => Math.max(0, Math.ceil(points.value.length / pageSize) - 1));
const visibleIndices = computed(() => points.value.slice(page.value * pageSize, (page.value + 1) * pageSize).map((_, i) => i + page.value * pageSize));
watch([() => props.active, lastPage], ([active, max]) => {
  page.value = active === null ? Math.min(page.value, max) : Math.min(Math.floor(active / pageSize), max);
});

function accept(value: unknown, name: string) {
  const builder = readArrayBuilder(value, name.replace(/\.[^.]+$/, ''));
  validatedArrayPoints(builder);
  emit('import', builder);
}
async function readFile(event: Event) {
  const source = event.target as HTMLInputElement;
  const file = source.files?.[0];
  source.value = '';
  if (!file) return;
  importing.value = true;
  importError.value = '';
  try { accept(JSON.parse(await file.text()), file.name); }
  catch (reason) { importError.value = `无法导入 ${file.name}：${reason instanceof Error ? reason.message : reason}`; }
  finally { importing.value = false; }
}
async function toggleWorkspace() {
  browse.value = !browse.value;
  if (!browse.value) return;
  importing.value = true;
  importError.value = '';
  entries.value = [];
  key.value = '';
  try {
    if (props.workspaceRoot) {
      const workspace = await getElectronShell().listParticleWorkspace();
      if (!workspace.ok) throw new Error(workspace.message || '无法读取工作区');
      entries.value = workspacePointSets(workspace, props.workspaceRoot).map(file => ({ ...file, key: file.filePath }));
    } else {
      const list: { id: string; name: string; tool: string }[] = await getProjectRepository().list({ tool: 'pointsbuilder' });
      entries.value = list.filter(item => item.tool === 'pointsbuilder').map(item => ({ key: item.id, name: item.name, label: item.name }));
    }
  } catch (reason) { importError.value = `无法列出点集：${reason instanceof Error ? reason.message : reason}`; }
  finally { importing.value = false; }
}
async function openWorkspacePointSet() {
  const selected = entries.value.find(item => item.key === key.value);
  if (!selected) return;
  importing.value = true;
  importError.value = '';
  try {
    if (selected.filePath) {
      const result = await getElectronShell().readTextFile(selected.filePath, { addToRecent: false });
      if (!result.ok) throw new Error(result.message || '无法读取点集');
      accept(JSON.parse(result.text), selected.name);
    } else {
      const project = await getProjectRepository().get('pointsbuilder', selected.key);
      if (!project) throw new Error('点集已移除，请重新选择');
      accept(project, selected.name);
    }
  } catch (reason) { importError.value = `无法打开 ${selected.name}：${reason instanceof Error ? reason.message : reason}`; }
  finally { importing.value = false; }
}
function pickMember(value: number) {
  const i = value - 1;
  if (!Number.isSafeInteger(i) || !points.value[i] || excluded.value.has(i)) return emit('error', '请选择有效且尚未独立的成员序号');
  emit('pick', i, false);
}
function moveOverride(index: number) {
  const i = target.value - 1;
  if (!points.value[i] || excluded.value.has(i) || props.array.overrides[i]) return emit('error', '请选择尚未单独修改的有效成员');
  props.array.overrides[i] = props.array.overrides[index];
  delete props.array.overrides[index];
}
</script>

<template>
  <CollapsibleCard title="排列 · PointsBuilder">
    <div class="row array-actions">
      <button type="button" @click="emit('edit')"><SharedIcon name="coo-pointsbuilder" />编辑点集</button>
      <button type="button" :disabled="importing" @click="input?.click()">从文件导入…</button>
      <button type="button" :disabled="importing" :aria-expanded="browse" @click="toggleWorkspace">{{ workspaceRoot ? '从工作区选择点集' : '从项目库选择点集' }}</button>
      <input ref="input" type="file" accept=".cpb,.json,.cp" aria-label="导入 PointsBuilder 点集" hidden @change="readFile" />
    </div>
    <Transition name="ui-expand" @before-leave="el => el.setAttribute('inert', '')">
    <div v-if="browse" class="row">
      <small v-if="importing" role="status">正在读取点集…</small>
      <template v-else-if="entries.length">
        <CustomSelect v-model="key" aria-label="选择已有点集">
          <option value="">选择点集</option>
          <option v-for="item in entries" :key="item.key" :value="item.key">{{ item.label }}</option>
        </CustomSelect>
        <button type="button" :disabled="!key" @click="openWorkspacePointSet">打开点集副本</button>
      </template>
      <small v-else-if="!importError">这里还没有 PointsBuilder 点集。</small>
    </div>
    </Transition>
    <small v-if="importError" class="array-error" role="alert">{{ importError }}</small>
    <small :title="array.builder.name" class="array-summary">{{ array.builder.name }} · {{ points.length }} 个生成点 · {{ activeCount }} 个成员</small>
    <label v-if="activeCount">成员序号<NumericInput aria-label="成员序号" :model-value="active === null ? '' : active + 1" :placeholder="`1 – ${points.length}`" integer :step="1" @commit="pickMember(Number($event))" /></label>
    <small v-else>暂无可选成员，可编辑点集以添加构造。</small>
    <div class="row">
      <button type="button" :aria-pressed="active === null" @click="emit('pick', null, false)">共享配置</button>
      <button v-if="active !== null" type="button" @click="emit('detach', active)"><SharedIcon name="coo-detach" />独立出来</button>
    </div>
    <small v-if="invalidIndices.length" class="array-error" role="status" :title="invalidIndices.map(i => i + 1).join('、')">
      {{ invalidIndices.length }} 个已配置序号越界（{{ invalidIndices.slice(0, 8).map(i => i + 1).join('、') }}{{ invalidIndices.length > 8 ? '…' : '' }}），扩大点集后会恢复。
    </small>
    <div v-if="invalidOverrides.length && activeCount">
      <label>改派到<NumericInput v-model="target" aria-label="重新指定到成员序号" integer :step="1" :min="1" :max="points.length" /></label>
      <button v-for="i in invalidOverrides" :key="i" type="button" @click="moveOverride(i)">第 {{ i + 1 }} 个已失效 · 重新指定覆盖</button>
    </div>
    <div v-if="visibleIndices.length" class="members" aria-label="排列成员">
      <button v-for="i in visibleIndices" :key="i" type="button" :aria-pressed="indices.includes(i)" :disabled="excluded.has(i)" :title="excluded.has(i) ? '已独立' : array.overrides[i] ? '已单独修改' : undefined" @click="emit('pick', i, $event.shiftKey)">{{ i + 1 }}{{ array.overrides[i] ? ' •' : '' }}</button>
    </div>
    <div v-if="lastPage" class="row">
      <button type="button" :disabled="!page" @click="page--">上一组成员</button>
      <small>{{ page + 1 }} / {{ lastPage + 1 }}</small>
      <button type="button" :disabled="page === lastPage" @click="page++">下一组成员</button>
    </div>
  </CollapsibleCard>
  <CollapsibleCard title="错开动作">
    <label>顺序<CustomSelect v-model="s.order" aria-label="播放顺序"><option v-for="(label, order) in orders" :key="order" :value="order">{{ label }}</option></CustomSelect></label>
    <template v-if="s.order !== 'together'">
      <div class="row">
        <button :aria-pressed="!s.indices" @click="delete s.indices">全组</button>
        <button :aria-pressed="!!s.indices" :disabled="!indices.length" @click="s.indices = [...indices]">仅选中 {{ indices.length }} 个</button>
      </div>
      <small v-if="s.indices">错开 {{ liveStagger.length }} / {{ s.indices.length }} 个指定成员（{{ s.indices.slice(0, 8).map(i => i + 1).join('、') }}{{ s.indices.length > 8 ? '…' : '' }}）</small>
      <label v-if="s.order === 'random'">种子<NumericInput v-model="s.seed" integer :step="1" /></label>
      <template v-if="s.order === 'near' || s.order === 'far'">距离中心<VectorInput :model-value="formatGeneratorVectorValue('Vec3', s.center)" @update:model-value="s.center = parseGeneratorVectorValue('Vec3', $event)" /></template>
      <label>计时<CustomSelect v-model="s.mode"><option value="interval">开始间隔</option><option value="total">完成总时长</option></CustomSelect></label>
      <label>tick<NumericInput v-model="s[s.mode]" :min="0" :step="1" integer /></label>
      <label>循环相位<input type="checkbox" v-model="s.phase" /></label>
    </template>
    <small v-if="!duration">进入动作模式查看首尾时间</small>
    <strong v-else-if="invalidTotal" role="alert">总时长不能短于动作 {{ duration }} tick</strong>
    <small v-else-if="activeCount">首个 0 · 末个 {{ lastStart }} → {{ lastStart + duration }} tick</small>
  </CollapsibleCard>
</template>

<style scoped>
.array-actions button { flex-grow:1; }
.array-summary { overflow-wrap:anywhere; }
.array-error { color:var(--danger-text) !important; }
.members { display:grid; grid-template-columns:repeat(auto-fill,minmax(34px,1fr)); gap:4px; max-height:140px; overflow:auto; }
.members button { min-width:0; }
</style>
