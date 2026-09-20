<template>
  <div class="workbench-page">
    <WorkspaceNav />

    <main class="workbench-main">
      <header class="workbench-header surface">
        <div>
          <h1>项目</h1>
          <p>{{ workspaceItems.length }} 个项目与文件</p>
        </div>
        <div class="workbench-actions">
          <button class="primary-action" type="button" @click="showCreateDialog">新建项目</button>
          <button type="button" @click="openProject">打开文件</button>
          <input ref="fileInputRef" type="file" accept="application/json,.json" hidden @change="openBrowserFile" />
        </div>
      </header>

      <div v-if="pageError && !createDialogOpen" class="error-banner" role="alert">
        <span>{{ pageError }}</span>
        <button type="button" aria-label="关闭" @click="pageError = ''">×</button>
      </div>

      <section class="project-section" aria-label="项目与文件" :aria-busy="loading">
        <div class="section-head">
          <input v-model="searchQuery" class="project-search" type="search" aria-label="搜索项目或路径" placeholder="搜索项目或路径" />
          <div class="project-index-actions">
            <label class="project-filter-field">
              <span>类型</span>
              <select v-model="projectTypeFilter" class="project-filter-select" aria-label="按项目类型筛选">
                <option v-for="option in projectTypeFilters" :key="option.value || 'all'" :value="option.value">
                  {{ option.label }}
                </option>
              </select>
            </label>
            <button type="button" class="text-button" :disabled="loading" @click="refreshWorkspace">{{ loading ? '刷新中...' : '刷新' }}</button>
          </div>
        </div>

        <div v-if="filteredProjectItems.length" class="project-list">
          <article v-for="item in filteredProjectItems" :key="item.key" class="project-row">
            <button class="project-open" type="button" :disabled="openingKey !== ''" @click="openWorkspaceItem(item)">
              <span class="project-type-mark">{{ item.source === 'recent' ? 'JSON' : typeInitial(item.tool) }}</span>
              <span class="project-copy">
                <strong>{{ item.name }}</strong>
                <small class="project-path" :title="item.filePath">{{ item.filePath || '本地项目' }}</small>
              </span>
              <span class="project-meta">{{ openingKey === item.key ? '打开中...' : item.source === 'recent' ? '最近打开' : typeLabel(item.tool) }}</span>
            </button>
            <button v-if="item.source === 'index'" class="row-action danger-action" type="button" :aria-label="`${item.filePath ? '移除索引' : '删除项目'}：${item.name}`" @click="deleteIndexedProject(item)">
              {{ item.filePath ? '移除' : '删除' }}
            </button>
          </article>
        </div>
        <div v-else class="empty-state" role="status">
          <strong>{{ loading ? '正在加载项目...' : workspaceItems.length ? '没有匹配的项目或文件' : '还没有项目' }}</strong>
          <button v-if="searchQuery || projectTypeFilter" type="button" @click="clearFilters">清除筛选</button>
        </div>
      </section>
    </main>

    <div v-if="createDialogOpen" class="dialog-backdrop" @click.self="closeCreateDialog">
      <section ref="createDialogRef" class="create-dialog" role="dialog" aria-modal="true" aria-labelledby="create-project-title" tabindex="-1">
        <header class="dialog-head">
          <div>
            <h2 id="create-project-title">新建项目</h2>
          </div>
          <button class="dialog-close" type="button" aria-label="关闭" @click="closeCreateDialog">×</button>
        </header>

        <div class="project-type-list" role="radiogroup" aria-label="项目类型">
          <button
            v-for="type in projectTypes"
            :key="type.id"
            type="button"
            class="project-type-option"
            :class="{ selected: selectedProjectType === type.id }"
            :aria-checked="selectedProjectType === type.id"
            :tabindex="selectedProjectType === type.id ? 0 : -1"
            role="radio"
            @click="selectProjectType(type.id)"
            @keydown="handleProjectTypeKey($event, type.id)"
          >
            <span class="project-type-mark large">{{ typeInitial(type.id) }}</span>
            <span>
              <strong>{{ type.label }}</strong>
              <small>{{ type.description }}</small>
            </span>
          </button>
        </div>

        <label class="name-field">
          <span>项目名称</span>
          <input ref="nameInputRef" v-model.trim="projectName" type="text" @input="projectNameDirty = true" @keydown.enter="createProject" />
        </label>

        <div v-if="pageError" class="error-banner" role="alert">{{ pageError }}</div>

        <label v-if="shellAvailable" class="name-field">
          <span>项目位置</span>
          <span class="project-location-control">
            <input
              :value="projectFilePath"
              type="text"
              readonly
              placeholder="请选择项目 JSON 文件的保存位置"
              @click="chooseProjectLocation"
            />
            <button type="button" :disabled="choosingProjectLocation" @click="chooseProjectLocation">
              {{ choosingProjectLocation ? '选择中...' : '选择' }}
            </button>
          </span>
        </label>

        <div v-if="supportsPackageConfig" class="project-config-fields">
          <label class="name-field">
            <span>包路径</span>
            <input v-model.trim="projectPackageName" type="text" placeholder="cn.coostack.generated" @keydown.enter="createProject" />
          </label>
          <label class="name-field">
            <span>映射</span>
            <select v-model="projectMapping">
              <option value="yarn">Yarn (Fabric)</option>
              <option value="mojmap">Mojang / Mojmap</option>
            </select>
          </label>
        </div>

        <footer class="dialog-actions">
          <button type="button" @click="closeCreateDialog">取消</button>
          <button class="primary-action" type="button" :disabled="creatingProject" @click="createProject">
            {{ creatingProject ? '创建中...' : '创建' }}
          </button>
        </footer>
      </section>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import WorkspaceNav from '../components/WorkspaceNav.vue';
import { useModalFocus } from '../composables/useModalFocus.js';
import { deploymentProfile } from '../config/deployment.js';
import { EDITOR_PAGE_LOADERS } from '../router/page-loaders.js';
import {
  PROJECT_TYPES,
  classifyProjectData,
  createProjectPayload,
  getProjectRoute,
  getProjectType,
  normalizeProjectType,
  parseProjectText,
  projectNameForTypeChange
} from '../modules/projects/project-types.js';
import { PROJECT_TYPE_FILTERS } from '../modules/projects/project-index.js';
import { buildWorkspaceItems, filterWorkspaceItems } from '../modules/projects/workspace-items.js';
import { getProjectRepository } from '../services/repositories/project-repository.js';
import {
  getElectronShell,
  isElectronShell,
  openProjectResult,
  sanitizeFileBase,
  stashPendingProject
} from '../services/shell/electron-shell.js';

const route = useRoute();
const router = useRouter();
const projectRepository = getProjectRepository();
const LEGACY_EDITOR_SCRIPT_PRELOADS = Object.freeze([
  'legacy/assets/composition_builder/js/main.js?v=20260828_2',
  'legacy/assets/points_builder/js/main.js?v=20260828_6'
]);
const projectTypes = PROJECT_TYPES;
const projectTypeFilters = PROJECT_TYPE_FILTERS;
const projectItems = ref([]);
const projectTypeFilter = ref('');
const searchQuery = ref('');
const loading = ref(false);
const openingKey = ref('');
const recentFiles = ref([]);
const pageError = ref('');
const fileInputRef = ref(null);
const nameInputRef = ref(null);
const createDialogOpen = ref(false);
const createDialogRef = ref(null);
useModalFocus(createDialogOpen, createDialogRef, closeCreateDialog);
const creatingProject = ref(false);
const choosingProjectLocation = ref(false);
const selectedProjectType = ref('generator');
const projectName = ref(getProjectType('generator').defaultName);
const projectNameDirty = ref(false);
const projectFilePath = ref('');
const projectPackageName = ref('');
const projectMapping = ref('yarn');
const shellAvailable = computed(() => isElectronShell());

function preloadLegacyEditorScripts() {
  if (typeof document === 'undefined') return;
  const existing = new Set(
    Array.from(document.head.querySelectorAll('link[data-coo-legacy-editor-preload]'))
      .map((link) => link.href)
  );
  LEGACY_EDITOR_SCRIPT_PRELOADS.forEach((assetPath) => {
    const href = new URL(`${deploymentProfile.appBase}${assetPath}`, window.location.origin).href;
    if (existing.has(href)) return;
    const link = document.createElement('link');
    link.rel = 'preload';
    link.as = 'script';
    link.crossOrigin = 'anonymous';
    link.fetchPriority = 'low';
    link.dataset.cooLegacyEditorPreload = 'true';
    link.href = href;
    document.head.append(link);
    existing.add(href);
  });
}

function preloadEditorPageChunks() {
  Object.values(EDITOR_PAGE_LOADERS).forEach((loadPage) => {
    void loadPage().catch(() => {});
  });
}

const supportsPackageConfig = computed(() => ['generator', 'composition'].includes(selectedProjectType.value));
const workspaceItems = computed(() => buildWorkspaceItems(projectItems.value, recentFiles.value));
const filteredProjectItems = computed(() => filterWorkspaceItems(workspaceItems.value, {
  type: projectTypeFilter.value,
  query: searchQuery.value
}));

function clearFilters() {
  searchQuery.value = '';
  projectTypeFilter.value = '';
}

async function openWorkspaceItem(item) {
  if (openingKey.value) return;
  openingKey.value = item.key;
  pageError.value = '';
  try {
    if (item.source === 'recent') await openRecentFile(item.filePath);
    else await openIndexedProject(item);
  } finally {
    openingKey.value = '';
  }
}

function typeLabel(rawType) {
  const type = normalizeProjectType(rawType);
  if (type === 'generator') return 'Emitter';
  return getProjectType(type)?.label || String(rawType || '未知类型');
}

function typeInitial(rawType) {
  return getProjectType(rawType)?.initial || '?';
}

function setError(error) {
  pageError.value = error?.message || String(error || '操作失败。');
}

function showCreateDialog() {
  pageError.value = '';
  createDialogOpen.value = true;
  nextTick(() => nameInputRef.value?.select());
}

function closeCreateDialog() {
  if (creatingProject.value || choosingProjectLocation.value) return;
  createDialogOpen.value = false;
  projectFilePath.value = '';
  if (route.query.create) {
    const query = { ...route.query };
    delete query.create;
    delete query.projectType;
    router.replace({ name: 'workbench', query }).catch(() => {});
  }
}

function selectProjectType(type) {
  const definition = getProjectType(type);
  const previousType = selectedProjectType.value;
  const previousPackageDefault = previousType === 'composition' ? 'cn.coostack.compositions' : '';
  selectedProjectType.value = definition?.type || type;
  projectName.value = projectNameForTypeChange(
    projectName.value,
    selectedProjectType.value,
    projectNameDirty.value
  );
  if (!projectPackageName.value || projectPackageName.value === previousPackageDefault) {
    projectPackageName.value = selectedProjectType.value === 'composition' ? 'cn.coostack.compositions' : '';
  }
}

function handleProjectTypeKey(event, type) {
  const index = projectTypes.findIndex((item) => item.id === type);
  let target;
  if (['ArrowRight', 'ArrowDown'].includes(event.key)) target = (index + 1) % projectTypes.length;
  else if (['ArrowLeft', 'ArrowUp'].includes(event.key)) target = (index + projectTypes.length - 1) % projectTypes.length;
  else if (event.key === 'Home') target = 0;
  else if (event.key === 'End') target = projectTypes.length - 1;
  else return;
  event.preventDefault();
  selectProjectType(projectTypes[target].id);
  nextTick(() => createDialogRef.value?.querySelectorAll('[role="radio"]')[target]?.focus());
}

async function chooseProjectLocation() {
  if (choosingProjectLocation.value) return false;
  const shell = getElectronShell();
  if (!shell?.chooseProjectFile) return false;
  choosingProjectLocation.value = true;
  try {
    const result = await shell.chooseProjectFile({
      title: '选择项目位置',
      defaultPath: `${sanitizeFileBase(projectName.value, 'project')}.json`
    });
    if (result?.ok && result.filePath) {
      projectFilePath.value = String(result.filePath);
      return true;
    }
    if (!result?.canceled) setError(result);
    return false;
  } catch (error) {
    setError(error);
    return false;
  } finally {
    choosingProjectLocation.value = false;
  }
}

async function createProject() {
  if (creatingProject.value) return;
  creatingProject.value = true;
  pageError.value = '';
  try {
    const type = normalizeProjectType(selectedProjectType.value);
    const definition = getProjectType(type);
    const payload = createProjectPayload(type, projectName.value, {
      packageName: projectPackageName.value,
      mapping: projectMapping.value
    });
    const name = String(projectName.value || definition.defaultName).trim();
    const shell = getElectronShell();
    let filePath = '';
    if (shell?.saveProjectFile) {
      if (!projectFilePath.value && !await chooseProjectLocation()) return;
      const fileResult = await shell.saveProjectFile({
        title: '创建项目',
        filePath: projectFilePath.value,
        text: JSON.stringify(payload, null, 2)
      });
      if (!fileResult?.ok) {
        if (!fileResult?.canceled) setError(fileResult);
        return;
      }
      filePath = String(fileResult.filePath || projectFilePath.value);
      projectFilePath.value = filePath;
    }
    const saved = await projectRepository.save({
      tool: type,
      name,
      description: '',
      filePath,
      payload
    });
    stashPendingProject({
      action: 'new',
      projectType: type,
      projectId: saved?.id || '',
      filePath,
      name,
      text: JSON.stringify(payload)
    });
    createDialogOpen.value = false;
    await router.push({
      name: getProjectRoute(type),
      query: { projectId: saved?.id || '', projectType: type, shellNew: String(Date.now()) }
    });
  } catch (error) {
    setError(error);
  } finally {
    creatingProject.value = false;
  }
}

async function openIndexedProject(item) {
  pageError.value = '';
  try {
    const record = await projectRepository.get(item.tool, item.id);
    let filePath = String(record?.filePath || item.filePath || '');
    let projectData = classifyProjectData(record || item);
    if (filePath) {
      const shell = getElectronShell();
      if (shell?.readTextFile) {
        const result = await shell.readTextFile(filePath);
        if (!result?.ok) throw new Error(result?.message || '无法读取项目文件。');
        projectData = parseProjectText(result.text, filePath);
        filePath = String(result.writableFilePath || filePath);
      }
    }
    const { type, payload } = projectData;
    const indexedType = normalizeProjectType(item.tool);
    if (type !== indexedType) {
      throw new Error(`项目文件类型为 ${type}，与索引类型 ${indexedType} 不一致。请移除旧索引后重新打开文件。`);
    }
    stashPendingProject({
      action: 'open',
      projectType: type,
      projectId: item.id,
      filePath,
      name: record?.name || item.name,
      text: JSON.stringify(payload)
    });
    await router.push({
      name: getProjectRoute(type),
      query: { projectId: item.id, projectType: type, shellOpen: String(Date.now()) }
    });
  } catch (error) {
    setError(error);
  }
}

async function deleteIndexedProject(item) {
  const prompt = item.filePath
    ? `从索引中移除项目“${item.name}”？项目文件会保留。`
    : `删除项目“${item.name}”？`;
  if (!window.confirm(prompt)) return;
  try {
    const records = Array.isArray(item.indexRecords) && item.indexRecords.length
      ? item.indexRecords
      : [item];
    await Promise.all(records.map((record) => projectRepository.remove(record.tool, record.id)));
    await loadProjectIndex();
  } catch (error) {
    setError(error);
  }
}

async function openProject() {
  pageError.value = '';
  const shell = getElectronShell();
  if (!shell?.openProjectFile) {
    fileInputRef.value?.click();
    return;
  }
  try {
    const result = await shell.openProjectFile();
    await openProjectResult(router, result);
    await loadRecentFiles();
  } catch (error) {
    setError(error);
  }
}

async function openBrowserFile(event) {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;
  try {
    const text = await file.text();
    const { type, payload } = parseProjectText(text, file.name);
    const definition = getProjectType(type);
    const fallbackName = String(file.name || '').replace(/\.json$/i, '') || definition.defaultName;
    const name = definition.nameOf(payload, fallbackName);
    const saved = await projectRepository.save({
      tool: type,
      name,
      description: '',
      payload
    });
    stashPendingProject({
      action: 'open',
      projectType: type,
      projectId: saved?.id || '',
      name,
      text: JSON.stringify(payload)
    });
    await router.push({
      name: getProjectRoute(type),
      query: { projectId: saved?.id || '', projectType: type, shellOpen: String(Date.now()) }
    });
  } catch (error) {
    setError(error);
  }
}

async function openRecentFile(filePath) {
  const shell = getElectronShell();
  if (!shell?.readTextFile) return;
  try {
    const result = await shell.readTextFile(filePath);
    await openProjectResult(router, result);
  } catch (error) {
    setError(error);
  }
}

async function loadProjectIndex() {
  try {
    projectItems.value = (await projectRepository.list())
      .filter((item) => normalizeProjectType(item.tool));
  } catch (error) {
    setError(error);
  }
}

async function loadRecentFiles() {
  const shell = getElectronShell();
  if (!shell?.getRecentProjects) {
    recentFiles.value = [];
    return;
  }
  try {
    const result = await shell.getRecentProjects();
    recentFiles.value = Array.isArray(result?.items) ? result.items : [];
  } catch (error) {
    setError(error);
  }
}

async function refreshWorkspace() {
  if (loading.value) return;
  loading.value = true;
  pageError.value = '';
  try {
    await Promise.all([loadProjectIndex(), loadRecentFiles()]);
  } finally {
    loading.value = false;
  }
}

function syncRouteIntent() {
  if (route.query.projectError) {
    pageError.value = String(route.query.projectError);
  }
  if (route.query.create) {
    const requestedType = normalizeProjectType(route.query.projectType);
    if (requestedType) selectProjectType(requestedType);
    showCreateDialog();
  }
}

watch(() => [route.query.create, route.query.projectError, route.query.projectType], syncRouteIntent);

onMounted(() => {
  refreshWorkspace();
  syncRouteIntent();
  preloadLegacyEditorScripts();
  preloadEditorPageChunks();
});
</script>

<style scoped>
.workbench-page {
  min-height: var(--app-vh);
  display: grid;
  grid-template-columns: 192px minmax(0, 1fr);
  gap: 12px;
  padding: 12px;
  color: var(--text);
  background:
    radial-gradient(1100px 760px at 6% -6%, color-mix(in srgb, var(--accent) 10%, transparent), transparent 56%),
    var(--bg);
}

.section-head,
.workbench-header,
.dialog-head,
.dialog-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
}

.workbench-header p,
.section-head small,
.project-copy small,
.project-type-option small {
  color: var(--muted);
}

.project-type-mark {
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  border: 1px solid var(--line);
  border-radius: var(--radius3);
  color: var(--text);
  background: var(--card2);
  font-family: var(--font-mono);
  font-weight: 700;
}

.workbench-main {
  width: 100%;
  min-width: 0;
  padding: 28px 32px 48px;
  display: grid;
  align-content: start;
  gap: 26px;
}

.workbench-header {
  align-items: flex-start;
  padding: 16px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--panel);
}

.workbench-header h1,
.section-head h2,
.dialog-head h2 {
  margin: 0;
  letter-spacing: 0;
}

.workbench-header h1 {
  margin-top: 4px;
  font-size: 24px;
}

.workbench-header p {
  margin: 7px 0 0;
  font-size: 13px;
}

.workbench-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

button,
input,
select {
  border-radius: var(--radius2);
}

button {
  min-height: 34px;
  padding: 0 12px;
  border: 1px solid var(--line);
  color: var(--text);
  background: var(--card);
  transition: background var(--speed) ease, border-color var(--speed) ease, color var(--speed) ease;
}

button:hover {
  border-color: var(--line2);
  background: color-mix(in srgb, var(--card) 88%, var(--hover-veil));
}

button:focus-visible {
  outline: none;
  border-color: color-mix(in srgb, var(--accent) 58%, transparent);
  box-shadow: var(--focus-ring);
}

button:disabled {
  cursor: default;
  opacity: 0.55;
}

.primary-action {
  border-color: color-mix(in srgb, var(--accent) 52%, transparent);
  color: var(--accent-ink, #171513);
  background: var(--accent);
  font-weight: 600;
}

.primary-action:hover {
  color: var(--accent-ink, #171513);
  background: color-mix(in srgb, var(--accent) 88%, white 12%);
}

.text-button,
.row-action {
  min-height: 30px;
  padding: 0 9px;
  border-color: transparent;
  color: var(--muted);
  background: transparent;
}

.text-button:hover,
.row-action:hover {
  border-color: var(--line);
  color: var(--text);
  background: var(--hover-veil);
}

.project-section {
  display: grid;
  gap: 14px;
}

.section-head {
  align-items: center;
  flex-wrap: wrap;
}

.project-search {
  flex: 1 1 220px;
  min-width: 0;
  max-width: 420px;
  height: 34px;
  padding: 0 10px;
  border: 1px solid var(--line);
  color: var(--text);
  background: var(--input-bg);
}
.project-search:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.project-meta { margin-left: auto; flex-shrink: 0; color: var(--muted); font-size: 12px; }
.project-copy { flex: 1; }
.project-copy strong { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.project-index-actions,
.project-filter-field {
  display: flex;
  align-items: center;
}

.project-index-actions {
  gap: 10px;
}

.project-filter-field {
  gap: 7px;
  color: var(--muted);
  font-size: 12px;
}

.project-filter-select {
  width: 156px;
  height: 32px;
  padding: 0 9px;
  border: 1px solid var(--line);
  border-radius: var(--radius3);
  color: var(--text);
  background: var(--input-bg);
}

.project-filter-field :deep(.cp-select) {
  width: 156px;
}

.section-head h2 {
  font-size: 17px;
}

.section-head small {
  display: block;
  margin-top: 4px;
  font-size: 12px;
}

.project-list {
  display: grid;
  gap: 8px;
}

.project-row {
  min-height: 60px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  border: 1px solid var(--line);
  border-radius: var(--radius2);
  background: var(--panel);
  transition: background var(--speed) ease, border-color var(--speed) ease, box-shadow var(--speed) ease;
}

.project-row:hover {
  border-color: var(--line2);
  background: color-mix(in srgb, var(--card) 90%, var(--hover-veil));
}

.project-row:focus-within {
  border-color: color-mix(in srgb, var(--accent) 58%, transparent);
  box-shadow: inset 2px 0 0 var(--accent), var(--elev-1);
}

.project-open {
  width: 100%;
  min-width: 0;
  min-height: 60px;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border: 0;
  border-radius: var(--radius2);
  text-align: left;
  background: transparent;
}

.project-open:hover {
  background: var(--hover-veil);
}

.project-type-mark {
  width: 36px;
  height: 36px;
  font-size: 13px;
}

.project-type-mark.large {
  width: 40px;
  height: 40px;
  font-size: 14px;
}

.project-copy,
.project-type-option > span:last-child {
  min-width: 0;
}

.project-copy small,
.project-type-option small {
  display: block;
  margin-top: 4px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.danger-action {
  margin-right: 10px;
  color: color-mix(in srgb, var(--danger) 78%, white 22%);
}

.danger-action:hover {
  border-color: color-mix(in srgb, var(--danger) 46%, transparent);
  color: color-mix(in srgb, var(--danger) 86%, white 14%);
  background: color-mix(in srgb, var(--danger) 12%, transparent);
}

.empty-state {
  min-height: 160px;
  display: grid;
  place-items: center;
  align-content: center;
  gap: 14px;
  border: 1px dashed var(--line2);
  border-radius: var(--radius2);
  color: var(--muted);
  background: color-mix(in srgb, var(--panel2) 60%, transparent);
}

.error-banner {
  min-height: 40px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 10px 8px 14px;
  border: 1px solid color-mix(in srgb, var(--danger) 42%, transparent);
  border-radius: var(--radius2);
  color: color-mix(in srgb, var(--danger) 74%, white 26%);
  background: color-mix(in srgb, var(--danger) 12%, transparent);
}

.error-banner button {
  width: 28px;
  min-height: 26px;
  padding: 0;
  border-color: transparent;
  color: inherit;
  background: transparent;
}

.error-banner button:hover {
  border-color: color-mix(in srgb, var(--danger) 42%, transparent);
  background: color-mix(in srgb, var(--danger) 16%, transparent);
}

.dialog-backdrop {
  position: fixed;
  inset: 0;
  z-index: 20;
  display: grid;
  place-items: center;
  padding: 24px;
  background: var(--scrim, rgba(8, 10, 13, 0.66));
  backdrop-filter: blur(3px);
}

.create-dialog {
  width: min(620px, 100%);
  max-height: calc(100vh - 48px);
  overflow: auto;
  padding: 20px;
  border: 1px solid var(--line2);
  border-radius: var(--radius);
  color: var(--text);
  background: var(--panel);
  box-shadow: var(--shadow);
}

.dialog-head {
  align-items: flex-start;
  padding-bottom: 16px;
  border-bottom: 1px solid var(--line);
}

.dialog-head h2 {
  margin-top: 4px;
  font-size: 20px;
}

.dialog-close {
  width: 34px;
  min-height: 34px;
  padding: 0;
}

.project-type-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  margin: 18px 0;
}

.project-copy .project-path {
  color: var(--muted2);
  font-family: var(--font-mono);
  font-size: 11px;
}

.project-config-fields {
  display: grid;
  gap: 12px;
  margin-top: 12px;
}

.project-type-option {
  min-width: 0;
  min-height: 72px;
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 11px;
  padding: 10px;
  border: 1px solid var(--line);
  border-radius: var(--radius2);
  text-align: left;
  background: var(--card);
}

.project-type-option:hover {
  border-color: var(--line2);
  background: color-mix(in srgb, var(--card) 90%, var(--hover-veil));
}

.project-type-option.selected {
  border-color: color-mix(in srgb, var(--accent) 70%, transparent);
  background: color-mix(in srgb, var(--accent) 10%, var(--card));
  box-shadow:
    inset 2px 0 0 var(--accent),
    0 0 0 1px color-mix(in srgb, var(--accent) 26%, transparent);
}

.project-type-option.selected .project-type-mark {
  border-color: color-mix(in srgb, var(--accent) 40%, transparent);
  color: color-mix(in srgb, var(--accent) 84%, white 16%);
  background: color-mix(in srgb, var(--accent) 16%, var(--card2));
}

.name-field {
  display: grid;
  gap: 7px;
  color: var(--muted);
  font-size: 13px;
}

.name-field input,
.name-field select {
  width: 100%;
  height: 38px;
  padding: 0 11px;
  border: 1px solid var(--line);
  outline: 0;
  color: var(--text);
  background: var(--input-bg);
  transition: border-color var(--speed) ease, box-shadow var(--speed) ease, background var(--speed) ease;
}

.name-field input::placeholder {
  color: var(--muted2);
}

.name-field input:focus,
.name-field select:focus {
  border-color: color-mix(in srgb, var(--accent) 58%, transparent);
  background: var(--input-bg-focus);
  box-shadow: var(--focus-ring);
}

.project-location-control {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 8px;
}

.project-location-control input {
  min-width: 0;
  cursor: pointer;
  font-family: var(--font-mono);
  font-size: 12px;
}

.project-location-control button {
  min-height: 38px;
}

.dialog-actions {
  justify-content: flex-end;
  margin-top: 20px;
  padding-top: 16px;
  border-top: 1px solid var(--line);
}

/*
 * Glass variants. The tokens already arrive through <body data-theme>, so these
 * rules only add what a token cannot express: the blur and the top highlight.
 *
 * The whole selector must sit inside :global() — Vue's scoped compiler drops the
 * descendant part of `:global(a) .b`, which would apply these to <body> itself.
 */
/*
 * The page container must not paint under glass: body carries the colour field
 * that the panels refract, and an opaque --bg here would bury it (which is
 * exactly what made the glass read as flat frosted plastic).
 */
:global(body[data-theme^='glass-'] .workbench-page) {
  background: transparent;
}

/*
 * Blurred surfaces carry no pointer light in their background: a custom property
 * used in `background` invalidates paint, and re-painting an element with a
 * backdrop-filter re-runs the filter — tens of milliseconds a frame at the 48px
 * the slider allows. See the long note in glass-theme.css. The rail and dialog
 * are large and mostly chrome, so they keep static paint only; the moving light
 * lives on the rows and buttons below, which carry no filter.
 */
:global(body[data-theme^='glass-'] .create-dialog) {
  border: 1px solid transparent;
  background:
    var(--glass-chromatic-sheen) padding-box,
    linear-gradient(157deg, var(--glass-sheen-1) 0%, transparent 30%, transparent 68%, var(--glass-sheen-2) 100%) padding-box,
    linear-gradient(var(--glass-fill-2), var(--glass-fill-2)) padding-box,
    linear-gradient(148deg,
      var(--glass-rim-hi) 0%,
      var(--glass-rim-cool) 16%,
      var(--glass-rim-lo) 24%,
      var(--glass-rim-lo) 56%,
      var(--glass-rim-mid) 78%,
      var(--glass-rim-warm) 84%,
      var(--glass-rim-hi) 100%) border-box;
  backdrop-filter: var(--glass-blur);
  box-shadow:
    inset 0 1px 0 0 var(--glass-inner-hi),
    inset 0 -24px 36px -30px var(--glass-inner-lo),
    var(--glass-shadow);
}

:global(body[data-theme^='glass-'] .project-type-option) {
  border: 1px solid transparent;
  background:
    radial-gradient(300px circle at var(--cp-glass-mx) var(--cp-glass-my),
      var(--glass-reveal-face) 0%,
      var(--glass-reveal-soft) 32%,
      var(--glass-reveal-faint) 58%,
      transparent 100%) padding-box,
    linear-gradient(157deg, var(--glass-sheen-2) 0%, transparent 42%) padding-box,
    linear-gradient(var(--glass-fill), var(--glass-fill)) padding-box,
    radial-gradient(200px circle at var(--cp-glass-mx) var(--cp-glass-my),
      var(--glass-reveal-rim) 0%,
      color-mix(in srgb, var(--glass-reveal-rim) 32%, transparent) 46%,
      transparent 100%) border-box,
    linear-gradient(148deg,
      var(--glass-rim-mid) 0%,
      var(--glass-rim-cool) 14%,
      var(--glass-rim-lo) 28%,
      var(--glass-rim-lo) 62%,
      var(--glass-rim-warm) 84%,
      var(--glass-rim-mid) 100%) border-box;
  box-shadow: inset 0 1px 0 0 var(--glass-inner-hi);
}

:global(body[data-theme^='glass-'] .project-type-option:hover) {
  background:
    radial-gradient(300px circle at var(--cp-glass-mx) var(--cp-glass-my),
      var(--glass-reveal-face) 0%,
      var(--glass-reveal-soft) 32%,
      var(--glass-reveal-faint) 58%,
      transparent 100%) padding-box,
    linear-gradient(157deg, var(--glass-sheen-1) 0%, transparent 46%) padding-box,
    linear-gradient(var(--glass-fill-2), var(--glass-fill-2)) padding-box,
    radial-gradient(200px circle at var(--cp-glass-mx) var(--cp-glass-my),
      var(--glass-reveal-rim) 0%,
      color-mix(in srgb, var(--glass-reveal-rim) 32%, transparent) 46%,
      transparent 100%) border-box,
    linear-gradient(148deg,
      var(--glass-rim-hi) 0%,
      var(--glass-rim-cool) 14%,
      var(--glass-rim-lo) 28%,
      var(--glass-rim-lo) 62%,
      var(--glass-rim-warm) 84%,
      var(--glass-rim-mid) 100%) border-box;
  box-shadow:
    inset 0 1px 0 0 var(--glass-inner-hi),
    var(--glass-shadow-2);
}

/*
 * Ordinary buttons only.
 *
 * This rule used to match every `button` in the page, which outranked
 * `.primary-action`'s own accent background (a bare class cannot beat
 * `body[attr] .page button`). The result was 新建项目 painted on --glass-fill-2
 * while still carrying the near-black ink meant for an accent fill: a measured
 * contrast of 1.15, i.e. invisible. The text-style buttons are excluded for the
 * same reason — they are deliberately transparent.
 *
 * No backdrop-filter either. Every blurred element is its own compositing layer
 * resampling the page behind it, which is what made the builders stutter; a
 * button sitting on an already-blurred panel gains nothing from a second blur.
 */
:global(body[data-theme^='glass-'] .workbench-main button:not(.primary-action):not(.text-button):not(.row-action):not(.dialog-close):not(.project-open)) {
  border: 1px solid transparent;
  background:
    radial-gradient(150px circle at var(--cp-glass-mx) var(--cp-glass-my),
      var(--glass-reveal-face) 0%,
      var(--glass-reveal-soft) 32%,
      var(--glass-reveal-faint) 58%,
      transparent 100%) padding-box,
    linear-gradient(180deg, var(--glass-sheen-2) 0%, transparent 58%) padding-box,
    linear-gradient(var(--glass-fill-2), var(--glass-fill-2)) padding-box,
    radial-gradient(110px circle at var(--cp-glass-mx) var(--cp-glass-my),
      var(--glass-reveal-rim) 0%,
      color-mix(in srgb, var(--glass-reveal-rim) 32%, transparent) 46%,
      transparent 100%) border-box,
    linear-gradient(148deg,
      var(--glass-rim-mid) 0%,
      var(--glass-rim-cool) 14%,
      var(--glass-rim-lo) 34%,
      var(--glass-rim-lo) 66%,
      var(--glass-rim-warm) 84%,
      var(--glass-rim-mid) 100%) border-box;
  box-shadow: inset 0 1px 0 var(--glass-inner-hi);
}

/*
 * The primary action keeps its accent fill, with --accent-ink for the label —
 * that token is already solved per mode (dark ink on the light dark-mode accent,
 * white on the darker light-mode accent), so it does not need a mode override.
 * `button.primary-action` rather than `.primary-action` so this still wins if
 * Vue's scoped styles are injected after this stylesheet.
 */
:global(body[data-theme^='glass-'] button.primary-action) {
  border: 1px solid transparent;
  color: var(--accent-ink);
  background:
    linear-gradient(180deg,
      color-mix(in srgb, var(--accent) 94%, white 6%),
      color-mix(in srgb, var(--accent) 86%, transparent)) padding-box,
    linear-gradient(148deg,
      color-mix(in srgb, white 46%, var(--accent)) 0%,
      color-mix(in srgb, var(--accent) 90%, transparent) 40%,
      color-mix(in srgb, white 24%, var(--accent)) 100%) border-box;
  font-weight: 600;
}

@media (max-width: 820px) {
  .workbench-page {
    grid-template-columns: 1fr;
    grid-template-rows: auto 1fr;
  }

  .workbench-main {
    padding: 22px 18px 40px;
  }
}

@media (max-width: 580px) {
  .workbench-header {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
  }

  .section-head {
    align-items: flex-start;
  }

  .project-index-actions {
    align-items: flex-end;
  }

  .project-filter-field {
    display: grid;
    gap: 5px;
  }

  .project-section > .section-head {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
  }

  .project-section > .section-head > .text-button {
    justify-self: end;
  }

  .project-index-actions {
    width: 100%;
  }

  .project-filter-field {
    flex: 1 1 auto;
  }

  .project-filter-select,
  .project-filter-field :deep(.cp-select) {
    width: 100%;
  }

  .project-index-actions .text-button {
    white-space: nowrap;
  }

  .workbench-actions {
    width: 100%;
  }

  .workbench-actions button {
    flex: 1 1 140px;
  }

  .project-type-list {
    grid-template-columns: 1fr;
  }

  .project-meta { display: none; }
  .project-search { width: 100%; max-width: none; }
  .project-open { padding-left: 0; gap: 8px; }
  .danger-action { margin-right: 0; }
}
</style>
