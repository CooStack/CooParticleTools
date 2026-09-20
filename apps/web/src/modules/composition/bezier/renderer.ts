import { compact, curvePoints, evaluateAtTick, pad, safeTick, xToPx, yToPx } from './math';
import type { BezierConfig, BezierMode, Bounds, Target, YRange } from './types';

export function canvasBounds(canvas: HTMLCanvasElement): Bounds {
  const w = Math.max(320, canvas.clientWidth || 320);
  const h = Math.max(240, canvas.clientHeight || 240);
  return { w, h, iw: w - pad.l - pad.r, ih: h - pad.t - pad.b };
}

export function renderCurve(
  canvas: HTMLCanvasElement, state: BezierConfig, mode: BezierMode,
  yr: YRange, drag: Target, hover: Target
): void {
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return;
  const b = canvasBounds(canvas);
  if (canvas.width !== b.w || canvas.height !== b.h) {
    canvas.width = b.w;
    canvas.height = b.h;
  }
  const style = getComputedStyle(canvas);
  const color = (name: string, fallback: string) => style.getPropertyValue(`--bezier-chart-${name}`).trim() || fallback;
  const tick = safeTick(state, mode);
  const px = (x: number) => xToPx(x, b, tick);
  const py = (y: number) => yToPx(y, b, yr);
  const line = (x0: number, y0: number, x1: number, y1: number) => {
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
  };
  ctx.clearRect(0, 0, b.w, b.h);
  ctx.save();
  ctx.strokeStyle = color('grid', 'rgba(255,255,255,0.08)');
  ctx.lineWidth = 1;
  const gx = Math.max(4, Math.min(10, tick));
  ctx.beginPath();
  for (let i = 0; i <= gx; i++) line(pad.l + i / gx * b.iw, pad.t, pad.l + i / gx * b.iw, pad.t + b.ih);
  for (let i = 0; i <= 6; i++) line(pad.l, pad.t + i / 6 * b.ih, pad.l + b.iw, pad.t + i / 6 * b.ih);
  ctx.stroke();
  ctx.restore();

  for (const [target, y] of [['ymax', pad.t], ['ymin', pad.t + b.ih]] as const) {
    const active = drag === target;
    const suffix = active ? '-active' : hover === target ? '-hover' : '';
    ctx.save();
    ctx.fillStyle = color(`range-fill${suffix}`, 'rgba(201,111,98,0.1)');
    ctx.strokeStyle = color(`range-stroke${suffix}`, 'rgba(201,111,98,0.6)');
    ctx.lineWidth = active ? 1.8 : 1.2;
    ctx.setLineDash(active ? [8, 4] : [6, 5]);
    ctx.fillRect(pad.l, y - 6, b.iw, 12);
    ctx.strokeRect(pad.l + 0.5, y - 5.5, b.iw - 1, 11);
    ctx.setLineDash([]);
    ctx.fillRect(pad.l + b.iw * 0.5 - 16, y - 2, 32, 4);
    ctx.restore();
  }
  ctx.save();
  ctx.fillStyle = color('text', '#ecf0f5');
  ctx.font = '12px ui-monospace,Consolas,monospace';
  ctx.fillText('0', pad.l - 6, pad.t + b.ih + 20);
  ctx.fillText(String(tick), pad.l + b.iw - 18, pad.t + b.ih + 20);
  ctx.fillText(compact(yr.hi), 8, pad.t + 4);
  ctx.fillText(compact(yr.lo), 8, pad.t + b.ih);
  ctx.fillStyle = color('muted', 'rgba(152,166,181,0.72)');
  ctx.font = '10px ui-monospace,Consolas,monospace';
  ctx.fillText('drag/edit', 8, pad.t + 16);
  ctx.fillText('drag/edit', 8, pad.t + b.ih - 10);
  ctx.restore();

  const { p0, p1, p2, p3 } = curvePoints(state, mode);
  ctx.save();
  ctx.strokeStyle = color('helper', 'rgba(143,191,174,0.52)');
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(px(p0.x), py(p0.y));
  for (const p of [p1, p2, p3]) ctx.lineTo(px(p.x), py(p.y));
  ctx.stroke();
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = color('baseline', 'rgba(236,240,245,0.32)');
  ctx.setLineDash([6, 6]);
  ctx.beginPath();
  line(px(0), py(state.min), px(tick), py(state.max));
  ctx.stroke();
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = color('snap', 'rgba(143,191,174,0.32)');
  ctx.setLineDash([4, 6]);
  ctx.beginPath();
  line(pad.l, py(state.min), pad.l + b.iw, py(state.min));
  line(pad.l, py(state.max), pad.l + b.iw, py(state.max));
  ctx.stroke();
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = color('curve', '#a9c2d4');
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  const samples = Math.max(80, tick * 6);
  for (let i = 0; i <= samples; i++) {
    const x = i / samples * tick;
    const y = evaluateAtTick(x, state, mode);
    if (i === 0) ctx.moveTo(px(x), py(y));
    else ctx.lineTo(px(x), py(y));
  }
  ctx.stroke();
  ctx.restore();
  for (const [point, label, kind] of [[p0, 'S', 'start'], [p3, 'E', 'start'], [p1, 'C1', 'handle'], [p2, 'C2', 'handle']] as const) {
    ctx.save();
    ctx.fillStyle = color(kind, kind === 'start' ? '#8fbfae' : '#b49363');
    ctx.beginPath();
    ctx.arc(px(point.x), py(point.y), 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = color('point-stroke', '#0b1017');
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = color('text', '#ecf0f5');
    ctx.font = '11px ui-monospace,Consolas,monospace';
    ctx.fillText(label, px(point.x) + 8, py(point.y) - 8);
    ctx.restore();
  }
}
