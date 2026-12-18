<template>
  <section class="workspace-minecraft" aria-label="Minecraft 版本与资源" :aria-busy="Boolean(pending)">
    <div role="status">
      <p class="target">Minecraft {{ target.version }}</p>
      <p>cplib {{ target.cplibVersion ?? '未适配' }}</p>
      <p v-if="target.status === 'default'">旧工程未设版本，当前使用默认值</p>
      <p v-else-if="target.status === 'saved'">版本来源：工作区配置</p>
      <p v-else class="problem">目标版本未适配，无法导出 Kotlin 或加载客户端资源</p>
    </div>
    <div role="status">
      <p v-if="client?.status === 'ready'">来源：本地客户端 · {{ client.version }}</p>
      <p v-else-if="client?.status === 'invalid'">来源：客户端包不可用</p>
      <p v-else>来源：未选择客户端包</p>
      <p v-if="client?.sourcePath" class="source-path" tabindex="0" :title="client.sourcePath">{{ client.sourcePath }}</p>
    </div>
    <div v-if="target.status !== 'unsupported'" class="actions">
      <button v-if="target.status === 'default' || pending === 'target'" type="button" class="btn small secondary"
        :aria-disabled="busy" @click="!busy && emit('save-target')">{{ pending === 'target' ? '正在保存…' : '保存目标版本' }}</button>
      <button ref="clientButton" type="button" class="btn small secondary" :aria-disabled="busy"
        @click="!busy && emit('choose-client')">{{ clientButtonLabel }}</button>
    </div>
    <p v-if="error || client?.status === 'invalid'" class="problem" role="alert">{{ error || client?.message }}</p>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';

const props = defineProps<{
  target: { version: string; cplibVersion: string | null; status: 'default' | 'saved' | 'unsupported' };
  client?: { version?: string; sourcePath?: string; message?: string; status: 'unconfigured' | 'ready' | 'invalid' };
  busy: boolean;
  pending: 'target' | 'client' | '';
  error?: string;
}>();
const emit = defineEmits<{ 'save-target': []; 'choose-client': [] }>();
const clientButton = ref<HTMLButtonElement | null>(null);
const clientButtonLabel = computed(() => {
  if (props.pending === 'client') return '正在检查客户端包…';
  return props.client?.sourcePath ? '更换客户端包' : '选择客户端包';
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
.workspace-minecraft { display: grid; gap: 6px; padding: 8px 9px; border-block: 1px solid var(--line);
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
</style>
