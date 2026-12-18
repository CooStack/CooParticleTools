<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue';
import SharedIcon from '../SharedIcon.vue';
import type { Property } from '../../modules/display/scene';

export interface DisplayTimelineMenuState {
  kind: 'track' | 'key';
  property: Property;
  label: string;
  tick: number;
  x: number;
  y: number;
  selectedCount: number;
  hasClipboard: boolean;
  canWrite: boolean;
  canInterpolate: boolean;
}

const props = defineProps<{ menu: DisplayTimelineMenuState }>();
const emit = defineEmits<{ action: [command: string, argument?: string]; close: [] }>();
const panel = ref<HTMLElement>();
const position = ref({ left: '0px', top: '0px' });

async function place() {
  await nextTick();
  const element = panel.value;
  if (!element) return;
  const doc = element.ownerDocument.documentElement;
  position.value = {
    left: `${Math.max(4, Math.min(props.menu.x, doc.clientWidth - element.offsetWidth - 4))}px`,
    top: `${Math.max(4, Math.min(props.menu.y, doc.clientHeight - element.offsetHeight - 4))}px`
  };
  element.querySelector<HTMLElement>('button:not(:disabled)')?.focus();
}

function key(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault();
    emit('close');
    return;
  }
  if (event.key === 'Tab') {
    emit('close');
    return;
  }
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  const buttons = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
  const index = buttons.indexOf(event.target as HTMLButtonElement);
  buttons[(index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus();
  event.preventDefault();
}

onMounted(place);
</script>

<template>
  <div class="display-timeline-menu-shield" @pointerdown.self.prevent="emit('close')" @contextmenu.self.prevent="emit('close')">
    <div ref="panel" class="display-timeline-menu" role="menu" :aria-label="menu.kind === 'key' ? '关键帧操作' : '轨道操作'"
      :style="position" @keydown.stop="key" @contextmenu.prevent>
      <small>{{ menu.label }} · {{ menu.tick }} tick{{ menu.selectedCount > 1 ? ` · 已选 ${menu.selectedCount} 帧` : '' }}</small>
      <button role="menuitem" :disabled="!menu.canWrite" @click="emit('action', 'add')"><SharedIcon name="plus" />在此添加关键帧</button>
      <button v-if="menu.kind === 'track'" role="menuitem" :disabled="!menu.canWrite || !menu.hasClipboard" @click="emit('action', 'paste')"><SharedIcon name="copy" />粘贴到此处</button>
      <template v-if="menu.kind === 'key'">
        <button role="menuitem" :disabled="!menu.canWrite" @click="emit('action', 'duplicate')"><SharedIcon name="copy" />复制选中关键帧</button>
        <button role="menuitem" :disabled="!menu.canWrite" @click="emit('action', 'copy')"><SharedIcon name="copy" />复制到时间轴剪贴板</button>
        <button role="menuitem" :disabled="!menu.canWrite || !menu.hasClipboard" @click="emit('action', 'paste')"><SharedIcon name="copy" />粘贴到播放头</button>
        <template v-if="menu.canInterpolate">
          <button v-for="[mode, label] in [['hold', '保持'], ['linear', '线性'], ['bezier', '贝塞尔']]" :key="mode" role="menuitem" :disabled="!menu.canWrite" @click="emit('action', 'interpolate', mode)">{{ label }}插值</button>
        </template>
        <button role="menuitem" :disabled="!menu.canWrite || !menu.selectedCount" @click="emit('action', 'cut')">剪切选中关键帧</button>
        <button role="menuitem" :disabled="!menu.canWrite || !menu.selectedCount" @click="emit('action', 'delete')"><SharedIcon name="trash" />删除选中关键帧</button>
      </template>
    </div>
  </div>
</template>

<style scoped>
.display-timeline-menu-shield { position: fixed; inset: 0; z-index: 1100; }
.display-timeline-menu {
  position: fixed; box-sizing: border-box; min-width: min(220px, calc(100vw - 8px)); max-width: calc(100vw - 8px);
  max-height: calc(100vh - 8px); overflow: auto; display: grid; gap: 1px; padding: 4px;
  border: 1px solid var(--line2); border-radius: var(--radius3); color: var(--text);
  background: var(--glass-base, var(--panel)); box-shadow: var(--elev-2);
}
.display-timeline-menu button {
  display: flex; align-items: center; gap: 8px; min-height: 27px; padding: 4px 8px;
  border: 0; border-radius: var(--radius3); background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer;
}
.display-timeline-menu button:not(:disabled):is(:hover, :focus-visible) {
  background: var(--hover-veil, var(--panel2)); outline: 2px solid var(--focus-color, var(--accent)); outline-offset: -2px;
}
.display-timeline-menu button:disabled { opacity: .45; cursor: default; }
.display-timeline-menu small { padding: 4px 8px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
