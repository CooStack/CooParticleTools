<template>
  <span class="shared-icon" :data-icon="name" :style="{ maskImage: `url(${url})`, WebkitMaskImage: `url(${url})` }" aria-hidden="true"></span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { iconUrl } from '../modules/controls/icon.ts';
const props = defineProps({ name: { type: String, required: true } });
const url = computed(() => iconUrl(props.name));
</script>

<style scoped>
.shared-icon { display: inline-block; width: 16px; height: 16px; flex: none; pointer-events: none; vertical-align: middle; background: currentColor; mask: no-repeat center / contain; }
.project-icon { background: color-mix(in srgb, var(--project-color, var(--muted)) 74%, var(--text)); }
.project-icon[data-icon='coo-animation'] { --project-color: #e46286; }
.project-icon[data-icon='coo-display'] { --project-color: #408de3; }
.project-icon[data-icon='coo-generator'] { --project-color: #a678db; }
.project-icon[data-icon='coo-composition'] { --project-color: #239f82; }
.project-icon[data-icon='coo-pointsbuilder'] { --project-color: #c68b32; }
</style>
