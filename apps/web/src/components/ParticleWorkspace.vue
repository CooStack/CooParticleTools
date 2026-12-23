<template>
  <div ref="workspaceHost" class="particle-workspace"
    :class="{ collapsed, resizing, 'workspace-unbound': !workspace.root }"
    :style="{ '--explorer-width': `${visibleWidth}px` }">
    <aside v-if="workspace.root" id="particle-explorer" class="particle-explorer" aria-label="项目文件" data-project-workspace-controls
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
          <button type="button" :title="exportUnavailable || exportLabel" :aria-label="exportLabel"
            :disabled="busy || !projectFiles.length || nestedEditor || Boolean(exportUnavailable)" @click="exportProjects(null, selectedPaths.length > 1 ? selectedPaths : null)">
            <SharedIcon name="download" />
          </button>
        </header>

        <div class="explorer-body">
          <div class="explorer-root" :title="workspace.root">
            <SharedIcon name="folder-open" /><span>{{ workspace.name }}</span>
          </div>
          <WorkspaceMinecraftSettings v-if="workspace.minecraftTarget" :workspace-root="workspace.root" :target="workspace.minecraftTarget"
            :client="workspace.minecraftClient" :busy="busy" :pending="minecraftPending" :error="minecraftError"
            @save-target="updateMinecraftSettings('target')" @choose-client="updateMinecraftSettings('client')"
            @restore-builtin="updateMinecraftSettings('builtin')" />
          <ParticleProjectTree :modules="workspace.modules" :active-path="activeProject?.filePath || ''"
            :workspace-root="workspace.root" :reveal-package="revealPackage" :reveal-file="revealFile"
            :move-disabled="busy || nestedEditor || compositionDraftPending"
            @open="openFile" @context="showContextMenu" @action="runTreeAction" @move="moveProject" @select-files="selectedPaths = $event">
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
          <img src="/coo-particles.svg" width="64" height="64" alt="" draggable="false" />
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
      <div v-if="menu" ref="menuRef" data-project-workspace-controls @keydown="handleMenuKeys" @focusout="dismissOnBlur">
        <div ref="mainMenu" class="particle-workspace-menu" role="menu" aria-label="项目操作"
          :style="{ left: `${menu.x}px`, top: `${menu.y}px` }">
          <button v-if="!multiMenu" ref="newMenuButton" type="button" role="menuitem" aria-haspopup="menu"
            :aria-expanded="menu.creating" @pointerenter="openCreateMenu()" @click="openCreateMenu(true)">
            <SharedIcon name="plus" />新建
            <SharedIcon class="menu-chevron" name="chevron-right" />
          </button>
          <button v-if="menu.row.filePath" type="button" role="menuitem"
            :title="exportUnavailable || undefined" :disabled="busy || nestedEditor || Boolean(exportUnavailable)"
            @pointerenter="closeCreateMenu()" @click="exportMenuFile">
            <SharedIcon name="download" />{{ multiMenu ? `导出选中的 ${menu.rows.length} 个项目为 Kotlin` : '导出为 Kotlin' }}
          </button>
          <div v-if="!menu.row.newPackageTarget" class="menu-divider" role="separator"></div>
          <button v-if="menu.row.kind === 'package'" type="button" role="menuitem"
            :title="exportUnavailable || undefined" :disabled="nestedEditor || !menuPackageFiles.length || Boolean(exportUnavailable)"
            @pointerenter="closeCreateMenu()" @click="exportMenuPackage">
            <SharedIcon name="download" />导出包内所有项目为 Kotlin
          </button>
          <button v-if="menu.row.filePath && !multiMenu" type="button" role="menuitem"
            @pointerenter="closeCreateMenu()" @click="selectMenuAction('rename')">
            <SharedIcon name="coo-rename" />重命名
          </button>
          <button v-if="menu.row.filePath" type="button" role="menuitem" :disabled="busy || nestedEditor || compositionDraftPending"
            @pointerenter="closeCreateMenu()" @click="selectMenuAction('move')">
            <SharedIcon name="folder-open" />移动到包…
          </button>
          <button v-if="menu.row.filePath || menu.row.createTarget" type="button" role="menuitem"
            @pointerenter="closeCreateMenu()" @click="selectMenuAction('delete')">
            <SharedIcon name="trash" />{{ multiMenu ? `删除选中的 ${menu.rows.length} 个项目` : '删除' }}
          </button>
          <button v-if="!multiMenu && (menu.row.filePath || menu.row.createTarget)" type="button" role="menuitem"
            @pointerenter="closeCreateMenu()" @click="selectMenuAction('copy')">
            <SharedIcon name="copy" />复制
          </button>
          <button v-if="!multiMenu && !menu.row.newPackageTarget" type="button" role="menuitem" :disabled="!clipboard"
            @pointerenter="closeCreateMenu()" @click="selectMenuAction('paste')">
            <SharedIcon name="coo-paste" />粘贴
          </button>
        </div>
        <div v-if="menu.creating" ref="createMenu" class="particle-workspace-menu" role="menu" aria-label="新建"
          :style="{ left: `${menu.subX}px`, top: `${menu.subY}px` }">
          <button type="button" role="menuitem" @click="showCreateForm('package')">
            <SharedIcon name="folder" />子包
          </button>
          <div v-if="!menu.row.newPackageTarget" class="menu-divider" role="separator"></div>
          <button v-for="type in menu.row.newPackageTarget ? [] : projectTypes" :key="type" type="button" role="menuitem" @click="showCreateForm(type)">
            <SharedIcon class="project-icon" :name="getProjectFormat(type).icon" />{{ projectLabel(type) }}
            <small>{{ PARTICLE_PROJECT_EXTENSIONS[type] }}</small>
          </button>
        </div>
      </div>
    </Teleport>

    <dialog ref="overwriteDialog" class="binding-dialog overwrite-dialog" data-project-workspace-controls
      aria-labelledby="overwrite-title" aria-describedby="overwrite-path" @close="finishOverwrite">
      <form method="dialog">
        <h2 id="overwrite-title">覆盖已有的 Kotlin 文件？</h2>
        <p id="overwrite-path">{{ overwritePath }}</p>
        <div class="overwrite-actions">
          <div><button type="submit" value="skip" autofocus>取消</button><button type="submit" value="stop">取消所有</button></div>
          <div><button type="submit" value="once">覆盖一次</button><button type="submit" value="all">覆盖所有</button></div>
        </div>
      </form>
    </dialog>
    <dialog ref="dialog" class="binding-dialog" data-project-workspace-controls aria-labelledby="workspace-dialog-title"
      @cancel="closeForm" @close="form && closeForm()">
      <form v-if="form" @submit.prevent="submitForm">
        <h2 id="workspace-dialog-title">{{ formTitle }}</h2>
        <div v-if="form.action !== 'move' && !(form.rows?.length > 1)" class="form-location">
          <span>{{ form.packageName ? '目标包' : '模块目录' }}</span>
          <output aria-label="目标位置" :title="formLocation">{{ formLocation }}</output>
        </div>
        <p v-if="form.action === 'delete'" class="delete-confirmation">
          <template v-if="form.rows?.length > 1">删除选中的 {{ form.rows.length }} 个项目？</template>
          <template v-else-if="form.row.createTarget">删除包“{{ form.row.label }}”及其子包中的所有工具项目？</template>
          <template v-else>删除“{{ form.row.label }}”？</template>
          已生成的代码不会删除。
        </p>
        <div v-else-if="form.action === 'move'" class="move-targets">
          <button v-for="pkg in moveTargets" :key="pkg.key" type="button"
            :disabled="busy || form.rows.every(item => samePackage(item, pkg.createTarget))"
            @click="moveProject({ rows: form.rows, destination: pkg })">
            <SharedIcon name="folder" />{{ moduleLabels.get(pkg.createTarget.modulePath) || pkg.createTarget.modulePath || '主模块' }} / {{ pkg.packageName }}
          </button>
        </div>
        <label v-else>
          <span>{{ form.source?.snapshot ? '包名' : form.type === 'package' ? '子包名' : form.type || form.action ? '项目名称' : '根包名' }}</span>
          <input ref="valueInput" v-model.trim="form.value" type="text" required
            :placeholder="form.action ? undefined : form.type === 'package' ? 'effects.fire' : form.type ? getProjectFormat(form.type).defaultName : 'cn.coostack.effects'" />
        </label>
        <fieldset v-if="form.type && !['pointsbuilder', 'package'].includes(form.type)" class="mapping-options">
          <legend>映射</legend>
          <button type="button" :aria-pressed="form.mapping === 'yarn'" @click="form.mapping = 'yarn'">Yarn</button>
          <button type="button" :aria-pressed="form.mapping === 'mojmap'" @click="form.mapping = 'mojmap'">Mojmap</button>
        </fieldset>
        <div v-if="error" class="explorer-error" role="alert">{{ error }}</div>
        <div class="dialog-actions">
          <button ref="cancelButton" type="button" :aria-disabled="busy || undefined" @click="closeForm">取消</button>
          <button v-if="form.action !== 'move'" :class="form.action === 'delete' ? 'danger' : 'primary'" type="submit" :disabled="busy">
            {{ form.action === 'delete' ? '删除' : form.action ? '确定' : form.type ? '创建' : '绑定' }}
          </button>
        </div>
      </form>
    </dialog>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, toRaw, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import ParticleProjectTree from './ParticleProjectTree.vue';
import SharedIcon from './SharedIcon.vue';
import WorkspaceMinecraftSettings from './WorkspaceMinecraftSettings.vue';
import { getProjectFormat, PARTICLE_PROJECT_EXTENSIONS } from '../modules/projects/project-format.ts';
import { buildParticleProjectTree } from '../modules/projects/particle-project-tree.js';
import { particleProjectPathKey, workspaceProjectFiles } from '../modules/projects/workspace-files.ts';
import { useExplorerSplit } from '../modules/projects/use-explorer-split.js';
import { dispatchProjectCloseRequest, getElectronShell, openProjectResult, workspaceProjectFromRoute } from '../services/shell/electron-shell.js';
import { exportWorkspaceBatch } from '../services/shell/workspace-batch.js';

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
const minecraftError = ref('');
const minecraftPending = ref('');
const batchSummary = ref(null);
const overwriteDialog = ref(null);
const overwritePath = ref('');
let resolveOverwrite;
const collapsed = ref(false);
const workspaceHost = ref(null);
const { visibleWidth, minimum, maximum, resizing, startResize, moveResize, finishResize, resizeWithKey } =
  useExplorerSplit(workspaceHost, shell);
const revealPackage = ref(null);
const revealFile = ref(null);
const clipboard = ref(null);
const menu = ref(null);
const menuRef = ref(null);
const mainMenu = ref(null);
const createMenu = ref(null);
const newMenuButton = ref(null);
const form = ref(null);
const dialog = ref(null);
const valueInput = ref(null);
const cancelButton = ref(null);
const activeProject = computed(() => workspaceProjectFromRoute(route));
const editing = computed(() => route.name !== 'project-workspace');
const nestedEditor = computed(() => editing.value && route.name !== activeProject.value?.type);
const compositionDraftPending = computed(() => route.name === 'composition-pointsbuilder' || Boolean(route.query.workspaceDraft));
const compositionReturnMessage = '请先返回 Composition，保存当前 PointsBuilder 的修改。';
const projectFiles = computed(() => workspaceProjectFiles(workspace.value.modules));
const selectedPaths = ref([]);
const exportLabel = computed(() => selectedPaths.value.length > 1 ? `导出选中的 ${selectedPaths.value.length} 个项目为 Kotlin` : '导出全部 Kotlin');
const exportUnavailable = computed(() => workspace.value.minecraftTarget?.status === 'unsupported'
  ? `目标版本 Minecraft ${workspace.value.minecraftTarget.version} 尚未适配 Kotlin 导出` : '');
const multiMenu = computed(() => menu.value?.rows.length > 1);
const menuPackage = computed(() => menu.value?.row.kind === 'package'
  ? menu.value.row.createTarget || menu.value.row.newPackageTarget : null);
const menuPackageFiles = computed(() => menuPackage.value ? workspaceProjectFiles(workspace.value.modules, menuPackage.value) : []);
const moduleLabels = computed(() => new Map(workspace.value.modules.filter(module => module.sourcePath === '')
  .map(module => [module.path, '主模块'])));
const moveTargets = computed(() => {
  const packages = [];
  function visit(row) {
    if (row.createTarget) packages.push(row);
    row.children.forEach(visit);
  }
  buildParticleProjectTree(workspace.value.modules).forEach(visit);
  return packages;
});
const projectLabel = (type) => getProjectFormat(type).workspaceLabel;
const formTitle = computed(() => {
  const { action, type, mainModule, row, source } = form.value;
  if (action === 'delete') return row.createTarget ? '删除包' : '删除项目';
  if (action === 'rename') return '重命名项目';
  if (action === 'move') return `移动 ${form.value.rows.length} 个项目到包`;
  if (action === 'paste') return source.snapshot ? '命名包副本' : '命名项目副本';
  if (type) return type === 'package' ? '新建子包' : `新建 ${projectLabel(type)}`;
  return mainModule ? '绑定主模块' : '绑定模块';
});
const formLocation = computed(() => {
  const { packageName, modulePath, folder } = form.value;
  return packageName ? `${moduleLabels.value.get(modulePath) || modulePath || '主模块'} / ${packageName}` : folder;
});

function installWorkspace(result) {
  if (workspace.value.root !== result.root) {
    collapsed.value = false;
    revealPackage.value = null;
    revealFile.value = null;
    clipboard.value = null;
    menu.value = null;
    selectedPaths.value = [];
    batchSummary.value = null;
    minecraftError.value = '';
  }
  workspace.value = result;
}

function unwrap(result) {
  if (result?.canceled) return null;
  if (!result?.ok) throw new Error(result?.message || '无法完成项目操作。');
  return result;
}

async function run(operation, feedback = error) {
  if (busy.value) return;
  operating.value = true;
  feedback.value = '';
  try {
    await operation();
  } catch (cause) {
    feedback.value = cause?.message || String(cause);
  } finally {
    operating.value = false;
  }
}

async function loadWorkspace() {
  const initialRoot = activeProject.value?.root;
  let result = unwrap(await shell.listParticleWorkspace());
  // Opening an associated file can change the active root while the previous catalog loads.
  const currentRoot = activeProject.value?.root;
  if (currentRoot && currentRoot !== initialRoot && currentRoot !== result?.root) {
    result = unwrap(await shell.listParticleWorkspace());
  }
  if (result) installWorkspace(result);
}

const refresh = () => run(async () => {
  await loadWorkspace();
  minecraftError.value = '';
});

function updateMinecraftSettings(kind) {
  return run(async () => {
    minecraftPending.value = kind;
    try {
      const root = workspace.value.root;
      if (kind === 'target') {
        const result = unwrap(await shell.saveWorkspaceMinecraftTarget(root));
        workspace.value.minecraftTarget = result.minecraftTarget;
      } else {
        const operation = kind === 'builtin' ? shell.restoreWorkspaceBuiltinMinecraftResources : shell.chooseWorkspaceMinecraftClient;
        const result = unwrap(await operation(root));
        if (result) workspace.value.minecraftClient = result.minecraftClient;
      }
    } finally {
      minecraftPending.value = '';
    }
  }, minecraftError);
}

function bindMainModule() {
  return run(() => showForm({ folder: workspace.value.root, value: '', mainModule: true }));
}

function chooseModule() {
  return run(async () => {
    const result = unwrap(await shell.chooseParticleModule());
    if (result) await showForm({ folder: result.folder, value: '' });
  });
}

function showContextMenu({ event, row, rows }) {
  if (busy.value) return;
  const origin = event.currentTarget;
  const bounds = origin.getBoundingClientRect();
  const keyboard = event.type === 'keydown';
  menu.value = { row, rows, origin, x: keyboard ? bounds.left : event.clientX, y: keyboard ? bounds.bottom : event.clientY,
    creating: false, subX: 0, subY: 0 };
  nextTick(() => {
    if (!menu.value || !mainMenu.value) return;
    const rect = mainMenu.value.getBoundingClientRect();
    menu.value.x = Math.max(0, Math.min(menu.value.x, window.innerWidth - rect.width));
    menu.value.y = Math.max(0, Math.min(menu.value.y, window.innerHeight - rect.height));
    mainMenu.value.querySelector('button:not(:disabled)')?.focus();
  });
}

async function openCreateMenu(focus = false) {
  if (!menu.value) return;
  menu.value.creating = true;
  await nextTick();
  if (!menu.value?.creating || !createMenu.value || !mainMenu.value) return;
  const parent = mainMenu.value.getBoundingClientRect();
  const anchor = newMenuButton.value.getBoundingClientRect();
  const { width, height } = createMenu.value.getBoundingClientRect();
  const right = parent.right + width <= window.innerWidth;
  const left = parent.left >= width;
  const top = right || left ? anchor.top : parent.bottom + height <= window.innerHeight ? parent.bottom : parent.top - height;
  menu.value.subX = right ? parent.right : left ? parent.left - width : parent.left;
  menu.value.subY = Math.max(0, Math.min(top, window.innerHeight - height));
  if (focus) createMenu.value.querySelector('button')?.focus();
}

function closeCreateMenu(focus = false) {
  if (!menu.value?.creating) return;
  if (focus || createMenu.value?.contains(document.activeElement)) newMenuButton.value?.focus();
  menu.value.creating = false;
}

function closeContextMenu() {
  const origin = menu.value?.origin;
  menu.value = null;
  origin?.focus();
}

function handleMenuKeys(event) {
  const submenu = createMenu.value?.contains(event.target);
  if (event.key === 'Escape') {
    event.preventDefault();
    if (submenu) closeCreateMenu(true);
    else closeContextMenu();
    return;
  }
  if (event.key === 'ArrowRight' && event.target === newMenuButton.value) {
    event.preventDefault();
    void openCreateMenu(true);
    return;
  }
  if (event.key === 'ArrowLeft' && submenu) {
    event.preventDefault();
    closeCreateMenu(true);
    return;
  }
  if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
  event.preventDefault();
  const buttons = [...(submenu ? createMenu.value : mainMenu.value).querySelectorAll('button:not(:disabled)')];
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
  const { createTarget, packageTarget, newPackageTarget } = menu.value.row;
  closeContextMenu();
  if (compositionDraftPending.value) {
    error.value = compositionReturnMessage;
    return;
  }
  const definition = getProjectFormat(type);
  void showForm({ type, ...(newPackageTarget || createTarget || packageTarget), value: definition?.defaultName || '', mapping: type === 'display' ? 'mojmap' : 'yarn' });
}

function selectMenuAction(action) {
  const { row, rows } = menu.value;
  closeContextMenu();
  void runTreeAction({ action, row, rows });
}

function isActiveFile(filePath) {
  return Boolean(filePath) && particleProjectPathKey(filePath) === particleProjectPathKey(activeProject.value?.filePath);
}

function includesActiveProject(row) {
  return isActiveFile(row.filePath) || row.children.some(includesActiveProject);
}

function runTreeAction({ action, row, rows }) {
  if (action === 'paste' && !clipboard.value) return;
  return run(async () => {
    const target = row.createTarget || row.packageTarget;
    if (compositionDraftPending.value || (action !== 'paste' && nestedEditor.value && rows.some(includesActiveProject))) {
      throw new Error(compositionDraftPending.value ? compositionReturnMessage : '请先返回当前项目的主编辑器。');
    }
    if (action === 'copy') {
      if (includesActiveProject(row)) {
        const result = await dispatchProjectCloseRequest({ action: 'save' });
        if (result?.ok === false) throw new Error(result.message || '当前项目尚未保存。');
      }
      if (row.createTarget) {
        const result = unwrap(await shell.changeParticleWorkspaceProject({
          ...target, root: workspace.value.root, action: 'copy-package'
        }));
        if (result) clipboard.value = { ...target, name: row.label, snapshot: result.snapshot };
      } else {
        const result = unwrap(await shell.readTextFile(row.filePath, { addToRecent: false }));
        if (result) clipboard.value = { ...target, name: row.label, extension: row.filePath.match(/\.[^.]+$/)[0], text: result.text };
      }
    } else if (action === 'paste') {
      const source = clipboard.value;
      const parentPackage = source.snapshot ? source.packageName.split('.').slice(0, -1).join('.') : source.packageName;
      if (source.modulePath === target.modulePath && parentPackage === target.packageName) {
        await showForm({ action, ...target, source, value: `${source.name}Copy` });
      } else {
        await pasteProject(workspace.value.root, target, source, source.name);
      }
    } else {
      await showForm({ action, ...target, row, rows, value: row.label });
    }
  });
}

async function pasteProject(root, target, source, name) {
  const result = unwrap(await shell.changeParticleWorkspaceProject({
    ...target, root, name, ...(source.snapshot
      ? { action: 'paste-package', snapshot: toRaw(source.snapshot) }
      : { action: 'paste', extension: source.extension, text: source.text })
  }));
  await loadWorkspace();
  if (result?.packageName) revealPackage.value = { ...target, packageName: result.packageName, focus: true };
  else if (result) revealFile.value = { filePath: result.filePath };
}

async function showForm(fields) {
  error.value = '';
  form.value = { ...fields, root: workspace.value.root };
  await nextTick();
  if (!dialog.value?.open) dialog.value?.showModal();
  if (fields.action === 'delete') cancelButton.value?.focus();
  else valueInput.value?.select();
}

function closeForm(event) {
  if (busy.value && (event?.type === 'cancel' || event?.type === 'click')) {
    event.preventDefault();
    return;
  }
  dialog.value?.close();
  form.value = null;
  error.value = '';
}

function submitForm() {
  if (form.value.action === 'move') return;
  return run(async () => {
    const { action, type, root, value, modulePath, folder, mapping } = form.value;
    if (action) {
      await submitProjectAction(form.value);
      return;
    }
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
        revealPackage.value = { modulePath, packageName: result.packageName, focus: true };
      }
      closeForm();
      return;
    }
    const { createProjectPayload } = await import('../modules/projects/project-types.js');
    const payload = createProjectPayload(type, value, { packageName, mapping });
    const result = unwrap(await shell.createParticleWorkspaceProject({
      type, root, modulePath, packageName, name: value, text: JSON.stringify(payload, null, 2)
    }));
    closeForm();
    if (result) await openProjectResult(router, result);
    await loadWorkspace();
  });
}

function samePackage(row, target) {
  return row.packageTarget.modulePath === target.modulePath && row.packageTarget.packageName === target.packageName;
}

function moveProject({ rows, destination }) {
  if (nestedEditor.value || compositionDraftPending.value) return;
  const target = destination.createTarget;
  return run(async () => {
    const names = new Set(destination.children.filter(row => row.filePath).map(row => row.label.toLowerCase()));
    for (const row of rows) {
      if (samePackage(row, target)) continue;
      const name = row.label.toLowerCase();
      if (names.has(name)) throw new Error(`目标包中有同名项目：${row.label}`);
      names.add(name);
    }
    await submitProjectAction({ action: 'move', root: form.value?.root ?? workspace.value.root, row: rows[0], rows, ...target });
  });
}

async function submitProjectAction({ action, root, row, rows = [row], source, modulePath, packageName, value }) {
  if (action === 'paste') {
    await pasteProject(root, { modulePath, packageName }, source, value);
    closeForm();
    return;
  }
  if (action === 'rename' && value === row.label) {
    closeForm();
    return;
  }
  const activeMoved = rows.some(includesActiveProject);
  const reloadReferences = ['move', 'rename'].includes(action) && (
    activeProject.value?.type === 'animation' ||
    (activeProject.value?.type === 'generator' && rows.some(item => /\.(cpd|cp)$/i.test(item.filePath)))
  );
  const activePath = activeMoved || reloadReferences ? activeProject.value.filePath : '';
  if (activePath) {
    // Leaving first flushes editor autosave before the old path is removed.
    const failure = await router.replace({ name: 'project-workspace' });
    if (failure) throw new Error('请先保存并关闭当前项目。');
  }
  let reopenPath = activePath;
  const relocated = [];
  let completed = 0;
  let failure;
  try {
    for (const item of rows) {
      if (action === 'move' && samePackage(item, { modulePath, packageName })) {
        relocated.push(item.filePath);
        completed++;
        continue;
      }
      const result = unwrap(await shell.changeParticleWorkspaceProject(item.createTarget
        ? { root, action: 'delete-package', modulePath, packageName }
        : { root, action, filePath: item.filePath, name: value, modulePath, packageName }));
      completed++;
      if (result?.filePath) relocated.push(result.filePath);
      if (activePath && ((item.createTarget && activeMoved) || particleProjectPathKey(item.filePath) === particleProjectPathKey(activePath))) {
        reopenPath = result?.filePath || '';
      }
    }
  } catch (cause) {
    failure = rows.length > 1 ? new Error(`已完成 ${completed}/${rows.length}，在“${rows[completed].label}”处停止：${cause.message}`) : cause;
  }
  if (form.value && (!failure || completed)) closeForm();
  await loadWorkspace();
  if (reopenPath) {
    const file = await shell.readTextFile(reopenPath, { addToRecent: false });
    if (!failure || file?.ok) await openProjectResult(router, file);
  }
  if (failure) throw failure;
  if (relocated.length) revealFile.value = { filePath: relocated[0], filePaths: relocated };
  else {
    const bindingPackage = workspace.value.modules.find((module) => module.path === modulePath)?.tree?.packageName;
    const nextPackage = row.createTarget && packageName !== bindingPackage
      ? packageName.split('.').slice(0, -1).join('.') : packageName;
    revealPackage.value = { modulePath, packageName: nextPackage, focus: true };
  }
}

function openFile(filePath) {
  return run(async () => {
    if (isActiveFile(filePath)) {
      if (nestedEditor.value) window.dispatchEvent(new Event('coo-return-from-nested-builder'));
      return;
    }
    // Composition consumes the nested draft when its parent editor mounts.
    if (compositionDraftPending.value) throw new Error(compositionReturnMessage);
    await openProjectResult(router, await shell.readTextFile(filePath));
  });
}

function confirmOverwrite(path) {
  const prompt = overwriteDialog.value;
  if (!prompt) return 'stop';
  overwritePath.value = path;
  prompt.returnValue = 'stop';
  prompt.showModal();
  return new Promise(resolve => { resolveOverwrite = resolve; });
}

function finishOverwrite() {
  resolveOverwrite?.(overwriteDialog.value?.returnValue || 'stop');
  resolveOverwrite = null;
}

function exportMenuPackage() {
  const target = menuPackage.value;
  closeContextMenu();
  if (target) return exportProjects(target);
}

function exportMenuFile() {
  const paths = menu.value.rows.map(row => row.filePath);
  closeContextMenu();
  return exportProjects(null, paths);
}

function exportProjects(target, paths) {
  return run(async () => {
    const root = workspace.value.root;
    batchSummary.value = null;
    await loadWorkspace();
    if (workspace.value.root !== root) throw new Error('工作区已切换，请重新选择导出的包。');
    if (exportUnavailable.value) throw new Error(exportUnavailable.value);
    const selection = paths && new Set(paths.map(particleProjectPathKey));
    const files = selection ? projectFiles.value.filter(file => selection.has(particleProjectPathKey(file.filePath)))
      : target ? workspaceProjectFiles(workspace.value.modules, target) : projectFiles.value;
    if (selection && files.length !== selection.size) throw new Error('所选项目文件已不存在。');
    if (editing.value && files.some(({ filePath }) => isActiveFile(filePath))) {
      const state = await dispatchProjectCloseRequest({ action: 'inspect' });
      if (state?.ok === false || (state?.handled && state.dirty && !state.autoSaved)) {
        throw new Error(state.message || '当前项目尚未保存。');
      }
    }
    batchSummary.value = await exportWorkspaceBatch(files, shell, { confirmOverwrite });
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
  window.addEventListener('coo-particle-workspace-refresh', refresh);
  document.addEventListener('pointerdown', dismissMenu);
  if (!props.openingWorkspace) await run(loadWorkspace);
  loaded.value = true;
});
onBeforeUnmount(() => {
  resolveOverwrite?.('stop');
  resolveOverwrite = null;
  window.removeEventListener('coo-particle-workspace-refresh', refresh);
  document.removeEventListener('pointerdown', dismissMenu);
});
</script>

<style scoped>
.particle-workspace { display: grid; grid-template-columns: var(--explorer-width) 1px minmax(0, 1fr); height: var(--app-vh); }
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
.explorer-divider:focus-visible { outline: 1px solid var(--focus-color, var(--accent)); }
button.explorer-handle { position: absolute; left: 100%; top: 50%; transform: translateY(-50%);
  width: 24px; height: 44px; padding: 0; justify-content: center; color: var(--muted);
  background: var(--panel2); border: 1px solid var(--line2); border-left: 0;
  border-radius: 0 var(--radius3) var(--radius3) 0; }
button.explorer-handle:hover { color: var(--text); background: var(--panel); }
.explorer-handle .shared-icon { transform: rotate(180deg); }
.collapsed .explorer-handle .shared-icon { transform: none; }
.resizing { cursor: col-resize; user-select: none; }
.resizing .particle-editor { pointer-events: none; }
.particle-editor { min-width: 0; min-height: 0; height: 100%; overflow: hidden; background: var(--bg); }
.workspace-empty { display: grid; align-content: center; justify-items: center; gap: 12px; height: 100%; padding: 16px; text-align: center; }
.workspace-empty > .shared-icon { width: 36px; height: 36px; color: var(--muted); }
.workspace-empty h1 { margin: 0 0 4px; font-size: 22px; overflow-wrap: anywhere; }
.workspace-empty p { margin: 0; color: var(--danger-text, var(--danger)); }
.workspace-empty button, .dialog-actions button { border: 1px solid var(--line2); padding: 7px 12px; }
.explorer-error { padding: 8px; color: var(--danger-text, var(--danger)); overflow-wrap: anywhere; }
.batch-summary { display: grid; gap: 4px; max-height: 32%; overflow: auto; padding: 8px; border-top: 1px solid var(--line); font-size: 12px; overflow-wrap: anywhere; }
.batch-summary ul { padding-left: 18px; margin: 0; color: var(--danger-text, var(--danger)); }
button { display: inline-flex; align-items: center; gap: 6px; border: 0; border-radius: var(--radius3); background: transparent; color: var(--text); font: inherit; cursor: pointer; }
button:not(:disabled):hover { background: var(--hover-veil); }
button:disabled { cursor: default; opacity: .5; }
button.primary, button.primary:not(:disabled):hover { background: var(--accent); color: var(--accent-ink); }
button.danger { color: var(--danger-text, var(--danger)); }
button:focus-visible, a:focus-visible, input:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.particle-workspace-menu, .binding-dialog { border: 1px solid var(--line2); border-radius: var(--radius3); color: var(--text); background: var(--glass-base, var(--panel)); box-shadow: var(--elev-2); }
.particle-workspace-menu { z-index: 1000; position: fixed; width: min(216px, calc(100vw - 12px)); max-height: calc(100vh - 12px);
  overflow: auto; padding: 4px; font-size: 13px; backdrop-filter: var(--glass-blur, none); }
.particle-workspace-menu button { width: 100%; min-height: 27px; padding: 4px 6px; text-align: left; }
.menu-divider { margin: 3px 4px; border-top: 1px solid var(--line); }
.particle-workspace-menu small, .menu-chevron { margin-left: auto; color: var(--muted); }
.binding-dialog { width: min(420px, calc(100% - 24px)); padding: 16px; }
.binding-dialog::backdrop { background: var(--scrim); }
.binding-dialog form, .binding-dialog label { display: grid; gap: 6px; }
.binding-dialog form { gap: 12px; }
.binding-dialog h2 { margin: 0; font-size: 17px; }
.overwrite-dialog { width: min(480px, calc(100% - 24px)); }
.overwrite-dialog p { margin: 0; color: var(--muted); overflow-wrap: anywhere; }
.overwrite-actions { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.overwrite-actions > div { display: flex; flex-wrap: wrap; gap: 6px; color: var(--danger-text, var(--danger)); }
.overwrite-actions > div:last-child { justify-content: flex-end; color: var(--ok); }
.overwrite-actions button { justify-content: center; padding: 7px 10px; color: inherit;
  background: color-mix(in srgb, currentColor 12%, transparent); border: 1px solid color-mix(in srgb, currentColor 50%, transparent); }
.overwrite-actions button:hover { background: color-mix(in srgb, currentColor 22%, transparent); }
.delete-confirmation { margin: 0; overflow-wrap: anywhere; }
.move-targets { display: grid; gap: 2px; max-height: 48vh; overflow: auto; }
.move-targets button { padding: 6px 8px; text-align: left; overflow-wrap: anywhere; }
.form-location { display: grid; gap: 3px; font-size: 13px; }
.form-location output { color: var(--muted); overflow-wrap: anywhere; }
.binding-dialog input { width: 100%; min-width: 0; padding: 7px 9px; border: 1px solid var(--line2); border-radius: var(--radius3); background: var(--input-bg); color: var(--text); font: inherit; }
.mapping-options { display: flex; gap: 4px; margin: 0; padding: 4px; border: 1px solid var(--line); border-radius: var(--radius3); }
.mapping-options button { padding: 4px 8px; }
.mapping-options button[aria-pressed='true'] { background: var(--accent); color: var(--accent-ink); }
.dialog-actions { display: flex; justify-content: flex-end; gap: 8px; }
</style>
