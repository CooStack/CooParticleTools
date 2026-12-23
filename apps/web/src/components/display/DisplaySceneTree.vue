<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import CustomSelect from '../CustomSelect.vue';
import TreeIcon from '../composition/TreeIcon.vue';
import { nodeIcons } from './icons';
import { treeRowFold } from '../../modules/workspace/tree-row-fold.ts';
import type { DisplayProject, NodeKind } from '../../modules/display/scene';
import { canEditDisplayMember, displayAffectedCount, displayGroupProblem, displayKinds, displayMoveProblem,
  displayTreeRoot, isDisplayMember, selectedDisplayRoots, type buildDisplayTree, type DisplayPlacement,
  type DisplayTreeRow } from '../../modules/display/tree';

type SelectionAction = 'group' | 'duplicate' | 'remove' | 'show' | 'hide';
const props = defineProps<{
  project: DisplayProject; tree: ReturnType<typeof buildDisplayTree>; selection: string[]; evaluated: boolean;
}>();
const emit = defineEmits<{
  select: [ids: string[]]; add: [kind: NodeKind, parent: string | null];
  rename: [id: string, name: string]; move: [ids: string[], placement: DisplayPlacement];
  apply: [kind: SelectionAction, ids: string[]];
}>();
const root = ref<HTMLElement>();
const rootPick = ref<HTMLButtonElement>();
const stack = ref<HTMLElement>();
const popover = ref<HTMLElement>();
const folded = ref(new Map<string, boolean>());
const editing = ref('');
const editText = ref('');
const moveIds = ref<string[]>([]);
const moveParent = ref('');
const movePick = ref<InstanceType<typeof CustomSelect>>();
const dragged = ref<string[]>([]);
const drop = ref<{ id: string; edge: 'before' | 'inside' | 'after'; placement: DisplayPlacement }>();
const invalidDrop = ref('');
let anchor = '';
let menuAnchor: HTMLElement | undefined;
const menu = ref<{ type: 'add' | 'edit'; target: string; ids: string[] }>();
const active = computed(() => props.tree.rows.get(props.selection.at(-1) ?? ''));
const affected = computed(() => displayAffectedCount(props.tree, props.selection));
const structural = (ids: string[]) => ids.length > 0 && !ids.some(isDisplayMember);
const roots = (ids: string[]) => selectedDisplayRoots(props.project.nodes, ids);
const groupProblem = (ids: string[]) => structural(ids) ? displayGroupProblem(roots(ids)) : '请选择同级场景节点';
const hasChildren = (id: string) => !!props.tree.branches.get(id)?.length;
const isFolded = (row: DisplayTreeRow) => folded.value.get(row.id) ?? !!row.node.array;
const defaultParent = computed(() => props.selection.length === 1 && active.value && !isDisplayMember(active.value.id) ? active.value.id : '');
const pathOf = (id: string) => props.tree.rows.get(id)?.path ?? '场景根';
const visibleRows = computed(() => {
  const result: { row: DisplayTreeRow; depth: number }[] = [];
  function visit(parent: string, depth: number) {
    for (const id of props.tree.branches.get(parent) ?? []) {
      const row = props.tree.rows.get(id)!;
      result.push({ row, depth });
      if (!isFolded(row)) visit(id, depth + 1);
    }
  }
  visit(displayTreeRoot, 1);
  return result;
});
const destinations = computed(() => {
  const moving = roots(moveIds.value);
  return [displayTreeRoot, ...Array.from(props.tree.rows.keys()).filter(id => !isDisplayMember(id))]
    .filter(id => !moving.every(node => node.parentId === (id || null))
      && !displayMoveProblem(props.project, moving, { parentId: id || null }));
});

watch(active, (row, previous) => {
  if (!row || row.id === previous?.id && row.parent === previous.parent) return;
  for (let parent = row.parent; parent; parent = props.tree.rows.get(parent)?.parent ?? '') folded.value.set(parent, false);
});

function focusRow(id: string) {
  if (!id) rootPick.value?.focus();
  else Array.from(stack.value?.querySelectorAll<HTMLButtonElement>('.display-tree-pick') ?? [])
    .find(button => button.dataset.id === id)?.focus();
}
function pick(id: string, event?: MouseEvent | KeyboardEvent) {
  if (!id) {
    anchor = '';
    emit('select', []);
    return;
  }
  const append = event?.ctrlKey || event?.metaKey;
  if (event?.shiftKey) {
    const visible = visibleRows.value.map(item => item.row.id);
    const start = visible.indexOf(anchor || props.selection.at(-1) || '');
    const end = visible.indexOf(id);
    if (start !== -1 && end !== -1) {
      const range = visible.slice(Math.min(start, end), Math.max(start, end) + 1).filter(value => value !== id);
      emit('select', append ? [...new Set([...props.selection.filter(value => value !== id), ...range]), id] : [...range, id]);
      return;
    }
  }
  anchor = id;
  if (!append) emit('select', [id]);
  else if (props.selection.includes(id)) emit('select', props.selection.filter(value => value !== id));
  else emit('select', [...props.selection, id]);
}

function actionIds(id: string) {
  return props.selection.includes(id) ? [...props.selection] : [id];
}
function toggleFold(row: DisplayTreeRow) {
  folded.value.set(row.id, !isFolded(row));
}
function closeMenu(restoreFocus = false) {
  if (popover.value?.matches(':popover-open')) popover.value.hidePopover();
  if (restoreFocus) menuAnchor?.focus();
}
async function openMenu(event: MouseEvent | KeyboardEvent, type: 'add' | 'edit', id: string) {
  closeMenu();
  const trigger = event.currentTarget;
  if (!(trigger instanceof HTMLElement)) return;
  if (type === 'edit' && !props.selection.includes(id)) pick(id);
  menu.value = { type, target: id, ids: actionIds(id) };
  menuAnchor = trigger.classList.contains('display-tree-row')
    ? trigger.querySelector<HTMLElement>('.display-tree-pick') ?? trigger : trigger;
  await nextTick();
  const element = popover.value;
  if (!element?.isConnected) return;
  element.showPopover();
  const rect = menuAnchor.getBoundingClientRect();
  element.style.left = `${Math.max(8, Math.min(rect.left, innerWidth - element.offsetWidth - 8))}px`;
  element.style.top = `${Math.max(8, Math.min(rect.bottom + 4, innerHeight - element.offsetHeight - 8))}px`;
  element.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
}
function menuKey(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    closeMenu(true);
    return;
  }
  if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  event.stopPropagation();
  const buttons = Array.from(popover.value?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
  const index = buttons.findIndex(button => button === event.target);
  const last = buttons.length - 1;
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? last
    : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
  buttons[next]?.focus();
}
async function beginRename(id: string) {
  closeMenu();
  const row = props.tree.rows.get(id);
  if (!row || isDisplayMember(id)) return;
  editing.value = id;
  editText.value = row.node.name;
  await nextTick();
  const input = stack.value?.querySelector<HTMLInputElement>('.display-tree-name-input');
  input?.focus();
  input?.select();
}
async function endRename(save: boolean, restoreFocus = false) {
  const id = editing.value;
  if (!id) return;
  if (save && editText.value.trim()) emit('rename', id, editText.value.trim());
  editing.value = '';
  if (restoreFocus) {
    await nextTick();
    focusRow(id);
  }
}
function canToggle(ids: string[]) {
  return ids.every(id => {
    const row = props.tree.rows.get(id);
    return row && (!isDisplayMember(id) || canEditDisplayMember(row.node, id));
  });
}
const menuVisible = computed(() => menu.value?.ids.some(id => props.tree.rows.get(id)?.visible));

async function finishAction(kind: SelectionAction, ids: string[]) {
  closeMenu(popover.value?.matches(':popover-open') ?? false);
  emit('apply', kind, ids);
  if (kind === 'remove' || kind === 'show' || kind === 'hide') return;
  await nextTick();
  focusRow(props.selection.at(-1) ?? '');
}
async function addNode(kind: NodeKind, target: string) {
  closeMenu(true);
  emit('add', kind, target || null);
  await nextTick();
  focusRow(props.selection.at(-1) ?? '');
}
async function beginMove(ids: string[]) {
  closeMenu(true);
  moveIds.value = ids;
  moveParent.value = destinations.value[0] ?? '';
  await nextTick();
  movePick.value?.focus();
}
async function endMove(save: boolean) {
  if (save && destinations.value.includes(moveParent.value)) {
    emit('move', moveIds.value, { parentId: moveParent.value || null });
  }
  moveIds.value = [];
  await nextTick();
  focusRow(props.selection.at(-1) ?? '');
}
function siblingPlacement(id: string, after: boolean): DisplayPlacement | undefined {
  const row = props.tree.rows.get(id);
  if (!row || isDisplayMember(id)) return;
  const siblings = props.tree.branches.get(row.parent)?.filter(sibling => !isDisplayMember(sibling)) ?? [];
  const target = siblings[siblings.indexOf(id) + (after ? 1 : -1)];
  if (target) return { parentId: row.node.parentId, siblingId: target, after };
}
async function shiftRow(id: string, after: boolean) {
  closeMenu();
  const placement = siblingPlacement(id, after);
  if (placement) emit('move', [id], placement);
  await nextTick();
  focusRow(id);
}
function navigate(event: KeyboardEvent, row?: DisplayTreeRow) {
  if (event.isComposing || event.defaultPrevented || event.target instanceof HTMLInputElement) return;
  const id = row?.id ?? '';
  const key = event.key;
  const focusable = ['', ...visibleRows.value.map(item => item.row.id)];
  const index = Math.max(0, focusable.indexOf(id));
  const stop = () => { event.preventDefault(); event.stopPropagation(); };
  if (row && (key === 'ContextMenu' || key === 'F10' && event.shiftKey)) {
    stop(); void openMenu(event, 'edit', id);
  } else if (row && key === 'F2') {
    stop(); void beginRename(id);
  } else if (row && event.altKey && (key === 'ArrowUp' || key === 'ArrowDown')) {
    stop(); void shiftRow(id, key === 'ArrowDown');
  } else if (row && (key === 'Delete' || (event.ctrlKey || event.metaKey) && key.toLowerCase() === 'd')) {
    stop();
    if (props.selection.includes(id) && structural(props.selection)) {
      void finishAction(key === 'Delete' ? 'remove' : 'duplicate', props.selection);
    }
  } else if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(key)) {
    stop();
    const last = focusable.length - 1;
    const next = key === 'Home' ? 0 : key === 'End' ? last
      : Math.max(0, Math.min(last, index + (key === 'ArrowDown' ? 1 : -1)));
    if (event.shiftKey && focusable[next]) pick(focusable[next], event);
    focusRow(focusable[next]);
  } else if (row && (key === 'ArrowLeft' || key === 'ArrowRight')) {
    stop();
    if (key === 'ArrowLeft') {
      if (hasChildren(id) && !isFolded(row)) toggleFold(row);
      else focusRow(row.parent);
    } else if (hasChildren(id)) {
      if (isFolded(row)) toggleFold(row);
      else focusRow(props.tree.branches.get(id)![0]);
    }
  } else if (key === 'Escape' && row) {
    stop(); pick(row.parent); focusRow(row.parent);
  }
}

function startDrag(event: DragEvent, row: DisplayTreeRow) {
  const ids = actionIds(row.id);
  if (!event.dataTransfer || !structural(ids)) {
    event.preventDefault();
    return;
  }
  closeMenu();
  if (!props.selection.includes(row.id)) pick(row.id);
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('application/x-display-tree', row.id);
  const element = (event.currentTarget as HTMLElement).closest('.display-tree-row');
  if (element) event.dataTransfer.setDragImage(element, 30, 15);
  dragged.value = ids;
}
function highlightDrop(event: DragEvent, row?: DisplayTreeRow) {
  if (!dragged.value.length) return;
  event.preventDefault();
  drop.value = undefined;
  if (row && isDisplayMember(row.id)) {
    invalidDrop.value = '成员的位置由共享配置决定';
    return;
  }
  let edge: 'before' | 'inside' | 'after' = 'inside';
  if (row) {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const offset = (event.clientY - rect.top) / rect.height;
    if (offset < .25) edge = 'before';
    if (offset > .75) edge = 'after';
  }
  const placement: DisplayPlacement = row && edge !== 'inside'
    ? { parentId: row.node.parentId, siblingId: row.id, after: edge === 'after' }
    : { parentId: row?.id ?? null };
  invalidDrop.value = displayMoveProblem(props.project, roots(dragged.value), placement);
  if (event.dataTransfer) event.dataTransfer.dropEffect = invalidDrop.value ? 'none' : 'move';
  if (!invalidDrop.value) drop.value = { id: row?.id ?? '', edge, placement };
}
function leaveTree(event: DragEvent) {
  if (event.relatedTarget instanceof Node && root.value?.contains(event.relatedTarget)) return;
  drop.value = undefined;
  invalidDrop.value = '';
}
function endDrag() {
  dragged.value = [];
  drop.value = undefined;
  invalidDrop.value = '';
}
async function acceptDrop(event: DragEvent, row?: DisplayTreeRow) {
  if (!dragged.value.length) return;
  highlightDrop(event, row);
  const focus = dragged.value.at(-1)!;
  if (drop.value) {
    const { placement } = drop.value;
    emit('move', dragged.value, placement);
    if (placement.parentId) folded.value.set(placement.parentId, false);
  }
  endDrag();
  await nextTick();
  focusRow(focus);
}
</script>

<template>
  <section ref="root" class="display-tree" aria-label="展示对象层级" @dragleave="leaveTree">
    <header class="display-tree-header">
      <span>层级</span><small>{{ project.nodes.length }}</small>
      <div class="display-tree-tools" role="toolbar" aria-label="场景树工具">
        <button type="button" class="display-tree-icon" :disabled="!!groupProblem(selection)"
          :title="groupProblem(selection) || '将所选节点成组'" aria-label="将所选节点成组"
          @click="finishAction('group', selection)"><TreeIcon name="folder" /></button>
        <button type="button" class="display-tree-icon" aria-label="添加场景节点" aria-haspopup="menu"
          :title="`添加到 ${pathOf(defaultParent)}`" @click="openMenu($event, 'add', defaultParent)"><TreeIcon name="plus" /></button>
      </div>
    </header>

    <div v-if="moveIds.length" class="display-tree-move" @keydown.esc.prevent.stop="endMove(false)">
      <strong>移动 {{ roots(moveIds).length }} 个节点</strong>
      <small>保留局部坐标。新父级的变换会改变世界姿态。</small>
      <template v-if="destinations.length">
        <CustomSelect ref="movePick" v-model="moveParent" aria-label="移动目标父级">
          <option v-for="destination in destinations" :key="destination" :value="destination">{{ pathOf(destination) }}</option>
        </CustomSelect>
        <button type="button" @click="endMove(true)">移动</button>
      </template>
      <small v-else>没有可用的目标父级。</small>
      <button type="button" @click="endMove(false)">取消</button>
    </div>

    <div ref="stack" class="display-tree-stack" role="tree" aria-label="展示对象" aria-multiselectable="true">
      <div class="display-tree-row display-tree-root-row" role="treeitem" aria-level="1" :aria-selected="!selection.length"
        :class="{ 'drop-inside': drop?.id === '' }" @dragover="highlightDrop($event)" @drop="acceptDrop($event)">
        <button ref="rootPick" type="button" class="display-tree-pick" @click="pick('')" @keydown="navigate($event)">
          <TreeIcon name="coo-display" /><span>场景根</span>
        </button>
        <button type="button" class="display-tree-icon" title="添加到场景根" aria-label="添加到场景根" aria-haspopup="menu"
          @click="openMenu($event, 'add', '')"><TreeIcon name="plus" /></button>
      </div>
      <TransitionGroup v-bind="treeRowFold">
      <div v-for="{ row, depth } in visibleRows" :key="row.id" class="display-tree-row" role="treeitem"
        :aria-level="depth + 1" :aria-expanded="hasChildren(row.id) ? !isFolded(row) : undefined"
        :aria-selected="selection.includes(row.id)" :style="{ '--tree-indent': `${Math.min(depth - 1, 6) * 12}px` }"
        :class="{ 'is-current': active?.id === row.id, 'is-hidden': !row.visible || row.inheritedHidden,
          'is-dragged': dragged.includes(row.id), [`drop-${drop?.edge}`]: drop?.id === row.id }"
        @contextmenu.prevent.stop="openMenu($event, 'edit', row.id)" @dragover="highlightDrop($event, row)" @drop="acceptDrop($event, row)">
        <span class="display-tree-indent" aria-hidden="true"></span>
        <button v-if="hasChildren(row.id)" type="button" class="display-tree-icon display-tree-disclosure"
          :aria-label="`${isFolded(row) ? '展开' : '折叠'} ${row.label}`" :aria-expanded="!isFolded(row)"
          @click="toggleFold(row)"><TreeIcon name="chevron-right" /></button>
        <span v-else class="display-tree-disclosure" aria-hidden="true"></span>
        <input v-if="editing === row.id" v-model="editText" class="input display-tree-name-input" aria-label="重命名节点"
          @keydown.stop @keydown.enter.prevent="!$event.isComposing && endRename(true, true)"
          @keydown.esc.prevent="endRename(false, true)" @blur="endRename(true)" />
        <button v-else type="button" class="display-tree-pick" :data-id="row.id" :title="row.path"
          @click="pick(row.id, $event)" @keydown="navigate($event, row)">
          <span class="display-tree-handle" :draggable="!isDisplayMember(row.id)" @dragstart="startDrag($event, row)" @dragend="endDrag">
            <TreeIcon :name="isDisplayMember(row.id) ? 'circle-dot' : row.node.kind === 'group' && !isFolded(row) ? 'folder-open' : nodeIcons[row.node.kind]" />
          </span>
          <span class="display-tree-name">{{ row.label }}</span>
          <small class="display-tree-badge" :title="row.inheritedHidden ? '受父级布局隐藏' : undefined">{{ row.badge }}{{ !row.visible || row.inheritedHidden ? ' · 隐' : '' }}</small>
        </button>
        <button v-if="!isDisplayMember(row.id)" type="button" class="display-tree-icon display-tree-row-add"
          :title="`添加到 ${row.label}`" :aria-label="`添加到 ${row.label}`" aria-haspopup="menu"
          @click="openMenu($event, 'add', row.id)"><TreeIcon name="plus" /></button>
        <button type="button" class="display-tree-icon" :aria-label="`${row.label} 操作`" title="节点操作" aria-haspopup="menu"
          @click="openMenu($event, 'edit', row.id)"><TreeIcon name="ellipsis" /></button>
      </div>
      </TransitionGroup>
      <p v-if="!project.nodes.length" class="display-tree-empty">添加物品或方块，也可从资源拖入视口。</p>
    </div>

    <footer class="display-tree-status" aria-live="polite">
      <template v-if="dragged.length">
        <strong v-if="drop">{{ drop.edge === 'before' ? '放在其前' : drop.edge === 'after' ? '放在其后' : '放入' }} · {{ pathOf(drop.id) }}</strong>
        <small>{{ invalidDrop || '移动保留局部坐标，并继承新父级变换。按 Esc 取消。' }}</small>
      </template>
      <template v-else-if="active">
        <strong :title="active.path">{{ active.path }}</strong>
        <small>已选 {{ selection.length }} 项 · {{ evaluated ? `影响 ${affected} 个展示物` : '展示物数量暂不可用' }}</small>
        <small v-if="active.node.kind === 'anchor'">挂点本身不绘制。所属 {{ pathOf(active.node.parentId ?? '') }}，随所属节点变换，并带动子项。可供其他节点跟随。</small>
        <small v-if="isDisplayMember(active.id)">排列成员由共享配置管理。可单独隐藏或在属性中独立出来的成员会提供对应入口。</small>
        <small v-else-if="active.badge === '共享'">共享配置作用于所有成员，展开后可选单个成员。</small>
        <small v-else-if="active.node.kind === 'group'">整组操作包含所有下级节点。</small>
      </template>
      <small v-else>{{ evaluated ? `${tree.count} 个展示物` : '展示物数量暂不可用' }} · Ctrl 追加选择 · Shift 连选</small>
    </footer>

    <div ref="popover" class="display-tree-menu" popover="auto" role="menu" aria-label="节点操作" @keydown="menuKey">
      <template v-if="menu?.type === 'add'">
        <strong :title="pathOf(menu.target)">添加到 {{ pathOf(menu.target) }}</strong>
        <button v-for="(label, kind) in displayKinds" :key="kind" type="button" role="menuitem" @click="addNode(kind, menu.target)">
          <TreeIcon :name="nodeIcons[kind]" /><span>添加{{ label }}</span>
        </button>
      </template>
      <template v-else-if="menu">
        <strong :title="pathOf(menu.target)">{{ menu.ids.length > 1 ? `已选 ${menu.ids.length} 项` : pathOf(menu.target) }}</strong>
        <button type="button" role="menuitem" :disabled="!!groupProblem(menu.ids)" :title="groupProblem(menu.ids)"
          @click="finishAction('group', menu.ids)"><TreeIcon name="folder" />将所选成组</button>
        <button type="button" role="menuitem" :disabled="menu.ids.length !== 1 || !structural(menu.ids)"
          @click="beginRename(menu.target)"><TreeIcon name="coo-rename" />重命名 <kbd>F2</kbd></button>
        <button type="button" role="menuitem" :disabled="!canToggle(menu.ids)"
          @click="finishAction(menuVisible ? 'hide' : 'show', menu.ids)"><TreeIcon :name="menuVisible ? 'coo-eye-off' : 'coo-eye'" />{{ menuVisible ? '在布局中隐藏' : '在布局中显示' }}</button>
        <button type="button" role="menuitem" :disabled="!structural(menu.ids)"
          @click="beginMove(menu.ids)"><TreeIcon name="move" />移动到父级…</button>
        <button type="button" role="menuitem" :disabled="!siblingPlacement(menu.target, false)"
          @click="shiftRow(menu.target, false)"><TreeIcon name="coo-arrow-up" />上移此节点 <kbd>Alt ↑</kbd></button>
        <button type="button" role="menuitem" :disabled="!siblingPlacement(menu.target, true)"
          @click="shiftRow(menu.target, true)"><TreeIcon name="coo-arrow-down" />下移此节点 <kbd>Alt ↓</kbd></button>
        <button type="button" role="menuitem" :disabled="!structural(menu.ids)"
          @click="finishAction('duplicate', menu.ids)"><TreeIcon name="coo-duplicate" />复制所选 <kbd>Ctrl D</kbd></button>
        <button type="button" role="menuitem" class="danger" :disabled="!structural(menu.ids)"
          @click="finishAction('remove', menu.ids)"><TreeIcon name="trash" />删除所选 <kbd>Del</kbd></button>
      </template>
    </div>
  </section>
</template>

<style scoped>
:global([data-display-panel=scene]) { container: display-scene / inline-size; }
.display-tree { display: flex; flex: 1 1 auto; min-width: 0; min-height: 0; flex-direction: column; font-size: 13px; }
.display-tree-header { display: flex; align-items: center; gap: 6px; min-height: 30px; border-bottom: 1px solid var(--line); font-weight: 600; }
.display-tree-tools { display: flex; gap: 2px; margin-inline-start: auto; }
.display-tree-stack { overflow: auto; overflow-x: hidden; min-height: 30px; overscroll-behavior: contain; }
.display-tree-row { display: flex; align-items: center; gap: 2px; height: 30px; box-sizing: border-box; padding: 1px 2px; border-bottom: 1px solid var(--line); }
.display-tree-row:hover { background: var(--hover-veil); }
.display-tree-row[aria-selected=true] { background: color-mix(in srgb, var(--accent) 16%, var(--panel)); box-shadow: inset 2px 0 var(--accent); }
.display-tree-row.is-current .display-tree-handle { color: var(--accent); }
.display-tree-row.drop-before { box-shadow: inset 0 2px var(--accent); }
.display-tree-row.drop-after { box-shadow: inset 0 -2px var(--accent); }
.display-tree-row.drop-inside { box-shadow: inset 0 0 0 1px var(--accent); }
.display-tree-row.is-dragged .display-tree-pick, .display-tree-row.is-hidden .display-tree-pick { opacity: .6; }
.display-tree-indent { flex: 0 0 var(--tree-indent); height: 100%; background: repeating-linear-gradient(to right, transparent 0 7px, var(--line) 7px 8px, transparent 8px 12px); }
.display-tree :deep(.tree-icon) { display: inline-block; flex: 0 0 14px; width: 14px; height: 14px; background: currentColor; mask: var(--tree-icon) center / contain no-repeat; }
.display-tree button.display-tree-icon, .display-tree button.display-tree-pick { display: flex; align-items: center; gap: 4px; border: 0; padding: 0 2px; min-height: 0; height: 24px; background: none; border-radius: var(--radius3); }
.display-tree button.display-tree-icon { justify-content: center; flex: 0 0 22px; color: var(--muted); }
.display-tree button.display-tree-icon:hover { background: var(--hover-veil); color: var(--text); }
.display-tree button.display-tree-icon:disabled { opacity: .35; }
.display-tree button.display-tree-pick, .display-tree-name-input { flex: 1; min-width: 0; text-align: start; }
.display-tree-root-row .display-tree-pick { margin-inline-start: 4px; }
.display-tree-handle { display: grid; place-items: center; flex: 0 0 18px; color: var(--muted); }
.display-tree-handle[draggable=true] { cursor: grab; }
.display-tree-name, .display-tree-badge, .display-tree-status strong, .display-tree-menu strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.display-tree-badge { margin-inline-start: auto; flex: 0 0 auto; font-size: 11px; }
.display-tree .display-tree-disclosure, .display-tree button.display-tree-disclosure { flex: 0 0 15px; }
.display-tree-disclosure[aria-expanded=true] :deep(.tree-icon) { transform: rotate(90deg); }
@media (prefers-reduced-motion: no-preference) {
  html[data-motion=full] .display-tree-disclosure :deep(.tree-icon) { transition: transform var(--ui-motion-popover) var(--ui-motion-enter); }
}
.display-tree-empty, .display-tree-status, .display-tree-move { margin: 0; padding: 6px 2px; }
.display-tree-status, .display-tree-move { display: grid; gap: 4px; border-top: 1px solid var(--line); }
.display-tree-status small { line-height: 1.4; }
.display-tree-menu { position: fixed; inset: auto; margin: 0; width: min(224px, calc(100vw - 16px)); max-height: calc(100dvh - 16px); overflow: auto; padding: 4px; border: 1px solid var(--line2); border-radius: var(--radius3); color: var(--text); background: var(--panel); box-shadow: var(--shadow); }
.display-tree-menu strong { display: block; padding: 4px 6px; font-size: 11px; color: var(--muted); }
.display-tree .display-tree-menu button { display: flex; align-items: center; gap: 8px; width: 100%; padding: 4px 6px; border: 0; border-radius: var(--radius3); background: none; text-align: start; }
.display-tree .display-tree-menu button:not(:disabled):hover, .display-tree .display-tree-menu button:focus-visible { background: var(--hover-veil); }
.display-tree-menu kbd { margin-inline-start: auto; font: inherit; color: var(--muted); font-size: 11px; }
.display-tree-menu .danger { color: var(--danger-text); }
@container display-scene (max-width: 210px) {
  .display-tree button.display-tree-row-add { display: none; }
  .display-tree-indent { flex-basis: min(var(--tree-indent), 36px); }
}
</style>
