import { createId } from './utils.ts';
import type { TypeMapping } from './mapping-types.ts';

export function normalizeMappings(
  raw: unknown,
  makeId: (index: number) => string = index => `mapping-${index + 1}-${createId('map')}`
): TypeMapping[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> & { ts: string; kotlin: string } =>
      !!item && typeof item === 'object' && 'ts' in item && 'kotlin' in item &&
      typeof item.ts === 'string' && typeof item.kotlin === 'string')
    .map((item, index) => ({
      id: typeof item.id === 'string' && item.id ? item.id : makeId(index),
      type: item.type === 'template' ? 'template' : 'alias',
      ts: item.ts.trim(),
      kotlin: item.kotlin.trim(),
      description: String(item.description || '').trim(),
      enabled: item.enabled !== false
    }));
}

export function createDefaultMapping(): TypeMapping {
  return {
    id: createId('mapping'),
    type: 'alias',
    ts: 'Vec3',
    kotlin: 'net.minecraft.util.math.Vec3d',
    description: 'MC 风格三维向量',
    enabled: true
  };
}
