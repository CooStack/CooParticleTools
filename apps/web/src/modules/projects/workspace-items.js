import { dedupeProjectItems, normalizeProjectFilePath } from './project-index.js';
import { normalizeProjectType, projectTypeFromFileName } from './project-format.ts';

export function buildWorkspaceItems(projects = [], recentFiles = []) {
  const items = dedupeProjectItems(projects).map((item) => ({
    ...item,
    source: 'index',
    key: `index:${item.tool}:${item.id}`
  }));
  const paths = new Set(items.map((item) => normalizeProjectFilePath(item.filePath)).filter(Boolean));
  for (const file of recentFiles) {
    const path = normalizeProjectFilePath(file?.filePath);
    if (!path || paths.has(path)) continue;
    paths.add(path);
    items.push({
      ...file,
      tool: file.tool || projectTypeFromFileName(path),
      name: file.name || String(file.filePath).split(/[\\/]/).pop(),
      source: 'recent',
      key: `file:${path}`
    });
  }
  return items;
}

export function filterWorkspaceItems(items, { type = '', query = '' } = {}) {
  const normalizedType = normalizeProjectType(type);
  const search = query.trim().toLocaleLowerCase();
  return items.filter((item) => {
    if (normalizedType && normalizeProjectType(item.tool) !== normalizedType) return false;
    return !search || `${item.name || ''}\n${item.filePath || ''}`.toLocaleLowerCase().includes(search);
  });
}
