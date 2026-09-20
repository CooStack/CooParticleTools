<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import NumericInput from '../../components/NumericInput.vue';
import VectorInput from '../../components/VectorInput.vue';
import { useCompositionBezier } from '../../modules/composition/bezier/useCompositionBezier';

const props = withDefaults(defineProps<{ query?: string; parentBridge?: boolean }>(), {
    query: () => typeof location === 'undefined' ? '' : location.search,
    parentBridge: true
});
const {
    api, state, mode, chart, root, status, cursor, dialog, dialogTitle,
    setField, vectorValue, setVector, reset, pointerDown, pointerMove, pointerEnd,
    pointerLeave, doubleClick, closeDialog, confirmDialog
} = useCompositionBezier(props.query, props.parentBridge);
const dialogPanel = ref<HTMLDivElement | null>(null);
const dialogInput = ref<{ $el: HTMLElement } | null>(null);
const dialogApply = ref<HTMLButtonElement | null>(null);
function focusDialogInput(): void {
    const input = dialogInput.value?.$el.firstElementChild;
    if (input instanceof HTMLInputElement) {
        input.focus();
        input.select();
    }
}
watch(() => dialog.target, async (target) => {
    if (target) {
        await nextTick();
        focusDialogInput();
    }
});
function trapDialogFocus(event: KeyboardEvent): void {
    if (event.key !== 'Tab') return;
    if (event.shiftKey && (event.target === dialogPanel.value || event.target === dialogInput.value?.$el.firstElementChild)) {
        event.preventDefault();
        dialogApply.value?.focus();
    } else if (!event.shiftKey && event.target === dialogApply.value) {
        event.preventDefault();
        focusDialogInput();
    }
}
defineExpose(api);
</script>

<template>
<div ref="root" class="app composition-bezier">
    <div class="panel">
        <div class="row">
            <span class="title">缩放范围</span>
            <label>start <NumericInput id="inpMin" :model-value="state.min" aria-label="start" @update:model-value="setField('min', $event)"/></label>
            <label>end <NumericInput id="inpMax" :model-value="state.max" aria-label="end" @update:model-value="setField('max', $event)"/></label>
            <label v-if="mode === 'scale'">maxTick <NumericInput id="inpTick" :model-value="state.tick" :min="1" :step="1" integer aria-label="maxTick" @update:model-value="setField('tick', $event)"/></label>
            <button id="btnResetLinear" type="button" @click="reset">重置线性</button>
            <span id="lblXRange" class="chip">X: 0..{{ state.tick }}</span>
        </div>
    </div>

    <div class="canvas-wrap">
        <canvas id="chart" ref="chart" tabindex="0" aria-label="Bezier curve" :style="{ cursor }"
            @pointerdown="pointerDown" @pointermove="pointerMove" @pointerup="pointerEnd"
            @pointercancel="pointerEnd" @lostpointercapture="pointerEnd" @pointerleave="pointerLeave"
            @dblclick="doubleClick"></canvas>
    </div>

    <div class="panel">
        <div class="row">
            <span class="title">曲柄控制点</span>
            <VectorInput class="handle-vector" :model-value="vectorValue('c1')" :labels="['C1.x', 'C1.y', 'C1.z']" @update:model-value="setVector('c1', $event)"/>
            <VectorInput class="handle-vector" :model-value="vectorValue('c2')" :labels="['C2.x', 'C2.y', 'C2.z']" @update:model-value="setVector('c2', $event)"/>
            <!-- No shared checkbox wrapper exists; retain the native binary control. -->
            <label><input id="chkSnapSEY" v-model="state.snapSEY" type="checkbox"/> S/E Y 吸附</label>
        </div>
        <div class="footer">
            <span>拖拽图中的 <span class="ok">C1/C2</span> 可快速调曲线；勾选吸附后会贴合 S/E 横线，按住 Shift 可临时关闭。</span>
            <span id="status" class="chip" role="status">{{ status }}</span>
        </div>
    </div>
    <div v-if="dialog.target" class="cb-y-dialog-backdrop" @pointerdown.self="closeDialog">
        <div ref="dialogPanel" class="cb-y-dialog" role="dialog" aria-modal="true" :aria-label="dialogTitle"
            tabindex="-1" @keydown.esc.prevent="closeDialog" @keydown.enter.prevent="confirmDialog" @keydown="trapDialogFocus">
            <div class="cb-y-dialog-title">{{ dialogTitle }}</div>
            <NumericInput ref="dialogInput" :model-value="dialog.value" class="cb-y-dialog-input" :class="{ invalid: dialog.invalid }"
                :step="0.000001" :aria-label="dialogTitle"
                @update:model-value="dialog.value = $event; dialog.invalid = false"/>
            <div class="cb-y-dialog-actions">
                <button type="button" @click="closeDialog">Cancel</button>
                <button ref="dialogApply" type="button" class="primary" @click="confirmDialog">Apply</button>
            </div>
        </div>
    </div>
</div>
</template>

<style scoped>
:global(body[data-composition-bezier]), .composition-bezier {
            --bg: #101317;
            --panel: #171d23;
            --line: rgba(255, 255, 255, 0.08);
            --line2: rgba(255, 255, 255, 0.14);
            --text: #ecf0f5;
            --muted: #98a6b5;
            --accent: #8fa7b8;
            --danger: #c96f62;
            --ok: #b49363;
            --bezier-chart-bg: #0b1017;
            --bezier-chart-border: rgba(255, 255, 255, 0.14);
            --bezier-chart-grid: rgba(255, 255, 255, 0.08);
            --bezier-chart-text: #ecf0f5;
            --bezier-chart-muted: rgba(152, 166, 181, 0.72);
            --bezier-chart-helper: rgba(143, 191, 174, 0.52);
            --bezier-chart-baseline: rgba(236, 240, 245, 0.32);
            --bezier-chart-snap: rgba(143, 191, 174, 0.32);
            --bezier-chart-curve: #a9c2d4;
            --bezier-chart-start: #8fbfae;
            --bezier-chart-handle: #b49363;
            --bezier-chart-point-stroke: #0b1017;
            --bezier-chart-range-fill: rgba(201, 111, 98, 0.1);
            --bezier-chart-range-fill-hover: rgba(201, 111, 98, 0.18);
            --bezier-chart-range-fill-active: rgba(201, 111, 98, 0.26);
            --bezier-chart-range-stroke: rgba(201, 111, 98, 0.6);
            --bezier-chart-range-stroke-hover: rgba(201, 111, 98, 0.82);
            --bezier-chart-range-stroke-active: #c96f62;
            --font: ui-sans-serif, system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", Arial;
            --mono: "JetBrains Mono", ui-monospace, Consolas, monospace;
        }

        :global(body[data-composition-bezier][data-theme="light-1"]),
        :global([data-theme="light-1"]) .composition-bezier {
            --bg: #edf1f4;
            --panel: #f7f8fa;
            --line: rgba(79, 93, 109, 0.12);
            --line2: rgba(79, 93, 109, 0.18);
            --text: rgba(34, 42, 52, 0.92);
            --muted: rgba(92, 103, 118, 0.64);
            --accent: #70879b;
            --danger: #b36358;
            --ok: #a07f52;
            --bezier-chart-bg: #fbfcfd;
            --bezier-chart-border: rgba(79, 93, 109, 0.24);
            --bezier-chart-grid: rgba(79, 93, 109, 0.14);
            --bezier-chart-text: rgba(34, 42, 52, 0.92);
            --bezier-chart-muted: rgba(92, 103, 118, 0.68);
            --bezier-chart-helper: rgba(74, 124, 108, 0.56);
            --bezier-chart-baseline: rgba(34, 42, 52, 0.42);
            --bezier-chart-snap: rgba(74, 124, 108, 0.4);
            --bezier-chart-curve: #4d6d86;
            --bezier-chart-start: #4a7c6c;
            --bezier-chart-handle: #8a6a3c;
            --bezier-chart-point-stroke: rgba(34, 42, 52, 0.92);
            --bezier-chart-range-fill: rgba(179, 99, 88, 0.1);
            --bezier-chart-range-fill-hover: rgba(179, 99, 88, 0.18);
            --bezier-chart-range-fill-active: rgba(179, 99, 88, 0.26);
            --bezier-chart-range-stroke: rgba(179, 99, 88, 0.68);
            --bezier-chart-range-stroke-hover: rgba(179, 99, 88, 0.86);
            --bezier-chart-range-stroke-active: #9c5348;
        }

        * {
            box-sizing: border-box;
        }

        :global(body[data-composition-bezier]) {
            width: 100%;
            height: 100dvh;
            margin: 0;
            overflow: hidden;
            background:
                radial-gradient(900px 520px at 20% 10%, rgba(143, 167, 184, 0.14), transparent 55%),
                radial-gradient(780px 460px at 100% 0%, rgba(180, 147, 99, 0.12), transparent 58%),
                var(--bg);
            color: var(--text);
            font-family: var(--font);
        }

        .app {
            width: 100%;
            height: 100%;
            display: grid;
            grid-template-rows: auto 1fr auto;
            grid-template-columns: minmax(0, 1fr);
            gap: 10px;
            padding: 10px;
            min-height: 0;
            color: var(--text);
            font-family: var(--font);
        }

        .row {
            display: flex;
            gap: 8px;
            align-items: center;
            flex-wrap: wrap;
        }

        .panel {
            border: 1px solid var(--line);
            border-radius: var(--radius, 14px);
            background: var(--wb-panel-fill);
            box-shadow: var(--wb-shadow-xl);
            padding: 8px;
        }

        .title {
            font-size: 12px;
            color: var(--muted);
            margin-right: 4px;
        }

        .chip {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            min-height: 24px;
            padding: 0 10px;
            border-radius: var(--radius2, 10px);
            border: 1px solid var(--line2);
            background: rgba(0, 0, 0, 0.2);
            font-size: 12px;
            color: var(--muted);
            font-family: var(--mono);
        }

        label {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            font-size: 12px;
            color: var(--muted);
        }

        .row > label > .numeric-input {
            width: 92px;
        }

        :deep(.numeric-input__field) {
            height: 30px;
            border-radius: var(--radius3, 9px);
            border: 1px solid var(--line2);
            background: rgba(0, 0, 0, 0.24);
            color: var(--text);
            outline: none;
            padding: 0 27px 0 8px;
            font-family: var(--mono);
            font-size: 12px;
        }

        :deep(.numeric-input__field:focus) {
            border-color: color-mix(in srgb, var(--accent) 70%, transparent);
            box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 26%, transparent);
        }

        button {
            appearance: none;
            border: 1px solid var(--line2);
            background: rgba(255, 255, 255, 0.04);
            color: var(--text);
            height: 30px;
            border-radius: var(--radius3, 9px);
            padding: 0 10px;
            cursor: pointer;
            font-size: 12px;
        }

        button:hover {
            background: rgba(255, 255, 255, 0.08);
        }

        button.primary {
            border-color: color-mix(in srgb, var(--accent) 48%, var(--ok) 52%);
            background: linear-gradient(
                135deg,
                color-mix(in srgb, var(--accent) 74%, white 8%),
                color-mix(in srgb, var(--ok) 78%, var(--accent) 22%)
            );
            color: #171513;
        }

        .canvas-wrap {
            position: relative;
            min-height: 0;
            width: 100%;
            height: 100%;
            overflow: hidden;
        }

        #chart {
            width: 100%;
            height: 100%;
            display: block;
            border-radius: var(--radius, 14px);
            border: 1px solid var(--bezier-chart-border);
            background: var(--bezier-chart-bg);
            touch-action: none;
            cursor: crosshair;
        }

        .footer {
            font-size: 12px;
            color: var(--muted);
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            flex-wrap: wrap;
        }

        .warn {
            color: var(--danger);
        }

        .ok {
            color: var(--ok);
        }

        .handle-vector {
            width: 400px;
            max-width: 100%;
            flex-shrink: 1;
        }

        .handle-vector :deep(.vector-input__cell) {
            display: flex;
            align-items: center;
            gap: 6px;
        }

        .handle-vector :deep(.vector-input__cell > span) { white-space: nowrap; }
        input[type="checkbox"] { accent-color: var(--accent); }
        .cb-y-dialog-backdrop {
            position: absolute;
            inset: 0;
            display: flex;
            align-items: center;
            justify-content: center;
            background: rgba(4, 10, 18, 0.56);
            backdrop-filter: blur(4px);
            z-index: 9999;
        }
        .cb-y-dialog {
            width: min(360px, calc(100% - 24px));
            border: 1px solid var(--line2);
            border-radius: var(--radius, 14px);
            background: var(--wb-panel-fill-strong);
            box-shadow: var(--wb-shadow-xl);
            padding: 12px;
            display: grid;
            gap: 10px;
        }
        .cb-y-dialog-title { font-size: 13px; }
        .cb-y-dialog-input :deep(input) { height: 34px; }
        .cb-y-dialog-input.invalid :deep(input) { border-color: var(--danger); }
        .cb-y-dialog-actions { display: flex; justify-content: flex-end; gap: 8px; }
        @media (max-width: 480px) {
            .handle-vector :deep(.vector-input__cell) {
                display: grid;
                grid-template-columns: minmax(0, 1fr);
                gap: 4px;
            }
        }
</style>
