import { normalizeProjectType } from './project-types.js';

export const PROJECT_TYPE_FILTERS = Object.freeze([
  Object.freeze({ value: '', label: '全部类型' }),
  Object.freeze({ value: 'animation', label: 'Animation' }),
  Object.freeze({ value: 'display', label: 'DisplayEntity' }),
  Object.freeze({ value: 'composition', label: 'Composition' }),
  Object.freeze({ value: 'generator', label: 'Emitter' }),
  Object.freeze({ value: 'pointsbuilder', label: 'PointsBuilder' })
]);

export function normalizeProjectFilePath(rawPath) {
  return String(rawPath || '')
    .trim()
    .replace(/[\\/]+/g, '/')
    .toLowerCase();
}

function updatedTime(item) {
  const value = Date.parse(String(item?.updatedAt || ''));
  return Number.isFinite(value) ? value : 0;
}

export function dedupeProjectItems(items = []) {
  const groups = new Map();

  items.forEach((item, index) => {
    const filePath = normalizeProjectFilePath(item?.filePath);
    const key = filePath
      ? `file:${filePath}`
      : `record:${normalizeProjectType(item?.tool)}:${String(item?.id || index)}`;
    const existing = groups.get(key);
    if (!existing) {
      groups.set(key, { preferred: item, records: [item], order: index });
      return;
    }

    existing.records.push(item);
    if (updatedTime(item) > updatedTime(existing.preferred)) {
      existing.preferred = item;
    }
  });

  return [...groups.values()]
    .sort((a, b) => updatedTime(b.preferred) - updatedTime(a.preferred) || a.order - b.order)
    .map(({ preferred, records }) => ({
      ...preferred,
      indexRecords: records
    }));
}

export function filterProjectItems(items = [], rawType = '') {
  const type = normalizeProjectType(rawType);
  if (!type) return items;
  return items.filter((item) => normalizeProjectType(item?.tool) === type);
}
