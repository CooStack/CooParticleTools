<template>
  <nav ref="host" v-show="compact && editorVisible" class="compact-panel-switch" aria-label="工作台面板">
    <button v-for="panel in compactPanels" :key="panel.id" type="button" class="btn small"
      :class="{ primary: compactPanel === panel.id }" :aria-pressed="compactPanel === panel.id"
      @click="showCompactPanel(panel.id)"><SharedIcon :name="panel.icon" />{{ panel.label }}</button>
  </nav>
</template>

<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { DockingWorkspace } from '../modules/workspace/docking-workspace.ts';
import SharedIcon from './SharedIcon.vue';
import '../../public/editors/assets/shared/css/workspace-layout.css';

const props = defineProps({ editorVisible: Boolean, inspectorTitle: String });
const host = ref(null);
const compact = ref(false);
const compactPanel = ref('objects');
const compactPanels = [
  { id: 'objects', title: '浏览', label: '浏览', icon: 'panels-top-left', selector: '.generator-left .dock-window' },
  { id: 'preview', title: '3D 视口', label: '预览', icon: 'circle-dot', selector: '.generator-preview .dock-window' },
  { id: 'inspector', title: '发射器检查器', label: '检查器', icon: 'settings-2', selector: '.generator-right .dock-window' }
];
let workspace;
let resize;

function showCompactPanel(id) {
  const panel = workspace?.api?.getPanel(id);
  if (!panel || !compact.value) return;
  compactPanel.value = id;
  panel.api.setActive();
  panel.api.maximize();
  workspace.scheduleLayout();
}

function syncTitles() {
  for (const { id, title } of compactPanels) {
    workspace?.api?.getPanel(id)?.api.setTitle(id === 'inspector' ? props.inspectorTitle : title);
  }
}

function requestReset() {
  if (!workspace?.requestReset()) return;
  syncTitles();
  showCompactPanel(compactPanel.value);
}
defineExpose({ requestReset, inspect: () => showCompactPanel('inspector') });

onMounted(async () => {
  await nextTick();
  const root = host.value?.closest('.generator-page');
  if (!root) return;
  workspace = new DockingWorkspace({
    root,
    editor: 'generator',
    panels: compactPanels,
    defaultLayout(api, dock) {
      const width = dock.clientWidth || root.clientWidth;
      const objectsWidth = Math.min(248, Math.round(width * 0.23));
      const inspectorWidth = Math.min(456, Math.round(width * 0.38));
      api.addPanel({ ...compactPanels[1], component: 'preview' });
      api.addPanel({ ...compactPanels[0], component: 'objects', position: { referencePanel: 'preview', direction: 'left' }, initialWidth: objectsWidth });
      api.addPanel({ ...compactPanels[2], component: 'inspector', position: { referencePanel: 'preview', direction: 'right' }, initialWidth: inspectorWidth });
      api.getPanel('objects').api.setSize({ width: objectsWidth });
      api.getPanel('inspector').api.setSize({ width: inspectorWidth });
    },
  });
  syncTitles();
  function updateCompactMode() {
    const narrow = root.clientWidth < 920;
    if (narrow === compact.value) return;
    compact.value = narrow;
    if (narrow) showCompactPanel(compactPanel.value);
    else workspace.api?.exitMaximizedGroup();
  }
  resize = new ResizeObserver(updateCompactMode);
  resize.observe(root);
  updateCompactMode();
});

watch(() => props.inspectorTitle, syncTitles);
onBeforeUnmount(() => {
  resize?.disconnect();
  workspace?.destroy();
});
</script>

<style scoped>
.compact-panel-switch {
  display: flex;
  flex: 1 0 100%;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--control-gap, 8px);
}
.compact-panel-switch .btn { display: inline-flex; align-items: center; gap: 4px; }
</style>
