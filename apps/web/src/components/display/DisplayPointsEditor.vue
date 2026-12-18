<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { deploymentProfile } from '../../config/deployment.js';
import { clearDisplayPointsDraft, readDisplayPointsDraft, writeDisplayPointsDraft } from '../../modules/pointsbuilder/editor/display-drafts';
import { displayPointsRequest, type DisplayPointsRequest, type DisplayPointsSnapshot } from '../../modules/pointsbuilder/editor/display-session';
import { readArrayBuilder, type ArrayBuilder } from '../../modules/display/array-edit';

const props = defineProps<{
  scope: string;
  label: string;
  original: ArrayBuilder;
  imported?: ArrayBuilder;
  commit: (builder: ArrayBuilder) => Promise<void>;
}>();
const emit = defineEmits<{ close: []; detachDraft: [message: string] }>();
const dialog = ref<HTMLDialogElement>();
const frame = ref<HTMLIFrameElement>();
const returnButton = ref<HTMLButtonElement>();
const mountFrame = ref(false);
const ready = ref(false);
const busy = ref(false);
const message = ref('');
const sourceNotice = ref('');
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
let failed = false;
let opening: Promise<void>;
let returning: Promise<boolean> | undefined;
let timer: ReturnType<typeof setTimeout>;

function currentBuilder(snapshot: DisplayPointsSnapshot) {
  return { ...seed, name: snapshot.name, kotlinEndMode: snapshot.kotlinEndMode, state: snapshot.state };
}

function draftText(snapshot: DisplayPointsSnapshot) {
  return JSON.stringify({ base, builder: currentBuilder(snapshot) });
}

function store(text: string) {
  if (closed || (!changed && text === baseline)) return Promise.resolve(true);
  changed = true;
  const previous = pending;
  const task = (async () => {
    if (previous) await previous;
    if (closed) return true;
    try {
      if (text !== lastWritten) await writeDisplayPointsDraft(props.scope, text);
      lastWritten = text;
      draftNotice.value = '草稿已保存';
      failed = false;
      return true;
    } catch (reason) {
      failed = true;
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
    save: snapshot => baseline === undefined ? Promise.resolve(true) : store(draftText(snapshot)),
    connected(readSnapshot, flushSnapshot) {
      read = readSnapshot;
      flush = flushSnapshot;
      baseline = draftText(readSnapshot());
    }
  };
}

function checkReady(event?: MessageEvent) {
  if (event && (event.source !== frame.value?.contentWindow || event.origin !== location.origin || event.data?.type !== 'coo-editor-ready')) return;
  const status = frame.value?.contentDocument?.documentElement.dataset.editorReady;
  if (status === 'error') message.value = 'PointsBuilder 启动失败，草稿未被清除，可以重新加载。';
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
    const recovered = raw === null ? null : JSON.parse(raw) as { base: string; builder: unknown };
    if (closed) return;
    seed = readArrayBuilder(recovered ? recovered.builder : props.imported ?? props.original);
    draftNotice.value = '编辑自动保存草稿，返回时交回当前排列';
    if (recovered) {
      changed = true;
      lastWritten = raw!;
      sourceNotice.value = recovered.base !== base
        ? '原排列已变化；已恢复之前的草稿，返回时将替换当前点集。'
        : '已恢复未交回的草稿。';
      if (props.imported) sourceNotice.value += '为保留草稿，本次未导入新点集；交回草稿后可重新导入。';
      base = recovered.base;
    } else if (props.imported) {
      sourceNotice.value = `已载入 ${seed.name}，返回时将替换当前点集。`;
      await store(draftText(seed));
    }
    if (closed) return;
    mountFrame.value = true;
    timer = setTimeout(() => { if (!ready.value) message.value = 'PointsBuilder 加载超时，草稿未被清除，可以重新加载。'; }, 18000);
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

async function handBack(readSnapshot: () => DisplayPointsSnapshot) {
  try {
    await nextTick();
    const text = draftText(readSnapshot());
    if (!await store(text)) throw new Error('未能保存草稿，编辑内容仍在，请重试或导出 JSON');
    if (changed) {
      await props.commit(readArrayBuilder(JSON.parse(text).builder));
      await cleanDraft();
    }
    finish();
    return true;
  } catch (reason) {
    message.value = `无法返回 Display：${reason instanceof Error ? reason.message : reason}`;
    return false;
  } finally {
    busy.value = false;
    if (!closed) {
      await nextTick();
      returnButton.value?.focus({ preventScroll: true });
    }
    returning = undefined;
  }
}

function returnToDisplay() {
  if (!ready.value || !read || busy.value) return;
  busy.value = true;
  message.value = '';
  returning = handBack(read);
}

async function flushDraft() {
  if (returning) return returning;
  await opening;
  return flush?.() ?? pending ?? !failed;
}

async function reloadEditor() {
  clearTimeout(timer);
  mountFrame.value = false;
  message.value = '';
  read = undefined;
  flush = undefined;
  baseline = undefined;
  await nextTick();
  opening = start();
}

onMounted(() => {
  window.addEventListener(displayPointsRequest, onRequest);
  window.addEventListener('message', checkReady);
  dialog.value?.showModal();
  opening = start();
});
onBeforeUnmount(() => {
  closed = true;
  clearTimeout(timer);
  window.removeEventListener(displayPointsRequest, onRequest);
  window.removeEventListener('message', checkReady);
});
defineExpose({ flushDraft });
</script>

<template>
  <dialog ref="dialog" class="display-points-editor" aria-label="排列 PointsBuilder 编辑器"
    @cancel.prevent="returnToDisplay" @keydown.stop>
    <div class="points-shell">
      <header class="editor-header display-bar row">
        <strong :title="label">{{ label }} · 排列点集</strong>
        <small role="status">{{ draftNotice }}</small>
        <div class="row editor-actions">
          <button v-if="!ready && message" type="button" @click="reloadEditor">重新加载</button>
          <button ref="returnButton" class="apply" type="button" :disabled="!ready || busy" @click="returnToDisplay">返回 Display</button>
        </div>
      </header>
      <div v-if="sourceNotice" class="display-feedback" role="status">{{ sourceNotice }}</div>
      <div v-if="message" class="display-alert" role="alert">{{ message }}</div>
      <iframe v-if="mountFrame" ref="frame" :src="src" :inert="busy" title="排列 PointsBuilder" allowfullscreen @load="checkReady()"></iframe>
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
