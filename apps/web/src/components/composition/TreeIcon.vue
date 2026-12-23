<script setup lang="ts">
import { computed } from 'vue';
import { iconUrl } from '../../modules/controls/icon.ts';

const props = defineProps<{ name: string }>();
const url = computed(() => iconUrl(props.name));
</script>

<template>
  <span class="tree-icon" aria-hidden="true"
    :style="{ '--tree-icon': `url('${url}')` }"></span>
</template>
