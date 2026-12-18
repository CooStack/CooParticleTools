import { THEME_IDS, normalizeThemeId } from './options.js';
import { getElectronShell } from '../../services/shell/electron-shell.js';

const STORAGE_KEY = 'coo-particles:preview-colors';
const PREFERENCE_KEY = 'previewColors';
const CHANGE_EVENT = 'coo-preview-colors-change';
let session;

function normalizeColor(value) {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : '';
}

export function normalizePreviewColors(value) {
  const palettes = {};
  for (const id of THEME_IDS) {
    const background = normalizeColor(value?.[id]?.background);
    const grid = normalizeColor(value?.[id]?.grid);
    if (background || grid) palettes[id] = { ...(background && { background }), ...(grid && { grid }) };
  }
  return palettes;
}

function readPalettes() {
  try {
    return normalizePreviewColors(JSON.parse(window.localStorage.getItem(STORAGE_KEY)));
  } catch {
    return session || {};
  }
}

export function readPreviewColors(theme) {
  return readPalettes()[normalizeThemeId(theme)] || {};
}

function storePalettes(palettes) {
  session = palettes;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(palettes));
  } catch {
    // The active document can still use the choices when browser storage is disabled.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function writePreviewColors(theme, patch) {
  const id = normalizeThemeId(theme);
  const palettes = readPalettes();
  palettes[id] = patch ? { ...palettes[id], ...patch } : {};
  const next = normalizePreviewColors(palettes);
  storePalettes(next);
  const shell = getElectronShell();
  if (shell?.writePreferences) void shell.writePreferences(PREFERENCE_KEY, next).catch(() => {});
  return next[id] || {};
}

export async function hydratePreviewColors() {
  const shell = getElectronShell();
  if (!shell?.readPreferences) return;
  try {
    const result = await shell.readPreferences(PREFERENCE_KEY);
    if (result?.ok && result.value && typeof result.value === 'object') {
      storePalettes(normalizePreviewColors(result.value));
    }
  } catch {
    // Keep the browser cache when the desktop preference store is unavailable.
  }
}

export function onPreviewColorsChange(listener) {
  const storage = (event) => {
    if (event.key === STORAGE_KEY || event.key === null) listener();
  };
  window.addEventListener(CHANGE_EVENT, listener);
  window.addEventListener('storage', storage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, listener);
    window.removeEventListener('storage', storage);
  };
}
