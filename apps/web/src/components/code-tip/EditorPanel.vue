<script setup lang="ts">
import { computed, ref } from 'vue';
import { t } from '../../modules/code-tip/i18nZhCN';
import { locationText, localizedSeverity, sortProblems, type PanelProblem, type PanelStatus } from '../../modules/code-tip/presentation';

const props = defineProps<{ language: string; status: PanelStatus; problems: PanelProblem[] }>();
defineEmits<{ run: []; clearProblems: [] }>();
const host = ref<HTMLDivElement | null>(null);
const sorted = computed(() => sortProblems(props.problems));
defineExpose({ host });
</script>

<template>
  <section class="ct-editor-shell">
    <div class="ct-toolbar">
      <div class="ct-toolbar-left">
        <button type="button" class="ct-btn ct-btn-primary" @click="$emit('run')">{{ t('editor.runShortcut') }}</button>
        <button type="button" class="ct-btn" @click="$emit('clearProblems')">{{ t('editor.clearProblems') }}</button>
      </div>
      <div class="ct-toolbar-right">
        <span class="ct-language-badge">{{ t(language === 'typescript' ? 'editor.languageTypeScript' : 'editor.languageJavaScript') }}</span>
      </div>
    </div>
    <div ref="host" class="ct-editor-host"></div>
    <div class="ct-statusbar" :class="`ct-status-${status.tone}`">
      <span class="ct-status-text">{{ status.message }}</span>
    </div>
    <section class="ct-problems-panel">
      <div class="ct-problems-header"><span class="ct-problems-title">{{ t('editor.problemsTitle') }} ({{ sorted.length }})</span></div>
      <ul class="ct-problems-list">
        <li v-if="!sorted.length" class="ct-problem-item ct-problem-empty">{{ t('common.noProblems') }}</li>
        <li v-for="(problem, index) in sorted" :key="index" class="ct-problem-item" :class="`ct-problem-${problem.severity || 'hint'}`">
          <div class="ct-problem-message">[{{ localizedSeverity(problem.severity) }}] {{ problem.message || t('common.unknownIssue') }}</div>
          <div class="ct-problem-meta">{{ problem.source || t('common.sourceUnknown') }} · {{ locationText(problem) }}{{ problem.code ? ` · ${problem.code}` : '' }}</div>
          <div v-if="problem.explain" class="ct-problem-explain">{{ t('diagnostics.explainPrefix') }}：{{ problem.explain }}</div>
        </li>
      </ul>
    </section>
  </section>
</template>
