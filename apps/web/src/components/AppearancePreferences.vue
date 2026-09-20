<template>
  <section class="appearance-preferences" aria-labelledby="appearance-title">
    <h3 id="appearance-title">外观</h3>
    <label class="appearance-row">
      <span>主题</span>
      <select :value="theme" aria-label="主题" @change="setTheme($event.target.value)">
        <optgroup v-for="group in themeGroups" :key="group.name" :label="group.name">
          <option v-for="item in group.items" :key="item.id" :value="item.id">{{ item.label }}</option>
        </optgroup>
      </select>
    </label>
    <template v-if="theme.startsWith('glass-')">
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
  </section>
</template>

<script setup>
import { onBeforeUnmount, ref } from 'vue';
import { groupThemeOptions } from '../modules/theme/options.js';
import { onAppThemeChange, readAppTheme, watchAppTheme, writeAppTheme } from '../modules/theme/app-theme.js';
import { GLASS_SURFACE_LIMITS, onGlassSurfaceChange, readGlassSurface, writeGlassSurface } from '../modules/theme/glass-surface.js';

const themeGroups = groupThemeOptions();
const limits = GLASS_SURFACE_LIMITS;
const theme = ref(readAppTheme());
const glass = ref(readGlassSurface());
const adoptTheme = (value) => { theme.value = value; };
const disposers = [
  watchAppTheme(adoptTheme),
  onAppThemeChange(adoptTheme),
  onGlassSurfaceChange((value) => { glass.value = value; })
];
// Only user input writes preferences; external updates never write them back.
function setTheme(value) { theme.value = writeAppTheme(value); }
function setGlass(value) { glass.value = writeGlassSurface(value); }
onBeforeUnmount(() => disposers.forEach((dispose) => dispose()));
</script>

<style scoped>
.appearance-preferences { display: grid; gap: 14px; padding-bottom: 20px; }
h3 { margin: 0; font-size: 15px; }
.appearance-row { display: grid; grid-template-columns: 120px minmax(0, 1fr); align-items: center; gap: 12px; font-size: 13px; }
.appearance-range { display: grid; grid-template-columns: minmax(0, 1fr) 48px; align-items: center; gap: 12px; }
input { width: 100%; min-width: 0; accent-color: var(--accent); }
output { color: var(--muted); text-align: right; font-variant-numeric: tabular-nums; }
@media (max-width: 420px) {
  .appearance-row { grid-template-columns: 1fr; gap: 6px; }
}
</style>
