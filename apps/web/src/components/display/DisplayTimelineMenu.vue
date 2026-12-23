<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import SharedIcon from '../SharedIcon.vue';
import { interpolationModes } from './icons';
import type { DisplayKey, Property } from '../../modules/display/scene';

export type TimelineCommand = 'add' | 'copy' | 'cut' | 'paste' | 'duplicate' | 'delete' | 'track' | 'all' | 'seek' | DisplayKey['interpolation'];
export interface DisplayTimelineMenuState {
  property: Property; label: string; tick: number; x: number; y: number; trigger: HTMLElement;
  key?: DisplayKey; occupied: boolean; hasKeys: boolean;
}
const props = defineProps<{
  menu: DisplayTimelineMenuState; count: number; numericCount: number; canWrite: boolean;
  canPaste: boolean; playhead: number; duration: number; hasKeys: boolean;
}>();
const emit = defineEmits<{ action: [command: TimelineCommand]; close: [restore: boolean] }>();
const panel = ref<HTMLElement>();
const buttons = () => Array.from(panel.value!.querySelectorAll<HTMLButtonElement>('button:enabled'));
function place() {
  const el = panel.value!;
  const doc = el.ownerDocument.documentElement;
  const { x, y } = props.menu;
  const left = x + el.offsetWidth + 10 > doc.clientWidth ? x - el.offsetWidth - 4 : x + 3;
  el.style.left = `${Math.max(6, left)}px`;
  el.style.top = `${Math.max(6, Math.min(y, doc.clientHeight - el.offsetHeight - 6))}px`;
}
function dismiss() { emit('close', false); }
function key(event: KeyboardEvent) {
  if (event.key === 'Escape' || event.key === 'Tab') {
    event.preventDefault();
    emit('close', true);
    return;
  }
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const items = buttons();
  const index = items.indexOf(event.target as HTMLButtonElement);
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
    : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
  items[next]?.focus();
}
function open() {
  const el = panel.value!;
  if (!el.matches(':popover-open')) el.showPopover();
  place();
  (buttons()[0] ?? el).focus({ preventScroll: true });
}
// A second contextmenu can arrive before the old popover's toggle event.
watch(() => props.menu, open, { flush: 'post' });
let view: Window | null;
onMounted(() => {
  view = panel.value!.ownerDocument.defaultView;
  open();
  view?.addEventListener('resize', place);
  view?.addEventListener('blur', dismiss);
});
onBeforeUnmount(() => {
  view?.removeEventListener('resize', place);
  view?.removeEventListener('blur', dismiss);
});
</script>

<template>
  <div ref="panel" class="display-timeline-menu" popover="auto" tabindex="-1" role="menu" :aria-label="menu.key ? '关键帧操作' : '轨道操作'"
    @toggle="!panel?.matches(':popover-open') && dismiss()" @keydown.stop="key" @contextmenu.prevent.stop>
    <small>{{ menu.label }} · {{ menu.tick }} tick<template v-if="menu.key && count > 1"> · 已选 {{ count }} 帧</template></small>
    <template v-if="menu.key">
      <button role="menuitem" @click="emit('action', 'copy')"><SharedIcon name="copy" />复制<kbd>Ctrl+C</kbd></button>
      <button role="menuitem" :disabled="!canWrite" @click="emit('action', 'cut')"><SharedIcon name="coo-cut" />剪切<kbd>Ctrl+X</kbd></button>
      <button role="menuitem" :disabled="!canPaste" @click="emit('action', 'paste')"><SharedIcon name="coo-paste" />粘贴到播放头<kbd>Ctrl+V</kbd></button>
      <button role="menuitem" :disabled="!canWrite" @click="emit('action', 'duplicate')"><SharedIcon name="coo-duplicate" />创建副本<kbd>Ctrl+D</kbd></button>
      <template v-if="numericCount">
        <hr />
        <small v-if="numericCount !== count">仅调整 {{ numericCount }} 个数值帧</small>
        <button v-for="(item, mode) in interpolationModes" :key="mode" role="menuitem" :disabled="!canWrite" @click="emit('action', mode)">
          <SharedIcon :name="item.icon" />{{ item.label }}插值
        </button>
      </template>
      <hr />
      <button class="danger" role="menuitem" :disabled="!canWrite" @click="emit('action', 'delete')"><SharedIcon name="coo-keyframe-remove" />删除{{ count > 1 ? ` ${count} 帧` : '关键帧' }}<kbd>Del</kbd></button>
    </template>
    <template v-else>
      <button role="menuitem" :disabled="!canWrite || menu.tick > duration || menu.occupied" @click="emit('action', 'add')"><SharedIcon name="coo-keyframe-add" />在此添加关键帧</button>
      <button role="menuitem" :disabled="!canPaste" @click="emit('action', 'paste')"><SharedIcon name="coo-paste" />粘贴到此处</button>
      <button role="menuitem" @click="emit('action', 'seek')"><SharedIcon name="mouse-pointer-2" />播放头移到此处</button>
      <hr />
      <button role="menuitem" :disabled="!menu.hasKeys" @click="emit('action', 'track')"><SharedIcon name="coo-keyframe" />选中此轨全部帧</button>
      <button role="menuitem" :disabled="!hasKeys" @click="emit('action', 'all')"><SharedIcon name="coo-check" />全选关键帧<kbd>Ctrl+A</kbd></button>
    </template>
    <small v-if="!canWrite || menu.tick > duration">{{ playhead > duration || menu.tick > duration ? '错开预览区只读' : '暂停播放后可编辑' }}</small>
  </div>
</template>

<style scoped>
.display-timeline-menu {
  position: fixed; inset: auto; margin: 0; box-sizing: border-box; width: min(222px, calc(100vw - 12px));
  max-height: calc(100dvh - 12px); overflow: auto; padding: 4px; border: 1px solid var(--line2);
  border-radius: var(--radius2); color: var(--text); background: var(--glass-base, var(--panel));
  box-shadow: var(--glass-shadow-modal, var(--shadow)); font: inherit; overscroll-behavior: contain;
}
.display-timeline-menu small { display: block; padding: 5px 8px; color: var(--muted); }
.display-timeline-menu hr { margin: 4px 6px; border: 0; border-top: 1px solid var(--line); }
.display-timeline-menu button[role=menuitem] {
  display: flex; align-items: center; gap: 8px; width: 100%; min-height: 28px; padding: 4px 8px;
  border: 0; border-radius: var(--radius3); background: transparent; text-align: start;
}
.display-timeline-menu kbd { margin-inline-start: auto; color: var(--muted); font: inherit; font-size: 11px; }
.display-timeline-menu button[role=menuitem]:enabled:is(:hover, :focus-visible) { background: var(--hover-veil); }
.display-timeline-menu button.danger[role=menuitem] { color: var(--danger-text); }
</style>
