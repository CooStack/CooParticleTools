<template>
  <div class="particle-project-tree">
    <div v-if="rows.length" role="tree" aria-label="模块和包" aria-multiselectable="true" :aria-owns="rootItemIds" @focusout="leaveTree">
      <template v-for="(row, index) in rows" :key="row.key">
        <div :id="itemId(index)" :ref="(element) => setRowElement(row.key, element)"
          role="treeitem" class="project-tree-row"
          :class="[`kind-${row.kind}`, { selected: selectedKeys.has(row.key), 'open-file': row.key === activeKey, 'drop-target': dropKey === row.key }]"
          :style="{ '--tree-depth': row.depth }"
          :data-project-type="row.projectType"
          :aria-description="row.projectLabel"
          :title="row.filePath ? `${row.projectLabel} · ${row.filePath}` : row.error || row.packageName || row.label"
          :tabindex="tabKey === row.key ? 0 : -1"
          :aria-level="row.depth + 1" :aria-posinset="row.position" :aria-setsize="row.setSize"
          :aria-expanded="row.expandable ? row.expanded : undefined"
          :aria-owns="row.expanded ? groupId(index) : undefined"
          :aria-selected="row.error ? undefined : selectedKeys.has(row.key)"
          :aria-current="row.key === activeKey ? 'page' : undefined"
          :aria-disabled="row.error ? true : undefined"
          :draggable="!!row.filePath && !moveDisabled"
          @dragstart="startDrag($event, row)" @dragend="clearDrag"
          @dragover="dragOver($event, row)" @dragleave="leaveDrop($event, row)" @drop="dropProject($event, row)"
          @focus="focusedKey = row.key"
          @click="focusRow(row); activate(row, $event)"
          @contextmenu="requestMenu($event, row)"
          @keydown="handleKeys($event, row)">
          <span class="tree-guides" aria-hidden="true" />
          <span class="tree-disclosure" aria-hidden="true">
            <SharedIcon v-if="row.expandable" name="chevron-right" />
          </span>
          <SharedIcon class="tree-kind-icon" :name="row.icon || (row.expanded ? 'folder-open' : 'folder')" />
          <span class="tree-label">{{ row.label }}</span>
          <small v-if="row.error">目录不可用</small>
        </div>
        <div v-if="row.expanded" :id="groupId(index)" role="group" :aria-owns="childItemIds.get(row.key)" />
      </template>
    </div>
    <slot v-else name="empty" />
  </div>
</template>

<script setup>
import { computed, nextTick, ref, useId, watch } from 'vue';
import SharedIcon from './SharedIcon.vue';
import {
  buildParticleProjectTree, findParticleProjectTreePath, flattenParticleProjectTree, particleProjectPathKey
} from '../modules/projects/particle-project-tree.js';

const props = defineProps({
  modules: { type: Array, required: true },
  activePath: { type: String, default: '' },
  workspaceRoot: { type: String, default: '' },
  moveDisabled: Boolean,
  revealPackage: { type: Object, default: null },
  revealFile: { type: Object, default: null }
});
const emit = defineEmits(['open', 'context', 'action', 'move', 'select-files']);

const roots = computed(() => buildParticleProjectTree(props.modules));
const activePathKey = computed(() => particleProjectPathKey(props.activePath));
const activeTreePath = computed(() => activePathKey.value
  ? findParticleProjectTreePath(roots.value, (row) => particleProjectPathKey(row.filePath) === activePathKey.value)
  : []);
const activeKey = computed(() => activeTreePath.value.at(-1)?.key);
const overrides = ref(new Map());
const rows = computed(() => flattenParticleProjectTree(roots.value, overrides.value));
const treeId = useId();
const itemId = (index) => `${treeId}-row-${index}`;
const groupId = (index) => `${treeId}-children-${index}`;
const childItemIds = computed(() => {
  const groups = new Map();
  rows.value.forEach((row, index) => {
    if (!groups.has(row.parentKey)) groups.set(row.parentKey, []);
    groups.get(row.parentKey).push(itemId(index));
  });
  return new Map([...groups].map(([key, ids]) => [key, ids.join(' ')]));
});
const rootItemIds = computed(() => childItemIds.value.get(''));
const focusedKey = ref('');
const selectedKeys = ref(new Set());
let anchorKey = '';
let openingKey = '';
const selectedFiles = computed(() => rows.value.filter(row => row.filePath && selectedKeys.value.has(row.key)));
watch(selectedFiles, files => emit('select-files', files.map(row => row.filePath)), { immediate: true });
const dropKey = ref('');
let draggedRows = [];

function selectOnly(row) {
  anchorKey = row?.key || '';
  selectedKeys.value = new Set(row ? [row.key] : []);
}

function actionRows(row) {
  if (!selectedKeys.value.has(row.key)) selectOnly(row);
  return row.filePath ? selectedFiles.value : [row];
}

function clearDrag() {
  draggedRows = [];
  dropKey.value = '';
}

function startDrag(event, row) {
  if (!row.filePath || props.moveDisabled) return event.preventDefault();
  draggedRows = actionRows(row);
  const asset = draggedRows.length === 1 && ['generator', 'composition', 'display'].includes(row.projectType);
  event.dataTransfer.effectAllowed = asset ? 'copyMove' : 'move';
  if(asset)event.dataTransfer.setData('application/x-coo-animation-asset',row.filePath);
  event.dataTransfer.setData('application/x-coo-project', row.key);
}

function canDrop(row) {
  const to = row.createTarget;
  return !props.moveDisabled && to && draggedRows.some(({ packageTarget: from }) =>
    from.modulePath !== to.modulePath || from.packageName !== to.packageName);
}

function dragOver(event, row) {
  if (!canDrop(row)) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  dropKey.value = row.key;
}

function leaveDrop(event, row) {
  if (dropKey.value === row.key && !event.currentTarget.contains(event.relatedTarget)) dropKey.value = '';
}

function dropProject(event, row) {
  if (canDrop(row)) {
    event.preventDefault();
    emit('move', { rows: draggedRows, destination: row });
  }
  clearDrag();
}
const tabKey = computed(() => {
  const currentRows = rows.value;
  if (currentRows.some(({ key }) => key === focusedKey.value)) return focusedKey.value;
  return (currentRows.find(({ key }) => selectedKeys.value.has(key)) || currentRows[0])?.key;
});
const rowElements = new Map();

let previousRoot;
let revealedFile = '';
let revealedPackage = null;
let revealedRequest = null;
watch(() => [props.workspaceRoot, props.activePath, props.revealPackage, props.revealFile, roots.value], () => {
  if (previousRoot !== props.workspaceRoot) {
    previousRoot = props.workspaceRoot;
    clearDrag();
    revealedFile = '';
    revealedPackage = null;
    revealedRequest = null;
    overrides.value.clear();
    focusedKey.value = '';
    openingKey = '';
    selectOnly(null);
  }
  if (!activePathKey.value) revealedFile = '';
  else if (revealedFile !== activePathKey.value && activeTreePath.value.length) {
    if (openingKey !== activeKey.value) reveal(activeTreePath.value);
    openingKey = '';
    revealedFile = activePathKey.value;
  }
  const request = props.revealPackage;
  if (!request) revealedPackage = null;
  else if (revealedPackage !== request) {
    const path = findParticleProjectTreePath(roots.value, ({ createTarget, newPackageTarget }) => {
      const target = createTarget || newPackageTarget;
      return target?.modulePath === request.modulePath && target.packageName === request.packageName;
    });
    if (path.length) {
      reveal(path, request.focus);
      revealedPackage = request;
      overrides.value.set(path.at(-1).key, true);
    }
  }
  const fileRequest = props.revealFile;
  if (fileRequest && revealedRequest !== fileRequest) {
    const path = findParticleProjectTreePath(roots.value, (row) =>
      particleProjectPathKey(row.filePath) === particleProjectPathKey(fileRequest.filePath));
    if (path.length) {
      revealedRequest = fileRequest;
      reveal(path, true);
      if (fileRequest.filePaths) {
        const keys = new Set(fileRequest.filePaths.map(particleProjectPathKey));
        selectedKeys.value = new Set(rows.value.filter(row => row.filePath && keys.has(particleProjectPathKey(row.filePath))).map(row => row.key));
      }
    }
  }
}, { immediate: true });

watch(rows, visible => {
  const keys = new Set(visible.map(row => row.key));
  for (const key of selectedKeys.value) if (!keys.has(key)) selectedKeys.value.delete(key);
  if (!keys.has(anchorKey)) anchorKey = '';
});

function setRowElement(key, element) {
  if (element) rowElements.set(key, element);
  else rowElements.delete(key);
}

function reveal(path, focus = false) {
  for (const row of path.slice(0, -1)) overrides.value.set(row.key, true);
  const row = path.at(-1);
  selectOnly(row);
  nextTick(() => {
    if (focus) focusRow(row);
    rowElements.get(row.key)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
}

function focusRow(row) {
  if (!row) return;
  focusedKey.value = row.key;
  rowElements.get(row.key)?.focus();
}

function leaveTree(event) {
  if (!event.currentTarget.contains(event.relatedTarget)) focusedKey.value = '';
}

function activate(row, event) {
  if (row.error) return;
  const toggle = event.ctrlKey || event.metaKey;
  if (row.filePath && (event.shiftKey || toggle)) {
    const files = rows.value.filter(item => item.filePath);
    const selected = new Set(toggle ? selectedFiles.value.map(item => item.key) : []);
    const start = files.findIndex(item => item.key === anchorKey);
    if (event.shiftKey && start !== -1) {
      const end = files.findIndex(item => item.key === row.key);
      for (const item of files.slice(Math.min(start, end), Math.max(start, end) + 1)) selected.add(item.key);
    } else {
      anchorKey = row.key;
      if (!event.shiftKey && selected.has(row.key)) selected.delete(row.key);
      else selected.add(row.key);
    }
    selectedKeys.value = selected;
    return;
  }
  selectOnly(row);
  if (row.filePath) {
    openingKey = row.key !== activeKey.value ? row.key : '';
    emit('open', row.filePath);
  }
  else if (row.expandable) overrides.value.set(row.key, !row.expanded);
}

function requestMenu(event, row) {
  if (!(row.createTarget || row.packageTarget || row.newPackageTarget)) return;
  event.preventDefault();
  focusRow(row);
  emit('context', { event, row, rows: actionRows(row) });
}

function handleKeys(event, row) {
  if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
    requestMenu(event, row);
    return;
  }
  const shortcut = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey;
  const plain = !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
  const key = event.key.toLowerCase();
  let action;
  if (shortcut && key === 'v' && (row.createTarget || row.packageTarget)) action = 'paste';
  else if (shortcut && key === 'c' && (row.filePath || row.createTarget)) action = 'copy';
  else if (plain && key === 'delete' && (row.filePath || row.createTarget)) action = 'delete';
  else if (plain && row.filePath && key === 'f2') action = 'rename';
  if (action) {
    event.preventDefault();
    if (!event.repeat) {
      // Removing the focused file with Ctrl must not add it back on Delete.
      const selection = action === 'delete' && row.filePath && row.key === anchorKey && !selectedKeys.value.has(row.key)
        ? selectedFiles.value : actionRows(row);
      if (selection.length && (selection.length === 1 || action === 'delete')) {
        emit('action', { action, row: selection[0], rows: selection });
      }
    }
    return;
  }

  const currentRows = rows.value;
  const index = currentRows.indexOf(row);
  switch (event.key) {
    case 'Enter':
    case ' ':
      activate(row, event);
      break;
    case 'ArrowDown':
      focusRow(currentRows[index + 1]);
      break;
    case 'ArrowUp':
      focusRow(currentRows[index - 1]);
      break;
    case 'ArrowRight':
      if (row.expanded) focusRow(currentRows[index + 1]);
      else if (row.expandable) overrides.value.set(row.key, true);
      break;
    case 'ArrowLeft':
      if (row.expanded) overrides.value.set(row.key, false);
      else focusRow(currentRows.find(({ key }) => key === row.parentKey));
      break;
    case 'Home':
      focusRow(currentRows[0]);
      break;
    case 'End':
      focusRow(currentRows.at(-1));
      break;
    default:
      return;
  }
  event.preventDefault();
}
</script>

<style scoped>
.particle-project-tree {
  --tree-indent: 16px;
  flex: 1;
  min-height: 0;
  min-width: 0;
  overflow: auto;
  padding-block: 3px;
}
.particle-project-tree [role='tree'] {
  width: max-content;
  min-width: 100%;
}
.project-tree-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 4px;
  width: 100%;
  height: 25px;
  padding: 0 8px 0 calc(8px + var(--tree-depth) * var(--tree-indent));
  background: transparent;
  color: var(--text);
  cursor: pointer;
  user-select: none;
  font-size: 13px;
  letter-spacing: 0;
}
.project-tree-row:hover { background: var(--hover-veil); }
.project-tree-row.selected { background: color-mix(in srgb, var(--accent) 19%, transparent); }
.project-tree-row.drop-target { background: color-mix(in srgb, var(--accent) 24%, transparent); outline: 1px solid var(--accent); outline-offset: -1px; }
.project-tree-row:focus-visible { outline: 1px solid var(--accent); outline-offset: -1px; }
.project-tree-row[aria-disabled='true'] { color: var(--muted); cursor: default; }
.tree-guides {
  position: absolute;
  inset: 0 auto 0 14px;
  width: calc(var(--tree-depth) * var(--tree-indent));
  pointer-events: none;
  background: repeating-linear-gradient(to right, var(--line2) 0 1px, transparent 1px var(--tree-indent));
}
.tree-disclosure { display: grid; place-items: center; flex: 0 0 13px; width: 13px; color: var(--muted); }
.tree-disclosure .shared-icon { width: 12px; height: 12px; }
.project-tree-row[aria-expanded='true'] .tree-disclosure .shared-icon { transform: rotate(90deg); }
.tree-kind-icon.shared-icon { flex-basis: 14px; width: 14px; height: 14px; color: var(--muted); }
.kind-module .tree-kind-icon, .kind-source .tree-kind-icon { color: var(--accent); }
[data-project-type='generator'] { --file-icon: #a678db; }
[data-project-type='composition'] { --file-icon: #239f82; }
[data-project-type='pointsbuilder'] { --file-icon: #c68b32; }
.kind-file .tree-kind-icon { color: color-mix(in srgb, var(--file-icon, var(--muted)) 76%, var(--text)); }
.kind-module .tree-label { font-weight: 600; }
.tree-label { white-space: nowrap; }
.project-tree-row small { flex: none; margin-inline-start: auto; color: var(--muted); white-space: nowrap; }
</style>
