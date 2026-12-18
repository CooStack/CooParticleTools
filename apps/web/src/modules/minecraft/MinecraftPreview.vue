<template>
  <figure ref="host" class="minecraft-preview" :aria-busy="loading">
    <canvas ref="canvas" :aria-label="`Minecraft ${resourceId} 预览`"></canvas>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-else-if="loading" role="status">正在加载模型…</p>
    <p v-else-if="invisible" role="status">原版不可见</p>
    <p v-else-if="notes" class="minecraft-notes">{{ notes }}</p>
  </figure>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createMinecraftObject } from './renderer';
import { minecraftSourceChanged, type MinecraftBlockState, type MinecraftKind } from './resources';
import type { DisplayContext } from './models';

const props = defineProps<{
  workspaceRoot: string; kind: MinecraftKind; resourceId: string; state?: MinecraftBlockState; displayContext?: DisplayContext;
  itemPredicates?: Record<string, number>; itemTint?: number; glint?: boolean;
}>();
const host = ref<HTMLElement | null>(null);
const canvas = ref<HTMLCanvasElement | null>(null);
const loading = ref(false);
const invisible = ref(false);
const error = ref('');
const notes = ref('');
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, 1, .05, 64);
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(3, 5, 4);
scene.add(sun, new THREE.HemisphereLight(0xffffff, 0xc6c6c6, 1.3));
let renderer: THREE.WebGLRenderer | undefined;
let controls: OrbitControls | undefined;
let observer: ResizeObserver | undefined;
let current: Awaited<ReturnType<typeof createMinecraftObject>> | undefined;
let sequence = 0;
let animationFrame = 0;

function render() { renderer?.render(scene, camera); }

function clear() {
  cancelAnimationFrame(animationFrame);
  if (!current) return;
  scene.remove(current.object);
  current.dispose();
  current = undefined;
}

async function load() {
  if (!renderer || !props.resourceId) return;
  const request = ++sequence;
  clear();
  loading.value = true;
  invisible.value = false;
  error.value = '';
  notes.value = '';
  render();
  try {
    const preview = await createMinecraftObject(props.workspaceRoot, {
      kind: props.kind, id: props.resourceId, state: props.state, displayContext: props.displayContext ?? 'gui',
      itemPredicates: props.itemPredicates, itemTint: props.itemTint, glint: props.glint,
    });
    if (request !== sequence) { preview.dispose(); return; }
    current = preview;
    notes.value = preview.notes;
    scene.add(preview.object);
    const bounds = new THREE.Box3().setFromObject(preview.object);
    invisible.value = bounds.isEmpty();
    if (!bounds.isEmpty() && controls) {
      bounds.getCenter(controls.target);
      const offset = new THREE.Vector3(2.25, 1.5, 3).normalize().multiplyScalar(Math.max(1.65, bounds.getSize(new THREE.Vector3()).length() * 1.85));
      if (props.kind === 'item') offset.set(0, 0, offset.length());
      camera.position.copy(controls.target).add(offset);
      controls.update();
    }
    if (preview.animated) {
      const started = performance.now();
      const frame = (now: number) => {
        preview.setTick(Math.floor((now - started) / 50));
        render();
        animationFrame = requestAnimationFrame(frame);
      };
      animationFrame = requestAnimationFrame(frame);
    }
  } catch (cause) {
    if (request === sequence) error.value = cause instanceof Error ? cause.message : String(cause);
  } finally {
    if (request === sequence) { loading.value = false; render(); }
  }
}

function sourceChanged(event: Event) {
  if (event instanceof CustomEvent && event.detail.root === props.workspaceRoot) void load();
}

onMounted(() => {
  if (!canvas.value || !host.value) return;
  try { renderer = new THREE.WebGLRenderer({ canvas: canvas.value, alpha: true, antialias: true }); }
  catch { error.value = '无法初始化 Minecraft WebGL 预览'; return; }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  controls = new OrbitControls(camera, canvas.value);
  controls.enablePan = false;
  controls.addEventListener('change', render);
  observer = new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect;
    if (!width || !height) return;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer?.setSize(width, height, false);
    render();
  });
  observer.observe(host.value);
  window.addEventListener(minecraftSourceChanged, sourceChanged);
  void load();
});
watch(() => [props.workspaceRoot, props.kind, props.resourceId, props.state, props.displayContext, props.itemPredicates, props.itemTint, props.glint], load, { deep: true });
onBeforeUnmount(() => {
  ++sequence;
  clear();
  observer?.disconnect();
  controls?.dispose();
  renderer?.dispose();
  renderer?.forceContextLoss();
  window.removeEventListener(minecraftSourceChanged, sourceChanged);
});
</script>

<style scoped>
.minecraft-preview { position: relative; display: grid; place-items: center; min-height: 160px; margin: 0; }
.minecraft-preview canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
.minecraft-preview p { z-index: 1; margin: 8px; color: var(--muted); overflow-wrap: anywhere; }
.minecraft-preview p[role='alert'] { color: var(--danger-text, var(--danger)); }
.minecraft-preview .minecraft-notes { align-self: end; justify-self: start; font-size: 12px; }
</style>
