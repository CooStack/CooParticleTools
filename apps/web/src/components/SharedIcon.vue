<template>
  <span class="shared-icon" :style="{ maskImage: `url(${url})`, WebkitMaskImage: `url(${url})` }" aria-hidden="true"></span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
const props = defineProps({ name: { type: String, required: true } });
const url = computed(() => `${import.meta.env.BASE_URL}editors/assets/shared/icons/lucide/${props.name}.svg`);
</script>

<style scoped>
.shared-icon { display: inline-block; width: 16px; height: 16px; flex: 0 0 16px; background: currentColor; mask: no-repeat center / contain; }
</style>
