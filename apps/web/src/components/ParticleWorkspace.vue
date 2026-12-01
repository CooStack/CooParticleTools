<template>
  <div ref="workspaceHost" class="particle-workspace"
    :class="{ collapsed, resizing, 'workspace-unbound': !workspace.root }"
    :style="{ '--explorer-width': `${visibleWidth}px` }">
    <aside v-if="workspace.root" id="particle-explorer" class="particle-explorer" aria-label="项目文件"
      :inert="collapsed" :aria-hidden="collapsed || undefined">
      <div class="explorer-drawer">
        <header class="explorer-header">
          <strong>项目</strong>
          <button v-if="workspace.modules.length && workspace.canBindMainModule" type="button" title="绑定主模块"
            aria-label="绑定主模块" :disabled="busy" @click="bindMainModule"><SharedIcon name="folder-open" /></button>
          <button v-if="workspace.modules.length" type="button" title="绑定模块" aria-label="绑定模块" :disabled="busy" @click="chooseModule">
            <SharedIcon name="plus" />
          </button>
          <button type="button" title="刷新项目树" aria-label="刷新项目树" :disabled="busy" @click="refresh">
            <SharedIcon name="rotate-cw" />
          </button>
          <button type="button" title="导出全部 Kotlin" aria-label="导出全部 Kotlin"
            :disabled="busy || !projectFiles.length || nestedEditor" @click="exportAll">
            <SharedIcon name="download" />
          </button>
        </header>

        <div class="explorer-body">
          <div class="explorer-root" :title="workspace.root">
            <SharedIcon name="folder-open" /><span>{{ workspace.name }}</span>
          </div>
          <ParticleProjectTree :modules="workspace.modules" :active-path="activeProject?.filePath || ''"
            :workspace-root="workspace.root" :reveal-package="revealPackage"
            @open="openFile" @create="showContextMenu">
            <template #empty><p class="explorer-empty">尚未绑定模块</p></template>
          </ParticleProjectTree>
          <div v-if="error && !form" class="explorer-error" role="alert">{{ error }}</div>
          <div v-if="batchSummary" class="batch-summary" role="status">
            <strong>{{ batchSummary.stopped ? '导出已停止' : '导出完成' }}</strong>
            <span>已导出 {{ batchSummary.written }} · 跳过 {{ batchSummary.skipped }} · 失败 {{ batchSummary.failures.length }}</span>
            <ul v-if="batchSummary.failures.length">
              <li v-for="(failure, index) in batchSummary.failures" :key="index">{{ failure }}</li>
            </ul>
          </div>
        </div>
      </div>
    </aside>
    <div v-if="workspace.root" class="explorer-edge">
      <div v-show="!collapsed" class="explorer-divider" role="separator"
        tabindex="0" aria-label="调整项目树宽度" aria-orientation="vertical" aria-controls="particle-explorer"
        :aria-valuemin="minimum" :aria-valuemax="Math.floor(maximum)" :aria-valuenow="visibleWidth"
        @pointerdown="startResize" @pointermove="moveResize" @pointerup="finishResize"
        @pointercancel="finishResize" @lostpointercapture="finishResize" @keydown="resizeWithKey"></div>
      <button class="explorer-handle" type="button" :title="collapsed ? '展开项目树' : '收起项目树'"
        :aria-label="collapsed ? '展开项目树' : '收起项目树'" :aria-expanded="!collapsed"
        aria-controls="particle-explorer" @click="collapsed = !collapsed"><SharedIcon name="chevron-right" /></button>
    </div>

    <section class="particle-editor">
      <slot v-if="editing" />
      <div v-else class="workspace-empty">
        <template v-if="loaded && !workspace.root">
          <SharedIcon name="folder-open" />
          <h1>项目工作区</h1>
          <p v-if="error" role="alert">{{ error }}</p>
          <button class="primary" type="button" :disabled="openingWorkspace" @click="$emit('open-workspace')">
            <SharedIcon name="folder-open" />打开工作区
          </button>
        </template>
        <template v-else-if="loaded && !workspace.modules.length">
          <SharedIcon name="folder" />
          <h1>{{ workspace.name }}</h1>
          <button v-if="workspace.canBindMainModule" class="primary" type="button" :disabled="busy" @click="bindMainModule">
            <SharedIcon name="folder-open" />绑定主模块
          </button>
          <button :class="{ primary: !workspace.canBindMainModule }" type="button" :disabled="busy" @click="chooseModule">
            <SharedIcon name="plus" />绑定模块
          </button>
        </template>
        <template v-else-if="loaded">
          <SharedIcon name="file-code" />
          <h1>未打开文件</h1>
        </template>
      </div>
    </section>

    <Teleport to="body">
      <div v-if="menu" ref="menuRef" class="particle-workspace-menu" role="menu" aria-label="新建"
        :style="{ left: `${menu.x}px`, top: `${menu.y}px` }" @keydown="handleMenuKeys" @focusout="dismissOnBlur">
        <button type="button" role="menuitem" @click="showCreateForm('package')">
          <SharedIcon name="folder" />子包
        </button>
        <div class="menu-divider" role="separator"></div>
        <button v-for="type in projectTypes" :key="type" type="button" role="menuitem" @click="showCreateForm(type)">
          <SharedIcon name="file-code" />{{ projectLabel(type) }}
          <small>{{ PARTICLE_PROJECT_EXTENSIONS[type] }}</small>
        </button>
      </div>
    </Teleport>

    <dialog ref="dialog" class="binding-dialog" @cancel="closeForm" @close="closeForm">
      <form v-if="form" @submit.prevent="submitForm">
        <h2>{{ form.type ? `新建${form.type === 'package' ? '子包' : ` ${projectLabel(form.type)}`}` : form.mainModule ? '绑定主模块' : '绑定模块' }}</h2>
        <div class="form-location">
          <span>{{ form.type ? '目标包' : '模块目录' }}</span>
          <output aria-label="目标位置" :title="form.type ? form.packageName : form.folder">{{ form.type ? `${moduleLabels.get(form.modulePath) || form.modulePath || '主模块'} / ${form.packageName}` : form.folder }}</output>
        </div>
        <label>
          <span>{{ form.type === 'package' ? '子包名' : form.type ? '项目名称' : '根包名' }}</span>
          <input ref="valueInput" v-model.trim="form.value" type="text" required
            :placeholder="form.type === 'package' ? 'effects.fire' : form.type ? getProjectDefinition(form.type).defaultName : 'cn.coostack.effects'" />
        </label>
        <fieldset v-if="form.type && !['pointsbuilder', 'package'].includes(form.type)" class="mapping-options">
          <legend>映射</legend>
          <button type="button" :aria-pressed="form.mapping === 'yarn'" @click="form.mapping = 'yarn'">Yarn</button>
          <button type="button" :aria-pressed="form.mapping === 'mojmap'" @click="form.mapping = 'mojmap'">Mojmap</button>
        </fieldset>
        <div v-if="error" class="explorer-error" role="alert">{{ error }}</div>
        <div class="dialog-actions">
          <button type="button" :disabled="busy" @click="closeForm">取消</button>
          <button class="primary" type="submit" :disabled="busy">{{ form.type ? '创建' : '绑定' }}</button>
        </div>
      </form>
    </dialog>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import ParticleProjectTree from './ParticleProjectTree.vue';
import SharedIcon from './SharedIcon.vue';
import { createProjectPayload, getProjectDefinition, PARTICLE_PROJECT_EXTENSIONS } from '../modules/projects/project-types.js';
import { particleProjectPathKey } from '../modules/projects/particle-project-tree.js';
import { useExplorerSplit } from '../modules/projects/use-explorer-split.js';
import { dispatchProjectCloseRequest, getElectronShell, openProjectResult, workspaceProjectFromRoute } from '../services/shell/electron-shell.js';
import { exportWorkspaceBatch, workspaceProjectFiles } from '../services/shell/workspace-batch.js';

const route = useRoute();
const router = useRouter();
const shell = getElectronShell();
const props = defineProps({ openedWorkspace: Object, openingWorkspace: Boolean });
defineEmits(['open-workspace']);
const projectTypes = Object.keys(PARTICLE_PROJECT_EXTENSIONS);
const workspace = ref({ root: '', modules: [] });
const loaded = ref(false);
const operating = ref(false);
const busy = computed(() => operating.value || props.openingWorkspace);
defineExpose({ busy });
const error = ref('');
const batchSummary = ref(null);
const collapsed = ref(false);
const workspaceHost = ref(null);
const { visibleWidth, minimum, maximum, resizing, startResize, moveResize, finishResize, resizeWithKey } =
  useExplorerSplit(workspaceHost, shell);
const revealPackage = ref(null);
const menu = ref(null);
const menuRef = ref(null);
const form = ref(null);
const dialog = ref(null);
const valueInput = ref(null);
const activeProject = computed(() => workspaceProjectFromRoute(route));
const editing = computed(() => route.name !== 'project-workspace');
const nestedEditor = computed(() => editing.value && route.name !== activeProject.value?.type);
const compositionDraftPending = computed(() => route.name === 'composition-pointsbuilder' || Boolean(route.query.workspaceDraft));
const compositionReturnMessage = '请先返回 Composition，保存当前 PointsBuilder 的修改。';
const projectFiles = computed(() => workspaceProjectFiles(workspace.value.modules));
const moduleLabels = computed(() => new Map(workspace.value.modules.filter(module => module.sourcePath === '')
  .map(module => [module.path, '主模块'])));
const projectLabel = (type) => type === 'generator' ? 'Emitter' : getProjectDefinition(type).shortLabel;

function installWorkspace(result) {
  if (workspace.value.root !== result.root) {
    collapsed.value = false;
    revealPackage.value = null;
    batchSummary.value = null;
  }
  workspace.value = result;
}

function unwrap(result) {
  if (result?.canceled) return null;
  if (!result?.ok) throw new Error(result?.message || '无法完成项目操作。');
  return result;
}

async function run(operation) {
  if (busy.value) return;
  operating.value = true;
  error.value = '';
  try {
    await operation();
  } catch (cause) {
    error.value = cause?.message || String(cause);
  } finally {
    operating.value = false;
  }
}

async function loadWorkspace() {
  const result = unwrap(await shell.listParticleWorkspace());
  if (result) installWorkspace(result);
}

const refresh = () => run(loadWorkspace);

function bindMainModule() {
  return run(() => showForm({ folder: workspace.value.root, value: '', mainModule: true }));
}

function chooseModule() {
  return run(async () => {
    const result = unwrap(await shell.chooseParticleModule());
    if (result) await showForm({ folder: result.folder, value: '' });
  });
}

function showContextMenu({ event, row }) {
  if (!row.packageName || busy.value) return;
  if (compositionDraftPending.value) {
    error.value = compositionReturnMessage;
    return;
  }
  event.preventDefault();
  const origin = event.currentTarget;
  const bounds = origin.getBoundingClientRect();
  const keyboard = event.type === 'keydown';
  menu.value = { row, origin, x: keyboard ? bounds.left : event.clientX, y: keyboard ? bounds.bottom : event.clientY };
  nextTick(() => {
    if (!menu.value || !menuRef.value) return;
    const rect = menuRef.value.getBoundingClientRect();
    menu.value.x = Math.max(0, Math.min(menu.value.x, window.innerWidth - rect.width));
    menu.value.y = Math.max(0, Math.min(menu.value.y, window.innerHeight - rect.height));
    menuRef.value.querySelector('button')?.focus();
  });
}

function handleMenuKeys(event) {
  if (event.key === 'Escape') {
    menu.value?.origin.focus();
    menu.value = null;
    return;
  }
  if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
  event.preventDefault();
  const buttons = [...menuRef.value.querySelectorAll('button')];
  const index = buttons.indexOf(document.activeElement);
  buttons[(index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus();
}

function dismissMenu(event) {
  if (!menuRef.value?.contains(event.target)) menu.value = null;
}

function dismissOnBlur(event) {
  if (!menuRef.value?.contains(event.relatedTarget)) menu.value = null;
}

function showCreateForm(type) {
  const { modulePath, packageName } = menu.value.row;
  menu.value.origin.focus();
  menu.value = null;
  const definition = getProjectDefinition(type);
  void showForm({ type, modulePath, packageName, value: definition?.defaultName || '', mapping: 'yarn' });
}

async function showForm(fields) {
  error.value = '';
  form.value = { ...fields, root: workspace.value.root };
  await nextTick();
  if (!dialog.value?.open) dialog.value?.showModal();
  valueInput.value?.select();
}

function closeForm(event) {
  if (busy.value && event?.type === 'cancel') {
    event.preventDefault();
    return;
  }
  dialog.value?.close();
  form.value = null;
  error.value = '';
}

function submitForm() {
  return run(async () => {
    const { type, root, value, modulePath, folder, mapping } = form.value;
    const packageName = type ? form.value.packageName : value;
    if (!type) {
      const result = unwrap(await shell.bindParticleModule({ root, folder, packageName }));
      if (result) installWorkspace(result);
      closeForm();
      return;
    }
    if (type === 'package') {
      const result = unwrap(await shell.createParticleWorkspacePackage({ root, modulePath, packageName, name: value }));
      if (result) {
        installWorkspace(result);
        revealPackage.value = { modulePath, packageName: result.packageName };
      }
      closeForm();
      return;
    }
    const payload = createProjectPayload(type, value, { packageName, mapping });
    const result = unwrap(await shell.createParticleWorkspaceProject({
      type, root, modulePath, packageName, name: value, text: JSON.stringify(payload, null, 2)
    }));
    closeForm();
    if (result) await openProjectResult(router, result);
    await loadWorkspace();
  });
}

function openFile(filePath) {
  return run(async () => {
    if (particleProjectPathKey(filePath) === particleProjectPathKey(activeProject.value?.filePath)) {
      if (nestedEditor.value) window.dispatchEvent(new Event('coo-return-from-nested-builder'));
      return;
    }
    // Composition consumes the nested draft when its parent editor mounts.
    if (compositionDraftPending.value) throw new Error(compositionReturnMessage);
    await openProjectResult(router, await shell.readTextFile(filePath));
  });
}

function exportAll() {
  return run(async () => {
    batchSummary.value = null;
    if (editing.value) {
      const state = await dispatchProjectCloseRequest({ action: 'inspect' });
      if (state?.ok === false || (state?.handled && state.dirty && !state.autoSaved)) {
        throw new Error(state.message || '当前项目尚未保存。');
      }
    }
    await loadWorkspace();
    batchSummary.value = await exportWorkspaceBatch(projectFiles.value, shell);
  });
}

watch(() => props.openedWorkspace, (result) => {
  if (!result) return;
  error.value = '';
  installWorkspace(result);
  loaded.value = true;
});
watch(() => activeProject.value?.root, (root) => {
  if (root && root !== workspace.value.root) void refresh();
});
onMounted(async () => {
  document.addEventListener('pointerdown', dismissMenu);
  if (props.openedWorkspace) installWorkspace(props.openedWorkspace);
  await run(loadWorkspace);
  loaded.value = true;
});
onBeforeUnmount(() => document.removeEventListener('pointerdown', dismissMenu));
</script>

<style scoped>
.particle-workspace { display: grid; grid-template-columns: var(--explorer-width) 1px minmax(0, 1fr); height: var(--app-vh); }
.particle-workspace:not(.resizing) { transition: grid-template-columns 220ms ease-in-out; }
.particle-workspace.collapsed { grid-template-columns: 0px 1px minmax(0, 1fr); }
.particle-workspace.workspace-unbound { display: block; }
.particle-explorer { position: relative; min-width: 0; min-height: 0; overflow: clip; }
.explorer-drawer { position: absolute; inset: 0 0 0 auto; width: var(--explorer-width);
  display: flex; flex-direction: column; background: var(--panel); }
.explorer-header { display: flex; align-items: center; gap: 2px; min-height: var(--workspace-toolbar-height);
  padding: 4px 6px; border-bottom: 1px solid var(--line); background: var(--panel2); }
.explorer-header strong { margin: 0 auto 0 4px; font-size: 14px; }
.explorer-header button { width: 28px; height: 28px; padding: 0; justify-content: center; }
.explorer-body { flex: 1; display: flex; flex-direction: column; min-height: 0; }
.explorer-root { display: flex; align-items: center; gap: 6px; padding: 6px 9px; min-height: 29px; font-size: 13px; font-weight: 600; }
.explorer-root span:not(.shared-icon) { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.explorer-root .shared-icon { color: var(--muted); }
.explorer-empty { margin: 6px 9px; color: var(--muted); font-size: 13px; }
.explorer-edge { position: relative; z-index: 2; min-height: 0; background: var(--line2); }
.explorer-divider { position: absolute; inset: 0; cursor: col-resize; touch-action: none; }
.explorer-divider::before { content: ''; position: absolute; inset: 0 -4px; }
.explorer-divider:hover, .explorer-divider:focus-visible, .resizing .explorer-divider {
  background: var(--accent); box-shadow: 0 0 0 1px var(--accent);
}
.explorer-divider:focus-visible { outline: none; }
button.explorer-handle { position: absolute; left: 100%; top: 50%; transform: translateY(-50%);
  width: 24px; height: 44px; padding: 0; justify-content: center; color: var(--muted);
  background: var(--panel2); border: 1px solid var(--line2); border-left: 0;
  border-radius: 0 var(--radius3) var(--radius3) 0; }
button.explorer-handle:hover { color: var(--text); background: var(--panel); }
.explorer-handle .shared-icon { transform: rotate(180deg); transition: transform 220ms ease-in-out; }
.collapsed .explorer-handle .shared-icon { transform: none; }
.resizing { cursor: col-resize; user-select: none; }
.resizing .particle-editor { pointer-events: none; }
@media (prefers-reduced-motion: reduce) {
  .particle-workspace:not(.resizing), .explorer-handle .shared-icon { transition: none; }
}
.particle-editor { min-width: 0; min-height: 0; height: 100%; overflow: hidden; background: var(--bg); }
.workspace-empty { display: grid; align-content: center; justify-items: center; gap: 12px; height: 100%; padding: 16px; text-align: center; }
.workspace-empty h1 { margin: 0 0 4px; font-size: 22px; overflow-wrap: anywhere; }
.workspace-empty p { margin: 0; color: var(--danger); }
.workspace-empty button, .dialog-actions button { border: 1px solid var(--line2); padding: 7px 12px; }
.explorer-error { padding: 8px; color: var(--danger); overflow-wrap: anywhere; }
.batch-summary { display: grid; gap: 4px; max-height: 32%; overflow: auto; padding: 8px; border-top: 1px solid var(--line); font-size: 12px; overflow-wrap: anywhere; }
.batch-summary ul { padding-left: 18px; margin: 0; color: var(--danger); }
button { display: inline-flex; align-items: center; gap: 6px; border: 0; border-radius: var(--radius3); background: transparent; color: var(--text); font: inherit; cursor: pointer; }
button:not(:disabled):hover { background: var(--hover-veil); }
button:disabled { cursor: default; opacity: .5; }
button.primary, button.primary:not(:disabled):hover { background: var(--accent); color: var(--accent-ink); }
button:focus-visible, a:focus-visible, input:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.particle-workspace-menu, .binding-dialog { border: 1px solid var(--line2); border-radius: var(--radius3); color: var(--text); background: var(--glass-base, var(--panel)); box-shadow: var(--elev-2); }
.particle-workspace-menu { z-index: 1000; position: fixed; width: min(216px, calc(100vw - 12px)); max-height: calc(100vh - 12px);
  overflow: auto; padding: 4px; font-size: 13px; backdrop-filter: var(--glass-blur, none); }
.particle-workspace-menu button { width: 100%; min-height: 27px; padding: 4px 6px; text-align: left; }
.menu-divider { margin: 3px 4px; border-top: 1px solid var(--line); }
.particle-workspace-menu small { margin-left: auto; color: var(--muted); }
.binding-dialog { width: min(420px, calc(100% - 24px)); padding: 16px; }
.binding-dialog::backdrop { background: var(--scrim); }
.binding-dialog form, .binding-dialog label { display: grid; gap: 6px; }
.binding-dialog form { gap: 12px; }
.binding-dialog h2 { margin: 0; font-size: 17px; }
.form-location { display: grid; gap: 3px; font-size: 13px; }
.form-location output { color: var(--muted); overflow-wrap: anywhere; }
.binding-dialog input { width: 100%; min-width: 0; padding: 7px 9px; border: 1px solid var(--line2); border-radius: var(--radius3); background: var(--input-bg); color: var(--text); font: inherit; }
.mapping-options { display: flex; gap: 4px; margin: 0; padding: 4px; border: 1px solid var(--line); border-radius: var(--radius3); }
.mapping-options button { padding: 4px 8px; }
.mapping-options button[aria-pressed='true'] { background: var(--accent); color: var(--accent-ink); }
.dialog-actions { display: flex; justify-content: flex-end; gap: 8px; }
</style>
