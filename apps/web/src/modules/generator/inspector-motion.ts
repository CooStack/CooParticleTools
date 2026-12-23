import type { ObjectDirective } from 'vue';
import { allowsUiMotion } from '../workspace/ui-motion.ts';

const reveals = new WeakMap<HTMLElement, Animation>();

// Vue reuses the inspector between selections. Keep its controls and scroll position mounted.
function reveal(panel: HTMLElement) {
  reveals.get(panel)?.cancel();
  if (!panel.childElementCount || panel.ownerDocument.documentElement.dataset.motion !== 'full' || !allowsUiMotion(panel)) return;
  reveals.set(panel, panel.animate([
    { opacity: .4, translate: '0 10px' },
    { opacity: 1, translate: '0 0' },
  ], { duration: 260, easing: 'cubic-bezier(.16, 1, .3, 1)' }));
}

export const vInspectorReveal: ObjectDirective<HTMLElement, string> = {
  mounted: reveal,
  updated(panel, { value, oldValue }) {
    if (value !== oldValue) reveal(panel);
  },
  beforeUnmount(panel) {
    reveals.get(panel)?.cancel();
  },
};
