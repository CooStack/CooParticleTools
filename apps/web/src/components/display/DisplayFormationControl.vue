<script setup lang="ts">
import { computed } from 'vue';
import type { DisplayNode } from '../../modules/display/scene';
import { displayFormationControl } from '../../modules/display/tree';

const props = defineProps<{ nodes: DisplayNode[]; activeId: string }>();
const emit = defineEmits<{ enter: [id: string]; shared: [id: string] }>();
const control = computed(() => displayFormationControl(props.nodes, props.activeId));
const isController = computed(() => control.value?.group?.id === props.activeId);
</script>

<template>
  <div v-if="control" class="row">
    <button type="button" :title="control.source.name"
      @click="isController ? emit('shared', control.source.id) : emit('enter', control.source.id)">
      {{ isController ? '返回排列共享配置' : '编辑排列整体' }}
    </button>
    <small v-if="isController">整体共用轴心；本组的变换和动作不受该排列的成员错开影响。</small>
  </div>
</template>
