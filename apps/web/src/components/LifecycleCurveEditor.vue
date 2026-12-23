<template>
  <div ref="hostRef" class="curve-editor-host" :style="expanded ? { height: `${collapsedHeight}px` } : null">
  <Teleport :to="overlayTarget" :disabled="!expanded">
  <div ref="editorRef" v-bind="$attrs" class="curve-editor" :class="{ expanded, disabled: !curveActive, colorized: hasColorGradient }" :style="expandedStyle" @dblclick.self="toggleExpanded">
    <div class="curve-head">
      <div class="curve-drag-handle" @pointerdown="startWindowDrag">
        <div class="curve-title">{{ title }}</div>
        <div class="curve-meta">{{ valueRangeText }}</div>
      </div>
      <div class="curve-actions" @dblclick.stop>
        <label v-if="toggleable" class="curve-enable"><input v-model="curve.enabled" type="checkbox" />开启</label>
        <CustomSelect v-model="curve.mode" class="curve-select" :disabled="!curveActive" aria-label="曲线模式">
          <option value="linear">线性</option>
          <option value="bezier">贝塞尔</option>
        </CustomSelect>
        <button class="curve-btn" type="button" title="添加关键帧" aria-label="添加关键帧" :disabled="!curveActive || !canAddFrame" @click="addFrameAt(50)"><SharedIcon name="coo-keyframe-add" /></button>
        <button class="curve-btn" type="button" title="删除选中关键帧" aria-label="删除选中关键帧" :disabled="!curveActive || !canDeleteSelected" @click="deleteSelected"><SharedIcon name="coo-keyframe-remove" /></button>
        <button class="curve-btn" type="button" :title="expanded ? '收起' : '展开'" :aria-label="expanded ? '收起' : '展开'" @click="toggleExpanded"><SharedIcon :name="expanded ? 'coo-collapse' : 'maximize'" /></button>
      </div>
    </div>

    <div class="curve-stage" @dblclick.stop="toggleExpanded">
      <NumericInput
        class="curve-range-input curve-range-input--max"
        step="0.01"
        :model-value="displayMaxText"
        :disabled="!curveActive"
        aria-label="显示上限"
        title="显示上限；清空后恢复自动范围"
        @commit="updateDisplayBound('max', $event)"
        @click.stop
        @dblclick.stop
        @pointerdown.stop
      />
      <NumericInput
        class="curve-range-input curve-range-input--min"
        step="0.01"
        :model-value="displayMinText"
        :disabled="!curveActive"
        aria-label="显示下限"
        title="显示下限；清空后恢复自动范围"
        @commit="updateDisplayBound('min', $event)"
        @click.stop
        @dblclick.stop
        @pointerdown.stop
      />
      <svg
        ref="svgRef"
        class="curve-svg"
        :class="canvasPointerModeClass"
        viewBox="0 0 600 180"
        preserveAspectRatio="xMidYMid meet"
        @pointerdown="handleCanvasPointerDown"
        @pointerenter="updateCanvasPointerMode"
        @pointermove="updateCanvasPointerMode"
        @pointerleave="clearCanvasPointerMode"
      >
        <defs>
          <linearGradient :id="fillId" x1="0" y1="1" x2="0" y2="0">
            <stop offset="0%" :stop-color="hasColorGradient ? colorLow : 'var(--curve-fill-end)'" :stop-opacity="hasColorGradient ? 0.2 : 1" />
            <stop offset="100%" :stop-color="hasColorGradient ? colorHigh : 'var(--curve-fill-start)'" :stop-opacity="hasColorGradient ? 0.42 : 1" />
          </linearGradient>
          <linearGradient :id="strokeId" x1="0" y1="1" x2="0" y2="0">
            <stop offset="0%" :stop-color="colorLow" />
            <stop offset="100%" :stop-color="colorHigh" />
          </linearGradient>
        </defs>
        <g class="curve-grid">
          <line v-for="x in gridX" :key="`x_${x}`" :x1="x" y1="0" :x2="x" y2="180" />
          <line v-for="y in gridY" :key="`y_${y}`" x1="0" :y1="y" x2="600" :y2="y" />
        </g>
        <path class="curve-fill" :d="fillPath" :fill="`url(#${fillId})`" />
        <path class="curve-path" :d="linePath" :style="hasColorGradient ? { stroke: `url(#${strokeId})` } : null" />
        <g v-if="curve.mode === 'bezier'" class="curve-handles">
          <template v-for="segment in bezierHandleLines" :key="segment.key">
            <line :x1="segment.x1" :y1="segment.y1" :x2="segment.x2" :y2="segment.y2" />
            <line :x1="segment.x3" :y1="segment.y3" :x2="segment.x4" :y2="segment.y4" />
            <circle
              class="curve-handle"
              :cx="segment.x2"
              :cy="segment.y2"
              r="5"
              @pointerdown.stop="startHandleDrag(segment.prevId, 'out', $event)"
              @dblclick.stop
            />
            <circle
              class="curve-handle"
              :cx="segment.x4"
              :cy="segment.y4"
              r="5"
              @pointerdown.stop="startHandleDrag(segment.nextId, 'in', $event)"
              @dblclick.stop
            />
          </template>
        </g>
        <g>
          <circle
            v-for="(point, index) in plottedFrames"
            :key="point.id"
            class="curve-point"
            :class="{ selected: point.id === selectedId, locked: isEndpointFrame(point.id), deletable: canDeleteFrame(point.id) }"
            :cx="point.x"
            :cy="point.y"
            r="7"
            @pointerdown.stop="startPointDrag(point.id, $event)"
            @mousedown.stop="startPointMouseDrag(point.id, $event)"
            @click.stop="selectedId = point.id"
            @dblclick.stop
          />
        </g>
      </svg>
    </div>

    <div class="curve-frame-grid" @dblclick.stop>
      <div
        v-for="(frame, index) in sortedFrames"
        :key="frame.id"
        class="curve-frame-row"
        :class="{ selected: frame.id === selectedId }"
        @click="selectedId = frame.id"
      >
        <span class="frame-index">{{ index + 1 }}</span>
        <label>
          <span>%</span>
          <NumericInput class="curve-input" :min="0" :max="100" :step="1" :model-value="frame.time" :disabled="!curveActive || isEndpointFrame(frame.id)" @commit="updateFrame(frame.id, 'time', $event)" />
        </label>
        <label>
          <span>值</span>
          <NumericInput class="curve-input" :min="curve.min" :max="inputValueMax" :step="0.01" :model-value="frame.value" :disabled="!curveActive" @commit="updateFrame(frame.id, 'value', $event)" />
        </label>
      </div>
    </div>
  </div>
  </Teleport>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { allowsUiMotion } from '../modules/workspace/ui-motion.ts';
import NumericInput from './NumericInput.vue';
import CustomSelect from './CustomSelect.vue';
import SharedIcon from './SharedIcon.vue';
import {
  clampNumber,
  clampPercent,
  createCurveKeyframe,
  getLifecycleCurveDisplayBounds,
  getSortedKeyframes
} from '../modules/generator/curves.js';

defineOptions({ inheritAttrs: false });
const props = defineProps({
  title: { type: String, default: '曲线' },
  curve: { type: Object, required: true },
  hardMin: { type: Number, default: null },
  hardMax: { type: Number, default: null },
  valueSuffix: { type: String, default: '' },
  toggleable: { type: Boolean, default: false },
  maxFrames: { type: Number, default: null },
  colorLow: { type: String, default: '' },
  colorHigh: { type: String, default: '' }
});

const svgRef = ref(null);
const hostRef = ref(null);
const editorRef = ref(null);
let expandAnimation;
const collapsedHeight = ref(0);
let hostObserver;
const overlayTarget = shallowRef('body');
const selectedId = ref('');
const dragging = ref(null);
const dragCurve = ref(null);
const windowDragging = ref(null);
const windowOffset = ref({ x: 0, y: 0 });
const expanded = ref(false);
const initialDisplayBounds = resolveDisplayBounds();
const displayMin = ref(initialDisplayBounds.min);
const displayMax = ref(initialDisplayBounds.max);
const manualDisplayMin = ref(false);
const manualDisplayMax = ref(false);
const canvasPointerMode = ref('');
const canvasHovering = ref(false);
const syncingEndpoints = ref(false);
const activeCurve = computed(() => dragCurve.value || props.curve);
const curveActive = computed(() => !props.toggleable || props.curve.enabled === true);
const hasColorGradient = computed(() => Boolean(props.colorLow && props.colorHigh));
const inputValueMax = computed(() => hasFinitePropNumber(props.hardMax) ? Number(props.hardMax) : null);
const fillId = `curve_fill_${Math.random().toString(16).slice(2)}`;
const strokeId = `curve_stroke_${Math.random().toString(16).slice(2)}`;
const gridX = [100, 200, 300, 400, 500];
const gridY = [45, 90, 135];

const sortedFrames = computed(() => getSortedKeyframes(activeCurve.value));

const canDeleteSelected = computed(() => canDeleteFrame(selectedId.value));
const canAddFrame = computed(() => props.maxFrames === null
  || !Number.isFinite(Number(props.maxFrames))
  || sortedFrames.value.length < Math.max(1, Math.trunc(Number(props.maxFrames))));

const valueRangeText = computed(() => `${formatValue(displayMin.value)} .. ${formatValue(displayMax.value)}`);
const displayMinText = computed(() => Number(displayMin.value).toFixed(2));
const displayMaxText = computed(() => Number(displayMax.value).toFixed(2));
const expandedStyle = computed(() => (expanded.value
  ? { transform: `translate(${windowOffset.value.x}px, ${windowOffset.value.y}px)` }
  : null));
const canvasPointerModeClass = computed(() => ({
  'add-mode': canvasPointerMode.value === 'add',
  'remove-mode': canvasPointerMode.value === 'remove'
}));

const plottedFrames = computed(() => sortedFrames.value.map((frame) => ({
  ...frame,
  x: frame.time * 6,
  y: valueToY(frame.value)
})));

const linePath = computed(() => {
  const points = plottedFrames.value;
  if (!points.length) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  if (activeCurve.value.mode === 'bezier') {
    const parts = [`M ${points[0].x} ${points[0].y}`];
    for (let index = 1; index < points.length; index += 1) {
      const prev = sortedFrames.value[index - 1];
      const next = sortedFrames.value[index];
      const start = points[index - 1];
      const end = points[index];
      const c1 = frameHandleToPoint(prev, 'out');
      const c2 = frameHandleToPoint(next, 'in');
      parts.push(`C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${end.x} ${end.y}`);
      if (!Number.isFinite(start.x)) return '';
    }
    return parts.join(' ');
  }
  return points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`).join(' ');
});

const fillPath = computed(() => {
  const points = plottedFrames.value;
  if (!points.length) return '';
  return `${linePath.value} L ${points[points.length - 1].x} 180 L ${points[0].x} 180 Z`;
});

const bezierHandleLines = computed(() => {
  if (activeCurve.value.mode !== 'bezier') return [];
  const rows = [];
  const points = plottedFrames.value;
  for (let index = 1; index < points.length; index += 1) {
    const prev = sortedFrames.value[index - 1];
    const next = sortedFrames.value[index];
    const start = points[index - 1];
    const end = points[index];
    const c1 = frameHandleToPoint(prev, 'out');
    const c2 = frameHandleToPoint(next, 'in');
    rows.push({
      key: `${prev.id}_${next.id}`,
      prevId: prev.id,
      nextId: next.id,
      x1: start.x,
      y1: start.y,
      x2: c1.x,
      y2: c1.y,
      x3: end.x,
      y3: end.y,
      x4: c2.x,
      y4: c2.y
    });
  }
  return rows;
});

watch(sortedFrames, (frames) => {
  if (!frames.length) return;
  syncEndpointTimes(frames);
  if (!selectedId.value || !frames.some((frame) => frame.id === selectedId.value)) {
    selectedId.value = frames[0].id;
  }
}, { immediate: true });

watch(() => props.curve, () => {
  if (dragging.value) return;
  syncDisplayBounds();
}, { deep: true });

watch(() => props.curve.id, () => {
  manualDisplayMin.value = false;
  manualDisplayMax.value = false;
  syncDisplayBounds();
});

async function toggleExpanded() {
  stopWindowDrag();
  const editor = editorRef.value;
  const animate = editor.ownerDocument.documentElement.dataset.motion === 'full' && allowsUiMotion(editor);
  const before = animate && editor.getBoundingClientRect();
  expandAnimation?.cancel();
  if (!expanded.value) collapsedHeight.value = hostRef.value?.getBoundingClientRect().height || 0;
  expanded.value = !expanded.value;
  if (!expanded.value) windowOffset.value = { x: 0, y: 0 };
  if (!before) return;
  await nextTick();
  const after = editor.getBoundingClientRect();
  if (!after.width || !after.height) return;
  // Keep the plot's hit coordinates stable while its edges unfold towards the viewport.
  const x = before.left + before.width / 2 < after.left + after.width / 2;
  const inset = x ? '12% 34% 12% 3%' : '12% 3% 12% 34%';
  expandAnimation = editor.animate([
    { clipPath: `inset(${inset} round 18px)`, opacity: .35 },
    { clipPath: 'inset(0 round 0px)', opacity: 1 }
  ], { duration: expanded.value ? 340 : 240, easing: 'cubic-bezier(.2,.78,.24,1)' });
}

function startWindowDrag(event) {
  if (!expanded.value || windowDragging.value || event.button !== 0) return;
  event.preventDefault();
  windowDragging.value = {
    startX: event.clientX,
    startY: event.clientY,
    originX: windowOffset.value.x,
    originY: windowOffset.value.y,
    pointerId: event.pointerId
  };
  event.currentTarget?.setPointerCapture?.(event.pointerId);
  window.addEventListener('pointermove', handleWindowDrag);
  window.addEventListener('pointerup', stopWindowDrag);
  window.addEventListener('pointercancel', stopWindowDrag);
}

function handleWindowDrag(event) {
  if (!windowDragging.value || event.pointerId !== windowDragging.value.pointerId) return;
  windowOffset.value = {
    x: windowDragging.value.originX + event.clientX - windowDragging.value.startX,
    y: windowDragging.value.originY + event.clientY - windowDragging.value.startY
  };
}

function stopWindowDrag(event) {
  if (event?.pointerId !== undefined
    && windowDragging.value
    && event.pointerId !== windowDragging.value.pointerId) return;
  windowDragging.value = null;
  window.removeEventListener('pointermove', handleWindowDrag);
  window.removeEventListener('pointerup', stopWindowDrag);
  window.removeEventListener('pointercancel', stopWindowDrag);
}

function resolveDisplayBounds(curve = props.curve) {
  return getLifecycleCurveDisplayBounds(curve, {
    hardMin: props.hardMin,
    hardMax: props.hardMax
  });
}

function hasFinitePropNumber(value) {
  return value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
}

function syncDisplayBounds() {
  const bounds = resolveDisplayBounds();
  if (!manualDisplayMin.value) displayMin.value = bounds.min;
  if (!manualDisplayMax.value) displayMax.value = bounds.max;
  if (displayMax.value - displayMin.value < 0.01) {
    if (manualDisplayMax.value) displayMin.value = Number((displayMax.value - 0.01).toFixed(2));
    else displayMax.value = Number((displayMin.value + 0.01).toFixed(2));
  }
}

function updateDisplayBound(edge, value) {
  const raw = String(value ?? '').trim();
  if (!raw) {
    if (edge === 'min') manualDisplayMin.value = false;
    else manualDisplayMax.value = false;
    syncDisplayBounds();
    return;
  }
  const numeric = Number(raw);
  if (!Number.isFinite(numeric)) {
    return;
  }
  if (edge === 'min') {
    displayMin.value = Number(Math.min(numeric, displayMax.value - 0.01).toFixed(2));
    manualDisplayMin.value = true;
  } else {
    displayMax.value = Number(Math.max(numeric, displayMin.value + 0.01).toFixed(2));
    manualDisplayMax.value = true;
  }
}

function valueToY(value) {
  const min = displayMin.value;
  const max = displayMax.value;
  const span = Math.max(0.0001, max - min);
  return 180 - ((Number(value || 0) - min) / span) * 180;
}

function clientToSvgPoint(clientX, clientY) {
  const svg = svgRef.value;
  if (!svg) return { x: 0, y: 0 };
  const point = svg.createSVGPoint();
  point.x = clientX;
  point.y = clientY;
  const matrix = svg.getScreenCTM();
  if (!matrix) return { x: 0, y: 0 };
  const mapped = point.matrixTransform(matrix.inverse());
  return { x: mapped.x, y: mapped.y };
}

function pointToValue(clientX, clientY) {
  const point = clientToSvgPoint(clientX, clientY);
  const rawY = point.y / 180;
  return displayMax.value - rawY * (displayMax.value - displayMin.value);
}

function pointToTime(clientX, clientY) {
  const point = clientToSvgPoint(clientX, clientY);
  return clampPercent(point.x / 6);
}

function frameHandleToPoint(frame, role) {
  const handle = frame?.[role] || { x: 0, y: 0 };
  return {
    x: clampPercent(Number(frame.time || 0) + Number(handle.x || 0)) * 6,
    y: valueToY(Number(frame.value || 0) + Number(handle.y || 0))
  };
}

function handleCanvasPointerDown(event) {
  updateCanvasPointerMode(event);
  if (event.button !== 0) return;
  if (event.altKey) {
    event.preventDefault();
    deleteNearestFrame(event);
    return;
  }
  if ((!event.ctrlKey && !event.metaKey) || !canAddFrame.value) return;
  event.preventDefault();
  const time = availableFrameTime(pointToTime(event.clientX, event.clientY));
  const value = clampCurveValue(pointToValue(event.clientX, event.clientY), { allowExpand: true });
  const frame = createCurveKeyframe({
    time,
    value: Number(value.toFixed(3))
  });
  props.curve.keyframes.push(frame);
  props.curve.keyframes.sort((a, b) => a.time - b.time);
  selectedId.value = frame.id;
  commitDisplayRange();
}

function addFrameAt(time) {
  if (!canAddFrame.value) return;
  const value = sortedFrames.value.length
    ? sortedFrames.value[Math.floor(sortedFrames.value.length / 2)].value
    : Number(props.curve.defaultValue || 0);
  const frame = createCurveKeyframe({ time: availableFrameTime(time), value });
  props.curve.keyframes.push(frame);
  props.curve.keyframes.sort((a, b) => a.time - b.time);
  selectedId.value = frame.id;
  commitDisplayRange();
}

function deleteSelected() {
  deleteFrame(selectedId.value);
}

function deleteFrame(id) {
  if (!canDeleteFrame(id)) return;
  const index = props.curve.keyframes.findIndex((frame) => frame.id === id);
  if (index < 0) return;
  props.curve.keyframes.splice(index, 1);
  selectedId.value = sortedFrames.value[0]?.id || '';
  commitDisplayRange();
}

function startPointDrag(id, event) {
  if (dragging.value || event.button !== 0) return;
  event.preventDefault();
  selectedId.value = id;
  updateCanvasPointerMode(event);
  if (event.altKey) {
    deleteFrame(id);
    return;
  }
  if (event.ctrlKey || event.metaKey) return;
  beginCurveDrag();
  dragging.value = { kind: 'point', id, pointerId: event.pointerId, lockedTime: endpointTimeForFrame(id) };
  event.currentTarget?.setPointerCapture?.(event.pointerId);
  window.addEventListener('pointermove', handlePointerMove);
  window.addEventListener('pointerup', stopPointDrag);
  window.addEventListener('pointercancel', cancelPointDrag);
}

function startHandleDrag(id, role, event) {
  if (dragging.value || event.button !== 0) return;
  event.preventDefault();
  selectedId.value = id;
  beginCurveDrag();
  dragging.value = { kind: 'handle', id, role, pointerId: event.pointerId };
  event.currentTarget?.setPointerCapture?.(event.pointerId);
  window.addEventListener('pointermove', handlePointerMove);
  window.addEventListener('pointerup', stopPointDrag);
  window.addEventListener('pointercancel', cancelPointDrag);
}

function startPointMouseDrag(id, event) {
  if (dragging.value || event.button !== 0) return;
  event.preventDefault();
  selectedId.value = id;
  updateCanvasPointerMode(event);
  if (event.altKey) {
    deleteFrame(id);
    return;
  }
  if (event.ctrlKey || event.metaKey) return;
  beginCurveDrag();
  dragging.value = { kind: 'point', id, pointerId: null, lockedTime: endpointTimeForFrame(id) };
  window.addEventListener('mousemove', handleMouseMove);
  window.addEventListener('mouseup', stopMouseDrag, { once: true });
}

function handlePointerMove(event) {
  if (!dragging.value
    || (dragging.value.pointerId !== null && event.pointerId !== dragging.value.pointerId)) return;
  updateDraggedFrame(event.clientX, event.clientY);
}

function handleMouseMove(event) {
  if (!dragging.value) return;
  updateDraggedFrame(event.clientX, event.clientY);
}

function updateDraggedFrame(clientX, clientY) {
  const frame = activeCurve.value.keyframes.find((item) => item.id === dragging.value.id);
  if (!frame) return;
  if (dragging.value.kind === 'handle') {
    const point = clientToSvgPoint(clientX, clientY);
    const time = clampPercent(point.x / 6);
    const role = dragging.value.role === 'in' ? 'in' : 'out';
    const minX = role === 'in' ? -Number(frame.time || 0) : 0;
    const maxX = role === 'in' ? 0 : 100 - Number(frame.time || 0);
    frame[role] = {
      x: Number(clampNumber(time - Number(frame.time || 0), minX, maxX, 0).toFixed(3)),
      y: Number((pointToValue(clientX, clientY) - Number(frame.value || 0)).toFixed(3))
    };
    return;
  }
  frame.time = dragging.value.lockedTime ?? availableFrameTime(pointToTime(clientX, clientY), frame.id);
  frame.value = Number(clampCurveValue(pointToValue(clientX, clientY), { allowExpand: true }).toFixed(3));
}

function stopPointDrag(event) {
  if (!dragging.value
    || (dragging.value.pointerId !== null && event.pointerId !== dragging.value.pointerId)) return;
  commitCurveDrag();
  dragging.value = null;
  commitDisplayRange();
  window.removeEventListener('pointermove', handlePointerMove);
  window.removeEventListener('pointerup', stopPointDrag);
  window.removeEventListener('pointercancel', cancelPointDrag);
}

function stopMouseDrag() {
  commitCurveDrag();
  dragging.value = null;
  commitDisplayRange();
  window.removeEventListener('mousemove', handleMouseMove);
  window.removeEventListener('mouseup', stopMouseDrag);
}

function beginCurveDrag() {
  dragCurve.value = {
    ...props.curve,
    keyframes: getSortedKeyframes(props.curve).map((frame) => ({
      ...frame,
      in: { ...frame.in },
      out: { ...frame.out }
    }))
  };
}

function commitCurveDrag() {
  if (!dragCurve.value) return;
  props.curve.keyframes = getSortedKeyframes(dragCurve.value).map((frame) => ({
    ...frame,
    in: { ...frame.in },
    out: { ...frame.out }
  }));
  dragCurve.value = null;
}

function cancelPointDrag(event) {
  if (event?.pointerId !== undefined
    && dragging.value?.pointerId !== null
    && event.pointerId !== dragging.value?.pointerId) return;
  commitCurveDrag();
  dragging.value = null;
  commitDisplayRange();
  window.removeEventListener('pointermove', handlePointerMove);
  window.removeEventListener('pointerup', stopPointDrag);
  window.removeEventListener('mousemove', handleMouseMove);
  window.removeEventListener('mouseup', stopMouseDrag);
  window.removeEventListener('pointercancel', cancelPointDrag);
}

function updateFrame(id, key, value) {
  const frame = props.curve.keyframes.find((item) => item.id === id);
  if (!frame) return;
  if (key === 'time') frame.time = endpointTimeForFrame(id) ?? availableFrameTime(value, id);
  if (key === 'value') frame.value = Number(clampCurveValue(Number(value), { allowExpand: true }).toFixed(3));
  props.curve.keyframes.sort((a, b) => a.time - b.time);
  commitDisplayRange();
}

function syncEndpointTimes(frames = sortedFrames.value) {
  if (syncingEndpoints.value || frames.length < 2) return;
  const first = frames[0];
  const last = frames[frames.length - 1];
  const firstChanged = Number(first.time) !== 0;
  const lastChanged = Number(last.time) !== 100;
  if (!firstChanged && !lastChanged) return;
  syncingEndpoints.value = true;
  if (firstChanged) first.time = 0;
  if (lastChanged) last.time = 100;
  props.curve.keyframes.sort((a, b) => a.time - b.time);
  syncingEndpoints.value = false;
}

function isEndpointFrame(id) {
  return endpointTimeForFrame(id) !== null;
}

function endpointTimeForFrame(id) {
  const frames = sortedFrames.value;
  if (frames.length < 2 || !id) return null;
  const index = frames.findIndex((frame) => frame.id === id);
  if (index === 0) return 0;
  if (index === frames.length - 1) return 100;
  return null;
}

function canDeleteFrame(id) {
  return Boolean(id) && sortedFrames.value.length > 2 && !isEndpointFrame(id);
}

function editableFrameTime(value) {
  return Math.round(clampNumber(value, 1, 99, 50));
}

function availableFrameTime(value, excludedId = '') {
  const preferred = editableFrameTime(value);
  const occupied = new Set(sortedFrames.value
    .filter((frame) => frame.id !== excludedId)
    .map((frame) => Number(frame.time)));
  if (!occupied.has(preferred)) return preferred;
  for (let distance = 1; distance < 99; distance += 1) {
    if (preferred - distance >= 1 && !occupied.has(preferred - distance)) return preferred - distance;
    if (preferred + distance <= 99 && !occupied.has(preferred + distance)) return preferred + distance;
  }
  return preferred;
}

function deleteNearestFrame(event) {
  const point = clientToSvgPoint(event.clientX, event.clientY);
  const nearest = plottedFrames.value
    .filter((frame) => canDeleteFrame(frame.id))
    .map((frame) => ({
      id: frame.id,
      distance: Math.hypot(frame.x - point.x, frame.y - point.y)
    }))
    .sort((a, b) => a.distance - b.distance)[0];
  if (nearest && nearest.distance <= 16) deleteFrame(nearest.id);
}

function updateCanvasPointerMode(event) {
  canvasHovering.value = true;
  canvasPointerMode.value = resolveCanvasPointerMode(event);
}

function clearCanvasPointerMode() {
  canvasHovering.value = false;
  canvasPointerMode.value = '';
}

function resolveCanvasPointerMode(event) {
  if (event?.altKey) return 'remove';
  if ((event?.ctrlKey || event?.metaKey) && canAddFrame.value) return 'add';
  return '';
}

function handleCanvasModifierChange(event) {
  if (!canvasHovering.value) return;
  canvasPointerMode.value = resolveCanvasPointerMode(event);
}

function clampCurveValue(value, options = {}) {
  const hasHardMin = hasFinitePropNumber(props.hardMin);
  const hasHardMax = hasFinitePropNumber(props.hardMax);
  const hardMin = Number(props.hardMin);
  const hardMax = Number(props.hardMax);
  const curveMin = Number(props.curve.min);
  const min = hasHardMin ? hardMin : Number.isFinite(curveMin) ? curveMin : Number.NEGATIVE_INFINITY;
  const max = hasHardMax ? hardMax : Number.POSITIVE_INFINITY;
  const next = clampNumber(value, min, max, Number(props.curve.defaultValue || 0));
  return next;
}

function commitDisplayRange() {
  syncDisplayBounds();
}

function formatValue(value) {
  const numeric = Number(value);
  const text = Number.isFinite(numeric) ? Number(numeric.toFixed(3)).toString() : '0';
  return props.valueSuffix ? `${text}${props.valueSuffix}` : text;
}

onMounted(() => {
  // 保留编辑器主题，但避开停靠面板的容器查询、裁剪和玻璃层叠上下文。
  overlayTarget.value = svgRef.value?.closest('.generator-page') || document.body;
  // 占位保留滚动位置；原面板隐藏时关闭浮层，避免它残留在代码页上。
  hostObserver = new ResizeObserver(() => {
    if (expanded.value && !hostRef.value?.getClientRects().length) toggleExpanded();
  });
  hostObserver.observe(hostRef.value);
  window.addEventListener('keydown', handleCanvasModifierChange, true);
  window.addEventListener('keyup', handleCanvasModifierChange, true);
  window.addEventListener('blur', clearCanvasPointerMode);
  window.addEventListener('blur', cancelPointDrag);
  window.addEventListener('blur', stopWindowDrag);
});

onBeforeUnmount(() => {
  expandAnimation?.cancel();
  hostObserver?.disconnect();
  cancelPointDrag();
  stopWindowDrag();
  window.removeEventListener('keydown', handleCanvasModifierChange, true);
  window.removeEventListener('keyup', handleCanvasModifierChange, true);
  window.removeEventListener('blur', clearCanvasPointerMode);
  window.removeEventListener('blur', cancelPointDrag);
  window.removeEventListener('blur', stopWindowDrag);
});
</script>

<style scoped>
.curve-editor-host { width: 100%; min-width: 0; }
.curve-editor {
  /*
   * Derived from the theme tokens rather than pinned to the old sky-blue/amber
   * pair, so the curve editor follows whichever accent the active theme (flat or
   * any glass hue) supplies instead of looking bolted on.
   */
  --curve-canvas-bg: var(--bg-panel-strong);
  --curve-grid-color: color-mix(in srgb, var(--muted, #94a3b8) 26%, transparent);
  --curve-line-color: var(--accent, var(--brand-2));
  --curve-fill-start: color-mix(in srgb, var(--accent, #38bdf8) 34%, transparent);
  --curve-fill-end: color-mix(in srgb, var(--accent, #38bdf8) 4%, transparent);
  --curve-handle-color: var(--ok, var(--warning));
  --curve-handle-line-color: color-mix(in srgb, var(--ok, #f59e0b) 60%, transparent);
  --curve-point-color: var(--text, #e2e8f0);
  --curve-point-stroke: var(--bg, #020617);
  --curve-selected-color: var(--ok, var(--warning));
  --curve-selected-border: color-mix(in srgb, var(--ok, #f59e0b) 50%, transparent);
  border: 1px solid var(--border);
  border-radius: var(--radius2, 12px);
  background: var(--bg-soft);
  padding: 10px;
  display: grid;
  gap: 10px;
  width: 100%;
  min-width: 0;
  max-width: 100%;
  box-sizing: border-box;
}

.curve-editor:not(.expanded) {
  content-visibility: auto;
  contain: layout paint style;
  contain-intrinsic-size: auto 330px;
}

.curve-editor.expanded {
  position: fixed;
  inset: 44px 44px auto;
  width: auto;
  max-width: none;
  height: calc(100vh - 88px);
  min-height: 420px;
  max-height: calc(100vh - 32px);
  z-index: 80;
  background: var(--bg-panel-strong);
  backdrop-filter: var(--glass-blur, none);
  -webkit-backdrop-filter: var(--glass-blur, none);
  box-shadow: 0 32px 120px rgba(0, 0, 0, 0.56);
  padding: 18px;
  grid-template-rows: auto minmax(0, 1fr) minmax(0, auto);
  overflow-y: auto;
  resize: vertical;
}

.curve-head,
.curve-actions,
.curve-frame-row,
.curve-frame-row label {
  display: flex;
  align-items: center;
  gap: 8px;
}

.curve-head {
  justify-content: space-between;
  flex-wrap: wrap;
  min-width: 0;
}
.curve-drag-handle { flex: 1 0 100%; min-width: 0; }
.curve-actions { display: flex; width: 100%; gap: 4px; min-width: 0; }
.curve-actions :deep(.cp-select) { flex: 1 1 80px; min-width: 0; width: 100%; }
.curve-title { overflow-wrap: break-word; }

.curve-enable {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 30px;
  font-size: 12px;
  white-space: nowrap;
}

.curve-editor.disabled .curve-stage,
.curve-editor.disabled .curve-frame-grid,
.curve-editor.disabled .curve-select {
  opacity: 0.46;
}

.curve-editor.disabled .curve-svg {
  pointer-events: none;
}

.curve-drag-handle {
  cursor: default;
}

.expanded .curve-drag-handle {
  cursor: move;
}

.curve-title {
  font-weight: 700;
}

.curve-meta {
  color: var(--text-soft);
  font-size: 12px;
}

.curve-select,
.curve-btn,
.curve-input {
  border: 1px solid var(--border);
  background: var(--bg-panel);
  color: inherit;
  border-radius: var(--radius3, 10px);
  min-height: 30px;
}

.curve-select {
  padding: 0 8px;
}

.curve-select:disabled {
  cursor: not-allowed;
}

.curve-btn {
  min-width: 0;
  width: 30px;
  height: 30px;
  padding: 0;
  display: grid;
  place-items: center;
}

.curve-btn:disabled {
  opacity: 0.45;
  cursor: default;
}

.curve-stage {
  position: relative;
  min-height: 164px;
  border-radius: var(--radius3, 10px);
  overflow: hidden;
  background: var(--curve-canvas-bg);
}

.curve-stage > .curve-range-input {
  position: absolute;
  left: 6px;
  z-index: 3;
  width: 88px;
  height: 26px !important;
  min-height: 26px !important;
  appearance: textfield;
  border: 1px solid transparent !important;
  border-radius: var(--radius3, 10px) !important;
  outline: none;
  background: transparent !important;
  box-shadow: none !important;
  color: inherit;
  padding: 0 !important;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.curve-range-input :deep(.numeric-input__field) { height: 26px !important; min-height: 26px !important; padding: 2px 26px 2px 5px !important; font-size: 11px; }

.curve-range-input::-webkit-inner-spin-button,
.curve-range-input::-webkit-outer-spin-button {
  appearance: none;
  margin: 0;
}

.curve-stage > .curve-range-input:focus {
  border-color: color-mix(in srgb, var(--border) 82%, transparent) !important;
  background: color-mix(in srgb, var(--bg-panel-strong) 90%, transparent) !important;
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--brand) 28%, transparent) !important;
}

.curve-range-input--max {
  top: 6px;
}

.curve-range-input--min {
  bottom: 6px;
}

.expanded .curve-stage {
  min-height: 0;
}

.curve-svg {
  display: block;
  width: 100%;
  height: 180px;
  touch-action: none;
}

.expanded .curve-svg {
  height: 100%;
  min-height: 0;
}

.curve-grid line {
  stroke: var(--curve-grid-color);
  stroke-width: 1;
}

.curve-fill {
  pointer-events: none;
}

.curve-path {
  fill: none;
  stroke: var(--curve-line-color);
  stroke-width: 3;
  vector-effect: non-scaling-stroke;
  pointer-events: none;
}

.curve-handles line {
  stroke: var(--curve-handle-line-color);
  stroke-dasharray: 4 4;
  stroke-width: 1.5;
  vector-effect: non-scaling-stroke;
}

.curve-handle {
  fill: var(--curve-handle-color);
  stroke: var(--curve-point-stroke);
  stroke-width: 2;
  cursor: grab;
  vector-effect: non-scaling-stroke;
}

.curve-point {
  fill: var(--curve-point-color);
  stroke: var(--curve-point-stroke);
  stroke-width: 2;
  cursor: grab;
  vector-effect: non-scaling-stroke;
}

.curve-point.selected {
  fill: var(--curve-selected-color);
}

.curve-frame-grid {
  display: grid;
  gap: 6px;
  min-width: 0;
  max-height: 170px;
  overflow: auto;
}

.curve-frame-row {
  justify-content: space-between;
  border: 1px solid transparent;
  border-radius: var(--radius3, 10px);
  padding: 6px;
  background: var(--bg-soft);
}

.curve-frame-row.selected {
  border-color: var(--curve-selected-border);
}

.frame-index {
  width: 24px;
  color: var(--text-soft);
}

.curve-input { width: 100%; min-width: 0; border: 0; padding: 0; }
.curve-frame-row { display: grid; grid-template-columns: 20px minmax(0, 1fr) minmax(0, 1fr); gap: 6px; }
.curve-frame-row label { display: grid; grid-template-columns: auto minmax(0, 1fr); min-width: 0; gap: 4px; }

.curve-input:disabled {
  opacity: 0.62;
  cursor: not-allowed;
}

.curve-svg.add-mode {
  cursor: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'%3E%3Ccircle cx='12' cy='12' r='10' fill='%230f172a' fill-opacity='0.92'/%3E%3Cpath d='M12 6v12M6 12h12' stroke='%2338bdf8' stroke-width='3' stroke-linecap='round'/%3E%3C/svg%3E") 12 12, copy;
}

.curve-svg.remove-mode {
  cursor: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'%3E%3Ccircle cx='12' cy='12' r='10' fill='%230f172a' fill-opacity='0.92'/%3E%3Cpath d='M6 12h12' stroke='%23f59e0b' stroke-width='3' stroke-linecap='round'/%3E%3C/svg%3E") 12 12, not-allowed;
}

.curve-svg.remove-mode .curve-point.deletable {
  cursor: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'%3E%3Ccircle cx='12' cy='12' r='10' fill='%230f172a' fill-opacity='0.92'/%3E%3Cpath d='M6 12h12' stroke='%23f59e0b' stroke-width='3' stroke-linecap='round'/%3E%3C/svg%3E") 12 12, pointer;
}

.curve-svg.remove-mode .curve-point.locked {
  cursor: not-allowed;
}

@media (max-width: 900px) {
  .curve-editor.expanded {
    inset: 16px;
  }

  .curve-head,
  .curve-actions {
    flex-wrap: wrap;
  }

  .curve-frame-row {
    display: grid;
    grid-template-columns: 24px minmax(0, 1fr);
    justify-content: stretch;
  }

  .curve-frame-row > .frame-index {
    grid-row: 1 / span 2;
  }

  .curve-frame-row > label {
    grid-column: 2;
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    min-width: 0;
  }

  .curve-input {
    width: 100%;
    min-width: 0;
    box-sizing: border-box;
  }
}
</style>
