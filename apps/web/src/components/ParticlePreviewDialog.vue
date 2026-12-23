<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useId } from 'vue';
import NumericInput from './NumericInput.vue';
import SharedIcon from './SharedIcon.vue';
import { loadParticleCatalog } from '../modules/preview/particles/particle-catalog.ts';
import { createRenderTypeSampler, GALLERY_LIFETIME, galleryFrameIndex, renderTypeSample } from '../modules/preview/particle-gallery.ts';
import '../assets/styles/particle-gallery.css';

type Option = { value: string; label: string };
const TICK_MS = 50;
const props = defineProps<{ kind: 'effect' | 'render'; selected: string; options?: Option[] }>();
const emit = defineEmits<{ close: []; select: [value: string] }>();
const titleId = useId();
const dialog = ref<HTMLDialogElement>();
const query = ref('');
const tick = ref(0);
const playing = ref(false);
const ready = ref(false);
const chosen = ref(props.selected);
const base = `${import.meta.env.BASE_URL}editors/`;
const entries = shallowRef<{ name: string; displayName: string; textures: string[] }[]>([]);
const sampler = shallowRef<ReturnType<typeof createRenderTypeSampler>>();
const drawn = new WeakSet<HTMLCanvasElement>();
let timer: number | undefined;
let disposed = false;

const cards = computed(() => {
  const filter = query.value.trim().toLowerCase();
  if (props.kind === 'effect') {
    return entries.value.filter(entry => `${entry.displayName} ${entry.name}`.toLowerCase().includes(filter)).map(entry => ({
      value: entry.name,
      label: entry.displayName,
      textures: entry.textures
    }));
  }
  return (props.options ?? []).map(item => ({ ...item, textures: [] as string[] }));
});

const canApply = computed(() => props.kind === 'effect'
  ? entries.value.some(entry => entry.name === chosen.value)
  : props.options?.some(option => option.value === chosen.value));

function effectFrame(textures: string[]) {
  return base + textures[galleryFrameIndex(tick.value, textures.length)];
}

function pause() {
  window.clearInterval(timer);
  timer = undefined;
  playing.value = false;
}

function play() {
  if (playing.value) return;
  const startedAt = performance.now() - tick.value * TICK_MS;
  playing.value = true;
  timer = window.setInterval(() => {
    tick.value = Math.floor((performance.now() - startedAt) / TICK_MS) % (GALLERY_LIFETIME + 1);
  }, TICK_MS);
}

function seek(value: string | number) {
  pause();
  if (value === '' || !Number.isFinite(Number(value))) return;
  tick.value = Math.max(0, Math.min(GALLERY_LIFETIME, Math.trunc(Number(value))));
}

async function close(apply = false) {
  const panel = dialog.value;
  if (!panel?.open || panel.inert || (apply && !canApply.value)) return;
  pause();
  // Both hosts unmount on native close. Finish the exit before releasing the dialog.
  panel.inert = true;
  const exit = panel.getAnimations().filter(animation => animation instanceof CSSTransition);
  if (exit.length) await Promise.allSettled(exit.map(animation => animation.finished));
  if (disposed) return;
  panel.close();
  if (apply) emit('select', chosen.value);
}

function renderSample(element: unknown, type: string) {
  if (!(element instanceof HTMLCanvasElement) || !sampler.value || drawn.has(element)) return;
  sampler.value(element, type);
  drawn.add(element);
}

onMounted(async () => {
  const panel = dialog.value!;
  const doc = panel.ownerDocument;
  const origin = doc.activeElement?.closest('.particle-preview-more')?.getBoundingClientRect();
  if (origin && doc.documentElement.dataset.motion === 'full') {
    const x = origin.left + origin.width / 2 - doc.documentElement.clientWidth / 2;
    const y = origin.top + origin.height / 2 - doc.documentElement.clientHeight / 2;
    panel.style.transformOrigin = `calc(50% + ${x}px) calc(50% + ${y}px)`;
  }
  panel.showModal();
  const data = await loadParticleCatalog(base).catch(() => []);
  if (disposed || panel.inert) return;
  if (props.kind === 'effect') {
    entries.value = data.flatMap(entry => Array.isArray(entry.textures) && entry.textures.length
      ? [{ name: entry.name, displayName: entry.displayName || entry.name, textures: entry.textures }]
      : []);
    const selectedIndex = entries.value.findIndex(entry => entry.name === props.selected);
    if (selectedIndex > 0) {
      const items = [...entries.value];
      items.unshift(...items.splice(selectedIndex, 1));
      entries.value = items;
    }
    if (entries.value.length && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) play();
  } else {
    const source = data.find(entry => entry.name === 'ControlableEndRodEffect')?.textures?.[0];
    if (source) {
      const image = new Image();
      image.src = base + source;
      try {
        await image.decode();
        if (!disposed) sampler.value = createRenderTypeSampler(image);
      } catch {
        // Leave unavailable samples labeled rather than drawing a substitute.
      }
    }
  }
  ready.value = true;
});

onBeforeUnmount(() => {
  disposed = true;
  pause();
});
</script>

<template>
  <dialog ref="dialog" class="particle-gallery" :aria-labelledby="titleId" @cancel.prevent="close()" @close="pause(); emit('close')" @keydown.stop>
    <div class="particle-gallery-layout">
      <header class="particle-gallery-bar">
        <h2 :id="titleId">{{ kind === 'effect' ? 'Effect 贴图预览' : 'RenderType 渲染对比' }}</h2>
        <button type="button" class="btn particle-gallery-icon" aria-label="关闭预览" title="关闭预览" autofocus @click="close()">
          <SharedIcon name="x" />
        </button>
      </header>
      <div v-if="kind === 'effect'" class="particle-gallery-tools">
        <input v-model="query" class="input" type="search" placeholder="搜索贴图" aria-label="搜索贴图" />
        <div class="particle-gallery-time">
          <button type="button" class="btn particle-gallery-icon" :aria-label="playing ? '暂停' : '播放'" :title="playing ? '暂停' : '播放'" @click="playing ? pause() : play()">
            <SharedIcon :name="playing ? 'pause' : 'play'" />
          </button>
          <button type="button" class="btn particle-gallery-icon" aria-label="回到起点" title="回到起点" @click="tick = 0; if (playing) { pause(); play(); }">
            <SharedIcon name="rotate-ccw" />
          </button>
          <NumericInput class="particle-gallery-tick" :model-value="tick" aria-label="预览 Tick" integer :min="0" :max="GALLERY_LIFETIME" :step="1" @update:model-value="seek" />
          <span>/ {{ GALLERY_LIFETIME }} tick</span>
        </div>
      </div>
      <p v-if="!ready" class="particle-gallery-status" role="status">正在加载贴图…</p>
      <p v-else-if="!cards.length" class="particle-gallery-status" role="status">无匹配贴图</p>
      <div v-else class="particle-gallery-grid" :class="{ 'particle-gallery-grid--render': kind === 'render' }">
        <button v-for="item in cards" :key="item.value" type="button" class="particle-gallery-card" :aria-pressed="chosen === item.value" :data-preview-value="item.value" :title="item.value" @click="chosen = item.value">
          <span class="particle-gallery-sample">
            <img v-if="kind === 'effect'" :src="effectFrame(item.textures)" alt="" draggable="false" />
            <canvas v-else-if="sampler && renderTypeSample(item.value)" :ref="element => renderSample(element, item.value)" aria-hidden="true"></canvas>
            <span v-else>{{ item.value === 'CUSTOM' ? '由自定义渲染器决定' : '贴图不可用' }}</span>
          </span>
          <strong v-if="kind === 'effect'">{{ item.label }}</strong>
          <strong v-else><template v-for="(part, index) in item.label.split(/(?<=_)/)" :key="index">{{ part }}<wbr /></template></strong>
          <small v-if="kind === 'effect'">{{ item.textures.length }} 帧</small>
          <small v-else-if="item.value === 'TERRAIN_SHEET'">方块图集 · 混合示意</small>
          <small v-else-if="item.value === 'NO_RENDER'">不绘制粒子</small>
          <small v-else-if="item.value !== 'CUSTOM'">{{ renderTypeSample(item.value)?.depthWrite ? '写入深度' : '不写入深度' }}</small>
        </button>
      </div>
      <footer class="particle-gallery-bar">
        <span class="particle-gallery-selection">{{ chosen }}</span>
        <button type="button" class="btn primary" :disabled="!canApply" @click="close(true)">应用</button>
      </footer>
    </div>
  </dialog>
</template>

<style scoped>
@media (prefers-reduced-motion: no-preference) {
  html[data-motion="full"] .particle-gallery {
    --ui-dialog-scale: .55;
    --ui-dialog-offset: 0px;
  }
  html[data-motion="full"] .particle-gallery[open]:not([inert]) {
    transition-timing-function: cubic-bezier(.2, .65, .25, 1);
    transition-duration: 350ms;
  }
  .particle-gallery[open][inert], .particle-gallery[open][inert]::backdrop {
    opacity: 0;
    transition-duration: var(--ui-motion-dismiss, var(--ui-motion-quick));
    transition-timing-function: var(--ui-motion-exit);
  }
  .particle-gallery[open][inert] {
    scale: var(--ui-dialog-scale, .985);
    translate: 0 var(--ui-dialog-offset, 5px);
  }
  html[data-motion="full"] .particle-gallery-card {
    transition: background-color 180ms, box-shadow 180ms, border-color 180ms;
  }
  html[data-motion="full"] .particle-gallery-sample {
    transition: scale 220ms var(--ui-motion-enter);
  }
  html[data-motion="full"] .particle-gallery-card:is(:hover, :focus-visible, [aria-pressed="true"]) .particle-gallery-sample {
    scale: .94;
  }
}
</style>
