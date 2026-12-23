import { allowsUiMotion } from '../workspace/ui-motion.ts';

type Field = HTMLInputElement | HTMLTextAreaElement;
type Position = { x: number; y: number; height: number };

// Electron 43 lacks createValueRange. Lay out the text in a single text node so
// the browser handles wrapping, proportional glyphs, ligatures and tabs itself.
function measure(field: Field, style: CSSStyleDeclaration, offset: number): Position {
  const doc = field.ownerDocument;
  const multiline = field.localName === 'textarea';
  const mirror = doc.createElement('div');
  const css = mirror.style;
  css.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;box-sizing:border-box;border:0;margin:0;contain:layout style paint';
  for (const name of ['font', 'letter-spacing', 'word-spacing', 'text-indent', 'text-align', 'text-transform',
    'direction', 'tab-size', 'line-height', 'padding', 'word-break', 'overflow-wrap']) {
    css.setProperty(name, style.getPropertyValue(name));
  }
  css.whiteSpace = multiline ? style.whiteSpace : 'pre';
  // A single-line input's client area excludes padding in Chromium. CSS
  // background-position is relative to the padding box in both controls.
  css.width = `${multiline ? field.clientWidth : field.offsetWidth - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth)}px`;
  const text = doc.createTextNode(field.value + '\u200b');
  mirror.append(text);
  doc.body.append(mirror);
  const range = doc.createRange();
  range.setStart(text, offset);
  const rect = range.getBoundingClientRect();
  mirror.remove();
  return {
    x: rect.x - field.scrollLeft,
    y: multiline ? rect.y - field.scrollTop : (field.offsetHeight - parseFloat(style.borderTopWidth) - parseFloat(style.borderBottomWidth) - rect.height) / 2,
    height: rect.height,
  };
}

export function installCaretMotion(doc: Document) {
  const view = doc.defaultView!;
  const stop = new AbortController();
  const options = { capture: true, signal: stop.signal };
  let field: Field | null = null;
  let previous: Position | null = null;
  let animation: Animation | undefined;
  let frame = 0;
  let composing = false;

  function reset() {
    view.cancelAnimationFrame(frame);
    frame = 0;
    animation?.cancel();
    animation = undefined;
    previous = null;
  }

  function update() {
    frame = 0;
    if (!field || field !== doc.activeElement || composing || field.readOnly || field.type === 'password' ||
        field.selectionStart == null || field.selectionStart !== field.selectionEnd ||
        doc.documentElement.dataset.motion !== 'full' || !allowsUiMotion(field)) return reset();

    const style = view.getComputedStyle(field);
    const to = measure(field, style, field.selectionStart);
    if (previous && previous.x === to.x && previous.y === to.y) return;
    let from = previous;
    if (animation?.playState === 'running' && from) {
      from = { x: parseFloat(style.backgroundPositionX), y: parseFloat(style.backgroundPositionY), height: from.height };
    }
    animation?.cancel();
    previous = to;
    if (!from || !to.height ||
        to.x < 0 || to.x > field.offsetWidth || to.y < 0 || to.y + to.height > field.offsetHeight) return;

    // Paint one temporary background layer, clipped and transformed with the
    // field itself. Completion or cancellation immediately restores native blink.
    const color = style.caretColor;
    const layer = {
      caretColor: 'transparent', backgroundImage: `linear-gradient(${color}, ${color}), ${style.backgroundImage}`,
      backgroundRepeat: `no-repeat, ${style.backgroundRepeat}`, backgroundOrigin: `padding-box, ${style.backgroundOrigin}`,
      backgroundClip: `padding-box, ${style.backgroundClip}`, backgroundSize: `1.5px ${to.height}px, ${style.backgroundSize}`,
      backgroundAttachment: `scroll, ${style.backgroundAttachment}`,
    };
    animation = field.animate([from, to].map(({ x, y }) => ({
      ...layer, backgroundPosition: `${x}px ${y}px, ${style.backgroundPosition}`,
    })), { id: 'coo-caret', duration: 115, easing: 'cubic-bezier(.2,.7,.25,1)' });
  }

  function schedule() {
    if (field && !frame && !composing) frame = view.requestAnimationFrame(update);
  }

  function focus() {
    reset();
    composing = false;
    // A popout can adopt a field created in a different window.
    field = doc.activeElement?.matches('textarea, input:not([type]), input:is([type=text], [type=search], [type=tel], [type=url])')
      ? doc.activeElement as Field : null;
    schedule();
  }
  doc.addEventListener('focusin', focus, options);
  doc.addEventListener('focusout', () => { reset(); field = null; }, options);
  doc.addEventListener('compositionstart', () => { composing = true; reset(); }, options);
  doc.addEventListener('compositionend', () => { composing = false; schedule(); }, options);
  doc.addEventListener('selectionchange', schedule, options);
  doc.addEventListener('input', schedule, options);
  doc.addEventListener('scroll', event => { if (event.target === field) { reset(); schedule(); } }, options);
  view.addEventListener('blur', reset, options);
  const observer = new view.MutationObserver(reset);
  observer.observe(doc.documentElement, { attributes: true, attributeFilter: ['data-motion'] });
  view.matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', reset, options);
  focus();
  return () => { reset(); stop.abort(); observer.disconnect(); };
}
