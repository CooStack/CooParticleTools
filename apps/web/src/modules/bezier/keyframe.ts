interface SegmentEnd {
  interpolation: 'hold' | 'linear' | 'bezier';
  handles?: number[];
  offsets?: number[];
}

export const defaultHandles = [0.33, 0, 0.67, 1];

export function cubic(t: number, p: number, q: number, a = 0, b = 1) {
  return (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * p + 3 * (1 - t) * t * t * q + t ** 3 * b;
}

export function controlValues(key: SegmentEnd, a: number, b: number) {
  const h = key.handles || defaultHandles;
  return key.offsets ? [a + key.offsets[0], b + key.offsets[1]] : [a * (1 - h[1]) + b * h[1], a * (1 - h[3]) + b * h[3]];
}

// 到达帧定义前一段的插值。横轴是时间，先反求曲线参数再采样纵轴。
export function progressAt(key: SegmentEnd, u: number, a = 0, b = 1) {
  if (u <= 0) return a;
  if (u >= 1) return b;
  if (key.interpolation === 'linear') return a * (1 - u) + b * u;
  if (key.interpolation !== 'bezier') return a;
  const [x1, , x2] = key.handles || defaultHandles;
  const [p, q] = controlValues(key, a, b);
  let lo = 0, hi = 1;
  for (let i = 0; i < 32; i++) {
    const mid = (lo + hi) / 2;
    if (cubic(mid, x1, x2) < u) lo = mid;
    else hi = mid;
  }
  return cubic((lo + hi) / 2, p, q, a, b);
}
