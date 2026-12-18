<template>
  <AppShell>
    <button v-if="animationReturn" class="animation-return" @click="returnToAnimation">返回 Animation · {{ animationReturn.name }}</button>
    <ParticleWorkspace v-if="workspaceMode" ref="particleWorkspace" :opened-workspace="openedWorkspace"
      :opening-workspace="openingWorkspace" @open-workspace="openWorkspace"><RouterView /></ParticleWorkspace>
    <RouterView v-else />
    <AppPreferencesModal
      :open="preferencesOpen"
      :current-backup-enabled="currentBackupEnabled"
      :auto-save-intervals="autoSaveIntervals"
      @close="preferencesOpen = false"
      @update-current-backup="setCurrentBackupEnabled"
      @update-auto-save-interval="updateAutoSaveInterval"
      @normalize-auto-save-intervals="normalizeAndWriteAutoSaveIntervals"
      @add-auto-save-interval="addAutoSaveInterval"
      @remove-auto-save-interval="removeAutoSaveInterval"
    />
  </AppShell>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { RouterView, useRoute, useRouter } from 'vue-router';
import AppShell from './components/AppShell.vue';
import AppPreferencesModal from './components/AppPreferencesModal.vue';
import ParticleWorkspace from './components/ParticleWorkspace.vue';
import { dispatchProjectCloseRequest, getElectronShell, workspaceProjectFromRoute } from './services/shell/electron-shell.js';
import {
  hydrateCurrentBackupEnabled,
  hydrateAutoSaveIntervals,
  normalizeAutoSaveIntervals,
  readAutoSaveIntervals,
  readCurrentBackupEnabled,
  watchAutoSaveIntervals,
  watchCurrentBackupEnabled,
  writeAutoSaveIntervals,
  writeCurrentBackupEnabled
} from './modules/preferences/auto-save.js';

const preferencesOpen = ref(false);
const route = useRoute();
const router = useRouter();
const shell = getElectronShell();
const animationReturn = computed(() => {
  if (!['generator', 'composition', 'display'].includes(route.name)) return null;
  const back = JSON.parse(sessionStorage.getItem('cpa:return') || 'null');
  if (!back || route.name !== back.type) return null;
  return (back.assetRecord && back.assetRecord === route.query.projectId)
    || (back.assetFile && back.assetFile === workspaceProjectFromRoute(route)?.filePath)
    || (back.sourceRoute && back.sourceRoute === route.fullPath) ? back : null;
});
async function returnToAnimation() {
  const target = animationReturn.value;
  if (!target) return;
  try {
    const result = await dispatchProjectCloseRequest({ action: 'save' });
    if (result?.ok === false) throw new Error(result.message || '素材未保存');
    const failure = await router.push(target.route);
    if (!failure) sessionStorage.removeItem('cpa:return');
  } catch (e) { window.alert(e.message); }
}
const particleWorkspace = ref(null);
const openedWorkspace = ref(null);
const openingWorkspace = ref(false);
const workspaceMode = computed(() => Boolean(shell?.listParticleWorkspace)
  && (route.name === 'project-workspace' || Boolean(workspaceProjectFromRoute(route))));
const currentBackupEnabled = ref(readCurrentBackupEnabled());
const autoSaveIntervals = ref(readAutoSaveIntervals());
let disposeBackupPreferenceWatch = () => {};
let disposeAutoSaveIntervalsWatch = () => {};

function setCurrentBackupEnabled(value) {
  currentBackupEnabled.value = writeCurrentBackupEnabled(value);
}

function normalizeAndWriteAutoSaveIntervals() {
  autoSaveIntervals.value = writeAutoSaveIntervals(autoSaveIntervals.value);
}

function updateAutoSaveInterval(index, value) {
  if (index < 0 || index >= autoSaveIntervals.value.length) return;
  autoSaveIntervals.value[index] = value;
}

function addAutoSaveInterval() {
  const intervals = normalizeAutoSaveIntervals(autoSaveIntervals.value);
  if (intervals.length >= 32) return;
  const last = Number(intervals[intervals.length - 1] || 1);
  autoSaveIntervals.value = writeAutoSaveIntervals([
    ...intervals,
    Math.min(10080, Math.max(1, Math.round(last * 2)))
  ]);
}

function removeAutoSaveInterval(index) {
  const intervals = autoSaveIntervals.value.slice();
  if (intervals.length <= 1 || index < 0 || index >= intervals.length) return;
  intervals.splice(index, 1);
  autoSaveIntervals.value = writeAutoSaveIntervals(intervals);
}

function handleShellCommand(event) {
  if (event?.detail?.type === 'open-preferences') {
    event.preventDefault();
    preferencesOpen.value = true;
  } else if (event?.detail?.type === 'open-particle-workspace') {
    event.preventDefault();
    void openWorkspace();
  }
}

async function openWorkspace() {
  if (!shell?.chooseParticleWorkspace || openingWorkspace.value || particleWorkspace.value?.busy) return;
  openingWorkspace.value = true;
  try {
    if (workspaceProjectFromRoute(route)) {
      const state = await dispatchProjectCloseRequest({ action: 'inspect' });
      if (state?.ok === false || (state?.handled && state.dirty && !state.autoSaved)) {
        throw new Error(state.message || '当前项目尚未保存。');
      }
    }
    const result = await shell.chooseParticleWorkspace();
    if (result?.canceled) return;
    if (!result?.ok) throw new Error(result?.message || '无法打开工作区。');
    const failure = await router.push({ name: 'project-workspace' });
    if (failure && route.name !== 'project-workspace') return;
    openedWorkspace.value = result;
  } catch (error) {
    window.alert(error?.message || String(error));
  } finally {
    openingWorkspace.value = false;
  }
}

onMounted(async () => {
  window.addEventListener('coo-shell-command', handleShellCommand);
  disposeBackupPreferenceWatch = watchCurrentBackupEnabled((value) => {
    currentBackupEnabled.value = value;
  });
  disposeAutoSaveIntervalsWatch = watchAutoSaveIntervals((value) => {
    autoSaveIntervals.value = value;
  });
  currentBackupEnabled.value = await hydrateCurrentBackupEnabled();
  autoSaveIntervals.value = await hydrateAutoSaveIntervals();
});

onBeforeUnmount(() => {
  window.removeEventListener('coo-shell-command', handleShellCommand);
  disposeBackupPreferenceWatch();
  disposeAutoSaveIntervalsWatch();
});
</script>
<style scoped>
.animation-return{position:fixed;right:12px;bottom:9px;z-index:40;border:1px solid var(--line2);border-radius:var(--radius3);padding:5px 10px;background:var(--panel);color:var(--text);cursor:pointer}
</style>
