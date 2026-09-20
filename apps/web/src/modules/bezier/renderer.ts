import {
  bezierDerivative, bezierPoint, PADDING, slope, slopeToDisplayY,
  speedHandles, speedRange, toScreen,
  type BezierState, type Point, type Range,
} from './math.ts';

export interface RenderState { curve: BezierState; range: Range }
export interface BezierRenderer { invalidate(): void; dispose(): void }

/** The renderer owns only canvas resources; all editor state belongs to Vue. */
export function createBezierRenderer(canvas: HTMLCanvasElement, read: () => RenderState): BezierRenderer {
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('Bezier canvas requires a 2D context');
  const ctx = context;
  let frame = 0;
  let disposed = false;
  const pad = PADDING;

  function draw(): void {
    frame = 0;
    if (disposed) return;
    const { curve, range } = read();
    const { width: w, height: h } = canvas.getBoundingClientRect();
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const screen = (point: Point) => toScreen(point, range, w, h);
    const mono = getComputedStyle(canvas).getPropertyValue('--mono');
    ctx.fillStyle = '#080c12';
    ctx.fillRect(0, 0, w, h);
    const gradient = ctx.createRadialGradient(w * 0.35, h * 0.25, 50, w * 0.35, h * 0.25, Math.max(w, h));
    gradient.addColorStop(0, 'rgba(71,162,237,0.08)');
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(34,49,73,1)';
    ctx.lineWidth = 1;
    ctx.strokeRect(pad, pad, w - pad * 2, h - pad * 2);
    ctx.strokeStyle = 'rgba(34,49,73,0.55)';
    for (let i = 1; i < 10; i++) {
      const gx = pad + (w - pad * 2) * (i / 10);
      const gy = pad + (h - pad * 2) * (i / 10);
      ctx.beginPath();
      ctx.moveTo(gx, pad); ctx.lineTo(gx, h - pad); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(pad, gy); ctx.lineTo(w - pad, gy); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(159,178,207,0.9)';
    ctx.font = `12px ${mono}`;
    ctx.fillText(range.min.toFixed(2), pad - 18, h - pad + 18);
    ctx.fillText(range.max.toFixed(2), w - pad - 54, h - pad + 18);
    ctx.fillText(range.max.toFixed(2), pad - 54, pad + 6);

    const n = Math.max(2, curve.count | 0);
    const speeds = speedRange(curve, n);
    if (curve.mode === 'speed') {
      ctx.strokeStyle = 'rgba(255,255,255,0.10)';
      ctx.lineWidth = 2;
      const a = screen({ x: 0, y: curve.target.y * 0.5 });
      const b = screen({ x: curve.target.x, y: curve.target.y * 0.5 });
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    for (const [width, color] of [[6, 'rgba(71,162,237,0.18)'], [3, 'rgba(71,162,237,0.95)']] as const) {
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1);
        const point = bezierPoint(curve, t);
        if (curve.mode === 'speed') point.y = slopeToDisplayY(slope(bezierDerivative(curve, t)), speeds, curve.target.y);
        const s = screen(point);
        if (i === 0) ctx.moveTo(s.x, s.y);
        else ctx.lineTo(s.x, s.y);
      }
      ctx.stroke();
    }
    if (!curve.showHelpers) return;
    function drawPoint(point: Point, label: string, accent: boolean): void {
      const s = screen(point);
      ctx.beginPath(); ctx.arc(s.x, s.y, 7, 0, Math.PI * 2);
      ctx.fillStyle = accent ? 'rgba(71,162,237,0.95)' : 'rgba(207,224,255,0.95)';
      ctx.fill();
      ctx.beginPath(); ctx.arc(s.x, s.y, 12, 0, Math.PI * 2);
      ctx.strokeStyle = accent ? 'rgba(71,162,237,0.30)' : 'rgba(207,224,255,0.28)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = 'rgba(207,224,255,0.92)';
      ctx.font = `12px ${mono}`;
      ctx.fillText(label, s.x + 10, s.y - 10);
    }
    if (curve.mode === 'value') {
      const points = [{ x: 0, y: 0 }, curve.p1, curve.p2, curve.target].map(screen);
      ctx.strokeStyle = 'rgba(159,178,207,0.28)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      points.forEach((point, index) => index === 0 ? ctx.moveTo(point.x, point.y) : ctx.lineTo(point.x, point.y));
      ctx.stroke();
      ctx.fillStyle = 'rgba(159,178,207,0.85)';
      for (const point of [points[0], points[3]]) {
        ctx.beginPath(); ctx.arc(point.x, point.y, 4, 0, Math.PI * 2); ctx.fill();
      }
      drawPoint(curve.p1, 'P1', true);
      drawPoint(curve.p2, 'P2', false);
    } else {
      // The original handles use at least 64 samples even when the curve uses fewer.
      const [s1, s2] = speedHandles(curve, speedRange(curve, Math.max(64, curve.count | 0)));
      drawPoint(s1, 'S1', true);
      drawPoint(s2, 'S2', false);
    }
  }
  function invalidate(): void {
    if (!disposed && !frame) frame = requestAnimationFrame(draw);
  }
  const observer = new ResizeObserver(invalidate);
  observer.observe(canvas);
  window.addEventListener('resize', invalidate);
  document.fonts.addEventListener('loadingdone', invalidate);
  // Initial pixels are ready before the host announces editorReady.
  draw();
  return {
    invalidate,
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', invalidate);
      document.fonts.removeEventListener('loadingdone', invalidate);
    },
  };
}
