// 只读取当前窗口的 preload 桥。嵌入编辑器是否使用父窗口由各自的宿主契约决定。
export function getElectronShell() {
  if (typeof window === 'undefined') return null;
  return window.cooParticlesShell || null;
}

export function isElectronShell() {
  return Boolean(getElectronShell()?.isElectron);
}
