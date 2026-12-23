import type { DockviewApi } from 'dockview-core';
import { allowsUiMotion } from './ui-motion.ts';

function visibleGroups(api: DockviewApi) {
  return new Map(api.groups.filter(group => group.api.isVisible).map(group => [group, {
    panel: group.activePanel,
    width: group.api.width,
    height: group.api.height,
    location: group.api.location.type,
  }]));
}

/** Dockview keeps inactive tabs mounted. Animate the final visible set, not DOM insertion. */
export function installDockingMotion(api: DockviewApi) {
  let previous = visibleGroups(api);
  const running = new Map<HTMLElement, Animation>();
  const update = () => {
    const current = visibleGroups(api);
    // A sash drag or a window resize alone must never animate the live viewport.
    const structural = current.size !== previous.size || [...current].some(([group, state]) =>
      previous.get(group)?.location !== state.location);
    for (const [group, state] of current) {
      const before = previous.get(group);
      const panel = state.panel;
      const switched = before?.panel !== panel;
      const reflow = structural && (before?.height !== state.height ||
        before.width !== state.width || before.location !== state.location);
      if (!panel || (!switched && !reflow)) continue;
      const element = panel.view.content.element;
      if (element.ownerDocument.documentElement.dataset.motion !== 'full' || !allowsUiMotion(element)) continue;
      const oldTab = switched && before?.panel;
      const backwards = oldTab && group.panels.indexOf(oldTab) > group.panels.indexOf(panel);
      const vertical = !oldTab && before?.height !== state.height;
      const direction = vertical ? 'bottom' : backwards ? 'left' : 'right';
      // Keep coordinates stable during tab switches and on interactive canvases.
      const maskImage = `linear-gradient(to ${direction}, black 50%, rgb(0 0 0 / 20%) 78%)`;
      const maskSize = vertical ? '100% 200%' : '200% 100%';
      const resizing = structural && !oldTab && !element.querySelector('canvas, iframe, .blocklySvg');
      const origin = vertical ? 'center top' : 'left center';
      const axis = vertical ? 'height' : 'width';
      const ratio = Math.min(1.16, Math.max(.72, (before?.[axis] ?? 0) / Math.max(1, state[axis])));
      const startScale = vertical ? `1 ${ratio}` : `${ratio} 1`;
      running.get(element)?.cancel();
      const animation = element.animate([
        { maskImage, maskSize, maskPosition: vertical ? '0% 100%' : backwards ? '0% 0%' : '100% 0%', opacity: switched ? .52 : .85,
          ...(resizing && { transformOrigin: origin, scale: startScale }) },
        { maskImage, maskSize, maskPosition: backwards ? '100% 0%' : '0% 0%', opacity: 1,
          ...(resizing && { transformOrigin: origin, scale: '1 1' }) },
      ], { id: 'coo-dock-reveal', duration: switched ? 280 : 235, easing: 'cubic-bezier(.2,.75,.25,1)' });
      running.set(element, animation);
      animation.onfinish = animation.oncancel = () => {
        if (running.get(element) === animation) running.delete(element);
      };
    }
    previous = current;
  };
  // Leaving maximized mode may restore visibility without a layout change event.
  let frame = 0;
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; update(); });
  };
  const layout = api.onDidLayoutChange(schedule);
  const maximize = api.onDidMaximizedGroupChange(schedule);
  return { dispose() {
    layout.dispose();
    maximize.dispose();
    cancelAnimationFrame(frame);
    for (const animation of running.values()) animation.cancel();
    running.clear();
  } };
}
