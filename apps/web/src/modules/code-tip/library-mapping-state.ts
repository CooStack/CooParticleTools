import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { readTextFile } from './utils.ts';

interface PanelCollectionOptions<T extends { id: string }> {
  storageKey: string;
  property: 'libs' | 'mappings';
  initial: unknown;
  normalize(raw: unknown): T[];
  create(): T;
  change(items: T[]): void;
  importError: string;
  loadWarning: string;
}

function propertyValue(value: unknown, property: string): unknown {
  return value && typeof value === 'object' && property in value
    ? (value as Record<string, unknown>)[property] : undefined;
}

export function readPanelCollection<T>(
  storage: Pick<Storage, 'getItem'>, key: string, property: string,
  normalize: (raw: unknown) => T[], warning: string
): T[] {
  try {
    const raw = storage.getItem(key);
    return raw ? normalize(propertyValue(JSON.parse(raw) as unknown, property)) : [];
  } catch (error) {
    console.warn(warning, error);
    return [];
  }
}

export function parsePanelImport<T>(
  text: string, property: string, normalize: (raw: unknown) => T[], error: string
): T[] {
  const raw = propertyValue(JSON.parse(text) as unknown, property);
  if (!Array.isArray(raw)) throw new Error(error);
  return normalize(raw);
}

export function usePanelCollection<T extends { id: string }>(options: PanelCollectionOptions<T>) {
  // shallowRef keeps the generic item type intact; all edits replace the array.
  const stored = readPanelCollection(localStorage, options.storageKey, options.property, options.normalize, options.loadWarning);
  const items = shallowRef<T[]>(stored.length ? stored : options.normalize(options.initial));
  const selectedId = ref(items.value[0]?.id || '');
  const selected = computed(() => items.value.find(item => item.id === selectedId.value) || null);
  const visible = ref(true);
  let disposed = false;
  let importVersion = 0;

  function getItems(): T[] {
    return items.value.map(item => ({ ...item }));
  }
  function refresh(): void {
    if (disposed) return;
    localStorage.setItem(options.storageKey, JSON.stringify({ [options.property]: options.normalize(items.value) }));
    options.change(getItems());
  }
  function setItems(raw: unknown): void {
    if (disposed) return;
    importVersion++;
    items.value = options.normalize(raw);
    selectedId.value = items.value[0]?.id || '';
    refresh();
  }
  function select(id: string): void {
    if (!disposed) selectedId.value = id;
  }
  function add(): void {
    if (disposed) return;
    const next = options.create();
    items.value = [...items.value, next];
    selectedId.value = next.id;
    refresh();
  }
  function remove(): void {
    if (disposed) return;
    const index = items.value.findIndex(item => item.id === selectedId.value);
    if (index < 0) return;
    items.value = items.value.filter((_, i) => i !== index);
    selectedId.value = items.value[index]?.id || items.value[index - 1]?.id || '';
    refresh();
  }
  function update(id: string, patch: Partial<T>): void {
    if (disposed) return;
    items.value = items.value.map(item => item.id === id ? { ...item, ...patch } : item);
    refresh();
  }
  async function importFile(event: Event): Promise<void> {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    const file = input.files?.[0];
    input.value = '';
    if (!file || disposed) return;
    const version = ++importVersion;
    try {
      const text: unknown = await readTextFile(file);
      if (disposed || version !== importVersion) return;
      if (typeof text !== 'string') throw new Error(options.importError);
      setItems(parsePanelImport(text, options.property, options.normalize, options.importError));
    } catch (error) {
      if (!disposed && version === importVersion) {
        alert(error instanceof Error ? error.message : options.importError);
      }
    }
  }
  function dispose(): void {
    disposed = true;
    importVersion++;
    visible.value = false;
  }
  onMounted(refresh);
  onBeforeUnmount(dispose);
  return { items, selectedId, selected, visible, getItems, setItems, select, add, remove, update, refresh, importFile, dispose };
}
