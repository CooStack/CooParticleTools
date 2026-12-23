<script setup lang="ts">
import { computed } from 'vue';
import type { TreeRow } from '../../modules/composition/tree/model.ts';
import type { TreeAction } from '../../modules/composition/tree/actions.ts';
import type { TreeDragView } from '../../modules/composition/tree/drag.ts';
import TreeIcon from './TreeIcon.vue';
import '../../assets/styles/editor-fold.css';

const props = defineProps<{ row: TreeRow; drag: TreeDragView; projectName?: string }>();
const primary = computed(() => props.projectName !== undefined);
const rowTitle = computed(() => primary.value ? `${props.projectName} · 主卡片：${props.row.name}` : props.row.name);
const emit = defineEmits<{
  action: [action: TreeAction];
  menu: [row: TreeRow, anchor: HTMLElement, children: boolean];
  navigate: [event: KeyboardEvent, row: TreeRow];
  drag: [event: PointerEvent, row: TreeRow];
}>();

function menu(event: MouseEvent, row: TreeRow, children: boolean) {
  const anchor = event.currentTarget;
  if (anchor instanceof HTMLElement) emit('menu', row, anchor, children);
}
</script>

<template>
  <div :class="{ 'composition-tree-branch': !row.root }" role="treeitem"
    :aria-selected="row.selected" :aria-expanded="row.root || row.children.length ? !row.collapsed : undefined">
    <div class="composition-tree-row" :data-tree-key="row.key"
      :class="{ selected: row.selected, 'is-primary-card': primary, 'is-hidden': !row.visible, 'tree-drag-source': drag.source === row.key,
        'tree-drop-before': drag.target === row.key && !drag.after, 'tree-drop-after': drag.target === row.key && drag.after }"
      @contextmenu.prevent.stop="menu($event, row, false)"
      @keydown="emit('navigate', $event, row)">
      <button v-if="row.children.length" type="button" class="tree-disclosure" :class="{ expanded: !row.collapsed }"
        :data-tree-action="row.root ? 'fold-card' : 'fold'" :data-tree-card="row.address.cardId"
        :data-tree-path="row.root ? undefined : row.address.path.join('.')"
        :aria-label="row.root ? '展开或折叠合成' : '展开或折叠'"
        :aria-expanded="!row.collapsed"
        @click.stop="emit('action', { type: 'fold', address: row.address })"><span></span></button>
      <button type="button" class="composition-tree-pick"
        :class="row.root || row.composition ? 'is-composition' : 'is-particle'"
        :data-act="row.root ? 'select-card' : undefined" :data-card-id="row.root ? row.address.cardId : undefined"
        :data-tree-action="row.root ? undefined : 'select'" :data-tree-card="row.root ? undefined : row.address.cardId"
        :data-tree-path="row.root ? undefined : row.address.path.join('.')" :title="rowTitle"
        :aria-label="primary ? rowTitle : undefined"
        @click.stop="emit('action', { type: 'select', address: row.address, append: $event.ctrlKey || $event.metaKey, range: $event.shiftKey })">
        <span class="tree-handle" aria-hidden="true" @pointerdown="emit('drag', $event, row)">
          <TreeIcon :name="row.label === 'sequenced' ? 'spline' : primary || row.composition ? 'coo-composition' : 'circle-dot'" />
        </span>
        <span class="tree-node-name">{{ projectName || row.name }}</span>
        <span v-if="primary && projectName && row.name !== '卡片 1'" class="tree-card-alias">{{ row.name }}</span>
        <span class="tree-type-badge">{{ primary ? '主卡片' : row.label }}</span>
      </button>
      <span v-if="row.solo" class="tree-solo-mark" role="img" aria-label="独显" title="独显"><TreeIcon name="coo-focus" /></span>
      <div class="composition-tree-actions">
        <button v-if="row.composition" type="button" class="iconbtn" data-tree-action="add-child-menu"
          :data-tree-card="row.address.cardId" :data-tree-path="row.address.path.join('.')"
          aria-label="添加子卡片" title="添加子卡片" aria-haspopup="menu" @click.stop="menu($event, row, true)">
          <TreeIcon name="plus" />
        </button>
        <button type="button" class="iconbtn" :data-act="row.root ? 'duplicate-card' : undefined"
          :data-card-id="row.root ? row.address.cardId : undefined" :data-tree-action="row.root ? undefined : 'duplicate'"
          :data-tree-card="row.root ? undefined : row.address.cardId" :data-tree-path="row.root ? undefined : row.address.path.join('.')"
          :aria-label="row.root ? '复制合成' : '复制节点'" title="复制"
          @click.stop="emit('action', { type: 'duplicate', address: row.address })"><TreeIcon name="copy" /></button>
        <button type="button" class="iconbtn danger" :data-act="row.root ? 'delete-card' : undefined"
          :data-card-id="row.root ? row.address.cardId : undefined" :data-tree-action="row.root ? undefined : 'delete'"
          :data-tree-card="row.root ? undefined : row.address.cardId" :data-tree-path="row.root ? undefined : row.address.path.join('.')"
          :aria-label="row.root ? '删除合成' : '删除节点'" title="删除"
          @click.stop="emit('action', { type: 'delete', address: row.address })"><TreeIcon name="trash" /></button>
      </div>
    </div>
    <div v-if="row.children.length" class="editor-fold" :class="{ 'editor-fold--closed': row.collapsed }" :inert="row.collapsed">
      <div class="editor-fold__clip"><div role="group" class="composition-tree-children">
      <CompositionTreeRow v-for="child in row.children" :key="child.key" :row="child" :drag="drag"
        @action="emit('action', $event)" @menu="(item, anchor, children) => emit('menu', item, anchor, children)"
        @navigate="(event, item) => emit('navigate', event, item)" @drag="(event, item) => emit('drag', event, item)" />
      </div></div>
    </div>
  </div>
</template>

<style scoped>
@media (prefers-reduced-motion: no-preference) {
  html[data-motion=full] .composition-tree-children {
    transition: translate var(--ui-motion-fold) var(--ui-motion-fold-ease);
  }
  html[data-motion=full] .editor-fold--closed > .editor-fold__clip > .composition-tree-children {
    translate: -9px 0;
    transition-duration: var(--ui-motion-fold-close);
  }
}
.tree-solo-mark {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
}
</style>
