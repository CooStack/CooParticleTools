import type { BezierConfig, BezierMode, BezierState, Bounds, Handle, Point, YRange } from './types';
import { normalizeThemeId } from '../../theme/options.js';

export const configKeys = ['min', 'max', 'tick', 'c1x', 'c1y', 'c1z', 'c2x', 'c2y', 'c2z'] as const;
export const pad = { l: 44, r: 16, t: 16, b: 34 };
export const num = (value: unknown, fallback = 0): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};
export const clamp = (value: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, value));
export const safeTick = (state: BezierConfig, mode: BezierMode): number =>
  mode === 'scale' ? Math.max(1, Math.trunc(num(state.tick || 1))) : 1;
export const compact = (value: number, digits = 6): string =>
  Math.abs(value) < 1e-9 ? '0' : value.toFixed(digits).replace(/0+$/g, '').replace(/\.$/, '');

export function normalizeState(state: BezierState, mode: BezierMode): void {
  for (const key of configKeys) state[key] = num(state[key]);
  state.tick = safeTick(state, mode);
  state.c1x = clamp(state.c1x, 0, state.tick);
  state.c2x = mode === 'scale' ? clamp(state.c2x, 0, state.tick) : clamp(state.c2x, -state.tick, 0);
  state.snapSEY = !!state.snapSEY;
}

export function parseQuery(query: string) {
  const q = new URLSearchParams(query);
  const mode: BezierMode = q.get('mode') === 'angle_ease' ? 'angle_ease' : 'scale';
  // Preserve Number(null) === 0 from the embedded tool's existing URL contract.
  const state: BezierState = {
    min: num(q.get('min'), 0.01), max: num(q.get('max'), 4),
    tick: mode === 'scale' ? Math.max(1, Math.trunc(num(q.get('tick'), 18))) : 1,
    c1x: num(q.get('c1x'), 0.17106), c1y: num(q.get('c1y'), 0.49026), c1z: num(q.get('c1z')),
    c2x: num(q.get('c2x'), -0.771523), c2y: num(q.get('c2y'), -0.116883), c2z: num(q.get('c2z')),
    snapSEY: q.get('snapSEY') === '1'
  };
  normalizeState(state, mode);
  return { mode, theme: normalizeThemeId(q.get('theme')), state };
}

export function applyConfig(state: BezierState, mode: BezierMode, config: unknown): void {
  if (!config || typeof config !== 'object') return;
  for (const key of configKeys) {
    if (key in config) state[key] = num((config as Record<string, unknown>)[key], state[key]);
  }
  normalizeState(state, mode);
}

export function exportConfig(state: BezierState, mode: BezierMode): BezierConfig {
  normalizeState(state, mode);
  const { snapSEY: _snap, ...config } = state;
  return config;
}

export function handlePoint(target: Handle, state: BezierConfig, mode: BezierMode): Point {
  const tick = safeTick(state, mode);
  if (target === 'c1') return {
    x: clamp(state.c1x, 0, tick), y: mode === 'scale' ? state.c1y : state.min + state.c1y
  };
  return mode === 'scale'
    ? { x: clamp(state.c2x, 0, tick), y: state.c2y }
    : { x: tick + clamp(state.c2x, -tick, 0), y: state.max + state.c2y };
}

export function curvePoints(state: BezierConfig, mode: BezierMode) {
  return {
    p0: { x: 0, y: state.min }, p1: handlePoint('c1', state, mode),
    p2: handlePoint('c2', state, mode), p3: { x: safeTick(state, mode), y: state.max }
  };
}

export function handleModel(target: Handle, point: Point, state: BezierConfig, mode: BezierMode): Point {
  const tick = safeTick(state, mode);
  const x = clamp(point.x, 0, tick);
  if (mode === 'scale') return { x, y: point.y };
  return target === 'c1'
    ? { x, y: point.y - state.min }
    : { x: clamp(x - tick, -tick, 0), y: point.y - state.max };
}

export function resetLinear(state: BezierState, mode: BezierMode): void {
  const tick = safeTick(state, mode);
  const delta = state.max - state.min;
  state.c1x = tick / 3;
  state.c1y = mode === 'scale' ? state.min + delta / 3 : delta / 3;
  state.c2x = mode === 'scale' ? tick * 2 / 3 : -tick / 3;
  state.c2y = mode === 'scale' ? state.min + delta * 2 / 3 : -delta / 3;
}

export function autoYRange(state: BezierConfig, mode: BezierMode): YRange {
  const values = Object.values(curvePoints(state, mode)).map(p => p.y);
  const lo = Math.min(...values);
  let hi = Math.max(...values);
  if (Math.abs(hi - lo) < 1e-6) hi = lo + 1;
  const margin = (hi - lo) * 0.14;
  return { lo: lo - margin, hi: hi + margin };
}
export function normalizeYRange(lo: number, hi: number): YRange {
  const a = Math.min(lo, hi);
  return { lo: a, hi: Math.max(a + 1e-6, Math.max(lo, hi)) };
}
export const xToPx = (x: number, b: Bounds, tick: number): number => pad.l + clamp(x, 0, tick) / tick * b.iw;
export const pxToX = (px: number, b: Bounds, tick: number): number => clamp((px - pad.l) / Math.max(1, b.iw), 0, 1) * tick;
export const yToPx = (y: number, b: Bounds, yr: YRange): number => pad.t + (1 - (y - yr.lo) / (yr.hi - yr.lo)) * b.ih;
export const pxToY = (py: number, b: Bounds, yr: YRange): number => yr.lo + (1 - (py - pad.t) / Math.max(1, b.ih)) * (yr.hi - yr.lo);
export const cubic = (a: number, b: number, c: number, d: number, t: number): number => {
  const inv = 1 - t;
  return inv ** 3 * a + 3 * inv ** 2 * t * b + 3 * inv * t ** 2 * c + t ** 3 * d;
};
export function evaluateAtTick(xTick: number, state: BezierConfig, mode: BezierMode): number {
  const tick = safeTick(state, mode);
  const x = clamp(num(xTick), 0, tick);
  const { p0, p1, p2, p3 } = curvePoints(state, mode);
  if (x <= 0) return p0.y;
  if (x >= tick) return p3.y;
  let lo = 0, hi = 1, mid = 0.5;
  for (let i = 0; i < 26; i++) {
    mid = (lo + hi) * 0.5;
    if (cubic(p0.x, p1.x, p2.x, p3.x, mid) < x) lo = mid;
    else hi = mid;
  }
  return cubic(p0.y, p1.y, p2.y, p3.y, mid);
}
