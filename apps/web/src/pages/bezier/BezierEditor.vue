<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import NumericInput from '../../components/NumericInput.vue';
import { installCustomSelects, refreshCustomSelects } from '../../modules/controls/custom-select';
import {
  applyClamp, dragHandle, exportCurve, finiteNumber, hitTest, sampleCount, screenDeltaToWorld, viewRange,
  type BezierMode, type BezierState, type ExportFormat, type Handle, type Point,
} from '../../modules/bezier/math';
import { createBezierRenderer, type BezierRenderer } from '../../modules/bezier/renderer';

const root = ref<HTMLElement | null>(null);
const canvas = ref<HTMLCanvasElement | null>(null);
const state = reactive<BezierState>({
  mode: 'value', showHelpers: true, clampOn: true, count: 256,
  target: { x: 1, y: 1 }, p1: { x: 0.33, y: 0 }, p2: { x: 0.66, y: 1 },
});
const targetX = ref<string | number>('1.0');
const targetY = ref<string | number>('1.0');
const countInput = ref<string | number>(256);
const viewMin = ref<string | number>(-0.5);
const viewMax = ref<string | number>(1.5);
const format = ref<ExportFormat>('simple');
const range = computed(() => viewRange(viewMin.value, viewMax.value));
const generated = computed(() => exportCurve(state, state.count, format.value));
// The output remains editable, as before; Generate/Copy restore the generated code.
const output = ref(generated.value);
const copyLabel = ref('Copy');
let renderer: BezierRenderer | undefined;
let dragging: { handle: Handle; last: Point; pointerId: number } | null = null;
let copyTimer: ReturnType<typeof setTimeout> | undefined;
let disposed = false;

watch([targetX, targetY], () => {
  state.target.x = finiteNumber(targetX.value, 1);
  state.target.y = finiteNumber(targetY.value, 1);
  applyClamp(state);
}, { flush: 'sync' });
watch(countInput, value => { state.count = sampleCount(value); }, { flush: 'sync' });
watch(() => state.clampOn, () => applyClamp(state), { flush: 'sync' });
watch(generated, value => { output.value = value; }, { flush: 'sync' });
watch([state, range], () => renderer?.invalidate(), { deep: true, flush: 'post' });

function setMode(mode: BezierMode): void {
  state.mode = mode;
  applyClamp(state);
  generate();
}
function reset(): void {
  Object.assign(state.p1, { x: 0.33, y: 0 });
  Object.assign(state.p2, { x: 0.66, y: 1 });
  applyClamp(state);
  generate();
}
function generate(): void { output.value = generated.value; }
function pointerDown(event: PointerEvent): void {
  if (!canvas.value) return;
  const rect = canvas.value.getBoundingClientRect();
  const handle = hitTest(state, range.value, rect.width, rect.height, {
    x: event.clientX - rect.left, y: event.clientY - rect.top,
  });
  if (!handle) return;
  dragging = { handle, last: { x: event.clientX, y: event.clientY }, pointerId: event.pointerId };
  canvas.value.setPointerCapture(event.pointerId);
}
function pointerMove(event: PointerEvent): void {
  if (!dragging || !canvas.value || event.pointerId !== dragging.pointerId) return;
  const rect = canvas.value.getBoundingClientRect();
  const delta = screenDeltaToWorld({
    x: event.clientX - dragging.last.x, y: event.clientY - dragging.last.y,
  }, range.value, rect.width, rect.height);
  dragging.last = { x: event.clientX, y: event.clientY };
  dragHandle(state, dragging.handle, delta);
  generate();
}
function pointerEnd(): void {
  if (dragging && canvas.value?.hasPointerCapture(dragging.pointerId)) {
    canvas.value.releasePointerCapture(dragging.pointerId);
  }
  dragging = null;
}
async function copy(): Promise<void> {
  generate();
  let success = false;
  try {
    await navigator.clipboard.writeText(output.value);
    success = true;
  } catch { /* Keep the original clipboard failure feedback. */ }
  if (disposed) return;
  clearTimeout(copyTimer);
  copyLabel.value = success ? 'Copied' : 'Copy failed';
  copyTimer = setTimeout(() => { copyLabel.value = 'Copy'; }, success ? 900 : 1200);
}
onMounted(() => {
  if (root.value) installCustomSelects(root.value);
  if (canvas.value) renderer = createBezierRenderer(canvas.value, () => ({ curve: state, range: range.value }));
});
onBeforeUnmount(() => {
  disposed = true;
  pointerEnd();
  renderer?.dispose();
  clearTimeout(copyTimer);
  // The shared enhancer removes its portaled listbox after Vue removes the select.
  queueMicrotask(() => refreshCustomSelects());
});
</script>

<template>
<div ref="root" class="bezier-editor">
<div class="app">
      <!-- LEFT: Canvas -->
      <div class="surface">
        <div class="topbar">
          <div class="title">
            <a class="btn ghost" href="./index.html">项目</a>
            <h1>Bezier Curve Editor</h1>
            <span id="modeBadge" class="badge accent">{{ state.mode === 'value' ? 'VALUE' : 'SPEED' }}</span>
            <span id="targetBadge" class="badge">target=({{ state.target.x.toFixed(2) }},{{ state.target.y.toFixed(2) }})</span>
            <span id="handleBadge" class="badge">{{ state.mode === 'value' ? 'handles=P1/P2' : 'handles=S1/S2' }}</span>
          </div>
          <div class="title">
            <span class="badge">Drag: P1/P2 or S1/S2</span>
          </div>
        </div>
        <canvas id="c" ref="canvas" @pointerdown="pointerDown" @pointermove="pointerMove"
          @pointerup="pointerEnd" @pointercancel="pointerEnd" @lostpointercapture="pointerEnd"></canvas>
      </div>

      <!-- RIGHT: Inspector -->
      <div class="surface">
        <div class="topbar">
          <div class="title"><h1>Inspector</h1></div>
          <div class="title"><span class="badge">AE-style</span></div>
        </div>

        <div class="inspector">
          <div class="tabs">
            <button id="tabValue" class="tab" :class="{ active: state.mode === 'value' }" @click="setMode('value')">
              <span class="dot"></span>Value
            </button>
            <button id="tabSpeed" class="tab" :class="{ active: state.mode === 'speed' }" @click="setMode('speed')">
              <span class="dot"></span>Speed
            </button>
          </div>

          <div class="group">
            <div class="groupHeader">
              <div class="name">Curve</div>
              <span class="badge">P0=(0,0)</span>
            </div>
            <div class="groupBody">
              <div class="row">
                <div class="label">Target</div>
                <div class="ctrl">
                  <div class="miniGrid">
                    <span class="tag">x</span
                    ><NumericInput id="tx" v-model="targetX" :step="0.01" aria-label="Target x" />
                    <span class="tag">y</span
                    ><NumericInput id="ty" v-model="targetY" :step="0.01" aria-label="Target y" />
                  </div>
                </div>
              </div>

              <div class="row">
                <div class="label">Samples</div>
                <div class="ctrl">
                  <div class="miniGrid">
                    <span class="tag">count</span
                    ><NumericInput
                      id="countNum"
                      v-model="countInput"
                      :min="2"
                      :max="4096"
                      :step="1"
                      integer
                      :normalize-input="sampleCount"
                      aria-label="Samples"
                      @commit="countInput = state.count"
                    />
                    <span class="tag"> </span
                    ><span class="badge">128–512 推荐</span>
                  </div>
                </div>
              </div>

              <div class="row">
                <div class="label">Clamp</div>
                <div class="ctrl">
                  <label
                    class="toggle"
                    title="开启后：Value clamp 到 [0..target]；Speed clamp influence x 到 [0..target.x]"
                  >
                    <input id="clampToggle" v-model="state.clampOn" type="checkbox" @change="generate" />
                    <span>Clamp to Target</span>
                  </label>
                </div>
              </div>

              <div class="row">
                <div class="label">Helpers</div>
                <div class="ctrl">
                  <button id="btnToggleHelpers" class="btn" @click="state.showHelpers = !state.showHelpers">Toggle</button>
                  <button id="btnReset" class="btn" @click="reset">Reset</button>
                </div>
              </div>

              <div class="help">
                Value：拖 <b>P1/P2</b>（控制点）。<br />
                Speed：显示 <b>dy/dx</b> 速度图（映射到 0..target.y），拖
                <b>S1/S2</b>（影响+斜率）会反算更新 P1/P2（参数同一份）。
              </div>
            </div>
          </div>

          <div class="group">
            <div class="groupHeader">
              <div class="name">View</div>
              <span class="badge">manual range</span>
            </div>
            <div class="groupBody">
              <div class="row">
                <div class="label">Range</div>
                <div class="ctrl">
                  <div class="miniGrid">
                    <span class="tag">min</span
                    ><NumericInput
                      id="viewMin"
                      v-model="viewMin"
                      :step="0.1"
                      aria-label="View minimum"
                    />
                    <span class="tag">max</span
                    ><NumericInput id="viewMax" v-model="viewMax" :step="0.1" aria-label="View maximum" />
                  </div>
                </div>
              </div>
              <div class="row">
                <div class="label">Note</div>
                <div class="ctrl">
                  <span id="viewLabel" class="badge">[{{ range.min.toFixed(2) }}, {{ range.max.toFixed(2) }}]</span>
                </div>
              </div>
              <div class="help">
                这是显示范围，不影响导出。想看更大范围就把 max/min 拉开。
              </div>
            </div>
          </div>

          <div class="group">
            <div class="groupHeader">
              <div class="name">Export</div>
              <span class="badge">Kotlin</span>
            </div>
            <div class="groupBody">
              <div class="row">
                <div class="label">Format</div>
                <div class="ctrl" style="justify-content: flex-end">
                  <select id="format" v-model="format" data-cp-select @change="generate">
                    <option value="simple">1. simple</option>
                    <option value="pointsBuilder">2. PointsBuilder</option>
                    <option value="pointsBuilderChain">
                      3. PointsBuilder 链式
                    </option>
                    <option value="styleScale">4. StyleScaleHelper</option>
                    <option value="groupScale">5. GroupScaleHelper</option>
                    <option value="compositionScale">
                      6. CompositionScaleHelper
                    </option>
                  </select>
                </div>
              </div>

              <div class="footerBtns">
                <button id="btnExport" class="btn primary" @click="generate">Generate</button>
                <button id="btnCopy" class="btn" @click="copy">{{ copyLabel }}</button>
              </div>

              <textarea id="out" v-model="output" spellcheck="false"></textarea>

              <div class="help">
                导出参数：<b>start=P1</b>，<b>end=P2-target</b>（endHandle 以
                target 为原点）。<br />
                你在 Speed 模式拖 S1/S2，本质也在更新同一份
                P1/P2，所以导出始终一致。
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
    </div>
</template>

<style scoped>
/* Only the standalone document needs a body reset; embedded instances stay local. */
:global(body:has(> .bezier-editor)) {
  margin: 0;
}
.bezier-editor,
:global(body:has(> .bezier-editor)) {
        --bg: #101317;
        --panel: #171d23;
        --panel2: #12171d;
        --line: rgba(255, 255, 255, 0.08);
        --line2: rgba(255, 255, 255, 0.14);
        --text: #ecf0f5;
        --muted: #98a6b5;
        --muted2: #c4cdd6;
        --accent: #8fa7b8;
        --accent2: #b49363;
        --warn: #c96f62;
        --radius: 14px;
        --radius2: 12px;
        --shadow: 0 14px 40px rgba(0, 0, 0, 0.38);
        --mono:
          ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas,
          "Liberation Mono", monospace;
        --sans:
          ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica,
          Arial;
      }
      * {
        box-sizing: border-box;
      }
      .bezier-editor {
        min-height: 100%;
        margin: 0;
        color: var(--text);
        font-family: var(--wb-font-sans, var(--sans));
      }

      .app {
        max-width: 1220px;
        margin: 0 auto;
        padding: 18px;
        display: grid;
        grid-template-columns: 1fr minmax(360px, 460px);
        gap: 14px;
      }

      .surface {
        background:
          linear-gradient(180deg, rgba(255, 255, 255, 0.03), transparent 26%),
          var(--panel);
        border: 1px solid var(--line);
        border-radius: var(--radius);
        box-shadow: var(--shadow);
        overflow: hidden;
      }

      .topbar {
        padding: 12px 14px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        border-bottom: 1px solid var(--line);
        background: rgba(0, 0, 0, 0.1);
      }
      .title {
        display: flex;
        align-items: baseline;
        gap: 10px;
        flex-wrap: wrap;
      }
      .title h1 {
        margin: 0;
        font-size: 14px;
        font-weight: 750;
        letter-spacing: 0.2px;
        color: #eef1f4;
      }
      .badge {
        padding: 4px 8px;
        border: 1px solid var(--line2);
        border-radius: 999px;
        background: rgba(0, 0, 0, 0.18);
        color: var(--muted2);
        font-size: 12px;
        font-family: var(--mono);
        white-space: nowrap;
      }
      .badge.accent {
        border-color: rgba(180, 147, 99, 0.46);
        color: #ead8ba;
        background: rgba(180, 147, 99, 0.12);
      }

      /* canvas */
      canvas {
        display: block;
        width: 100%;
        height: 720px;
        background: #0d1116;
        touch-action: none;
      }

      /* inspector */
      .inspector {
        display: flex;
        flex-direction: column;
        gap: 12px;
        padding: 12px;
      }

      .tabs {
        display: flex;
        gap: 8px;
        padding: 8px;
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background: rgba(0, 0, 0, 0.18);
      }
      .tab {
        flex: 1;
        border-radius: 12px;
        border: 1px solid transparent;
        background: transparent;
        color: var(--muted2);
        padding: 9px 10px;
        font-weight: 750;
        font-size: 12px;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        letter-spacing: 0.2px;
      }
      .tab.active {
        background: linear-gradient(
          180deg,
          rgba(143, 167, 184, 0.16),
          rgba(180, 147, 99, 0.08)
        );
        border-color: rgba(143, 167, 184, 0.36);
        color: #eef1f4;
      }
      .dot {
        width: 8px;
        height: 8px;
        border-radius: 999px;
        background: rgba(159, 178, 207, 0.35);
      }
      .tab.active .dot {
        background: var(--accent);
      }

      .group {
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background:
          linear-gradient(180deg, rgba(255, 255, 255, 0.02), transparent 35%),
          rgba(0, 0, 0, 0.14);
        overflow: hidden;
      }
      .groupHeader {
        padding: 10px 12px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        border-bottom: 1px solid var(--line);
        background: rgba(0, 0, 0, 0.1);
      }
      .groupHeader .name {
        font-size: 12px;
        font-weight: 800;
        color: #d9e7ff;
        letter-spacing: 0.3px;
      }
      .groupBody {
        padding: 10px 12px 12px 12px;
        display: grid;
        gap: 10px;
      }

      .row {
        display: grid;
        grid-template-columns: 120px 1fr;
        gap: 10px;
        align-items: center;
      }
      .label {
        color: var(--muted2);
        font-size: 12px;
        letter-spacing: 0.2px;
      }

      .ctrl {
        display: flex;
        justify-content: flex-end;
        gap: 8px;
        flex-wrap: wrap;
      }

      .miniGrid {
        display: grid;
        grid-template-columns: auto 86px auto 86px;
        gap: 8px;
        align-items: center;
        justify-content: end;
      }
      .miniGrid3 {
        display: grid;
        grid-template-columns: auto 86px auto 86px auto 86px;
        gap: 8px;
        align-items: center;
        justify-content: end;
      }

      .tag {
        font-family: var(--mono);
        font-size: 11px;
        color: var(--muted2);
        border: 1px solid var(--line2);
        border-radius: 999px;
        padding: 3px 8px;
        background: rgba(0, 0, 0, 0.18);
      }

      :deep(.numeric-input__field) {
        width: 86px;
        padding: 7px 27px 7px 8px;
        border-radius: 10px;
        border: 1px solid var(--line2);
        background: rgba(0, 0, 0, 0.18);
        color: var(--text);
        font-family: var(--mono);
        font-size: 12px;
        outline: none;
      }
      :deep(.numeric-input__field:focus) {
        border-color: rgba(143, 167, 184, 0.64);
        box-shadow: 0 0 0 3px rgba(143, 167, 184, 0.14);
      }

      /* ✅ 关键：select 高对比 + 自定义箭头 + 去掉系统外观 */
      select {
        width: 100%;
        max-width: 260px;
        padding: 9px 36px 9px 10px;
        border-radius: 12px;
        border: 1px solid rgba(143, 167, 184, 0.28);
        background: rgba(16, 20, 26, 0.92);
        color: #eff2f5; /* 文字亮一点 */
        font-family: var(--sans);
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.2px;
        outline: none;
        appearance: none;
        -webkit-appearance: none;
        -moz-appearance: none;
        box-shadow:
          0 10px 24px rgba(0, 0, 0, 0.35),
          inset 0 1px 0 rgba(255, 255, 255, 0.08);
        transition: border-color 0.15s ease, box-shadow 0.15s ease,
          background 0.15s ease;

        /* 下拉箭头（用渐变画一个小三角） */
        background-image:
          linear-gradient(
            45deg,
            transparent 50%,
            rgba(239, 242, 245, 0.95) 50%
          ),
          linear-gradient(
            135deg,
            rgba(239, 242, 245, 0.95) 50%,
            transparent 50%
          ),
          linear-gradient(
            to right,
            rgba(143, 167, 184, 0.12),
            rgba(143, 167, 184, 0)
          );
        background-position:
          calc(100% - 18px) 50%,
          calc(100% - 12px) 50%,
          0 0;
        background-size:
          6px 6px,
          6px 6px,
          100% 100%;
        background-repeat: no-repeat;
      }
      select:hover {
        border-color: rgba(180, 147, 99, 0.46);
        background: rgba(19, 24, 31, 0.95);
      }
      select:focus {
        border-color: rgba(180, 147, 99, 0.58);
        box-shadow: 0 0 0 3px rgba(180, 147, 99, 0.14),
          0 10px 24px rgba(0, 0, 0, 0.35),
          inset 0 1px 0 rgba(255, 255, 255, 0.12);
      }

      /* ✅ 下拉列表里的 option 颜色（很多浏览器会吃这个） */
      select option {
        background: #12171d;
        color: #eff2f5;
      }

      /* ✅ Windows 高对比：下拉弹层通常不吃样式，但至少 option 文字别发灰 */
      @media (prefers-contrast: more) {
        select {
          border-color: rgba(239, 242, 245, 0.45);
        }
      }

      select {
        width: 100%;
        max-width: 260px;
        font-family: var(--sans);
        font-size: 12px;
      }

      .btn {
        padding: 8px 10px;
        border-radius: 12px;
        border: 1px solid var(--line2);
        background: rgba(0, 0, 0, 0.18);
        color: var(--text);
        text-decoration: none;
        cursor: pointer;
        font-weight: 750;
        font-size: 12px;
        letter-spacing: 0.2px;
        display: inline-flex;
        align-items: center;
        gap: 8px;
      }
      .btn:hover {
        background: rgba(255, 255, 255, 0.05);
      }
      .btn.primary {
        border-color: rgba(180, 147, 99, 0.46);
        background: rgba(180, 147, 99, 0.12);
        color: #f0e5d3;
      }
      .btn.ghost {
        background: transparent;
      }

      .toggle {
        display: inline-flex;
        align-items: center;
        gap: 10px;
        padding: 8px 10px;
        border-radius: 12px;
        border: 1px solid var(--line2);
        background: rgba(0, 0, 0, 0.18);
        user-select: none;
        cursor: pointer;
      }
      .toggle input {
        appearance: none;
        -webkit-appearance: none;
        -moz-appearance: none;
        width: 16px;
        height: 16px;
        border-radius: 5px;
        border: 1px solid var(--line2);
        background: linear-gradient(
          180deg,
          rgba(255, 255, 255, 0.08),
          rgba(0, 0, 0, 0.3)
        );
        box-shadow: 0 8px 18px rgba(0, 0, 0, 0.35),
          inset 0 1px 0 rgba(255, 255, 255, 0.08);
        display: inline-grid;
        place-items: center;
        cursor: pointer;
        margin: 0;
        transition: transform 0.08s ease, border-color 0.15s ease,
          background 0.15s ease, box-shadow 0.15s ease;
      }
      .toggle input::after {
        content: "";
        width: 8px;
        height: 4px;
        border-left: 2px solid rgba(255, 255, 255, 0.92);
        border-bottom: 2px solid rgba(255, 255, 255, 0.92);
        transform: rotate(-45deg) scale(0.7);
        opacity: 0;
        transition: opacity 0.12s ease, transform 0.12s ease;
      }
      .toggle input:hover {
        border-color: rgba(143, 167, 184, 0.4);
        background: linear-gradient(
          180deg,
          rgba(255, 255, 255, 0.12),
          rgba(0, 0, 0, 0.24)
        );
      }
      .toggle input:active {
        transform: scale(0.96);
      }
      .toggle input:checked {
        border-color: rgba(180, 147, 99, 0.58);
        background: linear-gradient(
          180deg,
          rgba(180, 147, 99, 0.54),
          rgba(143, 167, 184, 0.2)
        );
        box-shadow: 0 10px 20px rgba(0, 0, 0, 0.35),
          inset 0 1px 0 rgba(255, 255, 255, 0.16);
      }
      .toggle input:checked::after {
        opacity: 1;
        transform: rotate(-45deg) scale(1);
      }
      .toggle input:focus-visible {
        outline: none;
        box-shadow: 0 0 0 3px rgba(143, 167, 184, 0.18),
          0 10px 20px rgba(0, 0, 0, 0.35),
          inset 0 1px 0 rgba(255, 255, 255, 0.12);
      }
      .toggle span {
        color: var(--muted2);
        font-size: 12px;
        font-weight: 700;
      }

      .help {
        color: var(--muted);
        font-size: 12px;
        line-height: 1.35;
      }

      textarea {
        width: 100%;
        min-height: 200px;
        resize: vertical;
        border-radius: var(--radius);
        border: 1px solid var(--line);
        background: rgba(0, 0, 0, 0.26);
        color: var(--text);
        padding: 10px 12px;
        font-family: var(--wb-font-sans, var(--mono));
        font-size: 12px;
        line-height: 1.45;
        outline: none;
      }
      textarea:focus {
        border-color: rgba(180, 147, 99, 0.54);
        box-shadow: 0 0 0 3px rgba(180, 147, 99, 0.12);
      }

      .footerBtns {
        display: flex;
        gap: 8px;
        flex-wrap: wrap;
        justify-content: flex-end;
      }

      @media (max-width: 980px) {
        .app {
          grid-template-columns: 1fr;
        }
        canvas {
          height: 560px;
        }
      }
</style>
