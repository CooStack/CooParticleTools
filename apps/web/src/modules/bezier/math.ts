export interface Point { x: number; y: number }
export type BezierMode = 'value' | 'speed';
export type Handle = 'p1' | 'p2' | 's1' | 's2';
export type ExportFormat = 'simple' | 'pointsBuilder' | 'pointsBuilderChain' | 'styleScale' | 'groupScale' | 'compositionScale';
export interface Curve {
  target: Point;
  p1: Point;
  p2: Point;
}
export interface Range { min: number; max: number }
export interface BezierState extends Curve {
  mode: BezierMode;
  clampOn: boolean;
  showHelpers: boolean;
  count: number;
}

export const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
export function finiteNumber(value: string | number, fallback: number): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}
export function sampleCount(value: string | number): number {
  return clamp(Math.floor(finiteNumber(value, 256)), 2, 4096);
}
export function viewRange(a: string | number, b: string | number): Range {
  const min = finiteNumber(a, -0.5);
  let max = finiteNumber(b, 1.5);
  if (Math.abs(max - min) < 1e-6) max = min + 1;
  return { min: Math.min(min, max), max: Math.max(min, max) };
}
export function applyClamp(state: BezierState): void {
  if (!state.clampOn) return;
  for (const point of [state.p1, state.p2]) {
    point.x = clamp(point.x, Math.min(0, state.target.x), Math.max(0, state.target.x));
    if (state.mode === 'value') {
      point.y = clamp(point.y, Math.min(0, state.target.y), Math.max(0, state.target.y));
    }
  }
}
export function bezierPoint(curve: Curve, t: number): Point {
  const u = 1 - t, u2 = u * u, t2 = t * t;
  return {
    x: 3 * u2 * t * curve.p1.x + 3 * u * t2 * curve.p2.x + t2 * t * curve.target.x,
    y: 3 * u2 * t * curve.p1.y + 3 * u * t2 * curve.p2.y + t2 * t * curve.target.y,
  };
}
export function bezierDerivative(curve: Curve, t: number): Point {
  const u = 1 - t, a = 3 * u * u, b = 6 * u * t, c = 3 * t * t;
  return {
    x: a * curve.p1.x + b * (curve.p2.x - curve.p1.x) + c * (curve.target.x - curve.p2.x),
    y: a * curve.p1.y + b * (curve.p2.y - curve.p1.y) + c * (curve.target.y - curve.p2.y),
  };
}
export function slope(point: Point): number {
  return Math.abs(point.x) < 1e-9 ? 0 : point.y / point.x;
}
export function speedRange(curve: Curve, count: number): Range {
  let min = Infinity, max = -Infinity;
  for (let i = 0; i < count; i++) {
    const value = slope(bezierDerivative(curve, count === 1 ? 1 : i / (count - 1)));
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  return !Number.isFinite(min) || !Number.isFinite(max) || Math.abs(max - min) < 1e-9
    ? { min: -1, max: 1 } : { min, max };
}
export function slopeToDisplayY(value: number, range: Range, targetY: number): number {
  const span = range.max - range.min;
  return span < 1e-9 ? targetY * 0.5 : ((value - range.min) / span) * targetY;
}
export function displayYToSlope(y: number, range: Range, targetY: number): number {
  const span = range.max - range.min;
  return span < 1e-9 ? 0 : range.min + (targetY === 0 ? 0.5 : y / targetY) * span;
}
export function speedHandles(curve: Curve, range: Range): [Point, Point] {
  return [
    { x: curve.p1.x, y: slopeToDisplayY(slope(curve.p1), range, curve.target.y) },
    { x: curve.p2.x, y: slopeToDisplayY(slope({
      x: curve.target.x - curve.p2.x, y: curve.target.y - curve.p2.y,
    }), range, curve.target.y) },
  ];
}
export function dragHandle(state: BezierState, handle: Handle, delta: Point): void {
  if (state.mode === 'value') {
    if (handle === 'p1' || handle === 'p2') {
      state[handle].x += delta.x;
      state[handle].y += delta.y;
    }
  } else {
    // Both speed handles are inverted using the range before this pointer move.
    const range = speedRange(state, Math.max(64, state.count | 0));
    const handles = speedHandles(state, range);
    if (handle === 's1' || handle === 's2') {
      const current = handles[handle === 's1' ? 0 : 1];
      let x = current.x + delta.x;
      if (state.clampOn) x = clamp(x, Math.min(0, state.target.x), Math.max(0, state.target.x));
      const value = displayYToSlope(current.y + delta.y, range, state.target.y);
      if (handle === 's1') {
        state.p1.x = x;
        state.p1.y = value * x;
      } else {
        state.p2.x = x;
        const dx = state.target.x - x;
        if (Math.abs(dx) >= 1e-9) state.p2.y = state.target.y - value * dx;
      }
    }
  }
  applyClamp(state);
}
export function formatKotlin(value: number): string {
  let text = Number(value).toFixed(6).replace(/0+$/, '').replace(/\.$/, '.0');
  if (!text.includes('.')) text += '.0';
  return text;
}
export function exportCurve(curve: Curve, count: number, format: ExportFormat): string {
  const location = (point: Point) => `RelativeLocation(${formatKotlin(point.x)},${formatKotlin(point.y)},0.0)`;
  const target = location(curve.target);
  const start = location(curve.p1);
  const end = location({ x: curve.p2.x - curve.target.x, y: curve.p2.y - curve.target.y });
  const args = `${target},${start},${end},${count | 0}`;
  switch (format) {
    case 'pointsBuilder': return `PointsBuilder().addBezierCurve(${args})`;
    case 'pointsBuilderChain': return `.addBezierCurve(${args})`;
    case 'styleScale': return `HelperUtil.bezierValueScaleStyle(${count | 0},0.01,1.0,${start},${end})`;
    case 'groupScale': return `HelperUtil.bezierValueScaleGroup(${count | 0},0.01,1.0,${start},${end})`;
    case 'compositionScale': return `HelperUtil.bezierValueScaleComposition(${count | 0},0.01,1.0,${start},${end})`;
    default: return `Math3DUtil.generateBezierCurve(${args})`;
  }
}

export const PADDING = 52;
export function toScreen(point: Point, range: Range, width: number, height: number): Point {
  const span = range.max - range.min;
  return {
    x: PADDING + ((point.x - range.min) / span) * (width - PADDING * 2),
    y: height - PADDING - ((point.y - range.min) / span) * (height - PADDING * 2),
  };
}
export function screenDeltaToWorld(delta: Point, range: Range, width: number, height: number): Point {
  const span = range.max - range.min;
  return { x: delta.x / (width - PADDING * 2) * span, y: -delta.y / (height - PADDING * 2) * span };
}
export function hitTest(state: BezierState, range: Range, width: number, height: number, point: Point): Handle | null {
  const handles = state.mode === 'value' ? [state.p1, state.p2]
    : speedHandles(state, speedRange(state, Math.max(64, state.count | 0)));
  const distances = handles.map(handle => {
    const screen = toScreen(handle, range, width, height);
    return Math.hypot(point.x - screen.x, point.y - screen.y);
  });
  if (distances[0] <= 14 && distances[0] <= distances[1]) return state.mode === 'value' ? 'p1' : 's1';
  if (distances[1] <= 14) return state.mode === 'value' ? 'p2' : 's2';
  return null;
}
