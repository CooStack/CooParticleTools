import { allowsUiMotion } from './ui-motion.ts';

const animations = new WeakMap<HTMLElement, Animation>();

/** Animate a mounted legacy body without replacing its controls or focus. */
export function animateEditorFold(body: HTMLElement | null, collapsed: boolean, update: () => void) {
  if (!body) return update();
  const view = body.ownerDocument.defaultView;
  const motion = view && allowsUiMotion(body) && body.animate;
  const style = motion ? view.getComputedStyle(body) : null;
  const duration = Number.parseFloat(style?.getPropertyValue(collapsed ? '--ui-motion-fold-close' : '--ui-motion-fold') || '');
  const easing = style?.getPropertyValue('--ui-motion-fold-ease').trim() || 'ease';
  const full = body.ownerDocument.documentElement.dataset.motion === 'full';
  const frame = () => {
    const style = view!.getComputedStyle(body);
    if (style.display === 'none') return { height: '0px', paddingTop: '0px', paddingBottom: '0px', opacity: 0, marginTop: '0px' };
    return {
      height: `${body.offsetHeight}px`,
      marginTop: style.marginTop,
      paddingTop: style.paddingTop, paddingBottom: style.paddingBottom, opacity: Number(style.opacity),
    };
  };
  const from = duration > 0 ? frame() : null;
  animations.get(body)?.cancel();
  body.inert = collapsed;
  update();
  if (!from) return;
  const to = frame();
  if (from.height === to.height) return;
  const animation = body.animate(
    [from, to].map(key => ({ ...key, display: 'flex', minHeight: '0px', maxHeight: 'none', overflow: 'clip',
      boxSizing: 'border-box', translate: full ? `${(key.opacity - 1) * 9}px 0` : 'none' })),
    { duration, easing },
  );
  animations.set(body, animation);
}
