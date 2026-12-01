<script setup>
import CustomSelect from './CustomSelect.vue';
import { PARTICLE_SCALE_PIVOTS } from '../modules/generator/render-options.js';

defineProps({ render: { type: Object, required: true } });
</script>

<template>
  <label class="field particle-render-field" title="缩放和旋转共用的贴图锚点">
    <span>渲染锚点</span>
    <CustomSelect v-model="render.scalePivot" class="input" aria-label="渲染锚点">
      <option v-for="pivot in PARTICLE_SCALE_PIVOTS" :key="pivot.id" :value="pivot.id">{{ pivot.label }}</option>
    </CustomSelect>
  </label>
  <label class="field particle-render-field" :title="render.billboardMode === 'face_camera' ? '始终面向相机时不应用运动朝向' : '显式路径姿态优先，否则按实际运动方向对齐'">
    <span>跟随粒子运动朝向</span>
    <input v-model="render.followMotion" class="particle-render-toggle" type="checkbox" />
  </label>
</template>

<style scoped>
.particle-render-field { min-width: 0; }
.particle-render-field > span:first-child { color: var(--text-soft); font-size: 12px; }
.particle-render-toggle { justify-self: start; accent-color: var(--accent); }
</style>
