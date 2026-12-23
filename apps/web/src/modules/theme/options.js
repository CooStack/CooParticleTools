/*
 * Canonical theme list for the whole app.
 *
 * One list feeds the generator's settings modal, the app shell's theme picker,
 * and (by id) the legacy builders' <select>s, so a variant can never exist in
 * one place and be missing from another.
 */

export const DEFAULT_THEME_ID = 'glass-light';
export const DARK_THEME_ID = 'glass-dark';
export const APP_THEME_STORAGE_KEY = 'coo-particles:app-theme';

export const GLASS_THEME_IDS = Object.freeze([
  DEFAULT_THEME_ID,
  DARK_THEME_ID
]);

export const THEME_OPTIONS = Object.freeze([
  { id: DEFAULT_THEME_ID, label: 'Fluent 浅色', group: 'Fluent 亚克力' },
  { id: DARK_THEME_ID, label: 'Fluent 深色', group: 'Fluent 亚克力' },
  { id: 'corporate-light', label: '企业浅色', group: '企业简洁风' },
  { id: 'corporate-dark', label: '企业深色', group: '企业简洁风' },
  { id: 'macos-vibrancy-light', label: 'macOS 亮色', group: 'macOS 毛玻璃' },
  { id: 'macos-vibrancy-dark', label: 'macOS 暗色', group: 'macOS 毛玻璃' },
  { id: 'japanese-fresh-light', label: '日系亮色', group: '日系清新风' },
  { id: 'japanese-fresh-dark', label: '日系暗色', group: '日系清新风' },
  { id: 'claude-light', label: 'Claude Light', group: 'Claude Theme' },
  { id: 'claude-dark', label: 'Claude Dark', group: 'Claude Theme' },
  { id: 'claude-parchment-light', label: 'Claude 羊皮纸亮色', group: 'Claude 羊皮纸' },
  { id: 'claude-parchment-dark', label: 'Claude 羊皮纸暗色', group: 'Claude 羊皮纸' }
]);
export const THEME_IDS = Object.freeze(THEME_OPTIONS.map(({ id }) => id));

export const LEGACY_DARK_IDS = Object.freeze([
  'dark', 'dark-1', 'dark-2', 'dark-3',
  'glass-dark-blue', 'glass-dark-green', 'glass-dark-violet', 'glass-dark-neutral'
]);

export function normalizeThemeId(raw) {
  const text = String(raw || '').trim();
  if (THEME_IDS.includes(text)) return text;
  if (LEGACY_DARK_IDS.includes(text)) return DARK_THEME_ID;
  return DEFAULT_THEME_ID;
}

export function isGlassTheme(raw) {
  return GLASS_THEME_IDS.includes(raw);
}

/**
 * Collapses consecutive same-group entries into groups, preserving order.
 * Shared by every <select> that renders THEME_OPTIONS.
 */
export function groupThemeOptions(options = THEME_OPTIONS) {
  const groups = [];
  for (const option of options) {
    const name = option.group || '';
    const last = groups[groups.length - 1];
    if (last && last.name === name) last.items.push(option);
    else groups.push({ name, items: [option] });
  }
  return groups;
}
