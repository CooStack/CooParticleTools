export type GlassThemeId = 'glass-light' | 'glass-dark';
export type ThemeId = GlassThemeId | 'corporate-light' | 'corporate-dark'
  | 'macos-vibrancy-light' | 'macos-vibrancy-dark'
  | 'japanese-fresh-light' | 'japanese-fresh-dark'
  | 'claude-light' | 'claude-dark'
  | 'claude-parchment-light' | 'claude-parchment-dark';
export interface ThemeOption {
  id: ThemeId;
  label: string;
  group: string;
}

export const DEFAULT_THEME_ID: 'glass-light';
export const DARK_THEME_ID: 'glass-dark';
export const APP_THEME_STORAGE_KEY: 'coo-particles:app-theme';
export const LEGACY_DARK_IDS: readonly string[];
export const GLASS_THEME_IDS: readonly GlassThemeId[];
export const THEME_IDS: readonly ThemeId[];
export const THEME_OPTIONS: readonly ThemeOption[];
export function normalizeThemeId(raw: unknown): ThemeId;
export function isGlassTheme(raw: unknown): raw is GlassThemeId;
export function groupThemeOptions(options?: readonly ThemeOption[]): { name: string; items: ThemeOption[] }[];
