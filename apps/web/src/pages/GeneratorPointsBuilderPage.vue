<script setup lang="ts">
import { computed, watch } from 'vue';
import { useRoute } from 'vue-router';
import EditorPageFrame from '../components/EditorPageFrame.vue';
import { loadLatestAutoStatePayload } from '../modules/pointsbuilder/editor/io.ts';
import { createGeneratorProject, normalizeGeneratorProject } from '../modules/generator/defaults.js';
import {
  createGeneratorPointsBuilderSnapshot,
  createGeneratorPointsBuilderVariableContext,
  GENERATOR_POINTS_BUILDER_CONTEXT_KEY,
  GENERATOR_POINTS_BUILDER_KOTLIN_END_KEY,
  GENERATOR_POINTS_BUILDER_NAME_KEY,
  GENERATOR_POINTS_BUILDER_STATE_KEY,
  GENERATOR_POINTS_BUILDER_VARIABLE_CONTEXT_KEY,
  mergeGeneratorPointsBuilderSnapshot,
  saveGeneratorPointsBuilderProject,
  shouldReuseGeneratorPointsBuilderDraft
} from '../modules/generator/pointsbuilder-bridge.js';
import { getProjectRepository } from '../services/repositories/project-repository.js';
import { getElectronShell, workspaceProjectFromRoute } from '../services/shell/electron-shell.js';

const GENERATOR_STORAGE_KEY = 'vue_emitter_generator_state_v2';

const route = useRoute();
const projectRepository = getProjectRepository();
const emitterId = computed(() => String(route.query.emitterId || ''));
const projectId = computed(() => String(route.query.projectId || ''));
const workspaceFilePath = computed(() => workspaceProjectFromRoute(route)?.filePath || '');
const frameQuery = computed(() => ({
  pointsBuilderContext: 'generator',
  emitterDraftScope: JSON.stringify([projectId.value || workspaceFilePath.value, emitterId.value])
}));
const backRoute = computed(() => ({
  name: 'generator',
  query: {
    projectId: projectId.value,
    projectType: String(route.query.projectType || 'generator'),
    workspaceProject: route.query.workspaceProject
  }
}));

function loadGeneratorProject() {
  try {
    const raw = localStorage.getItem(GENERATOR_STORAGE_KEY);
    return normalizeGeneratorProject(raw ? JSON.parse(raw) : createGeneratorProject());
  } catch {
    return createGeneratorProject();
  }
}

function saveGeneratorProject(nextProject) {
  try {
    localStorage.setItem(GENERATOR_STORAGE_KEY, JSON.stringify(nextProject));
  } catch {
    // ignore storage quota errors
  }
}

function findTargetEmitter(project) {
  return emitterId.value
    ? project.emitters.find((card) => card.id === emitterId.value)
    : project.emitters.find((card) => card.id === project.selectedEmitterId) || project.emitters[0];
}

function seedPointsBuilderFrame() {
  const project = loadGeneratorProject();
  const target = findTargetEmitter(project);
  if (!target) return;
  const snapshot = createGeneratorPointsBuilderSnapshot(target.emitter.builderState);
  try {
    localStorage.setItem(
      GENERATOR_POINTS_BUILDER_VARIABLE_CONTEXT_KEY,
      JSON.stringify({
        ...createGeneratorPointsBuilderVariableContext(project.parameters),
        ts: Date.now()
      })
    );
    const storedRaw = localStorage.getItem(GENERATOR_POINTS_BUILDER_STATE_KEY);
    const contextRaw = localStorage.getItem(GENERATOR_POINTS_BUILDER_CONTEXT_KEY);
    const storedState = storedRaw ? JSON.parse(storedRaw) : null;
    const storedContext = contextRaw ? JSON.parse(contextRaw) : null;
    const identity = {
      projectId: projectId.value || workspaceFilePath.value,
      emitterId: target.id
    };
    if (shouldReuseGeneratorPointsBuilderDraft(storedState, storedContext, identity)) {
      return;
    }
    const seededAt = Date.now();
    localStorage.setItem(
      GENERATOR_POINTS_BUILDER_STATE_KEY,
      JSON.stringify({ state: snapshot.state, ts: seededAt })
    );
    localStorage.setItem(GENERATOR_POINTS_BUILDER_NAME_KEY, snapshot.projectName);
    localStorage.setItem(GENERATOR_POINTS_BUILDER_KOTLIN_END_KEY, snapshot.kotlinEndMode);
    localStorage.setItem(
      GENERATOR_POINTS_BUILDER_CONTEXT_KEY,
      JSON.stringify({ ...identity, seededAt })
    );
  } catch {
    // ignore storage quota errors
  }
}

async function saveBuilderToEmitter() {
  const storedState = await loadLatestAutoStatePayload({
    storageKey: GENERATOR_POINTS_BUILDER_STATE_KEY,
    emitterScope: frameQuery.value.emitterDraftScope
  });
  let projectName = '';
  let kotlinEndMode = '';
  try {
    projectName = localStorage.getItem(GENERATOR_POINTS_BUILDER_NAME_KEY) || '';
    kotlinEndMode = localStorage.getItem(GENERATOR_POINTS_BUILDER_KOTLIN_END_KEY) || '';
  } catch {
    return null;
  }
  if (!storedState) return null;

  const project = loadGeneratorProject();
  const target = findTargetEmitter(project);
  if (!target) return null;
  target.emitter.builderState = mergeGeneratorPointsBuilderSnapshot(
    target.emitter.builderState,
    storedState,
    {
      projectName,
      kotlinEndMode
    }
  );
  project.selectedEmitterId = target.id;
  saveGeneratorProject(project);
  try {
    localStorage.removeItem(GENERATOR_POINTS_BUILDER_CONTEXT_KEY);
  } catch {
    // ignore storage errors
  }
  return project;
}

async function saveBackToGenerator() {
  const project = await saveBuilderToEmitter();
  if (!project || (!projectId.value && !workspaceFilePath.value)) return;
  await saveGeneratorPointsBuilderProject({
    projectRepository,
    shell: getElectronShell(),
    projectId: projectId.value,
    workspaceFilePath: workspaceFilePath.value,
    project
  });
}

watch(
  () => [emitterId.value, projectId.value, workspaceFilePath.value],
  seedPointsBuilderFrame,
  { immediate: true }
);

</script>

<template>
  <EditorPageFrame
    page="pointsbuilder.html"
    title="发射器 PointsBuilder"
    :frame-query="frameQuery"
    :manage-project="false"
    :return-route="backRoute"
    :before-frame-leave="saveBackToGenerator"
  />
</template>
