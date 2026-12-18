const svg = 'http://www.w3.org/2000/svg';
const tabGroup = '.dv-tabs-container, .inspector-categories, .path-workspace-switch, .right-tabs, .builder-column-tabs';
const tab = '.dv-tab, button';
const active = '.dv-active-tab, .primary, .active, [aria-selected="true"], [aria-pressed="true"]';

function bevelNormals(doc: Document) {
  const map = doc.createElement('canvas');
  const size = 128;
  map.width = map.height = size;
  const ctx = map.getContext('2d')!;
  const image = ctx.createImageData(size, size);
  // The center transmits straight through; each bevel bends toward its nearest edge.
  const bevel = (v: number) => {
    const fromEdge = 1 - Math.abs(v);
    const t = Math.min(1, fromEdge / .27);
    return Math.sign(v) * Math.sin(t * Math.PI) * (1 - .4 * t);
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      image.data.set([128 + 118 * bevel(x * 2 / (size - 1) - 1),
        128 + 118 * bevel(y * 2 / (size - 1) - 1), 128, 255], i);
    }
  }
  ctx.putImageData(image, 0, 0);
  return map.toDataURL();
}

export function installLiquidOptics(root: HTMLElement) {
  const doc = root.ownerDocument;
  const view = doc.defaultView!;
  const defs = doc.createElementNS(svg, 'svg');
  defs.setAttribute('class', 'liquid-optics-defs');
  defs.setAttribute('aria-hidden', 'true');
  defs.innerHTML = `<defs>
    <filter id="coo-liquid-lens" x="0%" y="0%" width="100%" height="100%" color-interpolation-filters="sRGB">
      <feImage href="${bevelNormals(doc)}" preserveAspectRatio="none" result="normals"/>
      <feDisplacementMap in="SourceGraphic" in2="normals" scale="28" xChannelSelector="R" yChannelSelector="G"/>
    </filter>
    <filter id="coo-liquid-join" x="-20%" y="-50%" width="140%" height="200%" color-interpolation-filters="sRGB">
      <feGaussianBlur stdDeviation="4"/>
      <feColorMatrix type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 20 -10"/>
    </filter>
  </defs>`;
  root.prepend(defs);

  const reducedMotion = view.matchMedia('(prefers-reduced-motion: reduce)');
  const reducedTransparency = view.matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)');
  let frame = 0;
  let clear = () => {};

  function onClick(event: Event) {
    const target = event.target as Element | null;
    if (!target?.closest('[data-theme^="glass-"]') || reducedMotion.matches || reducedTransparency.matches) return;
    const next = target.closest<HTMLElement>(tab);
    const group = next?.parentElement;
    if (!next || !group?.matches(tabGroup) || next.matches(active)) return;
    const previous = [...group.children].find(node => node.matches(tab) && node.matches(active));
    if (!previous) return;
    view.cancelAnimationFrame(frame);
    frame = view.requestAnimationFrame(() => {
      if (!next.isConnected || !next.matches(active)) return;
      const a = previous.getBoundingClientRect();
      const b = next.getBoundingClientRect();
      const dx = b.x + b.width / 2 - a.x - a.width / 2;
      const dy = b.y + b.height / 2 - a.y - a.height / 2;
      const gap = Math.max(b.left - a.right, a.left - b.right, b.top - a.bottom, a.top - b.bottom);
      if (gap > 16 || !a.width || !b.width) return;
      clear();
      const origin = group.getBoundingClientRect();
      const layer = doc.createElementNS(svg, 'svg');
      layer.setAttribute('class', 'liquid-tab-fusion');
      layer.setAttribute('aria-hidden', 'true');
      const shapes = doc.createElementNS(svg, 'g');
      shapes.setAttribute('filter', 'url(#coo-liquid-join)');
      layer.append(shapes);
      group.classList.add('liquid-tab-group');
      next.classList.add('liquid-tab-target');
      group.append(layer);
      const animations = [a, b].map((bounds, index) => {
        const shape = doc.createElementNS(svg, 'rect');
        shape.setAttribute('x', String(bounds.x - origin.x));
        shape.setAttribute('y', String(bounds.y - origin.y));
        shape.setAttribute('width', String(bounds.width));
        shape.setAttribute('height', String(bounds.height));
        shape.setAttribute('rx', String(parseFloat(view.getComputedStyle(next).borderRadius) || 8));
        shapes.append(shape);
        const offset = `translate(${dx * (index ? -.34 : .36)}px, ${dy * (index ? -.34 : .36)}px)`;
        return shape.animate(index
          ? [{ transform: `${offset} scale(.58)` }, { transform: 'translate(0, 0) scale(1)' }]
          : [{ transform: 'translate(0, 0) scale(1)' }, { transform: `${offset} scale(.72)`, offset: .5 },
             { transform: `translate(${dx}px, ${dy}px) scale(0)` }],
        { duration: 240, easing: 'cubic-bezier(.2, .8, .2, 1)', fill: 'both' });
      });
      const finish = () => {
        next.classList.remove('liquid-tab-target');
        group.classList.remove('liquid-tab-group');
        layer.remove();
        for (const animation of animations) animation.cancel();
      };
      clear = finish;
      animations[1].onfinish = finish;
    });
  }
  root.addEventListener('click', onClick, true);
  return () => {
    root.removeEventListener('click', onClick, true);
    view.cancelAnimationFrame(frame);
    clear();
    defs.remove();
  };
}
