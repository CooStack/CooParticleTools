<script lang="ts">
import { isTickDataNode, isTickTerminal } from '../modules/tick-actions.ts';
import type { TickBlockLayout, TickGap, TickSocket } from '../modules/tick-blocks.ts';
import { blockFamily, type BlockSource } from './TickBlockPiece.vue';

type Group = { name: string; items: { name: string; source: BlockSource }[] };
export interface BlockMenu {
  x: number; y: number; title: string; trigger: HTMLElement;
  at?: TickGap | TickSocket;
  block?: { id: string; kind: string };
}

export function searchPalette(groups: Group[], query: string) {
  const text = query.trim().toLowerCase();
  return groups.map(group => ({ name: group.name, items: group.items.filter(({ name, source }) =>
    `${group.name} ${name} ${source.kind} ${source.template || ''}`.toLowerCase().includes(text))
  })).filter(group => group.items.length);
}
</script>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';

const props = defineProps<{ menu: BlockMenu; catalog: Group[]; layout: TickBlockLayout }>();
const emit = defineEmits<{ choose: [source: BlockSource]; remove: [id: string]; close: [] }>();
const panel = ref<HTMLElement>();
const search = ref<HTMLInputElement>();
const results = ref<HTMLElement>();
const query = ref('');
const category = ref('');
const groups = computed(() => {
  const at = props.menu.at;
  if (!at) return searchPalette(props.catalog, '');
  const stack = 'port' in at && props.layout.blocks.get(at.owner)?.stacks.find(s => s.port === at.port);
  function accepts(kind: string) {
    if (!stack || !at || !('index' in at)) return isTickDataNode(kind);
    if (isTickDataNode(kind) || (isTickTerminal(kind) && at.index !== stack.items.length)) return false;
    return stack.inLoop || (kind !== 'continue' && kind !== 'break');
  }
  return props.catalog.map(group => ({ name: group.name, items: group.items.filter(item => accepts(item.source.kind)) }))
    .filter(group => group.items.length);
});
const matches = computed(() => query.value.trim() ? searchPalette(groups.value, query.value)
  : groups.value.filter(group => group.name === (category.value || groups.value[0]?.name)));
watch(matches, () => { if (results.value) results.value.scrollTop = 0; });

function dismiss() { emit('close'); }
function key(event: KeyboardEvent) {
  if (event.isComposing) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    props.menu.trigger.focus({ preventScroll: true });
    return dismiss();
  }
  const entries = [...results.value!.querySelectorAll('button')];
  if (event.key === 'Tab') {
    event.preventDefault();
    const stops = panel.value!.querySelectorAll<HTMLElement>('header button,input,[data-category][aria-pressed=true],.results section:first-child button:first-of-type');
    const index = results.value!.contains(event.target as Node) ? stops.length - 1 : [...stops].indexOf(event.target as HTMLElement);
    stops[(index + (event.shiftKey ? -1 : 1) + stops.length) % stops.length].focus();
    return;
  }
  if (event.key === 'Enter' && event.target === search.value) {
    event.preventDefault();
    return entries[0]?.click();
  }
  if (!['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft'].includes(event.key)) return;
  const current = event.target as HTMLButtonElement;
  const inCategories = current.hasAttribute('data-category');
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    if (event.target === search.value) return;
    event.preventDefault();
    if (event.key === 'ArrowRight') entries[0]?.focus();
    else panel.value?.querySelector<HTMLButtonElement>('[data-category][aria-pressed=true]')?.focus();
    return;
  }
  event.preventDefault();
  const items = inCategories ? [...panel.value!.querySelectorAll<HTMLButtonElement>('[data-category]')] : entries;
  const index = items.indexOf(current);
  const next = index < 0 ? (event.key === 'ArrowDown' ? 0 : items.length - 1) : index + (event.key === 'ArrowDown' ? 1 : -1);
  (items[next] ?? search.value)?.focus();
}
function open() {
  const el = panel.value!;
  const doc = el.ownerDocument.documentElement;
  query.value = category.value = '';
  if (!el.matches(':popover-open')) el.showPopover();
  const { x, y } = props.menu;
  const left = x + el.offsetWidth + 10 > doc.clientWidth ? x - el.offsetWidth - 3 : x + 3;
  el.style.left = `${Math.max(6, left)}px`;
  el.style.top = `${Math.max(6, Math.min(y, doc.clientHeight - el.offsetHeight - 6))}px`;
  search.value!.focus({ preventScroll: true });
}
watch(() => props.menu, open, { flush: 'post' });
const listeners = new AbortController();
onMounted(() => {
  open();
  const view = panel.value!.ownerDocument.defaultView!;
  for (const name of ['blur', 'resize']) view.addEventListener(name, dismiss, { signal: listeners.signal });
});
onBeforeUnmount(() => listeners.abort());
</script>

<template>
  <div ref="panel" class="tick-menu-panel" role="menu" aria-label="积木菜单" popover="auto"
    @toggle="!panel?.matches(':popover-open') && dismiss()" @contextmenu.prevent.stop @keydown.stop="key">
    <header>
      <strong>{{ menu.title }}</strong>
      <template v-if="menu.block">
        <button type="button" role="menuitem" @click="emit('choose', menu.block)">移动</button>
        <button type="button" role="menuitem" class="danger" @click="emit('remove', menu.block.id)">删除</button>
      </template>
    </header>
    <input ref="search" v-model="query" type="search" class="input" placeholder="搜索积木" aria-label="搜索菜单积木" />
    <div class="choices">
      <div v-if="!query.trim()" class="categories">
        <button v-for="group in groups" :key="group.name" type="button" data-category role="menuitem"
          :aria-pressed="group.name === matches[0]?.name" @focus="category = group.name" @click="category = group.name">
          {{ group.name }}
        </button>
      </div>
      <div ref="results" class="results">
        <section v-for="group in matches" :key="group.name" :aria-label="group.name">
          <small v-if="query.trim()">{{ group.name }}</small>
          <button v-for="item in group.items" :key="item.name" type="button" role="menuitem" :data-family="blockFamily(item.source.kind)"
            @click="emit('choose', item.source)">{{ item.name }}</button>
        </section>
        <small v-if="!matches.length">未找到积木</small>
      </div>
    </div>
  </div>
</template>

<style scoped>
.tick-menu-panel {
  position: fixed; inset: auto; margin: 0; box-sizing: border-box;
  width: min(342px, 100vw - 12px); height: min(370px, 100dvh - 12px); padding: 9px;
  border: 1px solid var(--line2); border-radius: var(--radius2); background: var(--glass-base, var(--panel));
  color: var(--text); box-shadow: var(--glass-shadow-modal, var(--elev-2)); font: 13px/1.35 var(--font-sans, system-ui);
}
.tick-menu-panel:popover-open { display: flex; flex-direction: column; gap: 7px; }
header, .choices { display: flex; align-items: center; gap: 5px; }
header { min-height: 28px; }
strong { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding-left: 5px; }
input { width: 100%; flex: none; }
.choices { flex: 1; min-height: 0; align-items: stretch; }
.categories, .results { overflow: auto; overscroll-behavior: contain; scrollbar-width: thin; }
.categories { width: 33%; border-right: 1px solid var(--line); padding-right: 5px; }
.results { flex: 1; }
small { display: block; padding: 7px; color: var(--muted); }
button { display: flex; align-items: center; gap: 8px; text-align: left; padding: 6px 8px; border: 0; border-radius: var(--radius3); background: transparent; font: inherit; color: inherit; cursor: pointer; overflow-wrap: anywhere; }
.choices button { width: 100%; min-height: 32px; }
button.danger { color: var(--danger); }
button:hover, button:focus-visible { background: var(--hover-veil, var(--panel2)); }
button[aria-pressed=true] { background: color-mix(in srgb, var(--accent) 16%, transparent); color: var(--accent-text, var(--text)); }
.results button::before { content: ''; flex: none; width: 8px; height: 8px; background: var(--family-color); border-radius: 2px; }
</style>
