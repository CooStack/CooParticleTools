<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
// @ts-expect-error The shared completion helpers are implemented in JavaScript.
import { applyGeneratorExpressionCompletion, filterGeneratorExpressionCompletions } from '../modules/generator/expression-runtime.js';
import type { TickVariable } from '../modules/tick-actions.ts';
import { compileTickExpression, scanTickPlaceholders, tickExpressionMembers, tickMathConstants, tickMathFunctions, type TickExpression } from '../modules/tick-expression.ts';

const props = defineProps<{ modelValue: string; symbols: TickVariable[]; label: string; placeholder?: string;
  slotTypes?: Record<number, string | undefined> }>();
const emit = defineEmits<{ commit: [value: string] }>();
const id = useId();
const field = ref<HTMLInputElement>();
const value = ref(props.modelValue);
const prefix = ref('');
const memberType = ref<string>();
const placeholderToken = ref(false);
const open = ref(false);
const active = ref(0);
const composing = ref(false);
const placement = ref<Record<string, string>>({});
type Completion = { label: string; type: string; insertText?: string; cursorOffset?: number };
const choices = computed<Completion[]>(() => {
  const type = memberType.value;
  const items: Completion[] = placeholderToken.value
    ? Array.from(new Set([1, 2, 3, ...Object.keys(props.slotTypes || {}).map(Number)]), slot => ({
      label: String(slot), type: props.slotTypes?.[slot] || '输入', insertText: String(slot)
    }))
    : type !== undefined
    ? tickExpressionMembers(type).map(label => {
      if (['x', 'y', 'z', 'size'].includes(label)) return { label, type: label === 'size' ? 'Int' : type === 'Vector3f' ? 'Float' : 'Double' };
      const component = type === 'Vector3f' ? 'Float' : 'Double';
      const result = ['length', 'lengthSquared', 'dot', 'distanceTo'].includes(label) ? component
        : ['get', 'first', 'last'].includes(label) ? type.slice(5, -1) : ['contains', 'isEmpty'].includes(label) ? 'Boolean' : type;
      const hasArgument = ['dot', 'cross', 'distanceTo', 'get', 'contains', 'append', 'take'].includes(label);
      return { label, type: result, insertText: `${label}()`, cursorOffset: hasArgument ? label.length + 1 : undefined };
    })
    : [
      ...props.symbols.map(symbol => ({ label: symbol.name, type: symbol.type })),
      ...Object.keys(tickMathConstants).filter(label => !props.symbols.some(symbol => symbol.name === label))
        .map(label => ({ label, type: 'Double' })),
      ...Object.entries(tickMathFunctions).map(([label, count]) => ({
        label, type: 'Double', insertText: `${label}(${count === 2 ? ', ' : ''})`, cursorOffset: label.length + 1
      })),
      ...['Vec3', 'RelativeLocation', 'Vector3f', 'listOf'].map(label => ({ label, type: '()', insertText: `${label}()`, cursorOffset: label.length + 1 }))
    ];
  return filterGeneratorExpressionCompletions(items, prefix.value, 24);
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
  const withoutStrings = before.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '');
  if (/["']/.test(withoutStrings)) {
    open.value = false;
    return;
  }
  const placeholder = props.slotTypes && /%(?:([1-9]\d?))?$/.exec(before);
  placeholderToken.value = !!placeholder && scanTickPlaceholders(`${before.slice(0, placeholder.index)}%99`).slots.includes(99);
  const member = /\.\s*([A-Za-z_]\w*)?$/.exec(before);
  memberType.value = member ? receiverType(before.slice(0, member.index)) : undefined;
  prefix.value = placeholderToken.value ? placeholder?.[1] || '' : member ? member[1] || '' : /\b[A-Za-z_]\w*$/.exec(before)?.[0] || '';
  open.value = force || placeholderToken.value || !!member || !!prefix.value;
  active.value = 0;
  place();
}

function receiverType(source: string) {
  const expression = source.trimEnd();
  const symbols = new Map(props.symbols.map(symbol => [symbol.name, symbol.type]));
  // Try the shortest complete receiver first, so "threshold + pos." resolves "pos".
  const slots = new Set(scanTickPlaceholders(expression).slots);
  const starts = Array.from(expression.matchAll(/%[1-9]\d?(?!\w)|\b[A-Za-z_]\w*|\(/g)).slice(-64).reverse();
  for (const match of starts) {
    if (match[0][0] === '%' && !slots.has(Number(match[0].slice(1)))) continue;
    try {
      return compileTickExpression(expression.slice(match.index), symbols, undefined, slot => {
        const type = props.slotTypes?.[slot];
        if (!type) throw new Error('Unknown input type');
        return { type, kind: 'variable', name: String(slot), args: [] } satisfies TickExpression;
      }).type;
    } catch { /* The receiver may start earlier. */ }
  }
  return '';
}

function input(event: Event) {
  value.value = (event.target as HTMLInputElement).value;
  complete();
}

function insert(item: Completion) {
  const input = field.value;
  if (!input) return;
  const trailing = input.value.slice(input.selectionEnd ?? input.value.length);
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? start;
  const from = start - prefix.value.length;
  const to = end + (trailing.match(/^\d*/)?.[0].length || 0);
  const next = placeholderToken.value
    ? { value: `${input.value.slice(0, from)}${item.label}${input.value.slice(to)}`, selectionStart: from + item.label.length, selectionEnd: from + item.label.length }
    : applyGeneratorExpressionCompletion(value.value, start, end, /^\w*\s*\(/.test(trailing) ? { label: item.label } : item);
  value.value = next.value;
  open.value = false;
  void nextTick(() => input.setSelectionRange(next.selectionStart, next.selectionEnd));
}

function commit() {
  open.value = false;
  if (value.value.trim() !== props.modelValue.trim()) emit('commit', value.value.trim());
}

function keydown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || visible.value) event.stopPropagation();
  if (event.isComposing || composing.value) return;
  if ((event.ctrlKey || event.metaKey) && event.code === 'Space') {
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
    if (item) insert(item);
  } else if (event.key === 'Enter') {
    event.preventDefault();
    field.value?.blur();
  } else if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
    void nextTick(() => complete());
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
    :placeholder="placeholder"
    role="combobox" aria-autocomplete="list" :aria-expanded="visible" :aria-controls="visible ? id : undefined"
    :aria-activedescendant="visible ? `${id}-${active}` : undefined" spellcheck="false" autocomplete="off"
    @input="input" @keydown="keydown" @click="complete()" @blur="commit"
    @compositionstart="composing = true; open = false" @compositionend="composing = false; input($event)" />
  <Teleport to="body">
    <div v-if="visible" :id="id" class="tick-completions" :style="placement" role="listbox" aria-label="表达式补全">
      <button v-for="(item, index) in choices" :id="`${id}-${index}`" :key="item.label" class="tick-completion" type="button"
        role="option" tabindex="-1" :aria-selected="active === index" @pointerenter="active = index"
        @mousedown.prevent @click="insert(item)"><span>{{ placeholderToken ? `%${item.label}` : item.insertText || item.label }}</span><small>{{ item.type }}</small></button>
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
