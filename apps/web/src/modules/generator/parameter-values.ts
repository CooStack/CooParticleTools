export interface GeneratorVector { x: number; y: number; z: number }
export interface NumericLimits { min?: string | number; max?: string | number }
export interface NumericScrubOptions extends NumericLimits { step?: string | number; scale?: number }
export interface DeferredValueCommit<Value, Target = undefined> {
  schedule(value: Value, target: Target): void;
  flush(): void;
  cancel(): void;
  isPending(): boolean;
}

export type GeneratorTimerHandle = ReturnType<typeof globalThis.setTimeout> | number;
export interface DeferredValueCommitOptions {
  delay?: number;
  setTimeoutFn?: (callback: () => void, delay: number) => GeneratorTimerHandle;
  clearTimeoutFn?: (timer: GeneratorTimerHandle) => void;
}

const VALUE_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
const LONG_PATTERN = /^-?\d+$/;
const LONG_MIN = -9223372036854775808n;
const LONG_MAX = 9223372036854775807n;
const VECTOR_PATTERN = /^[A-Za-z0-9_]+\s*\(([^)]+)\)$/;
const VECTOR_AXES = ['x', 'y', 'z'] as const;
const VECTOR_TYPES = new Set(['Vec3', 'RelativeLocation', 'Vector3f']);
const BINDING_TYPES = new Map([
  ['int', 'Int'], ['long', 'Long'], ['float', 'Float'], ['number', 'Double'],
  ['boolean', 'Boolean'], ['string', 'String'], ['vec3', 'Vec3'], ['vector', 'Vec3'],
  ['relative', 'RelativeLocation'], ['vector3f', 'Vector3f'], ['color', 'Vector3f']
]);

export function isGeneratorValueName(value: unknown): boolean {
  return VALUE_NAME_PATTERN.test(String(value || ''));
}

export function filterGeneratorValueNameInput(value: unknown): string {
  return String(value || '').replace(/[^A-Za-z0-9_]/g, '').replace(/^\d+/, '');
}

export function generatorBindingType(valueType = 'number'): string {
  return BINDING_TYPES.get(String(valueType || 'number')) || '';
}

export function generatorVectorConversionTarget(actual: string, expected: string[]): string {
  if (expected.includes(actual)) return '';
  if (actual === 'RelativeLocation' && expected.includes('Vec3')) return 'Vec3';
  if (actual === 'Vec3' && expected.includes('RelativeLocation')) return 'RelativeLocation';
  return '';
}

export function filterGeneratorBindingsByType<T extends { type?: unknown }>(
  items: Iterable<T> | ArrayLike<T> = [], valueType = 'number'
): T[] {
  const expected = generatorBindingType(valueType);
  if (!expected) return [];
  return Array.from(items || []).filter(item => {
    const type = String(item?.type || '');
    return type === expected || type === 'Int' && expected === 'Double' || !!generatorVectorConversionTarget(type, [expected]);
  });
}

export function isGeneratorVectorType(type: unknown): boolean {
  return VECTOR_TYPES.has(String(type || ''));
}

export function normalizeGeneratorLongValue(value: unknown, fallback: unknown = '0'): string {
  const text = String(value ?? '').trim().replace(/[lL]$/, '');
  if (!LONG_PATTERN.test(text)) return normalizeLongFallback(fallback);
  try {
    const parsed = BigInt(text);
    return parsed < LONG_MIN || parsed > LONG_MAX ? normalizeLongFallback(fallback) : parsed.toString();
  } catch {
    return normalizeLongFallback(fallback);
  }
}

function normalizeLongFallback(fallback: unknown): string {
  const text = String(fallback ?? '0').trim().replace(/[lL]$/, '');
  try {
    if (!LONG_PATTERN.test(text)) return '0';
    const parsed = BigInt(text);
    return parsed >= LONG_MIN && parsed <= LONG_MAX ? parsed.toString() : '0';
  } catch {
    return '0';
  }
}

function finiteNumber(value: unknown): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
}

export function parseGeneratorVectorValue(type: string, rawValue: unknown): GeneratorVector {
  const fallback = { x: 0, y: 0, z: 0 };
  if (!isGeneratorVectorType(type)) return fallback;
  const match = String(rawValue || '').trim().match(VECTOR_PATTERN);
  if (!match || match[1].split(',').length < 3) return fallback;
  // Match the binding parser's object/array handling after literal validation,
  // including objects with a custom string conversion.
  if (Array.isArray(rawValue)) {
    return { x: finiteNumber(rawValue[0]), y: finiteNumber(rawValue[1]), z: finiteNumber(rawValue[2]) };
  }
  if (rawValue && typeof rawValue === 'object') {
    return {
      x: finiteNumber('x' in rawValue ? rawValue.x : undefined),
      y: finiteNumber('y' in rawValue ? rawValue.y : undefined),
      z: finiteNumber('z' in rawValue ? rawValue.z : undefined)
    };
  }
  const parts = match[1].split(',').map(value => String(value ?? '').trim().replace(/[fFdDlL]$/g, ''));
  return { x: finiteNumber(parts[0]), y: finiteNumber(parts[1]), z: finiteNumber(parts[2]) };
}

export function formatGeneratorVectorValue(
  type: string, components: Partial<Record<keyof GeneratorVector, unknown>> = {}
): string {
  if (!isGeneratorVectorType(type)) return '';
  const values = VECTOR_AXES.map(axis => {
    const safe = finiteNumber(components[axis]);
    const rounded = Math.abs(safe) < 0.0000005 ? 0 : Number(safe.toFixed(6));
    const literal = Number.isInteger(rounded) ? `${rounded}.0` : String(rounded);
    return type === 'Vector3f' ? `${literal}F` : literal;
  });
  return `${type}(${values.join(', ')})`;
}

export function normalizeGeneratorVectorValue(type: string, rawValue: unknown): string {
  if (!isGeneratorVectorType(type)) return '';
  const text = String(rawValue ?? '').trim();
  if (!VECTOR_PATTERN.test(text)) return formatGeneratorVectorValue(type, { x: 0, y: 0, z: 0 });
  return formatGeneratorVectorValue(type, parseGeneratorVectorValue(type, text));
}

export function updateGeneratorVectorComponent(
  type: string, rawValue: unknown, axis: keyof GeneratorVector, value: string | number, limits: NumericLimits = {}
): string {
  if (!VECTOR_AXES.includes(axis)) return String(rawValue || '');
  const components = parseGeneratorVectorValue(type, rawValue);
  let next = Number(value);
  if (!Number.isFinite(next)) next = components[axis];
  // Number.isFinite deliberately does not coerce string limits in bindings.js.
  if (typeof limits.min === 'number' && Number.isFinite(limits.min)) next = Math.max(limits.min, next);
  if (typeof limits.max === 'number' && Number.isFinite(limits.max)) next = Math.min(limits.max, next);
  components[axis] = next;
  return formatGeneratorVectorValue(type, components);
}

export function createDeferredGeneratorValueCommit<Value, Target = undefined>(
  commit: (value: Value, target: Target) => void,
  options: DeferredValueCommitOptions = {}
): DeferredValueCommit<Value, Target> {
  const delay = Math.max(0, Number(options.delay) || 220);
  const setTimeoutFn = options.setTimeoutFn || globalThis.setTimeout;
  const clearTimeoutFn = options.clearTimeoutFn || globalThis.clearTimeout;
  let timer: GeneratorTimerHandle | 0 = 0;
  let pending: { value: Value; target: Target } | undefined;

  function clearTimer() {
    if (!timer) return;
    clearTimeoutFn(timer);
    timer = 0;
  }

  function flush() {
    clearTimer();
    if (!pending) return;
    const { value, target } = pending;
    pending = undefined;
    commit(value, target);
  }

  return {
    schedule(value, target) {
      pending = { value, target };
      clearTimer();
      timer = setTimeoutFn(() => {
        const completedTimer = timer;
        timer = 0;
        if (completedTimer) clearTimeoutFn(completedTimer);
        flush();
      }, delay);
    },
    flush,
    cancel() {
      clearTimer();
      pending = undefined;
    },
    isPending() {
      return pending !== undefined;
    }
  };
}

export function calculateGeneratorNumericScrubValue<T extends string | number>(
  startValue: T, verticalPixels: number, options: NumericScrubOptions = {}
): T | number {
  const start = Number(startValue);
  if (!Number.isFinite(start)) return startValue;
  const rawStep = Math.abs(Number(options.step));
  const step = rawStep > 0 ? rawStep : 0.01;
  const rawScale = Number(options.scale);
  const scale = Number.isFinite(rawScale) && rawScale > 0 ? rawScale : 1;
  let next = start + Number(verticalPixels || 0) * step * scale;
  const min = Number(options.min);
  const max = Number(options.max);
  if (Number.isFinite(min)) next = Math.max(min, next);
  if (Number.isFinite(max)) next = Math.min(max, next);
  const precision = Math.min(8, Math.max(0, decimalPlaces(step) + (scale < 1 ? 1 : 0)));
  const rounded = Number(next.toFixed(precision));
  return Object.is(rounded, -0) ? 0 : rounded;
}

function decimalPlaces(value: number): number {
  const text = String(value).toLowerCase();
  if (text.includes('e-')) return Number(text.split('e-')[1]) || 0;
  return text.includes('.') ? text.length - text.indexOf('.') - 1 : 0;
}

export function generatorVectorValueToHex(rawValue: unknown): string {
  const vector = parseGeneratorVectorValue('Vector3f', rawValue);
  return rgbToHex(vector.x * 255, vector.y * 255, vector.z * 255);
}

export function generatorHexToVectorValue(hex: unknown): string {
  const rgb = hexToRgb(hex);
  return formatGeneratorVectorValue('Vector3f', {
    x: rgb.r / 255,
    y: rgb.g / 255,
    z: rgb.b / 255
  });
}

function hexToRgb(hex: unknown): { r: number; g: number; b: number } {
  const text = /^#[0-9a-fA-F]{6}$/.test(String(hex || '')) ? String(hex).slice(1) : '000000';
  const value = Number.parseInt(text, 16);
  return {
    r: (value >> 16) & 255,
    g: (value >> 8) & 255,
    b: value & 255
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (value: number) => Math.round(Math.max(0, Math.min(255, Number(value) || 0))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}
