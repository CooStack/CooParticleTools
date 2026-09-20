export type BezierMode = 'scale' | 'angle_ease';
export type Handle = 'c1' | 'c2';
export type RangeTarget = 'ymin' | 'ymax';
export type Target = Handle | RangeTarget | '';
export interface Point { x: number; y: number }
export interface YRange { lo: number; hi: number }
export interface Bounds { w: number; h: number; iw: number; ih: number }
export interface BezierConfig {
  min: number;
  max: number;
  tick: number;
  c1x: number;
  c1y: number;
  c1z: number;
  c2x: number;
  c2y: number;
  c2z: number;
}
export interface BezierState extends BezierConfig { snapSEY: boolean }
export interface CompositionBezierApi {
  getBezierConfig(): BezierConfig;
  setBezierConfig(config: unknown): void;
}
export type BezierWindow = Window & Partial<CompositionBezierApi>;
