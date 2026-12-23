<script lang="ts">
import type { TickAction, TickVariable } from '../modules/tick-actions.ts';
import type { TickBlockLayout, TickGap, TickSocket } from '../modules/tick-blocks.ts';
import type { TickFieldEditor } from './TickNodeFields.vue';

export interface BlockSource { kind: string; id?: string; symbol?: TickVariable; template?: string }
export interface BlockTools {
  layout: TickBlockLayout;
  editor: TickFieldEditor;
  moving?: string;
  picking?: 'value' | 'statement';
  number: (id: string) => number;
  select: (id: string) => void;
  begin: (event: PointerEvent, source: BlockSource) => void;
  pick: (source: BlockSource, event: MouseEvent) => void;
  drop: (destination: TickGap | TickSocket) => void;
  remove: (id: string) => void;
}

export function blockFamily(kind: string) {
  if (kind === TICK_ENTRY) return 'event';
  if (isTickLoop(kind) || isTickTerminal(kind) || kind === 'branch') return 'control';
  if (isTickAssignment(kind) || kind === 'local' || kind === 'value') return 'variable';
  return isTickDataNode(kind) ? 'operation' : 'action';
}
</script>

<script setup lang="ts">
import { computed } from 'vue';
import { TICK_ENTRY, isTickLoop, isTickTerminal, isTickDataNode, isTickAssignment } from '../modules/tick-actions.ts';
import SharedIcon from './SharedIcon.vue';
import TickNodeFields from './TickNodeFields.vue';

const props = defineProps<{ action: TickAction; tools: BlockTools; ports: Map<string, HTMLElement> }>();
const id = computed(() => props.action.id!);
const source = computed(() => ({ id: id.value, kind: props.action.kind }));
const shared = computed(() => props.tools.layout.shared.has(id.value));
const name = computed(() => {
  const { action, tools } = props;
  if (action.kind === 'value' && tools.editor.scopeFor(action).some(symbol => symbol.name === action.expressions?.value)) {
    return `读取 ${action.expressions!.value}`;
  }
  return tools.editor.label(action.kind);
});
</script>

<template>
  <div class="piece-shell" :class="{ 'piece-moving': tools.moving === id }" @pointerdown.stop @mousedown.stop
    @focusin.stop="tools.select(id)" @click.stop="tools.select(id)">
    <div class="piece-head">
      <button v-if="id !== TICK_ENTRY && !shared" type="button" class="piece-icon piece-grip" :aria-label="`移动${name}`"
        title="拖动，或点击后选择新位置" :aria-pressed="tools.moving === id"
        @pointerdown="tools.begin($event, source)" @click.stop="tools.pick(source, $event)"><SharedIcon name="move" /></button>
      <button type="button" class="piece-label" :title="`${name} · 拖动平移画布`" @click="tools.select(id)">
        <SharedIcon v-if="id === TICK_ENTRY" name="repeat" />
        <span>{{ name }}</span>
      </button>
      <span v-if="shared" class="piece-meta">共用</span>
      <span v-if="tools.editor.dataTypes[id]" class="piece-meta">{{ tools.editor.dataTypes[id] }}</span>
      <span v-if="action.from || action.until !== -1" class="piece-meta">{{ action.from }}–{{ action.until === -1 ? '∞' : action.until }}</span>
      <span class="piece-number" title="节点编号，执行顺序从上到下">#{{ tools.number(id) }}</span>
      <button v-if="tools.editor.hasTickRange(action.kind)" class="piece-icon" type="button" aria-label="Tick 范围" title="Tick 范围"
        :aria-pressed="tools.editor.rangeId === id" @click="tools.editor.toggleRange(id)"><SharedIcon name="settings-2" /></button>
      <button v-if="id !== TICK_ENTRY && !shared" class="piece-icon piece-delete" type="button" :aria-label="`删除${name}`"
        title="删除积木" @click.stop="tools.remove(id)"><SharedIcon name="trash" /></button>
    </div>
    <div class="piece-fields">
      <TickNodeFields :action="action" :editor="tools.editor" :ports="ports" @select="tools.select(id)">
        <template #socket="{ port }">
          <button v-if="tools.picking === 'value'" class="socket-insert" type="button" :aria-label="`放入${port.label}`"
            @click.stop="tools.drop({ owner: id, key: port.key })">放入</button>
        </template>
        <template #linked="{ id: input }">
          <span class="piece-reference">{{ tools.layout.shared.has(input) ? '共用 ' : '' }}#{{ tools.number(input) }} · {{ tools.editor.label(tools.editor.byId.get(input)!.kind) }}</span>
        </template>
      </TickNodeFields>
    </div>
  </div>
</template>

<style scoped>
.piece-shell { color: var(--text); font: 13px/1.35 var(--font-ui, system-ui); white-space: normal; text-align: start; }
.piece-moving { outline: 2px dashed var(--family-color); outline-offset: -2px; }
.piece-head { display: flex; align-items: center; gap: 4px; min-block-size: 35px; padding: 3px 8px; cursor: grab; touch-action: none; user-select: none; }
.piece-icon, .piece-label, .socket-insert { font: inherit; font-size: 13px; cursor: pointer; color: var(--text); border: 0; background: none; border-radius: var(--radius3); }
.piece-icon { display: inline-grid; place-items: center; flex: none; padding: 5px; }
.piece-icon:hover, .piece-icon[aria-pressed="true"] { background: var(--hover-veil, var(--panel2)); color: var(--family-color); }
.piece-delete:hover { color: var(--danger); }
.piece-grip { cursor: grab; touch-action: none; user-select: none; }
.piece-grip:active { cursor: grabbing; }
.piece-label { display: flex; align-items: center; gap: 8px; text-align: left; font-weight: 650; padding: 4px; min-width: 0; margin-inline-end: auto; cursor: grab; }
.piece-label span, .piece-meta { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.piece-meta, .piece-number, .piece-reference { font-size: 11px; padding-inline: 3px; color: var(--text-soft, var(--muted)); }
.piece-number { font-family: var(--font-mono, monospace); }
.piece-fields { display: flex; align-items: flex-end; flex-wrap: wrap; gap: 6px; padding: 0 10px 9px; }
.piece-fields:empty { display: none; }
.piece-fields > :deep(.flow-node-field), .piece-fields > :deep(.flow-parameter), .piece-fields > :deep(.flow-tick-range) {
  flex: 1 1 134px; min-inline-size: 0; margin: 0; padding: 0;
}
.piece-fields > :deep(.flow-parameter--linked), .piece-fields > :deep(.flow-tick-range), .piece-fields > :deep(.flow-parameter:has(.vector-input)) { flex-basis: 100%; }
.piece-fields > :deep(.flow-node-field) { grid-template-columns: minmax(0, 1fr); gap: 4px; }
.piece-fields > :deep(.flow-node-field > span:first-child) { display: flex; align-items: center; min-block-size: 24px; font-size: 12px; color: var(--text-soft, var(--muted)); }
.piece-fields :deep(.input), .piece-fields :deep(.cp-select) { max-inline-size: 100%; min-inline-size: 0; }
.socket-insert { padding: 2px 6px; background: var(--panel); font-size: 12px; }
.socket-insert:hover { color: var(--accent-text, var(--accent)); }
</style>
