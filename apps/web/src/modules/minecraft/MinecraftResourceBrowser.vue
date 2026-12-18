<template>
  <section class="minecraft-browser" aria-label="Minecraft 资源浏览器" :aria-busy="loading">
    <div class="search">
      <label>搜索资源<input v-model.trim="query" class="input" type="search" placeholder="中文名称或资源 ID" /></label>
      <label v-if="!kind">资源类型
        <CustomSelect v-model="selectedKind" class="input">
          <option value="all">全部</option><option value="block">方块</option><option value="item">物品</option>
        </CustomSelect>
      </label>
    </div>
    <p v-if="error" role="alert">{{ error }} <button class="btn small" @click="reload(true)">重试</button></p>
    <p v-else-if="loading" role="status">正在读取客户端资源…</p>
    <template v-else>
      <p v-if="catalog?.locale === 'en_us'" class="notice">启动器资源目录缺少简体中文语言文件，名称使用英文</p>
      <p v-if="!results.length" role="status">没有匹配的资源</p>
      <div v-else class="browser-content">
        <div>
          <div class="result-list" aria-label="搜索结果">
            <button v-for="resource in visible" :key="`${resource.kind}:${resource.id}`" class="resource-row btn small"
              type="button" :aria-pressed="resource === selected" :draggable="!browseOnly" @click="inspect(resource)" @dragstart="drag($event, resource)">
              <img v-if="icons.get(resource)" :src="icons.get(resource)" alt="" draggable="false" />
              <span><span>{{ resource.name }}</span><small>{{ resource.id }} · {{ resource.kind === 'block' ? '方块' : '物品' }}</small></span>
            </button>
          </div>
          <div class="pages">
            <button type="button" class="btn small" :disabled="!page" @click="page--">上一页</button>
            <span>{{ page + 1 }} / {{ Math.ceil(results.length / pageSize) }}</span>
            <button type="button" class="btn small" :disabled="(page + 1) * pageSize >= results.length" @click="page++">下一页</button>
          </div>
        </div>
        <div v-if="selected" class="selection">
          <MinecraftPreview :workspace-root="workspaceRoot" :kind="selected.kind" :resource-id="selected.id" :state="state" />
          <strong>{{ selected.name }}</strong>
          <label v-for="(property, name) in selected.properties" :key="name"><span>{{ name }}</span>
            <CustomSelect v-model="state[name]" class="input"><option v-for="value in property[1]" :key="value" :value="value">{{ value }}</option></CustomSelect>
          </label>
          <button v-if="!browseOnly" class="btn primary" type="button" @click="emit('select', selectionFor(selected))">使用此资源</button>
        </div>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import CustomSelect from '../../components/CustomSelect.vue';
import MinecraftPreview from './MinecraftPreview.vue';
import { loadMinecraftModel, resolveTexture } from './models';
import { defaultBlockState, getMinecraftSource, minecraftResourceDragType, minecraftSourceChanged, refreshMinecraftSource, resourcePath,
  type MinecraftKind, type MinecraftResource, type MinecraftSelection, type MinecraftSource } from './resources';

const props = defineProps<{ workspaceRoot: string; kind?: MinecraftKind; browseOnly?: boolean }>();
const emit = defineEmits<{ select: [MinecraftSelection] }>();
const pageSize = 20;
const query = ref('');
const selectedKind = ref('all');
const selected = shallowRef<MinecraftResource>();
const state = ref<Record<string, string>>({});
const source = shallowRef<MinecraftSource>();
const loading = ref(false);
const error = ref('');
const page = ref(0);
const catalog = computed(() => source.value?.catalog);
const icons = shallowRef(new Map<MinecraftResource, string>());
let sequence = 0;
let iconSequence = 0;

const results = computed(() => {
  const kind = props.kind || selectedKind.value;
  const needle = query.value.toLocaleLowerCase();
  return (catalog.value?.resources ?? []).filter(resource => (kind === 'all' || resource.kind === kind)
    && [resource.name, resource.label, resource.id].some(value => value.toLocaleLowerCase().includes(needle)));
});
const visible = computed(() => results.value.slice(page.value * pageSize, (page.value + 1) * pageSize));

function inspect(resource: MinecraftResource) {
  selected.value = resource;
  state.value = defaultBlockState(resource);
}

function selectionFor(resource: MinecraftResource): MinecraftSelection {
  const selection = { kind: resource.kind, id: resource.id };
  return resource.kind === 'block' ? { ...selection, state: resource === selected.value ? { ...state.value } : defaultBlockState(resource) } : selection;
}

function drag(event: DragEvent, resource: MinecraftResource) {
  if (props.browseOnly || !event.dataTransfer) return;
  event.dataTransfer.effectAllowed = 'copy';
  event.dataTransfer.setData(minecraftResourceDragType, JSON.stringify(selectionFor(resource)));
}

function clearIcons() {
  ++iconSequence;
  for (const url of icons.value.values()) URL.revokeObjectURL(url);
  icons.value = new Map();
}

async function loadIcons() {
  clearIcons();
  const reader = source.value;
  if (!reader) return;
  const start = iconSequence;
  await Promise.all(visible.value.map(async resource => {
    try {
      const { parts: [part] } = await loadMinecraftModel(reader, resource);
      if (!part) return;
      const model = part.data;
      const reference = model.textures?.layer0 ?? model.textures?.particle ?? Object.values(model.elements?.[0]?.faces ?? {})[0]?.texture;
      if (!reference) return;
      const bytes = new Uint8Array(await reader.read(resourcePath(resolveTexture(model, reference), 'textures', 'png')));
      if (start !== iconSequence) return;
      const url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
      icons.value = new Map(icons.value).set(resource, url);
    } catch {
      // Thumbnail failure stays empty; the selected model reports the specific resource error.
    }
  }));
}

async function reload(resetSource = false) {
  if (resetSource) {
    refreshMinecraftSource(props.workspaceRoot);
    return;
  }
  const request = ++sequence;
  loading.value = true;
  error.value = '';
  try {
    const nextSource = await getMinecraftSource(props.workspaceRoot);
    if (request === sequence) {
      source.value = nextSource;
      selected.value = undefined;
    }
  } catch (cause) {
    if (request === sequence) error.value = cause instanceof Error ? cause.message : String(cause);
  } finally {
    if (request === sequence) loading.value = false;
  }
}

function sourceChanged(event: Event) {
  if (event instanceof CustomEvent && event.detail.root === props.workspaceRoot) void reload();
}

watch(() => props.workspaceRoot, () => void reload(), { immediate: true });
watch([query, selectedKind, () => props.kind], () => { page.value = 0; });
watch(visible, loadIcons);
onMounted(() => window.addEventListener(minecraftSourceChanged, sourceChanged));
onBeforeUnmount(() => {
  ++sequence;
  clearIcons();
  window.removeEventListener(minecraftSourceChanged, sourceChanged);
});
</script>

<style scoped>
.minecraft-browser, .selection, .search label, .selection label { display: grid; gap: 8px; min-width: 0; }
.search, .pages { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.search label:first-child { flex: 1; }
.browser-content { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr)); gap: 12px; }
.result-list { display: grid; max-height: 39vh; overflow: auto; }
.resource-row { display: flex; justify-content: flex-start; align-items: center; min-width: 0; gap: 8px; text-align: left; }
.resource-row img { width: 28px; height: 28px; object-fit: contain; image-rendering: pixelated; }
.resource-row small { display: block; color: var(--muted); overflow-wrap: anywhere; }
.resource-row[aria-pressed='true'] { background: var(--hover-veil); }
.pages { margin-top: 6px; }
.notice { color: var(--muted); }
.minecraft-browser p { margin: 0; }
.minecraft-browser p[role='alert'] { color: var(--danger-text, var(--danger)); }
.selection strong { font-weight: 500; }
.selection :deep(.minecraft-preview) { background: var(--panel2); border-radius: var(--radius3); }
</style>
