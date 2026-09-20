<template><span ref="host" class="workspace-layout-host"></span></template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { WorkspaceLayout } from '../../public/legacy/assets/shared/js/workspace-layout.js';
import '../../public/legacy/assets/shared/css/workspace-layout.css';

const host = ref(null);
let workspace;
onMounted(() => {
  workspace = new WorkspaceLayout({
    root: host.value.closest('.generator-page'),
    editor: 'generator',
    toolbar: host.value,
    panels: [
      { id: 'objects', title: '对象', selector: '.generator-left .dock-window' },
      { id: 'preview', title: '3D 视口', selector: '.generator-preview .dock-window' },
      { id: 'inspector', title: '编辑区', selector: '.generator-right .dock-window' },
    ],
  });
});
onBeforeUnmount(() => workspace?.destroy());
</script>

<style scoped>
.workspace-layout-host { display: inline-flex; }
</style>
