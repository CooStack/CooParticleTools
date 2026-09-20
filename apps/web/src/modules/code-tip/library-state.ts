import { createId } from './utils.ts';
import type { TypeLibrary } from './library-types.ts';

export function normalizeLibraries(raw: unknown): TypeLibrary[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> & { name: string } =>
      !!item && typeof item === 'object' && 'name' in item && typeof item.name === 'string')
    .map((item, index) => ({
      id: typeof item.id === 'string' && item.id ? item.id : `lib-${index + 1}-${createId('dts')}`,
      name: item.name.trim() || `custom-${index + 1}.d.ts`,
      content: typeof item.content === 'string' ? item.content : '',
      enabled: item.enabled !== false
    }));
}

export function createDefaultLibrary(): TypeLibrary {
  return {
    id: createId('type-lib'),
    name: `custom-${Date.now()}.d.ts`,
    content: 'declare const demoValue: string;',
    enabled: true
  };
}
