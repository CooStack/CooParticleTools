import { readonly, ref } from 'vue';
import { getElectronShell } from '../../services/shell/bridge.js';

const storageKey = 'coo-particles:motion';
const preferenceKey = 'appMotion';
type Motion = 'full' | 'low' | 'none';
const current = ref<Motion>('full');
export const motion = readonly(current);

function normalize(value: unknown): Motion {
  if (value === 'full' || value === 'low' || value === 'none') return value;
  if (value != null) console.warn('无效的界面动效设置，已使用完整动效', value);
  return 'full';
}

function apply(value: Motion) {
  document.documentElement.dataset.motion = value;
  current.value = value;
}

function cache(value: Motion) {
  try {
    window.localStorage.setItem(storageKey, value);
  } catch (error) {
    console.warn('无法缓存界面动效设置', error);
  }
}

export function installMotion() {
  let stored = null;
  try {
    stored = window.localStorage.getItem(storageKey);
  } catch (error) {
    console.warn('无法读取界面动效缓存', error);
  }
  apply(normalize(stored));
  const sync = (event: StorageEvent) => {
    if (event.storageArea !== window.localStorage) return;
    if (event.key === storageKey || event.key === null) apply(normalize(event.newValue));
  };
  window.addEventListener('storage', sync);
  return () => window.removeEventListener('storage', sync);
}

export async function hydrateMotion() {
  const shell = getElectronShell();
  if (!shell?.readPreferences) return;
  try {
    const result = await shell.readPreferences(preferenceKey);
    if (!result.ok) throw new Error(result.error);
    if (result.value == null) return;
    const value = normalize(result.value);
    cache(value);
    apply(value);
  } catch (error) {
    console.warn('无法读取桌面界面动效设置', error);
  }
}

export async function writeMotion(raw: unknown) {
  const value = normalize(raw);
  apply(value);
  cache(value);
  const shell = getElectronShell();
  if (!shell?.writePreferences) return;
  try {
    const result = await shell.writePreferences(preferenceKey, value);
    if (!result.ok) throw new Error(result.error);
  } catch (error) {
    console.warn('无法保存桌面界面动效设置', error);
  }
}
