import { allowsUiMotion } from './ui-motion.ts';

const entering = new WeakMap<Element, Animation>();

// Flat trees remove descendants from their navigation model immediately. Keep
// only the visual row for the exit, without its old accessibility id or focus.
function foldRow(row: Element, closing: boolean, done: () => void) {
  if (row.getAttribute('role') !== 'treeitem' || row.ownerDocument.documentElement.dataset.motion !== 'full'
      || !allowsUiMotion(row)) return done();
  if (closing) {
    row.removeAttribute('id');
    row.setAttribute('inert', '');
    const opening = entering.get(row);
    if (opening?.playState === 'running') {
      opening.onfinish = opening.oncancel = () => done();
      opening.reverse();
      return;
    }
  }
  const animation = row.animate([
    { height: '0px', opacity: 0, translate: '-7px 0', overflow: 'clip', paddingBlock: '0px', borderBlockWidth: '0px' },
    { overflow: 'clip' }
  ], {
    duration: closing ? 175 : 245,
    fill: closing ? 'forwards' : 'none',
    direction: closing ? 'reverse' : 'normal',
    easing: closing ? 'cubic-bezier(.65,0,.85,.45)' : 'cubic-bezier(.2,.75,.25,1)'
  });
  if (!closing) entering.set(row, animation);
  animation.onfinish = animation.oncancel = () => {
    entering.delete(row);
    done();
  };
}

export const treeRowFold = {
  css: false,
  onEnter: (row: Element, done: () => void) => foldRow(row, false, done),
  onLeave: (row: Element, done: () => void) => foldRow(row, true, done)
};
