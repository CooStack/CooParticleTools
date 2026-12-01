<script setup lang="ts">
import DirectEditorHost from '../components/DirectEditorHost.vue';
import BezierEditor from './bezier/BezierEditor.vue';
</script>

<template>
  <DirectEditorHost
    :component="BezierEditor"
    :styles="[
      'editors/assets/shared/workbench-theme.css',
      'editors/assets/shared/glass-theme.css',
      'editors/assets/shared/custom-select.css'
    ]"
  />
</template>
