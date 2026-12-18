<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import CustomSelect from './CustomSelect.vue';
import NumericInput from './NumericInput.vue';
import VectorInput from './VectorInput.vue';
import { assetCatalog, readAsset } from '../modules/animation/assets.js';
import { getElectronShell } from '../services/shell/electron-shell.js';
import { getProjectRepository } from '../services/repositories/project-repository.js';
import { normalizeDisplayProject, type DisplayProject, type Vec3 } from '../modules/display/scene.ts';
import { formatGeneratorVectorValue, parseGeneratorVectorValue } from '../modules/generator/parameter-values.ts';

interface DisplaySettings {
  asset: { path: string; className: string; packageName: string; project: DisplayProject } | null;
  rotation: Vec3;
  scale: Vec3;
  action: string;
  startTick: number;
}
const props = defineProps<{ config: DisplaySettings; root: string }>();
const shell = getElectronShell();
const repo = getProjectRepository();
const items = ref<Awaited<ReturnType<typeof assetCatalog>>>([]);
const message = ref('');
const actions = computed(() => props.config.asset?.project.actions ?? []);
const missing = computed(() => props.config.asset && !items.value.some(item => item.key === props.config.asset?.path));
let revision = 0;

async function choose(path: string) {
  const token = ++revision;
  const config = props.config;
  const item = items.value.find(entry => entry.key === path);
  if (!item) return;
  try {
    const { payload } = await readAsset(item, shell, repo);
    const project = normalizeDisplayProject(payload);
    if (revision !== token || config !== props.config) return;
    if (path !== config.asset?.path) config.action = '';
    config.asset = { path, className: item.record ? project.projectName : item.name,
      packageName: item.packageName ?? project.packageName, project };
    message.value = '';
  } catch (error) {
    if (token === revision) message.value = String(error);
  }
}
async function refresh(reload = false) {
  const token = ++revision;
  try {
    const catalog = await assetCatalog(shell, repo, props.root);
    if (token !== revision) return;
    items.value = catalog.filter(item => item.type === 'display');
    message.value = '';
    if (reload && props.config.asset) await choose(props.config.asset.path);
  } catch (error) {
    if (token === revision) message.value = String(error);
  }
}
watch(() => props.root, () => refresh(), { immediate: true });
onBeforeUnmount(() => { revision++; });
</script>

<template>
  <label class="field"><span>展示素材</span>
    <CustomSelect class="input" :model-value="config.asset?.path || ''" @update:model-value="choose">
      <option value="" disabled>选择展示实体</option>
      <option v-if="missing" :value="config.asset?.path" disabled>{{ config.asset?.className }}（失效）</option>
      <option v-for="item in items" :key="item.key" :value="item.key">{{ item.packageName ? `${item.packageName}.` : '' }}{{ item.name }}</option>
    </CustomSelect>
  </label>
  <button type="button" class="btn small" @click="refresh(true)">刷新列表与素材快照</button>
  <div v-if="message || missing || !items.length" class="compatibility-note" role="status">{{ message || (missing ? '引用失效，保留上次快照。请重新选择素材。' : '请先创建展示素材，然后刷新列表。') }}</div>
  <label class="field"><span>出生动作</span><CustomSelect v-model="config.action" class="input">
    <option value="">初始布局</option>
    <option v-for="action in actions" :key="action.id" :value="action.id">{{ action.name }}</option>
  </CustomSelect></label>
  <label v-if="config.action" class="field"><span>动作起始 Tick</span><NumericInput v-model="config.startTick" integer :min="0" /></label>
  <div class="field"><span>初始旋转 (°)</span><VectorInput :model-value="formatGeneratorVectorValue('Vec3', config.rotation)" @commit="config.rotation = parseGeneratorVectorValue('Vec3', $event)" /></div>
  <div class="field"><span>展示缩放</span><VectorInput :model-value="formatGeneratorVectorValue('Vec3', config.scale)" @commit="config.scale = parseGeneratorVectorValue('Vec3', $event)" /></div>
  <div class="compatibility-note">每个实体按出生速度移动，独立播放动作，寿命结束后回收。粒子路径、碰撞、处理力和死亡事件不作用于展示实体。请以与发射器相同的映射导出素材类。</div>
</template>
