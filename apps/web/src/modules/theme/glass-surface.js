import { getElectronShell } from '../../services/shell/electron-shell.js';

/*
 * The glass material's two knobs, for the Vue shell.
 *
 * Sibling of app-theme.js, and the same two-layer story for the same reason:
 *
 *   localStorage — the synchronous cache. The builder iframes read it during
 *     bootstrap and cannot await IPC, and because they are same-origin a write
 *     here raises a `storage` event in the others, which is what keeps the tools
 *     in sync live.
 *
 *   Electron preferences.json — the durable copy. The desktop shell serves the
 *     renderer from http://127.0.0.1:<port> with a port allocated fresh on every
 *     launch, so the origin changes and localStorage starts empty each time.
 *     Anything that must outlive a launch has to go through the shell's store.
 *
 * The document-side implementation lives in theme/editor/glass-surface.ts.
 * The shell additionally persists preferences through Electron. Keep their
 * storage key, defaults and limits aligned across document boundaries.
 */

const STORAGE_KEY = 'coo-particles:glass-surface';
const PREFERENCE_KEY = 'glassSurface';

/* Mirrors the @property initial-values in
 * public/editors/assets/shared/css/glass-theme.css. */
export const DEFAULT_GLASS_SURFACE = Object.freeze({ blur: 20, frost: 62 });

export const GLASS_SURFACE_LIMITS = Object.freeze({
  blur: Object.freeze({ min: 0, max: 48 }),
  frost: Object.freeze({ min: 0, max: 100 })
});

function clampInt(raw, { min, max }, fallback) {
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export function normalizeGlassSurface(raw) {
  let source = raw;
  if (typeof source === 'string') {
    try {
      source = JSON.parse(source);
    } catch {
      source = null;
    }
  }
  if (!source || typeof source !== 'object') return { ...DEFAULT_GLASS_SURFACE };
  return {
    blur: clampInt(source.blur, GLASS_SURFACE_LIMITS.blur, DEFAULT_GLASS_SURFACE.blur),
    frost: clampInt(source.frost, GLASS_SURFACE_LIMITS.frost, DEFAULT_GLASS_SURFACE.frost)
  };
}

function readCache() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function writeCache(value) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Private mode / disabled storage: applies for this session only.
  }
}

export function readGlassSurface() {
  return normalizeGlassSurface(readCache());
}

/**
 * Pushes the values onto <html> as the two custom properties glass-theme.css
 * reads. They are registered with @property as inheriting, so the document root
 * is the only place they need to be set.
 */
export function applyGlassSurface(raw) {
  if (typeof document === 'undefined') return { ...DEFAULT_GLASS_SURFACE };
  const value = normalizeGlassSurface(raw ?? readGlassSurface());
  const style = document.documentElement.style;
  style.setProperty('--cp-glass-blur', `${value.blur}px`);
  style.setProperty('--cp-glass-frost', String(value.frost / 100));
  notifyListeners(value);
  return value;
}

/** Merges a partial update over the stored pair, persists, and applies it. */
export function writeGlassSurface(patch) {
  const value = normalizeGlassSurface({ ...readGlassSurface(), ...patch });
  writeCache(value);
  applyGlassSurface(value);
  // Durable copy; fire-and-forget so dragging a slider stays instant.
  void persistGlassSurface(value);
  return value;
}

async function persistGlassSurface(value) {
  const shell = getElectronShell();
  if (!shell?.writePreferences) return;
  try {
    await shell.writePreferences(PREFERENCE_KEY, value);
  } catch {
    // Web build, or the store is unavailable: the cache still holds it.
  }
}

/**
 * Pulls the durable values into the cache and applies them. Call once at
 * startup, before the shell paints, so a fresh-origin launch recovers the real
 * choice instead of falling back to the defaults.
 */
export async function hydrateGlassSurface() {
  const shell = getElectronShell();
  if (!shell?.readPreferences) return applyGlassSurface();
  try {
    const result = await shell.readPreferences(PREFERENCE_KEY);
    const stored = result?.ok ? result.value : result;
    if (stored && (typeof stored === 'object' || typeof stored === 'string')) {
      const value = normalizeGlassSurface(stored);
      writeCache(value);
      return applyGlassSurface(value);
    }
    // Nothing durable yet: promote whatever this origin happens to have so the
    // first run after this change keeps the user's current settings.
    const cached = readCache();
    if (cached) void persistGlassSurface(normalizeGlassSurface(cached));
  } catch {
    // Fall through to the cache.
  }
  return applyGlassSurface();
}

const listeners = new Set();

function notifyListeners(value) {
  for (const listener of listeners) {
    try {
      listener(value);
    } catch {
      // A broken subscriber must not stop the values from applying.
    }
  }
}

/**
 * Fires whenever the applied values change, including the async hydrate at
 * startup. UI that mirrors them needs this: it reads the cache during setup, and
 * on a fresh-origin launch the durable values only arrive afterwards. Returns a
 * dispose function.
 */
export function onGlassSurfaceChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Subscribes to changes made in another document of this origin — in practice a
 * builder iframe's own sliders. Also writes them through to the durable store,
 * because the iframes have no Electron bridge of their own: the shell is what
 * makes a change made inside a builder survive a restart.
 *
 * The browser does not fire `storage` in the document that wrote, so this only
 * ever reports somebody else's change and cannot loop.
 */
export function watchGlassSurface(onChange) {
  if (typeof window === 'undefined') return () => {};
  const handler = (event) => {
    if (event.key !== STORAGE_KEY) return;
    const value = normalizeGlassSurface(event.newValue);
    applyGlassSurface(value);
    void persistGlassSurface(value);
    onChange?.(value);
  };
  window.addEventListener('storage', handler);
  return () => window.removeEventListener('storage', handler);
}
