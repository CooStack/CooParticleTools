import { allowsUiMotion } from '../modules/workspace/ui-motion.ts';
import { ref, shallowRef, watch, type Ref } from 'vue';
import * as Blockly from 'blockly/core';
import { TICK_ENTRY, tickActionInputPorts, type TickAction } from '../modules/tick-actions.ts';
import { acceptsTickValue, type TickBlockLayout } from '../modules/tick-blocks.ts';
import { readTickWorkspace } from '../modules/tick-blockly.ts';
import { createTickWorkspace, mountTickForms, tickSnaps, type FormMount, type Snap } from '../modules/tick-blockly-view.ts';

// 编辑字段只更新 Vue，连接或端口变化才重建原生块，避免每次输入打断焦点和表达式补全。
function structure(flow: TickAction[]) {
  return JSON.stringify(flow.map(action => [action.id, action.kind, action.next, action.body, action.otherwise, action.inputs,
    tickActionInputPorts(action).filter(port => acceptsTickValue(action, port)).map(port => [port.key, port.label])]));
}

export function useTickViewport(props: { flow: TickAction[]; selected: TickAction; editor: { label: (kind: string) => string } },
  layout: Ref<TickBlockLayout | { error: string }>, family: (kind: string) => string,
  commit: (flow: TickAction[]) => void, report: (message: string) => void) {
  const scene = ref<HTMLElement>();
  const surface = ref<HTMLElement>();
  const forms = shallowRef<FormMount[]>([]);
  const snaps = shallowRef<Snap[]>([]);
  const zoom = ref(100);
  const panning = ref(false);
  const transform = ref('');
  let workspace: Blockly.WorkspaceSvg | undefined;
  let pan: { pointer: number; x: number; y: number; left: number; top: number } | undefined;
  let rendered = '';
  let frame = 0;
  let pendingFocus = '';
  let initial = true;
  let customCamera = false;
  let zoomFrame = 0;
  let targetZoom = 100;
  const positions = new Map<string, { x: number; y: number }>();

  function syncCamera() {
    if (!workspace) return;
    const { scale, scrollX, scrollY } = workspace;
    zoom.value = Math.round(scale * 100);
    transform.value = `translate(${scrollX}px, ${scrollY}px) scale(${scale})`;
    scene.value!.style.backgroundPosition = `${scrollX}px ${scrollY}px`;
    scene.value!.style.backgroundSize = `${20 * scale}px ${20 * scale}px`;
  }
  function scroll(x: number, y: number) {
    workspace?.scroll(x, y);
    syncCamera();
  }
  function scrollBy(dx: number, dy: number) {
    stopZoom();
    if (dx || dy) customCamera = true;
    if (workspace) scroll(workspace.scrollX - dx, workspace.scrollY - dy);
  }
  function stopZoom() {
    cancelAnimationFrame(zoomFrame);
    zoomFrame = 0;
    scene.value?.removeAttribute('data-zooming');
  }
  // Interpolate the Blockly camera itself: SVG blocks, Vue sockets, grid and hit testing
  // all use the same scale, including when a drag interrupts a zoom.
  function moveCamera(scale: number, left: number, top: number, animate: boolean) {
    stopZoom();
    const ws = workspace!;
    const view = scene.value!;
    const { scale: start, scrollX, scrollY } = ws;
    targetZoom = scale * 100;
    const started = performance.now();
    if (!animate || view.ownerDocument.documentElement.dataset.motion !== 'full' || !allowsUiMotion(view)) {
      ws.setScale(scale);
      scroll(left, top);
      return;
    }
    view.setAttribute('data-zooming', '');
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, now - started) / 185);
      const amount = 1 - (1 - t) ** 3;
      ws.setScale(start + (scale - start) * amount);
      scroll(scrollX + (left - scrollX) * amount, scrollY + (top - scrollY) * amount);
      if (t < 1) zoomFrame = requestAnimationFrame(step);
      else stopZoom();
    };
    zoomFrame = requestAnimationFrame(step);
  }
  function center(fit = false, animate = false) {
    const view = scene.value;
    const entry = workspace?.getBlockById(TICK_ENTRY);
    if (!workspace || !view?.clientWidth || !entry) return;
    customCamera = fit;
    const bounds = fit ? workspace.getBlocksBoundingBox() : entry.getBoundingRectangle();
    const inset = Math.min(30, view.clientWidth * .045);
    const scale = fit ? Math.max(.25, Math.min(1, (view.clientWidth - inset * 2) / bounds.getWidth(),
      (view.clientHeight - inset * 2) / bounds.getHeight())) : 1;
    moveCamera(scale, Math.max(inset, (view.clientWidth - bounds.getWidth() * scale) / 2) - bounds.left * scale,
      inset - bounds.top * scale, animate);
  }
  function zoomBy(delta: number, event?: WheelEvent) {
    const view = scene.value;
    if (!view || !workspace) return;
    const percent = (zoomFrame ? targetZoom : zoom.value) + delta;
    const scale = Math.max(.25, Math.min(2, percent / 100));
    customCamera = true;
    const rect = view.getBoundingClientRect();
    const x = event ? (event.clientX - rect.left) * view.offsetWidth / rect.width : view.clientWidth / 2;
    const y = event ? (event.clientY - rect.top) * view.offsetHeight / rect.height : view.clientHeight / 2;
    const ratio = scale / workspace.scale;
    const left = x + (workspace.scrollX - x) * ratio;
    const top = y + (workspace.scrollY - y) * ratio;
    moveCamera(scale, left, top, true);
  }
  function wheel(event: WheelEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (event.ctrlKey || event.metaKey) zoomBy(-Math.sign(event.deltaY) * 10, event);
    else scrollBy(event.deltaX, event.deltaY);
  }
  function beginPan(event: PointerEvent) {
    stopZoom();
    const view = scene.value;
    if (!workspace || !view || !event.isPrimary || pan || !(event.target instanceof Element)) return;
    const head = event.target.closest('.piece-head');
    const blank = event.target.matches('.blocklyMainBackground, .blocklySvg, .block-scene');
    if (event.button !== 1 && (event.button !== 0 || (!blank && (!head || event.target.closest('.piece-icon'))))) return;
    event.preventDefault();
    event.stopPropagation();
    const label = head?.querySelector<HTMLElement>('.piece-label');
    (event.button === 0 && label ? label : view).focus({ preventScroll: true });
    pan = { pointer: event.pointerId, x: event.clientX, y: event.clientY, left: workspace.scrollX, top: workspace.scrollY };
    view.setPointerCapture(event.pointerId);
    panning.value = true;
    window.addEventListener('blur', cancelPan);
  }
  function movePan(event: PointerEvent) {
    const view = scene.value;
    if (!view || pan?.pointer !== event.pointerId) return;
    customCamera = true;
    const rect = view.getBoundingClientRect();
    scroll(pan.left + (event.clientX - pan.x) * view.offsetWidth / rect.width,
      pan.top + (event.clientY - pan.y) * view.offsetHeight / rect.height);
  }
  function endPan(event?: PointerEvent) {
    if (!pan || (event && event.pointerId !== pan.pointer)) return;
    const pointer = pan.pointer;
    pan = undefined;
    panning.value = false;
    if (scene.value?.hasPointerCapture(pointer)) scene.value.releasePointerCapture(pointer);
    window.removeEventListener('blur', cancelPan);
  }
  function cancelPan() {
    if (pan) scroll(pan.left, pan.top);
    endPan();
  }
  function reveal(element?: Element | null) {
    const view = scene.value;
    if (!view || !element) return;
    const rect = element.getBoundingClientRect();
    const bounds = view.getBoundingClientRect();
    const shift = (offset: number, size: number, available: number) => offset < 8 || size + 16 > available
      ? offset - 8 : Math.max(0, offset + size + 8 - available);
    scrollBy(shift(rect.left - bounds.left, rect.width, view.clientWidth), shift(rect.top - bounds.top, rect.height, view.clientHeight));
  }
  function arrange() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(async () => {
      const ws = workspace;
      if (!ws) return;
      await Blockly.renderManagement.finishQueuedRenders();
      if (ws !== workspace || ws.isDragging() || 'error' in layout.value || layout.value.needsRepair) return;
      const bounds = ws.getBlockById(TICK_ENTRY)!.getBoundingRectangle();
      let y = bounds.top;
      Blockly.Events.disable();
      try {
        for (const root of ws.getTopBlocks(false)) {
          if (root.id === TICK_ENTRY) continue;
          const pos = positions.get(root.id) || { x: bounds.right + 64, y };
          const current = root.getRelativeToSurfaceXY();
          root.moveBy(pos.x - current.x, pos.y - current.y);
          y = Math.max(y, pos.y + root.getHeightWidth().height + 28);
        }
      } finally { Blockly.Events.enable(); }
      ws.resizeContents();
      snaps.value = tickSnaps(ws, layout.value);
      if (initial && scene.value?.clientWidth) { center(); initial = false; }
      syncCamera();
      if (pendingFocus) {
        const block = ws.getBlockById(pendingFocus)?.getSvgRoot();
        const head = block?.querySelector<HTMLElement>('.piece-label');
        head?.focus({ preventScroll: true });
        reveal(head);
        if (block && allowsUiMotion(block)) {
          block.querySelector(':scope > .blocklyPath')?.animate([
            { fillOpacity: .55, strokeWidth: 3 }, { fillOpacity: 1, strokeWidth: 2 }
          ], { duration: 210, easing: 'ease-out' });
        }
        pendingFocus = '';
      }
    });
  }
  function load() {
    if (!workspace || 'error' in layout.value || layout.value.needsRepair) return;
    const key = structure(props.flow);
    if (key === rendered) return;
    workspace.cancelCurrentGesture();
    forms.value = mountTickForms(workspace, props.flow, layout.value, family, props.editor.label, arrange);
    rendered = key;
    snaps.value = tickSnaps(workspace, layout.value);
    arrange();
  }
  function restore() {
    rendered = '';
    load();
  }
  function cancelGesture() {
    if (!workspace?.isDragging()) return false;
    workspace.cancelCurrentGesture();
    restore();
    return true;
  }
  // Blockly 拖动时焦点可能在表单外，先于弹窗的 Escape 处理恢复原连接。
  function escapeDrag(event: KeyboardEvent) {
    if (event.key !== 'Escape' || event.isComposing || !cancelGesture()) return;
    event.preventDefault();
    event.stopPropagation();
  }
  function readChanges() {
    if (!workspace || workspace.isDragging() || !rendered || structure(props.flow) !== rendered) return;
    const result = readTickWorkspace(workspace, props.flow);
    if ('error' in result) {
      report(result.error);
      restore();
      return;
    }
    positions.clear();
    for (const root of workspace.getTopBlocks(false)) positions.set(root.id, root.getRelativeToSurfaceXY());
    if (result.actions !== props.flow) commit(result.actions);
    else arrange();
  }
  watch(surface, (element, _, cleanup) => {
    if (!element) return;
    const ws = workspace = createTickWorkspace(element);
    let width = 0;
    let height = 0;
    let readFrame = 0;
    ws.addChangeListener(event => {
      if (event.type === Blockly.Events.VIEWPORT_CHANGE) syncCamera();
      if (event.type === Blockly.Events.BLOCK_MOVE || event.type === Blockly.Events.BLOCK_DRAG) {
        cancelAnimationFrame(readFrame);
        readFrame = requestAnimationFrame(readChanges);
      }
    });
    const observer = new ResizeObserver(() => {
      if (!element.clientWidth || !element.clientHeight) return;
      const { scrollX, scrollY } = ws;
      Blockly.svgResize(ws);
      ws.updateScreenCalculationsIfScrolled();
      if (element.clientWidth !== width || element.clientHeight !== height) {
        stopZoom();
        // Keep the point at the centre of a manually positioned view when moving between windows.
        if (customCamera && width) {
          // Blockly rounds scroll offsets. Round each centre separately so a round trip is exact.
          scroll(scrollX + Math.floor(element.clientWidth / 2) - Math.floor(width / 2),
            scrollY + Math.floor(element.clientHeight / 2) - Math.floor(height / 2));
        } else initial = true;
        width = element.clientWidth;
        height = element.clientHeight;
        arrange();
      }
    });
    observer.observe(element);
    window.addEventListener('keydown', escapeDrag, true);
    window.addEventListener('blur', cancelGesture);
    cleanup(() => {
      window.removeEventListener('keydown', escapeDrag, true);
      window.removeEventListener('blur', cancelGesture);
      observer.disconnect();
      stopZoom();
      endPan();
      cancelAnimationFrame(frame);
      cancelAnimationFrame(readFrame);
      ws.dispose();
      workspace = undefined;
      rendered = '';
      forms.value = [];
      positions.clear();
    });
    load();
  }, { flush: 'post' });
  watch(() => props.flow, load, { flush: 'post' });
  watch([forms, () => props.selected.id], () => {
    for (const { id } of forms.value) workspace?.getBlockById(id)?.getSvgRoot().classList.toggle('piece-selected', props.selected.id === id);
  });
  return { scene, surface, forms, snaps, transform, zoom, panning, beginPan, movePan, endPan, cancelPan, wheel, center,
    zoomBy, reveal, scrollBy, focusAfterEdit: (id: string) => { pendingFocus = id; } };
}
