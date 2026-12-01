<template>
  <span class="workspace-layout-controls">
    <span ref="host" class="workspace-layout-host"></span>
    <nav v-if="compact" class="compact-panel-switch" :aria-label="pathMode ? '路径面板' : activeTab === 'death' ? '死亡事件面板' : '发射器面板'">
      <button v-for="panel in compactPanels" :key="panel.id" type="button" class="btn small" :class="{ primary: compactPanel === panel.id }" :aria-pressed="compactPanel === panel.id" @click="showCompactPanel(panel.id)"><SharedIcon :name="panel.icon" />{{ panel.label }}</button>
    </nav>
  </span>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { DockingWorkspace as WorkspaceLayout } from '../modules/workspace/docking-workspace.ts';
import SharedIcon from './SharedIcon.vue';
import '../../public/editors/assets/shared/css/workspace-layout.css';

const host = ref(null);
const props = defineProps({ pathMode: Boolean, pathTitle: String, activeTab: { type: String, default: 'emitters' } });
const emit = defineEmits(['tab']);
let workspace;
let tabSubscription;
let media;
let root;
let tabNavigation = false;
let compactMaximized = false;
const compact = ref(false);
const compactPanel = ref('preview');
const compactPanels = computed(() => [
  { id: props.activeTab === 'death' ? 'left-death' : 'objects', label: props.pathMode ? '路径树' : props.activeTab === 'death' ? '规则树' : '对象', icon: 'waypoints' },
  { id: 'preview', label: '预览', icon: 'circle-dot' },
  { id: props.pathMode ? 'emitter-motion' : 'inspector', label: '配置', icon: 'settings-2' }
]);
function selectPanelTab(id, clicked = false) {
  if (props.pathMode && !clicked) return;
  if (id === 'emitter-motion') {
    if (!props.pathMode) emit('tab', 'paths');
    return;
  }
  if (id === 'inspector' && props.pathMode) {
    if (!compactMaximized) emit('tab', 'emitters');
    return;
  }
  const tab = id?.startsWith('left-') ? id.slice(5) : id === 'objects' && !props.pathMode ? 'emitters' : null;
  if (tab && tab !== props.activeTab) emit('tab', tab);
}
function trackFocusNavigation(event) {
  tabNavigation = event.type === 'keydown' && event.key === 'Tab';
}
function selectClickedPanel(event) {
  // Tab 聚焦后 Dockview 已激活面板，主动点击仍须切换编辑对象。
  const entry = workspace?.entries.find(({ node }) => node.contains(event.target));
  if (entry) selectPanelTab(entry.id, true);
  else if (event.target.closest?.('.dv-tab')) selectPanelTab(workspace?.api?.activePanel?.id, true);
}
function showCompactPanel(id = compactPanel.value) {
  if (!compactPanels.value.some(panel => panel.id === id)) id = compactPanels.value.at(-1).id;
  const panel = workspace?.api?.getPanel(id);
  if (!panel) return;
  compactPanel.value = id;
  panel.api.setActive();
  panel.api.maximize();
  compactMaximized = true;
  workspace.scheduleLayout();
}
function updateCompactMode() {
  compact.value = media.matches;
  if (compact.value && (props.pathMode || props.activeTab === 'death')) {
    compactPanel.value = props.pathMode ? 'emitter-motion' : 'inspector';
  }
  syncActiveTab();
}
function restoreActivePanel() {
  if (compact.value || props.pathMode) syncActiveTab();
}
function syncActiveTab(previousPathMode = props.pathMode, previousTab = props.activeTab) {
  if (!workspace?.api) return;
  if (compactMaximized) {
    workspace.api.exitMaximizedGroup();
    compactMaximized = false;
  }
  workspace.api.getPanel('inspector')?.api.setTitle(props.activeTab === 'death' ? '死亡事件编辑' : '编辑区');
  workspace.api.getPanel('emitter-motion')?.api.setTitle(props.pathTitle || '路径工作区');
  workspace.api.getPanel('left-death')?.api.setTitle('死亡事件');
  if (previousPathMode && !props.pathMode) workspace.api.getPanel('inspector')?.api.setActive();
  if (compact.value) {
    if (props.pathMode && !previousPathMode) showCompactPanel('emitter-motion');
    else if (previousPathMode && !props.pathMode) showCompactPanel('preview');
    else if (previousTab !== props.activeTab && props.activeTab !== 'emitters') showCompactPanel('inspector');
    else showCompactPanel();
    return;
  }
  const panelId = props.pathMode ? 'emitter-motion' : props.activeTab === 'emitters' ? 'objects' : `left-${props.activeTab}`;
  workspace.api.getPanel(panelId)?.api.setActive();
}
onMounted(async () => {
  await nextTick();
  root = host.value?.closest('.generator-page');
  if (!root) return;
  workspace = new WorkspaceLayout({
    root,
    editor: 'generator',
    toolbar: host.value,
    panels: [
      { id: 'objects', title: '对象', selector: '.generator-left .dock-window' },
      { id: 'preview', title: '3D 视口', selector: '.generator-preview .dock-window' },
      { id: 'inspector', title: '编辑区', selector: '.generator-right .dock-window' },
      { id: 'emitter-motion', title: '路径工作区', selector: '.generator-path-window', addToSavedLayout: true },
      ...Array.from(root.querySelectorAll('[data-dock-tab]')).filter(node => node.dataset.dockTab !== 'left-emitters' && !node.dataset.dockTab.startsWith('emitter-')).map(node => ({
        id: node.dataset.dockTab, title: node.dataset.dockTitle,
        selector: `[data-dock-tab="${node.dataset.dockTab}"]`, group: node.dataset.dockGroup || 'inspector'
      })),
    ],
  });
  tabSubscription = workspace.api?.onDidActivePanelChange(panel => {
    // 面板焦点变化不等于用户选择了另一个编辑对象。
    if (!tabNavigation) selectPanelTab(panel?.id);
  });
  root.addEventListener('keydown', trackFocusNavigation, true);
  root.addEventListener('keyup', trackFocusNavigation, true);
  root.addEventListener('pointerdown', trackFocusNavigation, true);
  root.addEventListener('click', selectClickedPanel);
  workspace.button?.addEventListener('click', restoreActivePanel);
  window.addEventListener('blur', trackFocusNavigation);
  media = window.matchMedia('(max-width: 760px)');
  media.addEventListener('change', updateCompactMode);
  updateCompactMode();
});
watch(() => props.pathTitle, (title) => workspace?.api?.getPanel('emitter-motion')?.api.setTitle(title));
watch(() => [props.pathMode, props.activeTab], async (_, previous) => {
  await nextTick();
  syncActiveTab(...previous);
  workspace?.scheduleLayout();
});
onBeforeUnmount(() => {
  root?.removeEventListener('keydown', trackFocusNavigation, true);
  root?.removeEventListener('keyup', trackFocusNavigation, true);
  root?.removeEventListener('pointerdown', trackFocusNavigation, true);
  root?.removeEventListener('click', selectClickedPanel);
  window.removeEventListener('blur', trackFocusNavigation);
  media?.removeEventListener('change', updateCompactMode);
  workspace?.button?.removeEventListener('click', restoreActivePanel);
  tabSubscription?.dispose();
  workspace?.destroy();
});
</script>

<style scoped>
.workspace-layout-host { display: inline-flex; }
.workspace-layout-controls, .compact-panel-switch { display: inline-flex; align-items: center; flex-wrap: wrap; gap: var(--control-gap, 8px); }
.compact-panel-switch .btn { display: inline-flex; align-items: center; gap: 4px; }
</style>
