import { getElectronShell } from '../../services/shell/electron-shell.js';

const STORAGE_KEY = 'coo-particles:auto-save-current';
const PREFERENCE_KEY = 'autoSaveCurrentEnabled';
const INTERVALS_STORAGE_KEY = 'coo-particles:auto-save-intervals';
const INTERVALS_PREFERENCE_KEY = 'autoSaveIntervalsMinutes';
const DEFAULT_CURRENT_BACKUP_ENABLED = true;
const DEFAULT_AUTO_SAVE_INTERVALS_MINUTES = Object.freeze([1, 5, 30, 60]);

function readCache() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === null) return null;
    return raw !== 'false';
  } catch {
    return null;
  }
}

function writeCache(enabled) {
  try {
    window.localStorage.setItem(STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Private mode / disabled storage: keep the setting for this session only.
  }
}

export function normalizeCurrentBackupEnabled(raw) {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'string') return raw.trim().toLowerCase() !== 'false';
  return raw == null ? DEFAULT_CURRENT_BACKUP_ENABLED : Boolean(raw);
}

export function readCurrentBackupEnabled() {
  return normalizeCurrentBackupEnabled(readCache());
}

function readIntervalsCache() {
  try {
    const raw = window.localStorage.getItem(INTERVALS_STORAGE_KEY);
    if (raw === null) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function writeIntervalsCache(intervals) {
  try {
    window.localStorage.setItem(INTERVALS_STORAGE_KEY, JSON.stringify(intervals));
  } catch {
    // Private mode / disabled storage: keep the setting for this session only.
  }
}

export function normalizeAutoSaveIntervals(rawIntervals) {
  const source = Array.isArray(rawIntervals)
    ? rawIntervals
    : DEFAULT_AUTO_SAVE_INTERVALS_MINUTES;
  const values = [];
  const seen = new Set();
  for (const raw of source) {
    const minutes = Number(raw);
    if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 7 * 24 * 60) continue;
    const normalized = Math.round(minutes * 1000) / 1000;
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    values.push(normalized);
  }
  return values.sort((a, b) => a - b).slice(0, 32);
}

export function readAutoSaveIntervals() {
  return normalizeAutoSaveIntervals(readIntervalsCache());
}

export function writeCurrentBackupEnabled(raw) {
  const enabled = normalizeCurrentBackupEnabled(raw);
  writeCache(enabled);
  void persistCurrentBackupEnabled(enabled);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('coo-current-backup-preference', { detail: enabled }));
  }
  return enabled;
}

async function persistCurrentBackupEnabled(enabled) {
  const shell = getElectronShell();
  if (!shell?.writePreferences) return;
  try {
    await shell.writePreferences(PREFERENCE_KEY, enabled);
  } catch {
    // Web runtime, or the desktop store is unavailable: the cache still applies.
  }
}

async function persistAutoSaveIntervals(intervals) {
  const shell = getElectronShell();
  if (!shell?.writePreferences) return;
  try {
    await shell.writePreferences(INTERVALS_PREFERENCE_KEY, intervals);
  } catch {
    // Web runtime, or the desktop store is unavailable: the cache still applies.
  }
}

export function writeAutoSaveIntervals(rawIntervals) {
  const intervals = normalizeAutoSaveIntervals(rawIntervals);
  writeIntervalsCache(intervals);
  void persistAutoSaveIntervals(intervals);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('coo-auto-save-intervals-preference', { detail: intervals }));
  }
  return intervals;
}

export async function hydrateCurrentBackupEnabled() {
  const shell = getElectronShell();
  if (!shell?.readPreferences) return readCurrentBackupEnabled();
  try {
    const result = await shell.readPreferences(PREFERENCE_KEY);
    const stored = result?.ok ? result.value : result;
    if (typeof stored === 'boolean') {
      writeCache(stored);
      return stored;
    }
    const cached = readCache();
    if (cached !== null) void persistCurrentBackupEnabled(cached);
  } catch {
    // Fall through to the synchronous cache/default.
  }
  return readCurrentBackupEnabled();
}

export async function hydrateAutoSaveIntervals() {
  const shell = getElectronShell();
  if (!shell?.readPreferences) return readAutoSaveIntervals();
  try {
    const result = await shell.readPreferences(INTERVALS_PREFERENCE_KEY);
    const stored = result?.ok ? result.value : result;
    if (Array.isArray(stored)) {
      const intervals = normalizeAutoSaveIntervals(stored);
      writeIntervalsCache(intervals);
      return intervals;
    }
    const cached = readIntervalsCache();
    if (cached !== null) void persistAutoSaveIntervals(normalizeAutoSaveIntervals(cached));
  } catch {
    // Fall through to the synchronous cache/default.
  }
  return readAutoSaveIntervals();
}

export function watchCurrentBackupEnabled(onChange) {
  if (typeof window === 'undefined') return () => {};
  const handler = (event) => {
    if (event.key === STORAGE_KEY) onChange?.(normalizeCurrentBackupEnabled(event.newValue));
    if (event.type === 'coo-current-backup-preference') onChange?.(normalizeCurrentBackupEnabled(event.detail));
  };
  window.addEventListener('storage', handler);
  window.addEventListener('coo-current-backup-preference', handler);
  return () => {
    window.removeEventListener('storage', handler);
    window.removeEventListener('coo-current-backup-preference', handler);
  };
}

export function watchAutoSaveIntervals(onChange) {
  if (typeof window === 'undefined') return () => {};
  const handler = (event) => {
    if (event.key === INTERVALS_STORAGE_KEY) {
      onChange?.(normalizeAutoSaveIntervals(readIntervalsCache()));
    }
    if (event.type === 'coo-auto-save-intervals-preference') {
      onChange?.(normalizeAutoSaveIntervals(event.detail));
    }
  };
  window.addEventListener('storage', handler);
  window.addEventListener('coo-auto-save-intervals-preference', handler);
  return () => {
    window.removeEventListener('storage', handler);
    window.removeEventListener('coo-auto-save-intervals-preference', handler);
  };
}

export {
  DEFAULT_CURRENT_BACKUP_ENABLED,
  DEFAULT_AUTO_SAVE_INTERVALS_MINUTES,
  PREFERENCE_KEY as CURRENT_BACKUP_PREFERENCE_KEY,
  INTERVALS_PREFERENCE_KEY as AUTO_SAVE_INTERVALS_PREFERENCE_KEY
};
