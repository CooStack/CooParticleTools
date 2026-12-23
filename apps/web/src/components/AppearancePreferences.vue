<template>
  <section class="appearance-preferences" aria-labelledby="appearance-title">
    <h3 id="appearance-title">外观</h3>
    <label class="appearance-row">
      <span>主题</span>
      <select :value="theme" aria-label="主题" data-custom-select @change="setTheme($event.target.value)">
        <optgroup v-for="group in themeGroups" :key="group.name" :label="group.name">
          <option v-for="item in group.items" :key="item.id" :value="item.id">{{ item.label }}</option>
        </optgroup>
      </select>
    </label>
    <label class="appearance-row">
      <span>动效程度</span>
      <select ref="motionSelect" :value="motion" aria-label="动效程度" data-custom-select @change="writeMotion($event.target.value)">
        <option value="full">完全动效</option>
        <option value="low">低动效</option>
        <option value="none">无动效</option>
      </select>
    </label>
    <template v-if="isGlassTheme(theme)">
      <label class="appearance-row">
        <span>玻璃模糊度</span>
        <span class="appearance-range">
          <input type="range" :value="glass.blur" :min="limits.blur.min" :max="limits.blur.max" step="1"
            aria-label="玻璃模糊度" @input="setGlass({ blur: $event.target.value })" />
          <output>{{ glass.blur }}px</output>
        </span>
      </label>
      <label class="appearance-row">
        <span>玻璃磨砂度</span>
        <span class="appearance-range">
          <input type="range" :value="glass.frost" :min="limits.frost.min" :max="limits.frost.max" step="1"
            aria-label="玻璃磨砂度" @input="setGlass({ frost: $event.target.value })" />
          <output>{{ glass.frost }}%</output>
        </span>
      </label>
    </template>
    <div class="preview-color-heading">
      <h4>3D 预览</h4>
      <button class="btn secondary small" type="button" :disabled="!colors.background && !colors.grid"
        @click="setPreviewColors(null)">恢复主题默认</button>
    </div>
    <label v-for="{ key, label } in colorFields" :key="key" class="appearance-row">
      <span>{{ label }}</span>
      <span class="appearance-color-control">
        <input type="color" :aria-label="label" :value="colors[key] || defaults[key]"
          @change="setPreviewColors({ [key]: $event.target.value })" />
        <output>{{ (colors[key] || defaults[key]).toUpperCase() }}</output>
      </span>
    </label>
  </section>
</template>

<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { refreshCustomSelect } from '../modules/controls/custom-select.ts';
import { groupThemeOptions, isGlassTheme } from '../modules/theme/options.js';
import { motion, writeMotion } from '../modules/theme/motion.ts';
import { onAppThemeChange, readAppTheme, watchAppTheme, writeAppTheme } from '../modules/theme/app-theme.js';
import { GLASS_SURFACE_LIMITS, onGlassSurfaceChange, readGlassSurface, writeGlassSurface } from '../modules/theme/glass-surface.js';
import { onPreviewColorsChange, readPreviewColors, writePreviewColors } from '../modules/theme/preview-colors.js';

const themeGroups = groupThemeOptions();
const motionSelect = ref(null);
// Cross-window changes update the select property without firing a change event.
watch(motion, () => refreshCustomSelect(motionSelect.value), { flush: 'post' });
const limits = GLASS_SURFACE_LIMITS;
const theme = ref(readAppTheme());
const glass = ref(readGlassSurface());
const colorFields = [
  { key: 'background', label: '预览背景颜色' },
  { key: 'grid', label: '网格颜色' }
];
const colors = ref(readPreviewColors(theme.value));
const defaults = ref({ background: '#0b1017', grid: '#617d9b' });
function readDefaultColors() {
  const style = getComputedStyle(document.body);
  defaults.value = {
    background: style.getPropertyValue('--wb-preview-scene').trim() || '#0b1017',
    grid: style.getPropertyValue('--grid-color').trim() || '#617d9b'
  };
}
function refreshColors() { colors.value = readPreviewColors(theme.value); }
function adoptTheme(value) {
  theme.value = value;
  refreshColors();
  void nextTick(readDefaultColors);
}
const disposers = [
  watchAppTheme(adoptTheme),
  onAppThemeChange(adoptTheme),
  onGlassSurfaceChange((value) => { glass.value = value; }),
  onPreviewColorsChange(refreshColors)
];
// Only user input writes preferences; external updates never write them back.
function setTheme(value) { writeAppTheme(value); }
function setGlass(value) { glass.value = writeGlassSurface(value); }
function setPreviewColors(patch) { colors.value = writePreviewColors(theme.value, patch); }
onMounted(readDefaultColors);
onBeforeUnmount(() => disposers.forEach((dispose) => dispose()));
</script>

<style scoped>
.appearance-preferences { display: grid; gap: 14px; padding-bottom: 20px; }
h3 { margin: 0; font-size: 15px; }
.appearance-row { display: grid; grid-template-columns: 120px minmax(0, 1fr); align-items: center; gap: 12px; font-size: 13px; }
.appearance-range { display: grid; grid-template-columns: minmax(0, 1fr) 48px; align-items: center; gap: 12px; }
input { width: 100%; min-width: 0; accent-color: var(--accent); }
output { color: var(--muted); text-align: right; font-variant-numeric: tabular-nums; }
.preview-color-heading, .appearance-color-control { display: flex; align-items: center; gap: 10px; }
.preview-color-heading { justify-content: space-between; border-top: 1px solid var(--line); padding-top: 10px; }
.preview-color-heading h4 { margin: 0; font-size: 13px; }
.appearance-color-control input {
  flex: 0 0 40px;
  width: 40px;
  height: 30px;
  padding: 2px;
  border: 1px solid var(--line);
  border-radius: var(--radius3);
  background: var(--solid, var(--panel));
  cursor: pointer;
}
.appearance-color-control input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.appearance-color-control output { font-family: var(--font-mono); font-size: 12px; }
@media (max-width: 420px) {
  .appearance-row { grid-template-columns: 1fr; gap: 6px; }
}
</style>
