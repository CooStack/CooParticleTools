<template>
  <div class="numeric-input" :class="{ 'numeric-input--disabled': disabled }">
    <input
      ref="inputRef"
      class="numeric-input__field input"
      :value="draftValue"
      :type="inputType"
      :disabled="disabled"
      :placeholder="placeholder"
      :aria-label="ariaLabel"
      :inputmode="integer || long ? 'numeric' : 'decimal'"
      :step="step || 'any'"
      :min="min"
      :max="max"
      :role="long ? undefined : 'spinbutton'"
      :aria-valuenow="long || !Number.isFinite(Number(draftValue)) ? undefined : String(Number(draftValue))"
      :aria-valuemin="long || min === undefined ? undefined : Number(min)"
      :aria-valuemax="long || max === undefined ? undefined : Number(max)"
      autocomplete="off"
      @input="handleInput"
      @blur="commit"
      @keydown="handleKeydown"
    />
    <div
      class="numeric-input__stepper"
      :class="{ 'numeric-input__stepper--disabled': !canStep }"
      role="presentation"
      aria-hidden="true"
      @pointerdown="startStepperScrub"
      @pointerup="finishScrub"
      @pointercancel="cancelPointerScrub"
      @lostpointercapture="cancelPointerScrub"
      @contextmenu.prevent
    >
      <span class="numeric-input__step numeric-input__step--up"><svg viewBox="0 0 12 12"><path d="m2.2 7.6 3.8-3.8 3.8 3.8" /></svg></span>
      <span class="numeric-input__step numeric-input__step--down"><svg viewBox="0 0 12 12"><path d="m2.2 4.4 3.8 3.8 3.8-3.8" /></svg></span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, inject, onBeforeUnmount, ref, watch, type PropType } from 'vue';
import { beginNumericScrub } from '../modules/controls/numeric-scrub.ts';
import { calculateGeneratorNumericScrubValue, normalizeGeneratorLongValue } from '../modules/generator/parameter-values.ts';

type NumericValue = string | number;
interface ScrubState {
  handle: HTMLElement;
  pointerId: number;
  startY: number;
  startDraft: string;
  startModelValue: NumericValue;
  active: boolean;
  finishHistory?: () => void;
}

const props = defineProps({
  modelValue: { type: [String, Number], default: '' },
  step: { type: [String, Number], default: 0.01 },
  min: { type: [String, Number], default: undefined },
  max: { type: [String, Number], default: undefined },
  integer: { type: Boolean, default: false },
  long: { type: Boolean, default: false },
  scrub: { type: Boolean, default: true },
  disabled: { type: Boolean, default: false },
  placeholder: { type: String, default: '' },
  ariaLabel: { type: String, default: '' },
  normalizeInput: { type: Function as PropType<(value: NumericValue) => NumericValue>, default: undefined }
});

const emit = defineEmits<{
  'update:modelValue': [value: NumericValue];
  commit: [value: NumericValue];
}>();
const inputRef = ref<HTMLInputElement | null>(null);
const draftValue = ref(String(props.modelValue ?? ''));
const editing = ref(false);
const beginScrubHistory = inject(beginNumericScrub, undefined);
let scrubState: ScrubState | null = null;
let scrubWindow: Window | null = null;

const inputType = computed(() => props.long ? 'text' : 'number');
const canStep = computed(() => props.scrub && !props.disabled && isNumericDraft(draftValue.value));

watch(() => props.modelValue, (value) => {
  if (!editing.value && !scrubState) {
    draftValue.value = String(value ?? '');
  }
});

function handleInput(event: Event): void {
  if (!(event.target instanceof HTMLInputElement)) return;
  editing.value = true;
  const value = event.target.value;
  draftValue.value = String(props.normalizeInput ? props.normalizeInput(value) : value);
  if (props.normalizeInput) event.target.value = draftValue.value;
  emit('update:modelValue', draftValue.value);
}

function normalizedValue(value: NumericValue): NumericValue {
  const text = String(value ?? '').trim();
  if (!text) return '';
  const numeric = Number(text);
  if (!Number.isFinite(numeric)) return text;
  if (props.long) return normalizeGeneratorLongValue(text);
  if (props.integer) return Math.trunc(numeric);
  return numeric;
}

function isNumericDraft(value: NumericValue): boolean {
  return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(String(value ?? '').trim());
}

function scrubStep(): number {
  const numericStep = Math.abs(Number(props.step));
  if (props.integer) return Math.max(Number.isFinite(numericStep) && numericStep > 0 ? numericStep : 1, 1);
  return Number.isFinite(numericStep) && numericStep > 0 ? numericStep : 0.01;
}

function commit(): void {
  if (scrubState || !editing.value) return;
  commitValue(normalizedValue(draftValue.value));
}

function commitValue(value: NumericValue): void {
  draftValue.value = String(value);
  editing.value = false;
  emit('update:modelValue', value);
  emit('commit', value);
}

function stepValue(direction: number): void {
  if (props.disabled || !canStep.value) return;
  const next = calculateGeneratorNumericScrubValue(Number(draftValue.value), direction, {
    step: scrubStep(),
    min: props.min,
    max: props.max
  });
  commitValue(normalizedValue(next));
}

function startStepperScrub(event: PointerEvent): void {
  const handle = event.currentTarget;
  if (event.button !== 0 || !canStep.value || scrubState || !(handle instanceof HTMLElement)) return;
  event.preventDefault();
  handle.setPointerCapture?.(event.pointerId);
  scrubState = {
    handle,
    pointerId: event.pointerId,
    startY: event.clientY,
    startDraft: draftValue.value,
    startModelValue: props.modelValue,
    active: false
  };
  scrubWindow = inputRef.value?.ownerDocument.defaultView || window;
  scrubWindow.addEventListener('pointermove', moveScrub);
  scrubWindow.addEventListener('pointerup', finishScrub);
  scrubWindow.addEventListener('pointercancel', cancelPointerScrub);
  scrubWindow.addEventListener('keydown', cancelScrubOnEscape, true);
  scrubWindow.addEventListener('blur', cancelScrub);
}

function moveScrub(event: PointerEvent): void {
  const state = scrubState;
  if (!state || event.pointerId !== state.pointerId) return;
  const pixels = state.startY - event.clientY;
  if (!state.active && Math.abs(pixels) < 2) return;
  state.active = true;
  event.preventDefault();
  const scale = event.shiftKey ? 0.1 : (event.ctrlKey || event.metaKey) ? 10 : 1;
  const next = calculateGeneratorNumericScrubValue(Number(state.startDraft), pixels, {
    step: scrubStep(),
    min: props.min,
    max: props.max,
    scale
  });
  const value = normalizedValue(next);
  const backAtStart = value === normalizedValue(state.startDraft);
  const draft = backAtStart ? state.startDraft : String(value);
  if (draft === draftValue.value) return;
  state.finishHistory ??= beginScrubHistory?.(cancelScrub);
  draftValue.value = draft;
  emit('update:modelValue', backAtStart ? state.startModelValue : value);
}

function clearScrub(state: ScrubState): void {
  scrubState = null;
  scrubWindow?.removeEventListener('pointermove', moveScrub);
  scrubWindow?.removeEventListener('pointerup', finishScrub);
  scrubWindow?.removeEventListener('pointercancel', cancelPointerScrub);
  scrubWindow?.removeEventListener('keydown', cancelScrubOnEscape, true);
  scrubWindow?.removeEventListener('blur', cancelScrub);
  scrubWindow = null;
  if (state.handle.hasPointerCapture?.(state.pointerId)) state.handle.releasePointerCapture(state.pointerId);
}

function finishScrub(event: PointerEvent): void {
  const state = scrubState;
  if (!state || event.pointerId !== state.pointerId) return;
  clearScrub(state);
  if (!state.active) return;
  event.preventDefault();
  if (draftValue.value !== state.startDraft) commitValue(normalizedValue(draftValue.value));
  state.finishHistory?.();
}

function cancelScrub(): void {
  const state = scrubState;
  if (!state) return;
  clearScrub(state);
  if (draftValue.value !== state.startDraft) {
    draftValue.value = state.startDraft;
    emit('update:modelValue', state.startModelValue);
  }
  state.finishHistory?.();
}

function cancelPointerScrub(event: PointerEvent): void {
  if (event.pointerId === scrubState?.pointerId) cancelScrub();
}

function cancelScrubOnEscape(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return;
  event.preventDefault();
  event.stopImmediatePropagation();
  cancelScrub();
}

function handleKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter') {
    event.preventDefault();
    commit();
    return;
  }
  if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    if (!canStep.value) return;
    event.preventDefault();
    if (!scrubState) stepValue(event.key === 'ArrowUp' ? 1 : -1);
  }
}

onBeforeUnmount(cancelScrub);

</script>

<style scoped>
.numeric-input {
  position: relative;
  display: flex;
  min-width: 0;
  width: 100%;
}

.numeric-input__field {
  width: 100%;
  min-width: 0;
  padding-right: 27px;
  appearance: textfield;
}

.numeric-input__field::-webkit-inner-spin-button,
.numeric-input__field::-webkit-outer-spin-button {
  margin: 0;
  appearance: none;
}

.numeric-input__stepper {
  position: absolute;
  top: 1px;
  right: 1px;
  bottom: 1px;
  display: grid;
  grid-template-rows: 1fr 1fr;
  width: 24px;
  overflow: hidden;
  border-left: 1px solid var(--line, rgba(255, 255, 255, 0.1));
  border-radius: 0 var(--radius3, 10px) var(--radius3, 10px) 0;
  color: var(--muted, #808b99);
  cursor: ns-resize;
  touch-action: none;
}

.numeric-input__step {
  display: grid;
  place-items: center;
  min-height: 0;
  background: color-mix(in srgb, var(--card2, #181f26) 82%, transparent);
  transition: background var(--speed, 140ms) ease, color var(--speed, 140ms) ease;
}

.numeric-input__step + .numeric-input__step {
  border-top: 1px solid var(--line, rgba(255, 255, 255, 0.08));
}

.numeric-input__stepper:hover:not(.numeric-input__stepper--disabled) {
  color: var(--text, #ecf0f5);
}

.numeric-input__stepper:hover:not(.numeric-input__stepper--disabled) .numeric-input__step {
  background: color-mix(in srgb, var(--accent, #8fa7b8) 14%, var(--card2, #181f26));
}

.numeric-input__stepper--disabled {
  cursor: default;
  opacity: 0.4;
}

.numeric-input__step svg {
  width: 11px;
  height: 11px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}
</style>
