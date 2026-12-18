<template>
  <div class="path-inspector" @keydown.esc="$emit('cancel')">
    <div class="path-heading"><strong>{{ card.name }} / {{ emitterMotion ? '发射器运动预览' : '粒子路径' }}</strong></div>
    <nav class="path-heading" aria-label="路径属性上下文"><button v-for="tab in [{ id: 'path', label: '路径' }, { id: 'motion', label: '运动' }, { id: 'point', label: '锚点' }, { id: 'presets', label: '预设' }]" :key="tab.id" class="btn small" :class="{ primary: panel === tab.id }" @click="$emit('panel', tab.id)">{{ tab.label }}</button></nav>
    <label class="field path-toggle"><span>{{ emitterMotion ? '启用运动预览' : '启用路径' }}</span><input type="checkbox" :checked="card.path.enabled" @change="requestEnabled($event.target.checked)" /></label>
    <p v-if="!emitterMotion" class="muted">父发射器局部坐标 · 控制粒子，不移动发射源 · 不叠加子发射源偏移</p>
    <p v-if="error" class="path-error" role="alert">{{ error }}</p>
    <p v-for="message in validation" :key="message" class="path-error" role="alert">{{ message }}</p>
    <div v-if="conflicts.length" class="path-confirm" role="alertdialog" aria-label="确认路径互斥">
      <strong>停用以下命令对路径目标粒子的作用？</strong>
      <ul><li v-for="c in conflicts" :key="c.id">{{ c.label }}</li></ul>
      <p>原参数保留，未匹配的粒子不受影响。</p>
      <button class="btn small primary" @click="confirmEnabled">确认启用路径</button>
      <button class="btn small" @click="conflicts = []">取消</button>
    </div>
    <button v-if="!card.path.enabled && card.path.mutedCommandIds.length" class="btn small" @click="change({ mutedCommandIds: [] })">恢复此前停用的命令（{{ card.path.mutedCommandIds.length }}）</button>
    <button v-if="card.path.enabled && unacknowledged.length" class="btn small" @click="requestEnabled(true)">处理新增冲突</button>
    <CollapsibleCard v-if="panel === 'path'" title="路径播放">
      <label v-if="!emitterMotion" class="field"><span>作用粒子</span><CustomSelect class="input" aria-label="路径作用粒子" :model-value="card.path.selector?.type || 'All'" @update:model-value="changeSelector({ type: $event })"><option value="All">所有粒子</option><option value="SignEquals">指定 Sign</option><option v-if="effectiveCard.useGPU" value="CommandMask">指定 commandMask</option></CustomSelect></label>
      <label v-if="card.path.selector?.type === 'SignEquals'" class="field"><span>目标 Sign</span><CustomSelect class="input" aria-label="路径目标 Sign" :model-value="card.path.selector.signRef || ''" @update:model-value="changeSelector({ signRef: $event })"><option value="">请选择 Sign</option><option v-for="sign in project.signs" :key="sign.id" :value="sign.id">{{ sign.name }} = {{ sign.value }}</option><option v-if="card.path.selector.signRef && !project.signs.some(sign => sign.id === card.path.selector.signRef)" :value="card.path.selector.signRef">Sign 已删除</option></CustomSelect></label>
      <div v-if="card.path.selector?.type === 'CommandMask'" class="field" role="group" aria-label="路径 commandMask 类别">
        <span>commandMask 类别</span>
        <p v-if="!project.commandMasks.length" class="muted">暂无命名 commandMask。</p>
        <label v-for="mask in project.commandMasks" :key="mask.id" class="check-row"><input type="checkbox" :checked="card.path.selector.commandMaskRefs?.includes(mask.id)" @change="togglePathMask(mask.id, $event.target.checked)" />{{ mask.name }} = {{ mask.value }}</label>
      </div>
      <label class="field"><span>{{ emitterMotion ? '运动周期 Tick' : '周期 Tick（≤0 沿用粒子寿命）' }}</span><NumericInput :model-value="card.path.playPeriodTicks" :min="emitterMotion ? 1 : undefined" :step="1" @commit="change({ playPeriodTicks: $event })" /></label>
      <GeneratorPathBinding v-if="!emitterMotion" :project="project" :card="card" path="path.playPeriodTicks" label="路径周期" type="Double" :value="card.path.playPeriodTicks" @bind="$emit('bind', $event)" />
      <label class="field"><span>播放</span><CustomSelect class="input" aria-label="路径播放模式" :model-value="card.path.playMode" @update:model-value="change({ playMode: $event })"><option value="ONCE">单次</option><option value="LOOP">循环</option><option value="PING_PONG">往返（周期为一个来回）</option></CustomSelect></label>
      <label class="field"><span>进度</span><CustomSelect class="input" aria-label="路径进度模式" :model-value="card.path.progressMode" @update:model-value="change({ progressMode: $event })"><option value="ARC_LENGTH">近似弧长均匀</option><option value="PARAMETER">参数均匀</option></CustomSelect></label>
      <label v-if="!emitterMotion" class="field"><span>单次终点</span><CustomSelect class="input" :model-value="card.path.endMode" @update:model-value="change({ endMode: $event })"><option value="HOLD">停留（不延长寿命）</option><option value="DISAPPEAR">消失</option></CustomSelect></label>
      <label class="field"><span>段类型</span><CustomSelect class="input" aria-label="路径段类型" :model-value="card.path.segmentType" @update:model-value="change({ segmentType: $event })"><option value="BEZIER">三次 Bezier</option><option value="LINEAR">折线</option></CustomSelect></label>
      <label class="field path-toggle"><span>闭合几何</span><input type="checkbox" :checked="card.path.closed" @change="change({ closed: $event.target.checked })" /></label>
      <button v-if="card.path.segmentType === 'BEZIER'" class="btn small" @click="$emit('commit', linearizeParticlePath(card.path))">转换为 16 点折线近似</button>
      <p v-if="card.path.approximation" class="muted">{{ card.path.approximation }}</p>
      <p v-if="card.path.closed && card.path.progressMode === 'ARC_LENGTH'" class="muted">当前 API 闭合弧长表在末采样点截断；参数均匀可完整经过接缝。</p>
    </CollapsibleCard>
    <template v-if="panel === 'motion'">
      <CollapsibleCard v-if="!emitterMotion" title="环绕与出生偏移">
        <label class="field"><span>出生偏移</span><CustomSelect class="input" :model-value="card.path.offsetMode" @update:model-value="change({ offsetMode: $event })"><option value="NONE">无 · 严格路径</option><option value="BIRTH_POSITION">出生位置 · 固定偏移</option><option value="BIRTH_FRAME">出生帧 · 随横截面旋转</option></CustomSelect></label>
        <label class="field"><span>环绕半径（≤0 关闭显式环绕）</span><NumericInput :model-value="card.path.offsetRadius" :step="0.05" @commit="change({ offsetRadius: $event })" /></label>
        <GeneratorPathBinding :project="project" :card="card" path="path.offsetRadius" label="环绕半径" type="Double" :value="card.path.offsetRadius" @bind="$emit('bind', $event)" />
        <label class="field"><span>初始相位{{ card.bindings?.['path.phaseRadians'] ? ' · 默认值' : '' }}</span><div class="angle-input">
          <CustomSelect :id="`${instanceId}-phase-unit`" v-model="phaseUnit" class="input" aria-label="初始相位单位"><option value="rad">rad</option><option value="deg">deg</option></CustomSelect>
          <NumericInput :model-value="displayAngle(card.path.phaseRadians, phaseUnit)" :step="phaseUnit === 'deg' ? 1 : 0.05" aria-label="初始相位数值" @commit="change({ phaseRadians: storedAngle($event, phaseUnit) })" />
        </div></label>
        <GeneratorPathBinding :project="project" :card="card" path="path.phaseRadians" label="初始相位（rad）" type="Double" :value="card.path.phaseRadians" @bind="$emit('bind', $event)" />
        <label class="field"><span>角速度{{ card.bindings?.['path.angularVelocityRadiansPerTick'] ? ' · 默认值' : '' }}</span><div class="angle-input">
          <CustomSelect :id="`${instanceId}-angular-unit`" v-model="angularUnit" class="input" aria-label="角速度单位"><option value="rad">rad/Tick</option><option value="deg">deg/Tick</option></CustomSelect>
          <NumericInput :model-value="displayAngle(card.path.angularVelocityRadiansPerTick, angularUnit)" :step="angularUnit === 'deg' ? 1 : 0.01" aria-label="角速度数值" @commit="change({ angularVelocityRadiansPerTick: storedAngle($event, angularUnit) })" />
        </div></label>
        <GeneratorPathBinding :project="project" :card="card" path="path.angularVelocityRadiansPerTick" label="角速度（rad/Tick）" type="Double" :value="card.path.angularVelocityRadiansPerTick" @bind="$emit('bind', $event)" />
        <p v-if="card.path.offsetMode !== 'NONE'" class="muted">偏移取每粒子真实出生位置；BIRTH_FRAME 的横向出生偏移另随角速度旋转。</p>
      </CollapsibleCard>
      <CollapsibleCard v-if="!emitterMotion" title="运动朝向" v-model="orientationOpen">
        <label class="field path-toggle"><span>朝向跟随运动（接管粒子姿态）</span><input type="checkbox" :checked="card.path.faceMotion" @change="change({ faceMotion: $event.target.checked })" /></label>
        <label class="field"><span>模型前向轴</span><CustomSelect class="input" :model-value="card.path.forwardAxis" @update:model-value="change({ forwardAxis: $event })"><option v-for="axis in forwardAxes" :key="axis.value" :value="axis.value" :disabled="effectiveCard.useGPU && card.path.faceMotion && axis.value === 'CUSTOM'">{{ axis.label }}</option></CustomSelect></label>
        <label v-if="card.path.forwardAxis === 'CUSTOM'" class="field"><span>自定义前向轴 · 零向量回退 +X</span><VectorInput :model-value="formatGeneratorVectorValue('Vec3', card.path.customForwardAxis)" :step="0.05" @commit="change({ customForwardAxis: parseGeneratorVectorValue('Vec3', $event) })" /></label>
      </CollapsibleCard>
      <CollapsibleCard title="路径旋转与缩放" v-model="bindingOpen">
        <label class="field path-toggle"><span>启用旋转与缩放</span><input type="checkbox" :checked="!!card.path.binding" @change="change({ binding: $event.target.checked ? { rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 } } : null })" /></label>
        <template v-if="card.path.binding">
          <label class="field"><span>旋转 XYZ · 度 · R*S</span><VectorInput :model-value="formatGeneratorVectorValue('Vec3', card.path.binding.rotation)" :step="1" @commit="bindingVector('rotation', $event)" /></label>
          <label class="field"><span>矩阵缩放 XYZ · 正值</span><VectorInput :model-value="formatGeneratorVectorValue('Vec3', card.path.binding.scale)" :step="0.05" @commit="bindingVector('scale', $event)" /></label>
          <p class="muted">API 按矩阵行长度提取缩放；非均匀缩放旋转后，实际轴倍率会变化。绑定不含平移，平移请编辑路径点。</p>
        </template>
      </CollapsibleCard>
    </template>
    <section v-if="panel === 'point'" class="anchor-editor" tabindex="0" aria-label="锚点编辑" @keydown="anchorShortcut">
    <CollapsibleCard :title="`锚点 ${selection.index + 1} / ${card.path.points.length}${selectedIndices.length > 1 ? ` · 已选 ${selectedIndices.length}` : ''}`">
      <template v-if="selectedPoint">
        <nav class="anchor-parts" aria-label="锚点部位">
          <button v-for="part in (card.path.segmentType === 'BEZIER' ? ['position', 'inHandle', 'outHandle'] : ['position'])" :key="part"
            class="btn small" :class="{ primary: selection.part === part }" :aria-pressed="selection.part === part"
            @click="$emit('select', { index: selection.index, part, indices: [selection.index] })">{{ part === 'position' ? '位置' : part === 'inHandle' ? '入手柄' : '出手柄' }}</button>
        </nav>
        <label class="field"><span>{{ emitterMotion ? '相对发射器的锚点 XYZ' : '锚点位置 · 绑定前局部 XYZ' }}</span><VectorInput :model-value="formatGeneratorVectorValue('Vec3', selectedPoint.position)" :step="0.05" @update:model-value="vectorDraft('position', $event)" @commit="vectorCommit('position', $event)" /></label>
        <GeneratorPathBinding v-if="!emitterMotion" :project="project" :card="card" :path="`path.points.${selection.index}.position`" label="锚点位置" type="Vec3" :value="selectedPoint.position" @bind="$emit('bind', $event)" />
        <p v-if="pointBound" class="muted">变量驱动 · 坐标为默认值，视口显示实时值</p>
        <template v-if="card.path.segmentType === 'BEZIER'">
          <label class="field"><span>手柄约束{{ pointBound ? ' · 默认值' : '' }}</span><CustomSelect class="input" aria-label="手柄约束" :model-value="selectedPoint.handleMode" @update:model-value="handleMode"><option value="free">自由</option><option value="aligned">对齐（各自长度）</option><option value="mirrored">镜像（等长）</option></CustomSelect></label>
          <template v-for="part in ['inHandle', 'outHandle']" :key="part">
            <label class="field"><span>{{ part === 'inHandle' ? '入' : '出' }}手柄 · 相对锚点偏移</span><VectorInput :model-value="formatGeneratorVectorValue('Vec3', selectedPoint[part])" :step="0.05" @update:model-value="vectorDraft(part, $event)" @commit="vectorCommit(part, $event)" /></label>
            <GeneratorPathBinding v-if="!emitterMotion" :project="project" :card="card" :path="`path.points.${selection.index}.${part}`" :label="part === 'inHandle' ? '入手柄' : '出手柄'" type="Vec3" :value="selectedPoint[part]" @bind="$emit('bind', $event)" />
          </template>
        </template>
      </template>
    </CollapsibleCard>
    </section>
    <CollapsibleCard v-if="panel === 'presets'" title="路径预设集">
      <div class="path-presets">
        <button v-for="preset in presets" :key="preset.id" class="path-preset" :class="{ selected: candidate?.id === preset.id }" @click="previewPreset(preset)">
          <svg viewBox="0 0 120 64" aria-hidden="true"><polyline :points="thumbnail(preset.path)" fill="none" stroke="currentColor" stroke-width="2" /></svg>
          <span>{{ preset.name }}</span><small>{{ preset.path.closed ? '闭合' : '开放' }}</small>
        </button>
      </div>
      <div v-if="candidate" class="path-confirm">
        <strong>{{ candidate.name }}</strong><p>{{ candidate.description || (candidate.path.closed ? '闭合空间路径' : '开放空间路径') }}</p>
        <button class="btn small primary" @click="applyPreset">替换路径</button><button class="btn small" @click="cancelPreset">取消</button>
        <template v-if="!candidate.builtin"><button class="btn small" @click="renamePreset">重命名</button><button class="btn small danger" @click="deletePreset">删除预设</button></template>
      </div>
      <label class="field"><span>自定义预设名称</span><input v-model="presetName" class="input" type="text" maxlength="80" /></label>
      <button class="btn small" @click="savePreset">保存当前路径</button>
      <div class="path-heading">
        <button class="btn small" @click="exportPresets">导出 JSON</button>
        <button class="btn small" type="button" @click="presetFileInput?.click()">导入 JSON</button>
        <input ref="presetFileInput" class="path-file" type="file" accept=".json,application/json" hidden @change="importPresets" />
      </div>
    </CollapsibleCard>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import NumericInput from './NumericInput.vue';
import VectorInput from './VectorInput.vue';
import CollapsibleCard from './CollapsibleCard.vue';
import GeneratorPathBinding from './GeneratorPathBinding.vue';
import CustomSelect from './CustomSelect.vue';
import { createEmitterMotionPresets, normalizeEmitterPreviewMotion } from '../modules/generator/emitter-preview-motion.js';
import { refreshShellCustomSelects } from '../modules/theme/custom-select.js';
import { parseGeneratorVectorValue, formatGeneratorVectorValue } from '../modules/generator/parameter-values.ts';
import { createPathPresets, importPathPresets, exportPathPresets, buildPathSampler, evaluateParticlePath, pathConflicts, enableParticlePath, movePathPoint, movePathPoints, validateParticlePath, validatePathSelector, pathBackendErrors, linearizeParticlePath } from '../modules/generator/path.js';

const props = defineProps({ project: Object, card: Object, selection: Object, draft: Object, panel: String, addShortcut: String, emitterMotion: Boolean });
const instanceId = useId();
const emit = defineEmits(['commit', 'replace', 'bind', 'draft', 'cancel', 'select', 'preview', 'back', 'panel', 'add-point']);
const conflicts = ref([]);
const candidate = ref(null);
const presetName = ref('我的路径');
const presetFileInput = ref(null);
const error = ref('');
const orientationOpen = ref(false);
const bindingOpen = ref(false);
const phaseUnit = ref('rad');
const angularUnit = ref('rad');
const displayAngle = (value, unit) => unit === 'deg' ? value * 180 / Math.PI : value;
const storedAngle = (value, unit) => typeof value === 'number' && unit === 'deg' ? value * Math.PI / 180 : value;
watch([phaseUnit, angularUnit], async () => { await nextTick(); refreshShellCustomSelects(); });
watch(() => props.card.path.selector?.type, async () => { await nextTick(); refreshShellCustomSelects(); });
const forwardAxes = ['X', 'Y', 'Z'].flatMap((axis) => [
  { value: `MODEL_POSITIVE_${axis}`, label: `+${axis}` }, { value: `MODEL_NEGATIVE_${axis}`, label: `-${axis}` }
]).concat({ value: 'CUSTOM', label: '自定义（CPU 朝向）' });
const effectiveCard = computed(() => props.project.sharedGpuSpace?.enabled && !props.emitterMotion
  ? { ...props.card, useGPU: true }
  : props.card);
const validation = computed(() => [...validateParticlePath(props.card.path), ...validatePathSelector(props.project, props.card.path), ...pathBackendErrors(props.card.path, effectiveCard.value.useGPU)]);
const custom = ref([]);
const presetStorageKey = props.emitterMotion ? 'coo-emitter-motion-presets' : 'coo-emitter-path-presets';
function readPresets(text) {
  const presets = importPathPresets(text);
  return props.emitterMotion ? presets.map(preset => ({ ...preset, path: normalizeEmitterPreviewMotion(preset.path) })) : presets;
}
try {
  const saved = localStorage.getItem(presetStorageKey);
  if (saved) custom.value = readPresets(saved);
} catch { /* Ignore malformed local presets. */ }
const presets = computed(() => [...(props.emitterMotion ? createEmitterMotionPresets() : createPathPresets()), ...custom.value]);
const selectedPoint = computed(() => (props.draft || props.card.path).points[props.selection.index]);
const selectedIndices = computed(() => props.selection.indices || [props.selection.index]);
const pointBound = computed(() => Object.keys(props.card.bindings || {}).some(key => key.startsWith(`path.points.${props.selection.index}.`)));
function anchorShortcut(event) {
  if (event.code !== props.addShortcut || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey
    || event.target.closest('input, textarea, select, [contenteditable=true]') || props.card.path.points.length >= 16) return;
  event.preventDefault(); event.stopPropagation(); emit('add-point');
}
const unacknowledged = computed(() => props.emitterMotion ? [] : pathConflicts(props.project, effectiveCard.value).filter((c) => !props.card.path.mutedCommandIds.includes(c.id)));
function change(patch) { emit('commit', { ...props.card.path, ...patch }); }
function changeSelector(patch) {
  const selector = { type: 'All', signRef: '', commandMaskRefs: [], ...props.card.path.selector, ...patch };
  delete selector.sign;
  const path = { ...props.card.path, selector };
  const errors = validateParticlePath(path);
  error.value = errors.join('；');
  if (errors.length) return;
  emit('commit', path.enabled ? enableParticlePath(props.project, { ...effectiveCard.value, path }) : path);
}
function togglePathMask(id, checked) {
  const refs = props.card.path.selector.commandMaskRefs || [];
  changeSelector({ commandMaskRefs: checked ? [...new Set([...refs, id])] : refs.filter(ref => ref !== id) });
}
function bindingVector(key, value) { change({ binding: { ...props.card.path.binding, [key]: parseGeneratorVectorValue('Vec3', value) } }); }
function requestEnabled(enabled) {
  if (!enabled || props.emitterMotion) { change({ enabled }); return; }
  const errors = validateParticlePath(props.card.path);
  if (errors.length) { error.value = errors.join('\n'); return; }
  confirmEnabled();
}
function confirmEnabled() { emit('commit', enableParticlePath(props.project, effectiveCard.value)); conflicts.value = []; }
function vectorPath(part, value) {
  const path = props.draft || props.card.path;
  const next = parseGeneratorVectorValue('Vec3', value);
  if (part === 'position' && selectedIndices.value.length > 1) {
    const before = path.points[props.selection.index].position;
    return movePathPoints(path, selectedIndices.value, { x: next.x - before.x, y: next.y - before.y, z: next.z - before.z });
  }
  return movePathPoint(path, props.selection.index, part, next);
}
function vectorDraft(part, value) { emit('draft', vectorPath(part, value)); }
function vectorCommit(part, value) { emit('commit', vectorPath(part, value)); }
function handleMode(mode) {
  const path = JSON.parse(JSON.stringify(props.card.path));
  path.points[props.selection.index].handleMode = mode;
  emit('commit', movePathPoint(path, props.selection.index, 'outHandle', path.points[props.selection.index].outHandle));
}
function thumbnail(path) {
  const sampler = buildPathSampler(path);
  const values = Array.from({ length: 81 }, (_, i) => evaluateParticlePath(path, i / 80 * (path.playPeriodTicks > 0 ? path.playPeriodTicks : 40), 40, sampler,
    { position: { x: 0, y: 0.7, z: 0 }, age: 0 }).position);
  const projected = values.map((p) => ({ x: p.x + p.z * 0.45, y: p.y + p.z * 0.3 }));
  const minX = Math.min(...projected.map((p) => p.x)), maxX = Math.max(...projected.map((p) => p.x));
  const minY = Math.min(...projected.map((p) => p.y)), maxY = Math.max(...projected.map((p) => p.y));
  const scale = Math.min(100 / Math.max(1, maxX - minX), 48 / Math.max(1, maxY - minY));
  return projected.map((p) => `${60 + (p.x - (minX + maxX) / 2) * scale},${32 - (p.y - (minY + maxY) / 2) * scale}`).join(' ');
}
function previewPreset(preset) { emit('cancel'); candidate.value = preset; emit('preview', preset.path); }
function cancelPreset() { candidate.value = null; emit('preview', null); }
function applyPreset() {
  emit('replace', { ...JSON.parse(JSON.stringify(candidate.value.path)), enabled: props.emitterMotion || props.card.path.enabled, selector: { ...props.card.path.selector }, mutedCommandIds: props.card.path.mutedCommandIds });
  emit('select', { index: 0, part: 'position' });
  cancelPreset();
}
function persist() {
  try { localStorage.setItem(presetStorageKey, exportPathPresets(custom.value)); error.value = ''; }
  catch (e) { error.value = `预设保存失败：${e.message}`; }
}
function savePreset() {
  const errors = validateParticlePath(props.card.path);
  if (errors.length) { error.value = errors.join('\n'); return; }
  custom.value.push({ id: `custom_${Date.now()}`, name: presetName.value || '我的路径', path: JSON.parse(JSON.stringify(props.card.path)) });
  persist();
}
function renamePreset() { candidate.value.name = presetName.value || candidate.value.name; persist(); }
function deletePreset() { custom.value = custom.value.filter((p) => p.id !== candidate.value.id); cancelPreset(); persist(); }
function exportPresets() {
  const url = URL.createObjectURL(new Blob([exportPathPresets(custom.value)], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = props.emitterMotion ? 'emitter-motion-presets.json' : 'particle-path-presets.json'; a.click(); URL.revokeObjectURL(url);
}
async function importPresets(event) {
  try {
    const file = event.target.files[0];
    if (!file) return;
    if (file.size > 2_000_000) throw new Error('预设文件超过 2 MB');
    custom.value.push(...readPresets(await file.text())); persist();
  } catch (e) { error.value = e.message; }
  event.target.value = '';
}
watch(() => props.card.id, () => { conflicts.value = []; cancelPreset(); emit('cancel'); });
onBeforeUnmount(() => { cancelPreset(); emit('cancel'); });
</script>

<style scoped>
.path-inspector { display: grid; gap: 12px; min-width: 0; }
.path-heading { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; justify-content: space-between; }
nav.path-heading { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; }
.anchor-editor { min-width: 0; }
.anchor-editor:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.field { display: grid; gap: 6px; min-width: 0; }
.angle-input { display: grid; grid-template-columns: minmax(67px, 0.65fr) minmax(0, 1fr); gap: 8px; align-items: center; }
.angle-input > :deep(*) { min-width: 0; }
.anchor-parts { display: flex; gap: 6px; flex-wrap: wrap; }
.muted, small { color: var(--text-soft); font-size: 12px; }
p { margin: 0; line-height: 1.5; }
.path-error { color: var(--danger-text, var(--danger)); white-space: pre-line; }
.path-confirm { border-left: 2px solid var(--accent); padding: 8px; display: grid; gap: 8px; }
.path-presets { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.path-preset { color: var(--text); background: var(--glass-bg, var(--card)); border: 1px solid var(--line); border-radius: min(8px, var(--radius2, 8px)); display: grid; padding: 6px; text-align: left; min-width: 0; cursor: pointer; }
.path-preset.selected { border-color: var(--accent); }
.path-preset svg { width: 100%; height: 64px; color: var(--accent); }
.path-file { display: none; }
</style>
