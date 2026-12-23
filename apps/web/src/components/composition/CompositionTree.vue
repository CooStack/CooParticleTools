<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from 'vue';
import { compositionTreeController as controller, compositionTreeModel as model, disconnectCompositionTree } from '../../modules/composition/tree/bridge.ts';
import { treeSiblings, visibleTreeRows, type TreeRow } from '../../modules/composition/tree/model.ts';
import type { TreeAction } from '../../modules/composition/tree/actions.ts';
import { beginTreeDrag, type TreeDragView } from '../../modules/composition/tree/drag.ts';
import CompositionTreeRow from './CompositionTreeRow.vue';
import TreeIcon from './TreeIcon.vue';

const root = ref<HTMLElement>();
const stack = ref<HTMLElement>();
const popover = ref<HTMLElement>();
const menu = ref<{ row: TreeRow; children: boolean } | null>(null);
const drag = ref<TreeDragView>({ source: null, target: null, after: false });
let cancelDrag: (() => void) | undefined;
let suppress = false;
let suppressTimer: ReturnType<typeof setTimeout> | undefined;
let menuAnchor: HTMLElement | undefined;
const menuItems = computed(() => {
  if (!menu.value) return [];
  const { row, children } = menu.value;
  const siblings = treeSiblings(model.value, row.address);
  const index = siblings.findIndex(item => item.key === row.key);
  if (children) return [
    { type: 'add-shape' as const, label: '合成', icon: 'coo-composition', disabled: false },
    { type: 'add-particle' as const, label: '粒子', icon: 'circle-dot', disabled: false }
  ];
  return [
    { type: 'up' as const, label: '上移', icon: 'coo-arrow-up', disabled: index <= 0 },
    { type: 'down' as const, label: '下移', icon: 'coo-arrow-down', disabled: index === siblings.length - 1 },
    { type: 'duplicate' as const, label: '复制', icon: 'copy', disabled: false },
    { type: 'delete' as const, label: '删除', icon: 'trash', disabled: false }
  ];
});

function closeMenu() {
  if (popover.value?.matches(':popover-open')) popover.value.hidePopover();
}
function dispatch(action: TreeAction) {
  closeMenu();
  void controller.value?.dispatch(action);
}
async function openMenu(row: TreeRow, anchor: HTMLElement, children: boolean) {
  menu.value = { row, children };
  menuAnchor = anchor;
  await nextTick();
  const element = popover.value;
  if (!element?.isConnected) return;
  element.showPopover();
  const rect = anchor.getBoundingClientRect();
  element.style.left = `${Math.max(8, Math.min(children ? rect.left : rect.right - 176, window.innerWidth - element.offsetWidth - 8))}px`;
  element.style.top = `${Math.max(8, Math.min(rect.bottom + 4, window.innerHeight - element.offsetHeight - 8))}px`;
  element.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
}
function navigate(event: KeyboardEvent, row?: TreeRow) {
  if ((event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) && row) {
    event.preventDefault();
    event.stopPropagation();
    const anchor = event.currentTarget;
    if (anchor instanceof HTMLElement) void openMenu(row, anchor, false);
    return;
  }
  if (event.altKey && row && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
    event.preventDefault();
    event.stopPropagation();
    const siblings = treeSiblings(model.value, row.address);
    const index = siblings.findIndex(item => item.key === row.key);
    const target = siblings[index + (event.key === 'ArrowDown' ? 1 : -1)];
    if (target) controller.value?.reorder(row.address, target.address, event.key === 'ArrowDown');
    return;
  }
  if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
  const picks = Array.from(root.value?.querySelectorAll<HTMLButtonElement>(
    '[data-tree-action="project"], [data-act="select-card"], [data-tree-action="select"]'
  ) || []).filter(button => !button.closest('[inert]'));
  const index = picks.findIndex(button => button === event.target);
  if (index < 0) return;
  event.preventDefault();
  event.stopPropagation();
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? picks.length - 1
    : Math.max(0, Math.min(picks.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)));
  picks[next]?.focus();
}
function menuKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    closeMenu();
    menuAnchor?.focus();
    return;
  }
  if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  event.stopPropagation();
  const buttons = Array.from(popover.value?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') || []);
  const index = buttons.findIndex(button => button === event.target);
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
    : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
  buttons[next]?.focus();
}
function startDrag(event: PointerEvent, row: TreeRow) {
  cancelDrag?.();
  if (!root.value || !stack.value) return;
  closeMenu();
  cancelDrag = beginTreeDrag(event, row.key, row.address, {
    root: root.value, stack: stack.value,
    rowAt(element) {
      const node = element.closest<HTMLElement>('.composition-tree-row');
      const item = visibleTreeRows(model.value).find(item => item.key === node?.dataset.treeKey);
      return node && item ? { key: item.key, address: item.address, element: node } : null;
    },
    publish(value) { drag.value = value; },
    reorder(source, target, after) { controller.value?.reorder(source, target, after); }
  }, () => {
    suppress = true;
    clearTimeout(suppressTimer);
    suppressTimer = setTimeout(() => { suppress = false; }, 0);
  });
}
function captureClick(event: MouseEvent) {
  if (!suppress) return;
  suppress = false;
  event.preventDefault();
  event.stopImmediatePropagation();
}
onBeforeUnmount(() => {
  cancelDrag?.();
  clearTimeout(suppressTimer);
  closeMenu();
  disconnectCompositionTree(controller.value);
});
</script>

<template>
  <div id="compositionLayersRoot" ref="root" class="composition-layers-root" @click.capture="captureClick">
    <section class="composition-layers-panel">
      <div class="composition-tree-heading">
        <span>层级</span><span class="tree-count">{{ model.cards.length }}</span>
        <div class="composition-tree-header-actions">
          <button type="button" class="tree-tool" data-tree-action="project" title="项目设置" aria-label="项目设置"
            @click="dispatch({ type: 'project' })" @keydown="navigate($event)"><TreeIcon name="settings-2" /></button>
          <div class="composition-tree-toolbar" role="toolbar" aria-label="添加节点">
            <button type="button" class="tree-tool" data-act="add-card" title="添加合成" aria-label="添加合成"
              @click="dispatch({ type: 'add-root-shape' })"><TreeIcon name="plus" /></button>
            <button type="button" class="tree-tool" data-tree-action="add-root-particle" title="添加粒子" aria-label="添加粒子"
              @click="dispatch({ type: 'add-root-particle' })"><TreeIcon name="circle-dot" /></button>
          </div>
        </div>
      </div>
      <div ref="stack" class="layer-stack" role="tree" aria-label="合成层级">
        <CompositionTreeRow v-for="(row, index) in model.cards" :key="row.key" :row="row" :drag="drag"
          :project-name="index === 0 ? model.projectName : undefined"
          @action="dispatch" @menu="openMenu" @navigate="navigate" @drag="startDrag" />
        <div v-if="!model.cards.length" class="composition-tree-empty">暂无图层</div>
      </div>
      <div ref="popover" class="composition-tree-menu" popover="auto" role="menu" aria-label="节点操作" @keydown="menuKeydown">
        <template v-if="menu">
          <button v-for="item in menuItems" :key="item.type" type="button" role="menuitem" :disabled="item.disabled"
            :data-act="menu.row.root && !menu.children ? ({ up: 'move-card-up', down: 'move-card-down', duplicate: 'duplicate-card', delete: 'delete-card' } as Record<string, string>)[item.type] : undefined"
            :data-card-id="menu.row.root && !menu.children ? menu.row.address.cardId : undefined"
            :data-tree-action="!menu.row.root || menu.children ? item.type : undefined"
            :data-tree-card="!menu.row.root || menu.children ? menu.row.address.cardId : undefined"
            :data-tree-path="!menu.row.root || menu.children ? menu.row.address.path.join('.') : undefined"
            @click="dispatch({ type: item.type, address: menu.row.address })">
            <TreeIcon :name="item.icon" /><span>{{ item.label }}</span>
          </button>
          <template v-if="menu.row.root && !menu.children">
            <div class="tree-menu-divider"></div>
            <button type="button" role="menuitemcheckbox" :aria-checked="menu.row.visible" data-tree-action="visibility"
              :data-tree-card="menu.row.address.cardId" @click="dispatch({ type: 'visibility', address: menu.row.address })">
              <TreeIcon :name="menu.row.visible ? 'coo-eye-off' : 'coo-eye'" /><span>{{ menu.row.visible ? '隐藏合成' : '显示合成' }}</span>
            </button>
            <button type="button" role="menuitemcheckbox" :aria-checked="menu.row.solo" data-tree-action="solo"
              :data-tree-card="menu.row.address.cardId" @click="dispatch({ type: 'solo', address: menu.row.address })">
              <TreeIcon name="coo-focus" /><span>{{ menu.row.solo ? '取消独显' : '独显合成' }}</span>
            </button>
          </template>
        </template>
      </div>
    </section>
  </div>
</template>
