/** Read the target window's preference, including detached editor panels. */
export function allowsUiMotion(element: Element) {
  const doc = element.ownerDocument;
  return doc.documentElement.dataset.motion !== 'none' &&
    doc.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches === false;
}
