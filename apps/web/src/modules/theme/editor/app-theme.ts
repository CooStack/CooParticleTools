/*
 * The one theme store for the whole product.
 *
 * Every builder used to keep its own localStorage key (pb_theme_v2 /
 * pe_theme_v2 / a shader key / CPB_...), which is why the emitter, points,
 * composition and shader tools each remembered a different theme. They all read
 * and write this module instead, so picking a theme anywhere applies everywhere.
 *
 * The shell and the builder iframes are same-origin, so a write here raises a
 * `storage` event in every *other* document of the origin -- that is what makes
 * the sync live, in both directions, with no message plumbing.
 *
 * Kept dependency-free and framework-free so the legacy ES-module builders and
 * the Vue shell can share it verbatim.
 */

import { APP_THEME_STORAGE_KEY as APP_THEME_KEY, DEFAULT_THEME_ID as DEFAULT_THEME, normalizeThemeId as normalizeTheme } from '../options.js';
import type { ThemeId } from '../options.js';
export { THEME_IDS as ALL_THEMES } from '../options.js';
export { APP_THEME_KEY, normalizeTheme, DEFAULT_THEME };

export function readAppTheme() {
  try {
    return normalizeTheme(window.localStorage.getItem(APP_THEME_KEY));
  } catch {
    return DEFAULT_THEME;
  }
}

/** Applies to <body data-theme>, which is what every stylesheet keys off. */
export function applyAppTheme(raw: unknown) {
  const theme = normalizeTheme(raw);
  if (typeof document !== 'undefined' && document.body) {
    document.body.setAttribute('data-theme', theme);
  }
  return theme;
}

export function writeAppTheme(raw: unknown) {
  const theme = normalizeTheme(raw);
  try {
    window.localStorage.setItem(APP_THEME_KEY, theme);
  } catch {
    // Storage disabled: the choice applies for this session but will not persist.
  }
  return theme;
}

/**
 * Calls back when another document of this origin changes the theme. Returns a
 * dispose function. Note the browser does not fire `storage` in the document
 * that performed the write, so this never echoes back to the writer.
 */
export function watchAppTheme(onChange: (theme: ThemeId) => void) {
  if (typeof window === 'undefined') return () => {};
  const handler = (event: StorageEvent) => {
    if (event.key !== APP_THEME_KEY) return;
    onChange(normalizeTheme(event.newValue));
  };
  window.addEventListener('storage', handler);
  return () => window.removeEventListener('storage', handler);
}
