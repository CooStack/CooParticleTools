<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{ name: string }>();
const url = computed(() => `${import.meta.env.BASE_URL}editors/assets/shared/icons/lucide/${props.name}.svg`);
</script>

<template>
  <span class="tree-icon" aria-hidden="true"
    :style="{ '--tree-icon': `url('${url}')` }"></span>
</template>
