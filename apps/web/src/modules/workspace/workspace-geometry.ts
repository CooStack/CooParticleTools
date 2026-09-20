export interface DockBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DockViewport {
  width: number;
  height: number;
  top: number;
}

export type DockResizeEdge = 'n' | 'e' | 's' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(value, max));

export function constrainDockBounds(bounds: DockBounds, viewport: DockViewport): DockBounds {
  const availableWidth = Math.max(1, viewport.width - 16);
  const availableHeight = Math.max(1, viewport.height - viewport.top - 16);
  const width = clamp(bounds.width, Math.min(240, availableWidth), availableWidth);
  const height = clamp(bounds.height, Math.min(180, availableHeight), availableHeight);
  return {
    width, height,
    x: clamp(bounds.x, 8, Math.max(8, viewport.width - width - 8)),
    y: clamp(bounds.y, viewport.top + 8, Math.max(viewport.top + 8, viewport.height - height - 8)),
  };
}

export function resizeDockBounds(bounds: DockBounds, edge: DockResizeEdge, dx: number, dy: number, viewport: DockViewport): DockBounds {
  const minWidth = Math.min(240, Math.max(1, viewport.width - 16));
  const minHeight = Math.min(180, Math.max(1, viewport.height - viewport.top - 16));
  let left = bounds.x, right = bounds.x + bounds.width;
  let top = bounds.y, bottom = bounds.y + bounds.height;
  if (edge.includes('w')) left = clamp(left + dx, 8, right - minWidth);
  if (edge.includes('e')) right = clamp(right + dx, left + minWidth, viewport.width - 8);
  if (edge.includes('n')) top = clamp(top + dy, viewport.top + 8, bottom - minHeight);
  if (edge.includes('s')) bottom = clamp(bottom + dy, top + minHeight, viewport.height - 8);
  return { x: left, y: top, width: right - left, height: bottom - top };
}
