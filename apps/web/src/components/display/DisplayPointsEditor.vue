<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { deploymentProfile } from '../../config/deployment.js';
import { clearDisplayPointsDraft, readDisplayPointsDraft, writeDisplayPointsDraft } from '../../modules/pointsbuilder/editor/display-drafts';
import { displayPointsRequest, type DisplayPointsRequest, type DisplayPointsSnapshot } from '../../modules/pointsbuilder/editor/display-session';
import { readArrayBuilder, validatedArrayPoints, type ArrayBuilder } from '../../modules/display/array-edit';

const props = defineProps<{
  scope: string;
  label: string;
  original: ArrayBuilder;
  imported?: ArrayBuilder;
  confirmChanges: (builder: ArrayBuilder) => boolean;
  commit: (builder: ArrayBuilder) => Promise<void>;
}>();
const emit = defineEmits<{ close: []; detachDraft: [message: string] }>();
const dialog = ref<HTMLDialogElement>();
const frame = ref<HTMLIFrameElement>();
const mountFrame = ref(false);
const ready = ref(false);
const busy = ref(false);
const message = ref('');
const draftNotice = ref('正在打开点集…');
const token = crypto.randomUUID();
const src = computed(() => `${deploymentProfile.appBase}editors/pointsbuilder.html?${new URLSearchParams({ pointsBuilderContext: 'display', session: token })}`);
let base = '';
let seed: ArrayBuilder;
let read: (() => DisplayPointsSnapshot) | undefined;
let flush: (() => Promise<boolean>) | undefined;
let closed = false;
let changed = false;
let baseline: string | undefined;
let lastWritten = '';
let pending: Promise<boolean> | undefined;
let failed: string | undefined;
let timer: ReturnType<typeof setTimeout>;

function currentBuilder(snapshot: DisplayPointsSnapshot) {
  return { ...seed, name: snapshot.name, kotlinEndMode: snapshot.kotlinEndMode, state: snapshot.state } as ArrayBuilder;
}

function store(builder: ArrayBuilder, force = false) {
  const text = JSON.stringify({ base, builder });
  if (closed || text === lastWritten || (!force && text === baseline && !changed)) return Promise.resolve(true);
  changed = true;
  if (!pending && failed === text) failed = undefined;
  const previous = pending;
  const task = (async () => {
    if (previous) await previous;
    if (closed || text === lastWritten) return true;
    try {
      await writeDisplayPointsDraft(props.scope, text);
      lastWritten = text;
      draftNotice.value = '草稿已保存';
      failed = undefined;
      return true;
    } catch (reason) {
      failed = text;
      draftNotice.value = `草稿保存失败：${reason instanceof Error ? reason.message : reason}`;
      return false;
    }
  })();
  pending = task;
  void task.finally(() => { if (pending === task) pending = undefined; });
  return task;
}

function onRequest(event: Event) {
  const request = (event as CustomEvent<DisplayPointsRequest>).detail;
  if (request.token !== token || request.source !== frame.value?.contentWindow) return;
  request.session = {
    initial: JSON.parse(JSON.stringify(seed)),
    save(snapshot) {
      const builder = currentBuilder(snapshot);
      if (baseline === undefined) baseline = JSON.stringify({ base, builder });
      return store(builder);
    },
    connected(readSnapshot, flushSnapshot) {
      read = readSnapshot;
      flush = flushSnapshot;
    }
  };
}

function checkReady(event?: MessageEvent) {
  if (event && (event.source !== frame.value?.contentWindow || event.origin !== location.origin || event.data?.type !== 'coo-editor-ready')) return;
  const status = frame.value?.contentDocument?.documentElement.dataset.editorReady;
  if (status === 'error') message.value = 'PointsBuilder 启动失败，可以取消后重新打开以恢复草稿。';
  if (status === 'true' && read) {
    clearTimeout(timer);
    ready.value = true;
    message.value = '';
  }
}

async function start() {
  try {
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(props.original)));
    base = [...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, '0')).join('');
    const raw = await readDisplayPointsDraft(props.scope);
    const recovered = raw ? JSON.parse(raw) : null;
    if (closed) return;
    if (props.imported && recovered && !confirm('已有未应用的排列草稿。用所选点集替换该草稿？')) {
      finish();
      return;
    }
    if (!props.imported && recovered && recovered.base !== base && !confirm('原排列已变化。打开之前的草稿继续编辑，应用时将用草稿替换当前点集？')) {
      finish();
      return;
    }
    seed = readArrayBuilder(props.imported ?? recovered?.builder ?? props.original);
    draftNotice.value = props.imported ? `已载入 ${seed.name}，应用后替换排列` : recovered ? '已恢复未应用的草稿' : '编辑内容应用后写入 Display';
    if (props.imported || recovered) {
      changed = true;
      if (recovered && !props.imported && recovered.base === base) lastWritten = raw!;
      else await store(seed, true);
    }
    if (closed) return;
    mountFrame.value = true;
    timer = setTimeout(() => { if (!ready.value) message.value = 'PointsBuilder 加载超时，可以取消后重试。'; }, 18000);
  } catch (reason) {
    message.value = `无法打开点集：${reason instanceof Error ? reason.message : reason}`;
  }
}

function finish() {
  closed = true;
  dialog.value?.close();
  emit('close');
}

async function cleanDraft() {
  // 先禁止 iframe 卸载时的保存，再清除本次会话最后一个已排队的写入。
  closed = true;
  await pending;
  try { await clearDisplayPointsDraft(props.scope); }
  catch (reason) { emit('detachDraft', `无法清除排列草稿：${reason instanceof Error ? reason.message : reason}`); }
}

async function closeEditor(discard = false) {
  if (busy.value) return;
  if (!changed) { finish(); return; }
  if (!discard) {
    busy.value = true;
    try {
      if (await flushDraft()) finish();
    } finally { busy.value = false; }
    return;
  }
  if (!confirm('丢弃这个排列尚未应用的修改？')) return;
  busy.value = true;
  await cleanDraft();
  finish();
}

async function apply() {
  if (!read || busy.value) return;
  await nextTick();
  const snapshot = read();
  if (!changed && JSON.stringify({ base, builder: currentBuilder(snapshot) }) === baseline) { finish(); return; }
  busy.value = true;
  message.value = '';
  try {
    const builder = readArrayBuilder(currentBuilder(snapshot));
    validatedArrayPoints(builder);
    if (!props.confirmChanges(builder)) return;
    await props.commit(builder);
    await cleanDraft();
    finish();
  } catch (reason) {
    await flushDraft();
    message.value = `无法应用点集：${reason instanceof Error ? reason.message : reason}`;
  } finally { busy.value = false; }
}

function flushDraft() {
  return flush?.() ?? pending ?? Promise.resolve(!failed);
}

onMounted(() => {
  window.addEventListener(displayPointsRequest, onRequest);
  window.addEventListener('message', checkReady);
  dialog.value?.showModal();
  void start();
});
onBeforeUnmount(() => {
  clearTimeout(timer);
  window.removeEventListener(displayPointsRequest, onRequest);
  window.removeEventListener('message', checkReady);
});
defineExpose({ flushDraft });
</script>

<template>
  <dialog ref="dialog" class="display-points-editor" aria-label="排列 PointsBuilder 编辑器"
    @cancel.prevent="closeEditor(true)" @keydown.stop>
    <div class="points-shell">
      <header class="editor-header display-bar row">
        <strong :title="label">{{ label }} · 排列点集</strong>
        <small role="status">{{ draftNotice }}</small>
        <div class="row editor-actions">
          <button type="button" :disabled="busy" @click="closeEditor(true)">取消</button>
          <button v-if="mountFrame" type="button" :disabled="busy" @click="closeEditor()">保留草稿并返回</button>
          <button class="apply" type="button" :disabled="!ready || busy" @click="apply">应用并返回</button>
        </div>
      </header>
      <div v-if="message" class="display-alert" role="alert">{{ message }}</div>
      <iframe v-if="mountFrame" ref="frame" :src="src" title="排列 PointsBuilder" allowfullscreen @load="checkReady()"></iframe>
    </div>
  </dialog>
</template>

<style scoped>
.display-points-editor { inset:0; width:100%; height:100%; max-width:none; max-height:none; box-sizing:border-box; margin:0; padding:0; border:0; color:var(--text); background:var(--bg); }
.display-points-editor::backdrop { background:var(--bg); }
.points-shell { height:100%; display:flex; flex-direction:column; }
.editor-header { padding:8px 12px; }
.editor-header strong { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:100%; }
.editor-actions { margin-inline-start:auto; }
.editor-actions .apply:not(:disabled) { color:var(--text); border-color:var(--accent); }
iframe { width:100%; flex:1; min-height:0; border:0; }
</style>
