<template>
  <section class="workspace-minecraft" aria-label="Minecraft 版本与资源" :aria-busy="Boolean(pending)">
    <div role="status">
      <p class="target">Minecraft {{ target.version }}</p>
      <p>适配 cplib {{ target.cplibVersion ?? '未适配' }}</p>
      <p v-if="target.status === 'default'">旧工程未设版本，当前使用默认值</p>
      <p v-else-if="target.status === 'saved'">版本来源：工作区配置</p>
      <p v-else class="problem">目标版本未适配，无法导出 Kotlin 或加载客户端资源</p>
    </div>
    <div role="status">
      <p v-if="client?.status === 'ready'">来源：{{ client.source === 'builtin' ? '内置原版资源' : '本地客户端' }} · {{ client.version }}</p>
      <p v-else-if="client?.status === 'invalid'">来源：{{ client.source === 'builtin' ? '内置资源包不可用' : '客户端包不可用' }}</p>
      <p v-else>来源：目标版本暂无可用资源</p>
      <p v-if="client?.sourcePath" class="source-path" tabindex="0" :title="client.sourcePath">{{ client.sourcePath }}</p>
    </div>
    <div v-if="target.status !== 'unsupported'" class="actions">
      <button v-if="target.status === 'default' || pending === 'target'" type="button" class="btn small secondary"
        :aria-disabled="busy" @click="!busy && emit('save-target')">{{ pending === 'target' ? '正在保存…' : '保存目标版本' }}</button>
      <button ref="clientButton" type="button" class="btn small secondary" :aria-disabled="busy"
        @click="!busy && emit('choose-client')">{{ clientButtonLabel }}</button>
      <button v-if="client?.source === 'local'" ref="restoreButton" type="button" class="btn small secondary" :aria-disabled="busy"
        @click="restoreBuiltin">{{ pending === 'builtin' ? '正在恢复内置资源…' : '恢复内置资源' }}</button>
      <button v-if="client?.status === 'ready'" ref="browseButton" type="button" class="btn small secondary" :aria-disabled="busy"
        aria-haspopup="dialog" @click="!busy && showBrowser()">浏览资源</button>
    </div>
    <p v-if="sourceError" class="problem" role="alert">{{ sourceError }}</p>
  </section>
  <Teleport to="body">
    <dialog ref="browserDialog" class="resource-dialog" aria-labelledby="workspace-resources-title" data-project-workspace-controls @close="browserOpen = false">
      <header><h2 id="workspace-resources-title">Minecraft 资源</h2><button class="btn secondary" type="button" @click="browserDialog?.close()">关闭</button></header>
      <MinecraftResourceBrowser v-if="browserOpen" :workspace-root="workspaceRoot" browse-only />
    </dialog>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, ref, watch } from 'vue';
import { refreshMinecraftSource, type WorkspaceMinecraftClient } from '../modules/minecraft/resources';

const MinecraftResourceBrowser = defineAsyncComponent(() => import('../modules/minecraft/MinecraftResourceBrowser.vue'));

const props = defineProps<{
  workspaceRoot: string;
  target: { version: string; cplibVersion: string | null; status: 'default' | 'saved' | 'unsupported' };
  client?: WorkspaceMinecraftClient;
  busy: boolean;
  pending: 'target' | 'client' | 'builtin' | '';
  error?: string;
}>();
const emit = defineEmits<{ 'save-target': []; 'choose-client': []; 'restore-builtin': [] }>();
const clientButton = ref<HTMLButtonElement | null>(null);
const restoreButton = ref<HTMLButtonElement | null>(null);
const browseButton = ref<HTMLButtonElement | null>(null);
const browserDialog = ref<HTMLDialogElement | null>(null);
const browserOpen = ref(false);
let focusAfterRestore = false;
const clientButtonLabel = computed(() => {
  if (props.pending === 'client') return '正在检查客户端包…';
  return props.client?.source === 'local' ? '更换客户端包' : '选择客户端包';
});
const sourceError = computed(() => props.error || (props.client?.status === 'invalid' ? props.client.message : ''));

function showBrowser() {
  browserOpen.value = true;
  browserDialog.value?.showModal();
}

function restoreBuiltin() {
  if (props.busy) return;
  focusAfterRestore = document.activeElement === restoreButton.value;
  emit('restore-builtin');
}

const revision = computed(() => props.client?.status === 'ready' ? props.client.revision : undefined);
watch([() => props.workspaceRoot, () => props.client?.source, revision], ([root], [before]) => {
  if (root !== before) browserDialog.value?.close();
  if (root) refreshMinecraftSource(root);
});

watch(() => props.client?.source, async (source, previous) => {
  if (source !== 'builtin' || previous !== 'local' || !focusAfterRestore) return;
  focusAfterRestore = false;
  const focused = document.activeElement;
  if (focused !== restoreButton.value && focused !== document.body) return;
  await nextTick();
  browseButton.value?.focus();
});

watch(() => props.target.status, async (status, previous) => {
  if (status !== 'saved' || previous !== 'default') return;
  const focused = document.activeElement;
  if (!focused?.closest('.workspace-minecraft') || focused === clientButton.value) return;
  await nextTick();
  clientButton.value?.focus();
});
</script>

<style scoped>
.workspace-minecraft { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; padding: 8px 9px; border-block: 1px solid var(--line);
  max-height: 48%; overflow: auto; color: var(--muted); font-size: 13px; overflow-wrap: anywhere; }
.workspace-minecraft p { margin: 0; }
.target { color: var(--text); font-weight: 500; }
.source-path { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
.source-path:focus { white-space: normal; }
.source-path:focus-visible, .actions button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.actions { display: flex; flex-wrap: wrap; gap: 4px; }
.actions button { white-space: normal; text-align: left; }
.actions button[aria-disabled='true'] { opacity: .5; cursor: default; }
.problem { color: var(--danger-text, var(--danger)); }
.resource-dialog { width: min(760px, calc(100% - 24px)); max-height: 85vh; overflow: auto; padding: 16px;
  border: 1px solid var(--line2); border-radius: var(--radius3); background: var(--glass-base, var(--panel));
  color: var(--text); box-shadow: var(--elev-2); }
.resource-dialog::backdrop { background: var(--scrim); }
.resource-dialog header { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 12px; }
.resource-dialog h2 { margin: 0; font-size: 17px; font-weight: 500; }
</style>
