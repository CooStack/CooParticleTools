<template>
  <div class="editor-page-host" :class="hostClasses" :data-managed-workspace="managedWorkspace || undefined">
    <iframe v-if="frameReady" ref="frameRef" :key="frameKey" class="editor-page-frame" :src="src" :title="title" allowfullscreen
      :data-project-file-path="activeProjectPath || undefined" @load="handleFrameLoad"></iframe>
    <div v-else class="editor-page-loading" role="status">正在打开项目...</div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router';
import { deploymentProfile } from '../config/deployment.js';
import {
  classifyProjectData,
  getProjectDefinition,
  getLegacyProjectDefinition,
  parseProjectText
} from '../modules/projects/project-types.js';
import {
  hydrateLegacyPreferences,
  mergePreferences as mergeLegacyPreferences,
  persistLegacyPreferences
} from '../modules/projects/editor-preferences.ts';
import { getProjectRepository } from '../services/repositories/project-repository.js';
import { restoreAppTheme } from '../modules/theme/app-theme.js';
import {
  consumePendingProject,
  getElectronShell,
  sanitizeFileBase,
  workspaceProjectFromRoute
} from '../services/shell/electron-shell.js';
import { readAutoSaveIntervals, readCurrentBackupEnabled } from '../modules/preferences/auto-save.js';
import { KOTLIN_END_KEY } from '../modules/pointsbuilder/editor/io.ts';

const props = defineProps({
  page: {
    type: String,
    required: true
  },
  title: {
    type: String,
    required: true
  },
  frameQuery: {
    type: Object,
    default: () => ({})
  },
  manageProject: {
    type: Boolean,
    default: true
  },
  returnRoute: {
    type: [String, Object],
    default: ''
  },
  beforeFrameLeave: {
    type: Function,
    default: null
  }
});

const route = useRoute();
const router = useRouter();
const managedWorkspace = computed(() => Boolean(workspaceProjectFromRoute(route)));
const projectRepository = getProjectRepository();
const AUTO_SAVE_DELAY_MS = 350;
const AUTO_SAVE_POLL_MS = 250;
const POINTS_BUILDER_SHARED_PAGES = new Set([
  'pointsbuilder.html',
  'composition_pointsbuilder.html',
  'composition_builder.html',
  'generator.html'
]);
const POINTS_BUILDER_PREFERENCES_ADAPTER = getProjectDefinition('pointsbuilder')?.legacy || null;
const frameNonce = ref(0);
const frameRef = ref(null);
const runtimeReady = ref(false);
const activeProjectId = ref('');
const activeProjectName = ref('');
const activeProjectPath = ref('');
const projectReady = ref(!props.manageProject || !(route.query.projectId || route.query.workspaceProject));
const legacyPreferencesReady = ref(false);
const frameReady = computed(() => projectReady.value && legacyPreferencesReady.value);
let projectLoadToken = 0;
let saveQueue = Promise.resolve();
let savedFileSnapshot = '';
let observedProjectSnapshot = '';
let autoSaveTimer = 0;
let autoSavePollTimer = 0;
let removeLegacyReturnListener = null;
const forwardedShellCommands = new Set([
  'export-kotlin'
]);
const seamlessFramePages = new Set([
  'composition_builder.html',
  'pointsbuilder.html',
  'composition_pointsbuilder.html',
  'shader_builder.html',
  'bezier.html'
]);
const hostClasses = computed(() => ({
  'editor-page-host--seamless': seamlessFramePages.has(props.page)
}));

function getLegacyProjectTarget() {
  return props.manageProject ? getLegacyProjectDefinition(props.page) : null;
}

function getLegacyPreferenceAdapters() {
  const adapters = [];
  const projectAdapter = getLegacyProjectTarget()?.legacy;
  if (projectAdapter) adapters.push(projectAdapter);
  if (
    POINTS_BUILDER_SHARED_PAGES.has(props.page)
    && POINTS_BUILDER_PREFERENCES_ADAPTER
    && projectAdapter !== POINTS_BUILDER_PREFERENCES_ADAPTER
  ) {
    adapters.push(POINTS_BUILDER_PREFERENCES_ADAPTER);
  }
  return adapters;
}

function applyPendingProject() {
  const target = getLegacyProjectTarget();
  if (!target) return false;
  const pending = consumePendingProject(target.type, String(route.query.shellOpen || ''));
  if (!pending?.text) return false;
  try {
    const payload = JSON.parse(pending.text);
    if (classifyProjectData(payload).type !== target.type) {
      throw new Error('项目类型与当前编辑器不匹配。');
    }
    writeLegacyProjectPayload(target, payload, pending.name || '');
    activeProjectId.value = String(pending.projectId || route.query.projectId || '');
    activeProjectName.value = String(pending.name || '');
    activeProjectPath.value = String(pending.filePath || '');
    markLegacyProjectSaved();
    projectReady.value = true;
    return true;
  } catch (error) {
    projectReady.value = false;
    runtimeReady.value = false;
    window.alert(error?.message || String(error));
    void router.replace({ name: 'workbench' });
    return true;
  }
}

function writeLegacyProjectPayload(target, payload, name = '') {
  const adapter = target.legacy;
  preserveLegacyPreferences(adapter, payload);
  window.localStorage.setItem(adapter.storageKey, JSON.stringify(adapter.toDraft(payload)));
  if (target.type === 'pointsbuilder' && (payload.kotlinEndMode || workspaceProjectFromRoute(route))) {
    const endMode = ['builder', 'list', 'clone'].includes(payload.kotlinEndMode) ? payload.kotlinEndMode : 'builder';
    window.localStorage.setItem(KOTLIN_END_KEY, endMode);
  }
  if (adapter.nameStorageKey) {
    window.localStorage.setItem(
      adapter.nameStorageKey,
      String(name || target.nameOf(payload, target.defaultName))
    );
  }
}

function preserveLegacyPreferences(adapter, incomingPayload) {
  if (!adapter.preferencesStorageKey || typeof adapter.preferencesFromDraft !== 'function') return;
  let storedPreferences = null;
  const storedPreferencesRaw = window.localStorage.getItem(adapter.preferencesStorageKey);
  if (storedPreferencesRaw) {
    try {
      storedPreferences = adapter.preferencesFromDraft(JSON.parse(storedPreferencesRaw));
    } catch {
    }
  }

  let currentPreferences = null;
  const currentDraft = window.localStorage.getItem(adapter.storageKey);
  if (currentDraft) {
    try {
      currentPreferences = adapter.preferencesFromDraft(JSON.parse(currentDraft));
    } catch {
    }
  }
  const incomingPreferences = adapter.preferencesFromDraft(incomingPayload);
  const preferences = mergeLegacyPreferences(
    incomingPreferences,
    currentPreferences,
    storedPreferences
  );
  if (preferences) {
    window.localStorage.setItem(adapter.preferencesStorageKey, JSON.stringify(preferences));
  }
}

async function restoreDurableLegacyPreferences() {
  try {
    for (const adapter of getLegacyPreferenceAdapters()) {
      await hydrateLegacyPreferences(adapter, window.localStorage, getElectronShell());
    }
  } catch (error) {
    console.warn('restore legacy preferences failed:', error);
  } finally {
    legacyPreferencesReady.value = true;
  }
}

async function saveDurableLegacyPreferences() {
  let result = null;
  for (const adapter of getLegacyPreferenceAdapters()) {
    result = await persistLegacyPreferences(adapter, window.localStorage, getElectronShell());
  }
  return result;
}

async function restoreIndexedProject(projectId, token) {
  const target = getLegacyProjectTarget();
  if (!target || !projectId) return false;
  projectReady.value = false;
  const record = await projectRepository.get(target.type, projectId);
  if (token !== projectLoadToken) return false;
  if (!record?.payload) {
    throw new Error('找不到该项目，请返回项目页重新打开。');
  }
  let filePath = String(record.filePath || '');
  const shell = getElectronShell();
  let projectData = classifyProjectData(record || {});
  if (filePath && shell?.readTextFile) {
    const result = await shell.readTextFile(filePath, { addToRecent: false });
    if (token !== projectLoadToken) return false;
    if (!result?.ok) throw new Error(result?.message || '无法读取项目文件。');
    projectData = parseProjectText(result.text, filePath);
    filePath = String(result.writableFilePath || filePath);
  }
  const { type, payload } = projectData;
  if (type !== target.type) {
    throw new Error(`项目类型不匹配：当前页面需要 ${target.type}，项目内容为 ${type}。`);
  }
  writeLegacyProjectPayload(target, payload, record?.name || '');
  activeProjectId.value = projectId;
  activeProjectName.value = String(record?.name || payload.projectName || '');
  activeProjectPath.value = shell?.saveProjectFile ? filePath : '';
  savedFileSnapshot = '';
  projectReady.value = true;
  return true;
}

async function syncRouteProject() {
  const token = ++projectLoadToken;
  const target = getLegacyProjectTarget();
  if (!target) {
    activeProjectId.value = '';
    projectReady.value = true;
    return;
  }
  if (applyPendingProject()) {
    frameNonce.value += 1;
    return;
  }
  const managed = workspaceProjectFromRoute(route);
  if (managed?.type === target.type && managed.filePath !== activeProjectPath.value) {
    projectReady.value = false;
    try {
      if (!route.query.workspaceDraft) {
        const result = await getElectronShell().readTextFile(managed.filePath, { addToRecent: false });
        if (token !== projectLoadToken) return;
        if (!result?.ok) throw new Error(result?.message || '无法打开工作区项目。');
        const project = parseProjectText(result.text, managed.filePath);
        if (project.type !== target.type) throw new Error('项目类型与当前编辑器不匹配。');
        writeLegacyProjectPayload(target, project.payload);
      }
      activeProjectId.value = '';
      activeProjectPath.value = managed.filePath;
      activeProjectName.value = '';
      markLegacyProjectSaved();
      projectReady.value = true;
      frameNonce.value += 1;
    } catch (error) {
      if (token !== projectLoadToken) return;
      window.alert(error?.message || String(error));
      await router.replace({ name: 'project-workspace' });
    }
    return;
  }
  const projectId = String(route.query.projectId || '');
  if (!projectId) {
    activeProjectId.value = '';
    projectReady.value = true;
    return;
  }
  if (projectReady.value && activeProjectId.value === projectId) return;
  try {
    if (!await restoreIndexedProject(projectId, token)) return;
    frameNonce.value += 1;
  } catch (error) {
    if (token !== projectLoadToken) return;
    projectReady.value = false;
    runtimeReady.value = false;
    window.alert(error?.message || String(error));
    await router.replace({
      name: 'workbench',
      query: { projectError: error?.message || String(error) }
    });
  }
}

function readLegacyProjectPayload(target) {
  const adapter = target.legacy;
  const raw = window.localStorage.getItem(adapter.storageKey);
  if (!raw) return null;
  return adapter.fromDraft(JSON.parse(raw));
}

function flushLegacyProjectState() {
  const frameWindow = frameRef.value?.contentWindow;
  if (!frameWindow?.CustomEvent) return;
  frameWindow.dispatchEvent(new frameWindow.CustomEvent('coo-legacy-before-route-leave'));
}

function readLegacyProjectName(target, payload) {
  const adapter = target.legacy;
  if (adapter.nameStorageKey) {
    const storedName = String(window.localStorage.getItem(adapter.nameStorageKey) || '').trim();
    if (storedName) return storedName;
  }
  return target.nameOf(payload, activeProjectName.value || 'Untitled Project');
}

function buildLegacyFilePayload(target, payload) {
  const projectName = readLegacyProjectName(target, payload);
  const document = target.legacy.toFile(payload, projectName);
  if (target.type === 'pointsbuilder') {
    document.kotlinEndMode = window.localStorage.getItem(KOTLIN_END_KEY) || 'builder';
  }
  return document;
}

function legacyFileSnapshot() {
  const target = getLegacyProjectTarget();
  if (!target) return '';
  const payload = readLegacyProjectPayload(target);
  if (!payload) return '';
  return JSON.stringify(buildLegacyFilePayload(target, payload));
}

function legacyObservedSnapshot() {
  const target = getLegacyProjectTarget();
  const preferences = getLegacyPreferenceAdapters()
    .map((adapter) => String(window.localStorage.getItem(adapter.preferencesStorageKey) || ''))
    .join('\n');
  return `${legacyFileSnapshot()}\n${preferences}`;
}

function markLegacyProjectSaved() {
  savedFileSnapshot = legacyFileSnapshot();
}

function enqueueSave(operation) {
  const queued = saveQueue.then(operation);
  saveQueue = queued.catch(() => {});
  return queued;
}

async function saveIndexedProject() {
  if (!runtimeReady.value) return true;
  const target = getLegacyProjectTarget();
  const projectId = activeProjectId.value;
  const filePath = activeProjectPath.value;
  flushLegacyProjectState();
  await saveDurableLegacyPreferences();
  if (!target || (!projectId && !filePath) || !projectReady.value) return true;
  const payload = readLegacyProjectPayload(target);
  if (!payload) return true;
  const snapshot = JSON.parse(JSON.stringify(payload));
  const projectName = readLegacyProjectName(target, snapshot);
  const filePayload = buildLegacyFilePayload(target, snapshot);
  const fileSnapshot = JSON.stringify(filePayload);
  await enqueueSave(async () => {
    const shell = getElectronShell();
    if (filePath && !shell?.saveProjectFile) {
      throw new Error('当前环境无法自动保存这个项目文件。');
    }
    if (filePath) {
      const text = JSON.stringify(filePayload, null, 2);
      if (shell.autoSaveProjectFile) {
        const backup = await shell.autoSaveProjectFile({
          filePath,
          text,
          intervals: readAutoSaveIntervals(),
          currentBackupEnabled: readCurrentBackupEnabled()
        });
        if (!backup?.ok) throw new Error(backup?.message || '项目自动备份失败。');
      }
      const result = await shell.saveProjectFile({
        title: '自动保存项目',
        filePath,
        addToRecent: false,
        text
      });
      if (!result?.ok) throw new Error(result?.message || '项目自动保存失败。');
    }
    if (projectId) {
      await projectRepository.save({
        id: projectId,
        tool: target.type,
        name: projectName,
        description: '',
        filePath,
        payload: snapshot
      });
    }
    savedFileSnapshot = fileSnapshot;
  });
  return true;
}

async function saveActiveProject() {
  if (activeProjectId.value) return saveIndexedProject();
  if (activeProjectPath.value) {
    const result = await saveLegacyProjectFile(false);
    if (!result?.ok) throw new Error(result?.message || '项目自动保存失败。');
    return true;
  }
  return true;
}

function scheduleProjectAutoSave() {
  window.clearTimeout(autoSaveTimer);
  if (!activeProjectId.value && !activeProjectPath.value) return;
  autoSaveTimer = window.setTimeout(() => {
    autoSaveTimer = 0;
    saveActiveProject().catch((error) => window.alert(error?.message || String(error)));
  }, AUTO_SAVE_DELAY_MS);
}

function observeLegacyProjectChanges() {
  if (!projectReady.value || !frameReady.value || !runtimeReady.value) return;
  let snapshot = '';
  try {
    snapshot = legacyObservedSnapshot();
  } catch {
    return;
  }
  if (!snapshot || snapshot === observedProjectSnapshot) return;
  observedProjectSnapshot = snapshot;
  scheduleProjectAutoSave();
}

async function saveLegacyProjectFile(forceDialog = false) {
  if (!runtimeReady.value) return { ok: false, message: '编辑器尚未成功加载，未写入项目文件。' };
  const target = getLegacyProjectTarget();
  const shell = getElectronShell();
  if (!target || !shell?.saveProjectFile) {
    return { ok: false, message: '当前环境无法保存项目文件。' };
  }
  flushLegacyProjectState();
  await saveDurableLegacyPreferences();
  const payload = readLegacyProjectPayload(target);
  if (!payload) return { ok: false, message: '当前项目没有可保存的内容。' };
  const projectName = readLegacyProjectName(target, payload);
  const filePayload = buildLegacyFilePayload(target, payload);
  const fileSnapshot = JSON.stringify(filePayload);
  const text = JSON.stringify(filePayload, null, 2);
  const indexedProject = Boolean(activeProjectId.value);
  const result = await enqueueSave(() => shell.saveProjectFile({
      title: '保存项目',
      filePath: forceDialog ? '' : activeProjectPath.value,
      forceDialog,
      defaultPath: `${sanitizeFileBase(projectName, 'project')}.json`,
      text
  }));
  if (result?.ok) {
    if (forceDialog && workspaceProjectFromRoute(route)) return result;
    activeProjectPath.value = String(result.filePath || activeProjectPath.value);
    activeProjectName.value = String(result.name || projectName);
    if (indexedProject) {
      await enqueueSave(() => projectRepository.save({
        id: activeProjectId.value,
        tool: target.type,
        name: projectName,
        description: '',
        filePath: activeProjectPath.value,
        payload
      }));
    }
    sendProjectContextToFrame();
    savedFileSnapshot = fileSnapshot;
    return result;
  }
  if (!result?.canceled && result?.message) window.alert(result.message);
  return result || { ok: false, message: '项目保存失败。' };
}

function routeHref(name) {
  const href = router.resolve({ name }).href;
  if (href.startsWith('#')) {
    return `${deploymentProfile.appBase}${href}`;
  }
  return href;
}

const src = computed(() => {
  const params = new URLSearchParams();
  const frameQuery = {
    ...(route.query || {}),
    ...(props.frameQuery || {})
  };
  Object.entries(frameQuery).forEach(([key, value]) => {
    if (key === 'workspaceDraft' || key === 'managedWorkspace') return;
    if (Array.isArray(value)) {
      value.forEach((item) => params.append(key, String(item)));
      return;
    }
    if (value == null) return;
    params.set(key, String(value));
  });
  if (managedWorkspace.value) params.set('managedWorkspace', '1');
  params.set('spa_home', routeHref('workbench'));
  params.set('spa_workbench', routeHref('workbench'));
  params.set('spa_generator', routeHref('generator'));
  params.set('spa_shader_builder', routeHref('shader-builder'));
  params.set('spa_composition', routeHref('composition'));
  params.set('spa_pointsbuilder', routeHref('pointsbuilder'));
  params.set('spa_composition_pointsbuilder', routeHref('composition-pointsbuilder'));
  params.set('spa_bezier', routeHref('bezier'));
  params.set('shell_frame_version', '20260826_1');
  const search = params.toString();
  return `${deploymentProfile.appBase}editors/${props.page}${search ? `?${search}` : ''}`;
});

const frameKey = computed(() => `${props.page}:${frameNonce.value}:${src.value}`);
watch(frameKey, () => { runtimeReady.value = false; }, { flush: 'sync' });

const messageRouteMap = Object.freeze({
  'cpb-builder-return': 'composition',
  'egpb-builder-return': 'generator'
});
const allowedLegacyRoutes = new Set(['workbench']);

async function navigateFromLegacy(targetName) {
  const resolvedName = String(targetName || '').trim();
  if (!allowedLegacyRoutes.has(resolvedName)) return false;
  try {
    await saveIndexedProject();
  } catch (error) {
    window.alert(error?.message || String(error));
    return false;
  }
  activeProjectId.value = '';
  await router.push({ name: workspaceProjectFromRoute(route) ? 'project-workspace' : resolvedName });
  return true;
}

function handleLegacyMessage(event) {
  if (event.origin && event.origin !== window.location.origin) return;
  const type = String(event?.data?.type || '').trim();
  if (type === 'coo-editor-ready') {
    if (event.source === frameRef.value?.contentWindow) handleFrameLoad();
    return;
  }
  if (type === 'coo-legacy-theme') {
    // Mirror the builder's theme onto the host document so the app-drawn title
    // bar and the frame surround follow the page instead of sitting apart from it.
    applyHostTheme(String(event?.data?.theme || ''));
    return;
  }
  if (type === 'coo-request-project-context') {
    if (event.source !== frameRef.value?.contentWindow) return;
    sendProjectContextToFrame(event.source, event?.data?.requestId);
    return;
  }
  if (type === 'coo-workspace-open-builder') {
    if (event.source !== frameRef.value?.contentWindow || !workspaceProjectFromRoute(route) || props.page !== 'composition_builder.html') return;
    const { card, target, compositionRevision, t } = event.data.query || {};
    void router.push({ name: 'composition-pointsbuilder', query: {
      workspaceProject: route.query.workspaceProject, projectType: 'composition', card, target, compositionRevision, t
    } });
    return;
  }
  if (type === 'coo-legacy-navigate') {
    void navigateFromLegacy(event?.data?.routeName);
    return;
  }
  if (type === 'coo-legacy-new-project') {
    const projectType = String(event?.data?.projectType || '').trim();
    router.push({
      name: 'workbench',
      query: { create: String(Date.now()), projectType }
    });
    return;
  }
  const targetName = messageRouteMap[type];
  if (!targetName) return;
  if (route.name === targetName) {
    frameNonce.value += 1;
    return;
  }
  const returnQuery = Object.fromEntries(
    Object.entries(route.query || {}).filter(([key]) => (
      key === 'projectId'
      || key === 'projectType'
      || key === 'shellOpen'
      || key === 'shellNew'
      || key === 'workspaceProject'
    ))
  );
  if (returnQuery.workspaceProject) returnQuery.workspaceDraft = '1';
  router.push(props.returnRoute || { name: targetName, query: returnQuery });
}

function sendProjectContextToFrame(targetWindow = frameRef.value?.contentWindow, requestId = '') {
  if (!targetWindow?.postMessage) return false;
  targetWindow.postMessage({
    type: 'coo-project-context',
    requestId: String(requestId || ''),
    projectFilePath: activeProjectPath.value,
    projectId: activeProjectId.value,
    projectType: getLegacyProjectTarget()?.type || '',
    projectName: activeProjectName.value
  }, window.location.origin);
  return true;
}

function applyHostTheme(theme) {
  if (typeof document === 'undefined') return;
  const next = String(theme || '').trim();
  // Empty means "leaving the builder": hand the shell its own theme back rather
  // than dropping the attribute, which would reset the workbench to the default.
  if (next) document.body.dataset.theme = next;
  else restoreAppTheme();
}

function handleFrameLoad() {
  const frameDocument = frameRef.value?.contentDocument;
  if (!frameDocument?.body?.dataset.editorDocument) return;
  if (frameDocument?.body?.dataset.editorDocument
    && frameDocument.documentElement.dataset.editorReady !== 'true') return;
  runtimeReady.value = true;
  sendProjectContextToFrame();
  observedProjectSnapshot = legacyObservedSnapshot();
  if (route.query.workspaceDraft && activeProjectPath.value && workspaceProjectFromRoute(route)?.type === 'composition') {
    const originalRoute = route.fullPath;
    void saveIndexedProject().then(() => {
      if (route.fullPath !== originalRoute) return;
      const { workspaceDraft, ...query } = route.query;
      return router.replace({ name: route.name, query });
    }).catch((error) => window.alert(error?.message || String(error)));
    return;
  }
  if (activeProjectId.value || savedFileSnapshot) return;
  flushLegacyProjectState();
  markLegacyProjectSaved();
}

async function inspectProjectBeforeClose() {
  flushLegacyProjectState();
  if (workspaceProjectFromRoute(route) && typeof props.beforeFrameLeave === 'function') {
    await props.beforeFrameLeave();
  }
  await saveDurableLegacyPreferences();
  if (activeProjectId.value || activeProjectPath.value) {
    try {
      await saveIndexedProject();
      return { handled: true, dirty: false, autoSaved: true };
    } catch (error) {
      return {
        handled: true,
        dirty: true,
        autoSaved: false,
        projectName: activeProjectName.value || '当前项目',
        message: error?.message || String(error)
      };
    }
  }
  const snapshot = legacyFileSnapshot();
  return {
    handled: true,
    dirty: Boolean(snapshot) && snapshot !== savedFileSnapshot,
    autoSaved: false,
    projectName: activeProjectName.value || '当前项目',
    filePath: activeProjectPath.value
  };
}

async function saveProjectBeforeClose() {
  if (activeProjectId.value || activeProjectPath.value) {
    try {
      await saveActiveProject();
      return { ok: true };
    } catch (error) {
      return { ok: false, message: error?.message || String(error) };
    }
  }
  return saveLegacyProjectFile(false);
}

function handleProjectCloseRequest(event) {
  const request = event?.detail;
  if (!request?.respondWith) return;
  if (request.action === 'inspect') {
    request.respondWith(inspectProjectBeforeClose());
  } else if (request.action === 'save') {
    request.respondWith(saveProjectBeforeClose());
  }
}

function returnFromNestedBuilder() {
  if (!managedWorkspace.value || !runtimeReady.value) return;
  const frameDocument = frameRef.value?.contentDocument;
  frameDocument?.querySelector('#btnBackComposition, #btnPointsBuilderEmitterReturn')?.click();
}

async function handleShellCommand(event) {
  const command = event?.detail || {};
  if (command.type === 'save-project' || command.type === 'save-as-project') {
    const target = getLegacyProjectTarget();
    if (!target) return;
    event.preventDefault();
    try {
      if (activeProjectId.value) {
        await saveIndexedProject();
      }
      if (command.type === 'save-as-project' || !activeProjectId.value) {
        await saveLegacyProjectFile(command.type === 'save-as-project');
      }
    } catch (error) {
      window.alert(error?.message || String(error));
    }
    return;
  }
  if (!forwardedShellCommands.has(command.type)) {
    return;
  }
  const frameWindow = frameRef.value?.contentWindow;
  if (!frameWindow) {
    return;
  }
  event.preventDefault();
  frameWindow.postMessage({ type: 'coo-shell-command', command }, window.location.origin);
}

onMounted(() => {
  window.__cooLegacyNavigate = navigateFromLegacy;
  window.addEventListener('message', handleLegacyMessage);
  window.addEventListener('coo-shell-command', handleShellCommand);
  window.addEventListener('coo-project-close-request', handleProjectCloseRequest);
  window.addEventListener('coo-return-from-nested-builder', returnFromNestedBuilder);
  const shell = window.cooParticlesShell;
  if (shell?.onLegacyReturn) {
    removeLegacyReturnListener = shell.onLegacyReturn((payload) => {
      const type = String(payload?.type || '').trim();
      if (!type) return;
      handleLegacyMessage({
        origin: window.location.origin,
        data: { type },
        source: frameRef.value?.contentWindow || null
      });
    });
  }
  autoSavePollTimer = window.setInterval(observeLegacyProjectChanges, AUTO_SAVE_POLL_MS);
  void restoreDurableLegacyPreferences().then(syncRouteProject);
});

watch(() => [route.query.shellOpen, route.query.shellNew, route.query.projectId, route.query.workspaceProject], () => {
  void syncRouteProject();
});

onBeforeUnmount(() => {
  projectLoadToken += 1;
  window.clearTimeout(autoSaveTimer);
  window.clearInterval(autoSavePollTimer);
  // Otherwise the workbench would keep whichever theme the builder was using.
  applyHostTheme('');
  if (window.__cooLegacyNavigate === navigateFromLegacy) {
    delete window.__cooLegacyNavigate;
  }
  window.removeEventListener('message', handleLegacyMessage);
  window.removeEventListener('coo-shell-command', handleShellCommand);
  window.removeEventListener('coo-project-close-request', handleProjectCloseRequest);
  window.removeEventListener('coo-return-from-nested-builder', returnFromNestedBuilder);
  removeLegacyReturnListener?.();
  removeLegacyReturnListener = null;
});

onBeforeRouteLeave(async () => {
  projectLoadToken += 1;
  try {
    window.clearTimeout(autoSaveTimer);
    flushLegacyProjectState();
    await saveDurableLegacyPreferences();
    if (typeof props.beforeFrameLeave === 'function') {
      await props.beforeFrameLeave();
    }
    await saveActiveProject();
  } catch (error) {
    window.alert(error?.message || String(error));
    void syncRouteProject();
    return false;
  }
});

onBeforeRouteUpdate(async () => {
  projectLoadToken += 1;
  try {
    window.clearTimeout(autoSaveTimer);
    flushLegacyProjectState();
    await saveDurableLegacyPreferences();
    if (typeof props.beforeFrameLeave === 'function') {
      await props.beforeFrameLeave();
    }
    await saveActiveProject();
  } catch (error) {
    window.alert(error?.message || String(error));
    void syncRouteProject();
    return false;
  }
});
</script>

<style scoped>
.editor-page-host {
  position: relative;
  box-sizing: border-box;
  width: 100%;
  min-height: var(--app-vh);
  height: var(--app-vh);
  overflow: hidden;
  padding: clamp(8px, 1.1vw, 16px);
  background:
    radial-gradient(1100px 760px at 6% -6%, color-mix(in srgb, var(--accent) 10%, transparent), transparent 56%),
    var(--bg);
  isolation: isolate;
}

.editor-page-frame {
  position: relative;
  z-index: 1;
  display: block;
  width: 100%;
  height: 100%;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--panel2);
  box-shadow: var(--shadow);
}

.editor-page-host--seamless {
  padding: 0;
  background: var(--bg);
}

.editor-page-host--seamless .editor-page-frame {
  border: 0;
  border-radius: 0;
  background: var(--bg);
  box-shadow: none;
}

.editor-page-loading {
  position: relative;
  z-index: 1;
  width: 100%;
  min-height: 100%;
  display: grid;
  place-items: center;
  align-content: center;
  gap: 14px;
  color: var(--muted);
  background:
    radial-gradient(1100px 760px at 6% -6%, color-mix(in srgb, var(--accent) 10%, transparent), transparent 56%),
    var(--bg);
  font-size: 13px;
  font-weight: 600;
}

.editor-page-loading::before {
  content: "";
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow:
    -18px 0 0 color-mix(in srgb, var(--accent) 28%, transparent),
    18px 0 0 color-mix(in srgb, var(--accent) 28%, transparent);
  animation: editor-loading-pulse 900ms ease-in-out infinite;
}

@keyframes editor-loading-pulse {
  50% {
    background: color-mix(in srgb, var(--accent) 28%, transparent);
    box-shadow: -18px 0 0 var(--accent), 18px 0 0 var(--accent);
  }
}

@media (prefers-reduced-motion: reduce) {
  .editor-page-loading::before {
    animation: none;
  }
}

@media (max-width: 768px) {
  .editor-page-host:not([data-managed-workspace]) {
    padding: 8px;
  }

  .editor-page-frame {
    border-radius: 0;
  }
}
</style>
