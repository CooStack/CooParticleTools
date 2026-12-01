<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import { applyGeneratorExpressionCompletion } from '../modules/generator/expression-runtime.js';
import { tickVectorTypes, type TickVariable } from '../modules/tick-actions.ts';

const props = defineProps<{ modelValue: string; symbols: TickVariable[]; label: string }>();
const emit = defineEmits<{ commit: [value: string] }>();
const id = useId();
const field = ref<HTMLInputElement>();
const value = ref(props.modelValue);
const prefix = ref('');
const memberOf = ref('');
const open = ref(false);
const active = ref(0);
const composing = ref(false);
const placement = ref<Record<string, string>>({});
const choices = computed(() => {
  const items = memberOf.value
    ? tickVectorTypes.includes(props.symbols.find(symbol => symbol.name === memberOf.value)?.type || '')
      ? ['x', 'y', 'z'].map(name => ({ name, type: props.symbols.find(symbol => symbol.name === memberOf.value)?.type === 'Vector3f' ? 'Float' : 'Double' }))
      : []
    : props.symbols;
  return items.filter(item => item.name.toLowerCase().startsWith(prefix.value.toLowerCase()));
});
const visible = computed(() => open.value && !!choices.value.length);
watch(() => props.modelValue, next => {
  if (document.activeElement !== field.value) value.value = next;
});

function place() {
  if (!field.value || !visible.value) return;
  const bounds = field.value.getBoundingClientRect();
  const width = Math.min(280, innerWidth - 16);
  const below = innerHeight - bounds.bottom - 12;
  const above = bounds.top - 12;
  const flip = below < 120 && above > below;
  placement.value = {
    width: `${width}px`,
    left: `${Math.max(8, Math.min(bounds.left, innerWidth - width - 8))}px`,
    maxHeight: `${Math.max(32, Math.min(210, flip ? above : below))}px`,
    ...(flip ? { bottom: `${innerHeight - bounds.top + 4}px` } : { top: `${bounds.bottom + 4}px` })
  };
}

function complete(force = false) {
  const input = field.value;
  if (!input || composing.value) return;
  const before = input.value.slice(0, input.selectionStart ?? 0);
  const member = /([A-Za-z_]\w*)\.([A-Za-z_]\w*)?$/.exec(before);
  memberOf.value = member?.[1] || '';
  prefix.value = member ? member[2] || '' : /[A-Za-z_]\w*$/.exec(before)?.[0] || '';
  open.value = force || !!member || !!prefix.value;
  active.value = 0;
  place();
}

function input(event: Event) {
  value.value = (event.target as HTMLInputElement).value;
  complete();
}

function insert(name: string) {
  const input = field.value;
  if (!input) return;
  const next = applyGeneratorExpressionCompletion(value.value, input.selectionStart, input.selectionEnd, { label: name });
  value.value = next.value;
  open.value = false;
  void nextTick(() => input.setSelectionRange(next.selectionStart, next.selectionEnd));
}

function commit() {
  open.value = false;
  if (value.value.trim() !== props.modelValue.trim()) emit('commit', value.value.trim());
}

function keydown(event: KeyboardEvent) {
  event.stopPropagation();
  if (event.isComposing || composing.value) return;
  if (event.ctrlKey && event.code === 'Space') {
    event.preventDefault();
    complete(true);
  } else if (event.key === 'Escape' && visible.value) {
    event.preventDefault();
    open.value = false;
  } else if (visible.value && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
    event.preventDefault();
    const offset = event.key === 'ArrowDown' ? 1 : -1;
    active.value = (active.value + offset + choices.value.length) % choices.value.length;
    document.getElementById(`${id}-${active.value}`)?.scrollIntoView({ block: 'nearest' });
  } else if (visible.value && (event.key === 'Enter' || (event.key === 'Tab' && !event.shiftKey))) {
    event.preventDefault();
    const item = choices.value[active.value];
    if (item) insert(item.name);
  } else if (event.key === 'Enter') {
    event.preventDefault();
    field.value?.blur();
  }
}

onMounted(() => {
  window.addEventListener('scroll', place, true);
  window.addEventListener('resize', place);
});
onBeforeUnmount(() => {
  window.removeEventListener('scroll', place, true);
  window.removeEventListener('resize', place);
});
</script>

<template>
  <input ref="field" class="input tick-expression-field nodrag" type="text" :value="value" :aria-label="label"
    role="combobox" aria-autocomplete="list" :aria-expanded="visible" :aria-controls="visible ? id : undefined"
    :aria-activedescendant="visible ? `${id}-${active}` : undefined" spellcheck="false" autocomplete="off"
    @input="input" @keydown="keydown" @click="complete()" @blur="commit"
    @compositionstart="composing = true; open = false" @compositionend="composing = false; input($event)" />
  <Teleport to="body">
    <div v-if="visible" :id="id" class="tick-completions" :style="placement" role="listbox" aria-label="表达式补全">
      <button v-for="(item, index) in choices" :id="`${id}-${index}`" :key="item.name" class="tick-completion" type="button"
        role="option" tabindex="-1" :aria-selected="active === index" @pointerenter="active = index"
        @mousedown.prevent @click="insert(item.name)"><span>{{ item.name }}</span><small>{{ item.type }}</small></button>
    </div>
  </Teleport>
</template>

<style scoped>
.tick-expression-field { inline-size: 100%; min-inline-size: 0; font-family: ui-monospace, Consolas, monospace; }
.tick-completions { position: fixed; z-index: 1500; display: grid; overflow: auto; border: 1px solid var(--line2, var(--line)); border-radius: var(--radius-sm, 6px); color: var(--text); background: var(--glass-base, var(--panel, #151a20)); box-shadow: var(--elev-2); }
.tick-completion { display: flex; justify-content: space-between; gap: 8px; min-block-size: 30px; padding: 4px 8px; border: 0; color: inherit; background: transparent; font-family: ui-monospace, Consolas, monospace; text-align: start; }
.tick-completion > span { overflow: hidden; text-overflow: ellipsis; }
.tick-completion > small { color: var(--text-soft); }
.tick-completion[aria-selected="true"] { background: color-mix(in srgb, var(--accent) 16%, transparent); }
</style>
