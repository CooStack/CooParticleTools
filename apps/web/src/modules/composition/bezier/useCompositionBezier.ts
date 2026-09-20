import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import {
  applyConfig, autoYRange, clamp, compact, exportConfig, handleModel, handlePoint,
  normalizeState, normalizeYRange, num, pad, parseQuery, pxToX, pxToY, resetLinear, xToPx, yToPx
} from './math';
import { canvasBounds, renderCurve } from './renderer';
import type { BezierConfig, BezierWindow, CompositionBezierApi, Handle, Point, RangeTarget, Target, YRange } from './types';

export function useCompositionBezier(query: string, parentBridge: boolean) {
  const parsed = parseQuery(query);
  const mode = parsed.mode;
  const state = reactive(parsed.state);
  const chart = ref<HTMLCanvasElement | null>(null);
  const root = ref<HTMLElement | null>(null);
  const status = ref('就绪');
  const drag = ref<Target>('');
  const hover = ref<Target>('');
  const manualRange = ref<YRange | null>(null);
  const frozenRange = ref<YRange | null>(null);
  const yRange = computed(() => manualRange.value || frozenRange.value || autoYRange(state, mode));
  const dialog = reactive({ target: '' as RangeTarget | '', value: '' as string | number, invalid: false });
  const dialogTitle = computed(() => dialog.target === 'ymax' ? 'Edit Y upper limit' : 'Edit Y lower limit');
  const cursor = computed(() => {
    const target = drag.value || hover.value;
    return target === 'c1' || target === 'c2' ? (drag.value ? 'grabbing' : 'grab')
      : target ? 'ns-resize' : 'crosshair';
  });
  let pointerId: number | null = null;
  let anchor: (YRange & { pointerY: number; valuePerPixel: number }) | null = null;
  let raf = 0;
  let disposed = false;
  let resizeObserver: ResizeObserver | undefined;
  let themeObserver: MutationObserver | undefined;
  let previousTheme: string | null = null;
  let previousOwner: string | null = null;
  let restoreApi: (() => void) | undefined;

  function scheduleRender(): void {
    if (disposed || !chart.value) return;
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      raf = 0;
      if (chart.value) renderCurve(chart.value, state, mode, yRange.value, drag.value, hover.value);
    });
  }
  const api: CompositionBezierApi = {
    getBezierConfig: () => exportConfig(state, mode),
    setBezierConfig: (config: unknown) => applyConfig(state, mode, config)
  };
  function setField(key: keyof BezierConfig, value: unknown): void {
    state[key] = num(value);
    normalizeState(state, mode);
  }
  function vectorValue(handle: Handle): string {
    return `Vec3(${state[`${handle}x`]}, ${state[`${handle}y`]}, ${state[`${handle}z`]})`;
  }
  function setVector(handle: Handle, value: unknown): void {
    // VectorInput emits its shared Vec3 literal contract, not an object.
    if (typeof value !== 'string') return;
    const match = /^Vec3\(([^)]+)\)$/.exec(value);
    if (!match) return;
    const values = match[1].split(',').map(Number);
    if (values.length !== 3 || values.some(v => !Number.isFinite(v))) return;
    state[`${handle}x`] = values[0];
    state[`${handle}y`] = values[1];
    state[`${handle}z`] = values[2];
    normalizeState(state, mode);
  }
  function reset(): void {
    resetLinear(state, mode);
    status.value = 'Reset to linear';
  }
  function position(event: MouseEvent): Point {
    const rect = chart.value!.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }
  function pick(point: Point): Target {
    if (!chart.value) return '';
    const b = canvasBounds(chart.value);
    const yr = yRange.value;
    const distance = (handle: Handle) => {
      const p = handlePoint(handle, state, mode);
      return Math.hypot(xToPx(p.x, b, state.tick) - point.x, yToPx(p.y, b, yr) - point.y);
    };
    const a = distance('c1'), c = distance('c2');
    if (a <= 14 && a <= c) return 'c1';
    if (c <= 14) return 'c2';
    const inBorder = point.x >= pad.l - 12 && point.x <= pad.l + b.iw + 12;
    if (inBorder && Math.abs(point.y - pad.t) <= 14) return 'ymax';
    if (inBorder && Math.abs(point.y - pad.t - b.ih) <= 14) return 'ymin';
    if (point.x >= 0 && point.x <= pad.l + 14) {
      if (Math.abs(point.y - pad.t) <= 22) return 'ymax';
      if (Math.abs(point.y - pad.t - b.ih) <= 22) return 'ymin';
    }
    return '';
  }
  function ensureManualRange(): YRange {
    return manualRange.value ||= { ...autoYRange(state, mode) };
  }
  function clearDrag(text = ''): void {
    const id = pointerId;
    drag.value = '';
    pointerId = null;
    anchor = null;
    frozenRange.value = null;
    if (id !== null && chart.value?.hasPointerCapture(id)) chart.value.releasePointerCapture(id);
    if (text) status.value = text;
  }
  function pointerDown(event: PointerEvent): void {
    if (!chart.value || pointerId !== null) return;
    event.preventDefault();
    const p = position(event);
    drag.value = pick(p);
    hover.value = drag.value || hover.value;
    if (!drag.value) return;
    if (drag.value === 'ymax' || drag.value === 'ymin') {
      const range = ensureManualRange();
      anchor = { ...range, pointerY: p.y, valuePerPixel: (range.hi - range.lo) / Math.max(1, canvasBounds(chart.value).ih) };
    } else {
      frozenRange.value = manualRange.value ? null : autoYRange(state, mode);
    }
    pointerId = event.pointerId;
    chart.value.setPointerCapture(event.pointerId);
    status.value = drag.value === 'ymax' ? 'Dragging Y upper limit'
      : drag.value === 'ymin' ? 'Dragging Y lower limit' : `Dragging ${drag.value.toUpperCase()}`;
  }
  function pointerMove(event: PointerEvent): void {
    if (!chart.value) return;
    const p = position(event);
    if (!drag.value) {
      hover.value = pick(p);
      return;
    }
    if (event.pointerId !== pointerId) return;
    const b = canvasBounds(chart.value);
    if (drag.value === 'ymax' || drag.value === 'ymin') {
      if (!anchor) return;
      const minSpan = Math.max(1e-6, (anchor.hi - anchor.lo) * 0.01);
      const delta = -(p.y - anchor.pointerY) * anchor.valuePerPixel;
      manualRange.value = drag.value === 'ymax'
        ? normalizeYRange(anchor.lo, Math.max(anchor.lo + minSpan, anchor.hi + delta))
        : normalizeYRange(Math.min(anchor.hi - minSpan, anchor.lo + delta), anchor.hi);
      return;
    }
    const yr = yRange.value;
    let y = pxToY(clamp(p.y, pad.t - b.ih, pad.t + b.ih * 2), b, yr);
    if (state.snapSEY && !event.shiftKey) {
      if (Math.abs(p.y - yToPx(state.min, b, yr)) <= 7) y = state.min;
      else if (Math.abs(p.y - yToPx(state.max, b, yr)) <= 7) y = state.max;
    }
    const next = handleModel(drag.value, { x: pxToX(p.x, b, state.tick), y }, state, mode);
    state[`${drag.value}x`] = next.x;
    state[`${drag.value}y`] = next.y;
  }
  function pointerEnd(event: PointerEvent): void {
    if (!drag.value || event.pointerId !== pointerId) return;
    clearDrag(event.type === 'pointerup' ? 'Curve updated' : 'Drag canceled');
  }
  function pointerLeave(): void {
    if (!drag.value) hover.value = '';
  }
  function doubleClick(event: MouseEvent): void {
    if (!chart.value) return;
    const p = position(event), b = canvasBounds(chart.value);
    if (p.x < 0 || p.x > pad.l + 14) return;
    const top = Math.abs(p.y - pad.t) <= 22;
    if (!top && Math.abs(p.y - pad.t - b.ih) > 22) return;
    event.preventDefault();
    dialog.target = top ? 'ymax' : 'ymin';
    dialog.value = compact(top ? yRange.value.hi : yRange.value.lo);
    dialog.invalid = false;
  }
  function closeDialog(): void {
    dialog.target = '';
    dialog.invalid = false;
    chart.value?.focus({ preventScroll: true });
  }
  function confirmDialog(): void {
    const value = Number(dialog.value);
    if (!Number.isFinite(value)) {
      dialog.invalid = true;
      status.value = 'Invalid number';
      return;
    }
    if (!dialog.target) return;
    const base = ensureManualRange();
    const minSpan = Math.max(1e-6, (base.hi - base.lo) * 0.01);
    if (dialog.target === 'ymax') {
      manualRange.value = normalizeYRange(base.lo, Math.max(value, base.lo + minSpan));
      status.value = 'Y upper limit updated';
    } else {
      manualRange.value = normalizeYRange(Math.min(value, base.hi - minSpan), base.hi);
      status.value = 'Y lower limit updated';
    }
    closeDialog();
  }
  function message(event: MessageEvent<unknown>): void {
    if (event.origin !== window.location.origin || event.source !== window.parent) return;
    const data = event.data;
    if (data && typeof data === 'object' && 'type' in data && data.type === 'cb-bezier-init') {
      api.setBezierConfig('payload' in data ? data.payload : {});
    }
  }
  watch([state, yRange, drag, hover], scheduleRender, { deep: true, flush: 'post' });
  onMounted(() => {
    if (parentBridge) {
      previousTheme = document.body.getAttribute('data-theme');
      previousOwner = document.body.getAttribute('data-composition-bezier');
      document.body.setAttribute('data-theme', parsed.theme);
      document.body.setAttribute('data-composition-bezier', '');
      const host = window as BezierWindow;
      const get = host.getBezierConfig, set = host.setBezierConfig;
      host.getBezierConfig = api.getBezierConfig;
      host.setBezierConfig = api.setBezierConfig;
      restoreApi = () => {
        if (host.getBezierConfig === api.getBezierConfig) {
          if (get) host.getBezierConfig = get;
          else delete host.getBezierConfig;
        }
        if (host.setBezierConfig === api.setBezierConfig) {
          if (set) host.setBezierConfig = set;
          else delete host.setBezierConfig;
        }
      };
      window.addEventListener('message', message);
    }
    resizeObserver = new ResizeObserver(scheduleRender);
    if (chart.value) resizeObserver.observe(chart.value);
    themeObserver = new MutationObserver(scheduleRender);
    themeObserver.observe(document.body, { attributes: true, attributeFilter: ['data-theme', 'style', 'class'] });
    if (root.value) themeObserver.observe(root.value, { attributes: true, attributeFilter: ['data-theme', 'style', 'class'] });
    window.addEventListener('resize', scheduleRender);
    scheduleRender();
  });
  onBeforeUnmount(() => {
    disposed = true;
    clearDrag();
    cancelAnimationFrame(raf);
    resizeObserver?.disconnect();
    themeObserver?.disconnect();
    window.removeEventListener('resize', scheduleRender);
    window.removeEventListener('message', message);
    restoreApi?.();
    if (parentBridge) {
      if (document.body.getAttribute('data-theme') === parsed.theme) {
        if (previousTheme === null) document.body.removeAttribute('data-theme');
        else document.body.setAttribute('data-theme', previousTheme);
      }
      if (previousOwner === null) document.body.removeAttribute('data-composition-bezier');
      else document.body.setAttribute('data-composition-bezier', previousOwner);
    }
  });
  return {
    api, state, mode, chart, root, status, cursor, dialog, dialogTitle,
    setField, vectorValue, setVector, reset, pointerDown, pointerMove, pointerEnd, pointerLeave,
    doubleClick, closeDialog, confirmDialog
  };
}
